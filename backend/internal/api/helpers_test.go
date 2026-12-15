package api

import (
	"bytes"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"golang.org/x/crypto/bcrypt"

	"github.com/your-org/beinex-users/backend/internal/config"
	"github.com/your-org/beinex-users/backend/internal/model"
	"github.com/your-org/beinex-users/backend/internal/store"
	"github.com/your-org/beinex-users/backend/internal/token"
)

const origin = "http://localhost:4200"

type env struct {
	t      *testing.T
	srv    *httptest.Server
	st     *store.Memory
	tokens *token.Manager
	admin, manager, member *model.User
	logs   *bytes.Buffer
}

func newEnv(t *testing.T) *env {
	t.Helper()
	cfg := config.Config{CORSOrigin: origin, JWTSecret: "0123456789abcdef0123456789abcdef", TokenTTL: time.Hour, BcryptCost: bcrypt.MinCost}
	st := store.NewMemory()
	tm := token.NewManager(cfg.JWTSecret, cfg.TokenTTL)
	logs := &bytes.Buffer{}
	s := New(cfg, st, tm, slog.New(slog.NewJSONHandler(logs, nil)))
	e := &env{t: t, st: st, tokens: tm, logs: logs}
	mk := func(name, email string, role model.Role) *model.User {
		u, err := st.Create(&model.User{FullName: name, Email: email, Role: role, Status: model.StatusActive, PasswordHash: s.mustHash("Passw0rdX")})
		if err != nil {
			t.Fatal(err)
		}
		return u
	}
	e.admin = mk("Ada Admin", "admin@x.com", model.RoleAdmin)
	e.manager = mk("Mia Manager", "manager@x.com", model.RoleManager)
	e.member = mk("Max Member", "member@x.com", model.RoleMember)
	e.srv = httptest.NewServer(s.Handler())
	t.Cleanup(e.srv.Close)
	return e
}

func (e *env) tok(u *model.User) string {
	tk, _ := e.tokens.Issue(u.ObjectID, string(u.Role))
	return tk
}

type resp struct {
	*http.Response
	body []byte
}

func (r resp) json(v any) {
	if err := json.Unmarshal(r.body, v); err != nil {
		panic(err.Error() + ": " + string(r.body))
	}
}

func (r resp) errCode() string {
	var b struct{ Error struct{ Code string } }
	r.json(&b)
	return b.Error.Code
}

func (e *env) do(method, path, tok string, body any, hdr map[string]string) resp {
	e.t.Helper()
	var rd io.Reader
	if b, ok := body.([]byte); ok {
		rd = bytes.NewReader(b)
	} else if body != nil {
		b, _ := json.Marshal(body)
		rd = bytes.NewReader(b)
	}
	req, _ := http.NewRequest(method, e.srv.URL+path, rd)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if tok != "" {
		req.Header.Set("Authorization", "Bearer "+tok)
	}
	for k, v := range hdr {
		req.Header.Set(k, v)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		e.t.Fatal(err)
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(res.Body)
	return resp{res, b}
}

func pngBytes(w, h int) []byte {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for x := 0; x < w; x++ {
		img.Set(x, 0, color.RGBA{R: 255, A: 255})
	}
	var b bytes.Buffer
	_ = png.Encode(&b, img)
	return b.Bytes()
}

func multipartBody(field, filename string, data []byte) ([]byte, string) {
	var b bytes.Buffer
	mw := multipart.NewWriter(&b)
	fw, _ := mw.CreateFormFile(field, filename)
	_, _ = fw.Write(data)
	_ = mw.Close()
	return b.Bytes(), mw.FormDataContentType()
}

func slogOf(e *env) *slog.Logger { return slog.New(slog.NewJSONHandler(e.logs, nil)) }
