package connectors

import (
	"context"
	"time"

	"github.com/minio/minio-go/v7"
)

// B2 has no conditional delete. Hide only after the verified source is
// still current. Check the exact predecessor again after creating the marker.
// If another writer raced us, roll back only our own marker.
func (m moverS3) hideB2(ctx context.Context, n moverStat) error {
	key := n.Ref.Key
	if n.Folder {
		key += "/"
	}
	full := m.s.fullKey(key)
	now, id, err := m.head(ctx, key)
	if err != nil {
		return err
	}
	if id == "" || id == "null" || now.etag != n.etag || (!n.Folder && (id != n.versionID || now.Version != n.Version)) || (n.Folder && now.Size != 0) {
		return ErrTransferChanged
	}
	if !m.b2Predecessor(ctx, full, "", id) {
		return ErrTransferChanged
	}
	// The no-retry client prevents a lost response creating multiple markers.
	objects := make(chan minio.ObjectInfo, 1)
	objects <- minio.ObjectInfo{Key: full}
	close(objects)
	finish, cancel := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
	defer cancel()
	if err := ctx.Err(); err != nil {
		return err
	}
	result, ok := <-m.s.b2Drive.RemoveObjectsWithResult(finish, m.s.bucket, objects, minio.RemoveObjectsOptions{})
	if result.Err != nil {
		return moverS3Error(finish, result.Err)
	}
	marker := result.DeleteMarkerVersionID
	if !ok || result.ObjectName != full || !result.DeleteMarker || marker == "" || marker == "null" || marker == id {
		return ErrTransferChanged
	}
	if m.b2Predecessor(finish, full, marker, id) {
		return nil
	}
	rollback, stop := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer stop()
	if err := m.s.b2Drive.RemoveObject(rollback, m.s.bucket, full, minio.RemoveObjectOptions{VersionID: marker}); err != nil {
		return moverS3Error(rollback, err)
	}
	return ErrTransferChanged
}

func (m moverS3) b2Predecessor(ctx context.Context, key, marker, id string) bool {
	list, stop := context.WithCancel(ctx)
	defer stop()
	for v := range m.s.client.ListObjectsIter(list, m.s.bucket, minio.ListObjectsOptions{Prefix: key, Recursive: true, WithVersions: true, MaxKeys: 2}) {
		if v.Err != nil || v.Key != key {
			return false
		}
		if marker == "" {
			return !v.IsDeleteMarker && v.VersionID == id
		}
		if !v.IsDeleteMarker || v.VersionID != marker {
			return false
		}
		marker = ""
	}
	return false
}
