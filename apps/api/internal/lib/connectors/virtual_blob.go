package connectors

import (
	"fmt"
	"regexp"
	"slices"
	"strings"
)

// ErrVirtualBlob refuses direct access to a provider file that holds the bytes
// of a virtual pool file. Only the pool may read, change or remove it.
var ErrVirtualBlob = fmt.Errorf("storage pool file: %w", ErrDenied)

// SMB and OneDrive ignore case and trailing dots and spaces in names.
var virtualBlobName = regexp.MustCompile(`(?i)^cloudrive-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[. ]*$`)

// IsVirtualBlob reports whether any segment of a file name, key or path is the
// name of a virtual pool blob. An opaque provider ID is not a name.
func IsVirtualBlob(name string) bool {
	return slices.ContainsFunc(strings.FieldsFunc(name, func(r rune) bool { return r == '/' || r == '\\' }), virtualBlobName.MatchString)
}
