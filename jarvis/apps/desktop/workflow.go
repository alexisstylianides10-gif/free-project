package main

import (
	"errors"
	"os/exec"
	"strings"
	"sync"
	"time"
)

const maxOutput = 8000

// tail keeps the end of a command's output, where the result usually is.
type tail struct {
	sync.Mutex
	data []byte
}

func (t *tail) Write(p []byte) (int, error) {
	t.Lock()
	defer t.Unlock()
	if t.data = append(t.data, p...); len(t.data) > maxOutput {
		t.data = append([]byte{}, t.data[len(t.data)-maxOutput:]...)
	}
	return len(p), nil
}

func (t *tail) String() string {
	t.Lock()
	defer t.Unlock()
	return strings.TrimSpace(strings.ReplaceAll(strings.ToValidUTF8(string(t.data), "?"), "\r\n", "\n"))
}

func runWorkflow(w Workflow, limit time.Duration) (any, error) {
	cmd := shellCommand(w)
	if w.Stays {
		if err := cmd.Start(); err != nil {
			return nil, errors.New(system + " could not start it")
		}
		go cmd.Wait()
		return map[string]any{"started": w.Name}, nil
	}
	var out tail
	cmd.Stdout, cmd.Stderr = &out, &out
	cmd.WaitDelay = 2 * time.Second // don't wait for ever on something it left running
	if err := cmd.Start(); err != nil {
		return nil, errors.New(system + " could not start it")
	}
	late := time.AfterFunc(limit, func() { killTree(cmd) })
	err := cmd.Wait()
	if !late.Stop() {
		return nil, errors.New("It ran for over two minutes, so it was stopped. If it is meant to keep running, set it up that way on the computer")
	}
	code := 0
	var exit *exec.ExitError
	if errors.As(err, &exit) {
		code = exit.ExitCode()
	}
	return map[string]any{"exitCode": code, "output": out.String()}, nil
}
