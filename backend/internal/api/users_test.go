package api

import (
	"net/http"
	"testing"

	"github.com/your-org/beinex-users/backend/internal/model"
)

func validUser(email string) map[string]any {
	return map[string]any{"full_name": "Anita Joseph", "email": email, "phone": "+971 50 123", "department": "HR", "role": "member", "status": "active"}
}

func TestCreateUser(t *testing.T) {
	e := newEnv(t)
	r := e.do("POST", "/api/v1/users", e.tok(e.manager), validUser("Anita@X.com"), nil)
	if r.StatusCode != 201 {
		t.Fatalf("want 201 got %d %s", r.StatusCode, r.body)
	}
	var u model.User
	r.json(&u)
	if u.Email != "anita@x.com" || u.Version != 1 || r.Header.Get("Location") == "" || r.Header.Get("ETag") != `"1"` {
		t.Fatalf("bad create response: %+v %v", u, r.Header)
	}
}

func TestCreateValidationAndDuplicate(t *testing.T) {
	e := newEnv(t)
	r := e.do("POST", "/api/v1/users", e.tok(e.admin), map[string]any{"full_name": "A", "email": "nope", "phone": "abc", "role": "boss"}, nil)
	if r.StatusCode != 422 {
		t.Fatalf("want 422 got %d", r.StatusCode)
	}
	var b struct{ Error struct{ Fields map[string]string } }
	r.json(&b)
	for _, f := range []string{"full_name", "email", "phone", "role"} {
		if b.Error.Fields[f] == "" {
			t.Errorf("missing field error %q: %v", f, b.Error.Fields)
		}
	}
	r = e.do("POST", "/api/v1/users", e.tok(e.admin), validUser("member@x.com"), nil)
	r.json(&b)
	if r.StatusCode != 422 || b.Error.Fields["email"] == "" {
		t.Fatalf("duplicate email must be a field error: %d %s", r.StatusCode, r.body)
	}
}

func TestGetUserAndETag(t *testing.T) {
	e := newEnv(t)
	r := e.do("GET", "/api/v1/users/"+e.member.ObjectID, e.tok(e.member), nil, nil)
	if r.StatusCode != 200 || r.Header.Get("ETag") != `"1"` {
		t.Fatalf("got %d %v", r.StatusCode, r.Header)
	}
	if r := e.do("GET", "/api/v1/users/nope", e.tok(e.member), nil, nil); r.StatusCode != 404 {
		t.Fatalf("want 404 got %d", r.StatusCode)
	}
}

func TestListSearchFilterPagination(t *testing.T) {
	e := newEnv(t)
	for i := 0; i < 5; i++ {
		body := validUser("p" + string(rune('a'+i)) + "@x.com")
		body["full_name"] = "Person " + string(rune('A'+i))
		e.do("POST", "/api/v1/users", e.tok(e.admin), body, nil)
	}
	r := e.do("GET", "/api/v1/users?limit=3", e.tok(e.member), nil, nil)
	var page struct {
		Items      []model.User `json:"items"`
		NextCursor *string      `json:"next_cursor"`
	}
	r.json(&page)
	if r.Header.Get("X-Total-Count") != "8" || len(page.Items) != 3 || page.NextCursor == nil {
		t.Fatalf("bad page 1: total=%s items=%d next=%v", r.Header.Get("X-Total-Count"), len(page.Items), page.NextCursor)
	}
	seen := map[string]bool{}
	for _, u := range page.Items {
		seen[u.ObjectID] = true
	}
	r = e.do("GET", "/api/v1/users?limit=3&cursor="+*page.NextCursor, e.tok(e.member), nil, nil)
	r.json(&page)
	for _, u := range page.Items {
		if seen[u.ObjectID] {
			t.Fatal("cursor page repeated an item")
		}
	}
	var f struct{ Items []model.User }
	e.do("GET", "/api/v1/users?q=PERSON%20c", e.tok(e.member), nil, nil).json(&f)
	if len(f.Items) != 1 {
		t.Fatalf("search: want 1 got %d", len(f.Items))
	}
	r = e.do("GET", "/api/v1/users?role=admin,manager&status=active", e.tok(e.member), nil, nil)
	if r.Header.Get("X-Total-Count") != "2" {
		t.Fatalf("filter total: %s", r.Header.Get("X-Total-Count"))
	}
	if r := e.do("GET", "/api/v1/users?role=wizard", e.tok(e.member), nil, nil); r.StatusCode != 422 {
		t.Fatalf("bad filter should be 422, got %d", r.StatusCode)
	}
}

func TestPutHonoursIfMatch(t *testing.T) {
	e := newEnv(t)
	path := "/api/v1/users/" + e.member.ObjectID
	body := validUser("member@x.com")
	body["full_name"] = "Max Renamed"
	r := e.do("PUT", path, e.tok(e.manager), body, map[string]string{"If-Match": `"1"`})
	if r.StatusCode != 200 || r.Header.Get("ETag") != `"2"` {
		t.Fatalf("PUT: %d %s", r.StatusCode, r.body)
	}
	r = e.do("PUT", path, e.tok(e.manager), body, map[string]string{"If-Match": `"1"`}) // stale
	if r.StatusCode != 412 || r.errCode() != "version_conflict" {
		t.Fatalf("want 412 got %d %s", r.StatusCode, r.body)
	}
	delete(body, "role") // PUT replaces everything: role is required
	if r := e.do("PUT", path, e.tok(e.manager), body, nil); r.StatusCode != 422 {
		t.Fatalf("PUT without role: want 422 got %d", r.StatusCode)
	}
}

func TestPatchHonoursIfMatch(t *testing.T) {
	e := newEnv(t)
	path := "/api/v1/users/" + e.member.ObjectID
	r := e.do("PATCH", path, e.tok(e.admin), map[string]any{"status": "inactive"}, map[string]string{"If-Match": `"1"`})
	var u model.User
	r.json(&u)
	if r.StatusCode != 200 || u.Status != model.StatusInactive || u.FullName != "Max Member" || u.Version != 2 {
		t.Fatalf("PATCH: %d %s", r.StatusCode, r.body)
	}
	if r := e.do("PATCH", path, e.tok(e.admin), map[string]any{"phone": "1"}, map[string]string{"If-Match": `"1"`}); r.StatusCode != 412 {
		t.Fatalf("want 412 got %d", r.StatusCode)
	}
	if r := e.do("PATCH", path, e.tok(e.admin), map[string]any{}, nil); r.StatusCode != 422 {
		t.Fatalf("empty patch: want 422 got %d", r.StatusCode)
	}
}

func TestDeleteIsSoftAndRestorable(t *testing.T) {
	e := newEnv(t)
	path := "/api/v1/users/" + e.member.ObjectID
	if r := e.do("DELETE", path, e.tok(e.admin), nil, nil); r.StatusCode != 204 {
		t.Fatalf("want 204 got %d", r.StatusCode)
	}
	if r := e.do("GET", path, e.tok(e.admin), nil, nil); r.StatusCode != 404 {
		t.Fatalf("deleted user must 404, got %d", r.StatusCode)
	}
	if r := e.do("DELETE", path, e.tok(e.admin), nil, nil); r.StatusCode != 404 {
		t.Fatalf("second delete must 404, got %d", r.StatusCode)
	}
	if r := e.do("DELETE", "/api/v1/users/unknown", e.tok(e.admin), nil, nil); r.StatusCode != 404 {
		t.Fatalf("unknown id must 404, got %d", r.StatusCode)
	}
	if r := e.do("POST", path+"/restore", e.tok(e.admin), nil, nil); r.StatusCode != 200 {
		t.Fatalf("restore: %d", r.StatusCode)
	}
	if r := e.do("GET", path, e.tok(e.admin), nil, nil); r.StatusCode != 200 {
		t.Fatalf("restored user must be readable, got %d", r.StatusCode)
	}
}

func TestAuthFlow(t *testing.T) {
	e := newEnv(t)
	reg := map[string]any{"full_name": "New Person", "email": "new@x.com", "password": "Str0ngPass"}
	r := e.do("POST", "/api/v1/auth/register", "", reg, nil)
	var out struct {
		User  model.User
		Token string
	}
	r.json(&out)
	if r.StatusCode != 201 || out.Token == "" || out.User.Role != model.RoleMember {
		t.Fatalf("register: %d %s", r.StatusCode, r.body)
	}
	if r := e.do("GET", "/api/v1/auth/me", out.Token, nil, nil); r.StatusCode != 200 {
		t.Fatalf("me: %d", r.StatusCode)
	}
	if r := e.do("POST", "/api/v1/auth/logout", out.Token, nil, nil); r.StatusCode != 204 {
		t.Fatalf("logout: %d", r.StatusCode)
	}
	if r := e.do("GET", "/api/v1/auth/me", out.Token, nil, nil); r.StatusCode != 401 {
		t.Fatalf("revoked token must be 401, got %d", r.StatusCode)
	}
	// login: wrong password and unknown email give the same answer
	a := e.do("POST", "/api/v1/auth/login", "", map[string]any{"email": "new@x.com", "password": "WrongPass1"}, nil)
	b := e.do("POST", "/api/v1/auth/login", "", map[string]any{"email": "ghost@x.com", "password": "WrongPass1"}, nil)
	if a.StatusCode != 401 || b.StatusCode != 401 || string(a.body) != string(b.body) {
		t.Fatalf("login errors must be identical: %s vs %s", a.body, b.body)
	}
	if r := e.do("POST", "/api/v1/auth/login", "", map[string]any{"email": "new@x.com", "password": "Str0ngPass"}, nil); r.StatusCode != 200 {
		t.Fatalf("login: %d %s", r.StatusCode, r.body)
	}
	if r := e.do("POST", "/api/v1/auth/register", "", map[string]any{"full_name": "Dup", "email": "new@x.com", "password": "Str0ngPass"}, nil); r.StatusCode != 422 {
		t.Fatalf("duplicate register: %d", r.StatusCode)
	}
	if r := e.do("POST", "/api/v1/auth/register", "", map[string]any{"full_name": "Weak", "email": "w@x.com", "password": "short"}, nil); r.StatusCode != 422 {
		t.Fatalf("weak password: %d", r.StatusCode)
	}
}

func TestAvatarLifecycle(t *testing.T) {
	e := newEnv(t)
	path := "/api/v1/users/" + e.member.ObjectID + "/avatar"
	up := func(tok, name string, data []byte) resp {
		body, ct := multipartBody("file", name, data)
		return e.do("PUT", path, tok, body, map[string]string{"Content-Type": ct})
	}
	if r := up(e.tok(e.member), "me.png", pngBytes(200, 200)); r.StatusCode != 200 {
		t.Fatalf("upload: %d %s", r.StatusCode, r.body)
	}
	r := e.do("GET", path, e.tok(e.manager), nil, nil)
	if r.StatusCode != 200 || r.Header.Get("Content-Type") != "image/png" {
		t.Fatalf("serve: %d %s", r.StatusCode, r.Header.Get("Content-Type"))
	}
	// the name says .png but the bytes are text → rejected by content, not by name
	if r := up(e.tok(e.member), "evil.png", []byte("<script>alert(1)</script>")); r.StatusCode != 415 {
		t.Fatalf("text disguised as png: want 415 got %d", r.StatusCode)
	}
	if r := up(e.tok(e.member), "tiny.png", pngBytes(10, 10)); r.StatusCode != 422 {
		t.Fatalf("too small: want 422 got %d", r.StatusCode)
	}
	if r := up(e.tok(e.manager), "x.png", pngBytes(200, 200)); r.StatusCode != 403 {
		t.Fatalf("manager changing someone else's photo: want 403 got %d", r.StatusCode)
	}
	if r := up(e.tok(e.admin), "x.png", pngBytes(200, 200)); r.StatusCode != 200 {
		t.Fatalf("admin may change any photo: %d", r.StatusCode)
	}
	if r := e.do("DELETE", path, e.tok(e.member), nil, nil); r.StatusCode != 204 {
		t.Fatalf("delete avatar: %d", r.StatusCode)
	}
	if r := e.do("GET", path, e.tok(e.member), nil, nil); r.StatusCode != 404 {
		t.Fatalf("after delete: want 404 got %d", r.StatusCode)
	}
}

func TestWebPSizeParser(t *testing.T) {
	b := make([]byte, 30)
	copy(b, "RIFF")
	copy(b[8:], "WEBPVP8L")
	b[20] = 0x2f
	// width-1 = 199, height-1 = 149 → bits = 199 | 149<<14
	bits := uint32(199) | uint32(149)<<14
	b[21], b[22], b[23], b[24] = byte(bits), byte(bits>>8), byte(bits>>16), byte(bits>>24)
	mime, w, h, err := sniffImage(b)
	if err != nil || mime != "image/webp" || w != 200 || h != 150 {
		t.Fatalf("got %s %dx%d %v", mime, w, h, err)
	}
}

func TestUnknownRouteJSON404(t *testing.T) {
	e := newEnv(t)
	if r := e.do("GET", "/api/v1/nope", "", nil, nil); r.StatusCode != http.StatusNotFound || r.errCode() != "not_found" {
		t.Fatalf("got %d", r.StatusCode)
	}
}
