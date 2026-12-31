//go:build !windows

package main

// Stand-ins that let the shared code be tested where there is no Windows. The agent is only shipped for Windows.

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
)

func settingsRoot() string                  { return os.Getenv("JARVIS_HOME") }
func protectedFolders() []string            { return []string{settingsRoot(), "/etc", "/usr"} }
func suggestedFolders() []string            { return nil }
func startMenu() []App                      { return nil }
func protect(s string) (string, error)      { return s, nil }
func unprotect(s string) (string, error)    { return s, nil }
func installDir() string                    { return filepath.Join(settingsRoot(), "bin") }
func startAtSignIn(string) error            { return nil }
func dontStartAtSignIn()                    {}
func background(exe, instance string) error { return exec.Command(exe, "run", instance).Start() }

var shellOpen = func(target, folder string) error { return errors.New("Only on Windows") }
var recycle = func(path string) error {
	bin := filepath.Join(settingsRoot(), "trash")
	os.MkdirAll(bin, 0o700)
	return os.Rename(path, filepath.Join(bin, filepath.Base(path)))
}

func moveFile(from, to string) error { return os.Rename(from, to) }

func shellCommand(w Workflow) *exec.Cmd {
	cmd := exec.Command("sh", "-c", w.Command)
	cmd.Dir = w.Folder
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	return cmd
}
func killTree(cmd *exec.Cmd) { syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL) }
