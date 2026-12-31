package main

import (
	"bytes"
	"encoding/xml"
	"errors"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"

	"golang.org/x/sys/unix"
)

const (
	system     = "macOS"
	agentFile  = "jarvis-agent"
	appKind    = ".app"
	appExample = "App name, or drag an app here: "
	appList    = "Applications folder"
	folderLike = "/Users/you/Documents"
	label      = "com.jarvis.agent"
)

var commonApps = []string{"safari", "google chrome", "firefox", "mail", "messages", "facetime", "calendar", "notes", "reminders", "music", "spotify", "photos", "finder", "calculator", "microsoft word", "microsoft excel", "microsoft powerpoint", "pages", "numbers", "keynote", "visual studio code", "whatsapp"}

func userHome() string        { h, _ := os.UserHomeDir(); return h }
func library(p string) string { return filepath.Join(userHome(), "Library", p) }
func settingsRoot() string    { return library("Application Support") }
func installDir() string      { return filepath.Join(settingsRoot(), "JARVIS", "bin") }
func launchAgent() string     { return library("LaunchAgents/" + label + ".plist") }

func protectedFolders() []string {
	return []string{"/System", "/Library", "/Applications", "/usr", "/bin", "/sbin", "/private/etc", "/private/var", filepath.Join(userHome(), "Library"), filepath.Join(userHome(), ".ssh")}
}

func suggestedFolders() []string {
	var out []string
	for _, f := range []string{"Documents", "Desktop", "Downloads"} {
		out = append(out, filepath.Join(userHome(), f))
	}
	return out
}

// installedApps lists what is in the Applications folders, by name.
func installedApps() []App {
	out := []App{{"Finder", "/System/Library/CoreServices/Finder.app"}}
	for _, root := range []string{"/Applications", filepath.Join(userHome(), "Applications"), "/System/Applications"} {
		filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
			if err != nil {
				return fs.SkipDir
			}
			if ext(path) == appKind {
				out = append(out, App{strings.TrimSuffix(d.Name(), filepath.Ext(d.Name())), path})
				if d.IsDir() {
					return fs.SkipDir
				}
			} else if d.IsDir() && strings.Count(strings.TrimPrefix(path, root), "/") > 1 {
				return fs.SkipDir
			}
			return nil
		})
	}
	return out
}

// security talks to the login keychain. Commands go in through a pipe, so that nothing secret shows in the list of processes.
func security(command string) error {
	cmd := exec.Command("/usr/bin/security", "-i")
	cmd.Stdin = strings.NewReader(command + "\n")
	out, err := cmd.CombinedOutput()
	if err != nil || bytes.Contains(out, []byte("rror")) {
		return errors.New("the keychain did not accept it")
	}
	return nil
}

const inKeychain = "keychain"

func protect(plain string) (string, error) {
	if strings.ContainsAny(plain, "\"\\\n ") {
		return "", errors.New("unexpected key")
	}
	if err := security(`add-generic-password -U -s JARVIS -a agent -w "` + plain + `"`); err != nil {
		return "", err
	}
	return inKeychain, nil
}

func unprotect(text string) (string, error) {
	if text != inKeychain {
		return "", errors.New("unreadable")
	}
	out, err := exec.Command("/usr/bin/security", "find-generic-password", "-s", "JARVIS", "-a", "agent", "-w").Output()
	if key := strings.TrimSpace(string(out)); err == nil && key != "" {
		return key, nil
	}
	return "", errors.New("the keychain did not give the key")
}

// shellOpen does what a double click does.
var shellOpen = func(target, folder string) error {
	args := []string{target}
	if ext(target) == appKind {
		args = []string{"-a", target}
		if folder != "" {
			args = append(args, folder)
		}
	}
	if out, err := exec.Command("/usr/bin/open", args...).CombinedOutput(); err != nil {
		return errors.New("macOS could not open it. " + strings.TrimSpace(string(out)))
	}
	return nil
}

// moveFile never replaces an existing file, even one that appeared a moment ago.
func moveFile(from, to string) error {
	err := unix.RenamexNp(from, to, unix.RENAME_EXCL)
	if errors.Is(err, unix.EXDEV) {
		return errors.New("I can't move things from one disk to another")
	}
	return err
}

var recycle = func(path string) error {
	cmd := exec.Command("/usr/bin/trash", path) // part of macOS since version 14 or 15
	if _, err := os.Stat("/usr/bin/trash"); err != nil {
		cmd = exec.Command("/usr/bin/osascript", "-e", "on run argv", "-e", `tell application "Finder" to delete (POSIX file (item 1 of argv) as alias)`, "-e", "end run", path)
	}
	if err := cmd.Run(); err != nil {
		return errors.New("macOS did not move it to the Bin")
	}
	return nil
}

func shellCommand(w Workflow) *exec.Cmd {
	quote := func(s string) string { return "'" + strings.ReplaceAll(s, "'", `'\''`) + "'" }
	if w.Stays {
		// Its own Terminal window, which the user can see and close.
		file := filepath.Join(home(), "workflow.command")
		os.WriteFile(file, []byte("#!/bin/zsh -l\ncd "+quote(w.Folder)+" || exit 1\n"+w.Command+"\n"), 0o700)
		os.Chmod(file, 0o700)
		return exec.Command("/usr/bin/open", "-a", "Terminal", file)
	}
	cmd := exec.Command("/bin/zsh", "-lc", w.Command)
	cmd.Dir = w.Folder
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	return cmd
}

func background(exe, instance string) error {
	cmd := exec.Command(exe, "run", instance)
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	return cmd.Start()
}

func plist(exe string) string {
	var path bytes.Buffer
	xml.EscapeText(&path, []byte(exe))
	return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>` + label + `</string>
<key>ProgramArguments</key><array><string>` + path.String() + `</string><string>start</string></array>
<key>RunAtLoad</key><true/>
<key>AbandonProcessGroup</key><true/>
</dict></plist>
`
}

func startAtSignIn(exe string) error {
	if err := os.MkdirAll(filepath.Dir(launchAgent()), 0o755); err != nil {
		return err
	}
	return os.WriteFile(launchAgent(), []byte(plist(exe)), 0o644) // macOS reads it at the next sign-in
}

func dontStartAtSignIn() { os.Remove(launchAgent()) }

func installGit()    { inWindow("/usr/bin/xcode-select", "--install") }
func installClaude() { inWindow("/bin/bash", "-c", "curl -fsSL https://claude.ai/install.sh | bash") }
