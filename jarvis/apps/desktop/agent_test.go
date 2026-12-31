package main

import (
	"encoding/base64"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

func setup(t *testing.T) (Config, string) {
	t.Helper()
	base, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("JARVIS_HOME", filepath.Join(base, "settings"))
	t.Setenv("APPDATA", filepath.Join(base, "settings"))
	docs := filepath.Join(base, "Documents")
	for path, text := range map[string]string{
		"Documents/notes.txt": "hello", "Documents/Bills/March bill.pdf": "%PDF", "Documents/.env": "KEY=1", "Documents/.ssh/config": "x",
		"Documents/server.key": "x", "Documents/tool.exe": "MZ", "Documents/run.py": "print(1)", "Documents/node_modules/bill.js": "x", "outside.txt": "secret",
	} {
		full := filepath.Join(base, filepath.FromSlash(path))
		os.MkdirAll(filepath.Dir(full), 0o755)
		if err := os.WriteFile(full, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	os.MkdirAll(filepath.Join(base, "settings"), 0o755)
	return Config{Folders: []string{docs}, Apps: []App{{"Editor", "/bin/editor"}}}, base
}

func refuses(t *testing.T, what string, err error) {
	t.Helper()
	if err == nil {
		t.Errorf("%s: should have been refused", what)
	}
}
func allows(t *testing.T, what string, err error) {
	t.Helper()
	if err != nil {
		t.Errorf("%s: %v", what, err)
	}
}

func TestReadStaysInside(t *testing.T) {
	c, base := setup(t)
	docs := c.Folders[0]
	got, err := c.read(filepath.Join(docs, "notes.txt"))
	allows(t, "read", err)
	if data, _ := base64.StdEncoding.DecodeString(got.(map[string]any)["data"].(string)); string(data) != "hello" {
		t.Errorf("read %q", data)
	}
	for _, p := range []string{filepath.Join(base, "outside.txt"), docs + "/../outside.txt", "notes.txt", docs, docs + "/.env", docs + "/.ssh/config", docs + "/server.key", docs + "/server.key. ", docs + "/notes.txt:stream", docs + "/missing.txt", docs + "-other/x"} {
		_, err := c.read(p)
		refuses(t, p, err)
	}
	link := filepath.Join(docs, "escape")
	os.Symlink(base, link)
	// Windows may not permit links, and Wine only claims to have made one.
	if _, err := os.Lstat(link); err != nil {
		t.Log("not tested here: links that lead out of the folder")
	} else {
		_, err := c.read(filepath.Join(docs, "escape", "outside.txt"))
		refuses(t, "link out of the folder", err)
		_, err = c.write(filepath.Join(docs, "escape", "new.txt"), "x", false)
		refuses(t, "write through a link", err)
		_, err = c.move([]move{{filepath.Join(docs, "notes.txt"), filepath.Join(docs, "escape", "notes.txt")}})
		refuses(t, "move through a link", err)
		_, err = c.recycle([]string{filepath.Join(docs, "escape", "outside.txt")})
		refuses(t, "delete through a link", err)
		_, err = c.existing(filepath.Join(docs, "escape"))
		refuses(t, "open through a link", err)
	}
}

func TestSearch(t *testing.T) {
	c, _ := setup(t)
	names := func(words, in string, sub bool) string {
		got, err := c.search(words, in, sub)
		allows(t, "search", err)
		var out []string
		for _, f := range got.(map[string]any)["results"].([]found) {
			out = append(out, filepath.Base(f.Path))
		}
		return strings.Join(out, ",")
	}
	if got := names("BILL march", "", true); got != "March bill.pdf" {
		t.Errorf("got %q", got)
	}
	if got := names("*", "", true); strings.Contains(got, ".env") || strings.Contains(got, "server.key") || strings.Contains(got, "bill.js") {
		t.Errorf("private files listed: %q", got)
	}
	if got := names("*", c.Folders[0], false); got != "Bills,notes.txt,run.py,tool.exe" {
		t.Errorf("got %q", got)
	}
}

func TestMove(t *testing.T) {
	c, base := setup(t)
	docs := c.Folders[0]
	at := func(p string) string { return filepath.Join(docs, filepath.FromSlash(p)) }
	_, err := c.move([]move{{at("notes.txt"), at("Sorted/2030/notes.txt")}, {at("run.py"), at("Sorted/run.py")}})
	allows(t, "move", err)
	if _, err := os.Stat(at("Sorted/2030/notes.txt")); err != nil {
		t.Error("the file did not arrive")
	}
	for what, m := range map[string]move{
		"overwrite": {at("Sorted/run.py"), at("Bills/March bill.pdf")}, "leave": {at("Sorted/run.py"), filepath.Join(base, "run.py")}, "fetch from outside": {filepath.Join(base, "outside.txt"), at("x.txt")},
		"the folder itself": {docs, at("x")}, "into itself": {at("Bills"), at("Bills/Bills")}, "become a program": {at("Sorted/run.py"), at("run.bat")}, "into hidden": {at("Sorted/run.py"), at(".git/hooks/x")},
	} {
		_, err := c.move([]move{m})
		refuses(t, what, err)
	}
	// One bad move and nothing at all happens.
	_, err = c.move([]move{{at("Sorted/run.py"), at("ok.py")}, {at("missing"), at("y")}})
	refuses(t, "partly bad", err)
	if _, err := os.Stat(at("Sorted/run.py")); err != nil {
		t.Error("a move happened although the list was bad")
	}
	allowsCapitals := []move{{at("Bills"), at("bills")}}
	_, err = c.move(allowsCapitals)
	allows(t, "change capitals", err)
}

func TestWriteAndRecycle(t *testing.T) {
	c, _ := setup(t)
	path := filepath.Join(c.Folders[0], "notes.txt")
	_, err := c.write(path, "new", false)
	refuses(t, "overwrite without saying so", err)
	_, err = c.write(path, "new", true)
	allows(t, "replace", err)
	if data, _ := os.ReadFile(path); string(data) != "new" {
		t.Errorf("wrote %q", data)
	}
	for _, name := range []string{"x.bat", "x.EXE", "x.ps1", "x.lnk", "x.bat.", "x.bat "} {
		_, err := c.write(filepath.Join(c.Folders[0], name), "x", false)
		refuses(t, name, err)
	}
	_, err = c.recycle([]string{path})
	allows(t, "recycle", err)
	if _, err := os.Stat(path); err == nil {
		t.Error("still there after recycling")
	}
	_, err = c.recycle([]string{c.Folders[0]})
	refuses(t, "recycle the allowed folder", err)
}

func TestOpen(t *testing.T) {
	c, _ := setup(t)
	var opened []string
	real := shellOpen
	shellOpen = func(target, folder string) error { opened = append(opened, target+"|"+folder); return nil }
	defer func() { shellOpen = real }()
	docs := c.Folders[0]
	_, err := c.open("editor", docs, "", "")
	allows(t, "app with folder", err)
	_, err = c.open("", "", "https://example.com/a?b=c", "")
	allows(t, "website", err)
	_, err = c.open("", "", "", filepath.Join(docs, "notes.txt"))
	allows(t, "document", err)
	if want := []string{"/bin/editor|" + docs, "https://example.com/a?b=c|", filepath.Join(docs, "notes.txt") + "|"}; strings.Join(opened, "\n") != strings.Join(want, "\n") {
		t.Errorf("opened %q", opened)
	}
	for _, bad := range [][4]string{{"regedit"}, {"editor", "/etc"}, {"", "", "file:///etc/passwd"}, {"", "", "ms-settings:"}, {"", "", "", filepath.Join(docs, "tool.exe")}, {"", "", "", filepath.Join(docs, "run.py")}, {}} {
		_, err := c.open(bad[0], bad[1], bad[2], bad[3])
		refuses(t, strings.Join(bad[:], " "), err)
	}
	if len(opened) != 3 {
		t.Errorf("something refused was opened: %q", opened)
	}
}

func TestFoldersThatMayNotBeAllowed(t *testing.T) {
	c, base := setup(t)
	_, err := checkFolder(c.Folders[0])
	allows(t, "documents", err)
	for _, p := range []string{base, filepath.Join(base, "settings"), "relative", filepath.Join(base, "nope"), filepath.Join(c.Folders[0], "notes.txt")} {
		_, err := checkFolder(p)
		refuses(t, p, err)
	}
}

func TestWorkflow(t *testing.T) {
	c, _ := setup(t)
	fail, slow := "echo broken && exit 3", "sleep 30"
	if runtime.GOOS == "windows" {
		fail, slow = "echo broken& exit 3", "ping -n 30 127.0.0.1"
	}
	got, err := runWorkflow(Workflow{Command: fail, Folder: c.Folders[0]}, time.Minute)
	allows(t, "workflow", err)
	if m := got.(map[string]any); m["exitCode"] != 3 || m["output"] != "broken" {
		t.Errorf("got %v", m)
	}
	start := time.Now()
	_, err = runWorkflow(Workflow{Command: slow, Folder: c.Folders[0]}, time.Second)
	refuses(t, "a workflow that never ends", err)
	if time.Since(start) > 15*time.Second {
		t.Error("it was not stopped in time")
	}
	_, err = c.do(request{Action: "workflow"})
	refuses(t, "an unknown workflow", err)
	_, err = c.do(request{Action: "exec"})
	refuses(t, "an unknown action", err)
}

func TestTokenProtection(t *testing.T) {
	setup(t)
	locked, err := protect("token-123")
	allows(t, "protect", err)
	if runtime.GOOS == "windows" && strings.Contains(locked, "token") {
		t.Error("the token is readable")
	}
	if got, err := unprotect(locked); err != nil || got != "token-123" {
		t.Errorf("got %q, %v", got, err)
	}
}

func TestServerAddress(t *testing.T) {
	for in, want := range map[string]string{"https://a.example/": "https://a.example", "http://localhost:8787": "http://localhost:8787", "http://a.example": "", "a.example": "", "ftp://x": ""} {
		if got, _ := checkServer(in); got != want {
			t.Errorf("%s: got %q", in, got)
		}
	}
}
