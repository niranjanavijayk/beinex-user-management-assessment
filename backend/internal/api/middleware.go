package api

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"log/slog"
	"net"
	"net/http"
	"runtime/debug"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/your-org/beinex-users/backend/internal/model"
	"github.com/your-org/beinex-users/backend/internal/store"
	"github.com/your-org/beinex-users/backend/internal/token"
)

type Middleware func(http.Handler) http.Handler

// Chain wraps h so that the FIRST middleware is the outermost (runs first).
func Chain(h http.Handler, mws ...Middleware) http.Handler {
	for i := len(mws) - 1; i >= 0; i-- {
		h = mws[i](h)
	}
	return h
}

type ctxKey int

const (
	keyRequestID ctxKey = iota
	keyPrincipal
)

// Principal is what Auth puts in the request context.
type Principal struct {
	UserID string
	Role   model.Role
	Claims *token.Claims
}

func PrincipalFrom(ctx context.Context) (Principal, bool) {
	p, ok := ctx.Value(keyPrincipal).(Principal)
	return p, ok
}

func RequestIDFrom(ctx context.Context) string {
	s, _ := ctx.Value(keyRequestID).(string)
	return s
}

// ---- Recovery -------------------------------------------------------------

func Recovery(log *slog.Logger) Middleware {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			defer func() {
				if rec := recover(); rec != nil {
					if rec == http.ErrAbortHandler {
						panic(rec)
					}
					// Stack goes to the log only, never to the client.
					log.Error("panic recovered", "panic", rec, "stack", string(debug.Stack()), "request_id", RequestIDFrom(r.Context()))
					writeError(w, http.StatusInternalServerError, "internal_error", "Something went wrong.", nil)
				}
			}()
			next.ServeHTTP(w, r)
		})
	}
}

// ---- RequestID ------------------------------------------------------------

func RequestID() Middleware {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			id := r.Header.Get("X-Request-ID")
			if !validRequestID(id) {
				b := make([]byte, 8)
				_, _ = rand.Read(b)
				id = hex.EncodeToString(b)
			}
			w.Header().Set("X-Request-ID", id)
			next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), keyRequestID, id)))
		})
	}
}

func validRequestID(s string) bool {
	if s == "" || len(s) > 64 {
		return false
	}
	for _, c := range s {
		if !(c == '-' || c == '_' || c >= '0' && c <= '9' || c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z') {
			return false
		}
	}
	return true
}

// ---- Logger ---------------------------------------------------------------

type statusWriter struct {
	http.ResponseWriter
	status int
}

func (s *statusWriter) WriteHeader(c int) { s.status = c; s.ResponseWriter.WriteHeader(c) }
func (s *statusWriter) Write(b []byte) (int, error) {
	if s.status == 0 {
		s.status = http.StatusOK
	}
	return s.ResponseWriter.Write(b)
}
func (s *statusWriter) Unwrap() http.ResponseWriter { return s.ResponseWriter }

func Logger(log *slog.Logger) Middleware {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			start := time.Now()
			sw := &statusWriter{ResponseWriter: w}
			emit := func(status int) {
				log.Info("request", "method", r.Method, "path", r.URL.Path, "status", status,
					"duration_ms", float64(time.Since(start).Microseconds())/1000, "request_id", RequestIDFrom(r.Context()))
			}
			defer func() {
				if rec := recover(); rec != nil { // let Recovery (outer) answer; log it as 500
					emit(http.StatusInternalServerError)
					panic(rec)
				}
			}()
			next.ServeHTTP(sw, r)
			if sw.status == 0 {
				sw.status = http.StatusOK
			}
			emit(sw.status)
		})
	}
}

// ---- CORS -----------------------------------------------------------------

func CORS(origin string) Middleware {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			o := r.Header.Get("Origin")
			if o == "" {
				next.ServeHTTP(w, r)
				return
			}
			w.Header().Add("Vary", "Origin")
			preflight := r.Method == http.MethodOptions && r.Header.Get("Access-Control-Request-Method") != ""
			if o != origin {
				if preflight {
					writeError(w, http.StatusForbidden, "forbidden", "Origin not allowed.", nil)
					return
				}
				next.ServeHTTP(w, r) // no CORS headers: the browser blocks it
				return
			}
			h := w.Header()
			h.Set("Access-Control-Allow-Origin", o)
			h.Set("Access-Control-Expose-Headers", "ETag, Location, X-Total-Count, X-Request-ID, Retry-After")
			if preflight {
				h.Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
				h.Set("Access-Control-Allow-Headers", "Authorization, Content-Type, If-Match, X-Request-ID")
				h.Set("Access-Control-Max-Age", "600")
				w.WriteHeader(http.StatusNoContent)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

// ---- Auth -----------------------------------------------------------------

func Auth(tokens *token.Manager, users store.Store) Middleware {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			fail := func() {
				w.Header().Set("WWW-Authenticate", `Bearer realm="api"`)
				writeError(w, http.StatusUnauthorized, "unauthorized", "Please sign in to continue.", nil)
			}
			h := r.Header.Get("Authorization")
			if len(h) < 8 || !strings.EqualFold(h[:7], "Bearer ") {
				fail()
				return
			}
			claims, err := tokens.Parse(strings.TrimSpace(h[7:]))
			if err != nil {
				fail()
				return
			}
			// Re-check the account so deleted/deactivated users and role changes apply immediately.
			u, err := users.Get(claims.Sub)
			if err != nil || u.Status != model.StatusActive {
				fail()
				return
			}
			p := Principal{UserID: u.ObjectID, Role: u.Role, Claims: claims}
			next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), keyPrincipal, p)))
		})
	}
}

// ---- RequireRole ----------------------------------------------------------

func RequireRole(roles ...model.Role) Middleware {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			p, ok := PrincipalFrom(r.Context())
			if !ok || !slices.Contains(roles, p.Role) {
				writeError(w, http.StatusForbidden, "forbidden", "You do not have permission to do that.", nil)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

// RequireSelfOrAdmin guards /users/{id}/avatar: the owner or an admin only.
func RequireSelfOrAdmin() Middleware {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			p, ok := PrincipalFrom(r.Context())
			if !ok || (p.Role != model.RoleAdmin && p.UserID != r.PathValue("id")) {
				writeError(w, http.StatusForbidden, "forbidden", "You can only change your own photo.", nil)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

// ---- BodyLimit ------------------------------------------------------------

const (
	JSONLimit  = 1 << 20
	PhotoLimit = 2 << 20
	// multipart framing (boundaries, headers) on top of a 2 MB file
	multipartOverhead = 4 << 10
)

func BodyLimit() Middleware {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			limit := int64(JSONLimit)
			if r.Method == http.MethodPut && strings.HasSuffix(r.URL.Path, "/avatar") {
				limit = PhotoLimit + multipartOverhead
			}
			if r.ContentLength > limit { // fail fast, before reading anything
				tooLarge(w)
				return
			}
			r.Body = http.MaxBytesReader(w, r.Body, limit) // chunked bodies are cut off while reading
			next.ServeHTTP(w, r)
		})
	}
}

// ---- RateLimit ------------------------------------------------------------

// RateLimit allows at most `limit` requests per `window` per client IP and path.
func RateLimit(limit int, window time.Duration, now func() time.Time) Middleware {
	var mu sync.Mutex
	hits := map[string][]time.Time{}
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			ip, _, err := net.SplitHostPort(r.RemoteAddr)
			if err != nil {
				ip = r.RemoteAddr
			}
			key := ip + " " + r.URL.Path
			t := now()
			mu.Lock()
			recent := hits[key][:0]
			for _, h := range hits[key] {
				if t.Sub(h) < window {
					recent = append(recent, h)
				}
			}
			if len(recent) >= limit {
				hits[key] = recent
				retry := int(recent[0].Add(window).Sub(t).Seconds()) + 1
				mu.Unlock()
				w.Header().Set("Retry-After", strconv.Itoa(retry))
				writeError(w, http.StatusTooManyRequests, "rate_limited", "Too many attempts. Try again in a minute.", nil)
				return
			}
			hits[key] = append(recent, t)
			mu.Unlock()
			next.ServeHTTP(w, r)
		})
	}
}
