"""The command line, connecting AI apps, the setup check, settings and locks."""
import io
import json
import os
import subprocess
import sys
import time
import tomllib

import pytest
from conftest import MASK

from decal_ai import cli, config, connect, doctor, files
from decal_ai import fitter as fitter_module


# --- command line ----------------------------------------------------------------------

@pytest.fixture
def run(fitter, tmp_path, capsys, monkeypatch):
    """Runs a command as `decal ... --json` and returns (exit code, answer)."""
    monkeypatch.setattr(config, "load_env", lambda: None)

    def run(*words, stdin=""):
        monkeypatch.setattr(sys, "stdin", io.StringIO(stdin))
        code = cli.main([*map(str, words), "--json"])
        return code, json.loads(capsys.readouterr().out)

    return run


def test_from_drawing_to_file(run, tmp_path):
    code, drawn = run("draw", "-", "--name", "mask", stdin=MASK)
    assert code == 0 and drawn["decal"] == "mask" and drawn["layers"] == {"state": "not built"}
    code, changed = run("adjust", "--recolor", "red=#00b4d8", "--mirror")
    assert code == 0 and "#00b4d8" in changed["colors"] and changed["version"] == 2
    code, built = run("build", "mask", "--detail", "draft")
    assert code == 0 and built["layers"]["match"] > 90 and os.path.isfile(built["import_file"])
    code, seen = run("look", "mask", "--view", "compare", "--output", tmp_path / "see.png")
    assert code == 0 and (tmp_path / "see.png").is_file() and seen["picture"] == str(tmp_path / "see.png")
    code, undone = run("undo")
    assert undone["version"] == 1 and undone["import_file"] is None
    code, listed = run("list")
    assert [row["decal"] for row in listed["decals"]] == ["mask"]


def test_errors_are_data_too(run, tmp_path):
    assert run("build") == (1, {"error": "There are no decals yet. Create one first."})
    code, answer = run("draw", tmp_path / "missing.svg")
    assert code == 1 and "Could not read" in answer["error"]
    run("draw", "-", stdin=MASK)
    code, answer = run("adjust", "--recolor", "red")
    assert code == 1 and "should look like" in answer["error"]


def test_plain_words_without_json(fitter, capsys, monkeypatch, tmp_path):
    monkeypatch.setattr(config, "load_env", lambda: None)
    path = tmp_path / "mask.svg"
    path.write_text(MASK)
    assert cli.main(["draw", str(path)]) == 0
    assert "Decal: mask, version 1: Drawn from SVG" in capsys.readouterr().out
    assert cli.main(["undo", "mask"]) == 1
    assert "Error: This is the first version" in capsys.readouterr().err


# --- connecting AI apps --------------------------------------------------------------------

@pytest.fixture
def home(tmp_path, monkeypatch):
    home = tmp_path / "home"
    for name in ("HOME", "USERPROFILE"):
        monkeypatch.setenv(name, str(home))
    monkeypatch.setenv("APPDATA", str(home / "AppData/Roaming"))
    monkeypatch.setenv("LOCALAPPDATA", str(home / "AppData/Local"))
    monkeypatch.setattr(connect.shutil, "which", lambda name: None)
    home.mkdir()
    return home


def settings(path, text=None):
    path.parent.mkdir(parents=True, exist_ok=True)
    if text is not None:
        path.write_text(text, encoding="utf-8")
    return path


def test_only_our_entry_is_added_and_removed(home):
    cursor = settings(home / ".cursor/mcp.json", '{"mcpServers": {"other": {"command": "x"}}, "größe": 1}')
    gemini = settings(home / ".gemini/settings.json", '{"theme": "dark"}')
    text = connect.connect_all(connect.find_apps())
    assert "OK  Cursor" in text and "OK  Gemini CLI" in text
    done = json.loads(cursor.read_text("utf-8"))
    assert done["mcpServers"]["other"] == {"command": "x"} and done["größe"] == 1
    entry = done["mcpServers"]["forza-decals"]
    assert entry == {"command": sys.executable, "args": [str(config.ROOT / "mcp_server.py")]}
    assert json.loads(gemini.read_text())["mcpServers"]["forza-decals"]["timeout"] == 120_000
    connect.connect_all(connect.find_apps(), connect.disconnect)
    assert json.loads(cursor.read_text("utf-8")) == {"mcpServers": {"other": {"command": "x"}}, "größe": 1}
    backup = cursor.with_name("mcp.json.before-forza-decals")
    assert json.loads(backup.read_text("utf-8"))["mcpServers"] == {"other": {"command": "x"}}


def test_codex_settings_keep_comments_and_order(home):
    before = ('# mine\nmodel = "x"\n\n[mcp_servers.forza-decals]\ncommand = "old"\n\n'
              '[mcp_servers.forza-decals.env]\nA = "1"\n\n[mcp_servers.other]\ncommand = "y"  # keep\n')
    path = settings(home / ".codex/config.toml", before)
    connect.connect_all(connect.find_apps())
    text = path.read_text()
    assert text.startswith('# mine\nmodel = "x"') and 'command = "y"  # keep' in text and "old" not in text
    servers = tomllib.loads(text)["mcp_servers"]
    assert servers["forza-decals"]["command"] == sys.executable and servers["forza-decals"]["tool_timeout_sec"] == 120
    connect.connect_all(connect.find_apps(), connect.disconnect)
    assert tomllib.loads(path.read_text()) == {"model": "x", "mcp_servers": {"other": {"command": "y"}}}


@pytest.mark.parametrize("file, text", [
    (".cursor/mcp.json", '{\n  // my servers\n  "mcpServers": {}\n}'),
    (".cursor/mcp.json", '["odd"]'),
    (".codex/config.toml", 'mcp_servers = { forza-decals = { command = "x" } }\n'),
    (".codex/config.toml", "broken = = 1\n"),
])
def test_files_it_does_not_understand_stay_as_they_are(home, file, text):
    path = settings(home / file, text)
    assert "left alone" in connect.connect_all(connect.find_apps())
    assert path.read_text() == text


def test_an_app_without_settings_gets_a_new_file(home):
    settings(home / ".lmstudio/mcp.json")
    connect.connect_all(connect.find_apps())
    assert "forza-decals" in json.loads((home / ".lmstudio/mcp.json").read_text())["mcpServers"]


def test_claude_desktop_is_found(home):
    if os.name == "nt":  # the normal and the Microsoft Store version
        folders = [home / "AppData/Roaming/Claude", home / "AppData/Local/Packages/Claude_x/LocalCache/Roaming/Claude"]
    elif sys.platform == "darwin":
        folders = [home / "Library/Application Support/Claude"]
    else:
        folders = [home / ".config/Claude"]
    for folder in folders:
        folder.mkdir(parents=True)
    connect.connect_all(connect.find_apps())
    for folder in folders:
        assert "forza-decals" in json.loads((folder / "claude_desktop_config.json").read_text())["mcpServers"]


def test_claude_code_makes_its_own_change(home, monkeypatch):
    lines = []
    monkeypatch.setattr(connect.shutil, "which", lambda name: "claude")
    monkeypatch.setattr(connect, "_run", lambda line, must_work=True: lines.append(line[1:]))
    assert "OK  Claude Code" in connect.connect_all(connect.find_apps())
    assert lines == [["mcp", "remove", "--scope", "user", "forza-decals"],
                     ["mcp", "add", "--scope", "user", "forza-decals", "--", sys.executable,
                      str(config.ROOT / "mcp_server.py")]]


def test_connect_command(home, run):
    settings(home / ".cursor/mcp.json")
    assert run("connect") == (0, {"connected": ["Cursor"]})
    assert run("connect", "--remove") == (0, {"removed": ["Cursor"]})
    assert "http://127.0.0.1:8765/mcp" in connect.by_hand()


# --- setup check -------------------------------------------------------------------------------

def test_everything_is_fine(studio):
    results = doctor.check(studio)
    text = doctor.report(results)
    assert all(fine is not False for fine, _ in results), text
    assert "OK  Test build on" in text and "--  No image service is set up" in text


def test_only_vulkan_works(studio, fitter):
    fitter("refuse")
    assert "switch to Vulkan by themselves" in doctor.report(doctor.check(studio))


def test_no_working_graphics_card(studio, fitter):
    fitter("refuse", "refuse")
    text = doctor.report(doctor.check(studio))
    assert "FIX The shape fitter cannot use the graphics card" in text and text.count("no OpenCL device") == 2


def test_a_changed_fitter_is_refused(studio, monkeypatch, tmp_path):
    monkeypatch.delenv("FITTER_EXE")
    monkeypatch.setattr(fitter_module, "TOOLS_DIR", tmp_path)
    assert "FIX Shape fitter not found" in doctor.report(doctor.check(studio))
    (tmp_path / fitter_module.EXE_NAME).write_bytes(b"something else")
    assert "damaged or was changed" in doctor.report(doctor.check(studio))


# --- settings and files --------------------------------------------------------------------------

def test_env_file(tmp_path, monkeypatch):
    path = tmp_path / ".env"
    path.write_text("# notes\nFITTER_SAMPLES = 5000\nOPENAI_API_KEY=\nIMAGE_PROVIDER='sdwebui'\n", encoding="utf-8-sig")
    monkeypatch.setenv("IMAGE_PROVIDER", "openai")
    monkeypatch.setattr(os, "environ", dict(os.environ))
    config.load_env(path)
    assert os.environ["FITTER_SAMPLES"] == "5000" and "OPENAI_API_KEY" not in os.environ
    assert os.environ["IMAGE_PROVIDER"] == "openai"  # what is already set wins
    config.save_env("OPENAI_API_KEY", "k2", path)
    assert os.environ["OPENAI_API_KEY"] == "k2"
    assert path.read_text().splitlines() == ["# notes", "FITTER_SAMPLES = 5000", "IMAGE_PROVIDER='sdwebui'",
                                             "OPENAI_API_KEY=k2"]


def test_a_lock_dies_with_its_program(tmp_path):
    path = tmp_path / "lock"
    code = (f"import sys, time; sys.path.insert(0, {str(config.ROOT)!r})\n"
            f"from decal_ai.files import FileLock\nlock = FileLock({str(path)!r}); print(lock.take(), flush=True)\n"
            "time.sleep(60)")
    with subprocess.Popen([sys.executable, "-c", code], stdout=subprocess.PIPE, text=True) as other:
        assert other.stdout.readline().strip() == "True"
        assert files.is_held(path) and not files.FileLock(path).take()
        other.kill()
        other.wait()
    for _ in range(50):
        if not files.is_held(path):
            break
        time.sleep(0.1)
    assert not files.is_held(path)


def test_reading_json_that_is_not_there_or_broken(tmp_path):
    assert files.read_json(tmp_path / "none.json", 5) == 5
    (tmp_path / "half.json").write_text('{"a": ')
    assert files.read_json(tmp_path / "half.json") is None
    files.write_json(tmp_path / "half.json", {"ä": 1})
    assert files.read_json(tmp_path / "half.json") == {"ä": 1}
    assert [p.name for p in tmp_path.iterdir()] == ["half.json"]
