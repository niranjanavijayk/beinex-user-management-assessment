package api

import (
	"time"

	"github.com/your-org/beinex-users/backend/internal/model"
)

// Seed creates the optional bootstrap admin and demo users (see README: environment variables).
func (s *Server) Seed() {
	if s.Cfg.SeedAdminEmail != "" && s.Cfg.SeedAdminPassword != "" {
		_, _ = s.Store.Create(&model.User{
			FullName: "Maya Thomas", Email: s.Cfg.SeedAdminEmail, Department: "Internal Audit",
			Role: model.RoleAdmin, Status: model.StatusActive, PasswordHash: s.mustHash(s.Cfg.SeedAdminPassword),
		})
	}
	if !s.Cfg.SeedDemo {
		return
	}
	hash := s.mustHash("Demo12345") // one shared hash: seeding stays fast
	type d struct {
		name, dept string
		role       model.Role
		status     model.Status
	}
	people := []d{
		{"Rahul Nair", "Finance", "manager", "active"}, {"Sara Ali", "IT", "admin", "active"},
		{"Omar Haddad", "Compliance", "member", "inactive"}, {"Anita Joseph", "Human Resources", "member", "active"},
		{"David Kurian", "Operations", "manager", "active"}, {"Priya Menon", "Finance", "member", "active"},
		{"Liam Carter", "IT", "member", "active"}, {"Noor Rahman", "Compliance", "manager", "active"},
		{"Arjun Pillai", "Operations", "member", "inactive"}, {"Fatima Khan", "Human Resources", "member", "active"},
		{"Kevin Mathew", "Treasury", "member", "active"}, {"Elena Petrova", "Internal Audit", "admin", "active"},
		{"Zaid Mansour", "Finance", "member", "active"}, {"Hannah Lee", "IT", "member", "active"},
		{"Vikram Das", "Treasury", "manager", "active"}, {"Mariam Yusuf", "Compliance", "member", "active"},
		{"Tom Jacob", "Operations", "member", "active"}, {"Aisha Noor", "Human Resources", "member", "inactive"},
		{"Ravi Shankar", "IT", "member", "active"}, {"Julia Fernandes", "Finance", "admin", "active"},
		{"Sam Wilson", "Operations", "member", "active"}, {"Lena Abbas", "Internal Audit", "member", "active"},
		{"Nikhil Varma", "Treasury", "member", "active"},
	}
	base := s.Now().UTC().Add(-90 * 24 * time.Hour)
	for i, p := range people {
		active := s.Now().UTC().Add(-time.Duration((i*7)%200+1) * time.Hour)
		_, _ = s.Store.Create(&model.User{
			FullName: p.name, Email: emailFor(p.name), Department: p.dept, Role: p.role, Status: p.status,
			Phone: "+971 50 123 " + pad4(1000+i), PasswordHash: hash, LastActiveAt: &active,
			CreatedAt: base.Add(time.Duration(len(people)-i) * 80 * time.Hour),
		})
	}
}

func emailFor(name string) string {
	out := make([]rune, 0, len(name)+12)
	for _, r := range name {
		switch {
		case r == ' ':
			out = append(out, '.')
		case r >= 'A' && r <= 'Z':
			out = append(out, r+32)
		default:
			out = append(out, r)
		}
	}
	return string(out) + "@beinex.com"
}

func pad4(n int) string {
	s := []byte("0000")
	for i := 3; i >= 0; i-- {
		s[i] = byte('0' + n%10)
		n /= 10
	}
	return string(s)
}
