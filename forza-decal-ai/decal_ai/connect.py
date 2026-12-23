"""Adds the decal tools to the AI apps on this PC, or takes them out again.

Each app keeps its list of tools in a settings file of its own. Only our entry is
ever written; everything else in the file stays, and the file as it was before
the first change is kept next to it.
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tomllib
from dataclasses import dataclass, field
from pathlib import Path

from . import config, files
from .config import PORT
from .errors import DecalError

NAME = "forza-decals"
BACKUP = ".before-forza-decals"
OUR_TABLE = re.compile(rf'\s*\[\s*mcp_servers\s*\.\s*"?{NAME}"?\s*[.\]]')


@dataclass
class App:
    name: str
    settings: list          # its settings files; the first is made if none exists yet
    extra: dict = field(default_factory=dict)  # what its entries need beyond command and args


def command():
    """How to start the server, with full paths because apps start it from anywhere."""
    return {"command": sys.executable, "args": [str(config.ROOT / "mcp_server.py")]}


def find_apps():
    """The supported AI apps that are set up for this user."""
    home, env = Path.home(), os.environ
    if os.name == "nt":
        roaming = Path(env.get("APPDATA") or home / "AppData/Roaming")
        packages = Path(env.get("LOCALAPPDATA") or home / "AppData/Local") / "Packages"
        # Windows shows the Microsoft Store version of the app a private copy of its folder.
        claude = [roaming / "Claude", *sorted(packages.glob("Claude_*/LocalCache/Roaming/Claude"))]
    elif sys.platform == "darwin":
        claude = [home / "Library/Application Support/Claude"]
    else:
        claude = [Path(env.get("XDG_CONFIG_HOME") or home / ".config") / "Claude"]
    milliseconds = {"timeout": 120_000}
    known = [
        ("Claude Desktop", claude, "claude_desktop_config.json", {}),
        ("ChatGPT and Codex", [Path(env.get("CODEX_HOME") or home / ".codex")], "config.toml",
         {"startup_timeout_sec": 60, "tool_timeout_sec": 120}),
        ("Cursor", [home / ".cursor"], "mcp.json", {}),
        ("LM Studio", [home / ".lmstudio", home / ".cache/lm-studio"], "mcp.json", {}),
        ("Gemini CLI", [home / ".gemini"], "settings.json", milliseconds),
        ("Copilot (VS Code and CLI)", [Path(env.get("COPILOT_HOME") or home / ".copilot")], "mcp-config.json",
         {"type": "stdio", "tools": ["*"]}),
        ("Windsurf", [home / ".codeium/windsurf"], "mcp_config.json", {}),
        ("Devin", [home / ".config/devin"], "mcp_config.json", {}),
    ]
    apps = [App(name, [folder / file for folder in folders if folder.is_dir()], extra)
            for name, folders, file, extra in known]
    apps = [app for app in apps if app.settings]
    if shutil.which("claude"):
        apps.append(App("Claude Code", []))
    return apps


def connect(app):
    _change(app, {**command(), **app.extra})


def disconnect(app):
    _change(app, None)


def connect_all(apps, change=connect):
    """Connect (or disconnect) all of them. Returns what happened, one line per app."""
    lines = []
    for app in apps:
        try:
            change(app)
            lines.append(f"OK  {app.name}")
        except DecalError as exc:
            lines.append(f"--  {app.name}: {exc}")
    return "\n".join([*lines, "", "Close these apps completely, also from the tray next to the clock, and start them again."])


def _change(app, entry):
    if not app.settings:
        _claude_code(entry)
    for path in app.settings:
        (_change_toml if path.suffix == ".toml" else _change_json)(path, entry)


def _claude_code(entry):
    """Claude Code rewrites its settings file all the time, so it has to make the change itself."""
    claude = shutil.which("claude")
    _run([claude, "mcp", "remove", "--scope", "user", NAME], must_work=False)
    if entry:
        _run([claude, "mcp", "add", "--scope", "user", NAME, "--", entry["command"], *entry["args"]])


def _run(line, must_work=True):
    try:
        done = subprocess.run(line, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=60,
                              stdin=subprocess.DEVNULL)
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise DecalError(f"Could not run {line[0]}: {exc}") from exc
    if must_work and done.returncode:
        raise DecalError((done.stderr or done.stdout).strip() or f"{line[0]} failed.")


def _read(path):
    try:
        return path.read_text(encoding="utf-8-sig")
    except FileNotFoundError:
        return ""
    except (OSError, UnicodeDecodeError) as exc:
        raise DecalError(f"Could not read {path}: {exc}") from exc


def _write(path, text):
    backup = path.with_name(path.name + BACKUP)
    if path.is_file() and not backup.exists():
        shutil.copyfile(path, backup)
    try:
        files.write(path, text)
    except OSError as exc:
        raise DecalError(f"Could not write {path}: {exc}") from exc


def _change_json(path, entry):
    text = _read(path)
    try:
        settings = json.loads(text) if text.strip() else {}
        servers = settings.setdefault("mcpServers", {})
        before = servers.pop(NAME, None)
    except (ValueError, AttributeError, TypeError):
        raise DecalError(f"{path} is not plain JSON, so it was left alone. Add the entry below by hand.") from None
    if entry:
        kept = before if isinstance(before, dict) else {}  # what the user added, such as env
        servers[NAME] = {**kept, **entry}
    if entry or before is not None:
        _write(path, json.dumps(settings, indent=2, ensure_ascii=False) + "\n")


def _change_toml(path, entry):
    text = _read(path)
    lines, ours = [], False
    for line in text.splitlines():
        if line.lstrip().startswith("["):
            ours = bool(OUR_TABLE.match(line))
        if not ours:
            lines.append(line)
    if entry:
        lines += ["", f"[mcp_servers.{NAME}]", *(f"{key} = {json.dumps(value)}" for key, value in entry.items())]
    changed = "\n".join(lines).strip("\n") + "\n"
    try:
        old, new = tomllib.loads(text), tomllib.loads(changed)
    except tomllib.TOMLDecodeError:
        raise DecalError(f"{path} could not be read, so it was left alone. Add the entry below by hand.") from None
    for settings in (old, new):  # nothing but our entry may differ
        servers = settings.get("mcp_servers", {})
        servers.pop(NAME, None)
        if not servers:
            settings.pop("mcp_servers", None)
    if old != new:
        raise DecalError(f"{path} has an unusual layout, so it was left alone. Add the entry below by hand.")
    if changed.strip() != text.strip():
        _write(path, changed)


def by_hand():
    """What to paste into apps that are not on the list."""
    entry = json.dumps({"mcpServers": {NAME: command()}}, indent=2)
    return (f"For any other AI app that supports MCP, paste this into its MCP settings:\n\n{entry}\n\n"
            f"If the app asks for a web address instead, start serve.bat and give it http://127.0.0.1:{PORT}/mcp")
