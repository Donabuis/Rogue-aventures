"""Safe file handling when several programs use the same folder at once."""
import json
import os
import threading
import time
import uuid
from pathlib import Path


class FileLock:
    """Held by one program at a time. The system frees it if that program dies."""

    def __init__(self, path):
        self.path = Path(path)
        self.file = None

    def take(self):
        """Take the lock if it is free; say whether it worked."""
        self.path.parent.mkdir(parents=True, exist_ok=True)
        file = open(self.path, "a+b")
        try:
            if os.name == "nt":
                import msvcrt

                file.seek(0)
                msvcrt.locking(file.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl

                fcntl.flock(file, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            file.close()
            return False
        self.file = file
        return True

    def free(self):
        file, self.file = self.file, None
        if file is None:
            return
        if os.name == "nt":
            import msvcrt

            file.seek(0)
            msvcrt.locking(file.fileno(), msvcrt.LK_UNLCK, 1)
        file.close()

    def __enter__(self):
        while not self.take():
            time.sleep(0.05)
        return self

    def __exit__(self, *_):
        self.free()


class SharedLock:
    """Guards a folder against other programs and other threads. One thread may nest it."""

    def __init__(self, path):
        self.threads, self.programs, self.depth = threading.RLock(), FileLock(path), 0

    def __enter__(self):
        self.threads.acquire()
        if self.depth == 0:
            self.programs.__enter__()
        self.depth += 1

    def __exit__(self, *_):
        self.depth -= 1
        if self.depth == 0:
            self.programs.free()
        self.threads.release()


def is_held(path):
    if not Path(path).exists():
        return False
    lock = FileLock(path)
    try:
        if not lock.take():
            return True
    except OSError:  # Windows: it is being deleted right now
        return False
    lock.free()
    return False


def write(path, data):
    """Replace a file in one step: readers see the old or the new one, never half of it."""
    path = Path(path)
    temporary = path.with_name(f".{path.name}.{uuid.uuid4().hex}")
    temporary.write_bytes(data if isinstance(data, bytes) else data.encode())
    for attempt in range(40):
        try:
            os.replace(temporary, path)
            return
        except PermissionError:  # Windows: a reader or virus scanner has it open right now
            if attempt == 39:
                temporary.unlink(missing_ok=True)
                raise
            time.sleep(0.05)


def remove(path):
    """Delete a file if it is there. Windows refuses while another program has it open."""
    for _ in range(10):
        try:
            Path(path).unlink(missing_ok=True)
            return
        except PermissionError:
            time.sleep(0.05)


def write_json(path, value):
    write(path, json.dumps(value, indent=1, ensure_ascii=False))


def read_json(path, default=None):
    for _ in range(20):
        try:
            return json.loads(Path(path).read_text(encoding="utf-8"))
        except FileNotFoundError:
            return default
        except PermissionError:
            time.sleep(0.05)
        except ValueError:
            return default
    return default
