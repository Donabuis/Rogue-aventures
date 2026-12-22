import base64
import io
import json
import os
import sys
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import numpy as np
import pytest
from PIL import Image, ImageDraw, ImageFilter

from decal_ai import cleanup, cli, fitter, geometry, pipeline, providers
from decal_ai.errors import DecalError


def png(image):
    buffer = io.BytesIO()
    image.save(buffer, "PNG")
    return buffer.getvalue()


def design():
    return {"shapes": [
        {"type": 1, "data": [0, 0, 200, 100], "color": [9, 9, 9, 0], "score": 0},
        {"type": 16, "data": [60, 40, 40, 10, 30], "color": [200, 30, 40, 255], "score": 0},
        {"type": 16, "data": [140, 60, 15, 25, 70], "color": [20, 40, 220, 160], "score": 0},
    ]}


# --- cleanup ---------------------------------------------------------------

def test_plain_background_is_removed_but_enclosed_white_survives():
    image = Image.new("RGB", (400, 400), "white")
    draw = ImageDraw.Draw(image)
    draw.ellipse((100, 100, 300, 300), fill="black")
    draw.ellipse((160, 160, 240, 240), fill="white")
    art = np.asarray(cleanup.prepare(image))
    middle = art.shape[0] // 2
    # The disc covers pi/4 of its bounding box; a leftover background would fill it.
    assert (art[..., 3] == 255).sum() == pytest.approx(np.pi * 100**2, rel=0.03)
    assert tuple(art[middle, middle]) == (255, 255, 255, 255)


def test_alpha_is_hard_even_after_downscaling_soft_art():
    alpha = Image.new("L", (2000, 1200))
    ImageDraw.Draw(alpha).ellipse((300, 200, 1700, 1000), fill=255)
    image = Image.new("RGBA", alpha.size, "red")
    image.putalpha(alpha.filter(ImageFilter.GaussianBlur(20)))
    art = cleanup.prepare(image, max_side=600)
    pixels = np.asarray(art)
    assert max(art.size) <= 600  # the fitter must not resample it again
    assert set(np.unique(pixels[..., 3])) == {0, 255}
    solid = pixels[pixels[..., 3] == 255]
    assert (solid[:, 0] >= 250).all() and (solid[:, 1:3] <= 5).all()  # no dark halo


def test_busy_background_is_refused_unless_kept():
    noise = Image.fromarray(np.random.default_rng(0).integers(0, 255, (100, 100, 3), np.uint8))
    with pytest.raises(DecalError, match="not one plain color"):
        cleanup.prepare(noise)
    assert cleanup.prepare(noise, keep_background=True).getextrema()[3] == (255, 255)


def test_empty_image_is_refused():
    with pytest.raises(DecalError, match="Nothing is left"):
        cleanup.prepare(Image.new("RGB", (50, 50), "white"))


# --- geometry --------------------------------------------------------------

def difference(a, b):
    return np.abs(np.asarray(a).astype(int) - np.asarray(b).astype(int)).mean()


def test_flip_matches_a_mirrored_picture():
    flipped = geometry.render(geometry.transform(design(), flip=True), 400)
    expected = geometry.render(design(), 400).transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    assert difference(flipped, expected) < 0.5


def test_rotation_is_clockwise():
    turned = geometry.render(geometry.transform(design(), rotate=25), 400)
    expected = geometry.render(design(), 400).rotate(-25)
    assert difference(turned, expected) < 1.5


def test_recolor_changes_only_near_colors_and_reports_no_match():
    changed, count = geometry.recolor(design(), "#c81e28", "#00ff00", 20)
    assert count == 1
    assert changed["shapes"][1]["color"] == [0, 255, 0, 255]
    assert changed["shapes"][2] == design()["shapes"][2]
    with pytest.raises(DecalError):
        geometry.recolor(design(), "#ffff00", "#00ff00", 20)


def test_merge_centers_the_overlay_and_keeps_order():
    merged = geometry.merge(design(), design(), scale=0.5, x=100, y=50)
    assert geometry.layer_count(merged) == 4
    assert merged["shapes"][3]["data"][:4] == [80, 45, 20, 5]


def test_canvas_grows_so_nothing_is_cut_off():
    turned = geometry.transform(design(), rotate=90, scale=1.5)
    grown = geometry.grow_canvas(turned)
    width, height = geometry.size(grown)
    assert height > 100
    # Layers drawn on a far larger canvas cover the same area: nothing was lost.
    roomy = json.loads(json.dumps(turned))
    roomy["shapes"][0]["data"] = [0, 0, 1000, 1000]
    for shape in roomy["shapes"][1:]:
        shape["data"][0] += 400
        shape["data"][1] += 400
    area = lambda g, side: (np.asarray(geometry.render(g, side))[..., 3] > 127).sum()
    assert area(grown, max(width, height)) == pytest.approx(area(roomy, 1000), rel=0.01)
    assert geometry.size(geometry.grow_canvas(design())) == (200, 100)


def test_layer_limit(tmp_path):
    big = design()
    big["shapes"] += [big["shapes"][1]] * fitter.MAX_LAYERS
    with pytest.raises(DecalError, match="over the 2996"):
        geometry.save(big, tmp_path / "big.json")
    assert geometry.template_layers_needed(design()) == 6


@pytest.mark.parametrize("content", ["", "[]", '{"shapes": []}', '{"shapes": [{"type": 2}]}'])
def test_bad_json_is_a_clear_error(tmp_path, content):
    path = tmp_path / "x.json"
    path.write_text(content)
    with pytest.raises(DecalError):
        geometry.load(path)


def test_edit_never_overwrites(tmp_path, capsys):
    path = tmp_path / "a.json"
    path.write_text(json.dumps(design()))
    assert cli.main(["edit", str(path), str(path), "--flip"]) == 1
    assert json.loads(path.read_text()) == design()


# --- providers over real HTTP ----------------------------------------------

@pytest.fixture
def server():
    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            self.server.seen.append((self.path, dict(self.headers), body))
            status, reply = self.server.reply
            self.send_response(status)
            self.end_headers()
            self.wfile.write(json.dumps(reply).encode())

        def log_message(self, *args):
            pass

    http = HTTPServer(("127.0.0.1", 0), Handler)
    http.seen = []
    threading.Thread(target=http.serve_forever, daemon=True).start()
    http.url = f"http://127.0.0.1:{http.server_port}"
    yield http
    http.shutdown()
    http.server_close()


def test_openai_request_and_reply(server, monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "k")
    monkeypatch.setenv("OPENAI_BASE_URL", server.url + "/v1")
    server.reply = 200, {"data": [{"b64_json": base64.b64encode(b"image").decode()}]}
    assert providers.openai("oni", "wide", "high") == b"image"
    path, headers, body = server.seen[0]
    assert path == "/v1/images/generations" and headers["Authorization"] == "Bearer k"
    assert body["background"] == "transparent" and body["output_format"] == "png"
    assert body["size"] == "1536x1024" and body["prompt"].startswith("oni.")


def test_service_error_message_reaches_the_user(server, monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "k")
    monkeypatch.setenv("OPENAI_BASE_URL", server.url)
    server.reply = 400, {"error": {"message": "billing limit reached"}}
    with pytest.raises(DecalError, match="HTTP 400: billing limit reached"):
        providers.openai("oni")


def test_sdwebui(server, monkeypatch):
    monkeypatch.setenv("SD_WEBUI_URL", server.url)
    server.reply = 200, {"images": [base64.b64encode(b"local").decode()]}
    assert providers.sdwebui("oni", "tall") == b"local"
    assert server.seen[0][0] == "/sdapi/v1/txt2img" and server.seen[0][2]["height"] == 1536


# --- pipeline with a stand-in fitter ---------------------------------------

FAKE_FITTER = """#!{python}
import json, sys, time
args = sys.argv
if {mode!r} == "fail":
    print("Error: no OpenCL device"); sys.exit(1)
print("[1/2] Added rotated ellipse #1", flush=True)
if {mode!r} == "hang":
    while True:
        print("tick", flush=True); time.sleep(0.05)
json.dump({design}, open(args[args.index("-output") + 1] + ".json", "w"))
print("[2/2] Added rotated ellipse #2")
"""


@pytest.fixture
def fake(tmp_path, monkeypatch):
    def install(mode="ok"):
        path = tmp_path / "fitter"
        path.write_text(FAKE_FITTER.format(python=sys.executable, mode=mode, design=design()))
        path.chmod(0o755)
        monkeypatch.setenv("FITTER_EXE", str(path))
        monkeypatch.setattr(pipeline, "OUT_DIR", tmp_path / "out")
        picture = Image.new("RGB", (100, 100), "white")
        ImageDraw.Draw(picture).rectangle((20, 20, 80, 80), fill="navy")
        monkeypatch.setitem(providers.PROVIDERS, "openai", lambda *a: png(picture))
    return install


posix = pytest.mark.skipif(os.name == "nt", reason="stand-in fitter is a shebang script")


@posix
def test_prompt_to_json(fake):
    fake()
    seen = []
    result = pipeline.make("Neon v2.0 oni!", progress=lambda *p: seen.append(p), log=lambda _: None)
    assert result.json.name == "neon-v2-0-oni.json"  # no dots: the fitter would cut the name
    assert (result.layers, result.template_layers) == (2, 6)
    assert result.preview.is_file() and seen == [(1, 2), (2, 2)]


@posix
def test_fitter_failure_shows_its_output(fake):
    fake("fail")
    with pytest.raises(DecalError, match="no OpenCL device"):
        pipeline.make("x", log=lambda _: None)


@posix
def test_stop_ends_the_fitter(fake):
    fake("hang")
    stop = threading.Event()
    with pytest.raises(DecalError, match="Stopped"):
        pipeline.make("x", log=lambda _: None, progress=lambda *_: stop.set(), stop=stop)


def test_missing_fitter_fails_before_paying_for_an_image(monkeypatch, tmp_path):
    monkeypatch.setenv("FITTER_EXE", str(tmp_path / "none"))
    monkeypatch.setitem(providers.PROVIDERS, "openai", lambda *a: pytest.fail("image was generated"))
    with pytest.raises(DecalError, match="setup.bat"):
        pipeline.make("x")


@pytest.mark.parametrize("layers", [0, 2997])
def test_layer_override_range(layers):
    with pytest.raises(DecalError):
        fitter.settings_for("best", layers)
