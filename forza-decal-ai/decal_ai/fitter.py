"""Runs the GPU shape fitter shipped with forza-painter-fh6."""
import hashlib
import os
import re
import subprocess
import urllib.request
from pathlib import Path

from .config import TOOLS_DIR
from .errors import DecalError

EXE_NAME = "forza-painter-geometrize-go.exe"
# Pinned to the commit this app was written against (forza-painter-fh6 v1.9.7).
EXE_URL = (
    "https://raw.githubusercontent.com/bvzrays/forza-painter-fh6/"
    "75cb365c2021ee8cd332b44757cd696234448a83/bin/" + EXE_NAME
)
EXE_SHA256 = "fe9ca1494f8e096164ed45fe5bb3faa3e64fa55ec1ec2598c4bd272d43d46d18"

TEMPLATE_MAX = 3000
RESERVED_LAYERS = 4  # boundary masks the FH6 importer appends
MAX_LAYERS = TEMPLATE_MAX - RESERVED_LAYERS

# Same numbers as forza-painter-fh6's bundled presets, except "test".
PRESETS = {
    "test": dict(stopAt=150, randomSamples=5000, mutatedSamples=1000, maxResolution=600),
    "fast": dict(stopAt=1000, randomSamples=60000, mutatedSamples=3000, maxResolution=1200),
    "balanced": dict(stopAt=1800, randomSamples=120000, mutatedSamples=5000, maxResolution=1400),
    "slow": dict(stopAt=2500, randomSamples=220000, mutatedSamples=8000, maxResolution=2000),
    "best": dict(stopAt=MAX_LAYERS, randomSamples=350000, mutatedSamples=10000, maxResolution=2400),
}

_PROGRESS = re.compile(r"\[(\d+)/(\d+)\] Added")


def settings_for(preset, layers=None):
    settings = dict(PRESETS[preset])
    if layers is not None:
        if not 1 <= layers <= MAX_LAYERS:
            raise DecalError(f"Layers must be between 1 and {MAX_LAYERS}.")
        settings["stopAt"] = layers
    return settings


def find_fitter():
    override = os.environ.get("FITTER_EXE")
    path = Path(override) if override else TOOLS_DIR / EXE_NAME
    if not path.is_file():
        raise DecalError(f"Shape fitter not found at {path}. Run setup.bat, or set FITTER_EXE in .env.")
    return path


def download_fitter():
    target = TOOLS_DIR / EXE_NAME
    if target.is_file() and hashlib.sha256(target.read_bytes()).hexdigest() == EXE_SHA256:
        return target
    try:
        with urllib.request.urlopen(EXE_URL, timeout=120) as response:
            data = response.read()
    except OSError as exc:
        raise DecalError(f"Could not download the shape fitter: {exc}") from exc
    if hashlib.sha256(data).hexdigest() != EXE_SHA256:
        raise DecalError("The downloaded shape fitter failed its checksum; nothing was saved.")
    TOOLS_DIR.mkdir(exist_ok=True)
    target.write_bytes(data)
    return target


def fit(image_path, output_base, settings, progress=lambda done, total: None, seed=None, stop=None):
    """Fit the image and return the final JSON path.

    output_base must not contain a dot in its last part: the fitter treats what
    follows as an extension and cuts it off.
    """
    output_base = Path(output_base).resolve()
    if "." in output_base.name:
        raise ValueError("output_base must not contain a dot")
    fitter = find_fitter()
    values = {
        **settings,
        "maxPreviewSize": 500,
        "previewEvery": 100,
        "saveEvery": 100,
        "saveAt": settings["stopAt"],
        "errorGridSize": 64,
        "posterizeLevels": 20,
        "forceOpaqueShapes": "false",
    }
    ini = output_base.with_name("fitter-settings.ini")
    ini.write_text("".join(f"{k} = {v}\n" for k, v in values.items()), encoding="utf-8")
    command = [str(fitter), str(Path(image_path).resolve()), "-settings", str(ini), "-output", str(output_base)]
    if seed:
        command += ["-seed", str(seed)]

    result = output_base.with_name(output_base.name + ".json")
    result.unlink(missing_ok=True)
    tail = []
    try:
        process = subprocess.Popen(
            command,
            cwd=output_base.parent,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
    except OSError as exc:
        raise DecalError(f"Could not start the shape fitter: {exc}") from exc
    try:
        with process.stdout:
            for line in process.stdout:
                tail = (tail + [line.rstrip()])[-15:]
                if stop is not None and stop.is_set():
                    raise DecalError("Stopped.")
                match = _PROGRESS.match(line)
                if match:
                    progress(int(match[1]), int(match[2]))
        code = process.wait()
    finally:
        if process.poll() is None:
            process.kill()
            process.wait()
    if code != 0 or not result.is_file():
        hint = ""
        if code & 0xFFFFFFFF == 0xC0000135:
            hint = "\nOpenCL.dll or vulkan-1.dll is missing: install current GPU drivers."
        raise DecalError(f"The shape fitter failed (exit code {code}).{hint}\n" + "\n".join(tail))
    return result
