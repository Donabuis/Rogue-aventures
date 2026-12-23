"""Turn any picture into art the shape fitter handles well.

The fitter counts every pixel with alpha > 0.001 as solid and reads its color
premultiplied, so soft edges and faint haze become dark halos that eat layers.
It also resamples oversized input, which softens edges again. Hence the order
here: remove background, crop, resize, and only then make alpha hard 0/255.
"""
from dataclasses import dataclass

import numpy as np
from PIL import Image

from .errors import DecalError
from .flatten import Flat, flatten, grow, middles, oklab

SIDE_MIN, SIDE_MAX = 1000, 1600  # the importer rounds positions to whole art pixels, so small art gets enlarged


@dataclass
class Prepared:
    image: Image.Image  # RGBA, alpha 0 or 255, cropped with a thin empty margin
    cut_sides: list     # sides of the picture the design runs into


def prepare(image, tolerance=48, keep_background=False):
    image = image.convert("RGBA")
    if keep_background:
        flat = Image.new("RGBA", image.size, "white")
        flat.alpha_composite(image)
        return Prepared(_resize(flat, 0), [])

    image = without_background(image, tolerance)
    solid = np.asarray(image)[..., 3] >= 128
    edges = {"left": solid[:, 0], "right": solid[:, -1], "top": solid[0], "bottom": solid[-1]}
    cut_sides = [name for name, edge in edges.items() if edge.mean() > 0.02]

    box = Image.fromarray(solid).getbbox()
    if box is None:
        raise DecalError("Nothing is left after removing the background.")
    return Prepared(_resize(image.crop(box), 0.03), cut_sides)


@dataclass
class Problem:
    weight: int  # 2 and up is worth asking the image service again
    text: str
    fix: str     # what to add to the next request


class Unusable(DecalError):
    def __init__(self, message, fix):
        super().__init__(message)
        self.fix = fix


@dataclass
class Art:
    flat: Flat
    source: Image.Image
    problems: list


def judge(image, tolerance=48, keep_background=False, generated=False):
    """Clean a picture up and list everything that could spoil the decal."""
    try:
        ready = prepare(image, tolerance, keep_background)
    except DecalError as exc:
        raise Unusable(str(exc), "Put the design on a completely plain, solid white background.") from exc
    flat = flatten(ready.image)
    if flat is None:
        raise Unusable("The picture is empty.", "Draw one large, clearly visible design.")
    problems = []
    if generated and ready.cut_sides:  # your own logo may well fill its picture; generated art should not
        problems.append(Problem(5, f"The design is cut off at the {' and '.join(ready.cut_sides)}.",
                                "Show the whole design, smaller, with a wide empty margin on every side."))
    if busyness(flat.labels) > 45:
        problems.append(Problem(3, "There is a lot of tiny detail, and much of it will be lost.",
                                "Use far fewer and larger shapes, with no small details."))
    thin = hairlines(flat.labels) + lost(ready.image, flat)
    if thin > 0.015:
        problems.append(Problem(2, f"{thin:.0%} of the design is hairlines or tiny text that layers cannot draw.",
                                "Use only thick, bold lines and no small text."))
    if flat.shaded:
        problems.append(Problem(1, f"The picture has soft shading. It was turned into {len(flat.palette)} solid colors.",
                                "Use flat solid colors only, without any shading."))
    if max(image.size) < 300:
        problems.append(Problem(1, f"The picture is small ({image.width}x{image.height}), so edges may look rough.",
                                ""))
    return Art(flat, image.convert("RGBA"), problems)


def _resize(image, margin):
    """Bring the longest side into range, then make alpha hard and add an empty margin."""
    longest = max(image.size)
    pad = max(4, round(min(max(longest, SIDE_MIN), SIDE_MAX) * margin)) if margin else 0
    goal = min(max(longest, SIDE_MIN - 2 * pad), SIDE_MAX - 2 * pad)
    if goal != longest:
        size = tuple(max(1, round(v * goal / longest)) for v in image.size)
        # Pillow premultiplies internally for RGBA resize, so no color bleeds in.
        image = image.resize(size, Image.Resampling.LANCZOS)
    pixels = np.array(image)
    solid = pixels[..., 3] >= 128
    pixels[..., 3] = np.where(solid, 255, 0)
    pixels[~solid] = 0
    art = Image.new("RGBA", (image.width + 2 * pad, image.height + 2 * pad))
    art.paste(Image.fromarray(pixels), (pad, pad))
    return art


def hairlines(labels):
    """Share of the design in strokes thinner than about 1/280 of its size.

    Ellipses cannot draw those reliably, and they are invisible on a car anyway.
    """
    reach = round(max(labels.shape) / 560)
    solid = labels >= 0
    thick = grow(middles(labels, reach), reach)
    return float((solid & ~thick).sum() / max(1, solid.sum()))


def lost(image, flat):
    """Share of the design that could be seen in the picture but is gone from the flat art."""
    pixels = np.asarray(image)
    solid = pixels[..., 3] > 0
    shift = np.linalg.norm(oklab(pixels[solid][:, :3]) - oklab(np.asarray(flat.image)[solid][:, :3]), axis=1)
    gone = np.zeros(solid.shape, bool)
    gone[solid] = (flat.labels[solid] < 0) | (shift > 0.12)
    # Along the borders between colors a small difference is normal.
    return float((gone & middles(flat.labels, 2)).sum() / max(1, solid.sum()))


def busyness(labels):
    """Total length of all color borders, in multiples of the design's size."""
    borders = (labels[1:] != labels[:-1]).sum() + (labels[:, 1:] != labels[:, :-1]).sum()
    return borders / max(labels.shape)


def without_background(image, tolerance=48):
    image = image.convert("RGBA")
    return image if _has_transparent_border(image) else _remove_background(image, tolerance)


def _border(array):
    return np.concatenate([array[0], array[-1], array[:, 0], array[:, -1]])


def _has_transparent_border(image):
    return (_border(np.asarray(image)[..., 3]) < 128).mean() > 0.5


def _remove_background(image, tolerance):
    """Flood in from the border, so background-colored areas inside the art survive."""
    rgb = np.asarray(image.convert("RGB")).astype(int)
    border = _border(rgb)
    color = np.median(border, axis=0)
    if (np.abs(border - color).max(axis=1) <= tolerance).mean() < 0.6:
        raise DecalError(
            "The background is not one plain color, so it cannot be removed reliably. "
            "Use a picture with a plain or transparent background, or keep the background."
        )
    away = np.abs(rgb - color).max(axis=2)
    background = _reached_from_outside(away <= tolerance)
    result = np.array(image)
    result[background] = 0
    _clean_rim(result, background, rgb, color, away)
    return Image.fromarray(result)


def _reached_from_outside(open_):
    """The open pixels that connect to the outside of the picture through other open pixels.

    Works on whole runs of pixels in a row, which is a hundred times faster than pixel by pixel.
    """
    framed = np.pad(open_, 1, constant_values=True)  # joins everything along the border
    width = framed.shape[1] + 1
    steps = np.diff(framed.astype(np.int8), axis=1, prepend=0, append=0)
    rows, starts = np.nonzero(steps == 1)
    ends = np.nonzero(steps == -1)[1]
    # Runs touch when they overlap and lie in neighboring rows. In reading order those are consecutive.
    first, last = rows * width + starts, rows * width + ends
    neighbors = [(np.searchsorted(last, first + shift, "right").tolist(), np.searchsorted(first, last + shift).tolist())
                 for shift in (-width, width)]
    seen, todo = bytearray(len(rows)), [0]
    seen[0] = 1
    while todo:
        run = todo.pop()
        for low, high in neighbors:
            for other in range(low[run], high[run]):
                if not seen[other]:
                    seen[other] = 1
                    todo.append(other)
    reached = np.frombuffer(seen, np.uint8) > 0
    marks = np.zeros((framed.shape[0], width), np.int8)
    marks[rows[reached], starts[reached]] = 1
    marks[rows[reached], ends[reached]] = -1
    return marks.cumsum(axis=1)[1:-1, 1:-2] > 0


def _clean_rim(result, background, rgb, color, away):
    """Decide for the blended pixels along the outside whether they are design or background.

    Next to the background, the pixel nearby that differs from it the most has the
    design's true color. A mix of the two goes to whichever it has more of.
    """
    reach = max(2, round(max(background.shape) / 400))
    ys, xs = np.nonzero(grow(background, reach) & ~background)
    strongest, true = away[ys, xs], rgb[ys, xs]
    for down in range(-reach, reach + 1):
        for across in range(-reach, reach + 1):
            y = (ys + down).clip(0, background.shape[0] - 1)
            x = (xs + across).clip(0, background.shape[1] - 1)
            better = away[y, x] > strongest
            strongest[better], true[better] = away[y, x][better], rgb[y, x][better]
    line = true - color
    share = ((rgb[ys, xs] - color) * line).sum(axis=1) / np.maximum(1, (line * line).sum(axis=1))
    off = np.linalg.norm(rgb[ys, xs] - color - share[:, None] * line, axis=1)
    mixed = off < 40  # further off the line between the two, it is a color of its own
    keep = mixed & (share >= 0.5)
    result[ys[keep], xs[keep], :3] = true[keep]
    loose = np.zeros(background.shape, bool)
    loose[ys, xs] = mixed & ~keep
    # Peel from the outside in: what lies behind design is not background, whatever its color.
    gone = background
    for _ in range(reach):
        gone = gone | (grow(gone, 1) & loose)
    result[gone] = 0
