// Package config reads all settings from environment variables.
package config

import (
	"crypto/rand"
	"encoding/hex"
	"log/slog"
	"os"
	"strings"
	"time"
)

type Config struct {
	Port              string
	CORSOrigin        string
	JWTSecret         string
	TokenTTL          time.Duration
	SeedAdminEmail    string
	SeedAdminPassword string
	SeedDemo          bool
	BcryptCost        int
}

func get(k, def string) string {
	if v := strings.TrimSpace(os.Getenv(k)); v != "" {
		return v
	}
	return def
}

func Load() Config {
	ttl, err := time.ParseDuration(get("TOKEN_TTL", "8h"))
	if err != nil {
		ttl = 8 * time.Hour
	}
	c := Config{
		Port:              get("PORT", "8080"),
		CORSOrigin:        get("CORS_ORIGIN", "http://localhost:4200"),
		JWTSecret:         get("JWT_SECRET", ""),
		TokenTTL:          ttl,
		SeedAdminEmail:    strings.ToLower(get("SEED_ADMIN_EMAIL", "")),
		SeedAdminPassword: get("SEED_ADMIN_PASSWORD", ""),
		SeedDemo:          get("SEED_DEMO_USERS", "false") == "true",
		BcryptCost:        10,
	}
	if len(c.JWTSecret) < 32 {
		b := make([]byte, 32)
		_, _ = rand.Read(b)
		c.JWTSecret = hex.EncodeToString(b)
		slog.Warn("JWT_SECRET missing or shorter than 32 chars: using a random one; sessions reset on restart")
	}
	return c
}
