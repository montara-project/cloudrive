package handlers

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"mime"
	"path"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/lib/apperr"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

type poolMediaHandler struct {
	pools *poolHandler
	// media replaces PoolMediaSource type assertion in tests.
	media func(poolCheck) (connectors.PoolMediaSource, error)
}

func NewPoolMedia(a *app.Application) *poolMediaHandler {
	return &poolMediaHandler{pools: &poolHandler{app: a}}
}

func (h *poolMediaHandler) openMedia(c poolCheck) (connectors.PoolMediaSource, error) {
	if h.media != nil {
		return h.media(c)
	}
	src, ok := c.source.(connectors.PoolMediaSource)
	if !ok {
		return nil, connectors.ErrNotSupported
	}
	return src, nil
}

func (h *poolMediaHandler) setHeaders(c fiber.Ctx) {
	c.Set(fiber.HeaderCacheControl, "private, no-store")
	c.Set("X-Content-Type-Options", "nosniff")
}

func parsePoolItemID(raw, label string) (string, error) {
	id := strings.TrimSpace(raw)
	if id == "root" || !poolFolderID.MatchString(id) {
		return "", apperr.New(apperr.KindBadRequest, "Invalid %s", label)
	}
	return id, nil
}

func parsePoolItemName(raw string) (string, error) {
	name := strings.TrimSpace(raw)
	if !utf8.ValidString(name) || name == "" || name == "." || name == ".." ||
		utf8.RuneCountInString(name) > 255 ||
		strings.ContainsAny(name, "/\\") ||
		strings.IndexFunc(name, unicode.IsControl) >= 0 {
		return "", apperr.New(apperr.KindBadRequest, "Enter a valid name of 1 to 255 characters")
	}
	return name, nil
}

func safePoolFilename(name string) string {
	clean := path.Base(strings.ReplaceAll(strings.TrimSpace(name), "\\", "/"))
	clean = strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || r == '"' {
			return -1
		}
		return r
	}, clean)
	if clean == "" || clean == "." || clean == ".." {
		return "file"
	}
	return clean
}

// safeDownloadMIME prevents active HTML/SVG/XML/JS execution even if a proxy
// omits Content-Disposition or X-Content-Type-Options.
func safeDownloadMIME(raw string) string {
	base := strings.TrimSpace(strings.ToLower(strings.SplitN(raw, ";", 2)[0]))
	switch base {
	case "", "text/html", "application/xhtml+xml", "image/svg+xml",
		"text/xml", "application/xml", "text/javascript", "application/javascript",
		"application/ecmascript", "text/css":
		return "application/octet-stream"
	}
	if strings.HasPrefix(base, "application/vnd.google-apps.") || strings.Contains(base, "+xml") || strings.Contains(base, "html") {
		return "application/octet-stream"
	}
	return base
}

type poolExportSpec struct {
	mime string
	ext  string
}

func poolExportTarget(sourceMIME, format string) (poolExportSpec, error) {
	format = strings.ToLower(strings.TrimSpace(format))
	switch sourceMIME {
	case "application/vnd.google-apps.document":
		switch format {
		case "", "pdf":
			return poolExportSpec{"application/pdf", ".pdf"}, nil
		case "docx":
			return poolExportSpec{"application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".docx"}, nil
		}
	case "application/vnd.google-apps.spreadsheet":
		switch format {
		case "", "pdf":
			return poolExportSpec{"application/pdf", ".pdf"}, nil
		case "xlsx":
			return poolExportSpec{"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".xlsx"}, nil
		}
	case "application/vnd.google-apps.presentation":
		switch format {
		case "", "pdf":
			return poolExportSpec{"application/pdf", ".pdf"}, nil
		case "pptx":
			return poolExportSpec{"application/vnd.openxmlformats-officedocument.presentationml.presentation", ".pptx"}, nil
		}
	case "application/vnd.google-apps.drawing":
		switch format {
		case "", "pdf":
			return poolExportSpec{"application/pdf", ".pdf"}, nil
		case "png":
			return poolExportSpec{"image/png", ".png"}, nil
		}
	default:
		return poolExportSpec{}, apperr.New(apperr.KindBadRequest, "Export unavailable for this file type")
	}
	return poolExportSpec{}, apperr.New(apperr.KindBadRequest, "Unsupported export format")
}

func withExportExt(name, ext string) string {
	base := safePoolFilename(name)
	if strings.HasSuffix(strings.ToLower(base), ext) {
		return base
	}
	return base + ext
}

// effectivePreviewKey supplies a safe extension when a Drive file has no
// extension but reports a known non-active MIME type. previewType still sniffs
// magic bytes before serving anything.
func effectivePreviewKey(name, driveMIME string) string {
	base := safePoolFilename(name)
	if path.Ext(base) != "" {
		return base
	}
	switch strings.ToLower(strings.TrimSpace(strings.SplitN(driveMIME, ";", 2)[0])) {
	case "application/pdf":
		return base + ".pdf"
	case "image/png":
		return base + ".png"
	case "image/jpeg":
		return base + ".jpg"
	case "image/webp":
		return base + ".webp"
	case "image/gif":
		return base + ".gif"
	}
	return base
}

type poolActingCandidate struct {
	check  poolCheck
	source connectors.PoolMediaSource
	item   connectors.PoolMediaItem
	folder connectors.PoolFile
	role   string
}

func (h *poolMediaHandler) orderedChecks(pool poolView, checks []poolCheck) []struct {
	check poolCheck
	role  string
} {
	out := make([]struct {
		check poolCheck
		role  string
	}, 0, len(checks))
	for _, chk := range checks {
		i := slices.IndexFunc(pool.Members, func(m poolMember) bool { return m.AccountID == chk.account.ID })
		if i < 0 || !pool.Members[i].usable() {
			continue
		}
		out = append(out, struct {
			check poolCheck
			role  string
		}{chk, pool.Members[i].Role})
	}
	slices.SortFunc(out, func(a, b struct {
		check poolCheck
		role  string
	}) int {
		if a.role != b.role {
			if a.role == "owner" {
				return -1
			}
			return 1
		}
		return slices.Compare(a.check.account.ID[:], b.check.account.ID[:])
	})
	return out
}

// verifyPoolMediaChain walks upward from targetFolder to poolRoot using the
// acting account's live metadata so a revoked ancestor or moved subtree fails
// closed. Returns the target folder and the chain of folder IDs from root to target.
func verifyPoolMediaChain(ctx context.Context, src connectors.PoolMediaSource, poolRoot, targetFolder string) (connectors.PoolMediaItem, []string, error) {
	var target connectors.PoolMediaItem
	chain := []string{}
	seen := map[string]bool{}
	for id := targetFolder; ; {
		if len(chain) >= 50 || seen[id] {
			return target, nil, connectors.ErrMissing
		}
		seen[id] = true
		f, err := src.PoolMediaStat(ctx, id)
		if err != nil {
			return target, nil, err
		}
		if !f.Folder {
			return target, nil, connectors.ErrInvalidPath
		}
		if !f.CanListChildren {
			return target, nil, connectors.ErrDenied
		}
		if id == targetFolder {
			target = f
		}
		chain = append(chain, id)
		if id == poolRoot {
			slices.Reverse(chain)
			return target, chain, nil
		}
		if f.ParentID == "" {
			return target, nil, connectors.ErrMissing
		}
		id = f.ParentID
	}
}

func (h *poolMediaHandler) verifyScope(ctx context.Context, ws, user, poolID uuid.UUID, rawFolder string, write bool) (poolView, []poolCheck, string, error) {
	folder := ""
	if strings.TrimSpace(rawFolder) != "" {
		var err error
		if folder, err = parsePoolFolder(rawFolder); err != nil {
			return poolView{}, nil, "", err
		}
	}
	pool, checks, err := h.pools.verify(ctx, ws, user, poolID)
	if err != nil {
		return poolView{}, nil, "", err
	}
	if folder == "" {
		folder = pool.FolderID
	}
	if write {
		checks = slices.DeleteFunc(checks, func(check poolCheck) bool {
			return !check.folder.CanAddChildren || !slices.ContainsFunc(pool.Members, func(m poolMember) bool { return m.AccountID == check.account.ID && m.Status == "ok" })
		})
		if len(checks) == 0 && !slices.ContainsFunc(pool.Members, poolMemberUnclear) {
			return poolView{}, nil, "", apperr.ErrForbidden
		}
	}
	return pool, checks, folder, nil
}

// selectItem finds a live account (owner preferred) that can prove the folder
// chain, confirms fileID's live parent equals folder, and satisfies require.
func (h *poolMediaHandler) selectItem(ctx context.Context, pool poolView, checks []poolCheck, folder, fileID string, require func(connectors.PoolMediaItem, connectors.PoolMediaItem) error) (poolActingCandidate, error) {
	candidates := h.orderedChecks(pool, checks)
	if len(candidates) == 0 {
		return poolActingCandidate{}, apperr.New(apperr.KindBadGateway, "No pool account can access this folder right now")
	}
	var lastErr error
	denied := false
	for _, cand := range candidates {
		src, err := h.openMedia(cand.check)
		if err != nil {
			lastErr = err
			continue
		}
		f, _, err := verifyPoolMediaChain(ctx, src, pool.FolderID, folder)
		if err != nil {
			if s := poolErrorStatus(err); s == "denied" || s == "missing" {
				if s == "denied" {
					denied = true
				}
				continue
			}
			lastErr = err
			continue
		}
		item, err := src.PoolMediaStat(ctx, fileID)
		if err != nil {
			if s := poolErrorStatus(err); s == "denied" || s == "missing" {
				if s == "denied" {
					denied = true
				}
				continue
			}
			lastErr = err
			continue
		}
		if item.ParentID != folder {
			continue
		}
		if err := require(f, item); err != nil {
			if errors.Is(err, connectors.ErrDenied) {
				denied = true
				continue
			}
			return poolActingCandidate{}, err
		}
		return poolActingCandidate{check: cand.check, source: src, item: item, folder: f.PoolFile, role: cand.role}, nil
	}
	if lastErr != nil {
		return poolActingCandidate{}, driveError(lastErr)
	}
	if denied {
		return poolActingCandidate{}, apperr.ErrForbidden
	}
	if slices.ContainsFunc(pool.Members, poolMemberUnclear) {
		return poolActingCandidate{}, apperr.New(apperr.KindBadGateway, "Folder access could not be verified. Try again later.")
	}
	return poolActingCandidate{}, apperr.New(apperr.KindNotFound, "File not found in this pool folder")
}

func (h *poolMediaHandler) poolMediaErr(err error) error {
	switch {
	case errors.Is(err, connectors.ErrGoogleAccountDenied):
		return apperr.ErrForbidden
	case errors.Is(err, connectors.ErrRangeNotSatisfiable):
		return apperr.New(apperr.KindBadRequest, "Requested range is not satisfiable")
	default:
		return driveError(err)
	}
}

// The body is sent after the handler returns, so the stream must not inherit
// the lookup timeout, which is canceled at that point.
func (h *poolMediaHandler) newStream(c fiber.Ctx) (context.Context, *driveStream) {
	conn := c.RequestCtx().Conn()
	ctx, cancel := context.WithCancel(c.Context())
	s := &driveStream{idle: time.Minute, cancel: cancel, deadline: conn.SetWriteDeadline}
	s.timer = time.AfterFunc(s.idle, cancel)
	return ctx, s
}

func (h *poolMediaHandler) Download(c fiber.Ctx) error {
	h.setHeaders(c)
	ws, user, poolID, err := h.pools.poolScope(c)
	if err != nil {
		return err
	}
	fileID, err := parsePoolItemID(c.Params("fileId"), "file id")
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(c.Context(), 2*time.Minute)
	defer cancel()
	pool, checks, folder, err := h.verifyScope(ctx, ws, user, poolID, c.Query("folder_id"), false)
	if err != nil {
		return err
	}
	selected, err := h.selectItem(ctx, pool, checks, folder, fileID, func(_ connectors.PoolMediaItem, item connectors.PoolMediaItem) error {
		if item.Folder {
			return apperr.New(apperr.KindBadRequest, "Folders cannot be downloaded directly")
		}
		if !item.CanDownload {
			return connectors.ErrDenied
		}
		return nil
	})
	if err != nil {
		return err
	}
	streamCtx, stream := h.newStream(c)
	if strings.HasPrefix(selected.item.MimeType, "application/vnd.google-apps.") {
		spec, err := poolExportTarget(selected.item.MimeType, c.Query("format"))
		if err != nil {
			stream.Close()
			return err
		}
		body, item, err := selected.source.PoolMediaExport(streamCtx, fileID, spec.mime)
		if err != nil {
			stream.Close()
			return h.poolMediaErr(err)
		}
		stream.Reader, stream.body = body, body
		filename := withExportExt(item.Name, spec.ext)
		c.Set(fiber.HeaderContentType, safeDownloadMIME(spec.mime))
		c.Set(fiber.HeaderContentDisposition, mime.FormatMediaType("attachment", map[string]string{"filename": filename}))
		return c.SendStream(stream, -1)
	}

	byteRange := ""
	if c.Get("If-Range") == "" {
		byteRange = c.Get("Range")
	}
	dl, err := selected.source.PoolMediaDownload(streamCtx, fileID, byteRange)
	if err != nil {
		stream.Close()
		if errors.Is(err, connectors.ErrRangeNotSatisfiable) {
			if selected.item.Size != nil {
				c.Set("Content-Range", fmt.Sprintf("bytes */%d", *selected.item.Size))
			} else {
				c.Set("Content-Range", "bytes */*")
			}
			return c.SendStatus(fiber.StatusRequestedRangeNotSatisfiable)
		}
		return h.poolMediaErr(err)
	}
	stream.Reader, stream.body = dl.Body, dl.Body
	if dl.File.Size != nil && *dl.File.Size > 0 {
		c.Set("Accept-Ranges", "bytes")
	}
	if dl.Ranged && dl.File.Size != nil {
		c.Status(fiber.StatusPartialContent)
		c.Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", dl.RangeStart, dl.RangeEnd, *dl.File.Size))
	}
	c.Set(fiber.HeaderContentType, safeDownloadMIME(dl.File.MimeType))
	c.Set(fiber.HeaderContentDisposition, mime.FormatMediaType("attachment", map[string]string{"filename": safePoolFilename(dl.File.Name)}))
	return c.SendStream(stream, int(dl.Size))
}

func (h *poolMediaHandler) Preview(c fiber.Ctx) error {
	h.setHeaders(c)
	c.Set("Content-Security-Policy", "default-src 'none'; sandbox")
	ws, user, poolID, err := h.pools.poolScope(c)
	if err != nil {
		return err
	}
	fileID, err := parsePoolItemID(c.Params("fileId"), "file id")
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(c.Context(), 2*time.Minute)
	defer cancel()
	pool, checks, folder, err := h.verifyScope(ctx, ws, user, poolID, c.Query("folder_id"), false)
	if err != nil {
		return err
	}
	selected, err := h.selectItem(ctx, pool, checks, folder, fileID, func(_ connectors.PoolMediaItem, item connectors.PoolMediaItem) error {
		if item.Folder {
			return apperr.New(apperr.KindBadRequest, "Folders cannot be previewed")
		}
		if !item.CanDownload {
			return connectors.ErrDenied
		}
		return nil
	})
	if err != nil {
		return err
	}

	streamCtx, stream := h.newStream(c)
	key := effectivePreviewKey(selected.item.Name, selected.item.MimeType)
	filename := safePoolFilename(key)
	c.Set(fiber.HeaderContentDisposition, mime.FormatMediaType("attachment", map[string]string{"filename": filename}))

	if c.Query("thumbnail") == "true" {
		body, size, err := selected.source.PoolMediaThumbnail(streamCtx, fileID)
		if err != nil {
			stream.Close()
			return h.poolMediaErr(err)
		}
		stream.Reader, stream.body = body, body
		return sendPreview(c, stream, connectors.Object{ID: fileID, Key: key, Size: size}, true)
	}

	if strings.HasPrefix(selected.item.MimeType, "application/vnd.google-apps.") {
		spec, err := poolExportTarget(selected.item.MimeType, "pdf")
		if err != nil {
			stream.Close()
			return c.Status(fiber.StatusUnsupportedMediaType).JSON(fiber.Map{"message": "Unsupported preview format"})
		}
		body, item, err := selected.source.PoolMediaExport(streamCtx, fileID, spec.mime)
		if err != nil {
			stream.Close()
			return h.poolMediaErr(err)
		}
		exportKey := withExportExt(item.Name, spec.ext)
		c.Set(fiber.HeaderContentDisposition, mime.FormatMediaType("attachment", map[string]string{"filename": exportKey}))
		stream.Reader, stream.body = body, body
		return sendPreview(c, stream, connectors.Object{ID: fileID, Key: exportKey, Size: -1}, false)
	}

	if (c.Query("stream") == "true" || c.Get("Range") != "") && mediaExtension(key) {
		return h.sendPoolMediaStream(c, streamCtx, stream, selected.source, selected.item, key)
	}

	dl, err := selected.source.PoolMediaDownload(streamCtx, fileID, "")
	if err != nil {
		stream.Close()
		return h.poolMediaErr(err)
	}
	stream.Reader, stream.body = dl.Body, dl.Body
	size := dl.Size
	if dl.File.Size != nil {
		size = *dl.File.Size
	}
	return sendPreview(c, stream, connectors.Object{ID: fileID, Key: key, Size: size}, false)
}

func (h *poolMediaHandler) sendPoolMediaStream(c fiber.Ctx, ctx context.Context, s *driveStream, src connectors.PoolMediaSource, item connectors.PoolMediaItem, key string) error {
	fail := func(status int) error { s.Close(); return c.SendStatus(status) }
	value := c.Get("Range")
	probe := ""
	if value != "" {
		probe = "bytes=0-511"
	}
	dl, err := src.PoolMediaDownload(ctx, item.ID, probe)
	if err != nil {
		s.Close()
		return h.poolMediaErr(err)
	}
	s.body = dl.Body
	reader := bufio.NewReader(dl.Body)
	head, err := reader.Peek(512)
	if err != nil && err != io.EOF {
		return fail(fiber.StatusBadGateway)
	}
	kind := mediaType(extension(key), head)
	if kind == "" {
		return fail(fiber.StatusUnsupportedMediaType)
	}
	s.Reader = reader
	var fullSize int64 = -1
	if dl.File.Size != nil {
		fullSize = *dl.File.Size
	}
	length := fullSize
	if fullSize > 0 {
		c.Set("Accept-Ranges", "bytes")
	}
	if value != "" {
		if fullSize <= 0 {
			return fail(fiber.StatusRequestedRangeNotSatisfiable)
		}
		start, end, ok := connectors.MediaRange(value, fullSize)
		if !ok {
			c.Set("Content-Range", fmt.Sprintf("bytes */%d", fullSize))
			return fail(fiber.StatusRequestedRangeNotSatisfiable)
		}
		length = end - start + 1
		if start != 0 || end >= 512 {
			dl.Body.Close()
			s.body = nil
			part, err := src.PoolMediaDownload(ctx, item.ID, value)
			if err != nil {
				s.Close()
				return h.poolMediaErr(err)
			}
			s.Reader, s.body = part.Body, part.Body
			var cause string
			switch {
			case part.File.ID != dl.File.ID:
				cause = "range_id"
			case part.File.Size == nil || *part.File.Size != fullSize:
				cause = "range_size"
			case part.ETag != dl.ETag:
				cause = "range_etag"
			case !part.File.ModifiedAt.Equal(dl.File.ModifiedAt):
				cause = "range_modified"
			}
			if cause != "" {
				s.Close()
				slog.Warn("pool media range conflict", "cause", cause)
				return apperr.New(apperr.KindConflict, "Could not verify the selected file. Refresh the folder and select it again.")
			}
		}
		c.Status(fiber.StatusPartialContent)
		c.Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", start, end, fullSize))
	}
	if length >= 0 {
		s.Reader = io.LimitReader(s.Reader, length)
	}
	c.Set(fiber.HeaderContentType, kind)
	return c.SendStream(s, int(length))
}
