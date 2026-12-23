import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TOOLS_DIR = ROOT / "tools"
PORT = 8765  # for AI apps that connect through a web address


def out_dir():
    return Path(os.environ.get("DECAL_OUT_DIR") or ROOT / "out")


def load_env(path=ROOT / ".env"):
    """Read KEY=VALUE lines. Real environment variables win."""
    if not path.is_file():
        return
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        value = value.strip().strip("\"'")
        if value:
            os.environ.setdefault(key.strip(), value)


def save_env(key, value, path=ROOT / ".env"):
    """Set one line of the .env file and use the value from now on."""
    lines = path.read_text(encoding="utf-8-sig").splitlines() if path.is_file() else []
    lines = [line for line in lines if line.split("=", 1)[0].strip() != key]
    path.write_text("\n".join([*lines, f"{key}={value}"]) + "\n", encoding="utf-8")
    os.environ[key] = value
