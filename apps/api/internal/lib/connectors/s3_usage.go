package connectors

import (
	"context"
	"github.com/minio/minio-go/v7"
	"sync"
	"time"
)

type S3Usage struct {
	Used        int64 `json:"used_bytes"`
	Partial     bool  `json:"partial"`
	Pending     bool  `json:"pending"`
	Unavailable bool  `json:"unavailable"`
}

func (c *s3Connector) scanUsage(ctx context.Context, limit int) S3Usage {
	var result S3Usage
	count := 0
	for item := range c.client.ListObjectsIter(ctx, c.bucket, minio.ListObjectsOptions{Prefix: c.rootPrefix, Recursive: true, MaxKeys: 1000}) {
		if item.Err != nil {
			result.Partial = count > 0
			result.Unavailable = count == 0
			return result
		}
		result.Used += item.Size
		count++
		if count >= limit {
			result.Partial = true
			return result
		}
	}
	if ctx.Err() != nil {
		result.Partial = count > 0
		result.Unavailable = count == 0
	}
	return result
}

type usageEntry struct {
	value S3Usage
	until time.Time
}
type S3UsageCache struct {
	mu      sync.Mutex
	entries map[string]usageEntry
}

// Scope to one account revision, even across unrelated registry invalidations.
// Cache failures too, so repeated page loads don't incur repeated list charges.
func (cache *S3UsageCache) Get(key string, conn Connector) S3Usage {
	cache.mu.Lock()
	defer cache.mu.Unlock()
	if cache.entries == nil {
		cache.entries = map[string]usageEntry{}
	}
	now := time.Now()
	if e, ok := cache.entries[key]; ok && now.Before(e.until) {
		return e.value
	}
	for k, e := range cache.entries {
		if !now.Before(e.until) {
			delete(cache.entries, k)
		}
	}
	c, ok := conn.(*s3Connector)
	if !ok {
		return S3Usage{Unavailable: true}
	}
	e := usageEntry{S3Usage{Pending: true}, now.Add(15 * time.Minute)}
	cache.entries[key] = e
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		result := c.scanUsage(ctx, 10000)
		cache.mu.Lock()
		cache.entries[key] = usageEntry{result, time.Now().Add(15 * time.Minute)}
		cache.mu.Unlock()
	}()
	return e.value
}
