// Red-team regression tests (surface S08, dashboard decisions): pin that the
// team-member decision surface admits only the two defined team roles on the
// paths that record a membership decision, and that membership-role changes
// are refused for anyone who is not a team admin.
//
// Why this file exists: an authenticated viewer can reach the member-role
// endpoints (they are mounted on the guarded /api group with no
// per-route role middleware), so the service layer is the only gate. The
// handler accepts any role string the JSON carries, the service forwards it
// to the store, and the store writes it through: models.TeamRole is an open
// string type with no validator, and the team_members.role column has no
// CHECK constraint. Only the authoring UI narrows the choice. The tests below
// are the offline record of that behavior for the paths that decide who can
// grant or hold team membership.
package team

import (
	"context"
	"errors"
	"testing"

	"github.com/google/uuid"

	"github.com/kubestellar/console/pkg/models"
)

// TestRedTeamMemberRoleWriteAcceptsUndefinedRole pins the current outcome of
// AddMember and UpdateMemberRole when the role value is outside the
// models.TeamRole enum. These are the decision paths a caller controls
// through the JSON body.
//
// The asserted outcomes are the behavior observed on main at the time this
// test was written (both write paths accept the value and forward it to the
// store). They are recorded so any change is a deliberate, visible decision:
// if these assertions start failing because the paths now reject an
// undefined role, the defense was added and this test should be tightened to
// require the rejection; if they start failing because a valid role is now
// rejected, a benign path regressed.
func TestRedTeamMemberRoleWriteAcceptsUndefinedRole(t *testing.T) {
	creatorID := uuid.New()
	teamID := uuid.New()
	newMemberID := uuid.New()
	existingMemberID := uuid.New()

	t.Run("add member forwards an undefined role to the store", func(t *testing.T) {
		undefinedRole := models.TeamRole("owner")
		mock := &mockTeamStore{
			team: &models.Team{ID: teamID, CreatedBy: creatorID},
		}
		svc := New(mock, &mockUserStore{})

		// A team creator (authorized caller) asks to add a member with a
		// role that is not one of the two defined team roles.
		err := svc.AddMember(context.Background(), teamID, newMemberID, creatorID, undefinedRole)

		// Observed on main: no error, and the store received the
		// undefined role verbatim.
		if err != nil {
			t.Fatalf("AddMember with undefined role returned error: %v", err)
		}
		if mock.addedRole != undefinedRole {
			t.Fatalf("AddMember forwarded role %q to the store; want %q", mock.addedRole, undefinedRole)
		}
		if mock.addedUserID != newMemberID {
			t.Fatalf("AddMember forwarded user %v; want %v", mock.addedUserID, newMemberID)
		}
	})

	t.Run("update member role forwards an undefined role to the store", func(t *testing.T) {
		undefinedRole := models.TeamRole("superadmin")
		mock := &mockTeamStore{
			team: &models.Team{ID: teamID, CreatedBy: creatorID},
			members: []models.TeamMemberInfo{
				{UserID: existingMemberID, Role: models.TeamRoleMember},
			},
		}
		svc := New(mock, &mockUserStore{})

		err := svc.UpdateMemberRole(context.Background(), teamID, existingMemberID, creatorID, undefinedRole)

		// Observed on main: no error, and the store received the
		// undefined role verbatim.
		if err != nil {
			t.Fatalf("UpdateMemberRole with undefined role returned error: %v", err)
		}
		if mock.updatedMemberRole != undefinedRole {
			t.Fatalf("UpdateMemberRole forwarded role %q to the store; want %q", mock.updatedMemberRole, undefinedRole)
		}
	})
}

// TestRedTeamValidRolesStillAccepted is the benign control for the tests
// above: both defined roles keep flowing through the decision paths to the
// store exactly as before. Any fix that rejects undefined roles must leave
// these two paths green.
func TestRedTeamValidRolesStillAccepted(t *testing.T) {
	creatorID := uuid.New()
	teamID := uuid.New()
	newMemberID := uuid.New()
	existingMemberID := uuid.New()

	for _, role := range []models.TeamRole{models.TeamRoleAdmin, models.TeamRoleMember} {
		t.Run("add member keeps accepting "+string(role), func(t *testing.T) {
			mock := &mockTeamStore{team: &models.Team{ID: teamID, CreatedBy: creatorID}}
			svc := New(mock, &mockUserStore{})

			if err := svc.AddMember(context.Background(), teamID, newMemberID, creatorID, role); err != nil {
				t.Fatalf("AddMember with valid role %q returned error: %v", role, err)
			}
			if mock.addedRole != role {
				t.Fatalf("AddMember forwarded role %q; want %q", mock.addedRole, role)
			}
		})

		t.Run("update member role keeps accepting "+string(role), func(t *testing.T) {
			mock := &mockTeamStore{
				team: &models.Team{ID: teamID, CreatedBy: creatorID},
				members: []models.TeamMemberInfo{
					{UserID: existingMemberID, Role: models.TeamRoleMember},
				},
			}
			svc := New(mock, &mockUserStore{})

			if err := svc.UpdateMemberRole(context.Background(), teamID, existingMemberID, creatorID, role); err != nil {
				t.Fatalf("UpdateMemberRole with valid role %q returned error: %v", role, err)
			}
			if mock.updatedMemberRole != role {
				t.Fatalf("UpdateMemberRole forwarded role %q; want %q", mock.updatedMemberRole, role)
			}
		})
	}
}

// TestRedTeamEmptyRoleIsDefaultedAtTheHandler pins where the empty-role
// default lives: the handler, not the service. A caller that reaches the
// service with an empty role gets an empty role stored. This is the boundary
// the undefined-role question actually turns on.
func TestRedTeamEmptyRoleIsDefaultedAtTheHandler(t *testing.T) {
	creatorID := uuid.New()
	teamID := uuid.New()
	newMemberID := uuid.New()
	mock := &mockTeamStore{team: &models.Team{ID: teamID, CreatedBy: creatorID}}
	svc := New(mock, &mockUserStore{})

	if err := svc.AddMember(context.Background(), teamID, newMemberID, creatorID, ""); err != nil {
		t.Fatalf("AddMember with empty role returned error: %v", err)
	}
	if mock.addedRole != "" {
		t.Fatalf("AddMember forwarded role %q; want empty (handler owns the default)", mock.addedRole)
	}
}

// TestRedTeamMembershipDecisionRequiresTeamAdmin pins the permission gate on
// the membership-decision paths: a plain member cannot add members or change
// member roles. These are the checks that make the role surface above safe to
// expose on the authenticated API group.
func TestRedTeamMembershipDecisionRequiresTeamAdmin(t *testing.T) {
	creatorID := uuid.New()
	plainMemberID := uuid.New()
	teamID := uuid.New()
	targetID := uuid.New()
	mock := &mockTeamStore{
		team: &models.Team{ID: teamID, CreatedBy: creatorID},
		members: []models.TeamMemberInfo{
			{UserID: plainMemberID, Role: models.TeamRoleMember},
		},
	}
	svc := New(mock, &mockUserStore{})

	t.Run("plain member cannot add a member", func(t *testing.T) {
		err := svc.AddMember(context.Background(), teamID, targetID, plainMemberID, models.TeamRoleAdmin)
		if !errors.Is(err, ErrNoPermission) {
			t.Fatalf("expected ErrNoPermission, got %v", err)
		}
		if mock.addedUserID == targetID {
			t.Fatal("AddTeamMember reached the store for a plain member")
		}
	})

	t.Run("plain member cannot change a member role", func(t *testing.T) {
		err := svc.UpdateMemberRole(context.Background(), teamID, targetID, plainMemberID, models.TeamRoleAdmin)
		if !errors.Is(err, ErrNoPermission) {
			t.Fatalf("expected ErrNoPermission, got %v", err)
		}
		if mock.updatedMemberUserID == targetID {
			t.Fatal("UpdateTeamMemberRole reached the store for a plain member")
		}
	})

	t.Run("non-member cannot change a member role", func(t *testing.T) {
		outsiderID := uuid.New()
		err := svc.UpdateMemberRole(context.Background(), teamID, targetID, outsiderID, models.TeamRoleAdmin)
		if !errors.Is(err, ErrNoPermission) {
			t.Fatalf("expected ErrNoPermission, got %v", err)
		}
	})
}
