package s3gateway

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/xml"
	"io"
	"slices"
	"strings"
	"sync"
	"time"

	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/models"

	"github.com/gofiber/fiber/v3"
)

type deleteRequest struct {
	XMLName xml.Name `xml:"Delete"`
	Quiet   bool     `xml:"Quiet"`
	Objects []struct {
		Key       string `xml:"Key"`
		VersionID string `xml:"VersionId"`
	} `xml:"Object"`
}

type deletedX struct {
	Key string `xml:"Key"`
}

type deleteErrorX struct {
	Key     string `xml:"Key"`
	Code    string `xml:"Code"`
	Message string `xml:"Message"`
}

type deleteResult struct {
	XMLName xml.Name       `xml:"DeleteResult"`
	Xmlns   string         `xml:"xmlns,attr"`
	Deleted []deletedX     `xml:"Deleted"`
	Errors  []deleteErrorX `xml:"Error"`
}

// deleteBody is the largest valid request: 1000 keys of 1024 bytes, escaped.
const deleteBody = 8 << 20

func (h *handler) deleteObjects(c fiber.Ctx, credential *models.S3Credential, bucketName string) error {
	conn, bucket, err := h.connectorFor(c.Context(), credential, bucketName)
	if err != nil {
		return h.sendError(c, err)
	}
	body, _, err := payload(c)
	if err != nil {
		return h.sendError(c, err)
	}
	raw, err := io.ReadAll(io.LimitReader(body, deleteBody+1))
	if err != nil {
		return h.sendError(c, err)
	}
	// The signature covers only the declared hash of the body.
	if want := c.Get("X-Amz-Content-Sha256"); len(want) == 2*sha256.Size {
		if sum := sha256.Sum256(raw); !strings.EqualFold(want, hex.EncodeToString(sum[:])) {
			return h.sendError(c, errBodyHash)
		}
	}
	var req deleteRequest
	if len(raw) > deleteBody || xml.Unmarshal(raw, &req) != nil || len(req.Objects) == 0 || len(req.Objects) > 1000 {
		return h.sendError(c, errMalformedXML)
	}

	ctx, cancel := context.WithTimeout(context.WithoutCancel(c.Context()), 5*time.Minute)
	defer cancel()
	scope := rootScope(bucket)
	failed := make([]error, len(req.Objects))
	var wg sync.WaitGroup
	slots := make(chan struct{}, 8)
	for i, o := range req.Objects {
		if o.Key == "" || slices.Contains(strings.Split(o.Key, "/"), "..") {
			failed[i] = errInvalidArgument
			continue
		}
		if o.VersionID != "" && o.VersionID != "null" {
			failed[i] = errNotImplemented
			continue
		}
		slots <- struct{}{}
		wg.Go(func() {
			defer func() { <-slots }()
			failed[i] = deleteFile(ctx, conn, scopeKey(scope, o.Key))
		})
	}
	wg.Wait()

	result := deleteResult{Xmlns: s3Xmlns}
	for i, o := range req.Objects {
		if err := failed[i]; err != nil && !missing(err) {
			ae := mapError(err)
			if ae.code == "InternalError" && h.service.Logger != nil {
				h.service.Logger.Error("s3 gateway delete failed", "bucket", bucketName, "error", err)
			}
			result.Errors = append(result.Errors, deleteErrorX{Key: o.Key, Code: ae.code, Message: ae.message})
		} else if !req.Quiet {
			result.Deleted = append(result.Deleted, deletedX{Key: o.Key})
		}
	}
	return h.sendXML(c, 200, result)
}

// deleteFile never takes a folder with it. Pools have no folders to delete.
func deleteFile(ctx context.Context, conn connectors.Connector, key string) error {
	if files, ok := conn.(interface {
		DeleteFile(ctx context.Context, key string) error
	}); ok {
		return files.DeleteFile(ctx, key)
	}
	return conn.DeleteObject(ctx, key)
}
