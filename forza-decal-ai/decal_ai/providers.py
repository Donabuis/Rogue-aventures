"""Prompt -> PNG bytes. Two backends: OpenAI's image API and a local SD WebUI."""
import base64
import json
import os
import urllib.error
import urllib.request

from .errors import DecalError

SIZES = {"square": (1024, 1024), "wide": (1536, 1024), "tall": (1024, 1536)}

STYLE = (
    "Flat vector sticker design: bold clean outlines, a small palette of solid high-contrast "
    "colors, large simple shapes. No gradients, no texture, no noise, no soft glow, no drop "
    "shadow, no mockup, no scenery. One centered design, fully inside the frame."
)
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
        raise DecalError(f"Image service returned HTTP {exc.code}: {body}") from exc
    except (urllib.error.URLError, TimeoutError) as exc:
        raise DecalError(f"Could not reach {url}: {getattr(exc, 'reason', exc)}") from exc


def openai(prompt, shape="square", quality="medium"):
    key = os.environ.get("OPENAI_API_KEY")
    if not key:
        raise DecalError("OPENAI_API_KEY is not set. Copy .env.example to .env and put your key there.")
    base = os.environ.get("OPENAI_BASE_URL", "https://api.openai.com/v1").rstrip("/")
    width, height = SIZES[shape]
    reply = _post(
        f"{base}/images/generations",
        {
            "model": os.environ.get("OPENAI_IMAGE_MODEL", "gpt-image-2.6-sunburst"),
            "prompt": f"{prompt}. {STYLE} Transparent background.",
            "size": f"{width}x{height}",
            "quality": quality,
            "background": "transparent",
            "output_format": "png",
        },
        {"Authorization": f"Bearer {key}"},
    )
    return _decode(reply, lambda r: r["data"][0]["b64_json"])


def sdwebui(prompt, shape="square", quality="medium"):
    base = os.environ.get("SD_WEBUI_URL", "http://127.0.0.1:7860").rstrip("/")
    width, height = SIZES[shape]
    reply = _post(
        f"{base}/sdapi/v1/txt2img",
        {
            "prompt": f"{prompt}. {STYLE} Isolated on a plain solid white background.",
            "negative_prompt": SD_NEGATIVE,
            "width": width,
            "height": height,
            "steps": {"low": 20, "medium": 28, "high": 40}[quality],
        },
    )
    return _decode(reply, lambda r: r["images"][0])


def _decode(reply, pick):
    try:
        return base64.b64decode(pick(reply))
    except (KeyError, IndexError, TypeError, ValueError) as exc:
        raise DecalError("Image service replied without an image.") from exc


PROVIDERS = {"openai": openai, "sdwebui": sdwebui}
