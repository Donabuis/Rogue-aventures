"""Image services: a sentence, or a picture plus a sentence, in; picture bytes out."""
import base64
import json
import os
import urllib.error
import urllib.request

from .errors import DecalError

SIZES = {"square": (1024, 1024), "wide": (1536, 1024), "tall": (1024, 1536)}
QUALITIES = ("low", "medium", "high")

STYLE = (
    "Flat vector sticker design: bold clean outlines, a small palette of solid high-contrast "
    "colors, large simple shapes. No gradients, no texture, no noise, no soft glow, no drop "
    "shadow, no mockup, no scenery. One centered design, fully inside the frame with empty "
    "space on every side."
)
KEEP = "Keep everything else exactly as it is: same composition, pose, proportions, outlines, colors and style."
SD_NEGATIVE = "photo, realistic, gradient, texture, noise, blur, glow, shadow, scenery, frame, watermark"


def _post(url, payload, headers=None, timeout=600):
    request = urllib.request.Request(
        url,
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json", **(headers or {})},
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.load(response)
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", "replace")
        try:
            body = json.loads(body)["error"]["message"]
        except (ValueError, KeyError, TypeError):
            body = body[:500]
        raise DecalError(f"The image service refused (HTTP {exc.code}): {body}") from exc
    except (urllib.error.URLError, TimeoutError, ConnectionError) as exc:
        raise DecalError(f"Could not reach {url}: {getattr(exc, 'reason', exc)}") from exc
    except ValueError as exc:
        raise DecalError(f"{url} did not answer with JSON. Is something else running at that address?") from exc


def _decode(reply, pick):
    try:
        return base64.b64decode(pick(reply))
    except (KeyError, IndexError, TypeError, ValueError) as exc:
        raise DecalError("The image service replied without an image.") from exc


class OpenAI:
    paid = True

    def ready(self):
        return bool(os.environ.get("OPENAI_API_KEY"))

    def create(self, prompt, shape="square", quality="medium"):
        return self._ask("generations", f"{prompt}. {STYLE} Transparent background.", shape, quality)

    def edit(self, png, change, shape="square", quality="medium"):
        picture = "data:image/png;base64," + base64.b64encode(png).decode()
        return self._ask("edits", f"Edit this sticker design: {change}. {KEEP} {STYLE} Transparent background.",
                         shape, quality, images=[{"image_url": picture}])

    def _ask(self, action, prompt, shape, quality, **extra):
        key = os.environ.get("OPENAI_API_KEY")
        if not key:
            raise DecalError("OPENAI_API_KEY is not set. Put it in the file .env next to run.bat.")
        base = os.environ.get("OPENAI_BASE_URL", "https://api.openai.com/v1").rstrip("/")
        width, height = SIZES[shape]
        payload = {
            "model": os.environ.get("OPENAI_IMAGE_MODEL", "gpt-image-2.6-sunburst"),
            "prompt": prompt,
            "size": f"{width}x{height}",
            "quality": quality,
            "background": "transparent",
            "output_format": "png",
            **extra,
        }
        reply = _post(f"{base}/images/{action}", payload, {"Authorization": f"Bearer {key}"})
        return _decode(reply, lambda r: r["data"][0]["b64_json"])


class StableDiffusion:
    """AUTOMATIC1111 or Forge on this PC, started with --api."""

    paid = False

    def ready(self):
        try:
            with urllib.request.urlopen(self._base() + "/sdapi/v1/options", timeout=2) as response:
                return response.status == 200
        except (OSError, ValueError):
            return False

    def create(self, prompt, shape="square", quality="medium"):
        return self._ask("txt2img", f"{prompt}. {STYLE} Isolated on a plain solid white background.", shape, quality)

    def edit(self, png, change, shape="square", quality="medium"):
        return self._ask("img2img", f"{change}. {STYLE} Isolated on a plain solid white background.", shape, quality,
                         init_images=[base64.b64encode(png).decode()], denoising_strength=0.55)

    def _base(self):
        return os.environ.get("SD_WEBUI_URL", "http://127.0.0.1:7860").rstrip("/")

    def _ask(self, action, prompt, shape, quality, **extra):
        width, height = SIZES[shape]
        payload = {
            "prompt": prompt,
            "negative_prompt": SD_NEGATIVE,
            "width": width,
            "height": height,
            "steps": {"low": 20, "medium": 28, "high": 40}[quality],
            **extra,
        }
        return _decode(_post(f"{self._base()}/sdapi/v1/{action}", payload), lambda r: r["images"][0])


PROVIDERS = {"openai": OpenAI(), "sdwebui": StableDiffusion()}


def choose(name=None):
    """The named service, or the first one that is set up. Returns (name, service)."""
    name = name or os.environ.get("IMAGE_PROVIDER")
    if name:
        if name not in PROVIDERS:
            raise DecalError(f"Unknown image service '{name}'. Choose one of: {', '.join(PROVIDERS)}.")
        return name, PROVIDERS[name]
    for name, service in PROVIDERS.items():
        if service.ready():
            return name, service
    raise DecalError(
        "No image service is set up. Put an OpenAI key in the file .env, or start Stable Diffusion WebUI with --api. "
        "Pictures from this PC and drawings made as SVG work without one."
    )
