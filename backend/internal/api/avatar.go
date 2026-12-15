package api

import (
	"bytes"
	"encoding/binary"
	"errors"
	"image"
	_ "image/jpeg" // register decoders for image.DecodeConfig
	_ "image/png"
	"io"
	"net/http"
)

const (
	minSide = 128
)

// sniffImage decides the type from the file's BYTES (magic numbers), never from its name or the
// client-supplied Content-Type. It returns the MIME type and the pixel size.
func sniffImage(b []byte) (mime string, w, h int, err error) {
	switch {
	case len(b) >= 3 && b[0] == 0xFF && b[1] == 0xD8 && b[2] == 0xFF:
		mime = "image/jpeg"
	case len(b) >= 8 && bytes.Equal(b[:8], []byte("\x89PNG\r\n\x1a\n")):
		mime = "image/png"
	case len(b) >= 12 && string(b[:4]) == "RIFF" && string(b[8:12]) == "WEBP":
		mime = "image/webp"
	default:
		return "", 0, 0, errors.New("unsupported")
	}
	if mime == "image/webp" {
		w, h, ok := webpSize(b)
		if !ok {
			return "", 0, 0, errors.New("corrupt")
		}
		return mime, w, h, nil
	}
	cfg, _, derr := image.DecodeConfig(bytes.NewReader(b)) // also proves the header is a real image
	if derr != nil {
		return "", 0, 0, errors.New("corrupt")
	}
	return mime, cfg.Width, cfg.Height, nil
}

// webpSize reads the canvas size from the three WebP container variants (lossy, lossless, extended).
func webpSize(b []byte) (w, h int, ok bool) {
	if len(b) < 30 {
		return 0, 0, false
	}
	switch string(b[12:16]) {
	case "VP8 ":
		if b[23] != 0x9d || b[24] != 0x01 || b[25] != 0x2a {
			return 0, 0, false
		}
		return int(binary.LittleEndian.Uint16(b[26:28]) & 0x3fff), int(binary.LittleEndian.Uint16(b[28:30]) & 0x3fff), true
	case "VP8L":
		if b[20] != 0x2f {
			return 0, 0, false
		}
		bits := binary.LittleEndian.Uint32(b[21:25])
		return int(bits&0x3fff) + 1, int((bits>>14)&0x3fff) + 1, true
	case "VP8X":
		return (int(b[24]) | int(b[25])<<8 | int(b[26])<<16) + 1, (int(b[27]) | int(b[28])<<8 | int(b[29])<<16) + 1, true
	}
	return 0, 0, false
}

func (s *Server) putAvatar(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if _, err := s.Store.Get(id); err != nil {
		storeError(w, err)
		return
	}
	if err := r.ParseMultipartForm(1 << 20); err != nil { // >1 MB spills to temp files, not RAM
		var mbe *http.MaxBytesError
		if errors.As(err, &mbe) {
			tooLarge(w)
			return
		}
		writeValidation(w, map[string]string{"file": "Send the photo as multipart/form-data in the field \"file\"."})
		return
	}
	if r.MultipartForm != nil {
		defer r.MultipartForm.RemoveAll()
	}
	file, hdr, err := r.FormFile("file")
	if err != nil {
		writeValidation(w, map[string]string{"file": "A photo is required (field \"file\")."})
		return
	}
	defer file.Close()
	if hdr.Size > PhotoLimit {
		tooLarge(w)
		return
	}
	data, err := io.ReadAll(io.LimitReader(file, PhotoLimit+1))
	if err != nil || len(data) > PhotoLimit {
		tooLarge(w)
		return
	}
	mime, iw, ih, err := sniffImage(data)
	if err != nil {
		writeError(w, http.StatusUnsupportedMediaType, "unsupported_media_type", "Use a JPG, PNG or WebP image up to 2 MB.", map[string]string{"file": "Not a JPG, PNG or WebP image."})
		return
	}
	if iw < minSide || ih < minSide {
		writeValidation(w, map[string]string{"file": "The image must be at least 128 × 128 px."})
		return
	}
	u, err := s.Store.SetAvatar(id, data, mime)
	if err != nil {
		storeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, u)
}

func (s *Server) getAvatar(w http.ResponseWriter, r *http.Request) {
	data, ct, ok := s.Store.Avatar(r.PathValue("id"))
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "No photo.", nil)
		return
	}
	w.Header().Set("Content-Type", ct)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "private, max-age=300")
	_, _ = w.Write(data)
}

func (s *Server) deleteAvatar(w http.ResponseWriter, r *http.Request) {
	if err := s.Store.DeleteAvatar(r.PathValue("id")); err != nil {
		storeError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
