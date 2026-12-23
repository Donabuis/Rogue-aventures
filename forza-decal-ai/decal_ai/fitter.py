"""Runs the GPU shape fitter shipped with forza-painter-fh6."""
import hashlib
import json
import os
import queue
import re
import subprocess
import threading
import time
import urllib.request
from dataclasses import dataclass
from pathlib import Path

from .config import TOOLS_DIR
from .errors import DecalError, Stopped

EXE_NAME = "forza-painter-geometrize-go.exe"
# Pinned to the commit this app was written against (forza-painter-fh6 v1.9.7).
EXE_URL = (
    "https://raw.githubusercontent.com/bvzrays/forza-painter-fh6/"
    "75cb365c2021ee8cd332b44757cd696234448a83/bin/" + EXE_NAME
)
EXE_SHA256 = "fe9ca1494f8e096164ed45fe5bb3faa3e64fa55ec1ec2598c4bd272d43d46d18"

TEMPLATE_MAX = 3000
TEMPLATE_MIN = 100   # the FH6 importer refuses smaller ones
RESERVED_LAYERS = 4  # boundary masks the FH6 importer appends
MAX_LAYERS = TEMPLATE_MAX - RESERVED_LAYERS

STALL_SECONDS = 240  # every step prints several lines; silence this long means a hung driver
EXIT_SECONDS = 5     # some drivers hang while the process shuts down, after the work is done

_ADDED = re.compile(r"\[(\d+)/\d+\] Added")
_SAVED = re.compile(r"Saved geometry checkpoint for shape count (\d+)")


class FitterFailed(DecalError):
    """The fitter crashed, hung or refused. `checkpoint` is its last good file, if any."""

    def __init__(self, message, checkpoint=None):
        super().__init__(message)
        self.checkpoint = checkpoint


@dataclass
class Effort:
    """How hard the fitter tries for each layer."""

    samples: int = 120000
    mutations: int = 5000
    backend: str = "opencl"


def find_fitter():
    override = os.environ.get("FITTER_EXE")
    path = Path(override) if override else TOOLS_DIR / EXE_NAME
    if not path.is_file():
        raise DecalError(f"Shape fitter not found at {path}. Run setup.bat, or set FITTER_EXE in .env.")
    return path


def is_genuine(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest() == EXE_SHA256


def download_fitter():
    target = TOOLS_DIR / EXE_NAME
    if target.is_file() and is_genuine(target):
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


def fit(image_path, work, total, effort=Effort(), until=None, resume=None, seed=None,
        progress=lambda done: None, stop=None, said=lambda line: None):
    """Fit layers to the image and return the path of the layer JSON.

    total is the layer count the fitter plans for (it starts coarse and gets
    finer toward the end). until ends the run early, at that many layers; resume
    is a layer JSON to continue from. work is an existing folder for its files.
    said receives every line the fitter prints.
    """
    fitter = find_fitter()
    until = min(until or total, total)
    base = Path(work).resolve() / "fit"
    for old in base.parent.glob("fit*.json"):
        old.unlink()  # start from a clean folder, so an old file can never pass for a new result
    saves = sorted({until, *range(100, until, 100)})
    settings = {
        "stopAt": total,
        "randomSamples": effort.samples,
        "mutatedSamples": effort.mutations,
        "maxResolution": 8192,  # the art already has its final size; resampling would blur its edges
        "saveAt": ",".join(map(str, saves)),
        "saveEvery": 10 * total,
        "previewEvery": 10 * total,
        "errorGridSize": 64,
        # Solid layers copy flat art with fewer errors than see-through ones, and keep edits exact.
        "forceOpaqueShapes": "true",
    }
    ini = base.with_name("fitter.ini")
    ini.write_text("".join(f"{k} = {v}\n" for k, v in settings.items()), encoding="utf-8")
    command = [str(fitter), str(Path(image_path).resolve()), "-settings", str(ini), "-output", str(base),
               "-backend", effort.backend]
    if seed:
        command += ["-seed", str(seed)]
    if resume:
        command += ["-resume", str(Path(resume).resolve())]

    final = base.with_name("fit.json")
    tail, last_saved, finished = [], None, False
    process = _start(command, base.parent)
    lines = queue.Queue()
    threading.Thread(target=_read, args=(process.stdout, lines), daemon=True).start()
    try:
        heard = time.monotonic()
        while True:
            if stop is not None and stop.is_set():
                raise Stopped(checkpoint=last_saved)
            try:
                line = lines.get(timeout=0.25)
            except queue.Empty:
                quiet = time.monotonic() - heard
                if finished and quiet > EXIT_SECONDS:
                    break
                if quiet > STALL_SECONDS:
                    raise FitterFailed(f"The shape fitter stopped responding for {STALL_SECONDS} seconds.", last_saved)
                continue
            if line is None:
                break
            heard = time.monotonic()
            tail = (tail + [line.rstrip()])[-12:]
            said(line)
            if match := _ADDED.match(line):
                progress(int(match[1]))
            elif match := _SAVED.search(line):
                last_saved = base.with_name(f"fit.{match[1]}.json")
                if int(match[1]) >= until and until < total:
                    return last_saved
            elif line.startswith("FINISHED"):
                finished = True
        if not finished:
            code = process.wait(timeout=EXIT_SECONDS)
            raise FitterFailed(_explain(code, tail), last_saved)
    finally:
        if process.poll() is None:
            process.kill()
            process.wait()
    if not _readable(final):
        raise FitterFailed("The shape fitter finished without a readable result.", last_saved)
    return final


def _start(command, folder):
    flags = 0
    if os.name == "nt":  # no console window, and the PC stays responsive
        flags = subprocess.CREATE_NO_WINDOW | subprocess.BELOW_NORMAL_PRIORITY_CLASS
    try:
        process = subprocess.Popen(
            command, cwd=folder, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            text=True, encoding="utf-8", errors="replace", creationflags=flags)
    except OSError as exc:
        raise DecalError(f"Could not start the shape fitter: {exc}") from exc
    if os.name == "nt":
        _end_with_us(process)
    return process


def _read(stream, lines):
    try:
        for line in stream:
            lines.put(line)
    except ValueError:  # closed while stopping
        pass
    lines.put(None)


def _readable(path):
    try:
        return len(json.loads(path.read_text(encoding="utf-8"))["shapes"]) > 1
    except (OSError, ValueError, KeyError, TypeError):
        return False


def _explain(code, tail):
    code &= 0xFFFFFFFF
    text = f"The shape fitter failed (exit code {code:#x})." if code > 255 else f"The shape fitter failed ({code})."
    if code == 0xC0000135:
        text += " OpenCL.dll or vulkan-1.dll is missing: install current graphics drivers."
    errors = [line for line in tail if line.startswith(("Error", "panic"))] or tail[-4:]
    return "\n".join([text, *errors])


_job = None


def _end_with_us(process):
    """Windows only: tie the fitter to this program, so it cannot keep running alone.

    If an AI app closes and takes this program down with it, the fitter would
    otherwise keep the graphics card busy with nobody left to stop it.
    """
    global _job
    import ctypes
    from ctypes import wintypes

    class Limits(ctypes.Structure):  # JOBOBJECT_EXTENDED_LIMIT_INFORMATION
        _fields_ = [
            ("PerProcessUserTimeLimit", ctypes.c_int64), ("PerJobUserTimeLimit", ctypes.c_int64),
            ("LimitFlags", wintypes.DWORD), ("MinimumWorkingSetSize", ctypes.c_size_t),
            ("MaximumWorkingSetSize", ctypes.c_size_t), ("ActiveProcessLimit", wintypes.DWORD),
            ("Affinity", ctypes.c_size_t), ("PriorityClass", wintypes.DWORD), ("SchedulingClass", wintypes.DWORD),
            ("IoCounters", ctypes.c_uint64 * 6), ("ProcessMemoryLimit", ctypes.c_size_t),
            ("JobMemoryLimit", ctypes.c_size_t), ("PeakProcessMemoryUsed", ctypes.c_size_t),
            ("PeakJobMemoryUsed", ctypes.c_size_t),
        ]

    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateJobObjectW.restype = wintypes.HANDLE
    kernel.SetInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
    kernel.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
    if _job is None:
        _job = kernel.CreateJobObjectW(None, None)
        limits = Limits(LimitFlags=0x2000)  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        kernel.SetInformationJobObject(_job, 9, ctypes.byref(limits), ctypes.sizeof(limits))
    kernel.AssignProcessToJobObject(_job, int(process._handle))
