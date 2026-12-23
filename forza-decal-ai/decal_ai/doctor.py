"""Checks everything a build needs and says in plain words what to fix."""
import importlib.util
import os
import re
import struct
import sys
import tempfile
import time
from pathlib import Path

from PIL import Image, ImageDraw

from . import fitter, providers
from .errors import DecalError
from .fitter import Effort


def check(studio, gpu=True):
    """Returns a list of (fine, text). fine is None for things that are optional."""
    return [_python(), _packages(), *_fitter(gpu), _folder(studio), _images()]


def report(results):
    marks = {True: "OK  ", False: "FIX ", None: "--  "}
    return "\n".join(marks[fine] + text for fine, text in results)


def _python():
    version = ".".join(map(str, sys.version_info[:3]))
    if sys.version_info < (3, 11):
        return False, f"Python {version} is too old. Install Python 3.11 or newer from python.org, then run setup.bat."
    if struct.calcsize("P") != 8:
        return False, "This is a 32-bit Python. Install the 64-bit version from python.org, then run setup.bat."
    return True, f"Python {version}"


def _packages():
    missing = [name for name in ("numpy", "PIL", "mcp", "resvg_py") if importlib.util.find_spec(name) is None]
    if missing:
        return False, f"Missing Python packages: {', '.join(missing)}. Run setup.bat."
    return True, "Python packages"


def _fitter(gpu):
    try:
        path = fitter.find_fitter()
    except DecalError as exc:
        return [(False, str(exc))]
    own = "your own copy, not checked" if os.environ.get("FITTER_EXE") else None
    if not own and not fitter.is_genuine(path):
        return [(False, f"The shape fitter {path} is damaged or was changed. Delete it and run setup.bat.")]
    results = [(True, f"Shape fitter ({own or 'checksum matches'})")]
    if gpu:
        results.append(_graphics())
    return results


def _graphics():
    """Really fit a few layers, first with OpenCL and then with Vulkan."""
    problems = []
    for backend in ("opencl", "vulkan"):
        device, began = [], time.monotonic()

        def listen(line):
            if found := re.search(r'Selected device "([^"]+)"', line):
                device.append(found[1].strip())

        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
            art = Image.new("RGBA", (200, 200))
            ImageDraw.Draw(art).ellipse((20, 40, 180, 160), fill="#d62828")
            art.save(Path(folder) / "art.png")
            try:
                fitter.fit(Path(folder) / "art.png", folder, 4, Effort(2000, 1000, backend), seed=1, said=listen)
            except DecalError as exc:
                problems.append(f"{backend}: {exc}")
                continue
        name = device[0] if device else "graphics card"
        note = "" if backend == "opencl" else " OpenCL does not work here; builds switch to Vulkan by themselves."
        return True, f"Test build on {name} in {time.monotonic() - began:.0f} s.{note}"
    return False, "The shape fitter cannot use the graphics card. Update its drivers.\n" + "\n".join(problems)


def _folder(studio):
    try:
        studio.folder.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryFile(dir=studio.folder):
            pass
    except OSError as exc:
        return False, f"Cannot write to {studio.folder}: {exc.strerror or exc}. Move the app to a folder you own."
    return True, f"Decals are kept in {studio.folder}"


def _images():
    try:
        name, service = providers.choose()
        ready = service.ready()
    except DecalError as exc:
        return None, str(exc)
    if not ready:
        return None, f"The image service '{name}' is not set up or not running."
    return True, f"Image service: {name}"
