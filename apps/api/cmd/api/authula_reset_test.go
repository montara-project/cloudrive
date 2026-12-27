package main

import (
	"context"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/Authula/authula/models"
	"github.com/Authula/authula/plugins/email-password/handlers"
	hooks "github.com/Authula/authula/plugins/email-password/services"
	"github.com/Authula/authula/plugins/email-password/types"
	"github.com/Authula/authula/plugins/email-password/usecases"
	"github.com/Authula/authula/services"
)

type resetStore struct {
	services.TokenService
}
type resetUsers struct{ services.UserService }
type resetRecords struct {
	services.VerificationService
	issued []string
}

func (s resetUsers) GetByEmail(_ context.Context, email string) (*models.User, error) {
	if email == "unknown@example.org" {
		return nil, nil
	}
	return &models.User{ID: strings.Split(email, "@")[0], Email: email}, nil
}
func (s *resetStore) Generate() (string, error) { return "token", nil }
func (s *resetStore) Hash(string) string        { return "hash" }
func (s *resetRecords) Create(_ context.Context, id, _ string, _ models.VerificationType, _ string, _ time.Duration) (*models.Verification, error) {
	s.issued = append(s.issued, id)
	return &models.Verification{}, nil
}

func TestPasswordResetOnlyForSession(t *testing.T) {
	store := new(resetRecords)
	var sent []string
	cfg := types.EmailPasswordPluginConfig{SendPasswordResetEmail: func(p types.SendPasswordResetEmailParams, _ *models.RequestContext) error {
		sent = append(sent, p.User.ID)
		return nil
	}}
	executor := hooks.NewServiceHookExecutor(&types.EmailPasswordServiceHooksConfig{PasswordReset: &types.PasswordResetServiceHooksConfig{BeforeRequestPasswordReset: requireOwnPasswordReset}}, nil, nil, nil)
	h := handlers.RequestPasswordResetHandler{UseCase: usecases.NewRequestPasswordResetUseCase(nil, &models.Config{}, cfg, resetUsers{}, store, new(resetStore), nil, nil, executor)}
	var message string
	for _, name := range []string{"unknown", "other", "other", "me"} {
		rc := &models.RequestContext{}
		ctx := models.NewContextWithRequestContext(t.Context(), rc)
		ctx = context.WithValue(ctx, models.ContextAuthActor, &models.Actor{ID: "me", Type: models.ActorUser})
		req := httptest.NewRequestWithContext(ctx, "POST", "/", strings.NewReader(`{"email":"`+name+`@example.org"}`))
		req.Header.Set("Content-Type", "application/json")
		h.Handler()(httptest.NewRecorder(), req)
		if rc.ResponseStatus != 200 || (message != "" && message != string(rc.ResponseBody)) {
			t.Fatal(rc.ResponseStatus, string(rc.ResponseBody))
		}
		message = string(rc.ResponseBody)
	}
	if strings.Join(store.issued, ",") != "me" || strings.Join(sent, ",") != "me" {
		t.Fatal(store.issued, sent)
	}
}
