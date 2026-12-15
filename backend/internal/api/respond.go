package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/your-org/beinex-users/backend/internal/store"
)

// Every error response has the shape {"error":{"code","message","fields?"}}.
type errorBody struct {
	Code    string            `json:"code"`
	Message string            `json:"message"`
	Fields  map[string]string `json:"fields,omitempty"`
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeError(w http.ResponseWriter, status int, code, msg string, fields map[string]string) {
	writeJSON(w, status, map[string]errorBody{"error": {Code: code, Message: msg, Fields: fields}})
}

func writeValidation(w http.ResponseWriter, fields map[string]string) {
	writeError(w, http.StatusUnprocessableEntity, "validation_failed", "Some fields are invalid.", fields)
}

// decodeJSON reads the body; it answers 413 / 400 itself and returns false on failure.
func decodeJSON(w http.ResponseWriter, r *http.Request, dst any) bool {
	if err := json.NewDecoder(r.Body).Decode(dst); err != nil {
		var mbe *http.MaxBytesError
		if errors.As(err, &mbe) {
			tooLarge(w)
		} else {
			writeError(w, http.StatusBadRequest, "bad_request", "Request body must be valid JSON.", nil)
		}
		return false
	}
	return true
}

func tooLarge(w http.ResponseWriter) {
	writeError(w, http.StatusRequestEntityTooLarge, "payload_too_large", "The request body is too large.", nil)
}

// storeError maps persistence errors to HTTP answers.
func storeError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, store.ErrNotFound):
		writeError(w, http.StatusNotFound, "not_found", "User not found.", nil)
	case errors.Is(err, store.ErrEmailTaken):
		writeValidation(w, map[string]string{"email": "An account with this email already exists."})
	case errors.Is(err, store.ErrVersionConflict):
		writeError(w, http.StatusPreconditionFailed, "version_conflict", "This user was changed by someone else. Reload the latest version.", nil)
	case errors.Is(err, store.ErrBadCursor):
		writeValidation(w, map[string]string{"cursor": "Invalid cursor."})
	default:
		writeError(w, http.StatusInternalServerError, "internal_error", "Something went wrong.", nil)
	}
}

func etag(version int) string { return `"` + strconv.Itoa(version) + `"` }

// parseIfMatch returns (version, present, valid).
func parseIfMatch(r *http.Request) (int, bool, bool) {
	h := strings.TrimSpace(r.Header.Get("If-Match"))
	if h == "" {
		return 0, false, true
	}
	h = strings.Trim(strings.TrimPrefix(h, "W/"), `"`)
	v, err := strconv.Atoi(h)
	if err != nil || v < 1 {
		return 0, true, false
	}
	return v, true, true
}
