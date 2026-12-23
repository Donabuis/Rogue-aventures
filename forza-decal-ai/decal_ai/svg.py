"""Draw SVG text. Any AI that can write SVG can make decals with it, free and exact."""
import io
import math
import re
import xml.etree.ElementTree as ET

from PIL import Image

from .errors import DecalError

MAX_TEXT = 1_000_000
NAMESPACE = "http://www.w3.org/2000/svg"
ET.register_namespace("", NAMESPACE)


def draw(text, side):
    """Render a whole drawing with its longest side at `side` pixels."""
    root = _parse(text)
    width, height = _size(root)
    _check_text(root, width >= height)
    image = _render(root, side, width >= height)
    corners = [image.getpixel((x, y))[3] for x in (0, image.width - 1) for y in (0, image.height - 1)]
    if min(corners) >= 128:
        return image  # it has a full background; cleanup decides what to do with it
    # Redraw with room around it, so nothing that pokes out of the frame is lost.
    root.set("overflow", "visible")
    frame = ET.Element("svg", xmlns=NAMESPACE, viewBox=f"{-width * 0.2} {-height * 0.2} {width * 1.4} {height * 1.4}")
    root.attrib.update(x="0", y="0", width=str(width), height=str(height))
    root.attrib.setdefault("viewBox", f"0 0 {width} {height}")
    frame.append(root)
    return _render(frame, round(side * 1.4), width >= height)


def overlay(text, width, height, unit):
    """Render a drawing made in canvas coordinates, `unit` pixels per coordinate step.

    The result is twice as wide and high as the canvas, which sits in its
    middle: the drawing may stick out of the canvas on every side.
    """
    root = _parse(text)
    across, down = width / unit, height / unit
    root.set("overflow", "visible")
    root.attrib.update(x="0", y="0", width=str(across), height=str(down))
    frame = ET.Element("svg", xmlns=NAMESPACE, width=str(2 * width), height=str(2 * height),
                       viewBox=f"{-across / 2} {-down / 2} {2 * across} {2 * down}")
    frame.append(root)
    _check_text(frame, width >= height)
    image = _render(frame, 2 * max(width, height), width >= height)
    return image if image.size == (2 * width, 2 * height) else image.resize((2 * width, 2 * height))


def _parse(text):
    if len(text) > MAX_TEXT:
        raise DecalError("That SVG is too long. Draw the design with fewer, larger shapes.")
    # Chat models wrap SVG in prose or code fences, and forget namespaces.
    starts = [at for at in (text.find(mark) for mark in ("<?xml", "<!DOCTYPE", "<svg")) if at >= 0]
    if "<svg" in text:
        end = text.rfind("</svg>")
        text = text[min(starts):end + 6 if end > 0 else None]
    elif "<" in text:
        text = f"<svg>{text[text.index('<'):text.rindex('>') + 1]}</svg>"
    else:
        raise DecalError("That is not SVG. Send markup that starts with <svg and ends with </svg>.")
    text = text.replace("&nbsp;", " ").replace("xlink:href", "href")
    try:
        root = ET.fromstring(text)
    except ET.ParseError as exc:
        raise DecalError(f"The SVG has a mistake: {exc}. Fix it and send the whole SVG again.") from None
    if root.tag not in ("svg", f"{{{NAMESPACE}}}svg"):
        raise DecalError("The outermost element must be <svg>.")
    for element in root.iter():
        if not isinstance(element.tag, str):
            continue
        if "}" not in element.tag:
            element.tag = f"{{{NAMESPACE}}}{element.tag}"
        for name in list(element.attrib):
            # Only parts of the drawing itself or embedded pictures: never files or web addresses.
            if name.rpartition("}")[2] == "href" and not element.get(name).strip().startswith(("#", "data:image/")):
                del element.attrib[name]
    return root


def _size(root):
    try:
        box = [float(v) for v in re.split(r"[\s,]+", root.get("viewBox", "").strip())]
        width, height = box[2], box[3]
    except (ValueError, IndexError):
        sizes = [re.match(r"[\d.]+", root.get(name, "")) for name in ("width", "height")]
        width, height = (float(s[0]) for s in sizes) if all(sizes) else (1000.0, 1000.0)
    if not (math.isfinite(width) and math.isfinite(height) and width > 0 and height > 0):
        raise DecalError("The SVG needs a viewBox such as viewBox=\"0 0 1000 700\".")
    if not 1 / 12 <= width / height <= 12:
        raise DecalError("The SVG is extremely long and thin. Use a viewBox between 12:1 and 1:12.")
    return width, height


def _check_text(root, wide):
    """Text whose font is missing just is not drawn. Say so, or a number vanishes and nobody notices."""
    parents = {child: parent for parent in root.iter() for child in parent}
    texts = [e for e in root.iter(f"{{{NAMESPACE}}}text") if "".join(e.itertext()).strip()]
    if not texts:
        return
    everything = _render(root, 400, wide).tobytes()
    for text in texts[:30]:
        parent = parents[text]
        place = list(parent).index(text)
        parent.remove(text)
        without = _render(root, 400, wide).tobytes()
        parent.insert(place, text)
        if without == everything:
            words = " ".join("".join(text.itertext()).split())[:40]
            raise DecalError(f"The text '{words}' does not show. This PC may not have its font: use "
                             "font-family=\"Arial\", or draw the letters as paths. Or it is covered, outside the canvas, "
                             "or has the same color as what is behind it.")


def _render(root, side, wide):
    import resvg_py  # slow to import and not needed for most commands

    text = ET.tostring(root, encoding="unicode")
    try:
        data = resvg_py.svg_to_bytes(svg_string=text, **{"width" if wide else "height": int(side)})
        image = Image.open(io.BytesIO(data))
        image.load()
    except (ValueError, OSError, RuntimeError) as exc:
        raise DecalError(f"The SVG could not be drawn: {exc}") from None
    return image.convert("RGBA")
