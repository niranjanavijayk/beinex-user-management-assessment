package api

import (
	"net/http"
	"strconv"
	"strings"

	"golang.org/x/crypto/bcrypt"

	"github.com/your-org/beinex-users/backend/internal/model"
	"github.com/your-org/beinex-users/backend/internal/store"
)

func (s *Server) listUsers(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	f := store.ListFilter{Q: q.Get("q"), Cursor: q.Get("cursor"), Limit: 20}
	errs := map[string]string{}
	for _, v := range splitCSV(q.Get("role")) {
		if model.CheckRole(model.Role(v)) != "" {
			errs["role"] = "Unknown role."
		}
		f.Roles = append(f.Roles, model.Role(v))
	}
	for _, v := range splitCSV(q.Get("status")) {
		if model.CheckStatus(model.Status(v)) != "" {
			errs["status"] = "Unknown status."
		}
		f.Statuses = append(f.Statuses, model.Status(v))
	}
	if l := q.Get("limit"); l != "" {
		n, err := strconv.Atoi(l)
		if err != nil || n < 1 || n > 100 {
			errs["limit"] = "Limit must be between 1 and 100."
		}
		f.Limit = n
	}
	if len(errs) > 0 {
		writeValidation(w, errs)
		return
	}
	items, next, total, err := s.Store.List(f)
	if err != nil {
		storeError(w, err)
		return
	}
	w.Header().Set("X-Total-Count", strconv.Itoa(total))
	var nc any
	if next != "" {
		nc = next
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "next_cursor": nc})
}

func splitCSV(s string) []string {
	var out []string
	for _, p := range strings.Split(s, ",") {
		if p = strings.TrimSpace(p); p != "" {
			out = append(out, p)
		}
	}
	return out
}

func (s *Server) getUser(w http.ResponseWriter, r *http.Request) {
	u, err := s.Store.Get(r.PathValue("id"))
	if err != nil {
		storeError(w, err)
		return
	}
	w.Header().Set("ETag", etag(u.Version))
	writeJSON(w, http.StatusOK, u)
}

func (s *Server) createUser(w http.ResponseWriter, r *http.Request) {
	var in model.UserInput
	if !decodeJSON(w, r, &in) {
		return
	}
	in.Normalize()
	if f := in.Validate(false, false); len(f) > 0 {
		writeValidation(w, f)
		return
	}
	pw := in.Password
	if pw == "" { // no e-mail service in this project: an unguessable password the user must reset
		pw = store.NewID() + store.NewID()[:8]
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(pw[:min(len(pw), 72)]), s.Cfg.BcryptCost)
	if err != nil {
		storeError(w, err)
		return
	}
	u, err := s.Store.Create(&model.User{
		FullName: in.FullName, Email: in.Email, Phone: in.Phone, Department: in.Department,
		Role: in.Role, Status: in.Status, PasswordHash: string(hash),
	})
	if err != nil {
		storeError(w, err)
		return
	}
	w.Header().Set("Location", base+"/users/"+u.ObjectID)
	w.Header().Set("ETag", etag(u.Version))
	writeJSON(w, http.StatusCreated, u)
}

func (s *Server) putUser(w http.ResponseWriter, r *http.Request) {
	var in model.UserInput
	if !decodeJSON(w, r, &in) {
		return
	}
	in.Normalize()
	if f := in.Validate(true, false); len(f) > 0 {
		writeValidation(w, f)
		return
	}
	s.update(w, r, func(u *model.User) {
		u.FullName, u.Email, u.Phone, u.Department = in.FullName, in.Email, in.Phone, in.Department
		u.Role, u.Status = in.Role, in.Status
	})
}

func (s *Server) patchUser(w http.ResponseWriter, r *http.Request) {
	var p model.UserPatch
	if !decodeJSON(w, r, &p) {
		return
	}
	p.Normalize()
	if f := p.Validate(); len(f) > 0 {
		writeValidation(w, f)
		return
	}
	s.update(w, r, func(u *model.User) {
		if p.FullName != nil {
			u.FullName = *p.FullName
		}
		if p.Email != nil {
			u.Email = *p.Email
		}
		if p.Phone != nil {
			u.Phone = *p.Phone
		}
		if p.Department != nil {
			u.Department = *p.Department
		}
		if p.Role != nil {
			u.Role = *p.Role
		}
		if p.Status != nil {
			u.Status = *p.Status
		}
	})
}

func (s *Server) update(w http.ResponseWriter, r *http.Request, fn func(*model.User)) {
	ifv, _, valid := parseIfMatch(r)
	if !valid {
		writeError(w, http.StatusBadRequest, "bad_request", "If-Match must be an ETag returned by the API.", nil)
		return
	}
	u, err := s.Store.Update(r.PathValue("id"), ifv, true, fn)
	if err != nil {
		storeError(w, err)
		return
	}
	w.Header().Set("ETag", etag(u.Version))
	writeJSON(w, http.StatusOK, u)
}

func (s *Server) deleteUser(w http.ResponseWriter, r *http.Request) {
	if err := s.Store.Delete(r.PathValue("id")); err != nil {
		storeError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) restoreUser(w http.ResponseWriter, r *http.Request) {
	u, err := s.Store.Restore(r.PathValue("id"))
	if err != nil {
		storeError(w, err)
		return
	}
	w.Header().Set("ETag", etag(u.Version))
	writeJSON(w, http.StatusOK, u)
}
