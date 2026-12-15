package api

import (
	"net/http"
	"strings"

	"golang.org/x/crypto/bcrypt"

	"github.com/your-org/beinex-users/backend/internal/model"
)

func (s *Server) mustHash(pw string) string {
	h, err := bcrypt.GenerateFromPassword([]byte(pw), s.Cfg.BcryptCost)
	if err != nil {
		panic(err)
	}
	return string(h)
}

func (s *Server) touchActive(id string) *model.User {
	now := s.Now().UTC()
	u, err := s.Store.Update(id, 0, false, func(u *model.User) { u.LastActiveAt = &now })
	if err != nil {
		return nil
	}
	return u
}

func (s *Server) register(w http.ResponseWriter, r *http.Request) {
	var in model.UserInput
	if !decodeJSON(w, r, &in) {
		return
	}
	in.Normalize()
	in.Role, in.Status = model.RoleMember, model.StatusActive // sign-up can never choose a role
	if f := in.Validate(true, true); len(f) > 0 {
		writeValidation(w, f)
		return
	}
	u, err := s.Store.Create(&model.User{
		FullName: in.FullName, Email: in.Email, Phone: in.Phone, Department: in.Department,
		Role: in.Role, Status: in.Status, PasswordHash: s.mustHash(in.Password),
	})
	if err != nil {
		storeError(w, err)
		return
	}
	u = s.touchActive(u.ObjectID)
	tok, err := s.Tokens.Issue(u.ObjectID, string(u.Role))
	if err != nil {
		storeError(w, err)
		return
	}
	w.Header().Set("Location", base+"/users/"+u.ObjectID)
	writeJSON(w, http.StatusCreated, map[string]any{"user": u, "token": tok})
}

const badLogin = "Email or password is incorrect."

func (s *Server) login(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	email := strings.ToLower(strings.TrimSpace(in.Email))
	f := map[string]string{}
	if email == "" {
		f["email"] = "Email is required."
	}
	if in.Password == "" {
		f["password"] = "Password is required."
	}
	if len(f) > 0 {
		writeValidation(w, f)
		return
	}
	u, err := s.Store.GetByEmail(email)
	hash := s.dummyHash
	if err == nil {
		hash = u.PasswordHash
	}
	okPw := bcrypt.CompareHashAndPassword([]byte(hash), []byte(in.Password)) == nil
	// Unknown email, wrong password and deactivated account all look identical.
	if err != nil || !okPw || u.Status != model.StatusActive {
		writeError(w, http.StatusUnauthorized, "invalid_credentials", badLogin, nil)
		return
	}
	u = s.touchActive(u.ObjectID)
	tok, err := s.Tokens.Issue(u.ObjectID, string(u.Role))
	if err != nil {
		storeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": u, "token": tok})
}

func (s *Server) me(w http.ResponseWriter, r *http.Request) {
	p, _ := PrincipalFrom(r.Context())
	u, err := s.Store.Get(p.UserID)
	if err != nil {
		storeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, u)
}

func (s *Server) logout(w http.ResponseWriter, r *http.Request) {
	p, _ := PrincipalFrom(r.Context())
	s.Tokens.Revoke(p.Claims)
	w.WriteHeader(http.StatusNoContent)
}
