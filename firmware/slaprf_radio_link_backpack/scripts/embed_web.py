"""Thin PlatformIO pre-build hook invoking the Go bundler (cmd/backpack-web-embed)."""

import os
import subprocess

Import("env")  # noqa: F821 (injected by PlatformIO SCons)

project_dir = env.subst("$PROJECT_DIR")
repo_root = os.path.abspath(os.path.join(project_dir, "..", ".."))
home_dir = os.path.expanduser("~")
env.Append(
    CCFLAGS=[
        f"-ffile-prefix-map={repo_root}=/src",
        f"-ffile-prefix-map={home_dir}=/pio",
    ]
)
subprocess.check_call(
    [
        "go",
        "run",
        "./cmd/backpack-web-embed",
        "-web",
        os.path.join(project_dir, "web"),
        "-out",
        os.path.join(project_dir, "include", "web_portal_gz.h"),
    ],
    cwd=repo_root,
)
