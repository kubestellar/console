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
// The admit keys on the dedicated unforgeable marker the agent-token branch
// sets, not the githubLogin string.
func TestRequireEditorOrAdminMiddleware_AdmitsAgentServiceIdentity(t *testing.T) {
	t.Parallel()

	mockStore := &teststore.MockStore{}

	app := fiber.New()
	app.Post("/edit", func(c *fiber.Ctx) error {
		c.Locals("userID", uuid.Nil)
		c.Locals("githubLogin", middleware.AgentServiceIdentity)
		// Only the agent-token branch of JWTAuth can set this marker.
		c.Locals("agentServiceAuth", true)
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

// TestRequireEditorOrAdminMiddleware_RejectsSpoofedServiceIdentityLogin pins
// the #25551 spoof: a user JWT can carry any github_login claim, including
// the exact AgentServiceIdentity string (GitHub logins are
// first-come-first-served and the name is unreserved), so a request whose
// login equals the service identity WITHOUT the agent-token marker must be
// rejected 403, never admitted by the login-string compare this replaces.
// Red-first: on pristine main the login-string admit returned 200 here.
func TestRequireEditorOrAdminMiddleware_RejectsSpoofedServiceIdentityLogin(t *testing.T) {
	t.Parallel()

	mockStore := &teststore.MockStore{}

	app := fiber.New()
	// Shape of a spoofed request after JWTAuth: a parsed user JWT set
	// userID and githubLogin from its claims. The attacker registered the
	// GitHub username "kc-agent-service", so the claim carries that value,
	// but the agent-token marker is absent — only the shared-token branch
	// can set it.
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

	assert.Equal(t, http.StatusForbidden, resp.StatusCode,
		"a JWT claiming the service-identity login without the agent-token marker is the spoof, and must be 403")
	mockStore.AssertNotCalled(t, "GetUser", mock.Anything, mock.Anything)
}

// TestRequireEditorOrAdminMiddleware_RejectsServiceLoginWithRealUserID pins
// the realistic spoof shape: the attacker has a real user row (they signed
// in normally), so userID is their UUID and githubLogin is the registered
// "kc-agent-service" name. The login-string admit would have passed them
// through with no user lookup at all; the marker gate must 403.
func TestRequireEditorOrAdminMiddleware_RejectsServiceLoginWithRealUserID(t *testing.T) {
	t.Parallel()

	mockStore := &teststore.MockStore{}
	attackerID := uuid.New()

	app := fiber.New()
	app.Post("/edit", func(c *fiber.Ctx) error {
		c.Locals("userID", attackerID)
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

	assert.Equal(t, http.StatusForbidden, resp.StatusCode,
		"a real user row whose GitHub login collides with the service identity must not pass the editor gate by name")
	mockStore.AssertNotCalled(t, "GetUser", mock.Anything, mock.Anything)
}
