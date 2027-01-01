package connectors

import (
	"bytes"
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
	"github.com/minio/minio-go/v7/pkg/s3utils"
)

// s3Connector proxies object operations to any S3-compatible endpoint (AWS S3,
// MinIO, Wasabi, Cloudflare R2, ...) using the connected account's access key.
// Multipart uploads are passed through, so no staging is needed on this
// backend.
type s3Connector struct {
	endpoint   string
	options    minio.Options
	b2Drive    *minio.Core
	core       *minio.Core
	client     *minio.Client
	bucket     string
	rootPrefix string
}

var b2Endpoint = regexp.MustCompile(`^s3\.([a-z0-9-]+)\.backblazeb2\.com$`)

func newS3Connector(account AccountInput, creds Credentials) (*s3Connector, error) {
	endpoint := creds.string("endpoint")
	accessKey := creds.string("access_key_id")
	secretKey := creds.string("secret_access_key")
	bucket := creds.string("bucket")
	if endpoint == "" || accessKey == "" || secretKey == "" {
		return nil, fmt.Errorf("s3_compatible account %s requires endpoint, access_key_id and secret_access_key credentials", account.ID)
	}

	// Settings may override the region and TLS behaviour for self-hosted
	// endpoints (e.g. MinIO on plain HTTP inside a private network).
	region := creds.string("region")
	// TLS is on unless the credentials explicitly opt out (self-hosted
	// MinIO on plain HTTP); settings may override below.
	secure := true
	if _, present := creds["secure"]; present {
		secure = creds.bool("secure")
	}
	tlsSkipVerify := creds.bool("tls_skip_verify")

	if len(account.Settings) > 0 {
		var settings struct {
			Bucket        *string `json:"bucket"`
			RootPrefix    string  `json:"root_prefix"`
			Region        *string `json:"region"`
			Secure        *bool   `json:"secure"`
			TLSSkipVerify *bool   `json:"tls_skip_verify"`
		}
		if err := json.Unmarshal(account.Settings, &settings); err == nil {
			if settings.Bucket != nil && *settings.Bucket != "" {
				bucket = *settings.Bucket
			}
			if settings.Region != nil && *settings.Region != "" {
				region = *settings.Region
			}
			if settings.Secure != nil {
				secure = *settings.Secure
			}
			if settings.TLSSkipVerify != nil {
				tlsSkipVerify = *settings.TLSSkipVerify
			}
		}
	}

	if bucket == "" {
		return nil, fmt.Errorf("s3_compatible account %s requires a bucket (credentials or settings)", account.ID)
	}

	host := (&url.URL{Host: endpoint}).Hostname()
	b2 := b2Endpoint.FindStringSubmatch(strings.TrimSuffix(strings.ToLower(host), "."))
	if b2 != nil && region == "" {
		region = b2[1]
	}
	opts := &minio.Options{
		Creds:  credentials.NewStaticV4(accessKey, secretKey, ""),
		Secure: secure,
		Region: region,
	}

	// Block non-public dial targets unless the server opted in; literal IPs
	// fail here so Connect rejects them without a request. Proxy stays nil.
	if LiteralEndpointBlocked(host, account.AllowPrivateEndpoints) {
		return nil, ErrEndpointBlocked
	}
	transport, err := minio.DefaultTransport(secure)
	if err != nil {
		return nil, err
	}
	if tlsSkipVerify {
		if transport.TLSClientConfig == nil {
			transport.TLSClientConfig = &tls.Config{}
		}
		transport.TLSClientConfig.InsecureSkipVerify = true //nolint:gosec // opt-in for self-hosted endpoints
	}
	transport.Proxy = nil
	transport.DialContext = guardedDialer(account.AllowPrivateEndpoints).DialContext
	opts.Transport = transport
	client, err := minio.New(endpoint, opts)
	if err != nil {
		return nil, (err)
	}

	var drive *minio.Core
	if b2 != nil {
		drive, err = newB2DriveCore(endpoint, *opts)
		if err != nil {
			return nil, err
		}
	}
	return &s3Connector{
		endpoint: endpoint, options: *opts,
		b2Drive:    drive,
		core:       &minio.Core{Client: client},
		client:     client,
		bucket:     bucket,
		rootPrefix: rootPrefixFrom(account),
	}, nil
}

// Sentinel outcomes of TestS3Connection, mapped to safe messages by callers.
var (
	ErrS3TestBucketNotFound = errors.New("bucket not found")
	ErrS3TestAccessDenied   = errors.New("access denied")
	ErrS3TestSignature      = errors.New("request signature rejected")
	ErrS3TestTLS            = errors.New("tls connection failed")
	ErrS3TestUnreachable    = errors.New("endpoint unreachable")
	ErrS3TestInvalidBucket  = errors.New("invalid bucket name")
	ErrS3TestInvalidReply   = errors.New("endpoint did not return an S3 listing")
	ErrS3TestFailed         = errors.New("connection test failed")
)

// s3TestTimeout bounds one connection test.
const s3TestTimeout = 10 * time.Second

// TestS3Connection exercises unsaved credentials with one read-only listing
// (max one key) against the configured bucket; it writes nothing.
func TestS3Connection(ctx context.Context, account AccountInput, raw []byte) error {
	var creds Credentials
	if err := json.Unmarshal(raw, &creds); err != nil {
		return fmt.Errorf("parse credentials: %w", err)
	}
	conn, err := newS3Connector(account, creds)
	if err != nil {
		return err
	}
	return conn.testConnection(ctx)
}

// probeTransport attaches the probe context (Core ignores ctx) and records
// the reply prefix so the XML root can prove an S3 listing came back.
type probeTransport struct {
	base http.RoundTripper
	ctx  context.Context
	body *[]byte
}

func (t probeTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	*t.body = (*t.body)[:0]
	resp, err := t.base.RoundTrip(r.WithContext(t.ctx))
	if err != nil || resp == nil || resp.Body == nil {
		return resp, err
	}
	resp.Body = &sniffBody{r: resp.Body, buf: t.body}
	return resp, nil
}

type sniffBody struct {
	r   io.ReadCloser
	buf *[]byte
}

func (s *sniffBody) Read(p []byte) (int, error) {
	n, err := s.r.Read(p)
	if n > 0 && len(*s.buf) < 8192 {
		keep := min(n, 8192-len(*s.buf))
		*s.buf = append(*s.buf, p[:keep]...)
	}
	return n, err
}

func (s *sniffBody) Close() error { return s.r.Close() }

// xmlRootName returns the first element's local name, or "" if none parses.
func xmlRootName(b []byte) string {
	dec := xml.NewDecoder(bytes.NewReader(b))
	for {
		tok, err := dec.Token()
		if err != nil {
			return ""
		}
		if start, ok := tok.(xml.StartElement); ok {
			return start.Name.Local
		}
	}
}

func (c *s3Connector) testConnection(ctx context.Context) error {
	if err := s3utils.CheckValidBucketName(c.bucket); err != nil {
		slogWarnS3Test("InvalidBucketName", 0)
		return ErrS3TestInvalidBucket
	}
	ctx, cancel := context.WithTimeout(ctx, s3TestTimeout)
	defer cancel()
	opts := c.options
	opts.MaxRetries = 1
	var prefix []byte
	base := opts.Transport
	if base == nil {
		base = http.DefaultTransport
	}
	opts.Transport = probeTransport{base: base, ctx: ctx, body: &prefix}
	probe, err := minio.NewCore(c.endpoint, &opts)
	if err != nil {
		return classifyS3TestError(ctx, err)
	}
	if _, err := probe.ListObjectsV2(c.bucket, c.rootPrefix, "", "", "", 1); err != nil {
		return classifyS3TestError(ctx, err)
	}
	if xmlRootName(prefix) != "ListBucketResult" {
		slogWarnS3Test("Unknown", http.StatusOK)
		return ErrS3TestInvalidReply
	}
	return nil
}

func slogWarnS3Test(code string, status int) {
	slog.Warn("S3 connection test failed", "code", code, "status", status)
}

// recognizedS3TestCodes are the only upstream codes kept for logging.
var recognizedS3TestCodes = map[string]bool{
	"NoSuchBucket": true, "AccessDenied": true, "Unauthorized": true,
	"InvalidAccessKeyId": true, "InvalidClientTokenId": true,
	"SignatureDoesNotMatch": true, "AuthorizationHeaderMalformed": true,
	"AuthFailure": true, "RequestTimeTooSkewed": true,
	"ServiceUnavailable": true, "SlowDown": true, "InternalError": true,
	"RequestTimeout": true, "TooManyRequests": true,
}

func classifyS3TestError(ctx context.Context, err error) error {
	if errors.Is(err, ErrEndpointBlocked) {
		slogWarnS3Test("Unknown", 0)
		return ErrEndpointBlocked
	}
	e := minio.ToErrorResponse(err)
	code := e.Code
	if !recognizedS3TestCodes[code] {
		code = "Unknown"
	}
	slogWarnS3Test(code, e.StatusCode)
	switch e.Code {
	case "NoSuchBucket":
		return ErrS3TestBucketNotFound
	case "AccessDenied", "Unauthorized", "InvalidAccessKeyId", "InvalidClientTokenId":
		return ErrS3TestAccessDenied
	case "AuthorizationHeaderMalformed", "SignatureDoesNotMatch", "AuthFailure", "RequestTimeTooSkewed":
		return ErrS3TestSignature
	}
	if isTLSError(err) {
		return ErrS3TestTLS
	}
	if e.StatusCode == http.StatusForbidden {
		return ErrS3TestAccessDenied
	}
	if e.StatusCode == http.StatusNotFound {
		return ErrS3TestBucketNotFound
	}
	if e.StatusCode == 0 || ctx.Err() != nil || errors.Is(err, context.DeadlineExceeded) || errors.Is(err, context.Canceled) {
		return ErrS3TestUnreachable
	}
	return ErrS3TestFailed
}

func isTLSError(err error) bool {
	var certErr *tls.CertificateVerificationError
	var unknownAuthority x509.UnknownAuthorityError
	var invalidCert x509.CertificateInvalidError
	var hostnameErr x509.HostnameError
	var recordHeader tls.RecordHeaderError
	if errors.As(err, &certErr) || errors.As(err, &unknownAuthority) || errors.As(err, &invalidCert) ||
		errors.As(err, &hostnameErr) || errors.As(err, &recordHeader) {
		return true
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "http response to https") ||
		strings.Contains(msg, "certificate") || strings.Contains(msg, "tls:")
}

func rootPrefixFrom(account AccountInput) string {
	if len(account.Settings) == 0 {
		return ""
	}

	var settings struct {
		RootPrefix string `json:"root_prefix"`
	}
	if err := json.Unmarshal(account.Settings, &settings); err != nil {
		return ""
	}

	return settings.RootPrefix
}

// fullKey joins the root prefix with the gateway object key.
func (c *s3Connector) fullKey(key string) string {
	return c.rootPrefix + key
}

// stripKey removes the root prefix from a backing key so gateway responses
// never leak it.
func (c *s3Connector) stripKey(key string) string {
	return strings.TrimPrefix(key, c.rootPrefix)
}

func toObject(info minio.ObjectInfo) Object {
	etag := strings.Trim(info.ETag, `"`)
	return Object{
		Key:          info.Key,
		Size:         info.Size,
		ETag:         etag,
		ContentType:  info.ContentType,
		LastModified: info.LastModified,
	}
}

func (c *s3Connector) PutObject(ctx context.Context, key string, r io.Reader, size int64, contentType string) (Object, error) {
	info, err := c.core.PutObject(ctx, c.bucket, c.fullKey(key), r, size, "", "", minio.PutObjectOptions{
		ContentType: contentType,
	})
	if err != nil {
		return Object{}, (err)
	}

	return Object{
		Key:          key,
		Size:         info.Size,
		ETag:         strings.Trim(info.ETag, `"`),
		ContentType:  contentType,
		LastModified: time.Now(),
	}, nil
}

func (c *s3Connector) GetObject(ctx context.Context, key string) (io.ReadCloser, Object, error) {
	reader, info, _, err := c.core.GetObject(ctx, c.bucket, c.fullKey(key), minio.GetObjectOptions{})
	if err != nil {
		return nil, Object{}, (err)
	}

	return reader, toObject(info), nil
}

func (c *s3Connector) StatObject(ctx context.Context, key string) (Object, error) {
	info, err := c.core.Client.StatObject(ctx, c.bucket, c.fullKey(key), minio.StatObjectOptions{})
	if err != nil {
		return Object{}, (err)
	}

	return toObject(info), nil
}

func (c *s3Connector) DeleteObject(ctx context.Context, key string) error {
	return (c.core.Client.RemoveObject(ctx, c.bucket, c.fullKey(key), minio.RemoveObjectOptions{}))
}

func (c *s3Connector) ListObjects(ctx context.Context, prefix, delimiter, continuationToken string, maxKeys int) (ListPage, error) {
	return c.listObjects(prefix, delimiter, continuationToken, maxKeys, false)
}

func (c *s3Connector) listObjects(prefix, delimiter, continuationToken string, maxKeys int, categories bool) (ListPage, error) {
	if maxKeys <= 0 {
		maxKeys = 1000
	}

	after, found := strings.CutPrefix(continuationToken, s3After)
	if found {
		after, continuationToken = c.fullKey(after), ""
	} else {
		after = ""
	}
	result, err := c.core.ListObjectsV2(c.bucket, c.fullPrefix(prefix), after, continuationToken, delimiter, maxKeys)
	if err != nil {
		return ListPage{}, (err)
	}

	page := ListPage{
		IsTruncated:           result.IsTruncated,
		NextContinuationToken: result.NextContinuationToken,
	}

	for _, info := range result.Contents {
		if categories && !strings.HasPrefix(info.Key, c.fullPrefix(prefix)) {
			return ListPage{}, ErrDenied
		}
		page.Objects = append(page.Objects, Object{
			Key:          c.stripKey(info.Key),
			Size:         info.Size,
			ETag:         strings.Trim(info.ETag, `"`),
			ContentType:  info.ContentType,
			LastModified: info.LastModified,
		})
	}

	for _, cp := range result.CommonPrefixes {
		if categories && !strings.HasPrefix(cp.Prefix, c.fullPrefix(prefix)) {
			return ListPage{}, ErrDenied
		}
		page.CommonPrefixes = append(page.CommonPrefixes, c.stripKey(cp.Prefix))
	}

	return page, nil
}

// fullPrefix joins the root prefix with the requested listing prefix.
func (c *s3Connector) fullPrefix(prefix string) string {
	return c.rootPrefix + prefix
}

func (c *s3Connector) CreateMultipartUpload(ctx context.Context, key, contentType string) (MultipartInfo, error) {
	uploadID, err := c.core.NewMultipartUpload(ctx, c.bucket, c.fullKey(key), minio.PutObjectOptions{
		ContentType: contentType,
	})
	if err != nil {
		return MultipartInfo{}, (err)
	}

	return MultipartInfo{UploadID: uploadID}, nil
}

func (c *s3Connector) UploadPart(ctx context.Context, key, uploadID string, partNumber int, r io.Reader, size int64) (string, error) {
	return c.uploadPart(ctx, key, uploadID, partNumber, r, size, minio.PutObjectPartOptions{})
}

func (c *s3Connector) uploadPart(ctx context.Context, key, uploadID string, partNumber int, r io.Reader, size int64, opts minio.PutObjectPartOptions) (string, error) {
	part, err := c.core.PutObjectPart(ctx, c.bucket, c.fullKey(key), uploadID, partNumber, r, size, opts)
	if err != nil {
		return "", (err)
	}

	return strings.Trim(part.ETag, `"`), nil
}

func (c *s3Connector) CompleteMultipartUpload(ctx context.Context, key, uploadID string, parts []CompletedPart) (Object, error) {
	return c.completeParts(ctx, key, uploadID, parts, minio.PutObjectOptions{})
}

func (c *s3Connector) completeParts(ctx context.Context, key, uploadID string, parts []CompletedPart, opts minio.PutObjectOptions) (Object, error) {
	complete := make([]minio.CompletePart, 0, len(parts))
	for _, p := range parts {
		complete = append(complete, minio.CompletePart{PartNumber: p.PartNumber, ETag: p.ETag})
	}

	info, err := c.core.CompleteMultipartUpload(ctx, c.bucket, c.fullKey(key), uploadID, complete, opts)
	if err != nil {
		return Object{}, (err)
	}

	return Object{
		Key:          key,
		Size:         info.Size,
		ETag:         strings.Trim(info.ETag, `"`),
		LastModified: time.Now(),
	}, nil
}

func (c *s3Connector) AbortMultipartUpload(ctx context.Context, key, uploadID string) error {
	return (c.core.AbortMultipartUpload(ctx, c.bucket, c.fullKey(key), uploadID))
}
