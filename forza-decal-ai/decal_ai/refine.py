"""Improve finished layers without the GPU, and measure how close they come.

Works on solid (alpha 255) layers, where each pixel shows exactly one layer. That
makes the best color of a layer a plain vote among the pixels it shows, and gives
"does this layer add anything?" and "would it fit better one pixel to the left?"
exact answers.
"""
import math
import time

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
    colors, wanted, error = len(flat.palette), flat.labels, _errors(flat)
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


def _errors(flat):
    """errors[a][b]: how wrong it is to show color a where the art has b. The last index means nothing there."""
    colors, look = len(flat.palette), oklab(flat.palette)
    error = np.ones((colors + 1, colors + 1), np.float32)
    error[:-1, :-1] = np.minimum(1, np.linalg.norm(look[:, None] - look[None], axis=2) / OBVIOUS)
    error[:-1, -1], error[-1, -1] = SPILL, 0
    return error


def polish(design, flat, box=None, stop=None, seconds=20):
    """Nudge layers until their edges fit the artwork; with a box, only the layers that reach into it.

    The fitter never touches a layer again after placing it, so edges stay
    wobbly. Here every layer tries small steps in place, size and angle and takes
    the best one, again and again until little is gained. Needs a design that
    comes from finish(). The result is never worse than what came in.
    """
    background, *layers = design["shapes"]
    height, width = flat.labels.shape
    wanted, error = flat.labels, _errors(flat)
    names = {tuple(map(int, color)): number for number, color in enumerate(flat.palette)}
    shown = np.array([names[tuple(layer["color"][:3])] for layer in layers] + [len(flat.palette)])
    allowed = [i for i, layer in enumerate(layers) if box is None or geometry.reaches(layer, box)]
    restless, until = set(allowed), time.monotonic() + seconds
    while restless and time.monotonic() < until and not (stop and stop.is_set()):
        top, under = _maps(layers, width, height)
        now, below = error[shown[top], wanted], error[shown[under], wanted]
        moved = np.zeros((height, width), bool)
        gained, waiting = 0.0, set()
        for index in sorted(restless):
            better = _nudge(layers[index]["data"], index, top, now, below, error[shown[index]], wanted, moved)
            if better is None:
                continue
            gain, data = better
            waiting.add(index)  # it may want to go on, or had to wait for a neighbor that moved
            if data:
                gained += gain
                layers[index] = {**layers[index], "data": data}
        if gained < 0.0003 * (wanted >= 0).sum():
            break
        restless = waiting | {i for i in allowed if _near(layers[i]["data"], moved)}
    return {"shapes": [background, *layers]}


def _nudge(data, index, top, now, below, mine, wanted, moved):
    """The best small step for one layer: (pixels gained, new data), or None if it is best where it is.

    data is None if the step would change pixels that another step in the same
    pass has changed already; then the numbers for it no longer hold.
    """
    steps = _steps(data)
    rows, columns = _rim(data, steps, now.shape)
    seen = top[rows, columns] <= index  # elsewhere a later layer covers this one
    if not seen.any():
        return None
    row, column = rows[seen], columns[seen]
    want, covered_now = wanted[row, column], top[row, column] == index
    without = np.where(covered_now, below[row, column], now[row, column])
    inside = _inside(steps, column, row)
    cost = inside @ (mine[want] - without)
    best = int(cost.argmin())
    if cost[best] > cost[0] - 1:
        return None
    before, after = _inside(steps[[0, best]], columns, rows)
    changed = before != after
    if moved[rows[changed], columns[changed]].any():
        return 0.0, None
    moved[rows[changed], columns[changed]] = True
    x, y, rx, ry, angle = steps[best].tolist()
    return float(cost[0] - cost[best]), [int(x), int(y), round(rx, 2), round(ry, 2), int(angle)]


def _steps(data):
    """The layer as it is, then with every small step, all on the grid the game can hold."""
    x, y, rx, ry, angle = data
    unit, long = geometry.SIZE_STEP, max(rx, ry)
    cos, sin = math.cos(math.radians(angle)), math.sin(math.radians(angle))
    steps = [data]
    for sign in (1, -1):
        for far in (1, 2, 4):
            steps += [[x + sign * far, y, rx, ry, angle], [x, y + sign * far, rx, ry, angle]]
            size = sign * far * unit
            steps += [[x, y, rx + size, ry, angle], [x, y, rx, ry + size, angle]]
            turn = max(1, round(math.degrees(far / long)))
            steps.append([x, y, rx, ry, angle + sign * turn])
        for far in (2, 5):  # one end moves, the other stays
            size = sign * far * unit / 2
            for end in (size, -size):
                steps += [[x + end * cos, y + end * sin, rx + size, ry, angle],
                          [x - end * sin, y + end * cos, rx, ry + size, angle]]
    steps = np.array(steps, np.float64)
    steps[:, :2], steps[:, 4] = np.round(steps[:, :2]), np.round(steps[:, 4]) % 360
    steps[:, 2:4] = np.maximum(2, np.round(steps[:, 2:4] / unit)) * unit
    return steps


def _rim(data, steps, shape):
    """Rows and columns of the pixels that some of the steps cover and others do not."""
    x, y, rx, ry, angle = data
    long = max(rx, ry)
    turns = np.abs((steps[:, 4] - angle + 180) % 360 - 180)
    reach = 6 + long * math.radians(float(turns.max()))
    half_w, half_h = geometry.half_extent(rx + reach, ry + reach, angle)
    x0, x1 = max(0, math.floor(x - half_w)), min(shape[1], math.ceil(x + half_w) + 1)
    y0, y1 = max(0, math.floor(y - half_h)), min(shape[0], math.ceil(y + half_h) + 1)
    xs = np.arange(x0, max(x0, x1), dtype=np.float32) + np.float32(0.5 - x)
    ys = (np.arange(y0, max(y0, y1), dtype=np.float32) + np.float32(0.5 - y))[:, None]
    cos, sin = math.cos(math.radians(angle)), math.sin(math.radians(angle))
    across, down = (xs * cos + ys * sin) ** 2, (ys * cos - xs * sin) ** 2
    rim = across / (rx + reach) ** 2 + down / (ry + reach) ** 2 <= 1
    if min(rx, ry) > reach:
        rim &= across / (rx - reach) ** 2 + down / (ry - reach) ** 2 > 1
    rows, columns = np.nonzero(rim)
    return rows + y0, columns + x0


def _inside(ellipses, columns, rows):
    """One row per ellipse: which of the pixels it covers, by the fitter's rule."""
    cx, cy, rx, ry, angle = ellipses.astype(np.float32).T[:, :, None]
    cos, sin = np.cos(np.radians(angle)), np.sin(np.radians(angle))
    xs, ys = columns + np.float32(0.5) - cx, rows + np.float32(0.5) - cy
    return ((xs * cos + ys * sin) / rx) ** 2 + ((ys * cos - xs * sin) / ry) ** 2 <= 1


def _near(data, moved):
    """Whether something changed close to this layer's edge or under it."""
    rows, columns, inside = geometry.covered([*data[:2], data[2] + 4, data[3] + 4, data[4]], *moved.shape[::-1])
    return bool((moved[rows, columns] & inside).any())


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
