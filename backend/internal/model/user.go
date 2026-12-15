// Package model holds the User entity and its validation rules (Appendix A2).
package model

import (
	"net/mail"
	"regexp"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

type Role string
type Status string

const (
	RoleAdmin   Role = "admin"
	RoleManager Role = "manager"
	RoleMember  Role = "member"

	StatusActive   Status = "active"
	StatusInactive Status = "inactive"
)

type User struct {
	ObjectID     string     `json:"object_id"`
	FullName     string     `json:"full_name"`
	Email        string     `json:"email"`
	Phone        string     `json:"phone"`
	Department   string     `json:"department"`
	Role         Role       `json:"role"`
	Status       Status     `json:"status"`
	AvatarURL    string     `json:"avatar_url"`
	Version      int        `json:"version"`
	CreatedAt    time.Time  `json:"created_at"`
	UpdatedAt    time.Time  `json:"updated_at"`
	LastActiveAt *time.Time `json:"last_active_at"`

	PasswordHash string     `json:"-"`
	DeletedAt    *time.Time `json:"-"`
}

// UserInput is the body of POST (create), PUT (replace) and /auth/register.
type UserInput struct {
	FullName   string `json:"full_name"`
	Email      string `json:"email"`
	Phone      string `json:"phone"`
	Department string `json:"department"`
	Role       Role   `json:"role"`
	Status     Status `json:"status"`
	Password   string `json:"password"`
}

// UserPatch is the body of PATCH: only the fields that are present change.
type UserPatch struct {
	FullName   *string `json:"full_name"`
	Email      *string `json:"email"`
	Phone      *string `json:"phone"`
	Department *string `json:"department"`
	Role       *Role   `json:"role"`
	Status     *Status `json:"status"`
}

var phoneRe = regexp.MustCompile(`^[0-9 +()\-]*$`)

func (in *UserInput) Normalize() {
	in.FullName = strings.TrimSpace(in.FullName)
	in.Email = strings.ToLower(strings.TrimSpace(in.Email))
	in.Phone = strings.TrimSpace(in.Phone)
	in.Department = strings.TrimSpace(in.Department)
}

func (p *UserPatch) Normalize() {
	trim := func(s *string, lower bool) {
		if s == nil {
			return
		}
		*s = strings.TrimSpace(*s)
		if lower {
			*s = strings.ToLower(*s)
		}
	}
	trim(p.FullName, false)
	trim(p.Email, true)
	trim(p.Phone, false)
	trim(p.Department, false)
}

func CheckFullName(s string) string {
	n := utf8.RuneCountInString(s)
	switch {
	case n == 0:
		return "Full name is required."
	case n < 2 || n > 120:
		return "Full name must be 2 to 120 characters."
	}
	return ""
}

func CheckEmail(s string) string {
	if s == "" {
		return "Email is required."
	}
	a, err := mail.ParseAddress(s)
	at := strings.LastIndex(s, "@")
	if err != nil || a.Address != s || len(s) > 254 || at < 1 || !strings.Contains(s[at+1:], ".") {
		return "Enter a valid email address."
	}
	return ""
}

func CheckPhone(s string) string {
	if !phoneRe.MatchString(s) || len(s) > 30 {
		return "Phone may only contain digits, spaces and + ( ) -"
	}
	return ""
}

func CheckDepartment(s string) string {
	if utf8.RuneCountInString(s) > 80 {
		return "Department must be 80 characters or fewer."
	}
	return ""
}

func CheckRole(r Role) string {
	switch r {
	case RoleAdmin, RoleManager, RoleMember:
		return ""
	}
	return "Role must be admin, manager or member."
}

func CheckStatus(s Status) string {
	switch s {
	case StatusActive, StatusInactive:
		return ""
	}
	return "Status must be active or inactive."
}

// CheckPassword: 8-72 bytes (bcrypt limit), upper, lower and a digit.
func CheckPassword(p string) string {
	if len(p) < 8 || len(p) > 72 {
		return "Password must be 8 to 72 characters."
	}
	var up, lo, di bool
	for _, r := range p {
		switch {
		case unicode.IsUpper(r):
			up = true
		case unicode.IsLower(r):
			lo = true
		case unicode.IsDigit(r):
			di = true
		}
	}
	if !up || !lo || !di {
		return "Password needs an upper-case letter, a lower-case letter and a number."
	}
	return ""
}

// Validate returns one message per invalid field. full=true is PUT (role+status required);
// otherwise empty role/status get their defaults. needPassword is true for /auth/register.
func (in *UserInput) Validate(full, needPassword bool) map[string]string {
	f := map[string]string{}
	set := func(k, m string) {
		if m != "" {
			f[k] = m
		}
	}
	set("full_name", CheckFullName(in.FullName))
	set("email", CheckEmail(in.Email))
	set("phone", CheckPhone(in.Phone))
	set("department", CheckDepartment(in.Department))
	if in.Role == "" && !full {
		in.Role = RoleMember
	}
	if in.Status == "" && !full {
		in.Status = StatusActive
	}
	set("role", CheckRole(in.Role))
	set("status", CheckStatus(in.Status))
	if needPassword || in.Password != "" {
		set("password", CheckPassword(in.Password))
	}
	return f
}

func (p *UserPatch) Validate() map[string]string {
	f := map[string]string{}
	set := func(k, m string) {
		if m != "" {
			f[k] = m
		}
	}
	if p.FullName != nil {
		set("full_name", CheckFullName(*p.FullName))
	}
	if p.Email != nil {
		set("email", CheckEmail(*p.Email))
	}
	if p.Phone != nil {
		set("phone", CheckPhone(*p.Phone))
	}
	if p.Department != nil {
		set("department", CheckDepartment(*p.Department))
	}
	if p.Role != nil {
		set("role", CheckRole(*p.Role))
	}
	if p.Status != nil {
		set("status", CheckStatus(*p.Status))
	}
	if p.FullName == nil && p.Email == nil && p.Phone == nil && p.Department == nil && p.Role == nil && p.Status == nil {
		f["body"] = "Send at least one field to change."
	}
	return f
}
