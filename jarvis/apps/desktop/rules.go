package main

import (
	"path/filepath"
	"regexp"
	"strings"
)

// verdict on something Claude wants to do. Neither allowed nor given a title means it is refused outright.
type verdict struct {
	allow         bool
	title, detail string
}

// judge holds the rules for coding. They are fixed here, on the user's computer, where neither JARVIS nor Claude can change them.
func judge(project, tool string, in map[string]any) verdict {
	switch tool {
	case "Write", "Edit", "NotebookEdit":
		file := str(in, "file_path", "notebook_path")
		if ordinary(project, file) {
			return verdict{allow: true}
		}
		return verdict{title: "Let Claude change this file?", detail: file}
	case "Read", "Glob", "Grep":
		file := str(in, "file_path", "path")
		if file == "" || within(project, file) {
			return verdict{allow: true}
		}
		return verdict{title: "Let Claude read outside the project?", detail: file}
	case "WebSearch", "TodoWrite":
		return verdict{allow: true}
	case "WebFetch":
		return verdict{title: "Let Claude open this page?", detail: str(in, "url")}
	case "Bash":
		command := str(in, "command")
		if everyday(command) {
			return verdict{allow: true}
		}
		return verdict{title: "Let Claude run this command?", detail: command}
	}
	return verdict{}
}

// within follows links, and works for files that don't exist yet.
func within(project, file string) bool {
	if !filepath.IsAbs(file) {
		file = filepath.Join(project, file)
	}
	file = filepath.Clean(file)
	for at, rest := file, ""; ; at, rest = filepath.Dir(at), filepath.Join(filepath.Base(at), rest) {
		if real, err := filepath.EvalSymlinks(at); err == nil {
			return inside(project, filepath.Join(real, rest))
		}
		if filepath.Dir(at) == at {
			return false
		}
	}
}

var shortName = regexp.MustCompile(`~\d`) // Windows' other name for a file, which could stand for a guarded one

// ordinary leaves out files that make other programs run things, or that hold Claude's own settings.
func ordinary(project, file string) bool {
	if file == "" || !within(project, file) {
		return false
	}
	for _, part := range strings.FieldsFunc(strings.ToLower(file), func(r rune) bool { return r == '/' || r == '\\' }) {
		name := strings.TrimRight(part, ". ")
		if name, _, _ = strings.Cut(name, ":"); name == ".git" || name == ".claude" || name == ".mcp.json" || name == ".vscode" || name == ".husky" || shortName.MatchString(name) {
			return false
		}
	}
	return true
}

var (
	joiners   = regexp.MustCompile(`&&|\|\||;|\|`)
	plainWord = regexp.MustCompile(`^[\w@%+=:,./'" -]*$`)
	script    = regexp.MustCompile(`^[\w][\w:.-]*$`)
	risky     = regexp.MustCompile(`(?i)deploy|publish|release|push|upload|install|clean|reset|drop|delete|remove|destroy|migrate|seed`)
)

// everyday is true for commands made only of parts known to be the ordinary work of a project: looking around, running its code,
// tests and builds, and committing locally. Anything it doesn't fully understand counts as not everyday.
func everyday(command string) bool {
	command = strings.TrimSpace(command)
	if command == "" || strings.ContainsAny(command, "`$<>(){}\\\n\r*?[]~!#^") || strings.Contains(strings.ReplaceAll(command, "&&", ""), "&") {
		return false
	}
	for _, part := range joiners.Split(command, -1) {
		if strings.Count(part, `"`)%2 != 0 || strings.Count(part, `'`)%2 != 0 || !everydayPart(strings.Fields(part)) {
			return false
		}
	}
	return true
}

func everydayPart(w []string) bool {
	if len(w) == 0 {
		return false
	}
	for _, x := range w {
		bare := strings.Trim(x, `"'`)
		if bare == "./..." { // Go's way of saying "everything here"
			continue
		}
		_, value, _ := strings.Cut(bare, "=")
		// Nothing that points out of the project: absolute paths, drive letters, or steps upward.
		for _, p := range []string{bare, value} {
			if strings.HasPrefix(p, "/") || strings.Contains(p, "..") || len(p) > 1 && p[1] == ':' {
				return false
			}
		}
		if !plainWord.MatchString(x) {
			return false
		}
	}
	second := ""
	if len(w) > 1 {
		second = w[1]
	}
	local := second != "" && !strings.HasPrefix(second, "-")
	switch w[0] {
	case "cd":
		return len(w) == 2 && local
	case "ls", "cat", "head", "tail", "wc", "pwd", "echo", "mkdir", "touch", "true":
		return true
	case "node":
		return local || second == "--test" || second == "--version"
	case "python", "python3", "py":
		return local || second == "--version" || second == "-m" && len(w) > 2 && (w[2] == "pytest" || w[2] == "unittest")
	case "pytest", "tsc", "eslint", "vitest", "jest":
		return true
	case "npm", "pnpm", "yarn":
		switch second {
		case "test", "start", "--version":
			return true
		case "run":
			return len(w) > 2 && script.MatchString(w[2]) && !risky.MatchString(w[2])
		}
	case "go":
		return second == "build" || second == "test" || second == "vet" || second == "fmt" || second == "run" && len(w) > 2 && !strings.Contains(w[2], "@")
	case "cargo":
		return second == "build" || second == "test" || second == "check"
	case "git":
		for _, x := range w[2:] {
			if strings.HasPrefix(x, "--output") || strings.HasPrefix(x, "--ext") || strings.HasPrefix(x, "--textconv") || strings.HasPrefix(x, "-O") {
				return false
			}
		}
		switch second {
		case "status", "diff", "log", "show", "add", "commit", "init":
			return true
		}
	}
	return false
}
