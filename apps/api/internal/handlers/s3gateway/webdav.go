package s3gateway

import (
	"cmp"
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"errors"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/models"

	"github.com/gofiber/fiber/v3"
)

// DavPath is where WebDAV clients connect. A bucket name has at least three
// characters, so no bucket can be called "v1".
const DavPath = "/v1/webdav"

const (
	methodPropfind = "PROPFIND"
	methodMkcol    = "MKCOL"
	davAllow       = "OPTIONS, PROPFIND, GET, HEAD, PUT, MKCOL, DELETE"
	davTimeout     = 2 * time.Minute
	// shortcut: a larger folder answers 507, stream the response if that is too low.
	davMaxEntries = 20000
	davMaxProps   = 100      // names one PROPFIND may ask for, repeated for every entry
	davMaxBytes   = 32 << 20 // size of one PROPFIND answer
)

// Methods are the HTTP methods that the gateway app has to accept.
var Methods = append(slices.Clone(fiber.DefaultMethods), methodPropfind, methodMkcol)

var (
	errDavAuth       = apiError{code: "Unauthorized", status: 401, message: "Sign in with an access key ID and its secret key."}
	errDavMethod     = apiError{code: "MethodNotAllowed", status: 405, message: "This method is not supported here."}
	errDavFolder     = apiError{code: "FolderDelete", status: 403, message: "Folders cannot be deleted over WebDAV."}
	errDavParent     = apiError{code: "MissingParent", status: 409, message: "The parent folder does not exist."}
	errDavTooLarge   = apiError{code: "FolderTooLarge", status: 507, message: "This folder has too many entries to list."}
	errDavMediaType  = apiError{code: "UnsupportedMediaType", status: 415, message: "MKCOL does not accept a request body."}
	errDavBadRequest = apiError{code: "BadRequest", status: 400, message: "The request is not valid."}
)

func isDav(path string) bool {
	return len(path) >= len(DavPath) && strings.EqualFold(path[:len(DavPath)], DavPath) && (len(path) == len(DavPath) || path[len(DavPath)] == '/')
}

// AuthFailed tells the IP blocker which answers are failed sign-ins. WebDAV
// clients always try without a password first, which is not a failure.
func AuthFailed(c fiber.Ctx) bool {
	status := c.Response().StatusCode()
	if isDav(c.Path()) {
		return status == fiber.StatusUnauthorized && c.Get("Authorization") != ""
	}
	return status == fiber.StatusForbidden
}

// davTarget is a request path: a bucket and the decoded names below it.
type davTarget struct {
	bucket string
	names  []string
	folder bool // the path ends in a slash
}

func (t davTarget) key() string { return strings.Join(t.names, "/") }

// rawKey is the key in the encoding that the S3 handlers expect.
func (t davTarget) rawKey() string { return strings.TrimPrefix(davHref(t.names...), "/") }

func davHref(names ...string) string {
	var b strings.Builder
	for _, name := range names {
		b.WriteString("/" + url.PathEscape(name))
	}
	return b.String()
}

// parseDavPath decodes each segment once and refuses every name that could
// leave the bucket, also when it was encoded.
func parseDavPath(path string) (t davTarget, err error) {
	path = strings.TrimPrefix(path, "/")
	t.folder = path == "" || strings.HasSuffix(path, "/")
	if path = strings.TrimSuffix(path, "/"); path == "" {
		return t, nil
	}
	for i, raw := range strings.Split(path, "/") {
		name, err := url.PathUnescape(raw)
		if err != nil || name == "" || name == "." || name == ".." || !utf8.ValidString(name) ||
			strings.ContainsAny(name, `/\`) || strings.ContainsFunc(name, unicode.IsControl) {
			return t, errInvalidArgument
		}
		if i == 0 {
			t.bucket = name
		} else {
			t.names = append(t.names, name)
		}
	}
	return t, nil
}

func (h *handler) webdav(c fiber.Ctx) error {
	// Files are user content on the gateway's own origin: never run them.
	c.Set("Content-Security-Policy", "default-src 'none'; sandbox")
	c.Set("X-Content-Type-Options", "nosniff")
	if c.Method() == http.MethodOptions {
		c.Set("DAV", "1")
		c.Set("MS-Author-Via", "DAV")
		c.Set("Allow", davAllow)
		return c.Status(fiber.StatusOK).Send(nil)
	}
	credential, err := h.basicAuth(c)
	if err != nil {
		c.Set("WWW-Authenticate", `Basic realm="Cloudrive", charset="UTF-8"`)
		return h.sendError(c, err)
	}
	t, err := parseDavPath(c.Path()[len(DavPath):])
	if err != nil {
		return h.sendError(c, err)
	}
	if t.bucket != "" {
		// A bucket that the key may not open looks the same as a missing one.
		if b, err := h.service.Repos.BucketByName(c.Context(), t.bucket); err != nil || !opens(credential, b) {
			return h.sendError(c, errNoSuchBucket)
		}
	}
	switch c.Method() {
	case methodPropfind:
		return h.propfind(c, credential, t)
	case http.MethodGet, http.MethodHead:
		if len(t.names) > 0 && !t.folder {
			return h.getObject(c, credential, t.bucket, t.rawKey())
		}
		if c.Method() == http.MethodHead {
			if _, err := h.davEntries(c, credential, t, false); err != nil {
				return h.sendError(c, err)
			}
			return c.Status(fiber.StatusOK).Send(nil)
		}
	case http.MethodPut, methodMkcol, http.MethodDelete:
		if len(t.names) > 0 { // buckets are managed in the web app
			return h.davWrite(c, credential, t)
		}
	}
	c.Set("Allow", davAllow)
	return h.sendError(c, errDavMethod)
}

// basicAuth takes the workspace's S3 access key as user name and password.
func (h *handler) basicAuth(c fiber.Ctx) (*models.S3Credential, error) {
	id, password, ok := rebuildRequest(c).BasicAuth()
	if !ok || id == "" {
		return nil, errDavAuth
	}
	credential, secret, err := h.service.Repos.S3CredentialByAccessKey(c.Context(), id)
	if err != nil || len(secret) == 0 {
		return nil, errDavAuth
	}
	got, want := sha256.Sum256([]byte(password)), sha256.Sum256(secret)
	if subtle.ConstantTimeCompare(got[:], want[:]) != 1 {
		return nil, errDavAuth
	}
	h.service.Repos.S3CredentialTouch(c.Context(), credential.ID)
	return credential, nil
}

// eachPage visits the pages of one folder level until visit returns false.
func eachPage(ctx context.Context, conn connectors.Connector, prefix string, visit func(connectors.ListPage) bool) error {
	for token := ""; ; {
		page, err := conn.ListObjects(ctx, prefix, "/", token, 1000)
		if err != nil {
			return err
		}
		if !visit(page) || !page.IsTruncated {
			return nil
		}
		if page.NextContinuationToken == "" || page.NextContinuationToken == token {
			return errors.New("invalid continuation token from provider")
		}
		token = page.NextContinuationToken
	}
}

// find looks a path up in its parent's listing, which also shows empty folders.
func find(ctx context.Context, conn connectors.Connector, key string) (obj connectors.Object, folder bool, err error) {
	found := false
	err = eachPage(ctx, conn, key, func(page connectors.ListPage) bool {
		if slices.Contains(page.CommonPrefixes, key+"/") {
			found, folder = true, true
			return false
		}
		last := ""
		for _, o := range page.Objects {
			if o.Key == key {
				obj, found = o, true
				return false
			}
			last = max(last, o.Key)
		}
		for _, p := range page.CommonPrefixes {
			last = max(last, p)
		}
		return last <= key+"/" // pages are in key order
	})
	if err == nil && !found {
		err = connectors.ErrMissing
	}
	return obj, folder, err
}

func (h *handler) davWrite(c fiber.Ctx, credential *models.S3Credential, t davTarget) error {
	// Delete checks no conditions, and ignoring one can lose a newer version.
	if c.Method() == http.MethodDelete && slices.ContainsFunc([]string{"If", "If-Match", "If-None-Match", "If-Unmodified-Since"}, func(name string) bool { return c.Get(name) != "" }) {
		return h.sendError(c, errNotImplemented)
	}
	conn, bucket, err := h.connectorFor(c.Context(), credential, t.bucket)
	if err != nil {
		return h.sendError(c, err)
	}
	ctx, cancel := context.WithTimeout(c.Context(), davTimeout)
	defer cancel()
	scope := rootScope(bucket)
	_, folder, err := find(ctx, conn, scopeKey(scope, t.key()))
	exists := err == nil
	if err != nil && !missing(err) {
		return h.sendError(c, err)
	}
	if c.Method() == http.MethodDelete {
		switch {
		case !exists || t.folder && !folder:
			return h.sendError(c, errNoSuchKey)
		case folder:
			return h.sendError(c, errDavFolder)
		}
		return h.deleteObject(c, credential, t.bucket, t.rawKey())
	}

	if folder || exists && c.Method() == methodMkcol || t.folder && c.Method() == http.MethodPut {
		c.Set("Allow", davAllow)
		return h.sendError(c, errDavMethod)
	}
	if parent := t.names[:len(t.names)-1]; !exists && len(parent) > 0 {
		_, folder, err := find(ctx, conn, scopeKey(scope, strings.Join(parent, "/")))
		if err != nil && !missing(err) {
			return h.sendError(c, err)
		}
		if err != nil || !folder {
			return h.sendError(c, errDavParent)
		}
	}
	if c.Method() == methodMkcol {
		if c.Request().Header.ContentLength() > 0 {
			return h.sendError(c, errDavMediaType)
		}
		if err := makeFolder(ctx, conn, scopeKey(scope, t.key())); err != nil {
			return h.sendError(c, err)
		}
		return c.Status(fiber.StatusCreated).Send(nil)
	}

	c.Request().Header.Del("X-Amz-Copy-Source") // S3 only
	if err := h.putObject(c, credential, t.bucket, t.rawKey()); err != nil || c.Response().StatusCode() != fiber.StatusOK {
		return err
	}
	return c.Status(map[bool]int{true: fiber.StatusNoContent, false: fiber.StatusCreated}[exists]).Send(nil)
}

// makeFolder creates a folder on an account, or the empty "name/" object that
// stands for one in a pool.
func makeFolder(ctx context.Context, conn connectors.Connector, key string) error {
	if account, ok := conn.(interface {
		MakeFolder(ctx context.Context, key string) error
	}); ok {
		return account.MakeFolder(ctx, key)
	}
	_, err := conn.PutObject(ctx, key+"/", strings.NewReader(""), 0, connectors.FolderType)
	return err
}

func (h *handler) propfind(c fiber.Ctx, credential *models.S3Credential, t davTarget) error {
	depth := cmp.Or(c.Get("Depth"), "infinity")
	if depth == "infinity" { // would walk whole accounts
		return h.sendXML(c, fiber.StatusForbidden, davError{NS: davNS, Finite: &struct{}{}})
	}
	if depth != "0" && depth != "1" {
		return h.sendError(c, errDavBadRequest)
	}
	want, err := parsePropfind(requestBody(c))
	if err != nil {
		return h.sendError(c, errDavBadRequest)
	}
	entries, err := h.davEntries(c, credential, t, depth == "1")
	if err != nil {
		return h.sendError(c, err)
	}
	body, err := multistatus(entries, want, davMaxBytes)
	if err != nil {
		return h.sendError(c, err)
	}
	c.Set("Content-Type", "application/xml")
	return c.Status(fiber.StatusMultiStatus).Send(body)
}

// davEntries is the requested resource, followed by its children.
func (h *handler) davEntries(c fiber.Ctx, credential *models.S3Credential, t davTarget, children bool) ([]davEntry, error) {
	if t.bucket == "" {
		entries := []davEntry{{name: "Cloudrive", href: DavPath + "/", folder: true}}
		if !children {
			return entries, nil
		}
		buckets, err := h.service.Repos.BucketsByWorkspace(c.Context(), credential.WorkspaceID)
		for _, b := range buckets {
			if opens(credential, b) {
				entries = append(entries, davEntry{name: b.Name, href: DavPath + davHref(b.Name) + "/", folder: true})
			}
		}
		return entries, err
	}
	conn, bucket, err := h.connectorFor(c.Context(), credential, t.bucket)
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(c.Context(), davTimeout)
	defer cancel()
	self := davEntry{name: t.bucket, href: DavPath + davHref(t.bucket) + davHref(t.names...), folder: true}
	prefix := rootScope(bucket)
	if len(t.names) > 0 {
		self.name, prefix = t.names[len(t.names)-1], scopeKey(prefix, t.key())
		if self.obj, self.folder, err = find(ctx, conn, prefix); err != nil {
			return nil, err
		}
		if !self.folder {
			if t.folder {
				return nil, errNoSuchKey
			}
			return []davEntry{self}, nil
		}
		prefix += "/"
	}
	self.href += "/"
	entries := []davEntry{self}
	if !children {
		return entries, nil
	}
	add := func(o connectors.Object, folder bool) {
		name := strings.TrimPrefix(o.Key, prefix)
		if folder {
			name = strings.TrimSuffix(name, "/")
		}
		// S3 allows keys that no path can address, and "prefix/" itself.
		if _, err := parseDavPath(davHref(name)); err != nil || name == "" {
			return
		}
		e := davEntry{name: name, href: self.href + davHref(name)[1:], folder: folder, obj: o}
		if folder {
			e.href += "/"
		}
		entries = append(entries, e)
	}
	err = eachPage(ctx, conn, prefix, func(page connectors.ListPage) bool {
		for _, p := range page.CommonPrefixes {
			add(connectors.Object{Key: p}, true)
		}
		for _, o := range page.Objects {
			add(o, false)
		}
		return len(entries) <= davMaxEntries
	})
	if err == nil && len(entries) > davMaxEntries { // a short list would look like deleted files
		err = errDavTooLarge
	}
	return entries, err
}
