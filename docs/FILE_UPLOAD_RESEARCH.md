# Research: profile-photo upload (approach, requirements, what was built)

The brief asks for `PUT /users/:id/avatar` (multipart, field `file`, JPG/PNG/WebP only **checked by bytes**, ≤ 2 MB, ≥ 128×128 px,
413 when too big, only the user or an admin), `GET`/`DELETE` of the photo, and one Angular upload component with five states
(empty, dragging, uploading with progress, done, rejected). This note records what was researched and how it maps to the code.

## 1. Transport: why `multipart/form-data`
| Option | Verdict |
|---|---|
| **multipart/form-data** | Chosen (required by brief). Binary-safe, streamed by browsers, native `FormData`, supports upload progress through XHR. |
| Base64 in JSON | ~33 % bigger, whole payload in memory, no progress. Rejected. |
| Raw body (`PUT` image bytes) | Efficient but loses filename and is awkward for forms. Not chosen. |
| Pre-signed URL to object storage | Best at scale; needs cloud storage, out of scope. Listed as an improvement. |

## 2. Server-side requirements and how they are met (`backend/internal/api/avatar.go`, `middleware.go`)
| Risk | Technique | Where |
|---|---|---|
| Huge uploads exhaust memory/disk | `BodyLimit` middleware: reject early on `Content-Length`, and wrap the body with `http.MaxBytesReader` so chunked bodies are cut off too. 2 MB (+4 KB multipart framing) for the photo route, 1 MB for JSON. → **413** | `BodyLimit` |
| Memory use while parsing | `ParseMultipartForm(1 MB)`: larger parts spill to temp files; `MultipartForm.RemoveAll()` afterwards | `putAvatar` |
| Spoofed extension or `Content-Type` header | **Never trust the filename or the client header.** Read the magic bytes: JPEG `FF D8 FF`, PNG `89 50 4E 47 0D 0A 1A 0A`, WebP `RIFF….WEBP`. Anything else → **415** | `sniffImage` |
| Polyglot / corrupt files | After the magic-number check, `image.DecodeConfig` (stdlib) must parse the header; WebP size is read from the VP8/VP8L/VP8X chunk. Dimensions < 128 px → **422** | `sniffImage`, `webpSize` |
| Stored XSS via served file | Stored type = *detected* type; served with that `Content-Type`, `X-Content-Type-Options: nosniff`; SVG is not accepted at all | `getAvatar` |
| Path traversal via filename | The filename is never used for storage; the file lives under the user id | `Memory.SetAvatar` |
| Anyone changing anyone's photo | `RequireSelfOrAdmin` middleware (owner or admin), declared on the route, not in the handler | `middleware.go` |
| Stale cache after replace | `avatar_url` carries `?v=<timestamp>` | `Memory.SetAvatar` |

Why not `http.DetectContentType`? It sniffs the first 512 bytes and is fine, but it reports WebP and cannot give dimensions; an
explicit allow-list of three signatures is stricter and easier to test.

## 3. Browser requirements (`frontend/src/app/shared/photo-upload.component.ts`, `core/image-check.ts`)
* **Progress**: `HttpRequest('PUT', url, FormData, { reportProgress: true })` emits `HttpEventType.UploadProgress`; unsubscribing aborts the XHR (the **Cancel** link).
* **Drag and drop**: `dragover` (must `preventDefault()` or the browser opens the file), `dragleave` (ignore leaves into child nodes), `drop` → `dataTransfer.files[0]`. A visually hidden `<input type=file accept="image/jpeg,image/png,image/webp">` keeps it keyboard accessible.
* **Validate before sending**: size, magic bytes (`file.slice(0,12).arrayBuffer()`), dimensions (`createImageBitmap`). The server repeats every check because client checks are only UX.
* **Do not set `Content-Type` manually**: the browser must add the multipart boundary itself.
* **`<img src>` cannot send `Authorization`**, and the photo route needs a signed-in user. So photos are fetched as a `Blob` through `HttpClient` (so `authInterceptor` adds the header) and shown via an object URL (`UserAvatarComponent`); object URLs are revoked on destroy.
* **Two modes in ONE component**: *immediate* (user exists: Edit panel) and *deferred* (Registration, Add panel: the file is validated, kept, and uploaded right after the user is created).

## 4. Status codes
200 updated user · 204 removed · 403 not owner/admin · 404 unknown user or no photo · 413 too large · 415 not JPG/PNG/WebP · 422 too small / missing `file` field.

## 5. Not done (production hardening)
Virus scanning, re-encoding images (strips EXIF/GPS and any appended payload), object storage + CDN, resumable uploads for big files, per-user upload quotas.
