package connectors

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/url"
	"strings"
	"time"
)

var _ DriveEditor = (*pcloudConnector)(nil)

func (*pcloudConnector) SupportsDownloadRange() bool { return true }

func (c *pcloudConnector) GetObject(ctx context.Context, key string) (io.ReadCloser, Object, error) {
	return c.Drive(ctx, DriveOperation{Action: "download", Key: key})
}

func (c *pcloudConnector) download(ctx context.Context, op DriveOperation) (io.ReadCloser, Object, error) {
	if op.Thumbnail {
		return nil, Object{}, ErrNotSupported
	}
	obj, err := c.StatObject(ctx, op.Key)
	if err != nil {
		return nil, Object{}, err
	}
	if op.ID != "" && op.ID != obj.ID {
		return nil, Object{}, ErrMissing
	}
	start, end, ok := MediaRange(op.Range, obj.Size)
	if op.Range != "" && !ok {
		return nil, obj, ErrNotSupported
	}
	out, err := c.call(ctx, "getfilelink", url.Values{"fileid": {obj.ID[1:]}})
	if err != nil {
		return nil, Object{}, err
	}
	if len(out.Hosts) == 0 || !strings.HasPrefix(out.Path, "/") {
		return nil, Object{}, errPCResponse
	}
	host := out.Hosts[0]
	req, err := http.NewRequestWithContext(ctx, "GET", "https://"+host+out.Path, nil)
	if err != nil || req.URL.User != nil || req.URL.Hostname() != host || !(strings.HasSuffix(host, ".pcloud.com") || strings.HasSuffix(host, ".pcloudusercontent.com")) {
		return nil, Object{}, errPCResponse
	}
	req.Header.Set("Accept-Encoding", "identity")
	if op.Range != "" {
		req.Header.Set("Range", fmt.Sprintf("bytes=%d-%d", start, end))
	}
	resp, err := c.fetch(req, time.Minute)
	if err != nil {
		return nil, Object{}, errors.New("pCloud download failed")
	}
	if op.Range != "" {
		if resp.StatusCode != 206 || resp.Header.Get("Content-Range") != fmt.Sprintf("bytes %d-%d/%d", start, end, obj.Size) {
			resp.Body.Close()
			return nil, Object{}, ErrNotSupported
		}
	} else if resp.StatusCode != 200 || resp.ContentLength >= 0 && resp.ContentLength != obj.Size {
		resp.Body.Close()
		return nil, Object{}, errPCResponse
	}
	return resp.Body, obj, nil
}

func (c *pcloudConnector) PutObject(ctx context.Context, key string, r io.Reader, size int64, contentType string) (Object, error) {
	_, obj, err := c.Drive(ctx, DriveOperation{Action: "upload", Key: key, Body: r, Size: size, ContentType: contentType})
	return obj, err
}

// Do not send the final multipart boundary when the input ends early.
type pcUploadReader struct{ io.LimitedReader }

func (r *pcUploadReader) Read(b []byte) (int, error) {
	n, err := r.LimitedReader.Read(b)
	if err == io.EOF && r.N > 0 {
		err = io.ErrUnexpectedEOF
	}
	return n, err
}

// Buffer only the multipart envelope. The explicit length makes a short
// request fail at the transport and nopartial prevents a truncated upload.
func (c *pcloudConnector) upload(ctx context.Context, parent int64, op DriveOperation) (Object, error) {
	token, err := c.token(ctx)
	if err != nil {
		return Object{}, err
	}
	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	for k, v := range map[string]string{"auth": token, "folderid": fmt.Sprint(parent), "nopartial": "1", "renameifexists": "1", "timeformat": "timestamp"} {
		if err := w.WriteField(k, v); err != nil {
			return Object{}, err
		}
	}
	name := baseName(op.Key)
	if _, err = w.CreateFormFile("file", name); err != nil {
		return Object{}, err
	}
	split := buf.Len()
	if err = w.Close(); err != nil {
		return Object{}, err
	}
	data := buf.Bytes()
	body := io.MultiReader(bytes.NewReader(data[:split]), &pcUploadReader{io.LimitedReader{R: op.Body, N: op.Size}}, bytes.NewReader(data[split:]))
	out, err := c.post(ctx, "uploadfile", "operation", w.FormDataContentType(), body, int64(len(data))+op.Size)
	c.rejected(token, out, err)
	if err != nil {
		return Object{}, err
	}
	var entries []pcEntry
	if json.Unmarshal(out.Metadata, &entries) != nil || len(entries) != 1 || !entries[0].valid() || entries[0].IsFolder || entries[0].Size != op.Size {
		return Object{}, errPCResponse
	}
	if entries[0].Name != name {
		return Object{}, ErrCollision
	}
	return entries[0].object(op.Key), nil
}

func (c *pcloudConnector) DeleteObject(ctx context.Context, key string) error {
	_, _, err := c.Drive(ctx, DriveOperation{Action: "delete", Key: key})
	return err
}

func (c *pcloudConnector) Drive(ctx context.Context, op DriveOperation) (io.ReadCloser, Object, error) {
	if !pcPath(op.Key) {
		return nil, Object{}, ErrInvalidPath
	}
	switch op.Action {
	case "download":
		return c.download(ctx, op)
	case "upload":
		if op.Size < 0 || op.Size > 64<<20 || op.Body == nil {
			return nil, Object{}, ErrNotSupported
		}
	case "rename":
		if !pcPath(op.Destination) || strings.Contains(op.Destination, "/") {
			return nil, Object{}, ErrInvalidPath
		}
	case "move":
		if op.Destination != "" && (!pcPath(op.Destination) || op.Destination == op.Key || strings.HasPrefix(op.Destination, op.Key+"/")) {
			return nil, Object{}, ErrInvalidPath
		}
	case "trash", "delete", "folder":
	default:
		return nil, Object{}, ErrNotSupported
	}
	c.edit.Lock()
	defer c.edit.Unlock()
	parent, err := c.folder(ctx, pathDir(op.Key))
	if err != nil {
		return nil, Object{}, err
	}
	name := baseName(op.Key)
	e, err := c.lookup(ctx, parent, name)
	if op.Action == "folder" || op.Action == "upload" {
		if err == nil || err == ErrCollision {
			if op.Action == "upload" {
				return nil, Object{}, errUploadName
			}
			return nil, Object{}, ErrCollision
		}
		if err != ErrMissing {
			return nil, Object{}, err
		}
		if op.Action == "folder" {
			_, err = c.call(ctx, "createfolder", url.Values{"folderid": {fmt.Sprint(parent)}, "name": {name}})
			return nil, Object{}, err
		}
		obj, err := c.upload(ctx, parent, op)
		return nil, obj, err
	}
	if err != nil {
		return nil, Object{}, err
	}
	if op.ID != "" && op.ID != e.object(op.Key).ID {
		return nil, Object{}, ErrMissing
	}
	kind, id := "file", e.FileID
	if e.IsFolder {
		kind, id = "folder", e.FolderID
	}
	args := url.Values{kind + "id": {fmt.Sprint(id)}}
	method := "delete" + kind
	if op.Action == "rename" || op.Action == "move" {
		method = "rename" + kind
		if op.Action == "move" {
			parent, err = c.folder(ctx, op.Destination)
			if err != nil {
				return nil, Object{}, err
			}
			args.Set("tofolderid", fmt.Sprint(parent))
		} else {
			name = op.Destination
			args.Set("toname", name)
		}
		if _, err = c.lookup(ctx, parent, name); err == nil {
			return nil, Object{}, ErrCollision
		} else if err != ErrMissing {
			return nil, Object{}, err
		}
	} else if e.IsFolder {
		// S3 DeleteObject must never recursively delete a prefix.
		if op.Action == "delete" {
			return nil, Object{}, ErrNotSupported
		}
		method = "deletefolderrecursive"
	}
	_, err = c.call(ctx, method, args)
	return nil, Object{}, err
}

func (*pcloudConnector) CreateMultipartUpload(context.Context, string, string) (MultipartInfo, error) {
	return MultipartInfo{}, ErrNotSupported
}
func (*pcloudConnector) UploadPart(context.Context, string, string, int, io.Reader, int64) (string, error) {
	return "", ErrNotSupported
}
func (*pcloudConnector) CompleteMultipartUpload(context.Context, string, string, []CompletedPart) (Object, error) {
	return Object{}, ErrNotSupported
}
func (*pcloudConnector) AbortMultipartUpload(context.Context, string, string) error {
	return ErrNotSupported
}
