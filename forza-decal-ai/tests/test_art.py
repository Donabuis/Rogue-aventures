"""From any picture to clean, flat art."""
import numpy as np
import pytest
from conftest import MASK, drawing, painted_by_ai
from PIL import Image, ImageDraw, ImageFilter

from decal_ai import cleanup, flatten, svg
from decal_ai.errors import DecalError


def colors(flat):
    return {"#%02x%02x%02x" % tuple(color) for color in flat.palette}


# --- background and size ------------------------------------------------------

def test_plain_background_goes_but_enclosed_white_stays():
    image = Image.new("RGB", (400, 400), "white")
    draw = ImageDraw.Draw(image)
    draw.ellipse((100, 100, 300, 300), fill="black")
    draw.ellipse((160, 160, 240, 240), fill="white")
    art = np.asarray(cleanup.prepare(image).image)
    middle = art.shape[0] // 2
    disc = np.pi * (0.5 * (art[..., 3].max(axis=0) == 255).sum()) ** 2
    assert (art[..., 3] == 255).sum() == pytest.approx(disc, rel=0.02)
    assert tuple(art[middle, middle]) == (255, 255, 255, 255)


@pytest.mark.parametrize("size, longest", [((2600, 1500), 1600), ((300, 200), 1000), ((1200, 900), 1200)])
def test_alpha_is_hard_at_every_size(size, longest):
    alpha = Image.new("L", size)
    ImageDraw.Draw(alpha).ellipse((0, 0, size[0] - 1, size[1] - 1), fill=255)
    image = Image.new("RGBA", size, "red")
    image.putalpha(alpha.filter(ImageFilter.GaussianBlur(9)))
    art = cleanup.prepare(image).image
    pixels = np.asarray(art)
    assert max(art.size) == pytest.approx(longest, rel=0.06) and max(art.size) <= 1600
    assert set(np.unique(pixels[..., 3])) == {0, 255}
    solid = pixels[pixels[..., 3] == 255]
    assert (solid[:, 0] >= 250).all() and (solid[:, 1:3] <= 5).all()  # no dark halo


def test_busy_background_is_refused_unless_kept():
    noise = Image.fromarray(np.random.default_rng(0).integers(0, 255, (100, 100, 3), np.uint8))
    with pytest.raises(DecalError, match="not one plain color"):
        cleanup.prepare(noise)
    assert cleanup.prepare(noise, keep_background=True).image.getextrema()[3] == (255, 255)


def test_empty_picture_is_refused():
    with pytest.raises(cleanup.Unusable, match="Nothing is left"):
        cleanup.judge(Image.new("RGB", (500, 500), "white"))


# --- judging ----------------------------------------------------------------------

def test_good_art_has_no_problems():
    assert cleanup.judge(painted_by_ai(drawing()), generated=True).problems == []


def test_cut_off_art_is_noticed_only_when_it_was_generated():
    cut = drawing().crop((0, 0, 512, 1024))
    assert "cut off at the right" in cleanup.judge(cut, generated=True).problems[0].text
    assert cleanup.judge(cut).problems == []


@pytest.mark.parametrize("background", ["white", "navy"])
@pytest.mark.parametrize("width", [1, 3])
def test_hairlines_never_vanish_without_a_word(background, width):
    image = Image.new("RGB", (1200, 1200), "white")
    draw = ImageDraw.Draw(image)
    draw.rectangle((200, 200, 600, 1000), fill="navy")
    draw.rectangle((620, 200, 1000, 1000), fill=background)
    for x in range(640, 1000, 14):
        draw.line((x, 220, x, 980), fill="red", width=width)
    assert any("hairlines" in p.text for p in cleanup.judge(image).problems)


@pytest.mark.parametrize("width", [6, 12])
def test_a_thin_gray_outline_keeps_its_width(width):
    # On a white background, gray is just what a blurred black edge looks like as well.
    image = Image.new("RGB", (1200, 1200), "white")
    draw = ImageDraw.Draw(image)
    draw.ellipse((200, 200, 1000, 1000), fill="#c0c0c0")
    draw.ellipse((200 + width, 200 + width, 1000 - width, 1000 - width), fill="black")
    flat = cleanup.judge(image).flat
    middle = flat.labels[flat.labels.shape[0] // 2]
    gray = int(flat.palette[:, 0].argmax())
    assert len(flat.palette) == 2
    assert (middle == gray).sum() / 2 == pytest.approx(width * flat.image.width / 850, abs=1.5)


# --- flat colors ------------------------------------------------------------------

def test_noise_and_soft_edges_become_exactly_the_colors_that_were_meant():
    art = cleanup.judge(painted_by_ai(drawing()).filter(ImageFilter.GaussianBlur(1.2))).flat
    assert len(art.palette) == 3 and not art.shaded
    for wanted in ("d62828", "fcbf49", "111111"):
        near = np.abs(art.palette.astype(int) - np.frombuffer(bytes.fromhex(wanted), np.uint8)).max(axis=1).min()
        assert near <= 4
    clean = cleanup.judge(drawing()).flat  # the same picture without the damage
    same = clean.image.resize(art.image.size, Image.Resampling.NEAREST)
    differs = np.abs(np.asarray(same).astype(int) - np.asarray(art.image)).max(axis=2) > 12
    assert differs.mean() < 0.02


def test_a_blended_edge_does_not_become_a_rim_of_a_third_color():
    # Between black and light green lies dark green, which this design also uses elsewhere.
    big = Image.new("RGB", (1200, 1200), "white")
    draw = ImageDraw.Draw(big)
    draw.ellipse((150, 150, 1050, 1050), fill="#000000")
    draw.ellipse((300, 300, 900, 900), fill="#60e060")
    draw.rectangle((560, 560, 640, 640), fill="#307030")
    art = cleanup.judge(big.filter(ImageFilter.GaussianBlur(2))).flat
    dark = int(np.abs(art.palette.astype(int) - (0x30, 0x70, 0x30)).sum(axis=1).argmin())
    square = (art.labels == dark)
    ys, xs = np.nonzero(square)
    assert len(art.palette) == 3
    assert np.ptp(xs) < 0.12 * art.image.width and np.ptp(ys) < 0.12 * art.image.width


def test_shaded_art_keeps_many_shades():
    across, down = np.meshgrid(np.linspace(30, 250, 900), np.linspace(30, 250, 600))
    image = Image.fromarray(np.stack([across, down, 255 - across], axis=2).astype(np.uint8))
    art = cleanup.judge(image, keep_background=True)
    assert art.flat.shaded and flatten.FEW < len(art.flat.palette) <= flatten.MANY
    assert any("shading" in p.text for p in art.problems)


# --- moving and combining flat art --------------------------------------------------

def test_four_quarter_turns_change_nothing():
    art = flatten.from_art(cleanup.judge(drawing()).flat.image)
    turned = art
    for _ in range(4):
        turned = flatten.turn(turned, 90)
    assert (turned.labels == art.labels).all()
    right = flatten.turn(art, 90)
    assert right.image.size == art.image.size[::-1]
    assert (right.labels == np.rot90(art.labels, -1)).all()  # clockwise


def test_turning_and_resizing_never_mix_colors():
    art = cleanup.judge(drawing()).flat
    assert colors(flatten.from_art(flatten.turn(art, 33).image)) == colors(art)
    assert colors(flatten.from_art(flatten.resize(art, 333, 250).image)) == colors(art)


def test_an_edited_picture_keeps_everything_that_was_not_edited():
    old = flatten.flatten(cleanup.judge(drawing()).flat.image)
    edited = old.image.copy()
    box = [round(v * old.image.width) for v in (0.15, 0.3, 0.3, 0.45)]
    ImageDraw.Draw(edited).ellipse(box, fill="#00ff66")
    new, share = flatten.only_real_changes(old, flatten.flatten(painted_by_ai(edited)))
    differs = np.abs(np.asarray(new.image).astype(int) - np.asarray(old.image)).max(axis=2) > 0
    ys, xs = np.nonzero(differs)
    slack = old.image.width / 50
    assert box[0] - slack < xs.min() and xs.max() < box[2] + slack
    assert box[1] - slack < ys.min() and ys.max() < box[3] + slack
    assert differs.sum() == pytest.approx(np.pi / 4 * (box[2] - box[0]) * (box[3] - box[1]), rel=0.1)
    assert 0.02 < share < 0.2


def test_a_picture_that_only_got_noisy_counts_as_unchanged():
    old = flatten.flatten(cleanup.judge(drawing()).flat.image)
    new, share = flatten.only_real_changes(old, flatten.flatten(painted_by_ai(old.image)))
    assert share < 0.002 and (np.asarray(new.image) == np.asarray(old.image)).mean() > 0.999


# --- SVG -----------------------------------------------------------------------------

@pytest.mark.parametrize("text", [
    MASK,
    f"Here is your decal:\n```svg\n{MASK}\n```\nEnjoy!",
    '<circle cx="500" cy="500" r="300" fill="red"/><rect x="450" y="450" width="100" height="100"/>',
    '<?xml version="1.0"?><!DOCTYPE svg><svg xmlns="http://www.w3.org/2000/svg" width="50" height="50">'
    '<path d="M5 5h40v40z"/></svg>',
])
def test_svg_the_way_chat_models_write_it(text):
    image = svg.draw(text, 800)
    assert max(image.size) >= 800 and image.getbbox()


@pytest.mark.parametrize("text, problem", [
    ("a nice dragon", "not SVG"),
    ("<svg><circle></svg>", "mistake"),
    ('<svg viewBox="0 0 1000 1"><rect width="9" height="1"/></svg>', "long and thin"),
])
def test_bad_svg_says_what_is_wrong(text, problem):
    with pytest.raises(DecalError, match=problem):
        svg.draw(text, 500)


def test_shapes_that_stick_out_of_the_frame_are_kept():
    image = svg.draw('<svg viewBox="0 0 100 100"><circle cx="0" cy="50" r="15" fill="red"/></svg>', 700)
    left, top, right, bottom = image.getbbox()
    assert right - left == pytest.approx(bottom - top, abs=2)  # the whole circle, not half of it


def test_text_that_would_vanish_is_reported(monkeypatch):
    text = '<svg viewBox="0 0 400 200" font-family="Arial, sans-serif"><rect width="400" height="200"/>' \
           '<text x="20" y="80" font-size="60" fill="{}">No.</text>' \
           '<g><text x="200" y="150" font-size="99" fill="#ffd60a"><tspan>27</tspan></text></g></svg>'
    assert (255, 214, 10, 255) in {color for _, color in svg.draw(text.format("white"), 500).getcolors(1 << 20)}
    with pytest.raises(DecalError, match="The text 'No.' does not show"):
        svg.draw(text.format("black"), 500)
    import resvg_py

    real = resvg_py.svg_to_bytes
    monkeypatch.setattr(resvg_py, "svg_to_bytes", lambda **options: real(**options, skip_system_fonts=True))
    with pytest.raises(DecalError, match="may not have its font"):
        svg.draw(text.format("white"), 500)
    with pytest.raises(DecalError, match="may not have its font"):
        svg.overlay(text.format("white"), 1000, 500, 1)


def test_svg_cannot_read_files(tmp_path):
    Image.new("RGB", (50, 50), "red").save(tmp_path / "secret.png")
    path = tmp_path / "secret.png"
    text = f'<svg viewBox="0 0 100 100"><image href="{path}" width="50" height="50"/>' \
           f'<image xlink:href="file://{path}" width="50" height="50"/><rect x="90" y="90" width="9" height="9"/></svg>'
    assert (255, 0, 0, 255) not in {color for _, color in svg.draw(text, 500).getcolors(1 << 20)}


def test_overlay_uses_canvas_coordinates_and_has_room_on_every_side():
    image = svg.overlay('<svg><rect x="250" y="-100" width="100" height="50" fill="red"/></svg>', 1200, 600, 1.2)
    assert image.size == (2400, 1200)
    assert image.getbbox() == (600 + 300, 300 - 120, 600 + 420, 300 - 60)
