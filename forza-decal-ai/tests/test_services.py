"""Art from image services: what is sent, what comes back, and what happens when it is no good."""
import json

import numpy as np
import pytest
from conftest import MASK, drawing, painted_by_ai, png, sent_picture
from PIL import Image, ImageDraw

from decal_ai import files, providers
from decal_ai.errors import DecalError
from decal_ai.studio import colors_of

EMPTY = Image.new("RGB", (1024, 1024), "white")


def cut_off():
    return drawing().crop((330, 0, 1024, 1024)).resize((1024, 1024))


# --- the services themselves -------------------------------------------------------

def test_openai_create(service):
    service.answers = [EMPTY]
    providers.PROVIDERS["openai"].create("An oni", "wide", "high")
    path, headers, body = service.requests[0]
    assert path == "/v1/images/generations" and headers["Authorization"] == "Bearer k"
    assert (body["size"], body["quality"], body["background"]) == ("1536x1024", "high", "transparent")
    assert body["prompt"].startswith("An oni. ") and "images" not in body


def test_openai_edit_sends_the_picture(service):
    service.answers = [EMPTY]
    providers.PROVIDERS["openai"].edit(png(EMPTY), "Add horns")
    path, _, body = service.requests[0]
    assert path == "/v1/images/edits" and sent_picture(body).size == (1024, 1024)
    assert "Add horns" in body["prompt"] and "Keep everything else exactly as it is" in body["prompt"]


def test_stable_diffusion(service, monkeypatch):
    monkeypatch.setenv("SD_WEBUI_URL", service.url)
    service.answers = [EMPTY, EMPTY]
    local = providers.PROVIDERS["sdwebui"]
    local.create("An oni", "tall")
    local.edit(b"picture", "Add horns")
    (path, _, new), (path_of_edit, _, change) = service.requests
    assert path == "/sdapi/v1/txt2img" and (new["width"], new["height"]) == (1024, 1536)
    assert path_of_edit == "/sdapi/v1/img2img" and len(change["init_images"]) == 1


@pytest.mark.parametrize("answer, message", [
    ((400, {"error": {"message": "billing limit reached"}}), "HTTP 400.: billing limit reached"),
    ((500, ["oops"]), "HTTP 500.: ..oops"),
    ((200, {"data": []}), "without an image"),
])
def test_trouble_with_the_service_is_told_in_its_own_words(service, answer, message):
    service.answers = [answer]
    with pytest.raises(DecalError, match=message):
        providers.PROVIDERS["openai"].create("x")


def test_choosing_a_service(monkeypatch):
    with pytest.raises(DecalError, match="No image service is set up"):
        providers.choose()
    monkeypatch.setenv("OPENAI_API_KEY", "k")
    assert providers.choose()[0] == "openai" and providers.choose("sdwebui")[0] == "sdwebui"
    monkeypatch.setenv("IMAGE_PROVIDER", "nope")
    with pytest.raises(DecalError, match="Unknown image service 'nope'"):
        providers.choose()


# --- making a decal ---------------------------------------------------------------------

def test_create(studio, service):
    studio.add_style("Loves neon.")
    service.answers = [painted_by_ai(drawing())]
    decal = studio.create("Cyberpunk oni mask.", name="Oni")
    assert decal.id == "oni" and decal.version["what"] == "Created from: Cyberpunk oni mask."
    assert decal.version["notes"] == [] and len(colors_of(decal.art())) == 3
    assert service.prompts[0].startswith("Cyberpunk oni mask. Loves neon. Flat vector sticker design")
    assert Image.open(decal.path("source.png")).size == (1024, 1024)


def test_bad_pictures_are_asked_for_again_with_what_to_fix(studio, service):
    service.answers = [EMPTY, cut_off(), painted_by_ai(drawing())]
    decal = studio.create("Oni")
    assert decal.version["notes"] == [] and len(service.requests) == 3
    assert "plain, solid white background" in service.prompts[1]
    assert "Show the whole design" in service.prompts[2]
    assert any("cut off" in line for line in studio.said)


def test_the_best_try_is_kept_and_its_faults_are_noted(studio, service):
    service.answers = [EMPTY, cut_off(), cut_off()]
    decal = studio.create("Oni")
    assert "cut off at the left" in decal.version["notes"][0]


def test_nothing_usable_leaves_nothing_behind(studio, service):
    service.answers = [EMPTY] * 3
    with pytest.raises(DecalError, match="no usable picture in 3 tries. Nothing is left"):
        studio.create("Oni")
    assert studio.decals() == []


def test_a_service_error_after_a_usable_try_keeps_that_one(studio, service):
    service.answers = [cut_off(), (429, {"error": {"message": "slow down"}})]
    assert "cut off" in studio.create("Oni").version["notes"][0]


def test_paid_pictures_have_a_daily_limit(studio, service, monkeypatch):
    monkeypatch.setenv("MAX_PAID_IMAGES_PER_DAY", "3")
    service.answers = [cut_off()] * 5
    studio.create("Oni")  # three tries
    with pytest.raises(DecalError, match="limit of 3 paid pictures"):
        studio.create("Oni")
    assert len(service.requests) == 3
    files.write_json(studio.folder / "usage.json", {"2020-01-01": 99})  # another day
    studio.create("Oni")
    monkeypatch.setenv("MAX_PAID_IMAGES_PER_DAY", "few")
    with pytest.raises(DecalError, match="whole number"):
        studio.create("Oni")


def test_local_pictures_have_no_limit(studio, service, monkeypatch):
    monkeypatch.setenv("SD_WEBUI_URL", service.url)
    monkeypatch.setenv("MAX_PAID_IMAGES_PER_DAY", "0")
    service.answers = [painted_by_ai(drawing())]
    assert studio.create("Oni", provider="sdwebui").number == 1


def test_no_description(studio, service):
    with pytest.raises(DecalError, match="Describe the decal first"):
        studio.create("  ")
    assert service.requests == []


# --- changing one -------------------------------------------------------------------------

def with_a_dot(body):
    """What an image service does with 'add a green dot': redraw everything, a little off, plus the dot."""
    sent = sent_picture(body)
    picture = Image.new("RGBA", sent.size, "white")
    picture.alpha_composite(sent)
    ImageDraw.Draw(picture).ellipse((490, 430, 650, 590), fill="#00c853")
    return painted_by_ai(picture)


def test_change_touches_only_what_was_asked_for(studio, service):
    decal = studio.draw(MASK, "mask")
    service.answers = [with_a_dot]
    changed = studio.change(decal, "Add a green dot.")
    assert (changed.number, changed.version["what"]) == (2, "Changed: Add a green dot")
    assert "the rest is exactly as before" in changed.version["notes"][0]
    old, new = (np.asarray(d.art().image).astype(int) for d in (decal, changed))
    assert old.shape == new.shape
    differs = (old != new).any(axis=2)
    ys, xs = np.nonzero(differs)
    assert 0.005 < differs.mean() < 0.05
    assert np.ptp(xs) < 0.2 * old.shape[1] and np.ptp(ys) < 0.3 * old.shape[0]


def test_an_unchanged_picture_is_not_a_new_version(studio, service):
    decal = studio.draw(MASK, "mask")
    service.answers = [lambda body: painted_by_ai(sent_picture(body))] * 2
    with pytest.raises(DecalError, match="left the picture as it was"):
        studio.change(decal, "Make it nicer")
    assert studio.find("mask").number == 1 and len(service.requests) == 2


def test_a_completely_new_picture_is_taken_whole(studio, service):
    decal = studio.draw(MASK, "mask")
    other = Image.new("RGB", (1024, 1024), "white")
    ImageDraw.Draw(other).polygon([(512, 60), (960, 900), (60, 900)], fill="#5e35b1")
    service.answers = [other]
    changed = studio.change(decal, "Make it a triangle")
    assert [color for color, _ in colors_of(changed.art())] == ["#5e35b1"]
    assert "redrew the whole design" in changed.version["notes"][0]


def test_a_picture_of_another_shape_is_not_stretched(studio, service):
    decal = studio.draw(MASK, "mask")
    other = Image.new("RGB", (1024, 1024), "white")
    ImageDraw.Draw(other).ellipse((200, 200, 800, 800), fill="#5e35b1")
    service.answers = [other]
    changed = studio.change(decal, "Make it a ball")
    assert service.requests[0][2]["size"] == "1536x1024"
    left, top, right, bottom = changed.art().image.getbbox()
    assert right - left == pytest.approx(bottom - top, rel=0.02)


def test_a_failed_change_leaves_the_decal_and_its_build_alone(studio, service):
    decal = studio.draw(MASK, "mask")
    studio.build(decal, "max")
    service.answers = [(500, {"error": {"message": "overloaded"}})]
    with pytest.raises(DecalError, match="overloaded"):
        studio.change(decal, "Add horns")
    assert studio.status(decal)["state"] == "building" and studio.find("mask").number == 1
    json.dumps(studio.status(decal))
