package api

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestAuth401(t *testing.T) {
	e := newEnv(t)
	for name, hdr := range map[string]map[string]string{
		"no header":    nil,
		"wrong scheme": {"Authorization": "Basic abc"},
		"garbage":      {"Authorization": "Bearer not.a.jwt"},
	} {
		r := e.do("GET", "/api/v1/users", "", nil, hdr)
		if r.StatusCode != 401 || r.errCode() != "unauthorized" {
			t.Errorf("%s: want 401 got %d", name, r.StatusCode)
		}
	}
	// a signed token for a user who no longer exists is also refused
	tk := e.tok(e.member)
	e.do("DELETE", "/api/v1/users/"+e.member.ObjectID, e.tok(e.admin), nil, nil)
	if r := e.do("GET", "/api/v1/users", tk, nil, nil); r.StatusCode != 401 {
		t.Errorf("deleted user's token: want 401 got %d", r.StatusCode)
	}
}

func TestRequireRole403(t *testing.T) {
	e := newEnv(t)
	id := e.member.ObjectID
	cases := []struct {
		name, method, path, tok string
		body                    any
		want                    int
	}{
		{"member cannot create", "POST", "/api/v1/users", e.tok(e.member), validUser("a@b.com"), 403},
		{"member cannot update", "PUT", "/api/v1/users/" + id, e.tok(e.member), validUser("member@x.com"), 403},
		{"member cannot patch", "PATCH", "/api/v1/users/" + id, e.tok(e.member), map[string]any{"phone": "1"}, 403},
		{"manager cannot delete", "DELETE", "/api/v1/users/" + id, e.tok(e.manager), nil, 403},
		{"member cannot delete", "DELETE", "/api/v1/users/" + id, e.tok(e.member), nil, 403},
		{"manager can create", "POST", "/api/v1/users", e.tok(e.manager), validUser("a@b.com"), 201},
		{"admin can delete", "DELETE", "/api/v1/users/" + id, e.tok(e.admin), nil, 204},
	}
	for _, c := range cases {
		if r := e.do(c.method, c.path, c.tok, c.body, nil); r.StatusCode != c.want {
			t.Errorf("%s: want %d got %d %s", c.name, c.want, r.StatusCode, r.body)
		}
	}
}

func TestBodyLimit413(t *testing.T) {
	e := newEnv(t)
	big := []byte(`{"full_name":"` + strings.Repeat("a", JSONLimit+10) + `"}`)
	if r := e.do("POST", "/api/v1/users", e.tok(e.admin), big, nil); r.StatusCode != 413 || r.errCode() != "payload_too_large" {
		t.Fatalf("json: want 413 got %d", r.StatusCode)
	}
	body, ct := multipartBody("file", "big.png", append(pngBytes(200, 200), make([]byte, PhotoLimit+100)...))
	r := e.do("PUT", "/api/v1/users/"+e.member.ObjectID+"/avatar", e.tok(e.member), body, map[string]string{"Content-Type": ct})
	if r.StatusCode != 413 {
		t.Fatalf("photo: want 413 got %d", r.StatusCode)
	}
	// a 1.5 MB photo is fine for the photo route even though it is over the 1 MB JSON limit
	ok, ct2 := multipartBody("file", "ok.png", append(pngBytes(200, 200), make([]byte, 1_500_000)...))
	if r := e.do("PUT", "/api/v1/users/"+e.member.ObjectID+"/avatar", e.tok(e.member), ok, map[string]string{"Content-Type": ct2}); r.StatusCode != 200 {
		t.Fatalf("1.5 MB photo: want 200 got %d %s", r.StatusCode, r.body)
	}
}

func TestRateLimit429(t *testing.T) {
	e := newEnv(t)
	creds := map[string]any{"email": "ghost@x.com", "password": "Whatever1"}
	for i := 1; i <= 5; i++ {
		if r := e.do("POST", "/api/v1/auth/login", "", creds, nil); r.StatusCode != 401 {
			t.Fatalf("attempt %d: want 401 got %d", i, r.StatusCode)
		}
	}
	r := e.do("POST", "/api/v1/auth/login", "", creds, nil)
	if r.StatusCode != 429 || r.Header.Get("Retry-After") == "" || r.errCode() != "rate_limited" {
		t.Fatalf("6th attempt: want 429 + Retry-After, got %d %v", r.StatusCode, r.Header)
	}
}

func TestRateLimitWindowExpires(t *testing.T) {
	now := time.Now()
	h := RateLimit(2, time.Minute, func() time.Time { return now })(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
	call := func() int {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest("POST", "/x", nil)
		req.RemoteAddr = "1.2.3.4:5000"
		h.ServeHTTP(rec, req)
		return rec.Code
	}
	if call() != 200 || call() != 200 || call() != 429 {
		t.Fatal("limit not enforced")
	}
	now = now.Add(61 * time.Second)
	if call() != 200 {
		t.Fatal("window should have reset")
	}
}

func TestRecoveryCleanPanic500(t *testing.T) {
	e := newEnv(t)
	boom := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { panic("secret internal detail") })
	h := Chain(boom, Recovery(slogOf(e)), RequestID(), Logger(slogOf(e)))
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest("GET", "/boom", nil))
	body := rec.Body.String()
	if rec.Code != 500 || strings.Contains(body, "secret") || strings.Contains(body, "goroutine") || strings.Contains(body, ".go:") {
		t.Fatalf("panic must give a clean 500, got %d %s", rec.Code, body)
	}
	if !strings.Contains(body, `"code":"internal_error"`) {
		t.Fatalf("not the standard error shape: %s", body)
	}
	if !strings.Contains(e.logs.String(), "secret internal detail") {
		t.Fatal("the panic must still be logged server-side")
	}
}

func TestRequestIDAndLogger(t *testing.T) {
	e := newEnv(t)
	r := e.do("GET", "/api/v1/auth/me", "", nil, map[string]string{"X-Request-ID": "abc-123"})
	if r.Header.Get("X-Request-ID") != "abc-123" {
		t.Fatal("incoming id must be echoed")
	}
	if r := e.do("GET", "/api/v1/auth/me", "", nil, nil); len(r.Header.Get("X-Request-ID")) < 8 {
		t.Fatal("an id must be created when missing")
	}
	if r := e.do("GET", "/api/v1/auth/me", "", nil, map[string]string{"X-Request-ID": "bad id <script>"}); strings.Contains(r.Header.Get("X-Request-ID"), "bad") {
		t.Fatal("unsafe ids must be replaced")
	}
	for _, k := range []string{`"method":"GET"`, `"path":"/api/v1/auth/me"`, `"status":401`, `"duration_ms"`, `"request_id":"abc-123"`} {
		if !strings.Contains(e.logs.String(), k) {
			t.Errorf("log line lacks %s", k)
		}
	}
}

func TestCORS(t *testing.T) {
	e := newEnv(t)
	r := e.do("OPTIONS", "/api/v1/users", "", nil, map[string]string{"Origin": origin, "Access-Control-Request-Method": "PUT"})
	if r.StatusCode != 204 || r.Header.Get("Access-Control-Allow-Origin") != origin || !strings.Contains(r.Header.Get("Access-Control-Allow-Headers"), "If-Match") {
		t.Fatalf("preflight: %d %v", r.StatusCode, r.Header)
	}
	r = e.do("GET", "/api/v1/users", e.tok(e.member), nil, map[string]string{"Origin": origin})
	if ex := r.Header.Get("Access-Control-Expose-Headers"); !strings.Contains(ex, "ETag") || !strings.Contains(ex, "X-Total-Count") || !strings.Contains(ex, "Location") {
		t.Fatalf("expose headers: %q", ex)
	}
	r = e.do("OPTIONS", "/api/v1/users", "", nil, map[string]string{"Origin": "http://evil.example", "Access-Control-Request-Method": "GET"})
	if r.StatusCode != 403 || r.Header.Get("Access-Control-Allow-Origin") != "" {
		t.Fatalf("foreign origin must be refused: %d", r.StatusCode)
	}
}
