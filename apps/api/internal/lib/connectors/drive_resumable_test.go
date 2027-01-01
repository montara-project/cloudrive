package connectors

import (
	"bytes"
	"fmt"
	"testing"
)

func TestDriveUploadResumableMultipart(t *testing.T) {
	for _, b2 := range []bool{false, true} {
		t.Run(fmt.Sprint("b2=", b2), func(t *testing.T) {
			fake, c := newFakeS3(t, b2)
			ctx := t.Context()
			u := DriveTransfer{Key: "large", Size: 9 << 20, MIME: "text/plain"}
			if err := u.Start(ctx, c); err != nil {
				t.Fatal(err)
			}
			if err := u.Stop(ctx, c); err != nil || len(fake.uploads) != 0 {
				t.Fatal("abort", err)
			}
			if err := u.Start(ctx, c); err != nil {
				t.Fatal(err)
			}
			if err := u.Send(ctx, c, []byte("short")); err == nil {
				t.Fatal("accepted small part")
			}
			content := bytes.Repeat([]byte("a"), int(u.Size))
			if err := u.Send(ctx, c, content[:5<<20]); err != nil {
				t.Fatal(err)
			}
			if len(u.Parts) != 1 || u.Sent != 5<<20 {
				t.Fatal("missing part")
			}
			if err := u.Send(ctx, c, content[5<<20:]); err != nil {
				t.Fatal(err)
			}
			obj := fake.current("root/large")
			if obj == nil || !bytes.Equal(obj.data, content) || len(fake.uploads) != 0 {
				t.Fatal("incorrect completed object")
			}
		})
	}
}
