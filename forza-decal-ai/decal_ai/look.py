"""Pictures and text that show a decal to people and to AIs, including AIs that cannot see."""
import io

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from . import geometry
from .errors import DecalError
from .fitter import MAX_LAYERS
from .studio import UNITS, canvas_units, colors_of, pixels_of

SIDE = 1000            # pictures are this long, so on a full view one pixel is one canvas unit
BACKDROP = 128, 128, 128  # mid-gray shows both white and black parts of a design
LOW = 88.0             # a finished build below this match looks rough
LOW_ADVICE = "That match is low, so it will look rough. Use fewer and larger shapes in the artwork, or more detail."
LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"


def summary(studio, decal):
    """Everything worth knowing about the current version, as plain data."""
    flat, status = decal.art(), studio.status(decal)
    if "worst_area" in status:
        unit = max(flat.image.size) / UNITS
        status["worst_area"] = [round(v / unit) for v in status["worst_area"]]
    ready = studio.ready_file(decal)
    return {
        "decal": decal.id,
        "version": decal.number,
        "what": decal.version["what"],
        "from_version": decal.version["from"],
        "canvas": list(canvas_units(flat.image.size)),
        "colors": {color: round(share, 3) for color, share in colors_of(flat)},
        "notes": decal.version["notes"],
        "layers": status,
        "art_file": str(decal.path("art.png")),
        "import_file": str(ready) if ready else None,
    }


def describe(facts):
    """The summary as text, with what to do next."""
    layers = facts["layers"]
    colors = [f"{color} {share:.0%}" for color, share in facts["colors"].items()]
    more = f" and {len(colors) - 12} more" if len(colors) > 12 else ""
    came = f", from version {facts['from_version']}" if facts["from_version"] else ""
    lines = [
        f"Decal: {facts['decal']}, version {facts['version']}{came}: {facts['what']}",
        f"Canvas: {facts['canvas'][0]} x {facts['canvas'][1]} units, 0,0 at the top left",
        f"Colors: {', '.join(colors[:12])}{more}",
        *(f"Note: {note}" for note in facts["notes"]),
    ]
    if layers["state"] == "building":
        lines.append(f"Layers: building, {progress(layers)}. {layers.get('message', '')}".rstrip())
    elif layers["state"] == "built":
        lines.append(f"Layers: {layers['layers']}, {layers['match']:.1f}% match with the artwork, weakest in the area "
                     f"{layers['worst_area']}. Needs a template of {layers['template_layers']} or more layers.")
        if layers["match"] < LOW:
            lines.append(LOW_ADVICE)
        if layers["ended_early"]:
            lines.append(f"The build ended early: {layers['ended_early']} Building again continues from here.")
    else:
        lines.append("Layers: not built yet" + (f". The last try failed: {layers['error']}" if "error" in layers else ""))
    if facts["import_file"]:
        lines.append(f"Ready to import: {facts['import_file']}")
    elif layers["state"] == "built":
        lines.append("Not offered for import, because the match is too low for an unfinished build.")
    return "\n".join(lines)


def progress(status):
    """How far a running build is. The match is unknown until its first round is done."""
    match = f", {status['match']:.1f}% match so far" if status.get("match") else ""
    return f"{status.get('layers', 0)} of at most {status.get('limit', MAX_LAYERS)} layers{match}"


def picture(decal, show="best", area=None, grid=False, side=SIDE):
    """Draw the art, the layers, or both side by side, whole or zoomed in on an area in canvas units."""
    if show == "best":
        show = "layers" if decal.version["built"] else "art"
    if show not in ("art", "layers", "compare"):
        raise DecalError("Choose art, layers or compare.")
    layers = decal.layers() if show != "art" else None
    if show != "art" and not layers:
        raise DecalError("There are no finished layers yet. Look at the art, or build the layers first. "
                         "If a build is running, wait until it ends.")
    art = Image.open(decal.path("art.png")).convert("RGBA")
    box = pixels_of(area, art.size) if area else (0, 0, *art.size)
    panels = [_draw(art, layers if kind == "layers" else None, box, side)
              for kind in (("art", "layers") if show == "compare" else (show,))]
    if grid:
        unit = max(art.size) / UNITS
        for panel in panels:
            _grid(panel, [v / unit for v in box])
    if len(panels) == 1:
        return panels[0]
    gap, across = 16, panels[0].width >= panels[0].height * 1.6  # wide designs go below each other
    size = (panels[0].width, 2 * panels[0].height + gap) if across else (2 * panels[0].width + gap, panels[0].height)
    both = Image.new("RGB", size, "white")
    both.paste(panels[0], (0, 0))
    both.paste(panels[1], (0, panels[0].height + gap) if across else (panels[0].width + gap, 0))
    return both


def _draw(art, layers, box, side):
    width, height = box[2] - box[0], box[3] - box[1]
    size = tuple(max(1, round(v * side / max(width, height))) for v in (width, height))
    if layers:
        image = geometry.render(geometry.window(layers, box), side)
    else:
        image = art.crop(box)
    if image.size != size:
        image = image.resize(size, Image.Resampling.LANCZOS)
    panel = Image.new("RGB", size, BACKDROP)
    panel.paste(image, mask=image.getchannel("A"))
    return panel


def _grid(panel, box):
    """Lines with their coordinates, so that places in the picture can be named exactly."""
    left, top, right, bottom = box
    scale = panel.width / (right - left)
    step = next(s for s in (5, 10, 20, 50, 100, 200) if max(right - left, bottom - top) / s <= 11)
    overlay = Image.new("RGBA", panel.size)
    draw, font = ImageDraw.Draw(overlay), ImageFont.load_default(max(11, panel.width // 60))
    for vertical, start, end in ((True, left, right), (False, top, bottom)):
        for value in range(int(np.ceil(start / step)) * step, int(end) + 1, step):
            at = (value - start) * scale
            line = (at, 0, at, panel.height) if vertical else (0, at, panel.width, at)
            draw.line(line, (255, 255, 255, 110), 3)
            draw.line(line, (0, 0, 0, 150), 1)
            place = (at + 3, 2) if vertical else (2, at + 2)
            draw.text(place, str(value), (255, 255, 255, 255), font, stroke_width=2, stroke_fill=(0, 0, 0, 255))
    panel.paste(overlay, mask=overlay)


def letter_map(decal, area=None, columns=60):
    """The art as rows of letters, one per color. A dot is empty."""
    flat = decal.art()
    size = flat.image.size
    box = pixels_of(area, size) if area else (0, 0, *size)
    labels = flat.labels[box[1]:box[3], box[0]:box[2]]
    order = sorted(range(len(flat.palette)), key=lambda i: -(labels == i).sum())
    names = {index: letter for index, letter in zip(order, LETTERS)}
    unit = max(flat.image.size) / UNITS
    rows = max(4, round(columns * labels.shape[0] / labels.shape[1] / 2))  # letters are twice as high as wide
    lines = []
    for row in range(rows):
        line = ""
        for column in range(columns):
            cell = labels[labels.shape[0] * row // rows:max(1, labels.shape[0] * (row + 1) // rows),
                          labels.shape[1] * column // columns:max(1, labels.shape[1] * (column + 1) // columns)]
            most = int(np.bincount(cell.ravel() + 1).argmax()) - 1 if cell.size else -1
            line += "." if most < 0 else names.get(most, "?")
        lines.append(f"{round((box[1] + labels.shape[0] * (row + 0.5) / rows) / unit):4d} {line}")
    used = set("".join(lines))
    legend = ", ".join("%s=#%02x%02x%02x" % (names[i], *flat.palette[i]) for i in order if names.get(i) in used)
    across = f"x from {round(box[0] / unit)} to {round(box[2] / unit)}, y in front of each row"
    return f"{across}\n" + "\n".join(lines) + f"\n{legend}"


def as_jpeg(image):
    buffer = io.BytesIO()
    image.save(buffer, "JPEG", quality=88)
    return buffer.getvalue()
