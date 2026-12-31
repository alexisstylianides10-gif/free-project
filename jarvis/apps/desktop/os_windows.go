package main

import (
	"encoding/base64"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

const (
	system     = "Windows"
	agentFile  = "jarvis-agent.exe"
	appKind    = ".exe"
	appExample = "App name, or the full path of an .exe: "
	appList    = "Start menu"
	folderLike = "C:\\Users\\you\\Documents"
)

var commonApps = []string{"notepad", "calculator", "google chrome", "microsoft edge", "firefox", "word", "excel", "powerpoint", "outlook", "visual studio code", "spotify"}

const runKey = `Software\Microsoft\Windows\CurrentVersion\Run`

func settingsRoot() string { return os.Getenv("APPDATA") }

func protectedFolders() []string {
	return []string{os.Getenv("SystemRoot"), os.Getenv("ProgramFiles"), os.Getenv("ProgramFiles(x86)"), os.Getenv("ProgramData"), os.Getenv("APPDATA"), os.Getenv("LOCALAPPDATA")}
}

func suggestedFolders() []string {
	var out []string
	for _, id := range []*windows.KNOWNFOLDERID{windows.FOLDERID_Documents, windows.FOLDERID_Desktop, windows.FOLDERID_Downloads} {
		if p, err := windows.KnownFolderPath(id, 0); err == nil {
			out = append(out, p)
		}
	}
	return out
}

// installedApps lists what the Start menu offers, by name.
func installedApps() []App {
	out := []App{}
	for _, root := range []string{os.Getenv("APPDATA"), os.Getenv("ProgramData")} {
		filepath.WalkDir(filepath.Join(root, `Microsoft\Windows\Start Menu\Programs`), func(path string, d os.DirEntry, err error) error {
			if err == nil && !d.IsDir() && ext(path) == ".lnk" {
				out = append(out, App{strings.TrimSuffix(d.Name(), filepath.Ext(d.Name())), path})
			}
			return nil
		})
	}
	for name, exe := range map[string]string{"Notepad": "notepad.exe", "Calculator": "calc.exe", "Paint": "mspaint.exe"} {
		if path, err := exec.LookPath(exe); err == nil {
			out = append(out, App{name, path})
		}
	}
	return out
}

// DPAPI: only this Windows user, on this computer, can decrypt the result.
func protect(plain string) (string, error) {
	in := []byte(plain)
	var out windows.DataBlob
	if err := windows.CryptProtectData(&windows.DataBlob{Size: uint32(len(in)), Data: &in[0]}, nil, nil, 0, nil, windows.CRYPTPROTECT_UI_FORBIDDEN, &out); err != nil {
		return "", err
	}
	defer windows.LocalFree(windows.Handle(unsafe.Pointer(out.Data)))
	return base64.StdEncoding.EncodeToString(unsafe.Slice(out.Data, out.Size)), nil
}

func unprotect(text string) (string, error) {
	in, err := base64.StdEncoding.DecodeString(text)
	if err != nil || len(in) == 0 {
		return "", errors.New("unreadable")
	}
	var out windows.DataBlob
	if err := windows.CryptUnprotectData(&windows.DataBlob{Size: uint32(len(in)), Data: &in[0]}, nil, nil, 0, nil, windows.CRYPTPROTECT_UI_FORBIDDEN, &out); err != nil {
		return "", err
	}
	defer windows.LocalFree(windows.Handle(unsafe.Pointer(out.Data)))
	return string(unsafe.Slice(out.Data, out.Size)), nil
}

// shellOpen does what a double click does.
var shellOpen = func(target, folder string) error {
	file, err := windows.UTF16PtrFromString(target)
	if err != nil {
		return err
	}
	var args *uint16
	if folder != "" {
		if args, err = windows.UTF16PtrFromString(syscall.EscapeArg(folder)); err != nil {
			return err
		}
	}
	verb, _ := windows.UTF16PtrFromString("open")
	if err := windows.ShellExecute(0, verb, file, args, nil, windows.SW_SHOWNORMAL); err != nil {
		return fmt.Errorf("Windows could not open it: %w", err)
	}
	return nil
}

// moveFile never replaces an existing file, even one that appeared a moment ago.
func moveFile(from, to string) error {
	f, err := windows.UTF16PtrFromString(from)
	if err != nil {
		return err
	}
	t, err := windows.UTF16PtrFromString(to)
	if err != nil {
		return err
	}
	return windows.MoveFileEx(f, t, windows.MOVEFILE_COPY_ALLOWED|windows.MOVEFILE_WRITE_THROUGH)
}

var shFileOperation = windows.NewLazySystemDLL("shell32.dll").NewProc("SHFileOperationW")

var recycle = func(path string) error {
	const foDelete, silent, noConfirm, allowUndo, noErrorUI, warnIfPermanent = 3, 0x4, 0x10, 0x40, 0x400, 0x4000
	from, err := windows.UTF16FromString(path)
	if err != nil {
		return err
	}
	from = append(from, 0) // the list ends with a second zero
	op := struct {
		hwnd          uintptr
		wFunc         uint32
		from, to      *uint16
		flags         uint16
		aborted       int32
		names         uintptr
		progressTitle *uint16
	}{wFunc: foDelete, from: &from[0], flags: silent | noConfirm | allowUndo | noErrorUI | warnIfPermanent}
	code, _, _ := shFileOperation.Call(uintptr(unsafe.Pointer(&op)))
	if code != 0 || op.aborted != 0 {
		return errors.New("Windows did not move it to the Recycle Bin. It may be open in another program")
	}
	return nil
}

func shellCommand(w Workflow) *exec.Cmd {
	cmd := exec.Command(filepath.Join(os.Getenv("SystemRoot"), `System32\cmd.exe`))
	cmd.Dir = w.Folder
	if w.Stays {
		// Its own window, which the user can see and close.
		cmd.SysProcAttr = &syscall.SysProcAttr{CmdLine: `cmd.exe /s /k "` + w.Command + `"`, CreationFlags: windows.CREATE_NEW_CONSOLE}
	} else {
		cmd.SysProcAttr = &syscall.SysProcAttr{CmdLine: `cmd.exe /s /c "chcp 65001 >nul & ` + w.Command + `"`, CreationFlags: windows.CREATE_NO_WINDOW}
	}
	return cmd
}

// quiet keeps a console window from flashing up.
func quiet(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: windows.CREATE_NO_WINDOW}
}

func installGit() { inWindow("winget", "install", "--id", "Git.Git", "-e", "--source", "winget") }
func installClaude() {
	inWindow("powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", "irm https://claude.ai/install.ps1 | iex")
}

func killTree(cmd *exec.Cmd) {
	kill := exec.Command("taskkill", "/T", "/F", "/PID", strconv.Itoa(cmd.Process.Pid))
	kill.SysProcAttr = &syscall.SysProcAttr{CreationFlags: windows.CREATE_NO_WINDOW}
	kill.Run()
	cmd.Process.Kill()
}

func background(exe, instance string) error {
	cmd := exec.Command(exe, "run", instance)
	cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: windows.CREATE_NO_WINDOW | windows.CREATE_NEW_PROCESS_GROUP}
	return cmd.Start()
}

func installDir() string { return filepath.Join(os.Getenv("LOCALAPPDATA"), "JARVIS") }

func startAtSignIn(exe string) error {
	k, _, err := registry.CreateKey(registry.CURRENT_USER, runKey, registry.SET_VALUE)
	if err != nil {
		return err
	}
	defer k.Close()
	return k.SetStringValue("JARVIS", syscall.EscapeArg(exe)+" start")
}

func dontStartAtSignIn() {
	if k, err := registry.OpenKey(registry.CURRENT_USER, runKey, registry.SET_VALUE); err == nil {
		k.DeleteValue("JARVIS")
		k.Close()
	}
}
