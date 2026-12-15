// Package store defines the persistence contract and an in-memory implementation.
// A Postgres implementation can be dropped in behind the same interface.
package store

import (
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/your-org/beinex-users/backend/internal/model"
)

var (
	ErrNotFound        = errors.New("not found")
	ErrEmailTaken      = errors.New("email taken")
	ErrVersionConflict = errors.New("version conflict")
	ErrBadCursor       = errors.New("bad cursor")
)

type ListFilter struct {
	Q        string
	Roles    []model.Role
	Statuses []model.Status
	Cursor   string
	Limit    int
}

type Store interface {
	Create(u *model.User) (*model.User, error)
	Get(id string) (*model.User, error)
	GetByEmail(email string) (*model.User, error)
	// Update applies fn atomically. ifVersion 0 skips the optimistic check.
	Update(id string, ifVersion int, bump bool, fn func(*model.User)) (*model.User, error)
	List(f ListFilter) (items []*model.User, next string, total int, err error)
	Delete(id string) error
	Restore(id string) (*model.User, error)
	SetAvatar(id string, data []byte, contentType string) (*model.User, error)
	Avatar(id string) (data []byte, contentType string, ok bool)
	DeleteAvatar(id string) error
}

type avatar struct {
	data []byte
	ct   string
}

type Memory struct {
	mu      sync.RWMutex
	users   map[string]*model.User
	avatars map[string]avatar
	now     func() time.Time
}

func NewMemory() *Memory {
	return &Memory{users: map[string]*model.User{}, avatars: map[string]avatar{}, now: time.Now}
}

func NewID() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:])
}

func clone(u *model.User) *model.User { c := *u; return &c }

// emailTaken includes soft-deleted users so that Restore can never collide.
func (m *Memory) emailTaken(email, exceptID string) bool {
	for id, u := range m.users {
		if id != exceptID && u.Email == email {
			return true
		}
	}
	return false
}

func (m *Memory) Create(u *model.User) (*model.User, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.emailTaken(u.Email, "") {
		return nil, ErrEmailTaken
	}
	c := clone(u)
	if c.ObjectID == "" {
		c.ObjectID = NewID()
	}
	now := m.now().UTC()
	if c.CreatedAt.IsZero() {
		c.CreatedAt = now
	}
	c.UpdatedAt = c.CreatedAt
	c.Version = 1
	m.users[c.ObjectID] = c
	return clone(c), nil
}

func (m *Memory) Get(id string) (*model.User, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	u, ok := m.users[id]
	if !ok || u.DeletedAt != nil {
		return nil, ErrNotFound
	}
	return clone(u), nil
}

func (m *Memory) GetByEmail(email string) (*model.User, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	for _, u := range m.users {
		if u.Email == email && u.DeletedAt == nil {
			return clone(u), nil
		}
	}
	return nil, ErrNotFound
}

func (m *Memory) Update(id string, ifVersion int, bump bool, fn func(*model.User)) (*model.User, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	cur, ok := m.users[id]
	if !ok || cur.DeletedAt != nil {
		return nil, ErrNotFound
	}
	if ifVersion != 0 && ifVersion != cur.Version {
		return nil, ErrVersionConflict
	}
	next := clone(cur)
	fn(next)
	if next.Email != cur.Email && m.emailTaken(next.Email, id) {
		return nil, ErrEmailTaken
	}
	if bump {
		next.Version++
	}
	next.UpdatedAt = m.now().UTC()
	m.users[id] = next
	return clone(next), nil
}

func (m *Memory) List(f ListFilter) ([]*model.User, string, int, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	q := strings.ToLower(strings.TrimSpace(f.Q))
	var all []*model.User
	for _, u := range m.users {
		if u.DeletedAt != nil {
			continue
		}
		if q != "" && !strings.Contains(strings.ToLower(u.FullName+" "+u.Email+" "+u.Department), q) {
			continue
		}
		if len(f.Roles) > 0 && !hasRole(f.Roles, u.Role) {
			continue
		}
		if len(f.Statuses) > 0 && !hasStatus(f.Statuses, u.Status) {
			continue
		}
		all = append(all, u)
	}
	// Newest first; ID breaks ties so the keyset cursor is stable.
	sort.Slice(all, func(i, j int) bool {
		if !all[i].CreatedAt.Equal(all[j].CreatedAt) {
			return all[i].CreatedAt.After(all[j].CreatedAt)
		}
		return all[i].ObjectID > all[j].ObjectID
	})
	total := len(all)
	start := 0
	if f.Cursor != "" {
		ts, id, err := decodeCursor(f.Cursor)
		if err != nil {
			return nil, "", 0, ErrBadCursor
		}
		start = sort.Search(len(all), func(i int) bool {
			c := all[i].CreatedAt.UnixNano()
			return c < ts || (c == ts && all[i].ObjectID < id)
		})
	}
	limit := f.Limit
	if limit <= 0 {
		limit = 20
	}
	end := start + limit
	next := ""
	if end < len(all) {
		last := all[end-1]
		next = encodeCursor(last.CreatedAt.UnixNano(), last.ObjectID)
	} else {
		end = len(all)
	}
	out := make([]*model.User, 0, end-start)
	for _, u := range all[start:end] {
		out = append(out, clone(u))
	}
	return out, next, total, nil
}

func hasRole(l []model.Role, r model.Role) bool {
	for _, x := range l {
		if x == r {
			return true
		}
	}
	return false
}
func hasStatus(l []model.Status, s model.Status) bool {
	for _, x := range l {
		if x == s {
			return true
		}
	}
	return false
}

func encodeCursor(ts int64, id string) string {
	return base64.RawURLEncoding.EncodeToString([]byte(strconv.FormatInt(ts, 10) + "|" + id))
}

func decodeCursor(c string) (int64, string, error) {
	b, err := base64.RawURLEncoding.DecodeString(c)
	if err != nil {
		return 0, "", ErrBadCursor
	}
	p := strings.SplitN(string(b), "|", 2)
	if len(p) != 2 {
		return 0, "", ErrBadCursor
	}
	ts, err := strconv.ParseInt(p[0], 10, 64)
	if err != nil {
		return 0, "", ErrBadCursor
	}
	return ts, p[1], nil
}

func (m *Memory) Delete(id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	u, ok := m.users[id]
	if !ok || u.DeletedAt != nil {
		return ErrNotFound
	}
	t := m.now().UTC()
	u.DeletedAt = &t
	return nil
}

func (m *Memory) Restore(id string) (*model.User, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	u, ok := m.users[id]
	if !ok || u.DeletedAt == nil {
		return nil, ErrNotFound
	}
	u.DeletedAt = nil
	u.UpdatedAt = m.now().UTC()
	return clone(u), nil
}

func (m *Memory) SetAvatar(id string, data []byte, ct string) (*model.User, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	u, ok := m.users[id]
	if !ok || u.DeletedAt != nil {
		return nil, ErrNotFound
	}
	m.avatars[id] = avatar{data: data, ct: ct}
	// The avatar changes independently of the profile fields, so the version (ETag) is untouched.
	u.AvatarURL = fmt.Sprintf("/api/v1/users/%s/avatar?v=%d", id, m.now().UnixNano())
	u.UpdatedAt = m.now().UTC()
	return clone(u), nil
}

func (m *Memory) Avatar(id string) ([]byte, string, bool) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	a, ok := m.avatars[id]
	if u := m.users[id]; u == nil || u.DeletedAt != nil {
		return nil, "", false
	}
	return a.data, a.ct, ok
}

func (m *Memory) DeleteAvatar(id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	u, ok := m.users[id]
	if !ok || u.DeletedAt != nil {
		return ErrNotFound
	}
	delete(m.avatars, id)
	u.AvatarURL = ""
	u.UpdatedAt = m.now().UTC()
	return nil
}
