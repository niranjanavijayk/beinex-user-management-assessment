// Package token issues and verifies HS256 JWT access tokens and keeps a revocation list.
// Only the standard library is used: HS256 is ~40 lines and easy to audit.
package token

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"
	"sync"
	"time"
)

var ErrInvalid = errors.New("invalid token")

type Claims struct {
	Sub  string `json:"sub"`
	Role string `json:"role"`
	JTI  string `json:"jti"`
	Iat  int64  `json:"iat"`
	Exp  int64  `json:"exp"`
}

type Manager struct {
	secret  []byte
	ttl     time.Duration
	now     func() time.Time
	mu      sync.Mutex
	revoked map[string]int64 // jti -> exp
}

func NewManager(secret string, ttl time.Duration) *Manager {
	return &Manager{secret: []byte(secret), ttl: ttl, now: time.Now, revoked: map[string]int64{}}
}

var b64 = base64.RawURLEncoding

func (m *Manager) sign(msg string) string {
	h := hmac.New(sha256.New, m.secret)
	h.Write([]byte(msg))
	return b64.EncodeToString(h.Sum(nil))
}

func (m *Manager) Issue(userID, role string) (string, error) {
	jti := make([]byte, 12)
	if _, err := rand.Read(jti); err != nil {
		return "", err
	}
	now := m.now()
	payload, _ := json.Marshal(Claims{Sub: userID, Role: role, JTI: hex.EncodeToString(jti), Iat: now.Unix(), Exp: now.Add(m.ttl).Unix()})
	head := b64.EncodeToString([]byte(`{"alg":"HS256","typ":"JWT"}`))
	msg := head + "." + b64.EncodeToString(payload)
	return msg + "." + m.sign(msg), nil
}

func (m *Manager) Parse(tok string) (*Claims, error) {
	parts := strings.Split(tok, ".")
	if len(parts) != 3 {
		return nil, ErrInvalid
	}
	if !hmac.Equal([]byte(m.sign(parts[0]+"."+parts[1])), []byte(parts[2])) {
		return nil, ErrInvalid
	}
	hb, err := b64.DecodeString(parts[0])
	if err != nil {
		return nil, ErrInvalid
	}
	var head struct{ Alg string `json:"alg"` }
	if json.Unmarshal(hb, &head) != nil || head.Alg != "HS256" {
		return nil, ErrInvalid
	}
	pb, err := b64.DecodeString(parts[1])
	if err != nil {
		return nil, ErrInvalid
	}
	var c Claims
	if json.Unmarshal(pb, &c) != nil || c.Sub == "" || c.Exp <= m.now().Unix() {
		return nil, ErrInvalid
	}
	m.mu.Lock()
	_, gone := m.revoked[c.JTI]
	m.mu.Unlock()
	if gone {
		return nil, ErrInvalid
	}
	return &c, nil
}

// Revoke blocks the token until it would have expired anyway; expired entries are pruned.
func (m *Manager) Revoke(c *Claims) {
	m.mu.Lock()
	defer m.mu.Unlock()
	now := m.now().Unix()
	for k, exp := range m.revoked {
		if exp <= now {
			delete(m.revoked, k)
		}
	}
	m.revoked[c.JTI] = c.Exp
}
