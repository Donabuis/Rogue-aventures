"""Reduce art to a few solid colors, the kind of picture ellipses copy well.

AI pictures look flat but are not: faint mottling, soft gradients and blended
edges hide thousands of colors, and the fitter spends layers chasing them. This
finds the colors the artist meant and gives every pixel exactly one of them.
Truly shaded pictures get more, closer shades instead, so they keep their look.
"""
from dataclasses import dataclass

import numpy as np
from PIL import Image, ImageFilter

FEW, MANY = 20, 48              # most colors for flat and for shaded art
DISTINCT, CLOSE = 0.055, 0.030  # OKLab: colors nearer than this become one
MAX_SHIFTED = 0.3               # share of pixels that may change visibly; above it the art is shaded
SMALL = 0.0004                  # color areas below this share merge more readily


@dataclass
class Flat:
    image: Image.Image   # RGBA, alpha 0 or 255
    labels: np.ndarray   # palette index per pixel, -1 where transparent
    palette: np.ndarray  # (n, 3) uint8
    shaded: bool = False


def oklab(rgb):
    """sRGB 0-255 -> OKLab, where distance follows what the eye sees.

    The small constant is the light every screen reflects. Without it, two blacks
    nobody can tell apart would count as clearly different colors.
    """
    c = np.asarray(rgb, np.float32) / 255
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    lms = c @ np.array([[0.4122, 0.2119, 0.0883], [0.5363, 0.6807, 0.2817], [0.0514, 0.1074, 0.6300]], np.float32)
    return np.cbrt(lms + 0.01) @ np.array(
        [[0.2105, 1.9780, 0.0259], [0.7936, -2.4286, 0.7828], [-0.0041, 0.4506, -0.8087]], np.float32)


def _any(marks, start, stop, axis):
    """For every pixel: is one of the pixels from `start` to `stop` steps along the axis marked?"""
    count = np.pad(marks, [(1, 0) if a == axis else (0, 0) for a in (0, 1)]).cumsum(axis=axis, dtype=np.int32)
    last = marks.shape[axis]
    places = np.arange(last)
    return count.take((places + stop + 1).clip(0, last), axis) > count.take((places + start).clip(0, last), axis)


def grow(area, reach):
    """An area and everything up to `reach` pixels around it."""
    return _any(_any(area, -reach, reach, 0), -reach, reach, 1)


def middles(labels, reach):
    """Pixels in the middle of a square, `reach` pixels every way, that has one label throughout."""
    down, across = (np.diff(labels, axis=axis, append=labels.take([-1], axis)) != 0 for axis in (0, 1))
    mixed_rows = _any(_any(across, -reach, reach - 1, 1), -reach, reach, 0)
    return ~(mixed_rows | _any(down, -reach, reach - 1, 0))


def flatten(art):
    """Give every pixel of the art one of a few colors. None if the art is empty."""
    pixels = np.asarray(art)
    solid = pixels[..., 3] >= 128
    if not solid.any():
        return None
    # Median removes grain; the filled border keeps black out of the edge pixels.
    smooth = Image.fromarray(_fill_outside(pixels, solid)).filter(ImageFilter.MedianFilter(3))
    rgb = np.asarray(smooth)
    spread = np.asarray(smooth.filter(ImageFilter.MaxFilter(3))).astype(np.int16)
    spread = (spread - np.asarray(smooth.filter(ImageFilter.MinFilter(3)))).max(axis=2)
    calm = solid & (spread <= 20)
    window = 5 if max(art.size) >= 900 else 3
    if calm.sum() >= 0.25 * solid.sum():
        flat = _reduce(rgb, solid, calm, window, DISTINCT, FEW)
        if flat:
            return flat
    return _reduce(rgb, solid, solid, window, CLOSE, MANY)


def _reduce(rgb, solid, calm, window, distance, limit):
    """One attempt. The strict one (flat art) gives up when the picture would change too much."""
    strict = limit == FEW
    palette = _find_colors(rgb[calm], distance, limit, strict)
    if palette is None:
        return None
    labels = _drop_specks(_label(rgb, solid, calm, palette), len(palette), window)
    both = solid & (labels >= 0)
    if not both.any():
        return None
    shift = np.linalg.norm(oklab(rgb[both]) - oklab(palette)[labels[both]], axis=1)
    if strict:
        if (shift > CLOSE).mean() > MAX_SHIFTED:
            return None
        labels = _join_slivers(labels, palette)
    used = np.unique(labels[labels >= 0])
    renumber = np.full(len(palette) + 1, -1)
    renumber[used] = np.arange(len(used))
    labels, palette = renumber[labels], palette[used]
    return Flat(paint(labels, palette), labels, palette, shaded=not strict)


def paint(labels, palette):
    out = np.zeros((*labels.shape, 4), np.uint8)
    inside = labels >= 0
    out[inside, :3] = palette[labels[inside]]
    out[inside, 3] = 255
    return Image.fromarray(out)


def from_art(art):
    """Read art that already is flat; None if it has too many colors for that."""
    pixels = np.asarray(art.convert("RGBA"))
    solid = pixels[..., 3] >= 128
    codes = pixels[..., :3].astype(np.int64) @ np.array([65536, 256, 1])
    colors, index = np.unique(codes[solid], return_inverse=True)
    if not 0 < len(colors) <= 4 * MANY:  # combined designs can hold several palettes
        return None
    labels = np.full(solid.shape, -1)
    labels[solid] = index
    palette = np.stack([colors >> 16, colors >> 8 & 255, colors & 255], axis=1).astype(np.uint8)
    return Flat(art, labels, palette)


def _fill_outside(pixels, solid):
    """Spread the art's own colors a few pixels past its silhouette."""
    weight = Image.fromarray(np.where(solid, 255, 0).astype(np.uint8)).filter(ImageFilter.BoxBlur(3))
    weight = np.asarray(weight).astype(np.float32)[..., None]
    inside = np.where(solid[..., None], pixels[..., :3], 0).astype(np.uint8)
    spread = np.asarray(Image.fromarray(inside).filter(ImageFilter.BoxBlur(3))).astype(np.float32)
    spread = np.divide(spread * 255, weight, out=np.zeros_like(spread), where=weight > 0)
    return np.where(solid[..., None], pixels[..., :3], spread.clip(0, 255)).astype(np.uint8)


def _find_colors(samples, near, limit, strict):
    """Cluster the calm pixels: split finely, then merge what looks alike."""
    # 6 bits per channel is far below the merge distance and keeps this fast.
    codes, inverse, counts = np.unique(
        (samples >> 2).astype(np.int32) @ np.array([4096, 64, 1]), return_inverse=True, return_counts=True)
    colors = np.stack([np.bincount(inverse.ravel(), samples[:, c]) for c in range(3)], axis=1) / counts[:, None]
    strip = Image.fromarray(np.repeat(colors, np.ceil(counts / counts.max() * 40).astype(int), axis=0)
                            .round().astype(np.uint8)[None])
    start = np.array(strip.quantize(3 * limit, Image.Quantize.MEDIANCUT).getpalette()[:9 * limit]).reshape(-1, 3)
    centers = np.unique(start, axis=0).astype(np.float64)
    lab = oklab(colors)
    for _ in range(4):
        nearest = _nearest(lab, oklab(centers))
        weights = np.bincount(nearest, counts, len(centers))
        sums = np.stack([np.bincount(nearest, counts * colors[:, c], len(centers)) for c in range(3)], axis=1)
        centers, weights = sums[weights > 0] / weights[weights > 0, None], weights[weights > 0]

    total = weights.sum()
    while len(centers) > 1:
        look = oklab(centers)
        distance = np.linalg.norm(look[:, None] - look[None], axis=2)
        np.fill_diagonal(distance, np.inf)
        # Small areas join a neighbor more readily than large ones do.
        small = np.minimum(weights[:, None], weights[None]) / total
        cost = distance * np.where(small < SMALL, 0.5, 1.0)
        a, b = np.unravel_index(cost.argmin(), cost.shape)
        if cost[a, b] >= near and (strict or len(centers) <= limit):
            break
        joined = weights[a] + weights[b]
        centers[a] = (centers[a] * weights[a] + centers[b] * weights[b]) / joined
        weights[a] = joined
        centers, weights = np.delete(centers, b, axis=0), np.delete(weights, b)
    if len(centers) > limit:
        return None
    return centers.round().astype(np.uint8)


def _nearest(lab, centers):
    return np.stack([((lab - c) ** 2).sum(axis=1) for c in centers], axis=1).argmin(axis=1)


def _label(rgb, solid, calm, palette):
    """Give each pixel a palette color.

    A blended edge pixel between black and light green looks dark green. If the
    palette has a dark green, taking the closest color would draw a false rim, so
    a blend of two colors that lie next to it becomes the nearer of those two.
    """
    labels = np.full(solid.shape, -1)
    centers = oklab(palette)
    labels[calm] = _nearest(oklab(rgb[calm]), centers)
    edge = solid & ~calm
    if not edge.any():
        return labels

    values = rgb[edge].astype(np.float32)
    result = _nearest(oklab(values), centers)
    colors = palette.astype(np.float32)
    areas = [Image.fromarray((calm & (labels == index)).astype(np.uint8) * 255) for index in range(len(palette))]
    open_ = np.ones(len(values), bool)
    for reach in (3, 7):  # sharp edges first, then the blurry ones whose pure colors are further away
        near = np.zeros(len(values), np.int64)
        for index, area in enumerate(areas):
            near |= (np.asarray(area.filter(ImageFilter.BoxBlur(reach)))[edge] > 0).astype(np.int64) << index
        for code in np.unique(near[open_]):
            around = [i for i in range(len(palette)) if code >> i & 1]
            if len(around) < 2:
                continue
            chosen = open_ & (near == code)
            pixels = values[chosen]
            best = np.full(len(pixels), 18.0, np.float32)  # off the blend line by more: a real color
            picked = result[chosen]
            for n, a in enumerate(around):
                for b in around[n + 1:]:
                    line = colors[b] - colors[a]
                    t = ((pixels - colors[a]) @ line / max(line @ line, 1)).clip(0, 1)
                    off = np.linalg.norm(pixels - colors[a] - t[:, None] * line, axis=1)
                    better = off < best
                    best[better] = off[better]
                    picked[better] = np.where(t < 0.5, a, b)[better]
            result[chosen] = picked
            open_ &= ~chosen
    labels[edge] = result
    return labels


def _drop_specks(labels, count, window):
    """Each pixel takes the most common color around it; dots disappear."""
    coded = Image.fromarray(np.where(labels < 0, count, labels).astype(np.uint8))
    cleaned = np.asarray(coded.filter(ImageFilter.ModeFilter(window))).astype(int)
    return np.where(cleaned == count, -1, cleaned)


def _join_slivers(labels, palette):
    """Blurry edges leave thin rings in almost the color next to them. Nobody would see those on a car."""
    centers = oklab(palette)
    total = (labels >= 0).sum()
    # A color that is thick somewhere is there on purpose.
    thick = np.unique(labels[middles(labels, round(max(labels.shape) / 250))])
    for index in np.setdiff1d(np.arange(len(palette)), thick):
        area = labels == index
        if not 0 < area.sum() < 0.03 * total:
            continue
        around = labels[grow(area, 1) & ~area]
        touching = np.unique(around[around >= 0])
        if len(touching):
            distance = np.linalg.norm(centers[touching] - centers[index], axis=1)
            if distance.min() < 0.12:
                labels = np.where(area, touching[distance.argmin()], labels)
    return labels


def turn(flat, degrees):
    """Rotate clockwise. Returns the new Flat; its middle is still the art's middle."""
    height, width = flat.labels.shape
    angle = np.radians(degrees)
    cos, sin = np.cos(angle), np.sin(angle)
    wide = int(np.ceil(abs(width * cos) + abs(height * sin) - 1e-6))
    high = int(np.ceil(abs(width * sin) + abs(height * cos) - 1e-6))
    # Where each new pixel comes from: rotate back about the middle.
    back = (cos, sin, width / 2 - cos * wide / 2 - sin * high / 2,
            -sin, cos, height / 2 + sin * wide / 2 - cos * high / 2)
    return _redraw(flat, lambda mask: mask.transform((wide, high), Image.Transform.AFFINE, back,
                                                     Image.Resampling.BILINEAR))


def resize(flat, width, height):
    return _redraw(flat, lambda mask: mask.resize((width, height), Image.Resampling.BOX if width < flat.image.width
                                                  else Image.Resampling.BILINEAR))


def _redraw(flat, change):
    """Move each color on its own and let the strongest win, so no blends appear."""
    best = np.asarray(change(Image.fromarray((flat.labels < 0).astype(np.uint8) * 255))).copy()
    # Outside the old canvas everything is empty.
    best[np.asarray(change(Image.new("L", flat.image.size, 255))) < 128] = 255
    labels = np.full(best.shape, -1)
    for index in range(len(flat.palette)):
        share = np.asarray(change(Image.fromarray((flat.labels == index).astype(np.uint8) * 255)))
        wins = share > best
        best[wins], labels[wins] = share[wins], index
    return Flat(paint(labels, flat.palette), labels, flat.palette)


def on_canvas(flat, size, left, top):
    """The same art on a bigger empty canvas, its corner at (left, top)."""
    labels = np.full((size[1], size[0]), -1)
    height, width = flat.labels.shape
    labels[top:top + height, left:left + width] = flat.labels
    return Flat(paint(labels, flat.palette), labels, flat.palette)


def put_on_top(below, above):
    """Combine two pieces of art on the same canvas. Colors stay exactly as they are."""
    pixels = np.array(below.image)
    covered = above.labels >= 0
    pixels[covered] = np.asarray(above.image)[covered]
    return from_art(Image.fromarray(pixels))


def only_real_changes(old, new):
    """Take an edited picture, but keep the original wherever nothing was meant to change.

    Image services redraw the whole picture for the smallest edit, so every edge
    moves a little and every color drifts. Differences that are only thin rims
    or slight tints are undone. Returns the art and the share that changed.
    """
    size = max(old.labels.shape)
    before, after = oklab(old.palette), oklab(new.palette)
    # Colors that are the old ones slightly off become the old ones again.
    distance = np.linalg.norm(after[:, None] - before[None], axis=2)
    palette = np.where((distance.min(axis=1) < 0.08)[:, None], old.palette[distance.argmin(axis=1)], new.palette)
    colors = np.append(oklab(palette), [[9, 9, 9]], axis=0).astype(np.float32)  # last: transparent
    olds = np.append(before, [[9, 9, 9]], axis=0).astype(np.float32)
    different = np.linalg.norm(colors[new.labels] - olds[old.labels], axis=2) > 0.02

    rim = round(size / 200)
    area = grow(~grow(~different, rim), rim + round(size / 90))
    share = (area & ((old.labels >= 0) | (new.labels >= 0))).sum() / max(1, (old.labels >= 0).sum())
    pixels = np.array(old.image)
    changed = paint(new.labels, palette)
    pixels[area] = np.asarray(changed)[area]
    return from_art(Image.fromarray(pixels)), float(share)
