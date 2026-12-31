package main

import (
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const (
	maxRead    = 4 << 20
	maxResults = 100
	searchTime = 15 * time.Second
)

var errOutside = errors.New("That is not in a folder you have allowed on this computer")

func set(words string) map[string]bool {
	m := map[string]bool{}
	for _, w := range strings.Fields(words) {
		m[w] = true
	}
	return m
}

var (
	// Kinds that only ever open in a viewer or editor. Anything the system would run is left out.
	documents = set(".txt .md .csv .json .log .pdf .doc .docx .xls .xlsx .ppt .pptx .odt .ods .odp .rtf .png .jpg .jpeg .gif .webp .bmp .svg .heic .mp3 .wav .m4a .flac .mp4 .mov .mkv .avi .webm .htm .html")
	programs  = set(".exe .dll .com .scr .pif .cpl .sys .bat .cmd .ps1 .psm1 .psd1 .vbs .vbe .jse .wsf .wsh .hta .msi .msp .msix .appx .reg .lnk .url .scf .inf .jar .iso .img .vhd .vhdx .library-ms .search-ms .settingcontent-ms .application .appref-ms .docm .xlsm .pptm .dotm .xltm .xlam .app .command .tool .sh .zsh .bash .scpt .scptd .applescript .workflow .action .plist .pkg .mpkg .dmg .terminal .webloc .inetloc .fileloc .mobileconfig")
	secrets   = set(".pem .key .pfx .p12 .ppk .kdbx .jks .keystore .ovpn .rdp")
)

func ext(path string) string {
	// Windows ignores dots and spaces at the end of a name.
	return strings.ToLower(filepath.Ext(strings.TrimRight(path, ". ")))
}

// private reports names JARVIS never touches: hidden files, and those that hold keys and passwords.
func private(rel string) bool {
	for _, part := range strings.Split(filepath.ToSlash(rel), "/") {
		low := strings.ToLower(part)
		if part != "." && strings.HasPrefix(part, ".") || strings.HasPrefix(part, "$") || strings.HasPrefix(low, "id_rsa") || strings.HasPrefix(low, "id_ed25519") || low == "desktop.ini" || secrets[ext(low)] {
			return true
		}
	}
	return false
}

// place is a path that has been checked to lie in an allowed folder. root refuses to follow links out of it.
type place struct {
	root *os.Root
	rel  string
	path string
}

func (c Config) locate(path string) (place, error) {
	path = filepath.Clean(path)
	if !filepath.IsAbs(path) {
		return place{}, errors.New("A full path is needed")
	}
	for _, folder := range c.Folders {
		if !inside(folder, path) {
			continue
		}
		rel, _ := filepath.Rel(folder, path)
		if strings.Contains(rel, ":") || private(rel) {
			return place{}, errors.New("That file is private or hidden, so I leave it alone")
		}
		root, err := os.OpenRoot(folder)
		if err != nil {
			return place{}, errors.New("That folder can't be opened")
		}
		return place{root, rel, path}, nil
	}
	return place{}, errOutside
}

// plain turns a system error into something worth reading, without the inner path details.
func plain(err error) error {
	switch {
	case err == nil:
		return nil
	case errors.Is(err, fs.ErrNotExist):
		return errors.New("There is no such file or folder")
	case errors.Is(err, fs.ErrExist):
		return errors.New("Something with that name is already there")
	case errors.Is(err, fs.ErrPermission):
		return errors.New(system + " did not allow it. The file may be open in another program")
	}
	var pe *fs.PathError
	if errors.As(err, &pe) {
		return pe.Err
	}
	return err
}

type found struct {
	Path     string `json:"path"`
	Folder   bool   `json:"folder"`
	Size     int64  `json:"size"`
	Modified string `json:"modified"`
}

func (c Config) search(words, within string, subfolders bool) (any, error) {
	starts := c.Folders
	if within != "" {
		starts = []string{within}
	}
	var terms []string
	if words = strings.ToLower(strings.TrimSpace(words)); words != "*" {
		terms = strings.Fields(strings.ReplaceAll(words, "*", " "))
	}
	results, more, until := []found{}, false, time.Now().Add(searchTime)
	for _, start := range starts {
		p, err := c.locate(start)
		if err != nil {
			return nil, err
		}
		err = fs.WalkDir(p.root.FS(), filepath.ToSlash(p.rel), func(rel string, d fs.DirEntry, err error) error {
			if err != nil {
				if rel == filepath.ToSlash(p.rel) {
					return err
				}
				return fs.SkipDir // a folder that can't be read is passed over
			}
			if rel == filepath.ToSlash(p.rel) {
				return nil
			}
			if len(results) >= maxResults || time.Now().After(until) {
				more = true
				return fs.SkipAll
			}
			if private(d.Name()) || d.IsDir() && d.Name() == "node_modules" {
				if d.IsDir() {
					return fs.SkipDir
				}
				return nil
			}
			name, match := strings.ToLower(d.Name()), true
			for _, t := range terms {
				match = match && strings.Contains(name, t)
			}
			if match {
				if info, err := d.Info(); err == nil {
					results = append(results, found{filepath.Join(p.root.Name(), filepath.FromSlash(rel)), d.IsDir(), info.Size(), info.ModTime().Format("2006-01-02 15:04")})
				}
			}
			if d.IsDir() && !subfolders {
				return fs.SkipDir
			}
			return nil
		})
		p.root.Close()
		if err != nil {
			return nil, plain(err)
		}
	}
	return map[string]any{"results": results, "more": more}, nil
}

func (c Config) read(path string) (any, error) {
	p, err := c.locate(path)
	if err != nil {
		return nil, err
	}
	defer p.root.Close()
	f, err := p.root.Open(p.rel)
	if err != nil {
		return nil, plain(err)
	}
	defer f.Close()
	if info, err := f.Stat(); err != nil || !info.Mode().IsRegular() {
		return nil, errors.New("That is not a file")
	}
	data, err := io.ReadAll(io.LimitReader(f, maxRead+1))
	if err != nil {
		return nil, plain(err)
	}
	if len(data) > maxRead {
		return nil, errors.New("That file is over 4 MB, which is too large to read")
	}
	return map[string]any{"name": filepath.Base(path), "data": base64.StdEncoding.EncodeToString(data)}, nil
}

func (c Config) write(path, content string, replace bool) (any, error) {
	p, err := c.locate(path)
	if err != nil {
		return nil, err
	}
	defer p.root.Close()
	if programs[ext(path)] {
		return nil, errors.New("I don't write programs or scripts")
	}
	if info, err := p.root.Stat(p.rel); err == nil {
		if !replace {
			return nil, fs.ErrExist
		}
		if !info.Mode().IsRegular() {
			return nil, errors.New("That is a folder, not a file")
		}
		if err := recycle(path); err != nil {
			return nil, err
		}
	}
	if err := p.root.MkdirAll(filepath.Dir(p.rel), 0o755); err != nil {
		return nil, plain(err)
	}
	f, err := p.root.OpenFile(p.rel, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o644)
	if err != nil {
		return nil, plain(err)
	}
	_, err = f.WriteString(content)
	if err = errors.Join(err, f.Close()); err != nil {
		return nil, plain(err)
	}
	return map[string]any{"written": path}, nil
}

type move struct{ From, To string }

func (c Config) checkMove(m move) error {
	from, err := c.locate(m.From)
	if err != nil {
		return err
	}
	defer from.root.Close()
	to, err := c.locate(m.To)
	if err != nil {
		return err
	}
	defer to.root.Close()
	if from.rel == "." || to.rel == "." {
		return errors.New("An allowed folder itself can't be moved")
	}
	info, err := from.root.Lstat(from.rel)
	if err != nil {
		return plain(err)
	}
	if info.IsDir() && inside(from.path, to.path) && !strings.EqualFold(from.path, to.path) {
		return errors.New("A folder can't be moved into itself")
	}
	if programs[ext(m.To)] && ext(m.To) != ext(m.From) {
		return errors.New("I don't turn files into programs")
	}
	if there, err := to.root.Lstat(to.rel); err == nil && !os.SameFile(info, there) { // the same file: only its capitals change
		return fs.ErrExist
	}
	return nil
}

// move checks everything before touching anything, and never overwrites.
func (c Config) move(moves []move) (any, error) {
	if len(moves) == 0 {
		return nil, errors.New("No moves were given")
	}
	for _, m := range moves {
		if err := c.checkMove(m); err != nil {
			return nil, fmt.Errorf("Nothing was moved. %s: %w", filepath.Base(m.From), plain(err))
		}
	}
	for i, m := range moves {
		// Checked again: an earlier move may have changed what is here.
		err := c.checkMove(m)
		if err == nil {
			to, _ := c.locate(m.To)
			err = to.root.MkdirAll(filepath.Dir(to.rel), 0o755)
			to.root.Close()
		}
		if err == nil {
			err = moveFile(m.From, m.To)
		}
		if err != nil {
			return nil, fmt.Errorf("Stopped after %d of %d. %s: %w", i, len(moves), filepath.Base(m.From), plain(err))
		}
	}
	return map[string]any{"moved": len(moves)}, nil
}

func (c Config) recycle(paths []string) (any, error) {
	for _, path := range paths {
		p, err := c.locate(path)
		if err != nil {
			return nil, err
		}
		_, err = p.root.Lstat(p.rel)
		p.root.Close()
		if p.rel == "." {
			return nil, errors.New("An allowed folder itself can't be deleted")
		}
		if err != nil {
			return nil, fmt.Errorf("Nothing was deleted. %s: %w", filepath.Base(path), plain(err))
		}
	}
	for i, path := range paths {
		if err := recycle(filepath.Clean(path)); err != nil {
			return nil, fmt.Errorf("Stopped after %d of %d. %s: %w", i, len(paths), filepath.Base(path), err)
		}
	}
	return map[string]any{"recycled": len(paths)}, nil
}

// existing checks a path that will be handed to another program.
func (c Config) existing(path string) (os.FileInfo, error) {
	p, err := c.locate(path)
	if err != nil {
		return nil, err
	}
	defer p.root.Close()
	info, err := p.root.Stat(p.rel) // fails if a link leads out of the allowed folder
	return info, plain(err)
}
