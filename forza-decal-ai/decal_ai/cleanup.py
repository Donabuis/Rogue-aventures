"""Turn any picture into art the shape fitter handles well.

The fitter counts every pixel with alpha > 0.001 as solid and reads its color
premultiplied, so soft edges and faint haze become dark halos that eat layers.
It also resamples oversized input, which softens edges again. Hence the order
here: remove background, crop, resize, and only then make alpha hard 0/255.
"""
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from .errors import DecalError


def prepare(image, max_side=1400, tolerance=48, keep_background=False):
    image = image.convert("RGBA")
    if keep_background:
        flat = Image.new("RGBA", image.size, "white")
        flat.alpha_composite(image)
        flat.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
        return flat

    if not _has_transparent_border(image):
        image = _remove_background(image, tolerance)

    box = image.getchannel("A").point(lambda a: 255 if a >= 128 else 0).getbbox()
    if box is None:
        raise DecalError("Nothing is left after removing the background.")
    image = image.crop(box)

    pad = max(4, round(max(image.size) * 0.03))
    scale = min(1.0, (max_side - 2 * pad) / max(image.size))
    if scale < 1:
        size = tuple(max(1, round(v * scale)) for v in image.size)
        # Pillow premultiplies internally for RGBA resize, so no color bleeds in.
        image = image.resize(size, Image.Resampling.LANCZOS)

    pixels = np.array(image)
    solid = pixels[..., 3] >= 128
    pixels[..., 3] = np.where(solid, 255, 0)
    pixels[~solid] = 0
    art = Image.new("RGBA", (image.width + 2 * pad, image.height + 2 * pad))
    art.paste(Image.fromarray(pixels), (pad, pad))
    return art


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
            "Regenerate, use a PNG that is already transparent, or pass --keep-background."
        )
    similar = np.abs(rgb - color).max(axis=2) <= tolerance
    # A one-pixel frame joins all border regions into a single flood.
    framed = np.pad(similar, 1, constant_values=True)
    # copy(): Pillow silently drops pixel writes on images that share numpy memory.
    flood = Image.fromarray(np.where(framed, 255, 0).astype(np.uint8)).copy()
    ImageDraw.floodfill(flood, (0, 0), 128)
    background = np.asarray(flood)[1:-1, 1:-1] == 128
    # Grow by one pixel to drop the blended rim.
    background = np.asarray(Image.fromarray(background).convert("L").filter(ImageFilter.MaxFilter(3))) > 0
    result = np.array(image)
    result[background] = 0
    return Image.fromarray(result)
