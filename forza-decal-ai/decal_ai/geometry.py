"""Read, edit and draw forza-painter layer JSON.

Format: {"shapes": [background, layer, ...]}. The background is
{"type": 1, "data": [0, 0, width, height], "color": [r, g, b, 0]}. Every layer
is a rotated ellipse, {"type": 16, "data": [cx, cy, rx, ry, degrees], "color":
[r, g, b, a]}, with y pointing down and later layers on top.
"""
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image

from .errors import DecalError
from .fitter import MAX_LAYERS, RESERVED_LAYERS

ELLIPSE = 16


def load(path):
    try:
        shapes = json.loads(Path(path).read_text(encoding="utf-8"))["shapes"]
        background, layers = shapes[0], shapes[1:]
        x, y, width, height = background["data"]
        valid = background["type"] == 1 and x == y == 0 and width > 0 and height > 0
        valid = valid and all(
            s["type"] == ELLIPSE and len(s["data"]) == 5 and len(s["color"]) == 4 for s in layers
        )
    except (OSError, ValueError, KeyError, IndexError, TypeError) as exc:
        raise DecalError(f"{path} is not a readable layer JSON.") from exc
    if not valid:
        raise DecalError(f"{path} is not a fitter-generated ellipse JSON; only those can be edited here.")
    return {"shapes": shapes}


def save(geometry, path):
    count = layer_count(geometry)
    if count > MAX_LAYERS:
        raise DecalError(f"{count} layers is over the {MAX_LAYERS} that fit in a 3000-layer template.")
    Path(path).write_text(json.dumps(geometry), encoding="utf-8")


def size(geometry):
    width, height = geometry["shapes"][0]["data"][2:]
    return width, height


def layer_count(geometry):
    return sum(1 for s in geometry["shapes"][1:] if s["color"][3] > 0)


def template_layers_needed(geometry):
    return layer_count(geometry) + RESERVED_LAYERS + (geometry["shapes"][0]["color"][3] > 0)


def _map_layers(geometry, change):
    background, *layers = geometry["shapes"]
    return {"shapes": [background] + [{**s, **change(s)} for s in layers]}


def transform(geometry, scale=1.0, rotate=0.0, dx=0.0, dy=0.0, flip=False):
    """Mirror, scale and rotate (clockwise) about the canvas center, then move."""
    if scale <= 0:
        raise DecalError("Scale must be above 0.")
    width, height = size(geometry)
    mid_x, mid_y = width / 2, height / 2
    cos, sin = math.cos(math.radians(rotate)), math.sin(math.radians(rotate))

    def change(shape):
        x, y, rx, ry, angle = shape["data"]
        x, y = (x - mid_x) * scale, (y - mid_y) * scale
        if flip:
            x, angle = -x, -angle
        return {
            "data": [
                round(x * cos - y * sin + mid_x + dx, 2),
                round(x * sin + y * cos + mid_y + dy, 2),
                rx * scale,
                ry * scale,
                round((angle + rotate) % 360, 2),
            ]
        }

    return _map_layers(geometry, change)


def _half_extent(rx, ry, angle):
    cos, sin = math.cos(math.radians(angle)), math.sin(math.radians(angle))
    return math.hypot(rx * cos, ry * sin), math.hypot(rx * sin, ry * cos)


def grow_canvas(geometry):
    """Enlarge the canvas to hold every layer; the importer masks off the rest."""
    width, height = size(geometry)
    left, top, right, bottom = 0, 0, width, height
    for shape in geometry["shapes"][1:]:
        x, y, rx, ry, angle = shape["data"]
        half_w, half_h = _half_extent(rx, ry, angle)
        left, right = min(left, x - half_w), max(right, x + half_w)
        top, bottom = min(top, y - half_h), max(bottom, y + half_h)
    left, top = math.floor(left), math.floor(top)
    background, *layers = geometry["shapes"]
    background = {**background, "data": [0, 0, math.ceil(right) - left, math.ceil(bottom) - top]}
    moved = [{**s, "data": [s["data"][0] - left, s["data"][1] - top, *s["data"][2:]]} for s in layers]
    return {"shapes": [background] + moved}


def parse_hex(text):
    digits = text.strip().lstrip("#")
    try:
        if len(digits) != 6:
            raise ValueError
        return tuple(bytes.fromhex(digits))
    except ValueError:
        raise DecalError(f"'{text}' is not a color like #00ffcc.") from None


def recolor(geometry, old, new, tolerance=60):
    """Shift layers near `old` toward `new`, keeping their shading differences."""
    old, new = np.array(parse_hex(old)), np.array(parse_hex(new))
    changed = 0

    def change(shape):
        nonlocal changed
        rgb = np.array(shape["color"][:3])
        if np.linalg.norm(rgb - old) > tolerance:
            return {}
        changed += 1
        return {"color": [int(v) for v in np.clip(rgb + new - old, 0, 255)] + [shape["color"][3]]}

    result = _map_layers(geometry, change)
    if not changed:
        raise DecalError("No layer is close to that color. Check 'info' for the colors in use, or raise --tolerance.")
    return result, changed


def merge(base, overlay, scale=1.0, x=None, y=None):
    """Put overlay on top of base, centered at x, y (default: center of base)."""
    base_w, base_h = size(base)
    over_w, over_h = size(overlay)
    x = base_w / 2 if x is None else x
    y = base_h / 2 if y is None else y
    placed = transform(overlay, scale=scale, dx=x - over_w / 2, dy=y - over_h / 2)
    return {"shapes": base["shapes"] + placed["shapes"][1:]}


def palette(geometry, count=8):
    """Most visible colors as (hex, share of the drawn area)."""
    pixels = np.asarray(render(geometry, 256))
    solid = pixels[pixels[..., 3] >= 128][:, :3]
    if not len(solid):
        return []
    strip = Image.fromarray(solid[None].copy()).quantize(count, Image.Quantize.MEDIANCUT)
    colors = strip.getpalette()
    shares = sorted(strip.getcolors(), reverse=True)
    return [("#%02x%02x%02x" % tuple(colors[i * 3 : i * 3 + 3]), n / len(solid)) for n, i in shares]


def render(geometry, max_side=1000, supersample=2):
    """Draw the layers on a transparent canvas, blending as the fitter does."""
    width, height = size(geometry)
    scale = max_side / max(width, height) * supersample
    out_w, out_h = max(1, round(width * scale)), max(1, round(height * scale))
    canvas = np.zeros((out_h, out_w, 4), np.float32)  # premultiplied
    fill = geometry["shapes"][0]["color"]
    if fill[3] > 0:
        canvas[:] = [*(c / 255 for c in fill[:3]), 1]

    for shape in geometry["shapes"][1:]:
        cx, cy, rx, ry, angle = shape["data"]
        cx, cy, rx, ry = cx * scale, cy * scale, max(rx * scale, 0.5), max(ry * scale, 0.5)
        cos, sin = math.cos(math.radians(angle)), math.sin(math.radians(angle))
        half_w, half_h = _half_extent(rx, ry, angle)
        x0, x1 = max(0, math.floor(cx - half_w)), min(out_w, math.ceil(cx + half_w) + 1)
        y0, y1 = max(0, math.floor(cy - half_h)), min(out_h, math.ceil(cy + half_h) + 1)
        if x0 >= x1 or y0 >= y1:
            continue
        xs = np.arange(x0, x1) + 0.5 - cx
        ys = (np.arange(y0, y1) + 0.5 - cy)[:, None]
        inside = ((xs * cos + ys * sin) / rx) ** 2 + ((ys * cos - xs * sin) / ry) ** 2 <= 1
        *rgb, alpha = (c / 255 for c in shape["color"])
        source = np.array([*(c * alpha for c in rgb), alpha], np.float32)
        region = canvas[y0:y1, x0:x1]
        region[inside] = region[inside] * (1 - alpha) + source

    alpha = canvas[..., 3:]
    canvas[..., :3] = np.divide(canvas[..., :3], alpha, out=np.zeros_like(canvas[..., :3]), where=alpha > 0)
    image = Image.fromarray((np.clip(canvas, 0, 1) * 255 + 0.5).astype(np.uint8))
    return image.resize((max(1, out_w // supersample), max(1, out_h // supersample)), Image.Resampling.BOX)
