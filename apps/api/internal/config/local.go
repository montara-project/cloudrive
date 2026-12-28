package config

import (
	"os"
	"path/filepath"
)

// LocalStorageRoot never defaults to the process directory or filesystem root.
func LocalStorageRoot() string {
	dir := os.Getenv("LOCAL_STORAGE_ROOT")
	if !filepath.IsAbs(dir) {
		return ""
	}
	root, err := filepath.EvalSymlinks(dir)
	if err != nil || filepath.Dir(root) == root || root != filepath.Clean(dir) {
		return ""
	}
	info, err := os.Stat(root)
	if err != nil || !info.IsDir() {
		return ""
	}
	return root
}
