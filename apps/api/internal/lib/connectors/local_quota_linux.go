package connectors

import (
	"fmt"
	"syscall"
)

// Quota is shared by accounts backed by the same filesystem.
func (c *localConnector) Quota() (total, used uint64, group string, err error) {
	root, err := c.open()
	if err != nil {
		return
	}
	defer root.Close()
	f, err := root.Open(".")
	if err != nil {
		return
	}
	defer f.Close()
	var stat syscall.Statfs_t
	if err = syscall.Fstatfs(int(f.Fd()), &stat); err != nil {
		return
	}
	var dev syscall.Stat_t
	if err = syscall.Fstat(int(f.Fd()), &dev); err != nil {
		return
	}
	return stat.Blocks * uint64(stat.Bsize), (stat.Blocks - stat.Bfree) * uint64(stat.Bsize), fmt.Sprintf("local-%x", dev.Dev), nil
}
