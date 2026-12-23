"""Improve finished layers without the GPU, and measure how close they come.

Works on solid (alpha 255) layers, where each pixel shows exactly one layer. That
makes the best color of a layer a plain vote among the pixels it shows, and makes
"does this layer add anything?" a question with an exact answer.
"""
import numpy as np
from PIL import Image

from . import geometry
from .flatten import oklab

SPILL = 4     # a pixel drawn outside the design hurts as much as this many wrong ones inside
OBVIOUS = 0.2  # OKLab distance from which a wrong color counts in full


def _maps(layers, width, height):
    """For every pixel: the visible layer, and the one that would show without it."""
    top = np.full((height, width), -1, np.int32)
    under = np.full((height, width), -1, np.int32)
    for index, layer in enumerate(layers):
        rows, columns, inside = geometry.covered(layer["data"], width, height)
        below, current = under[rows, columns], top[rows, columns]
        below[inside] = current[inside]
        current[inside] = index
    return top, under


def finish(design, flat, slack=0.0):
    """Give each layer the palette color it should have and drop useless layers.

    `flat` is the artwork (labels and palette). A layer goes when the picture
    without it is as close to the artwork, give or take `slack` pixels. Returns
    the design and how many of its pixels are right.
    """
    background, *layers = design["shapes"]
    height, width = flat.labels.shape
    colors = len(flat.palette)
    look = oklab(flat.palette)
    # error[a][b]: how wrong it is to show a where the art has b. The last index means nothing there.
    error = np.ones((colors + 1, colors + 1), np.float32)
    error[:-1, :-1] = np.minimum(1, np.linalg.norm(look[:, None] - look[None], axis=2) / OBVIOUS)
    error[:-1, -1], error[-1, -1] = SPILL, 0
    wanted = flat.labels
    while True:
        top, under = _maps(layers, width, height)
        seen = (top >= 0) & (wanted >= 0)
        votes = np.bincount(top[seen] * colors + wanted[seen], minlength=len(layers) * colors)
        choice = (votes.reshape(-1, colors) @ error[:-1, :-1]).argmin(axis=1)
        shown = np.append(choice, colors)
        now = error[shown[top], wanted]
        drawn = top >= 0
        # What would get worse without each layer.
        gain = np.bincount(top[drawn], (error[shown[under], wanted] - now)[drawn], len(layers))
        drop = _independent(gain, slack, top, under)
        layers = [{**layer, "color": [*map(int, flat.palette[choice[i]]), 255]}
                  for i, layer in enumerate(layers) if not drop[i]]
        if not drop.any():
            return {"shapes": [background] + layers}, float((wanted >= 0).sum() - now.sum())


def trim(design, flat, limit):
    """Finish a design and, if it has too many layers, drop the least useful ones until it fits."""
    design, right = finish(design, flat)
    slack = 1.0
    while geometry.layer_count(design) > limit:
        design, right = finish(design, flat, slack)
        slack *= 1.5
    return design, right


def _independent(gain, slack, top, under):
    """Pick useless layers that do not rest on each other, so removals cannot add up."""
    drop = np.zeros(len(gain), bool)
    useless = np.flatnonzero(gain <= max(slack, 1e-6))
    if not len(useless):
        return drop
    touching = {}
    both = (top >= 0) & (under >= 0)
    pairs = np.unique(top[both].astype(np.int64) * len(gain) + under[both])
    for a, b in zip((pairs // len(gain)).tolist(), (pairs % len(gain)).tolist()):
        touching.setdefault(a, []).append(b)
        touching.setdefault(b, []).append(a)
    for index in useless[np.argsort(gain[useless], kind="stable")].tolist():
        if not any(drop[other] for other in touching.get(index, ())):
            drop[index] = True
    return drop


def score(design, art, box=None, side=700):
    """How close the layers come to the art, as a person would see it.

    Both are shrunk to about the size a decal has on screen. match is the share
    of the design's area that shows the right color; worst_area is the box (x, y,
    width, height in art pixels) of the 4x4 grid cell with the most wrong area.
    With box (left, top, right, bottom), only that part counts.
    """
    if box:
        art, design = art.crop(box), geometry.window(design, box)
    small = art.convert("RGBA")
    small.thumbnail((side, side), Image.Resampling.BOX)
    drawn = geometry.render(design, max(small.size))
    if drawn.size != small.size:
        drawn = drawn.resize(small.size, Image.Resampling.BOX)
    want, have = (np.asarray(image).astype(np.float32) for image in (small, drawn))
    want[..., :3] *= want[..., 3:] / 255
    have[..., :3] *= have[..., 3:] / 255
    wrong = np.abs(want - have).max(axis=2) > 48
    area = max(1, int((want[..., 3] > 127).sum()))
    width, height = small.size
    cells = {}
    for row in range(4):
        for column in range(4):
            part = np.s_[height * row // 4:height * (row + 1) // 4, width * column // 4:width * (column + 1) // 4]
            cells[row, column] = int(wrong[part].sum())
    row, column = max(cells, key=cells.get)
    return {
        "match": round(100 * max(0.0, 1 - int(wrong.sum()) / area), 1),
        "worst_area": [round(art.width * column / 4), round(art.height * row / 4),
                       round(art.width / 4), round(art.height / 4)],
    }
