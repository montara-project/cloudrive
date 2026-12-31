package connectors

import (
	"bytes"
	"context"
	"crypto/sha256"
	"errors"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path"
	"strings"
	"time"

	"github.com/minio/minio-go/v7"
)

var (
	ErrTransferChanged = errors.New("transfer contents or identity changed")
	ErrTransferNative  = errors.New("native Google files and shortcuts require export")
	ErrTransferLimit   = errors.New("transfer exceeds limit")
)

type transferDrive interface {
	Connector
	DriveEditor
}
type TransferRequest struct {
	Key, ID, Destination string
	Folder, Move         bool
	Authorize            func(context.Context) error
	Progress             func(string, int64, int64, int, int)
}
type transferNode struct {
	Object
	dir        bool
	file       fs.FileInfo
	smbCreated time.Time
}
type transferPlan struct {
	TransferRequest
	nodes []transferNode
	seen  map[string]bool
}

// Refuse reparse points in a share path, including configured root segments.
func (d *smbConnector) transferPath(ctx context.Context, key string, dir bool) (fs.FileInfo, error) {
	k, err := d.fullKey(key)
	if err != nil {
		return nil, err
	}
	m, err := d.dial(ctx)
	if err != nil {
		return nil, err
	}
	defer m.close()
	parts := strings.Split(k, `\`)
	var info fs.FileInfo
	for i := range parts {
		info, err = m.share.Lstat(strings.Join(parts[:i+1], `\`))
		if err != nil {
			return nil, ErrMissing
		}
		if i < len(parts)-1 || dir {
			if !info.IsDir() || info.Mode()&fs.ModeSymlink != 0 {
				return nil, ErrDenied
			}
		} else if !info.Mode().IsRegular() {
			return nil, ErrDenied
		}
	}
	return info, nil
}

func transferStat(ctx context.Context, c transferDrive, key, id string, dir, move bool) (transferNode, error) {
	n := transferNode{Object: Object{Key: key}, dir: dir}
	var err error
	switch d := c.(type) {
	case *gdriveConnector:
		f, e := d.transferResolve(ctx, key, id)
		if e != nil {
			return n, e
		}
		if move && !f.Capabilities.CanTrash {
			return n, ErrDenied
		}
		if dir {
			if f.MimeType != folderMime || !f.Capabilities.CanListChildren || f.Version == "" {
				return n, ErrDenied
			}
			n.ID = f.ID
			n.ETag = f.Version
		} else {
			n.Object, err = f.object(key)
		}
	case *localConnector:
		root, e := d.open()
		if e != nil {
			return n, e
		}
		defer root.Close()
		n.file, err = localInfo(root, key)
		if err == nil {
			if n.file.IsDir() != dir {
				return n, ErrInvalidPath
			}
			n.Object = localObject(key, n.file)
		}
	case *smbConnector:
		info, e := d.transferPath(ctx, key, dir)
		if e != nil {
			return n, e
		}
		n.smbCreated = smbCreated702(info)
		if !dir {
			n.Object = localObject(key, info)
		}
	case *s3Connector:
		if dir {
			page, e := d.ListObjects(ctx, key+"/", "/", "", 1)
			if e != nil {
				return n, e
			}
			if len(page.Objects)+len(page.CommonPrefixes) == 0 {
				return n, ErrMissing
			}
		} else {
			n.Object, err = d.StatObject(ctx, key)
		}
	default:
		return n, ErrNotSupported
	}
	// S3 StatObject can return the physical key including rootPrefix.
	n.Key = key
	if err == nil && !dir && (n.Size < 0 || n.ETag == "") {
		return n, ErrTransferChanged
	}
	return n, err
}

func (p *transferPlan) scan(ctx context.Context, c transferDrive, key, id string, dir bool) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if !localPath(key) || len(key) > 1024 || strings.Count(key, "/") > 32 || len(p.nodes) >= 500 {
		return ErrTransferLimit
	}
	if IsVirtualBlob(key) {
		return ErrVirtualBlob
	}
	if p.seen[key] {
		return ErrCollision
	}
	p.seen[key] = true
	n, err := transferStat(ctx, c, key, id, dir, p.Move && key == p.Key)
	if err != nil {
		return err
	}
	index := len(p.nodes)
	p.nodes = append(p.nodes, n)
	if !dir {
		return nil
	}
	prefix := key + "/"
	if g, ok := c.(*gdriveConnector); ok {
		files, e := g.transferChildren(ctx, n.ID, "")
		if e != nil {
			return e
		}
		for _, f := range files {
			if e = p.scan(ctx, c, prefix+f.Name, f.ID, f.MimeType == folderMime); e != nil {
				return e
			}
		}
		return nil
	}
	token := ""
	for i := 0; i < 10; i++ {
		page, e := c.ListObjects(ctx, prefix, "/", token, 200)
		if e != nil {
			return e
		}
		child := func(k string, folder bool) error {
			if path.Dir(k) != key || k != prefix+path.Base(k) {
				return ErrInvalidPath
			}
			return p.scan(ctx, c, k, "", folder)
		}
		for _, k := range page.CommonPrefixes {
			if e = child(strings.TrimSuffix(k, "/"), true); e != nil {
				return e
			}
		}
		for _, f := range page.Objects {
			if f.Key == prefix && f.Size == 0 {
				p.nodes[index].ETag = f.ETag
				p.nodes[index].LastModified = f.LastModified
				continue
			}
			if e = child(f.Key, false); e != nil {
				return e
			}
		}
		if !page.IsTruncated {
			return nil
		}
		if page.NextContinuationToken == "" {
			return ErrTransferChanged
		}
		token = page.NextContinuationToken
	}
	return ErrTransferLimit
}

func (n transferNode) same(other transferNode) bool {
	return n.smbCreated.Equal(other.smbCreated) && n.dir == other.dir && n.ID == other.ID && n.Key == other.Key && n.ETag == other.ETag && n.Size == other.Size && n.LastModified.Equal(other.LastModified) && (n.file == nil || other.file != nil && os.SameFile(n.file, other.file))
}

type transferReader struct {
	ctx      context.Context
	r        io.Reader
	read     int64
	progress func(int64)
}

func (r *transferReader) Read(b []byte) (int, error) {
	if err := r.ctx.Err(); err != nil {
		return 0, err
	}
	n, err := r.r.Read(b)
	r.read += int64(n)
	r.progress(r.read)
	return n, err
}

func (n transferNode) open(ctx context.Context, c transferDrive) (io.ReadCloser, error) {
	fresh, err := transferStat(ctx, c, n.Key, n.ID, false, false)
	if err != nil || !n.same(fresh) {
		return nil, ErrTransferChanged
	}
	if g, ok := c.(*gdriveConnector); ok {
		client, err := g.client(ctx)
		if err != nil {
			return nil, err
		}
		body, _, err := g.download(ctx, client, n.Key, driveFile{ID: n.ID, Size: n.Size}, "?alt=media")
		return body, err
	}
	body, _, err := c.Drive(ctx, DriveOperation{Action: "download", Key: n.Key})
	return body, err
}

func (n transferNode) verify(ctx context.Context, c transferDrive, sum []byte, progress func(int64)) error {
	body, err := n.open(ctx, c)
	if err != nil {
		return err
	}
	defer body.Close()
	h := sha256.New()
	count, err := io.Copy(h, &transferReader{ctx: ctx, r: io.LimitReader(body, n.Size+1), progress: progress})
	if err != nil {
		return err
	}
	if count != n.Size || !bytes.Equal(sum, h.Sum(nil)) {
		return ErrTransferChanged
	}
	now, err := transferStat(ctx, c, n.Key, n.ID, false, false)
	if err != nil || !n.same(now) {
		return ErrTransferChanged
	}
	return nil
}

func (n transferNode) copy(ctx context.Context, src, dst transferDrive, key string, authorize func(context.Context) error, progress func(int64)) ([]byte, error) {
	if g, ok := dst.(*gdriveConnector); ok {
		if err := g.transferParent(ctx, key); err != nil {
			return nil, err
		}
	}
	if d, ok := dst.(*smbConnector); ok {
		if parent := pathDir(key); parent != "" {
			if _, e := d.transferPath(ctx, parent, true); e != nil {
				return nil, e
			}
		} else if d.rootPrefix != "" {
			root := *d
			root.rootPrefix = ""
			if _, e := root.transferPath(ctx, d.rootPrefix, true); e != nil {
				return nil, e
			}
		}
	}
	if s, ok := dst.(*s3Connector); ok {
		page, err := s.ListObjects(ctx, key+"/", "/", "", 1)
		if err != nil {
			return nil, err
		}
		if len(page.Objects)+len(page.CommonPrefixes) > 0 {
			return nil, ErrCollision
		}
		if n.dir || s.b2Drive == nil {
			if _, err = s.StatObject(ctx, key); err == nil {
				return nil, ErrCollision
			} else if minio.ToErrorResponse(err).StatusCode != 404 {
				return nil, err
			}
		}
		if n.dir {
			if s.b2Drive != nil {
				err = s.uploadB2(ctx, DriveOperation{Action: "upload", Key: key + "/", Body: bytes.NewReader(nil), ContentType: "application/x-directory"})
			} else {
				opts := minio.PutObjectOptions{ContentType: "application/x-directory"}
				opts.SetMatchETagExcept("*")
				_, err = s.core.PutObject(ctx, s.bucket, s.fullKey(key+"/"), bytes.NewReader(nil), 0, "", "", opts)
			}
			return nil, err
		}
	}
	if n.dir {
		_, _, err := dst.Drive(ctx, DriveOperation{Action: "folder", Key: key})
		return nil, err
	}
	body, err := n.open(ctx, src)
	if err != nil {
		return nil, err
	}
	defer body.Close()
	h := sha256.New()
	r := &transferReader{ctx: ctx, r: io.TeeReader(io.LimitReader(body, n.Size), h), progress: progress}
	if smb, ok := dst.(*smbConnector); ok {
		err = smb.transferUpload(ctx, key, r, n.Size, func() error {
			if err := authorize(ctx); err != nil {
				return ErrDenied
			}
			fresh, e := transferStat(ctx, src, n.Key, n.ID, false, false)
			if e != nil || !n.same(fresh) {
				return ErrTransferChanged
			}
			return ctx.Err()
		})
	} else {
		_, _, err = dst.Drive(ctx, DriveOperation{Action: "upload", Key: key, ContentType: n.ContentType, Size: n.Size, Body: r})
	}
	if err != nil {
		return nil, err
	}
	if r.read != n.Size {
		return nil, ErrTransferChanged
	}
	var extra [1]byte
	if count, e := body.Read(extra[:]); count != 0 || e != io.EOF {
		return nil, ErrTransferChanged
	}
	fresh, err := transferStat(ctx, src, n.Key, n.ID, false, false)
	if err != nil || !n.same(fresh) {
		return nil, ErrTransferChanged
	}
	target, err := transferStat(ctx, dst, key, "", false, false)
	if err != nil {
		return nil, err
	}
	if target.Size != n.Size {
		return nil, ErrTransferChanged
	}
	sum := h.Sum(nil)
	return sum, target.verify(ctx, dst, sum, func(v int64) { progress(n.Size + v) })
}

// Use a signed conditional DELETE once, without redirect or retry. Never
// fall back to an unconditional removal when a provider rejects If-Match.
func (s *s3Connector) transferRemove(ctx context.Context, n transferNode) error {
	key, tag := n.Key, n.ETag
	if n.dir {
		key += "/"
		page, err := s.ListObjects(ctx, key, "", "", 2)
		if err != nil {
			return err
		}
		if len(page.Objects) == 0 && !page.IsTruncated {
			return nil
		}
		if len(page.Objects) != 1 || page.IsTruncated || page.Objects[0].Key != key || page.Objects[0].Size != 0 {
			return ErrTransferChanged
		}
		if tag != page.Objects[0].ETag || !n.LastModified.Equal(page.Objects[0].LastModified) {
			return ErrTransferChanged
		}
	}
	if tag == "" || strings.ContainsAny(tag, "\r\n\"*") {
		return ErrTransferChanged
	}
	header := http.Header{"If-Match": {`"` + tag + `"`}}
	u, err := s.core.PresignHeader(ctx, http.MethodDelete, s.bucket, s.fullKey(key), time.Minute, nil, header)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodDelete, u.String(), nil)
	if err != nil {
		return err
	}
	req.Header = header
	client := http.Client{Transport: s.options.Transport, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	resp, err := client.Do(req)
	if err != nil {
		return ErrTransferChanged
	}
	defer resp.Body.Close()
	if resp.StatusCode != 204 && resp.StatusCode != 200 {
		return ErrTransferChanged
	}
	return nil
}

func (n transferNode) remove(ctx context.Context, src transferDrive) error {
	if IsVirtualBlob(n.Key) {
		return ErrVirtualBlob
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	switch d := src.(type) {
	case *localConnector:
		localEdit.Lock()
		defer localEdit.Unlock()
		root, err := d.open()
		if err != nil {
			return err
		}
		defer root.Close()
		info, err := localInfo(root, n.Key)
		if err != nil || !os.SameFile(info, n.file) || !n.dir && (!info.ModTime().Equal(n.LastModified) || n.ETag != etagFor(info)) {
			return ErrTransferChanged
		}
		return root.Remove(n.Key)
	case *smbConnector:
		key, err := d.fullKey(n.Key)
		if err != nil {
			return err
		}
		m, err := d.dial(ctx)
		if err != nil {
			return err
		}
		defer m.close()
		info, err := m.share.Lstat(key)
		if err != nil || n.smbCreated.IsZero() || !n.smbCreated.Equal(smbCreated702(info)) || info.IsDir() != n.dir || !n.dir && (!info.Mode().IsRegular() || !info.ModTime().Equal(n.LastModified) || etagFor(info) != n.ETag) {
			return ErrTransferChanged
		}
		return m.share.Remove(key)
	case *s3Connector:
		if !n.dir {
			current, e := transferStat(ctx, d, n.Key, "", false, false)
			if e != nil || !n.same(current) {
				return ErrTransferChanged
			}
		}
		return d.transferRemove(ctx, n)
	}
	return ErrNotSupported
}

// Transfer snapshots a bounded tree before writing. Verification is a
// read-back from the destination, independent of provider ETag semantics.
func Transfer(ctx context.Context, source, target DriveEditor, r TransferRequest) error {
	src, ok := source.(transferDrive)
	if !ok {
		return ErrNotSupported
	}
	dst, ok := target.(transferDrive)
	if !ok {
		return ErrNotSupported
	}
	if _, google := src.(*gdriveConnector); google != (r.ID != "") {
		return ErrInvalidPath
	}
	if len(r.Destination) > 1024 || strings.Count(r.Destination, "/") > 32 || r.Destination != "" && !localPath(r.Destination) || r.Progress == nil || r.Authorize == nil {
		return ErrInvalidPath
	}
	if a, ok := src.(*localConnector); ok && r.Folder {
		if b, ok := dst.(*localConnector); ok {
			sourcePath := path.Join(a.folder, r.Key)
			targetPath := path.Join(b.folder, r.Destination, path.Base(r.Key))
			if targetPath == sourcePath || strings.HasPrefix(targetPath, sourcePath+"/") {
				return ErrCollision
			}
		}
	}
	p := transferPlan{TransferRequest: r, seen: map[string]bool{}}
	if err := p.scan(ctx, src, r.Key, r.ID, r.Folder); err != nil {
		return err
	}
	base := path.Join(r.Destination, path.Base(r.Key))
	if _, ok := dst.(*localConnector); ok {
		for _, n := range p.nodes {
			if !n.dir && n.Size > 64<<20 {
				return ErrTransferLimit
			}
		}
	}
	sums := map[string][]byte{}
	totals := int64(3)
	if r.Move {
		totals = 4
	}
	for i, n := range p.nodes {
		if err := r.Authorize(ctx); err != nil {
			return ErrDenied
		}
		progress := func(v int64) { r.Progress(n.Key, v, totals*n.Size, i+1, len(p.nodes)) }
		progress(0)
		key := base + strings.TrimPrefix(n.Key, r.Key)
		sum, err := n.copy(ctx, src, dst, key, r.Authorize, progress)
		if err != nil {
			return err
		}
		sums[n.Key] = sum
	}
	// Re-read each source and compare identities and checksums. No source
	// changes until the entire tree has passed verification.
	for i, n := range p.nodes {
		if n.dir {
			continue
		}
		if err := r.Authorize(ctx); err != nil {
			return ErrDenied
		}
		if err := n.verify(ctx, src, sums[n.Key], func(v int64) { r.Progress(n.Key, n.Size*2+v, n.Size*totals, i+1, len(p.nodes)) }); err != nil {
			return err
		}
	}
	if err := r.Authorize(ctx); err != nil {
		return ErrDenied
	}
	if !r.Move {
		return ctx.Err()
	}
	// Detect a destination removed or changed while another file was copying.
	verifyTarget := func(i int) error {
		n := p.nodes[i]
		target, e := transferStat(ctx, dst, base+strings.TrimPrefix(n.Key, r.Key), "", n.dir, false)
		if e != nil {
			return ErrTransferChanged
		}
		if n.dir {
			return nil
		}
		if target.Size != n.Size {
			return ErrTransferChanged
		}
		return target.verify(ctx, dst, sums[n.Key], func(v int64) { r.Progress(n.Key, n.Size*3+v, n.Size*4, i+1, len(p.nodes)) })
	}
	if g, ok := src.(*gdriveConnector); ok {
		for i := range p.nodes {
			if err := verifyTarget(i); err != nil {
				return err
			}
		}
		// Trashing a folder affects all children, including any added mid-copy.
		again := transferPlan{TransferRequest: r, seen: map[string]bool{}}
		if err := again.scan(ctx, src, r.Key, r.ID, r.Folder); err != nil {
			return err
		}
		if len(again.nodes) != len(p.nodes) {
			return ErrTransferChanged
		}
		byKey := map[string]transferNode{}
		for _, n := range again.nodes {
			byKey[n.Key] = n
		}
		for _, n := range p.nodes {
			if !n.same(byKey[n.Key]) {
				return ErrTransferChanged
			}
		}
		if err := r.Authorize(ctx); err != nil {
			return ErrDenied
		}
		return g.transferTrash(ctx, p.nodes[0])
	}
	for i := len(p.nodes) - 1; i >= 0; i-- {
		n := p.nodes[i]
		if err := verifyTarget(i); err != nil {
			return err
		}
		if err := r.Authorize(ctx); err != nil {
			return ErrDenied
		}
		if err := n.remove(ctx, src); err != nil {
			return err
		}
	}
	return nil
}
func TransferUsesTrash(src DriveEditor) bool { _, ok := src.(*gdriveConnector); return ok }
