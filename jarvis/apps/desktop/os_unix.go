//go:build !windows

package main

import (
	"os/exec"
	"syscall"
)

func killTree(cmd *exec.Cmd) { syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL) }
