"""Layer files: reading, moving, tidying up, scoring."""
import json

import numpy as np
import pytest
from PIL import Image

from decal_ai import flatten, geometry, refine
from decal_ai.errors import DecalError

RED, BLUE, BLACK = [200, 30, 40, 255], [20, 40, 220, 255], [0, 0, 0, 255]


def layer(x, y, rx, ry, angle, color):
    return {"type": 16, "data": [x, y, rx, ry, angle], "color": color, "score": 0}


def design(*layers, size=(200, 100)):
    return geometry.with_layers(geometry.empty(*size), layers or (
        layer(60, 40, 40, 10, 30, RED), layer(140, 60, 15, 25, 70, [20, 40, 220, 160])))


def flat_of(geometry_):
    """The art that a design draws perfectly."""
    width, height = geometry.size(geometry_)
    return flatten.from_art(geometry.render(geometry_, max(width, height), supersample=1))


def difference(a, b):
    return np.abs(np.asarray(a).astype(int) - np.asarray(b).astype(int)).mean()


def test_mirror_matches_a_mirrored_picture():
    moved = geometry.place(design(), (200, 100), (100, 50), mirror=True)
    expected = geometry.render(design(), 400).transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    assert difference(geometry.render(moved, 400), expected) < 1


def test_turning_is_clockwise_and_loses_nothing():
    turned = geometry.place(design(), (100, 200), (50, 100), rotate=90)
    expected = geometry.render(design(), 400).transpose(Image.Transpose.ROTATE_270)
    assert difference(geometry.render(turned, 400), expected) < 1


def test_moving_and_scaling():
    moved = geometry.place(design(), (400, 400), (300, 100), scale=0.5)
    expected = Image.new("RGBA", (400, 400))
    expected.paste(geometry.render(design(), 100), (250, 75))
    assert difference(geometry.render(moved, 400), expected) < 0.6


def test_everything_that_moves_is_rounded_the_way_the_game_rounds():
    for shape in geometry.place(design(), (300, 300), (133.3, 98.7), 0.77, 12.5, True)["shapes"][1:]:
        x, y, rx, ry, angle = shape["data"]
        assert all(isinstance(v, int) for v in (x, y, angle)) and 0 <= angle < 360
        for size in (rx, ry):
            assert size >= 1.26 and size / 0.63 == pytest.approx(round(size / 0.63), abs=1e-9)


def test_layer_limit(tmp_path):
    big = design(*[layer(60, 40, 40, 10, 30, RED)] * (geometry.MAX_LAYERS + 1))
    with pytest.raises(DecalError, match="over the 2996"):
        geometry.save(big, tmp_path / "big.json")
    assert not (tmp_path / "big.json").exists()
    assert geometry.template_layers_needed(design()) == 100  # the importer refuses templates below that
    assert geometry.template_layers_needed(design(*[layer(60, 40, 40, 10, 30, RED)] * 300)) == 304


@pytest.mark.parametrize("content", ["", "[]", '{"shapes": []}', '{"shapes": [{"type": 2}]}', '{"shapes": [1, 2]}'])
def test_bad_json_is_a_clear_error(tmp_path, content):
    (tmp_path / "x.json").write_text(content)
    with pytest.raises(DecalError):
        geometry.load(tmp_path / "x.json")


@pytest.mark.parametrize("data, color", [
    ([float("nan"), 40, 40, 10, 30], RED), ([60, 40, 0, 10, 30], RED), ([60, 40, 1e9, 10, 30], RED),
    ([60.5, 40, 40, 10, 30], RED), ([60, 40, 40, 10, 30], [300, 0, 0, 255]), ([60, 40, 40, 10, 30], [0.5, 0, 0, 255]),
])
def test_broken_layers_are_never_handed_over(data, color):
    geometry.check(geometry.settle(design()))
    with pytest.raises(DecalError, match="broken layer"):
        geometry.check(design(layer(*data, color)))
    with pytest.raises(DecalError, match="0 layers"):
        geometry.check(geometry.empty(10, 10))


def test_touching_and_added():
    left, right, new = layer(30, 50, 20, 20, 0, RED), layer(170, 50, 20, 20, 0, BLUE), layer(100, 50, 5, 5, 0, RED)
    before = design(left, right)
    assert geometry.touching(before, (0, 0, 60, 100))["shapes"][1:] == [left]
    after = design(*json.loads(json.dumps([{**right, "score": 9}, new])))  # the fitter dropped one and added one
    assert geometry.added(before, after) == [new]


# --- tidying up ----------------------------------------------------------------------

def test_finish_repairs_colors_and_drops_layers_that_do_nothing():
    good = [layer(60, 50, 40, 30, 0, RED), layer(140, 50, 30, 30, 0, BLUE)]
    flat = flat_of(design(*good))
    off = [{**good[0], "color": [180, 60, 60, 255]}, {**good[1], "color": [60, 60, 180, 255]}]
    messy = design(layer(60, 50, 20, 10, 5, BLACK), *off, layer(60, 50, 10, 10, 0, [201, 31, 41, 255]))
    tidy, right = refine.finish(messy, flat)
    assert [(s["data"], s["color"]) for s in tidy["shapes"][1:]] == [(s["data"], s["color"]) for s in good]
    assert right == (flat.labels >= 0).sum()
    assert refine.finish(tidy, flat)[0] == tidy


def test_finish_removes_layers_that_spill_out_of_the_design():
    good = layer(60, 50, 40, 30, 0, RED)
    tidy, _ = refine.finish(design(good, layer(120, 50, 50, 30, 0, RED)), flat_of(design(good)))
    assert tidy["shapes"][1:] == [good]


def test_two_equal_layers_are_not_both_dropped():
    good = layer(60, 50, 40, 30, 0, RED)
    tidy, right = refine.finish(design(good, good), flat_of(design(good)))
    assert len(tidy["shapes"]) == 2 and right == (flat_of(design(good)).labels >= 0).sum()


def test_trim_keeps_the_layers_that_matter_most():
    big = [layer(50 * i + 25, 50, 20, 40, 0, RED) for i in range(4)]
    small = [layer(50 * i + 50, 10, 3, 3, 0, BLUE) for i in range(3)]
    tidy, _ = refine.trim(design(*small, *big), flat_of(design(*small, *big)), 4)
    assert tidy["shapes"][1:] == big


def right(design_, flat):
    return refine.finish(design_, flat)[1]


def test_polish_puts_layers_back_where_they_fit():
    perfect = design(layer(150, 150, 100, 75, 20, RED), layer(150, 150, 40, 25, 110, BLACK),
                     layer(430, 150, 75, 125, 0, BLUE), size=(600, 300))
    flat = flat_of(perfect)
    nudged = [[153, 148, 102.5, 71.8, 26], [146, 151, 37.8, 27.1, 103], [433, 153, 71.8, 129.8, 356]]
    shapes = [{**shape, "data": data} for shape, data in zip(perfect["shapes"][1:], nudged)]
    moved = geometry.settle(design(*shapes, size=(600, 300)))
    polished = refine.polish(moved, flat)
    wrong_before, wrong_after = (right(perfect, flat) - right(d, flat) for d in (moved, polished))
    assert wrong_after < 0.1 * wrong_before
    assert geometry.settle(polished) == polished  # still on the grid of the game
    assert [s["color"] for s in polished["shapes"]] == [s["color"] for s in moved["shapes"]]


def test_polish_counts_exactly_and_never_makes_it_worse(monkeypatch):
    random = np.random.default_rng(4)

    def scattered(count):
        return design(*(layer(*random.integers(0, (200, 100)).tolist(), *(random.integers(2, 60, 2) * 0.63).round(2),
                              int(random.integers(0, 360)), [RED, BLUE, BLACK][random.integers(3)])
                        for _ in range(count)))

    wrong, promised = [], []  # at the start of every pass, and what the pass says it gained
    maps, nudge = refine._maps, refine._nudge

    def watch_maps(layers, width, height):
        top, under = maps(layers, width, height)
        palette = flat.palette.tolist()
        shown = np.array([palette.index(shape["color"][:3]) for shape in layers] + [len(palette)])
        wrong.append(refine._errors(flat)[shown[top], flat.labels].sum())
        promised.append(0.0)
        return top, under

    def watch_nudge(*args):
        result = nudge(*args)
        promised[-1] += result[0] if result else 0
        return result

    for _ in range(6):
        flat = flat_of(scattered(12))
        rough, _ = refine.finish(scattered(40), flat)
        wrong.clear(), promised.clear()
        with monkeypatch.context() as patch:
            patch.setattr(refine, "_maps", watch_maps)
            patch.setattr(refine, "_nudge", watch_nudge)
            refine.polish(rough, flat)
        assert len(wrong) > 2 and wrong[-1] < wrong[0]
        assert np.subtract(wrong[:-1], wrong[1:]) == pytest.approx(promised[:-1], abs=0.1)


def test_polish_can_be_limited_to_an_area():
    left, other = layer(50, 50, 30.24, 20.16, 0, RED), layer(150, 50, 30.24, 20.16, 0, BLUE)
    flat = flat_of(design({**left, "data": [53, 50, 30.24, 20.16, 0]}, {**other, "data": [153, 50, 30.24, 20.16, 0]}))
    polished = refine.polish(design(left, other), flat, box=(100, 0, 200, 100))
    assert polished["shapes"][1] == left and polished["shapes"][2]["data"][0] == 153


# --- scoring ----------------------------------------------------------------------------

def test_score():
    perfect = design(layer(300, 300, 250, 200, 0, RED), layer(700, 300, 100, 250, 0, BLUE), size=(1000, 600))
    art = flat_of(perfect).image
    assert refine.score(perfect, art)["match"] >= 99
    without = design(perfect["shapes"][1], size=(1000, 600))
    result = refine.score(without, art)
    share = 100 * 250 * 200 / (250 * 200 + 100 * 250)
    assert result["match"] == pytest.approx(share, abs=4)
    x, y, width, height = result["worst_area"]
    assert 500 <= x < 800 and (width, height) == (250, 150)
    assert refine.score(without, art, (0, 0, 500, 600))["match"] >= 99  # only the part that is right
    json.dumps(result)
