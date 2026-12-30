package handlers

import (
	"context"
	"io"

	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
)

// Google cannot join parts, so they wait on the gateway's disk until Complete,
// as they do for a single Google account.
type sharedUpload struct {
	Pool   uuid.UUID          `json:"pool"`
	Token  uuid.UUID          `json:"token"`
	Key    string             `json:"key"`
	Mime   string             `json:"mime"`
	Object *connectors.Object `json:"object,omitempty"` // set once completed
}

func (p *sharedPool) parts() connectors.PartStore {
	return connectors.NewPartStore(p.staging, "cloudrive-shared-multipart")
}

func (p *sharedPool) upload(key, uploadID string) (string, sharedUpload, error) {
	var m sharedUpload
	dir, err := p.parts().Load(uploadID, &m)
	if err == nil && (m.Pool != p.pool || m.Key != key) {
		err = connectors.ErrNoSuchUpload
	}
	return dir, m, err
}

func (p *sharedPool) CreateMultipartUpload(_ context.Context, key, contentType string) (connectors.MultipartInfo, error) {
	if _, name, err := sharedKey(key); err != nil || name == "" {
		return connectors.MultipartInfo{}, connectors.ErrInvalidPath
	}
	id, err := p.parts().Create(sharedUpload{Pool: p.pool, Token: uuid.New(), Key: key, Mime: contentType})
	return connectors.MultipartInfo{UploadID: id}, err
}

func (p *sharedPool) UploadPart(_ context.Context, key, uploadID string, partNumber int, r io.Reader, size int64) (string, error) {
	dir, m, err := p.upload(key, uploadID)
	if err != nil {
		return "", err
	}
	if m.Object != nil {
		return "", connectors.ErrNoSuchUpload
	}
	return connectors.SavePart(dir, partNumber, r, size)
}

func (p *sharedPool) CompleteMultipartUpload(ctx context.Context, key, uploadID string, parts []connectors.CompletedPart) (connectors.Object, error) {
	dir, m, err := p.upload(key, uploadID)
	if err != nil {
		return connectors.Object{}, err
	}
	if m.Object != nil { // the first answer was lost
		return *m.Object, nil
	}
	body, err := connectors.OpenParts(dir, parts)
	if err != nil {
		return connectors.Object{}, err
	}
	defer body.Close()
	obj, err := p.write(ctx, sharedWrite{key: key, mime: m.Mime, body: body, size: body.Size, token: m.Token, settle: true, rewind: func() io.Reader {
		body.Rewind()
		return body
	}})
	if err != nil {
		return obj, err
	}
	m.Object = &obj
	p.parts().Finish(dir, m)
	return obj, nil
}

func (p *sharedPool) AbortMultipartUpload(_ context.Context, key, uploadID string) error {
	dir, _, err := p.upload(key, uploadID)
	if err != nil {
		return err
	}
	return p.parts().Remove(dir)
}
