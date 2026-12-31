// The JARVIS agent lets JARVIS do a short list of things on this computer, within limits set here and enforced here.
package main

import (
	"bufio"
	"bytes"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"
)

const maxApps = 250

var defaultServer = "https://jarvis.alexis-stylianides10.workers.dev"

func main() {
	args := append(os.Args[1:], "", "", "")
	switch args[0] {
	case "run": // the background process
		run(args[1])
	case "start": // at sign-in
		if c, err := loadConfig(); err == nil && c.Token != "" && c.Instance != "" {
			restart(&c)
		}
	default:
		var code, address string
		if args[0] == "pair" { // the Mac installer passes these on
			code, address = args[1], args[2]
		}
		if err := menu(bufio.NewReader(os.Stdin), code, address); err != nil && !errors.Is(err, io.EOF) {
			fmt.Println("\nSomething went wrong:", err)
			fmt.Println("Press Enter to close.")
			bufio.NewReader(os.Stdin).ReadString('\n')
		}
	}
}

// restart installs this program for the user and makes it the one that runs in the background.
func restart(c *Config) error {
	self, err := os.Executable()
	if err != nil {
		return err
	}
	exe := filepath.Join(installDir(), agentFile)
	if !strings.EqualFold(self, exe) {
		if err := os.MkdirAll(installDir(), 0o755); err != nil {
			return err
		}
		os.Remove(exe + ".old")
		os.Rename(exe, exe+".old") // Windows lets a running program be renamed, but not replaced
		data, err := os.ReadFile(self)
		if err == nil {
			err = os.WriteFile(exe, data, 0o755)
		}
		if err != nil {
			return err
		}
	}
	c.Instance = rand.Text()
	if err := c.save(); err != nil {
		return err
	}
	if err := background(exe, c.Instance); err != nil {
		return err
	}
	return startAtSignIn(exe)
}

// typedPath reads a path as people give it: in quotes, or dragged into a Mac's Terminal, which puts a backslash before each space.
func typedPath(s string) string {
	s = strings.TrimSpace(s)
	if len(s) > 1 && (s[0] == '"' || s[0] == '\'') && s[len(s)-1] == s[0] {
		return s[1 : len(s)-1]
	}
	if filepath.Separator == '\\' {
		return s
	}
	var out strings.Builder
	for i := 0; i < len(s); i++ {
		if s[i] == '\\' && i+1 < len(s) {
			i++
		}
		out.WriteByte(s[i])
	}
	return out.String()
}

func ask(in *bufio.Reader, prompt string) (string, error) {
	fmt.Print(prompt)
	line, err := in.ReadString('\n')
	if line = strings.TrimSpace(line); line != "" {
		err = nil
	}
	return line, err
}
func yes(in *bufio.Reader, prompt string) bool {
	a, err := ask(in, prompt+" (Y/n) ")
	return err == nil && !strings.HasPrefix(strings.ToLower(a), "n")
}

func claim(server, code, name string) (string, error) {
	body, _ := json.Marshal(map[string]string{"code": code, "name": name})
	client := http.Client{Timeout: 20 * time.Second}
	res, err := client.Post(server+"/api/computers/claim", "application/json", bytes.NewReader(body))
	if err != nil {
		return "", errors.New("JARVIS can't be reached at that address")
	}
	defer res.Body.Close()
	var out struct{ Token, Error string }
	json.NewDecoder(io.LimitReader(res.Body, 1<<16)).Decode(&out)
	if out.Token == "" {
		return "", errors.New(cmpOr(out.Error, "JARVIS did not accept that"))
	}
	return out.Token, nil
}
func cmpOr(a, b string) string {
	if a != "" {
		return a
	}
	return b
}

func checkServer(s string) (string, error) {
	u, err := url.Parse(strings.TrimRight(strings.TrimSpace(s), "/"))
	if err != nil || u.Host == "" || u.Scheme != "https" && !(u.Scheme == "http" && (u.Hostname() == "localhost" || u.Hostname() == "127.0.0.1")) {
		return "", errors.New("The address must start with https://")
	}
	return u.Scheme + "://" + u.Host, nil
}

func pair(in *bufio.Reader, c *Config, code, address string) error {
	fmt.Println("\nThis connects this computer to JARVIS. You choose which folders and apps it may use.")
	fmt.Println("Nothing outside them can be touched, and moving, deleting, writing and running workflows always wait for your approval.")
	if code == "" {
		fmt.Println("\nIn JARVIS open Devices, choose \"Pair a computer\", and type the code here.")
	}
	for c.Token == "" {
		server, given := address, code
		var err error
		if code == "" {
			if server, err = ask(in, "\nJARVIS address ["+defaultServer+"]: "); err != nil {
				return err
			}
		}
		code, address = "", "" // if they don't work, the next try asks
		if server, err = checkServer(cmpOr(server, defaultServer)); err != nil {
			fmt.Println(err)
			continue
		}
		host, _ := os.Hostname()
		name, err := ask(in, "Name for this computer ["+host+"]: ")
		if err != nil {
			return err
		}
		if given == "" {
			if given, err = ask(in, "Pairing code: "); err != nil {
				return err
			}
		}
		token, err := claim(server, given, cmpOr(name, cmpOr(host, "My computer")))
		if err != nil {
			fmt.Println(err)
			continue
		}
		c.Server, c.Name = server, cmpOr(name, host)
		if c.Token, err = protect(token); err != nil {
			return err
		}
	}
	fmt.Println("Paired.")
	if len(c.Folders) == 0 {
		fmt.Println("\nWhich folders may JARVIS look in? You can change this later.")
		for _, f := range suggestedFolders() {
			if real, err := checkFolder(f); err == nil && yes(in, "  "+real) {
				c.Folders = append(c.Folders, real)
			}
		}
	}
	if len(c.Apps) == 0 {
		fmt.Println("\nWhich apps may JARVIS open? It can only open them, not work inside them. You can change this later.")
		all := yes(in, "  Every app in the "+appList)
		for _, a := range installedApps() {
			if len(c.Apps) < maxApps && !c.hasApp(a.Name) && (all || slices.Contains(commonApps, strings.ToLower(a.Name)) && yes(in, "  "+a.Name)) {
				c.Apps = append(c.Apps, a)
			}
		}
	}
	return restart(c)
}

func (c Config) hasApp(name string) bool {
	return slices.ContainsFunc(c.Apps, func(a App) bool { return strings.EqualFold(a.Name, name) })
}

// edit shows a list and lets the user add to it or remove from it.
func edit[T any](in *bufio.Reader, title string, list []T, show func(T) string, add func() (T, error)) []T {
	for {
		fmt.Printf("\n%s\n", title)
		for i, x := range list {
			fmt.Printf("  %d. %s\n", i+1, show(x))
		}
		if len(list) == 0 {
			fmt.Println("  (none)")
		}
		choice, err := ask(in, "A to add, a number to remove, Enter to go back: ")
		if err != nil || choice == "" {
			return list
		}
		if strings.EqualFold(choice, "a") {
			if x, err := add(); err != nil {
				fmt.Println(err)
			} else {
				list = append(list, x)
			}
		} else if n, err := strconv.Atoi(choice); err == nil && n >= 1 && n <= len(list) {
			list = slices.Delete(slices.Clone(list), n-1, n)
		}
	}
}

func menu(in *bufio.Reader, code, address string) error {
	c, err := loadConfig()
	if err != nil {
		return err
	}
	fmt.Println("JARVIS agent " + version)
	if c.Token == "" {
		if err := pair(in, &c, code, address); err != nil {
			return err
		}
		fmt.Println("\nDone. JARVIS runs quietly in the background and starts when you sign in to " + system + ".")
	} else if c.Instance != "" {
		if err := restart(&c); err != nil { // a newer download takes over from the old one
			return err
		}
	}
	time.Sleep(1500 * time.Millisecond)
	for {
		status := "Paused"
		if c.Instance != "" {
			data, _ := os.ReadFile(filepath.Join(home(), "status.txt"))
			status = strings.TrimSpace(string(data))
		}
		fmt.Printf("\n%s: %s\n  1. Folders JARVIS may use (%d)\n  2. Apps JARVIS may open (%d)\n  3. Workflows JARVIS may run (%d)\n  4. %s\n  5. See what JARVIS did here\n  6. Unpair this computer\n  7. Coding with Claude Code (%s)\n  8. Close this window (JARVIS keeps running)\n",
			c.Name, status, len(c.Folders), len(c.Apps), len(c.Workflows), map[bool]string{true: "Pause", false: "Resume"}[c.Instance != ""], map[bool]string{true: "ready", false: "not set up"}[c.codeProblem() == ""])
		choice, err := ask(in, "Choose: ")
		if err != nil {
			return nil
		}
		// The background process may have found that it was unpaired.
		if now, err := loadConfig(); err == nil && now.Token == "" {
			fmt.Println(errUnpaired)
			return menu(in, "", "")
		}
		switch choice {
		case "1":
			c.Folders = edit(in, "Folders JARVIS may use, with everything in them:", c.Folders, func(s string) string { return s }, func() (string, error) {
				path, err := ask(in, "Drag a folder here or type its path: ")
				if err != nil {
					return "", err
				}
				return checkFolder(path)
			})
		case "2":
			c.Apps = edit(in, "Apps JARVIS may open:", c.Apps, func(a App) string { return a.Name }, func() (App, error) { return chooseApp(in, c) })
		case "3":
			c.Workflows = edit(in, "Workflows JARVIS may run, once you approve each time:", c.Workflows, func(w Workflow) string { return w.Name + ": " + w.Command + "  (in " + w.Folder + ")" }, func() (Workflow, error) { return newWorkflow(in, c) })
		case "4":
			if c.Instance == "" {
				if err := restart(&c); err != nil {
					return err
				}
			} else {
				c.Instance = ""
				dontStartAtSignIn()
			}
		case "5":
			data, _ := os.ReadFile(filepath.Join(home(), "activity.log"))
			lines := strings.Split(strings.TrimSpace(string(data)), "\n")
			fmt.Println("\n" + cmpOr(strings.Join(lines[max(0, len(lines)-30):], "\n"), "Nothing yet."))
		case "6":
			if yes(in, "Disconnect this computer from JARVIS?") {
				dontStartAtSignIn()
				c.Token, c.Instance = "", ""
				fmt.Println("Unpaired. Remove it on the Devices page too, so its key stops working.")
				return c.save()
			}
		case "7":
			if err := setUpCode(in, &c); err != nil {
				fmt.Println(err)
			}
		case "8", "":
			return nil
		}
		if err := c.save(); err != nil {
			return err
		}
		time.Sleep(300 * time.Millisecond)
	}
}

func chooseApp(in *bufio.Reader, c Config) (App, error) {
	text, err := ask(in, appExample)
	if err != nil || text == "" {
		return App{}, errors.New("Nothing added")
	}
	text = typedPath(text)
	if filepath.IsAbs(text) {
		if info, err := os.Stat(text); err != nil || info.IsDir() != (appKind == ".app") || ext(text) != appKind && ext(text) != ".lnk" {
			return App{}, errors.New("That is not an app")
		}
		name := strings.TrimSuffix(filepath.Base(text), filepath.Ext(text))
		if c.hasApp(name) {
			return App{}, errors.New("That is already on the list")
		}
		return App{name, text}, nil
	}
	var fits []App
	for _, a := range installedApps() {
		if strings.Contains(strings.ToLower(a.Name), strings.ToLower(text)) && !c.hasApp(a.Name) && len(fits) < 15 {
			fits = append(fits, a)
		}
	}
	if len(fits) == 0 {
		return App{}, errors.New("The " + appList + " has no such app")
	}
	for i, a := range fits {
		fmt.Printf("  %d. %s\n", i+1, a.Name)
	}
	n, _ := ask(in, "Which one? ")
	if i, err := strconv.Atoi(n); err == nil && i >= 1 && i <= len(fits) {
		return fits[i-1], nil
	}
	return App{}, errors.New("Nothing added")
}

func newWorkflow(in *bufio.Reader, c Config) (Workflow, error) {
	var w Workflow
	var err error
	if w.Name, err = ask(in, "Name, for example Run tests: "); err != nil || w.Name == "" {
		return w, errors.New("Nothing added")
	}
	if slices.ContainsFunc(c.Workflows, func(x Workflow) bool { return strings.EqualFold(x.Name, w.Name) }) {
		return w, errors.New("That name is taken")
	}
	if w.Command, err = ask(in, "Command, for example npm test: "); err != nil || w.Command == "" {
		return w, errors.New("Nothing added")
	}
	if w.Folder, err = ask(in, "Folder to run it in: "); err != nil {
		return w, err
	}
	w.Folder = typedPath(w.Folder)
	if info, err := os.Stat(w.Folder); err != nil || !info.IsDir() || !filepath.IsAbs(w.Folder) {
		return w, errors.New("There is no such folder")
	}
	keeps, _ := ask(in, "Does it keep running, like a server? (y/N) ")
	w.Stays = strings.HasPrefix(strings.ToLower(keeps), "y")
	return w, nil
}
