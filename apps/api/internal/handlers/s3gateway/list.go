package s3gateway

import (
	"context"
	"encoding/xml"
	"net/url"
	"strconv"
	"strings"
	"time"

	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/models"

	"github.com/gofiber/fiber/v3"
)

const s3Xmlns = "http://s3.amazonaws.com/doc/2006-03-01/"

// A V1 marker with this prefix is a token of the provider and not a key. Only
// the provider knows how to go on after a common prefix.
const markerToken = "cloudrive-token:"

type listBucketResult struct {
	XMLName        xml.Name  `xml:"ListBucketResult"`
	Xmlns          string    `xml:"xmlns,attr"`
	Name           string    `xml:"Name"`
	Prefix         string    `xml:"Prefix"`
	Delimiter      string    `xml:"Delimiter,omitempty"`
	EncodingType   string    `xml:"EncodingType,omitempty"`
	MaxKeys        int       `xml:"MaxKeys"`
	IsTruncated    bool      `xml:"IsTruncated"`
	Contents       []objectX `xml:"Contents"`
	CommonPrefixes []prefixX `xml:"CommonPrefixes"`

	// V1
	Marker     *string `xml:"Marker"`
	NextMarker string  `xml:"NextMarker,omitempty"`
	// V2
	KeyCount              *int   `xml:"KeyCount"`
	StartAfter            string `xml:"StartAfter,omitempty"`
	ContinuationToken     string `xml:"ContinuationToken,omitempty"`
	NextContinuationToken string `xml:"NextContinuationToken,omitempty"`
}

type objectX struct {
	Key          string    `xml:"Key"`
	Size         int64     `xml:"Size"`
	ETag         string    `xml:"ETag"`
	StorageClass string    `xml:"StorageClass"`
	LastModified time.Time `xml:"LastModified"`
	Owner        *owner    `xml:"Owner"`
}

type prefixX struct {
	Prefix string `xml:"Prefix"`
}

// listParams are the query parameters that a plain listing can have.
var listParams = map[string]bool{
	"list-type": true, "prefix": true, "delimiter": true, "max-keys": true, "encoding-type": true,
	"marker": true, "continuation-token": true, "start-after": true, "fetch-owner": true,
}

// bucketGet answers GET /{bucket}. A subresource that is not known here must
// not be answered with a listing.
func (h *handler) bucketGet(c fiber.Ctx, credential *models.S3Credential, bucket string) error {
	args := c.Request().URI().QueryArgs()
	var known any
	switch {
	case args.Has("uploads"):
		known = struct {
			XMLName xml.Name `xml:"ListMultipartUploadsResult"`
			Bucket  string   `xml:"Bucket"`
		}{Bucket: bucket}
	case args.Has("location"):
		// Clients sign for the region they are told, and any region verifies.
		known = struct {
			XMLName xml.Name `xml:"LocationConstraint"`
			Xmlns   string   `xml:"xmlns,attr"`
		}{Xmlns: s3Xmlns}
	case args.Has("versioning"):
		known = struct {
			XMLName xml.Name `xml:"VersioningConfiguration"`
			Xmlns   string   `xml:"xmlns,attr"`
		}{Xmlns: s3Xmlns}
	default:
		for name := range args.All() {
			if key := string(name); !listParams[key] && !strings.HasPrefix(strings.ToLower(key), "x-") {
				return h.sendError(c, errNotImplemented)
			}
		}
		return h.listObjects(c, credential, bucket)
	}
	if _, _, err := h.connectorFor(c.Context(), credential, bucket); err != nil {
		return h.sendError(c, err)
	}
	return h.sendXML(c, 200, known)
}

func (h *handler) listObjects(c fiber.Ctx, credential *models.S3Credential, bucketName string) error {
	conn, bucket, err := h.connectorFor(c.Context(), credential, bucketName)
	if err != nil {
		return h.sendError(c, err)
	}

	prefix, delimiter, encoding := c.Query("prefix"), c.Query("delimiter"), c.Query("encoding-type")
	maxKeys := 1000
	if raw := c.Query("max-keys"); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 0 {
			return h.sendError(c, errInvalidArgument)
		}
		maxKeys = min(n, 1000)
	}
	if encoding != "" && encoding != "url" {
		return h.sendError(c, errInvalidArgument)
	}
	encode := func(s string) string { return s }
	if encoding == "url" {
		encode = func(s string) string { return strings.ReplaceAll(url.QueryEscape(s), "%2F", "/") }
	}

	result := listBucketResult{
		Xmlns: s3Xmlns, Name: bucket.Name, Prefix: encode(prefix), Delimiter: encode(delimiter), EncodingType: encoding, MaxKeys: maxKeys,
	}
	scope := rootScope(bucket)
	v2 := c.Query("list-type") == "2"
	token, after := c.Query("continuation-token"), c.Query("start-after")
	if v2 {
		result.ContinuationToken, result.StartAfter = token, encode(after)
	} else {
		marker := c.Query("marker")
		result.Marker = new(encode(marker))
		var found bool
		if token, found = strings.CutPrefix(marker, markerToken); !found {
			token, after = "", marker
		}
	}
	if token == "" && after != "" {
		token = connectors.AfterToken(conn, scopeKey(scope, after))
	}

	var page connectors.ListPage
	if maxKeys > 0 {
		ctx, cancel := context.WithTimeout(c.Context(), 2*time.Minute)
		defer cancel()
		if page, err = conn.ListObjects(ctx, scopeKey(scope, prefix), delimiter, token, maxKeys); err != nil {
			return h.sendError(c, err)
		}
	}

	var by *owner
	if !v2 || c.Query("fetch-owner") == "true" {
		by = &owner{ID: credential.WorkspaceID.String(), DisplayName: credential.AccessKeyID}
	}
	for _, o := range page.Objects {
		result.Contents = append(result.Contents, objectX{
			Key: encode(unscopeKey(scope, o.Key)), Size: o.Size, ETag: `"` + o.ETag + `"`,
			StorageClass: "STANDARD", LastModified: o.LastModified.UTC(), Owner: by,
		})
	}
	for _, p := range page.CommonPrefixes {
		result.CommonPrefixes = append(result.CommonPrefixes, prefixX{Prefix: encode(unscopeKey(scope, p))})
	}
	result.IsTruncated = page.IsTruncated
	if v2 {
		result.KeyCount = new(len(result.Contents) + len(result.CommonPrefixes))
		result.NextContinuationToken = page.NextContinuationToken
	} else if page.IsTruncated {
		result.NextMarker = markerToken + page.NextContinuationToken
	}
	return h.sendXML(c, 200, result)
}
