"""Decals on disk: making, changing, undoing, building, and handing over finished files."""
import json
import shutil
import threading
import time

import numpy as np
import pytest
from conftest import MASK, drawing
from PIL import Image, ImageDraw

from decal_ai import build, cleanup, files, geometry, look
from decal_ai.errors import DecalError
from decal_ai.studio import Studio, colors_of


# The same colors as MASK, but all of it ellipses, so perfect layers for it are known.
ELLIPSES = """<svg viewBox="0 0 400 300"><ellipse cx="130" cy="150" rx="120" ry="130" fill="#111111"/>
<ellipse cx="130" cy="150" rx="100" ry="110" fill="#d62828"/>
<ellipse cx="330" cy="150" rx="60" ry="140" fill="#fcbf49"/></svg>"""


@pytest.fixture(scope="session")
def finished_folder(tmp_path_factory):
    """One decal called mask with finished layers, made once and copied by every test that needs it."""
    folder = tmp_path_factory.mktemp("finished") / "out"
    studio = Studio(folder)
    finish(studio, studio.draw(ELLIPSES, "Mask"))
    return folder


def finish(studio, decal):
    """Give a decal made of plain ellipses its layers, without a fitter."""
    flat = decal.art()
    layers = []
    for index in np.argsort(flat.palette.sum(axis=1)):  # the black one lies below the others
        left, top, right, bottom = Image.fromarray(flat.labels == index).getbbox()
        layers.append({"type": 16, "color": [*map(int, flat.palette[index]), 255], "score": 0,
                       "data": [(left + right) / 2, (top + bottom) / 2, (right - left) / 2, (bottom - top) / 2, 0]})
    design = geometry.settle(geometry.with_layers(geometry.empty(*flat.image.size), layers))
    return studio._finished(decal, decal.number, design, build.report_on(design, flat, "auto", None, 1))


@pytest.fixture
def mask(finished_folder, studio):
    """The finished decal, in the folder of this test."""
    shutil.copytree(finished_folder, studio.folder, dirs_exist_ok=True)
    return studio.find("mask")


def picture(decal, name="art.png"):
    return np.asarray(Image.open(decal.path(name)).convert("RGBA")).astype(int)


def ready(studio):
    return sorted(path.name for path in (studio.folder / "ready").glob("*"))


def is_ready(studio, decal):
    """The file to import is there, is the current version, and has everything the importer needs."""
    path = studio.ready_file(decal)
    design = geometry.load(path)
    geometry.check(design)
    return design["shapes"] == decal.layers()["shapes"]


# --- making ---------------------------------------------------------------------------

def test_drawing_a_decal(studio):
    decal = studio.draw(MASK, "Oni Mask!")
    assert decal.id == "oni-mask" and decal.record["name"] == "Oni Mask!" and decal.number == 1
    assert {color for color, _ in colors_of(decal.art())} == {"#d62828", "#fcbf49", "#111111"}
    assert decal.path("design.svg").read_text() == MASK and decal.path("source.png").is_file()
    assert studio.status(decal) == {"state": "not built"} and ready(studio) == []


def test_drawing_again_makes_a_new_version(studio):
    first = studio.draw(MASK, "mask")
    second = studio.draw(MASK.replace("#d62828", "#00aa55"), decal=first)
    assert (second.id, second.number, second.version["from"]) == ("mask", 2, 1)
    assert "#00aa55" in dict(colors_of(second.art()))


def test_names_never_clash(studio):
    art = cleanup.judge(drawing())
    ids = [studio._new(name, art, "Drawn").id for name in ("CON", "ready", "???", "ünï", "mask", "mask")]
    assert ids == ["con-2", "ready-2", "decal", "n", "mask", "mask-2"]


def test_a_picture_from_the_pc(studio, tmp_path):
    path = tmp_path / "My Logo.PNG"
    drawing().save(path)
    assert studio.bring_in(f'"{path}"').id == "my-logo"  # Explorer's "copy as path" adds quotes
    (tmp_path / "text.png").write_text("not a picture")
    with pytest.raises(DecalError, match="not a readable picture"):
        studio.bring_in(tmp_path / "text.png")
    with pytest.raises(DecalError, match="Could not read"):
        studio.bring_in(tmp_path / "missing.png")


def test_finished_layers_from_another_tool(studio, tmp_path):
    layers = [{"type": 16, "data": [200 + 40 * i, 300, 100, 150, 10 * i], "color": [30 * i, 90, 200, 180], "score": 0}
              for i in range(8)]
    path = tmp_path / "other tool.json"
    path.write_text(json.dumps(geometry.with_layers(geometry.empty(700, 600), layers)))
    decal = studio.bring_in(path)
    assert studio.status(decal)["layers"] == 8 and is_ready(studio, decal)
    assert decal.starting_layers() is None  # see-through layers cannot be continued by the fitter
    turned = studio.adjust(decal, rotate=90)
    assert is_ready(studio, turned) and geometry.size(turned.layers())[0] < geometry.size(turned.layers())[1]


def test_finding(studio, mask):
    studio.draw(MASK, "Wolf Head")
    studio.draw(MASK, "Wolf Tail")
    assert studio.find().id == studio.find("latest").id == "wolf-tail"
    assert studio.find("head").id == "wolf-head" and studio.find("Wolf Tail").id == "wolf-tail"
    with pytest.raises(DecalError, match="Several decals match 'wolf'. Choose: wolf-tail, wolf-head"):
        studio.find("wolf")
    with pytest.raises(DecalError, match="no decal called 'cat'. Choose: wolf-tail"):
        studio.find("cat")


def test_an_empty_folder_says_so(studio):
    with pytest.raises(DecalError, match="no decals yet"):
        studio.find()


# --- exact changes -----------------------------------------------------------------------

def test_recolor_keeps_the_layers_finished(studio, mask):
    before = mask.layers()
    decal = studio.adjust(mask, recolor=[("#d62828", "#00b4d8"), ("orange", "white")])
    assert {color for color, _ in colors_of(decal.art())} == {"#00b4d8", "#ffffff", "#111111"}
    assert studio.status(decal)["state"] == "built" and is_ready(studio, decal)
    assert [s["data"] for s in decal.layers()["shapes"]] == [s["data"] for s in before["shapes"]]
    used = {tuple(s["color"][:3]) for s in decal.layers()["shapes"][1:]}
    assert used == {(0, 180, 216), (255, 255, 255), (17, 17, 17)}


def test_recolor_only_accepts_colors_of_the_decal(studio, mask):
    with pytest.raises(DecalError, match="blue is not a color of this decal. Its colors are: #d62828"):
        studio.adjust(mask, recolor=[("blue", "red")])
    with pytest.raises(DecalError, match="is not a color like"):
        studio.adjust(mask, recolor=[("#d62828", "reddish")])
    assert studio.find("mask").number == 1  # nothing was saved


def test_mirror(studio, mask):
    decal = studio.adjust(mask, mirror=True)
    assert (picture(decal) == picture(mask)[:, ::-1]).all()
    assert studio.status(decal)["match"] >= studio.status(studio.undo(decal))["match"] - 1


@pytest.mark.parametrize("degrees", [90, 25, -140])
def test_turning_keeps_the_layers_finished(studio, mask, degrees):
    before = studio.status(mask)["match"]
    decal = studio.adjust(mask, rotate=degrees)
    status = studio.status(decal)
    assert status["state"] == "built" and status["match"] >= before - 2 and is_ready(studio, decal)
    if degrees == 90:
        assert decal.art().image.getbbox()[3] > decal.art().image.getbbox()[2]  # now taller than wide


def test_nothing_to_adjust(studio, mask):
    with pytest.raises(DecalError, match="Nothing to adjust"):
        studio.adjust(mask, rotate=360)


# --- painting -----------------------------------------------------------------------------

def test_painting_inside_changes_only_that_place(studio, mask):
    decal = studio.paint(mask, '<svg><circle cx="300" cy="300" r="40" fill="#ffffff"/></svg>')
    old, new = picture(mask), picture(decal)
    assert old.shape == new.shape
    ys, xs = np.nonzero((old != new).any(axis=2))
    unit = max(old.shape) / 1000
    assert xs.min() / unit == pytest.approx(260, abs=3) and ys.max() / unit == pytest.approx(340, abs=3)
    assert decal.path("start.json").is_file() and studio.status(decal)["state"] == "not built"


def test_painting_outside_makes_room(studio, mask):
    decal = studio.paint(mask, '<svg><rect x="1050" y="100" width="100" height="100" fill="#0000ff"/></svg>')
    colors = dict(colors_of(decal.art()))
    assert "#0000ff" in colors and len(colors) == 4
    blue, red = ((picture(decal)[..., :3] == color).all(axis=2) for color in ((0, 0, 255), (214, 40, 40)))
    assert np.nonzero(blue)[1].min() > np.nonzero(red)[1].max()
    # The layers moved along with the picture they belong to, so they fit it as well as before.
    before = build.report_on(mask.layers(), mask.art(), "auto", None, 0)["match"]
    moved = geometry.load(decal.path("start.json"))
    without_blue = picture(decal)
    without_blue[blue] = 0
    after = build.refine.score(moved, Image.fromarray(without_blue.astype(np.uint8)))["match"]
    assert after == pytest.approx(before, abs=1)


def test_erasing(studio, mask):
    decal = studio.paint(mask, '<svg><rect x="0" y="0" width="520" height="1000"/></svg>', erase=True)
    assert picture(decal)[:, : picture(decal).shape[1] // 2, 3].max() == 0
    assert picture(decal)[:, picture(decal).shape[1] // 2 :, 3].max() == 255
    with pytest.raises(DecalError, match="covers nothing"):
        studio.paint(decal, '<svg><rect x="0" y="0" width="100" height="100"/></svg>', erase=True)
    with pytest.raises(DecalError, match="erase the whole decal"):
        studio.paint(decal, '<svg><rect x="-100" y="-100" width="1300" height="1300"/></svg>', erase=True)


def test_painting_nothing_is_an_error(studio, mask):
    with pytest.raises(DecalError, match="draws nothing"):
        studio.paint(mask, '<svg><circle cx="9000" cy="0" r="5"/></svg>')


def test_combining_two_finished_decals(studio, mask):
    other = studio.draw('<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="48" fill="#2a9d8f"/></svg>', "Dot")
    finish(studio, other)
    both = studio.combine(mask, "dot", x=250, y=350, width=200)
    assert studio.status(both)["state"] == "built" and is_ready(studio, both)
    assert both.layers()["shapes"][-1]["color"][:3] == [42, 157, 143]
    green = np.nonzero((picture(both)[..., :3] == (42, 157, 143)).all(axis=2))
    unit = max(picture(both).shape) / 1000
    assert green[1].mean() / unit == pytest.approx(250, abs=3) and green[0].mean() / unit == pytest.approx(350, abs=3)
    assert studio.find("dot").number == 1  # the other one stays as it is


# --- history ------------------------------------------------------------------------------

def test_undo_and_redo(studio, mask):
    white = studio.adjust(mask, recolor=[("#d62828", "white")])
    turned = studio.adjust(white, rotate=90)
    assert studio.undo(turned).number == 2 and studio.undo(mask).number == 1
    with pytest.raises(DecalError, match="first version"):
        studio.undo("mask")
    assert studio.undo("mask", 3).number == 3 and is_ready(studio, studio.find("mask"))
    with pytest.raises(DecalError, match="no version 9. Versions: 1, 2, 3"):
        studio.undo("mask", 9)
    # A change after an undo branches off; the undone versions stay.
    studio.undo("mask", 1)
    branch = studio.adjust("mask", mirror=True)
    assert (branch.number, branch.version["from"]) == (4, 1) and len(branch.record["versions"]) == 4


def test_the_import_folder_only_holds_finished_current_versions(studio, mask):
    assert ready(studio) == ["mask.json", "mask.png"]
    studio.paint(mask, '<svg><circle cx="300" cy="300" r="40" fill="#fff"/></svg>')
    assert ready(studio) == [] and studio.ready_file(studio.find("mask")) is None
    studio.undo("mask")
    assert ready(studio) == ["mask.json", "mask.png"] and is_ready(studio, studio.find("mask"))


def test_a_crash_while_saving_leaves_the_old_version(studio, mask, monkeypatch):
    def broken(path, value):
        raise OSError("disk full")

    monkeypatch.setattr(files, "write_json", broken)
    with pytest.raises(OSError):
        studio.adjust(mask, mirror=True)
    monkeypatch.undo()
    fresh = Studio(studio.folder)
    assert fresh.find("mask").number == 1 and is_ready(fresh, fresh.find("mask"))
    assert fresh.adjust("mask", mirror=True).number == 2


# --- building ---------------------------------------------------------------------------------

def test_building_from_start_to_finish(studio):
    decal = studio.build(studio.draw(MASK, "mask"), "draft")
    assert studio.status(decal)["state"] == "building"
    assert studio.build("mask", "draft").id == "mask"  # joins the running build
    assert len(studio.jobs) == 1
    status = studio.wait(decal, 60)
    assert status["state"] == "built" and status["match"] > 90 and status["layers"] <= 500
    decal = studio.find("mask")
    assert is_ready(studio, decal) and not decal.path("work").exists()
    assert decal.path("preview.png").is_file()


def test_a_build_ends_when_the_art_changes(studio):
    decal = studio.draw(MASK, "mask")
    studio.build(decal)
    changed = studio.adjust(decal, recolor=[("#d62828", "#123456")])
    assert changed.number == 2 and studio.status(changed)["state"] != "building"
    assert not files.is_held(changed.path("work", 1) / "lock")


def test_another_program_sees_and_stops_a_build(studio):
    decal = studio.draw(MASK, "mask")
    other = Studio(studio.folder)
    studio.build(decal, "max")
    until = time.monotonic() + 30
    while other.status("mask").get("layers", 0) < 120 and time.monotonic() < until:
        time.sleep(0.05)
    assert other.status("mask")["state"] == "building"
    assert other.build("mask").id == "mask" and not other.jobs  # joins instead of building twice
    assert other.stop("mask")
    status = other.wait("mask", 30)
    assert status["state"] == "built" and status["ended_early"] == "Stopped."
    assert not other.stop("mask")


def test_an_interrupted_build_continues(studio):
    decal = studio.draw(MASK, "mask")
    first = Studio(studio.folder)
    reached = threading.Event()
    first.log = lambda text: "match" in text and reached.set()
    first.build(decal, "max")
    assert reached.wait(60)
    first.close()  # the program ends in the middle
    assert studio.status(decal) == {"state": "not built"}
    saved = geometry.layer_count(geometry.load(decal.path("work") / "progress.json"))
    studio.build(decal, "draft")
    seen = studio.wait(decal, 60)
    assert seen["state"] == "built" and saved > 100


def test_a_failed_build_says_why(studio, fitter):
    fitter(*["refuse"] * 4)
    decal = studio.build(studio.draw(MASK, "mask"))
    status = studio.wait(decal, 30)
    assert status["state"] == "not built" and "no OpenCL device" in status["error"]
    assert "no OpenCL device" in look.describe(look.summary(studio, decal))
    studio.build(decal, "draft")  # and it can simply be tried again
    assert studio.wait(decal, 60)["state"] == "built"


def test_a_poor_unfinished_build_is_not_offered(studio, mask):
    flat = mask.art()
    few = geometry.with_layers(mask.layers(), mask.layers()["shapes"][1:2])
    studio._finished(mask, 1, few, build.report_on(few, flat, "auto", "Stopped.", 1))
    decal = studio.find("mask")
    assert ready(studio) == [] and studio.status(decal)["state"] == "built"
    assert "Not offered for import" in look.describe(look.summary(studio, decal))


def test_only_a_higher_detail_builds_finished_layers_again(studio, mask):
    assert studio.is_finished(mask, "auto") and studio.is_finished(mask, "draft")
    assert not studio.is_finished(mask, "max")
    studio.build(mask, "auto")
    assert not studio.jobs


def test_sharpen_checks_the_area(studio, mask):
    for area, problem in (([2000, 0, 50, 50], "outside the canvas"), (["a", 0, 1, 1], "four numbers"),
                          ([0, 0, 10], "four numbers"), ([float("nan"), 0, 50, 50], "four numbers")):
        with pytest.raises(DecalError, match=problem):
            studio.build(mask, area=area)
    fresh = studio.draw(MASK, "other")
    with pytest.raises(DecalError, match="Build the layers first"):
        studio.build(fresh, area=[0, 0, 100, 100])


def test_two_builds_take_turns_on_the_graphics_card(studio):
    first, second = studio.draw(MASK, "one"), studio.draw(MASK, "two")
    studio.build(first, "max")
    studio.build(second, "draft")
    until = time.monotonic() + 10
    while "another build" not in studio.status(second).get("message", "") and time.monotonic() < until:
        time.sleep(0.05)
    assert "another build" in studio.status(second)["message"]
    studio.stop(first)
    assert studio.wait(second, 60)["state"] == "built"


# --- the user's taste ----------------------------------------------------------------------------

def test_style_notes(studio):
    assert studio.style() == ""
    studio.add_style("Loves neon  on black.")
    studio.add_style("Loves neon on black.")
    studio.add_style("No skulls.")
    assert studio.style() == "Loves neon on black. No skulls."
    for bad in ("", "x" * 201):
        with pytest.raises(DecalError):
            studio.add_style(bad)


# --- showing ------------------------------------------------------------------------------------

def test_pictures_for_people_and_ais(studio, mask):
    art, layers = look.picture(mask, "art"), look.picture(mask)
    assert max(art.size) == 1000 and art.size == layers.size
    both = look.picture(mask, "compare", grid=True)
    assert both.width == 2 * art.width + 16
    zoomed = look.picture(mask, "layers", area=[100, 100, 200, 100])
    assert zoomed.width == 1000 and zoomed.height == pytest.approx(500, abs=5)
    with pytest.raises(DecalError, match="outside the canvas"):
        look.picture(mask, "art", area=[1500, 0, 100, 100])
    with pytest.raises(DecalError, match="no finished layers"):
        look.picture(studio.draw(MASK, "new"), "layers")


def test_letter_map(studio, mask):
    text = look.letter_map(mask)
    rows = [line.split()[1] for line in text.splitlines()[1:-1]]
    assert {len(row) for row in rows} == {60}
    middle = rows[len(rows) // 2]
    assert "A" in middle and "B" in middle and middle.startswith(".")
    assert "A=#d62828" in text


def test_summary_is_plain_data(studio, mask):
    facts = look.summary(studio, mask)
    json.dumps(facts)
    assert facts["layers"]["state"] == "built" and facts["import_file"].endswith("mask.json")
    assert max(facts["canvas"]) == 1000 and max(facts["layers"]["worst_area"]) <= 1000


def test_a_design_with_a_drawn_background(studio, tmp_path):
    image = Image.new("RGB", (900, 600), "#202040")
    ImageDraw.Draw(image).ellipse((200, 100, 700, 500), fill="#ffb703")
    image.save(tmp_path / "scene.png")
    without = studio.bring_in(tmp_path / "scene.png", "without")
    kept = studio.bring_in(tmp_path / "scene.png", "kept", keep_background=True)
    assert len(colors_of(without.art())) == 1 and len(colors_of(kept.art())) == 2
