//go:build windows

package main

import "os/exec"

func detachChromeProcess(_ *exec.Cmd) {}
