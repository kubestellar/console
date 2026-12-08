package auth

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gofiber/fiber/v2"
	"github.com/google/uuid"
	"github.com/kubestellar/console/pkg/api/middleware"
	"github.com/kubestellar/console/pkg/models"
	teststore "github.com/kubestellar/console/pkg/test"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func TestRequireAdminMiddleware(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name       string
		role       models.UserRole
		wantStatus int
	}{
		{name: "admin allowed", role: models.UserRoleAdmin, wantStatus: http.StatusOK},
		{name: "viewer rejected", role: models.UserRoleViewer, wantStatus: http.StatusForbidden},
	}

	for _, tc := range tests {
		tc := tc
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			userID := uuid.New()
			mockStore := &teststore.MockStore{}
			mockStore.On("GetUser", userID).Return(&models.User{
				ID:   userID,
				Role: tc.role,
			}, nil).Once()

			app := fiber.New()
			app.Get("/admin", func(c *fiber.Ctx) error {
				c.Locals("userID", userID)
				return c.Next()
			}, RequireAdminMiddleware(mockStore), func(c *fiber.Ctx) error {
				return c.SendStatus(http.StatusOK)
			})

			req := httptest.NewRequest(http.MethodGet, "/admin", nil)
			req.Host = "localhost"
			resp, err := app.Test(req)
			require.NoError(t, err)
			defer resp.Body.Close()

			assert.Equal(t, tc.wantStatus, resp.StatusCode)
			mockStore.AssertExpectations(t)
		})
	}
}

func TestRequireEditorOrAdminMiddleware(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name       string
		role       models.UserRole
		wantStatus int
	}{
		{name: "admin allowed", role: models.UserRoleAdmin, wantStatus: http.StatusOK},
		{name: "editor allowed", role: models.UserRoleEditor, wantStatus: http.StatusOK},
		{name: "viewer rejected", role: models.UserRoleViewer, wantStatus: http.StatusForbidden},
	}

	for _, tc := range tests {
		tc := tc
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			userID := uuid.New()
			mockStore := &teststore.MockStore{}
			mockStore.On("GetUser", userID).Return(&models.User{
				ID:   userID,
				Role: tc.role,
			}, nil).Once()

			app := fiber.New()
			app.Post("/edit", func(c *fiber.Ctx) error {
				c.Locals("userID", userID)
				return c.Next()
			}, RequireEditorOrAdminMiddleware(mockStore), func(c *fiber.Ctx) error {
				return c.SendStatus(http.StatusOK)
			})

			req := httptest.NewRequest(http.MethodPost, "/edit", nil)
			req.Host = "localhost"
			resp, err := app.Test(req)
			require.NoError(t, err)
			defer resp.Body.Close()

			assert.Equal(t, tc.wantStatus, resp.StatusCode)
			mockStore.AssertExpectations(t)
		})
	}
}

// TestRequireEditorOrAdminMiddleware_AdmitsAgentServiceIdentity verifies the
// kc-agent service identity (#25490) passes the editor gate without a user
// row: it authenticates via the shared agent token on the narrow
// agent-token POST allow-list, so there is no user to look up. The events it
// ingests are stored under the "system" user by the handler either way.
func TestRequireEditorOrAdminMiddleware_AdmitsAgentServiceIdentity(t *testing.T) {
	t.Parallel()

	mockStore := &teststore.MockStore{}

	app := fiber.New()
	app.Post("/edit", func(c *fiber.Ctx) error {
		c.Locals("userID", uuid.Nil)
		c.Locals("githubLogin", middleware.AgentServiceIdentity)
		return c.Next()
	}, RequireEditorOrAdminMiddleware(mockStore), func(c *fiber.Ctx) error {
		return c.SendStatus(http.StatusOK)
	})

	req := httptest.NewRequest(http.MethodPost, "/edit", nil)
	req.Host = "localhost"
	resp, err := app.Test(req)
	require.NoError(t, err)
	defer resp.Body.Close()

	assert.Equal(t, http.StatusOK, resp.StatusCode, "kc-agent service identity must pass the editor gate without a user lookup")
	// No GetUser call may be made: the service identity is admitted on
	// identity alone.
	mockStore.AssertNotCalled(t, "GetUser", mock.Anything, mock.Anything)
}
