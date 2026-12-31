package main

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"time"
)

const version = "1.2"

type App struct {
	Name string `json:"name"`
	Path string `json:"path"`
}

// Workflow is a command the user typed in here, on this computer. JARVIS can start it by name and can never change it.
type Workflow struct {
	Name    string `json:"name"`
	Command string `json:"command"`
	Folder  string `json:"folder"`
	// Stays is for things that keep running, such as a development server: start it in its own window and don't wait.
	Stays bool `json:"stays"`
}

type Config struct {
	Server    string     `json:"server"`
	Name      string     `json:"name"`
	Token     string     `json:"token"` // encrypted for this Windows user; on a Mac it is in the keychain
	Folders   []string   `json:"folders"`
	Apps      []App      `json:"apps"`
	Workflows []Workflow `json:"workflows"`
	// Where JARVIS may have Claude Code work: these folders, and every folder in ProjectsHome, where new ones go.
	Projects     []string `json:"projects"`
	ProjectsHome string   `json:"projectsHome"`
	// Instance names the one background process that may run. Changing it makes any other one stop.
	Instance string `json:"instance"`
}

func home() string       { return filepath.Join(settingsRoot(), "JARVIS") }
func configPath() string { return filepath.Join(home(), "config.json") }

func loadConfig() (Config, error) {
	var c Config
	data, err := os.ReadFile(configPath())
	if errors.Is(err, os.ErrNotExist) {
		return c, nil
	}
	if err == nil {
		err = json.Unmarshal(data, &c)
	}
	return c, err
}

func (c Config) save() error {
	if err := os.MkdirAll(home(), 0o700); err != nil {
		return err
	}
	data, err := json.MarshalIndent(c, "", "  ")
	if err != nil {
		return err
	}
	// Written beside and swapped in, so the background process never reads half a file.
	next := configPath() + ".new"
	if err := os.WriteFile(next, data, 0o600); err != nil {
		return err
	}
	// Windows refuses for a moment while another process is reading the file.
	for range 10 {
		if err = os.Rename(next, configPath()); err == nil {
			return nil
		}
		time.Sleep(50 * time.Millisecond)
	}
	return err
}

func inside(folder, path string) bool {
	rel, err := filepath.Rel(folder, path)
	return err == nil && (rel == "." || filepath.IsLocal(rel))
}

// checkFolder decides whether a folder may be opened up to JARVIS at all.
func checkFolder(path string) (string, error) {
	path = filepath.Clean(typedPath(path))
	if !filepath.IsAbs(path) {
		return "", errors.New("Give the full path, like " + folderLike)
	}
	real, err := filepath.EvalSymlinks(path)
	if err != nil {
		return "", errors.New("There is no such folder")
	}
	if info, err := os.Stat(real); err != nil || !info.IsDir() {
		return "", errors.New("That is not a folder")
	}
	for _, p := range protectedFolders() {
		if p == "" {
			continue
		}
		if r, err := filepath.EvalSymlinks(p); err == nil {
			p = r
		}
		// Neither a system folder nor anything that contains one: that rules out C:\ and the whole user folder.
		if inside(p, real) || inside(real, p) {
			return "", errors.New("That folder holds system or private settings files. Choose a folder within it, such as Documents")
		}
	}
	return real, nil
}
