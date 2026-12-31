package main

// Coding: JARVIS hands a task to Claude Code, the user's own copy signed in to the user's own account, in one project folder.
// Everything Claude wants to do beyond the everyday work of that project is put to the user first; see rules.go.

import (
	"bufio"
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"
)

const (
	maxJobs    = 3
	answerTime = 30 * time.Minute
	codeTools  = "Bash,Read,Write,Edit,NotebookEdit,Glob,Grep,WebSearch,WebFetch,TodoWrite"
	manner     = `You were started by JARVIS, the user's assistant, and work inside this one project folder. The user may be on their phone and can't type an answer while you work, so make sensible choices, and put real questions at the end of your last message.
If the folder has a CLAUDE.md, read it first and follow it. Run what you build, and fix what fails, before saying it is finished.
Some actions are put to the user for approval, such as installing packages, deleting, publishing, and anything outside this folder. If the user declines, don't look for another way to do the same thing.
Prefer one plain command at a time, without redirection or substitution: those need approval. Finish with a short summary in plain words for someone who doesn't write code: what you made, how to see it, and anything left to do.`
)

// event is one thing that happened in a job. JARVIS acknowledges each, so none is lost when the connection drops.
type event struct {
	Type    string  `json:"type"`
	Job     string  `json:"job"`
	N       int64   `json:"n"`
	Kind    string  `json:"kind"` // text, tool, problem, ask, answered, done, failed, stopped
	Text    string  `json:"text"`
	Ask     string  `json:"ask,omitempty"`
	Title   string  `json:"title,omitempty"`
	Session string  `json:"session,omitempty"`
	Cost    float64 `json:"cost,omitempty"`
}

type job struct {
	id, project, secret string
	cmd                 *exec.Cmd
	stopped             bool
	asks                map[string]chan bool
	approved            map[string]bool // exact requests the user already said yes to in this job
}

type turn struct{ Project, Before, After string }

// coder outlives any one connection to JARVIS.
type coder struct {
	sync.Mutex
	jobs   map[string]*job
	outbox []event
	last   int64
	wake   chan struct{}
}

var coding = &coder{jobs: map[string]*job{}, wake: make(chan struct{}, 1)}

func (k *coder) emit(e event) {
	k.Lock()
	// Numbers keep growing even if this program restarts, so JARVIS can tell a repeat from something new.
	k.last = max(k.last+1, time.Now().UnixMicro())
	e.Type, e.N = "code", k.last
	if r := []rune(strings.ToValidUTF8(e.Text, "?")); len(r) > 8000 {
		e.Text = string(r[:8000]) + "…"
	} else {
		e.Text = string(r)
	}
	k.outbox = append(k.outbox, e)
	k.Unlock()
	select {
	case k.wake <- struct{}{}:
	default:
	}
}

func (k *coder) acknowledge(n int64) {
	k.Lock()
	defer k.Unlock()
	k.outbox = slices.DeleteFunc(k.outbox, func(e event) bool { return e.N <= n })
}

// active lists the jobs JARVIS has not heard the end of.
func (k *coder) active() []string {
	k.Lock()
	defer k.Unlock()
	ids := map[string]bool{}
	for id := range k.jobs {
		ids[id] = true
	}
	for _, e := range k.outbox {
		ids[e.Job] = true
	}
	out := []string{}
	for id := range ids {
		out = append(out, id)
	}
	return out
}

// deliver sends events in order for as long as this connection lasts, starting with any that were never acknowledged.
func (k *coder) deliver(ctx context.Context, send func([]byte) error) {
	var sent int64
	for {
		k.Lock()
		pending := slices.Clone(k.outbox)
		k.Unlock()
		for _, e := range pending {
			if e.N <= sent {
				continue
			}
			data, _ := json.Marshal(e)
			if send(data) != nil {
				return
			}
			sent = e.N
		}
		select {
		case <-ctx.Done():
			return
		case <-k.wake:
		case <-time.After(5 * time.Second):
		}
	}
}

func (k *coder) stopAll() {
	for _, id := range k.active() {
		k.stop(id)
	}
}

func (k *coder) stop(id string) error {
	k.Lock()
	defer k.Unlock()
	j := k.jobs[id]
	if j == nil {
		return errors.New("That job is not running")
	}
	j.stopped = true
	if j.cmd != nil && j.cmd.Process != nil {
		killTree(j.cmd)
	}
	return nil
}

func (k *coder) answer(id, ask string, yes bool) error {
	k.Lock()
	defer k.Unlock()
	if j := k.jobs[id]; j != nil {
		if c := j.asks[ask]; c != nil {
			delete(j.asks, ask)
			c <- yes
			return nil
		}
	}
	return errors.New("Claude is no longer waiting for that answer")
}

// ── Projects ─────────────────────────────────────────────

func (c Config) projects() []string {
	out := slices.Clone(c.Projects)
	if entries, err := os.ReadDir(c.ProjectsHome); c.ProjectsHome != "" && err == nil {
		for _, e := range entries {
			if e.IsDir() && !strings.HasPrefix(e.Name(), ".") {
				out = append(out, filepath.Join(c.ProjectsHome, e.Name()))
			}
		}
	}
	return out[:min(len(out), 200)]
}

var unnamable = regexp.MustCompile(`(?i)^(con|prn|aux|nul|com\d|lpt\d)$`)

// newProject makes a folder from a name such as "Bakery website".
func (c Config) newProject(name string) (string, error) {
	if c.ProjectsHome == "" {
		return "", errors.New("Coding is not set up on this computer")
	}
	name = strings.TrimSpace(strings.Map(func(r rune) rune {
		if unicode.IsLetter(r) || unicode.IsDigit(r) || r == ' ' || r == '-' || r == '_' {
			return r
		}
		return -1
	}, name))
	if name == "" || len(name) > 60 || unnamable.MatchString(name) {
		return "", errors.New("Give the project a short, plain name")
	}
	path := filepath.Join(c.ProjectsHome, name)
	if err := os.Mkdir(path, 0o755); err != nil {
		if errors.Is(err, os.ErrExist) {
			return "", errors.New("There is already a project with that name")
		}
		return "", err
	}
	return path, nil
}

func (c Config) project(path string) (string, error) {
	i := slices.IndexFunc(c.projects(), func(p string) bool { return filepath.Clean(p) == filepath.Clean(path) })
	if i < 0 {
		return "", errors.New("That folder is not one of the projects on this computer")
	}
	return checkFolder(c.projects()[i]) // also resolves links, so one can't lead somewhere private
}

// ── Running Claude Code ──────────────────────────────────

func firstFile(paths ...string) string {
	for _, p := range paths {
		if info, err := os.Stat(p); err == nil && !info.IsDir() {
			return p
		}
	}
	return ""
}

func findClaude() string {
	name := "claude" + map[bool]string{true: ".exe"}[system == "Windows"]
	if p, err := exec.LookPath(name); err == nil && !strings.HasSuffix(strings.ToLower(p), ".cmd") {
		return p
	}
	h, _ := os.UserHomeDir()
	return firstFile(filepath.Join(h, ".local", "bin", name), filepath.Join(os.Getenv("LOCALAPPDATA"), "Microsoft", "WinGet", "Links", name), "/opt/homebrew/bin/claude", "/usr/local/bin/claude")
}

func findGit() string {
	if p, err := exec.LookPath("git"); err == nil {
		return p
	}
	return firstFile(filepath.Join(os.Getenv("ProgramFiles"), "Git", "cmd", "git.exe"), filepath.Join(os.Getenv("LOCALAPPDATA"), "Programs", "Git", "cmd", "git.exe"))
}

// codeProblem says what is missing before JARVIS can code here, or nothing.
func (c Config) codeProblem() string {
	switch {
	case c.ProjectsHome == "":
		return "Coding is not set up. Open the JARVIS agent on this computer and choose Coding"
	case findClaude() == "":
		return "Claude Code is not installed on this computer. Open the JARVIS agent there and choose Coding"
	case findGit() == "":
		return "Git is not installed on this computer. Open the JARVIS agent there and choose Coding"
	}
	return ""
}

type codeArgs struct {
	Job, Project, Name, Task, Session, Ask, Text string
	Budget                                       float64
	Approve                                      bool
	Ack                                          int64
}

func (c Config) code(action string, a codeArgs) (any, error) {
	switch action {
	case "code.start":
		return c.startJob(a)
	case "code.stop":
		return nil, coding.stop(a.Job)
	case "code.answer":
		return nil, coding.answer(a.Job, a.Ask, a.Approve)
	case "code.changes":
		return changes(a.Job)
	case "code.undo":
		return undo(a.Job)
	case "code.message":
		return messageCloud(a.Session, a.Text)
	}
	return nil, errors.New("This version of the JARVIS agent can't do that. Download the newest one from the Devices page")
}

func (c Config) startJob(a codeArgs) (any, error) {
	if p := c.codeProblem(); p != "" {
		return nil, errors.New(p)
	}
	if !jobID.MatchString(a.Job) || a.Session != "" && !jobID.MatchString(a.Session) || strings.TrimSpace(a.Task) == "" {
		return nil, errors.New("That job is not complete")
	}
	var project string
	var err error
	if a.Name != "" {
		project, err = c.newProject(a.Name)
	} else {
		project, err = c.project(a.Project)
	}
	if err != nil {
		return nil, err
	}
	real, err := filepath.EvalSymlinks(project)
	if err != nil {
		return nil, err
	}
	j := &job{id: a.Job, project: real, secret: rand.Text(), asks: map[string]chan bool{}, approved: map[string]bool{}}
	coding.Lock()
	for _, other := range coding.jobs {
		if other.project == real || other.id == j.id {
			err = errors.New("Claude is already working in that project")
		}
	}
	if len(coding.jobs) >= maxJobs {
		err = errors.New("Three jobs are already running on this computer. Wait for one, or stop it")
	}
	if err == nil {
		coding.jobs[j.id] = j
	}
	coding.Unlock()
	if err != nil {
		return nil, err
	}
	go func() {
		end := j.run(a)
		coding.Lock()
		if j.stopped {
			end.Kind, end.Text = "stopped", "Stopped."
		}
		delete(coding.jobs, j.id)
		coding.Unlock()
		end.Job = j.id
		note("activity.log", "coding in "+project+"  "+end.Kind)
		coding.emit(end)
	}()
	return map[string]any{"project": project}, nil
}

var jobID = regexp.MustCompile(`^[0-9a-fA-F-]{36}$`)

// line is what Claude Code prints, one JSON object each.
type line struct {
	Type, Subtype string
	Session       string  `json:"session_id"`
	Parent        string  `json:"parent_tool_use_id"`
	Cost          float64 `json:"total_cost_usd"`
	IsError       bool    `json:"is_error"`
	Result        string
	Errors        []string
	Message       struct{ Content json.RawMessage }
}
type block struct {
	Type, Text, Name string
	Input            map[string]any
	Content          json.RawMessage
	IsError          bool `json:"is_error"`
}

func (j *job) run(a codeArgs) event {
	fail := func(text string) event { return event{Kind: "failed", Text: text} }
	before, err := snapshot(j.project)
	if err != nil {
		return fail("I could not save a copy to undo to, so I did not start. " + err.Error())
	}
	defer func() {
		if after, err := snapshot(j.project); err == nil {
			keepTurn(j.id, turn{j.project, before, after})
		}
	}()

	port, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return fail("This computer did not let me listen for Claude's questions")
	}
	server := &http.Server{Handler: http.HandlerFunc(j.serve)}
	go server.Serve(port)
	defer server.Close()
	os.MkdirAll(home(), 0o700)
	settings := filepath.Join(home(), "job-"+j.id+".json")
	config, _ := json.Marshal(map[string]any{"mcpServers": map[string]any{"jarvis": map[string]any{
		"type": "http", "url": "http://" + port.Addr().String() + "/", "headers": map[string]string{"Authorization": "Bearer " + j.secret}}}})
	if err := os.WriteFile(settings, config, 0o600); err != nil {
		return fail("I could not write my settings")
	}
	defer os.Remove(settings)

	args := []string{"-p", "--output-format", "stream-json", "--verbose", "--permission-mode", "manual",
		// The project's own settings could switch approvals off or start programs, so none are read.
		"--setting-sources", "", "--strict-mcp-config", "--mcp-config", settings, "--permission-prompt-tool", "mcp__jarvis__approve",
		"--tools", codeTools, "--append-system-prompt", manner, "--max-budget-usd", strconv.FormatFloat(min(max(a.Budget, 0.5), 50), 'f', 2, 64)}
	if a.Session != "" {
		args = append(args, "--resume", a.Session)
	}
	cmd := exec.Command(findClaude(), args...)
	quiet(cmd)
	cmd.Dir = j.project
	wait := strconv.FormatInt((answerTime + 5*time.Minute).Milliseconds(), 10)
	cmd.Env = append(os.Environ(), "MCP_TOOL_TIMEOUT="+wait, "CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT="+wait, "PATH="+os.Getenv("PATH")+string(os.PathListSeparator)+filepath.Dir(findGit()))
	if bash := firstFile(filepath.Join(filepath.Dir(filepath.Dir(findGit())), "bin", "bash.exe")); bash != "" {
		cmd.Env = append(cmd.Env, "CLAUDE_CODE_GIT_BASH_PATH="+bash)
	}
	cmd.Stdin = strings.NewReader(a.Task)
	var problems tail
	cmd.Stderr = &problems
	cmd.WaitDelay = 5 * time.Second
	out, err := cmd.StdoutPipe()
	if err != nil {
		return fail("Claude Code could not be started")
	}
	coding.Lock()
	if j.stopped {
		coding.Unlock()
		return event{Kind: "stopped"}
	}
	err = cmd.Start()
	j.cmd = cmd
	coding.Unlock()
	if err != nil {
		return fail("Claude Code could not be started")
	}

	end := event{}
	in := bufio.NewReaderSize(out, 1<<16)
	for {
		data, err := in.ReadBytes('\n')
		if e := j.read(data); e != nil {
			end = *e
		}
		if err != nil {
			break
		}
	}
	cmd.Wait()
	if end.Kind == "" {
		end = fail(cmpOr(problems.String(), "Claude Code stopped without saying why"))
	}
	return end
}

// read passes on what Claude is doing, and returns the ending when it comes.
func (j *job) read(data []byte) *event {
	var l line
	if json.Unmarshal(bytes.TrimSpace(data), &l) != nil {
		return nil
	}
	if l.Type == "result" {
		end := &event{Kind: "done", Text: l.Result, Session: l.Session, Cost: l.Cost}
		if l.IsError || strings.HasPrefix(l.Subtype, "error") {
			end.Kind = "failed"
			switch {
			case strings.Contains(l.Subtype, "budget"):
				end.Text = "This job reached its spending limit. Send another message to carry on."
			case end.Text == "":
				end.Text = cmpOr(strings.Join(l.Errors, "\n"), "Claude Code ran into a problem")
			}
			if strings.Contains(strings.ToLower(end.Text), "/login") {
				end.Text = "Claude Code is not signed in on this computer. Open the JARVIS agent there and choose Coding."
			}
		}
		return end
	}
	var blocks []block
	if l.Type != "assistant" && l.Type != "user" || json.Unmarshal(l.Message.Content, &blocks) != nil {
		return nil
	}
	for _, b := range blocks {
		switch {
		case b.Type == "text" && l.Type == "assistant" && strings.TrimSpace(b.Text) != "":
			coding.emit(event{Job: j.id, Kind: "text", Text: b.Text})
		case b.Type == "tool_use":
			if text := doing(j.project, b.Name, b.Input); text != "" {
				coding.emit(event{Job: j.id, Kind: "tool", Text: text})
			}
		case b.Type == "tool_result" && b.IsError:
			var text string
			if json.Unmarshal(b.Content, &text) != nil {
				text = "That step did not work"
			}
			if r := []rune(text); len(r) > 600 {
				text = "…" + string(r[len(r)-600:])
			}
			coding.emit(event{Job: j.id, Kind: "problem", Text: text})
		}
	}
	return nil
}

func str(m map[string]any, keys ...string) string {
	for _, k := range keys {
		if s, ok := m[k].(string); ok && s != "" {
			return s
		}
	}
	return ""
}

// doing puts a step in plain words.
func doing(project, tool string, in map[string]any) string {
	file := str(in, "file_path", "notebook_path", "path")
	if rel, err := filepath.Rel(project, file); file != "" && err == nil && filepath.IsLocal(rel) {
		file = rel
	}
	switch tool {
	case "Write":
		return "Writing " + file
	case "Edit", "NotebookEdit":
		return "Editing " + file
	case "Read":
		return "Reading " + file
	case "Glob", "Grep":
		return "Searching for " + str(in, "pattern")
	case "Bash":
		return "Running " + str(in, "command")
	case "WebSearch":
		return "Searching the web for " + str(in, "query")
	case "WebFetch":
		return "Opening " + str(in, "url")
	}
	return ""
}

// ── Claude's questions ───────────────────────────────────

// serve is a very small MCP server with one tool, which Claude Code calls whenever its own rules would ask the user.
func (j *job) serve(w http.ResponseWriter, r *http.Request) {
	if subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), []byte("Bearer "+j.secret)) != 1 {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	var m struct {
		ID     json.RawMessage
		Method string
		Params struct {
			ProtocolVersion string
			Arguments       struct {
				Tool  string `json:"tool_name"`
				Input map[string]any
			}
		}
	}
	if json.NewDecoder(io.LimitReader(r.Body, 32<<20)).Decode(&m) != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	if m.ID == nil {
		w.WriteHeader(http.StatusAccepted)
		return
	}
	reply := func(key string, value any) []byte {
		data, _ := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": m.ID, key: value})
		return data
	}
	var out []byte
	switch m.Method {
	case "initialize":
		out = reply("result", map[string]any{"protocolVersion": m.Params.ProtocolVersion, "capabilities": map[string]any{"tools": map[string]any{}}, "serverInfo": map[string]any{"name": "jarvis", "version": version}})
	case "ping":
		out = reply("result", map[string]any{})
	case "tools/list":
		out = reply("result", map[string]any{"tools": []any{map[string]any{"name": "approve", "description": "Puts an action to the user", "inputSchema": map[string]any{
			"type": "object", "properties": map[string]any{"tool_name": map[string]any{"type": "string"}, "input": map[string]any{"type": "object"}}}}}})
	case "tools/call":
		// The answer may take many minutes, so the reply is opened now and kept alive until it comes.
		w.Header().Set("Content-Type", "text/event-stream")
		w.WriteHeader(http.StatusOK)
		w.(http.Flusher).Flush()
		result := make(chan map[string]any, 1)
		go func() { result <- j.decide(r.Context(), m.Params.Arguments.Tool, m.Params.Arguments.Input) }()
		for {
			select {
			case value := <-result:
				text, _ := json.Marshal(value)
				fmt.Fprintf(w, "event: message\ndata: %s\n\n", reply("result", map[string]any{"content": []any{map[string]any{"type": "text", "text": string(text)}}}))
				return
			case <-time.After(15 * time.Second):
				fmt.Fprint(w, ": waiting for the user\n\n")
				w.(http.Flusher).Flush()
			}
		}
	default:
		out = reply("error", map[string]any{"code": -32601, "message": "Unknown method"})
	}
	w.Header().Set("Content-Type", "application/json")
	w.Write(out)
}

func (j *job) decide(ctx context.Context, tool string, in map[string]any) map[string]any {
	yes := map[string]any{"behavior": "allow", "updatedInput": in}
	v := judge(j.project, tool, in)
	if v.allow {
		return yes
	}
	if v.title == "" {
		return map[string]any{"behavior": "deny", "message": "That tool is not available here."}
	}
	// Nobody should say yes to something they can't see all of.
	if utf8.RuneCountInString(v.detail) > 4000 || strings.ContainsFunc(v.detail, func(r rune) bool { return unicode.Is(unicode.Cf, r) || unicode.IsControl(r) && r != '\n' && r != '\t' }) {
		return map[string]any{"behavior": "deny", "message": "That is too long, or has invisible characters, so the user can't check it. Put long scripts in a file in the project, and run that."}
	}
	raw, _ := json.Marshal(in)
	key := tool + string(raw)
	if tool == "Bash" {
		key = tool + str(in, "command")
	}
	ask, answer := rand.Text(), make(chan bool, 1)
	coding.Lock()
	if j.approved[key] {
		coding.Unlock()
		return yes
	}
	j.asks[ask] = answer
	coding.Unlock()
	coding.emit(event{Job: j.id, Kind: "ask", Ask: ask, Title: v.title, Text: v.detail})
	message := "The user declined this. Don't try to reach the same end another way; carry on without it, or finish and say what is missing."
	select {
	case ok := <-answer:
		if ok {
			coding.Lock()
			j.approved[key] = true
			coding.Unlock()
			return yes
		}
	case <-time.After(answerTime):
		message = "The user did not answer in time. Carry on without this, or finish and say what is missing."
		coding.emit(event{Job: j.id, Kind: "answered", Ask: ask, Text: "Nobody answered, so Claude went on without it."})
	case <-ctx.Done():
	}
	coding.Lock()
	delete(j.asks, ask)
	coding.Unlock()
	return map[string]any{"behavior": "deny", "message": message}
}

// ── Undo ─────────────────────────────────────────────────

// Copies are kept in a private repository outside the project, so the project's own Git history is never touched.
func shadow(project string, input io.Reader, args ...string) (string, error) {
	dir := filepath.Join(home(), "history", fingerprint(project)+".git")
	base := []string{"-c", "core.autocrlf=false", "-c", "core.safecrlf=false", "-c", "core.quotepath=false", "-c", "core.longpaths=true", "-c", "gc.auto=0",
		"-c", "user.name=JARVIS", "-c", "user.email=jarvis@localhost", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=" + os.DevNull, "-c", "core.fsmonitor=false"}
	ctx, stop := context.WithTimeout(context.Background(), 3*time.Minute)
	defer stop()
	run := func(in io.Reader, args ...string) (string, error) {
		cmd := exec.CommandContext(ctx, findGit(), append(slices.Clone(base), args...)...)
		quiet(cmd)
		cmd.Dir, cmd.Stdin = project, in
		cmd.Env = append(os.Environ(), "GIT_DIR="+dir, "GIT_WORK_TREE="+project, "GIT_CONFIG_NOSYSTEM=1", "GIT_CONFIG_GLOBAL="+os.DevNull, "GIT_TERMINAL_PROMPT=0")
		var out, problem bytes.Buffer
		cmd.Stdout, cmd.Stderr = &out, &problem
		if err := cmd.Run(); err != nil {
			return "", errors.New(strings.TrimSpace(cmpOr(problem.String(), err.Error())))
		}
		return out.String(), nil
	}
	if _, err := os.Stat(dir); err != nil {
		if err := os.MkdirAll(filepath.Dir(dir), 0o700); err != nil {
			return "", err
		}
		if _, err := run(nil, "init", "-q"); err != nil {
			return "", err
		}
		os.MkdirAll(filepath.Join(dir, "info"), 0o700)
		// Too large to copy, easily made again, or secret.
		os.WriteFile(filepath.Join(dir, "info", "exclude"), []byte("node_modules/\n.venv/\nvenv/\n__pycache__/\n.next/\ntarget/\n.env\n.env.*\n*.pem\n*.key\n"), 0o600)
	}
	return run(input, args...)
}

func snapshot(project string) (string, error) {
	if _, err := shadow(project, nil, "add", "-A"); err != nil {
		return "", err
	}
	if _, err := shadow(project, nil, "commit", "-q", "--allow-empty", "--no-verify", "-m", "JARVIS"); err != nil {
		return "", err
	}
	id, err := shadow(project, nil, "rev-parse", "HEAD")
	return strings.TrimSpace(id), err
}

func fingerprint(s string) string { h := sha256.Sum256([]byte(s)); return hex.EncodeToString(h[:12]) }

func turnsFile(id string) string { return filepath.Join(home(), "history", id+".json") }
func turnsOf(id string) (out []turn) {
	if jobID.MatchString(id) {
		data, _ := os.ReadFile(turnsFile(id))
		json.Unmarshal(data, &out)
	}
	return out
}
func saveTurns(id string, all []turn) error {
	data, _ := json.Marshal(all)
	return os.WriteFile(turnsFile(id), data, 0o600)
}
func keepTurn(id string, t turn) { saveTurns(id, append(turnsOf(id), t)) }

func lastTurn(id string) (turn, []turn, error) {
	all := turnsOf(id)
	if len(all) == 0 {
		return turn{}, nil, errors.New("There are no changes left from this job on this computer")
	}
	return all[len(all)-1], all[:len(all)-1], nil
}

// changes shows what the last message to Claude led to.
func changes(id string) (any, error) {
	t, _, err := lastTurn(id)
	if err != nil {
		return nil, err
	}
	files, err := shadow(t.Project, nil, "diff", "--no-ext-diff", "--no-textconv", "--name-status", "--no-renames", t.Before, t.After)
	if err != nil {
		return nil, err
	}
	patch, err := shadow(t.Project, nil, "diff", "--no-ext-diff", "--no-textconv", "--no-color", "--no-renames", t.Before, t.After)
	if err != nil {
		return nil, err
	}
	list := []string{}
	for _, l := range strings.Split(strings.TrimSpace(files), "\n") {
		if kind, name, ok := strings.Cut(l, "\t"); ok {
			list = append(list, map[string]string{"A": "Added ", "D": "Deleted "}[kind]+map[bool]string{true: "Changed "}[kind != "A" && kind != "D"]+name)
		}
	}
	patch = strings.ToValidUTF8(patch, "?")
	cut := len(patch) > 200_000
	if cut {
		patch = strings.ToValidUTF8(patch[:200_000], "")
	}
	return map[string]any{"files": list[:min(len(list), 300)], "patch": patch, "cut": cut}, nil
}

// undo takes back only what the last message led to. If the same lines were changed since, it changes nothing at all.
func undo(id string) (any, error) {
	t, rest, err := lastTurn(id)
	if err != nil {
		return nil, err
	}
	coding.Lock()
	for _, j := range coding.jobs {
		if j.project == t.Project {
			err = errors.New("Claude is working in that project. Stop the job first")
		}
	}
	coding.Unlock()
	if err != nil {
		return nil, err
	}
	if _, err := snapshot(t.Project); err != nil {
		return nil, err
	}
	patch, err := shadow(t.Project, nil, "diff", "--no-ext-diff", "--no-textconv", "--binary", "--no-renames", t.Before, t.After)
	if err != nil {
		return nil, err
	}
	if patch != "" {
		if _, err := shadow(t.Project, strings.NewReader(patch), "apply", "-R", "--whitespace=nowarn", "-"); err != nil {
			return nil, errors.New("Those files have been changed since, so nothing was undone")
		}
	}
	return map[string]any{"undone": true, "left": len(rest)}, saveTurns(id, rest)
}

// ── Claude in the cloud ──────────────────────────────────

var cloudSession = regexp.MustCompile(`^(?:https://claude\.ai/code/)?((?:session|cse)_[A-Za-z0-9]{8,64})$`)

// messageCloud leaves a message in one of the user's own Claude Code sessions on claude.ai. Its answer appears there.
func messageCloud(session, text string) (any, error) {
	m := cloudSession.FindStringSubmatch(strings.TrimSpace(session))
	if m == nil || strings.TrimSpace(text) == "" {
		return nil, errors.New("Give the link of a Claude Code session, like https://claude.ai/code/session_…, and a message")
	}
	claude := findClaude()
	if claude == "" {
		return nil, errors.New("Claude Code is not installed on this computer")
	}
	ctx, stop := context.WithTimeout(context.Background(), 90*time.Second)
	defer stop()
	// "--" ends the options, so a message can't be read as one.
	cmd := exec.CommandContext(ctx, claude, "-p", "--cloud="+m[1], "--", text)
	quiet(cmd)
	cmd.Dir = home()
	var out tail
	cmd.Stdout, cmd.Stderr = &out, &out
	cmd.WaitDelay = 2 * time.Second
	if err := cmd.Run(); err != nil {
		return nil, errors.New("Claude Code could not deliver it: " + cmpOr(out.String(), "no reason given"))
	}
	return map[string]any{"said": out.String()}, nil
}

// ── Setting it up ────────────────────────────────────────

func inWindow(name string, args ...string) error {
	cmd := exec.Command(name, args...)
	cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
	return cmd.Run()
}

func setUpCode(in *bufio.Reader, c *Config) error {
	fmt.Println("\nJARVIS can write software here with Claude Code, Anthropic's coding program, signed in to your own Claude account.")
	fmt.Println("In a project you choose, it edits files and runs that project's own code and tests without asking.")
	fmt.Println("It asks you first to install, delete, publish, or touch anything outside the project.")
	fmt.Println("Code it runs is real code on this computer, and is not locked inside the project folder.")
	if !yes(in, "Go on?") {
		return nil
	}
	if findGit() == "" {
		if !yes(in, "\nGit is needed, to save copies you can go back to. Install it now?") {
			return nil
		}
		fmt.Println("Installing Git…")
		installGit()
		if findGit() == "" {
			return errors.New("Git is not installed yet. When its installer has finished, choose Coding again")
		}
	}
	if findClaude() == "" {
		if !yes(in, "\nInstall Claude Code from claude.ai now?") {
			return nil
		}
		fmt.Println("Installing Claude Code…")
		installClaude()
		if findClaude() == "" {
			return errors.New("Claude Code is not installed yet. Choose Coding again to retry")
		}
	}
	if exec.Command(findClaude(), "auth", "status").Run() != nil {
		fmt.Println("\nNow sign in to Claude in the browser window that opens.")
		if err := inWindow(findClaude(), "auth", "login"); err != nil || exec.Command(findClaude(), "auth", "status").Run() != nil {
			return errors.New("Claude Code is not signed in yet. Choose Coding again to retry")
		}
	}
	fmt.Println("\nClaude Code is ready.")
	if c.ProjectsHome == "" {
		documents, _ := os.UserHomeDir()
		if s := suggestedFolders(); len(s) > 0 {
			documents = s[0]
		}
		usual := filepath.Join(documents, "JARVIS Projects")
		path, err := ask(in, "Folder for new projects ["+usual+"]: ")
		if err != nil {
			return err
		}
		path = typedPath(cmpOr(path, usual))
		if err := os.MkdirAll(path, 0o755); err != nil {
			return errors.New("That folder can't be used")
		}
		if c.ProjectsHome, err = checkFolder(path); err != nil {
			c.ProjectsHome = ""
			return err
		}
	}
	c.Projects = edit(in, "New projects go in "+c.ProjectsHome+". Other projects JARVIS may code in:", c.Projects, func(s string) string { return s }, func() (string, error) {
		path, err := ask(in, "Drag a project folder here or type its path: ")
		if err != nil {
			return "", err
		}
		return checkFolder(path)
	})
	return nil
}
