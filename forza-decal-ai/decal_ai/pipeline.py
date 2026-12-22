"""One job: prompt or image in, folder with art, layer JSON and preview out."""
import io
import json
import re
import time
from dataclasses import dataclass
from pathlib import Path

from PIL import Image, UnidentifiedImageError

from . import cleanup, fitter, geometry
from .config import OUT_DIR
from .errors import DecalError
from .providers import PROVIDERS


@dataclass
class Result:
    folder: Path
    art: Path
    json: Path
    preview: Path
    layers: int
    template_layers: int


def slugify(text):
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:40].strip("-") or "decal"


def _new_folder(slug):
    stem = f"{time.strftime('%Y%m%d-%H%M%S')}-{slug}"
    for suffix in ["", *(f"-{n}" for n in range(2, 100))]:
        try:
            (OUT_DIR / (stem + suffix)).mkdir(parents=True)
            return OUT_DIR / (stem + suffix)
        except FileExistsError:
            continue
    raise DecalError("Could not create an output folder.")


def make(prompt=None, image=None, provider="openai", shape="square", quality="medium", preset="balanced",
         layers=None, tolerance=48, keep_background=False, seed=None, log=print,
         progress=lambda done, total: None, stop=None):
    if bool(prompt) == bool(image):
        raise DecalError("Give either a prompt or an image.")
    settings = fitter.settings_for(preset, layers)
    fitter.find_fitter()  # fail before paying for an image

    if image:
        try:
            data = Path(image).read_bytes()
        except OSError as exc:
            raise DecalError(f"Could not read {image}: {exc}") from exc
    else:
        log(f"Generating artwork with {provider}...")
        data = PROVIDERS[provider](prompt, shape, quality)
    try:
        source = Image.open(io.BytesIO(data))
        source.load()
    except (UnidentifiedImageError, OSError) as exc:
        raise DecalError("That is not a readable image.") from exc

    slug = slugify(prompt or Path(image).stem)
    folder = _new_folder(slug)
    source.convert("RGBA").save(folder / "source.png")
    (folder / "job.json").write_text(
        json.dumps({"prompt": prompt, "image": str(image) if image else None,
                    "provider": None if image else provider, "preset": preset, "fitter": settings}, indent=2),
        encoding="utf-8",
    )
    log(f"Saved to {folder}")

    art = folder / "art.png"
    cleanup.prepare(source, settings["maxResolution"], tolerance, keep_background).save(art)
    log(f"Fitting up to {settings['stopAt']} layers...")
    path = fitter.fit(art, folder / slug, settings, progress, seed, stop)
    result = geometry.load(path)
    preview = folder / "preview.png"
    geometry.render(result).save(preview)
    return Result(folder, art, path, preview, geometry.layer_count(result), geometry.template_layers_needed(result))
