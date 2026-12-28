package connectors

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strings"
)

// Use a fresh path cache and the database root even when the registry has
// a connector created before an account settings update.
func (c *gdriveConnector) FileReferences(settings json.RawMessage) (FileReferences, error) {
	root, err := googleRoot(settings)
	if err != nil {
		return nil, err
	}
	return &gdriveConnector{rootFolder: root, tokenSrc: c.tokenSrc, paths: map[string]driveFile{}}, nil
}

func googleRoot(settings json.RawMessage) (string, error) {
	var cfg struct {
		Root string `json:"root_folder_id"`
	}
	if len(settings) > 0 && json.Unmarshal(settings, &cfg) != nil {
		return "", ErrInvalidPath
	}
	if cfg.Root == "" {
		cfg.Root = "root"
	}
	return cfg.Root, nil
}

func (c *gdriveConnector) ResolveFile(ctx context.Context, key string) (string, error) {
	obj, err := c.StatObject(ctx, key)
	if err != nil {
		return "", err
	}
	if obj.ID == "" {
		return "", ErrMissing
	}
	return obj.ID, nil
}

type referenceMetadata struct {
	driveFile
	Parents []string `json:"parents"`
	Trashed *bool    `json:"trashed"`
}

func (c *gdriveConnector) referenceMetadata(ctx context.Context, client *http.Client, id string) (f referenceMetadata, err error) {
	if id == "" || id == "." || id == ".." || strings.Contains(id, "/") {
		return f, ErrMissing
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, driveAPI+"/files/"+url.PathEscape(id)+"?fields=id,name,size,mimeType,trashed,parents", nil)
	if err != nil {
		return f, err
	}
	resp, err := client.Do(req)
	if err != nil {
		return f, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return f, c.driveError(resp, "file reference")
	}
	if err = json.NewDecoder(resp.Body).Decode(&f); err != nil {
		return f, err
	}
	if f.ID == "" || (id != "root" && id != f.ID) || f.Trashed == nil || *f.Trashed || f.MimeType == "" {
		return f, ErrMissing
	}
	return f, refuseBlob(f.Name)
}

func (c *gdriveConnector) ReadFile(ctx context.Context, id string, download bool) (io.ReadCloser, Object, error) {
	client, err := c.client(ctx)
	if err != nil {
		return nil, Object{}, err
	}
	root, err := c.referenceMetadata(ctx, client, c.rootFolder)
	if err != nil || root.MimeType != folderMime || root.ID == id {
		return nil, Object{}, ErrMissing
	}
	file, err := c.referenceMetadata(ctx, client, id)
	if err != nil {
		return nil, Object{}, err
	}
	suffix := "?alt=media"
	if strings.HasPrefix(file.MimeType, "application/vnd.google-apps.") {
		switch strings.TrimPrefix(file.MimeType, "application/vnd.google-apps.") {
		case "document", "spreadsheet", "presentation", "drawing":
			suffix = "/export?mimeType=application%2Fpdf"
			file.Name += ".pdf"
			file.Size = -1
		default:
			return nil, Object{}, ErrNotSupported
		}
	}
	// The "root" alias resolves to an opaque ID. A parentless item is not
	// proof of membership (e.g. shared or orphaned files).
	seen := map[string]bool{id: true}
	for node := file; ; {
		if len(node.Parents) != 1 {
			return nil, Object{}, ErrMissing
		}
		parent := node.Parents[0]
		if parent == root.ID {
			break
		}
		if seen[parent] || len(seen) > 100 {
			return nil, Object{}, ErrMissing
		}
		seen[parent] = true
		node, err = c.referenceMetadata(ctx, client, parent)
		if err != nil || node.MimeType != folderMime {
			return nil, Object{}, ErrMissing
		}
	}
	if !download {
		return nil, Object{ID: file.ID, Key: file.Name, Size: file.Size}, nil
	}
	return c.download(ctx, client, file.Name, file.driveFile, suffix)
}
