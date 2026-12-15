// Package api wires the HTTP routes, middleware and handlers.
package api

import (
	"log/slog"
	"net/http"
	"time"

	"github.com/your-org/beinex-users/backend/internal/config"
	"github.com/your-org/beinex-users/backend/internal/model"
	"github.com/your-org/beinex-users/backend/internal/store"
	"github.com/your-org/beinex-users/backend/internal/token"
)

type Server struct {
	Cfg    config.Config
	Store  store.Store
	Tokens *token.Manager
	Log    *slog.Logger
	// dummyHash lets login take the same time for unknown emails (no user enumeration by timing).
	dummyHash string
	Now       func() time.Time
}

func New(cfg config.Config, st store.Store, tokens *token.Manager, log *slog.Logger) *Server {
	s := &Server{Cfg: cfg, Store: st, Tokens: tokens, Log: log, Now: time.Now}
	s.dummyHash = s.mustHash("not-a-real-password-0")
	return s
}

const base = "/api/v1"

// Handler returns the fully wired router.
// Global order: Recovery → RequestID → Logger → CORS.
// Per route:   Auth → RequireRole → BodyLimit → RateLimit (only the pieces a route needs).
func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()

	auth := Auth(s.Tokens, s.Store)
	body := BodyLimit()
	limiter := RateLimit(5, time.Minute, s.Now)
	manage := RequireRole(model.RoleAdmin, model.RoleManager)
	adminOnly := RequireRole(model.RoleAdmin)
	selfOrAdmin := RequireSelfOrAdmin()

	// public (rate-limited)
	mux.Handle("POST "+base+"/auth/register", Chain(http.HandlerFunc(s.register), body, limiter))
	mux.Handle("POST "+base+"/auth/login", Chain(http.HandlerFunc(s.login), body, limiter))

	// signed in
	mux.Handle("GET "+base+"/auth/me", Chain(http.HandlerFunc(s.me), auth))
	mux.Handle("POST "+base+"/auth/logout", Chain(http.HandlerFunc(s.logout), auth))
	mux.Handle("GET "+base+"/users", Chain(http.HandlerFunc(s.listUsers), auth))
	mux.Handle("GET "+base+"/users/{id}", Chain(http.HandlerFunc(s.getUser), auth))
	mux.Handle("GET "+base+"/users/{id}/avatar", Chain(http.HandlerFunc(s.getAvatar), auth))

	// admin / manager
	mux.Handle("POST "+base+"/users", Chain(http.HandlerFunc(s.createUser), auth, manage, body))
	mux.Handle("PUT "+base+"/users/{id}", Chain(http.HandlerFunc(s.putUser), auth, manage, body))
	mux.Handle("PATCH "+base+"/users/{id}", Chain(http.HandlerFunc(s.patchUser), auth, manage, body))

	// admin only
	mux.Handle("DELETE "+base+"/users/{id}", Chain(http.HandlerFunc(s.deleteUser), auth, adminOnly))
	mux.Handle("POST "+base+"/users/{id}/restore", Chain(http.HandlerFunc(s.restoreUser), auth, adminOnly)) // extension: powers the "Undo" toast

	// self or admin
	mux.Handle("PUT "+base+"/users/{id}/avatar", Chain(http.HandlerFunc(s.putAvatar), auth, selfOrAdmin, body))
	mux.Handle("DELETE "+base+"/users/{id}/avatar", Chain(http.HandlerFunc(s.deleteAvatar), auth, selfOrAdmin))

	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		writeError(w, http.StatusNotFound, "not_found", "Route not found.", nil)
	})

	return Chain(mux, Recovery(s.Log), RequestID(), Logger(s.Log), CORS(s.Cfg.CORSOrigin))
}
