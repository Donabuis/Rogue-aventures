"""Running the fitter and getting a finished design out of it, whatever the driver does."""
import json
import threading
import time

import numpy as np
import pytest
from PIL import Image, ImageDraw

from decal_ai import build, flatten, geometry
from decal_ai import fitter as fitter_module
from decal_ai.errors import DecalError, Stopped
from decal_ai.fitter import Effort, FitterFailed


@pytest.fixture
def art(tmp_path):
    """A small finished artwork: a red disc with a white eye, and a yellow bar."""
    image = Image.new("RGBA", (600, 400))
    draw = ImageDraw.Draw(image)
    draw.ellipse((40, 60, 320, 340), fill="#d62828")
    draw.ellipse((130, 150, 230, 250), fill="#ffffff")
    draw.rectangle((380, 80, 540, 320), fill="#fcbf49")
    path = tmp_path / "art.png"
    image.save(path)
    return path


@pytest.fixture
def small_rounds(monkeypatch):
    monkeypatch.setattr(build, "ROUND", 60)


# The stand-in fitter only draws circles; this is about as close as those get to the art above.
GOOD = 95


def option(run, name):
    return run[run.index(name) + 1] if name in run else None


# --- one run of the fitter ------------------------------------------------------

def test_a_run_ends_at_the_layer_it_was_asked_for(fitter, art, tmp_path):
    seen = []
    path = fitter_run(art, tmp_path, 300, until=40, seed=5, progress=seen.append)
    assert geometry.layer_count(geometry.load(path)) == 40 and seen == list(range(1, 41))
    settings = dict(line.split(" = ") for line in (tmp_path / "fitter.ini").read_text().splitlines())
    assert settings["stopAt"] == "300" and settings["forceOpaqueShapes"] == "true"
    run = fitter.runs()[0]
    assert (option(run, "-seed"), option(run, "-backend"), option(run, "-resume")) == ("5", "opencl", None)


def fitter_run(art, work, total, **options):
    return fitter_module.fit(art, work, total, Effort(1000, 1000), **options)


def test_a_run_can_continue_an_earlier_one(fitter, art, tmp_path):
    first = tmp_path / "first.json"
    first.write_bytes(fitter_run(art, tmp_path, 300, until=40).read_bytes())
    longer = geometry.load(fitter_run(art, tmp_path, 300, until=70, resume=first))
    assert geometry.layer_count(longer) == 70
    assert longer["shapes"][1:41] == geometry.load(first)["shapes"][1:]


def test_a_crash_hands_over_the_last_good_file(fitter, art, tmp_path):
    fitter("crash 150")
    with pytest.raises(FitterFailed, match="device lost") as failure:
        fitter_run(art, tmp_path, 300)
    assert geometry.layer_count(geometry.load(failure.value.checkpoint)) == 100


def test_a_hung_driver_is_noticed_and_ended(fitter, art, tmp_path, monkeypatch):
    monkeypatch.setattr("decal_ai.fitter.STALL_SECONDS", 5)
    fitter("hang 130")
    began = time.monotonic()
    with pytest.raises(FitterFailed, match="stopped responding") as failure:
        fitter_run(art, tmp_path, 300)
    assert time.monotonic() - began < 30
    assert failure.value.checkpoint.name == "fit.100.json"


def test_a_fitter_that_never_exits_does_not_matter(fitter, art, tmp_path, monkeypatch):
    monkeypatch.setattr("decal_ai.fitter.EXIT_SECONDS", 0.5)
    fitter("linger")
    began = time.monotonic()
    assert geometry.layer_count(geometry.load(fitter_run(art, tmp_path, 30))) == 30
    assert time.monotonic() - began < 30


def test_stopping(fitter, art, tmp_path):
    stop = threading.Event()
    with pytest.raises(Stopped) as stopped:
        fitter_run(art, tmp_path, 2000, stop=stop, progress=lambda done: done == 120 and stop.set())
    assert stopped.value.checkpoint.name == "fit.100.json"


def test_an_old_result_never_passes_for_a_new_one(fitter, art, tmp_path):
    fitter_run(art, tmp_path, 20)
    fitter("refuse")
    with pytest.raises(FitterFailed, match="no OpenCL device") as failure:
        fitter_run(art, tmp_path, 20)
    assert failure.value.checkpoint is None and not (tmp_path / "fit.json").exists()


def test_missing_fitter_says_what_to_do(art, tmp_path, monkeypatch):
    monkeypatch.setenv("FITTER_EXE", str(tmp_path / "nothing"))
    with pytest.raises(DecalError, match="setup.bat"):
        fitter_run(art, tmp_path, 10)


# --- a whole build -----------------------------------------------------------------

def test_build(fitter, art, tmp_path, small_rounds):
    seen, said = [], []
    design, report = build.build(art, tmp_path / "work", "draft", progress=lambda *now: seen.append(now),
                                 log=said.append)
    geometry.check(geometry.settle(design))
    assert report["match"] >= GOOD and report["ended_early"] is None
    assert report["layers"] == geometry.layer_count(design) <= 500
    assert report["template_layers"] == max(100, report["layers"] + 4)
    palette = {tuple(layer["color"]) for layer in design["shapes"][1:]}
    assert palette == {(214, 40, 40, 255), (255, 255, 255, 255), (252, 191, 73, 255)}
    assert all(limit == 500 for _, limit, _ in seen) and seen[-1][2] > 0
    assert len(said) >= 2 and "match" in said[0]
    json.dumps(report)


def test_auto_ends_when_more_layers_stop_helping(fitter, art, tmp_path, small_rounds):
    gained = []
    _, report = build.build(art, tmp_path / "work", "auto", log=lambda text: gained.append(float(text.split()[2][:-1])))
    assert report["layers"] < 1500 and report["match"] >= GOOD
    steps = [after - before for before, after in zip([0, *gained], gained)]
    assert all(step >= 0.25 for step in steps[:-1])


def test_each_round_is_planned_to_its_own_end(fitter, art, tmp_path, small_rounds):
    build.build(art, tmp_path / "work", "draft")
    first, second = fitter.runs()[:2]
    assert option(first, "-resume") is None and option(second, "-resume")
    settings = dict(line.split(" = ") for line in (tmp_path / "work/fitter.ini").read_text().splitlines())
    assert int(settings["stopAt"]) == max(int(n) for n in settings["saveAt"].split(",")) + 1


def test_a_picture_that_fills_its_canvas(fitter, tmp_path, small_rounds):
    image = Image.new("RGBA", (400, 300), "#202040")
    ImageDraw.Draw(image).ellipse((100, 50, 300, 250), fill="#ffb703")
    image.save(tmp_path / "full.png")
    design, report = build.build(tmp_path / "full.png", tmp_path / "work", "draft")
    assert design["shapes"][0]["color"][3] == 0  # every color comes from a layer, none from a hidden background
    assert report["match"] >= 90


def test_a_crash_costs_nothing(fitter, art, tmp_path, small_rounds):
    fitter("", "crash 90", "crash 95")
    said = []
    _, report = build.build(art, tmp_path / "work", "draft", log=said.append)
    assert report["match"] >= GOOD and report["ended_early"] is None
    assert sum("safer way" in line for line in said) == 2
    seeds = [option(run, "-seed") for run in fitter.runs()]
    assert len(set(seeds)) == len(seeds)  # never the same random numbers again


def test_when_opencl_never_works_vulkan_gets_a_chance(fitter, art, tmp_path, small_rounds):
    fitter("refuse", "refuse", "refuse")
    _, report = build.build(art, tmp_path / "work", "draft")
    assert report["ended_early"] is None
    backends = [option(run, "-backend") for run in fitter.runs()]
    assert backends[:4] == ["opencl"] * 3 + ["vulkan"] and set(backends[4:]) <= {"vulkan"}


def test_a_dead_driver_keeps_what_was_finished(fitter, art, tmp_path, small_rounds):
    fitter("", *["refuse"] * 4)
    design, report = build.build(art, tmp_path / "work", "draft")
    assert geometry.layer_count(design) > 30 and "no OpenCL device" in report["ended_early"]


def test_nothing_at_all_is_an_error(fitter, art, tmp_path):
    fitter(*["refuse"] * 4)
    with pytest.raises(DecalError, match="no OpenCL device"):
        build.build(art, tmp_path / "work", "draft")


def test_a_stopped_build_goes_on_where_it_was(fitter, art, tmp_path, small_rounds):
    stop = threading.Event()
    design, report = build.build(art, tmp_path / "work", "draft", stop=stop,
                                 progress=lambda layers, limit, match: layers == 100 and stop.set())
    layers = geometry.layer_count(design)
    assert report["ended_early"] == "Stopped." and layers >= 50
    begun = len(fitter.runs())
    _, report = build.build(art, tmp_path / "work", "draft")
    assert report["ended_early"] is None and report["layers"] > layers
    assert option(fitter.runs()[begun], "-resume")


def test_a_build_cut_off_in_a_round_goes_on_from_its_last_file(fitter, art, tmp_path, small_rounds):
    work = tmp_path / "work"
    work.mkdir()
    fitter_run(art, work, 300, until=50)  # then the PC crashed: no finished round, only this file
    build.build(art, work, "draft")
    assert option(fitter.runs()[1], "-resume")


def test_layers_are_reused_only_for_similar_art(fitter, art, tmp_path, small_rounds):
    design, _ = build.build(art, tmp_path / "work", "draft")
    image = Image.open(art)
    ImageDraw.Draw(image).rectangle((400, 100, 440, 140), fill="#003049")
    image.save(tmp_path / "similar.png")
    other = Image.new("RGBA", image.size)
    ImageDraw.Draw(other).rectangle((10, 10, 590, 50), fill="#00ff00")
    other.save(tmp_path / "other.png")
    for name, reused in (("similar", True), ("other", False)):
        begun = len(fitter.runs())
        build.build(tmp_path / f"{name}.png", tmp_path / name, "draft", design)
        assert bool(option(fitter.runs()[begun], "-resume")) == reused


def test_sharpen_works_on_one_area_only(fitter, art, tmp_path, small_rounds):
    rough = geometry.load(fitter_run(art, tmp_path, 300, until=45))
    box = 370, 70, 550, 330  # the yellow bar
    flat = flatten.from_art(Image.open(art))
    before = build.report_on(rough, flat, "draft", None, 0)["match"]
    sharp, report = build.sharpen(art, tmp_path / "more", rough, box)
    new = geometry.added(rough, sharp)
    assert report["match"] > before and new
    for layer in new:
        assert geometry.touching(geometry.with_layers(rough, [layer]), box)["shapes"][1:]
    left = np.asarray(geometry.render(sharp))[:, :550], np.asarray(geometry.render(rough))[:, :550]
    assert np.abs(left[0].astype(int) - left[1]).mean() < 1.5


def test_sharpen_needs_something_to_work_on(fitter, art, tmp_path, small_rounds):
    with pytest.raises(DecalError, match="Build the whole decal first"):
        build.sharpen(art, tmp_path / "work", None, (0, 0, 100, 100))
    design, _ = build.build(art, tmp_path / "work", "draft")
    with pytest.raises(DecalError, match="nothing in that area"):
        build.sharpen(art, tmp_path / "work", design, (560, 0, 600, 60))


def test_samples_can_be_lowered_for_weak_graphics_cards(monkeypatch):
    assert build.effort_for("auto").samples == 120000
    monkeypatch.setenv("FITTER_SAMPLES", "8000")
    assert build.effort_for("auto").samples == 8000
    monkeypatch.setenv("FITTER_SAMPLES", "many")
    with pytest.raises(DecalError, match="whole number"):
        build.effort_for("auto")


def test_failure_messages_mention_the_real_error():
    text = fitter_module._explain(3221225781, ["Loading", "Error: something", "bye"])
    assert "0xc0000135" in text and "graphics drivers" in text and "Error: something" in text
