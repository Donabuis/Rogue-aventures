import base64
import io
import json
import os
import shlex
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from decal_ai import svg
from decal_ai.studio import Studio

FAKE_FITTER = Path(__file__).with_name("fake_fitter.py")
MASK = """<svg viewBox="0 0 400 300">
<circle cx="150" cy="150" r="110" fill="#d62828" stroke="#111111" stroke-width="16"/>
<rect x="230" y="60" width="140" height="180" rx="20" fill="#fcbf49" stroke="#111111" stroke-width="16"/></svg>"""


@pytest.fixture(autouse=True)
def clean_environment(monkeypatch, tmp_path):
    """No test may see the keys, folders or limits of the person running it."""
    for name in ("OPENAI_API_KEY", "OPENAI_BASE_URL", "OPENAI_IMAGE_MODEL", "IMAGE_PROVIDER", "FITTER_SAMPLES",
                 "MAX_PAID_IMAGES_PER_DAY", "CODEX_HOME", "COPILOT_HOME", "XDG_CONFIG_HOME"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("SD_WEBUI_URL", "http://127.0.0.1:9")  # nothing listens there
    monkeypatch.setenv("DECAL_OUT_DIR", str(tmp_path / "out"))


@pytest.fixture
def fitter(monkeypatch, tmp_path):
    """Installs the stand-in fitter. Call it with the trouble to expect, one entry per run."""
    if os.name == "nt":
        start = tmp_path / "fitter.bat"
        start.write_text(f'@"{sys.executable}" "{FAKE_FITTER}" %*\n')
    else:
        start = tmp_path / "fitter"
        start.write_text(f'#!/bin/sh\nexec {shlex.quote(sys.executable)} {shlex.quote(str(FAKE_FITTER))} "$@"\n')
        start.chmod(0o755)
    monkeypatch.setenv("FITTER_EXE", str(start))
    monkeypatch.setenv("FAKE_PLAN", str(tmp_path / "plan.txt"))
    monkeypatch.setenv("FAKE_LOG", str(tmp_path / "runs.txt"))

    def plan(*trouble):
        (tmp_path / "plan.txt").write_text("\n".join(trouble))

    plan.runs = lambda: [json.loads(line) for line in (tmp_path / "runs.txt").read_text().splitlines()]
    return plan


@pytest.fixture
def studio(fitter, tmp_path):
    studio = Studio(tmp_path / "out")
    studio.said = []
    studio.log = studio.said.append
    yield studio
    studio.close()


class Service(ThreadingHTTPServer):
    """A pretend image service. `answers` holds pictures, functions of the request, or (status, body)."""

    def __init__(self):
        super().__init__(("127.0.0.1", 0), Handler)
        self.answers, self.requests = [], []

    @property
    def prompts(self):
        return [body["prompt"] for _, _, body in self.requests]


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.server.requests.append((self.path, dict(self.headers), body))
        answer = self.server.answers.pop(0)
        if callable(answer):
            answer = answer(body)
        if isinstance(answer, Image.Image):
            data = base64.b64encode(png(answer)).decode()
            answer = 200, {"images": [data]} if "sdapi" in self.path else {"data": [{"b64_json": data}]}
        self.send_response(answer[0])
        self.end_headers()
        self.wfile.write(json.dumps(answer[1]).encode())

    def log_message(self, *args):
        pass


@pytest.fixture
def service(monkeypatch):
    service = Service()
    threading.Thread(target=service.serve_forever, daemon=True).start()
    service.url = f"http://127.0.0.1:{service.server_port}"
    monkeypatch.setenv("OPENAI_API_KEY", "k")
    monkeypatch.setenv("OPENAI_BASE_URL", service.url + "/v1")
    yield service
    service.shutdown()
    service.server_close()


def png(image):
    buffer = io.BytesIO()
    image.save(buffer, "PNG")
    return buffer.getvalue()


def sent_picture(body):
    """The picture that came along with an edit request."""
    return Image.open(io.BytesIO(base64.b64decode(body["images"][0]["image_url"].partition(",")[2]))).convert("RGBA")


def drawing(text=MASK, size=1024, background="white"):
    """A picture as an image service would send it: a drawing in the middle of a plain square."""
    art = svg.draw(text, round(size * 0.55))
    picture = Image.new("RGBA", (size, size), background)
    picture.alpha_composite(art, ((size - art.width) // 2, (size - art.height) // 2))
    return picture


def painted_by_ai(image, noise=6, shift=(1.3, -0.8)):
    """The same picture as image models return it: a little noisy, blurred and moved."""
    pixels = np.asarray(image.convert("RGBA")).astype(int).copy()
    pixels[..., :3] += np.random.default_rng(1).integers(-noise, noise + 1, pixels[..., :3].shape)
    noisy = Image.fromarray(pixels.clip(0, 255).astype(np.uint8))
    moved = noisy.transform(image.size, Image.Transform.AFFINE, (1, 0, shift[0], 0, 1, shift[1]),
                            Image.Resampling.BILINEAR)
    result = Image.new("RGBA", image.size, image.getpixel((0, 0)))
    result.alpha_composite(moved)
    return result
