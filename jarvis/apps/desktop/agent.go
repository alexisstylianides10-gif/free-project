package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"slices"
	"strings"
	"time"

	"github.com/coder/websocket"
)

const workflowTime = 2 * time.Minute

type request struct {
	ID     string `json:"id"`
	Action string `json:"action"`
	Args   struct {
		App, Folder, Website, Path string
		Words, Inside              string
		Subfolders, Replace        bool
		Content, Workflow          string
		Paths                      []string
		Moves                      []move
		codeArgs
	} `json:"args"`
}
type reply struct {
	Type  string `json:"type"`
	ID    string `json:"id"`
	OK    bool   `json:"ok"`
	Data  any    `json:"data,omitempty"`
	Error string `json:"error,omitempty"`
}

// do is everything JARVIS can ask of this computer. It can't run a command of its choosing. It can give Claude Code a task
// in a project the user chose, and there the rules in rules.go apply.
func (c Config) do(r request) (any, error) {
	a := r.Args
	if strings.HasPrefix(r.Action, "code.") {
		return c.code(r.Action, a.codeArgs)
	}
	switch r.Action {
	case "open":
		return c.open(a.App, a.Folder, a.Website, a.Path)
	case "search":
		return c.search(a.Words, a.Inside, a.Subfolders)
	case "read":
		return c.read(a.Path)
	case "write":
		return c.write(a.Path, a.Content, a.Replace)
	case "move":
		return c.move(a.Moves)
	case "recycle":
		return c.recycle(a.Paths)
	case "workflow":
		for _, w := range c.Workflows {
			if strings.EqualFold(w.Name, a.Workflow) {
				return runWorkflow(w, workflowTime)
			}
		}
		return nil, errors.New("There is no workflow with that name on this computer")
	}
	return nil, errors.New("This version of the JARVIS agent can't do that. Download the newest one from the Devices page")
}

func (c Config) open(app, folder, website, path string) (any, error) {
	switch {
	case app != "":
		i := slices.IndexFunc(c.Apps, func(x App) bool { return strings.EqualFold(x.Name, app) })
		if i < 0 {
			return nil, errors.New("That app is not allowed on this computer")
		}
		if folder != "" {
			if info, err := c.existing(folder); err != nil {
				return nil, err
			} else if !info.IsDir() {
				return nil, errors.New("That is not a folder")
			}
		}
		return map[string]any{"opened": c.Apps[i].Name}, shellOpen(c.Apps[i].Path, folder)
	case website != "":
		u, err := url.Parse(website)
		if err != nil || u.Scheme != "http" && u.Scheme != "https" || u.Host == "" {
			return nil, errors.New("That is not a web address")
		}
		return map[string]any{"opened": u.Host}, shellOpen(u.String(), "")
	case path != "":
		info, err := c.existing(path)
		if err != nil {
			return nil, err
		}
		if !info.IsDir() && !documents[ext(path)] {
			return nil, errors.New("I only open documents, pictures, audio and video this way")
		}
		return map[string]any{"opened": filepath.Base(path)}, shellOpen(filepath.Clean(path), "")
	}
	return nil, errors.New("Nothing to open was given")
}

func (c Config) hello() []byte {
	apps, workflows := []string{}, []string{}
	for _, a := range c.Apps {
		apps = append(apps, a.Name)
	}
	for _, w := range c.Workflows {
		workflows = append(workflows, w.Name)
	}
	data, _ := json.Marshal(map[string]any{"type": "hello", "abilities": map[string]any{
		"folders": append([]string{}, c.Folders...), "apps": apps, "workflows": workflows, "version": version, "platform": runtime.GOOS,
		"code": map[string]any{"problem": c.codeProblem(), "projects": append([]string{}, c.projects()...)},
	}, "jobs": coding.active()})
	return data
}

func note(file, text string) {
	path := filepath.Join(home(), file)
	flags := os.O_CREATE | os.O_WRONLY | os.O_APPEND
	if info, err := os.Stat(path); file == "status.txt" || err == nil && info.Size() > 1<<20 {
		flags = os.O_CREATE | os.O_WRONLY | os.O_TRUNC
	}
	if f, err := os.OpenFile(path, flags, 0o600); err == nil {
		fmt.Fprintf(f, "%s  %s\n", time.Now().Format("2006-01-02 15:04:05"), text)
		f.Close()
	}
}

var errUnpaired = errors.New("This computer is no longer paired with JARVIS")

// run stays connected until this process is no longer the one the settings name.
func run(instance string) {
	wait := 2 * time.Second
	for {
		c, err := loadConfig()
		if err == nil && (c.Instance != instance || c.Token == "") {
			coding.stopAll()
			return
		}
		if err == nil {
			start := time.Now()
			err = session(c, instance)
			if time.Since(start) > time.Minute {
				wait = 2 * time.Second
			}
		}
		if errors.Is(err, errUnpaired) {
			c.Token, c.Instance = "", ""
			c.save()
			coding.stopAll()
			note("status.txt", err.Error())
			return
		}
		if err != nil {
			note("status.txt", "Not connected, trying again: "+err.Error())
		}
		time.Sleep(wait)
		wait = min(wait*2, time.Minute)
	}
}

func session(c Config, instance string) error {
	token, err := unprotect(c.Token)
	if err != nil {
		return errors.New("the pairing can't be unlocked; unpair and pair again")
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	dial, stop := context.WithTimeout(ctx, 20*time.Second)
	conn, res, err := websocket.Dial(dial, c.Server+"/api/computers/connect", &websocket.DialOptions{HTTPHeader: http.Header{"Authorization": {"Bearer " + token}}})
	stop()
	if err != nil {
		if res != nil && res.StatusCode == http.StatusUnauthorized {
			return errUnpaired
		}
		return errors.New("JARVIS can't be reached")
	}
	defer conn.CloseNow()
	conn.SetReadLimit(4 << 20)
	if err := conn.Write(ctx, websocket.MessageText, c.hello()); err != nil {
		return err
	}
	note("status.txt", "Connected")
	go coding.deliver(ctx, func(data []byte) error { return conn.Write(ctx, websocket.MessageText, data) })

	go func() { // notices changed settings and dead connections
		defer cancel()
		for beat := 1; ctx.Err() == nil; beat++ {
			time.Sleep(2 * time.Second)
			if now, err := loadConfig(); err == nil && !reflect.DeepEqual(now, c) {
				conn.Close(websocket.StatusNormalClosure, "Settings changed")
				return
			}
			if beat%15 == 0 {
				ping, stop := context.WithTimeout(ctx, 15*time.Second)
				err := conn.Ping(ping)
				stop()
				if err != nil {
					return
				}
			}
		}
	}()
	for {
		_, data, err := conn.Read(ctx)
		if err != nil {
			if now, e := loadConfig(); e == nil && !reflect.DeepEqual(now, c) {
				return nil
			}
			return errors.New("the connection was lost")
		}
		var r request
		if json.Unmarshal(data, &r) != nil || r.ID == "" {
			continue
		}
		if r.Action == "code.ack" {
			coding.acknowledge(r.Args.Ack)
			continue
		}
		go func() {
			out := reply{Type: "result", ID: r.ID}
			value, err := c.do(r)
			if err != nil {
				out.Error = plain(err).Error()
			} else {
				out.OK, out.Data = true, value
			}
			note("activity.log", describe(r)+map[bool]string{true: "  done", false: "  refused or failed: " + out.Error}[out.OK])
			data, _ := json.Marshal(out)
			conn.Write(ctx, websocket.MessageText, data)
			if r.Args.Name != "" && out.OK { // a new project exists
				conn.Write(ctx, websocket.MessageText, c.hello())
			}
		}()
	}
}

func describe(r request) string {
	a := r.Args
	parts := []string{r.Action}
	for _, s := range append([]string{a.App, a.Folder, a.Website, a.Path, a.Words, a.Inside, a.Workflow, a.Project, a.Name, a.Task, a.Text}, a.Paths...) {
		if s != "" {
			parts = append(parts, s)
		}
	}
	for _, m := range a.Moves {
		parts = append(parts, m.From+" -> "+m.To)
	}
	return strings.Map(func(r rune) rune {
		if r < ' ' {
			return ' '
		}
		return r
	}, strings.Join(parts, " "))
}
