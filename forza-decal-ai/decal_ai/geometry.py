"""Read, edit and draw forza-painter layer JSON.

Format: {"shapes": [background, layer, ...]}. The background is
{"type": 1, "data": [0, 0, width, height], "color": [r, g, b, 0]}. Every layer
is a rotated ellipse, {"type": 16, "data": [cx, cy, rx, ry, degrees], "color":
[r, g, b, a]}, with y pointing down and later layers on top.
"""
import json
import math
from collections import Counter
from pathlib import Path

import numpy as np
from PIL import Image, ImageColor

from . import files
from .errors import DecalError
from .fitter import MAX_LAYERS, RESERVED_LAYERS, TEMPLATE_MIN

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


def save(geometry, path, limit=MAX_LAYERS):
    count = layer_count(geometry)
    if limit and count > limit:
        raise DecalError(f"{count} layers is over the {limit} that fit in a 3000-layer template.")
    files.write(path, json.dumps(geometry))


def check(geometry):
    """Last look before a file is offered for import: everything must be what the importer expects."""
    width, height = size(geometry)
    count = layer_count(geometry)
    if not 0 < count <= MAX_LAYERS:
        raise DecalError(f"The finished design has {count} layers; it needs 1 to {MAX_LAYERS}.")
    for layer in geometry["shapes"][1:]:
        x, y, rx, ry, angle = layer["data"]
        if not (all(math.isfinite(v) for v in layer["data"]) and 0 < rx < 4 * width + 4 * height
                and 0 < ry < 4 * width + 4 * height and x == round(x) and y == round(y) and angle == round(angle)
                and all(isinstance(c, int) and 0 <= c <= 255 for c in layer["color"])):
            raise DecalError(f"The finished design has a broken layer ({layer['data']}); it was not handed over.")


def size(geometry):
    width, height = geometry["shapes"][0]["data"][2:]
    return width, height


def layer_count(geometry):
    return sum(1 for s in geometry["shapes"][1:] if s["color"][3] > 0)


def template_layers_needed(geometry):
    return max(TEMPLATE_MIN, layer_count(geometry) + RESERVED_LAYERS + (geometry["shapes"][0]["color"][3] > 0))


SIZE_STEP = 0.63  # the importer divides sizes by 63 and the game keeps two decimals


def settle(geometry):
    """Round every layer to what the importer and the game can hold.

    The fitter already does this. Moved, turned or scaled layers need it too, or
    the game shows something slightly different from the preview.
    """
    def size(value):
        return round(max(2, round(value / SIZE_STEP)) * SIZE_STEP, 2)

    background, *layers = geometry["shapes"]
    result = [background]
    for layer in layers:
        x, y, rx, ry, angle = layer["data"]
        result.append({**layer, "data": [round(x), round(y), size(rx), size(ry), round(angle) % 360]})
    return {"shapes": result}


def whole(geometry):
    """Every number rounded to a whole one. The fitter that ships with forza-painter cannot read others back."""
    return with_layers(geometry, [{**layer, "data": [max(1, round(v)) if place in (2, 3) else round(v)
                                                     for place, v in enumerate(layer["data"])]}
                                  for layer in geometry["shapes"][1:]])


def empty(width, height):
    return {"shapes": [{"type": 1, "data": [0, 0, width, height], "color": [0, 0, 0, 0]}]}


def place(geometry, canvas, center, scale=1.0, rotate=0.0, mirror=False):
    """Move a design onto another canvas (width, height), its middle at `center`.

    It is mirrored first, then scaled, then turned clockwise.
    """
    width, height = size(geometry)
    cos, sin = math.cos(math.radians(rotate)), math.sin(math.radians(rotate))
    result = empty(*canvas)
    for layer in geometry["shapes"][1:]:
        x, y, rx, ry, angle = layer["data"]
        x, y = (x - width / 2) * scale, (y - height / 2) * scale
        if mirror:
            x, angle = -x, -angle
        data = [x * cos - y * sin + center[0], x * sin + y * cos + center[1], rx * scale, ry * scale, angle + rotate]
        result["shapes"].append({**layer, "data": data})
    return settle(result)


def half_extent(rx, ry, angle):
    cos, sin = math.cos(math.radians(angle)), math.sin(math.radians(angle))
    return math.hypot(rx * cos, ry * sin), math.hypot(rx * sin, ry * cos)


def covered(data, width, height, smallest=1.0):
    """Rows, columns and mask of the pixels an ellipse covers, by the fitter's rule."""
    cx, cy, rx, ry, angle = data
    rx, ry = max(rx, smallest), max(ry, smallest)
    cos, sin = math.cos(math.radians(angle)), math.sin(math.radians(angle))
    half_w, half_h = half_extent(rx, ry, angle)
    x0, x1 = max(0, math.floor(cx - half_w)), min(width, math.ceil(cx + half_w) + 1)
    y0, y1 = max(0, math.floor(cy - half_h)), min(height, math.ceil(cy + half_h) + 1)
    xs = np.arange(x0, max(x0, x1), dtype=np.float32) + np.float32(0.5 - cx)
    ys = (np.arange(y0, max(y0, y1), dtype=np.float32) + np.float32(0.5 - cy))[:, None]
    inside = ((xs * cos + ys * sin) / rx) ** 2 + ((ys * cos - xs * sin) / ry) ** 2 <= 1
    return slice(y0, max(y0, y1)), slice(x0, max(x0, x1)), inside


def parse_color(text):
    """#00ffcc, #0fc, or a name such as orange."""
    try:
        return ImageColor.getrgb(str(text).strip())[:3]
    except ValueError:
        raise DecalError(f"'{text}' is not a color like #00ffcc.") from None


def is_solid(geometry):
    return all(layer["color"][3] == 255 for layer in geometry["shapes"][1:])


def with_layers(geometry, layers):
    return {"shapes": [geometry["shapes"][0], *layers]}


def reaches(layer, box):
    """Whether a layer covers anything in a box (left, top, right, bottom)."""
    left, top, right, bottom = box
    x, y, *rest = layer["data"]
    return bool(covered([x - left, y - top, *rest], right - left, bottom - top)[2].any())


def touching(geometry, box):
    """The design with only the layers that reach into a box."""
    return with_layers(geometry, [layer for layer in geometry["shapes"][1:] if reaches(layer, box)])


def window(geometry, box):
    """What the design shows inside a box, as a design of its own."""
    left, top, right, bottom = box
    shown = empty(right - left, bottom - top)
    for layer in touching(geometry, box)["shapes"][1:]:
        x, y, *rest = layer["data"]
        shown["shapes"].append({**layer, "data": [x - left, y - top, *rest]})
    return shown


def added(before, after):
    """Layers of `after` that were not in `before`. The fitter may drop hidden ones, never reorder."""
    def key(layer):
        x, y, rx, ry, angle = layer["data"]
        return round(x), round(y), round(rx / SIZE_STEP), round(ry / SIZE_STEP), round(angle) % 360

    old = Counter(map(key, before["shapes"][1:]))
    new = []
    for layer in after["shapes"][1:]:
        if old[key(layer)] > 0:
            old[key(layer)] -= 1
        else:
            new.append(layer)
    return new


def stack(below, above):
    """Two designs on the same canvas as one, the second on top."""
    return {"shapes": below["shapes"] + above["shapes"][1:]}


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
        *sizes, angle = shape["data"]
        rows, columns, inside = covered([v * scale for v in sizes] + [angle], out_w, out_h, 0.5)
        *rgb, alpha = (c / 255 for c in shape["color"])
        source = np.array([*(c * alpha for c in rgb), alpha], np.float32)
        region = canvas[rows, columns]
        region[inside] = region[inside] * (1 - alpha) + source if alpha < 1 else source

    alpha = canvas[..., 3:]
    canvas[..., :3] = np.divide(canvas[..., :3], alpha, out=np.zeros_like(canvas[..., :3]), where=alpha > 0)
    image = Image.fromarray((np.clip(canvas, 0, 1) * 255 + 0.5).astype(np.uint8))
    return image.resize((max(1, out_w // supersample), max(1, out_h // supersample)), Image.Resampling.BOX)
