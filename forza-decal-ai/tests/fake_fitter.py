"""Stands in for the GPU shape fitter: same command line and output, simple but real fitting.

FAKE_PLAN names a text file with one line per run, used up from the top:
"crash 150" and "hang 150" break at that layer, "refuse" fails at once, "linger" finishes
but never exits. Without a line the run goes well. FAKE_LOG collects the command lines.
"""
import json
import os
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image


def option(name, default=None):
    return sys.argv[sys.argv.index(name) + 1] if name in sys.argv else default


def trouble():
    plan = Path(os.environ.get("FAKE_PLAN", "none"))
    lines = plan.read_text().splitlines() if plan.is_file() else []
    if not lines:
        return "", 0
    plan.write_text("\n".join(lines[1:]))
    kind, _, layer = lines[0].partition(" ")
    return kind, int(layer or 0)


def main():
    if os.environ.get("FAKE_LOG"):
        with open(os.environ["FAKE_LOG"], "a") as log:
            log.write(json.dumps(sys.argv[1:]) + "\n")
    settings = dict(line.split(" = ") for line in Path(option("-settings")).read_text().splitlines())
    total, saves = int(settings["stopAt"]), set(map(int, settings["saveAt"].split(",")))
    output, kind_and_layer = option("-output"), trouble()
    kind, bad_layer = kind_and_layer
    if kind == "refuse":
        print("Error: no OpenCL device")
        sys.exit(1)

    art = np.asarray(Image.open(sys.argv[1]).convert("RGBA")).astype(int)
    height, width = art.shape[:2]
    step = max(1, max(width, height) // 150)
    grid = art[step // 2::step, step // 2::step]
    want = np.where(grid[..., 3] > 0, grid[..., 0] << 16 | grid[..., 1] << 8 | grid[..., 2], -1)
    have = np.full(want.shape, -1)
    ys, xs = np.mgrid[:want.shape[0], :want.shape[1]] * step + step // 2
    # Like the real one: a picture without any empty pixel gets a background in its average color.
    average = [int(v) for v in art[..., :3].mean(axis=(0, 1))]
    background = [*average, 0 if (art[..., 3] == 0).any() else 255]
    shapes = [{"type": 1, "data": [0, 0, width, height], "color": background, "score": 0}]

    def draw(shape):
        x, y, rx, ry, angle = shape["data"]
        cos, sin = np.cos(np.radians(angle)), np.sin(np.radians(angle))
        across, down = xs + 0.5 - x, ys + 0.5 - y
        inside = ((across * cos + down * sin) / rx) ** 2 + ((down * cos - across * sin) / ry) ** 2 <= 1
        have[inside] = shape["color"][0] << 16 | shape["color"][1] << 8 | shape["color"][2]
        shapes.append(shape)

    def save(path):
        Path(path).write_text(json.dumps({"shapes": shapes}))

    if option("-resume"):
        for shape in json.loads(Path(option("-resume")).read_text())["shapes"][1:]:
            if not all(isinstance(value, int) for value in shape["data"]):  # like the one that ships with forza-painter
                print("Error: parse checkpoint json: json: cannot unmarshal number into Shape.shapes.data of type int")
                sys.exit(1)
            draw(shape)
        if len(shapes) - 1 >= total:
            print("Error: checkpoint already has enough shapes")
            sys.exit(1)

    random = np.random.default_rng(int(option("-seed", 0)))
    while len(shapes) <= total:
        wrong = np.argwhere((have != want) & (want >= 0))
        if not len(wrong):
            break
        best = 0, 0, 0
        for row, column in wrong[random.integers(0, len(wrong), 24)]:
            other = want != want[row, column]
            away = np.hypot(ys - ys[row, column], xs - xs[row, column])
            radius = min(away[other].min() if other.any() else width, 0.4 * width) - 0.5 * step
            best = max(best, (radius, row, column))
        radius, row, column = best
        color = int(want[row, column])
        size = max(1, round(max(radius, 0.8 * step)))
        draw({"type": 16, "data": [int(xs[row, column]), int(ys[row, column]), size, size, 0],
              "color": [color >> 16, color >> 8 & 255, color & 255, 255], "score": 0.5})
        count = len(shapes) - 1
        if count == bad_layer and kind == "crash":
            print("panic: device lost")
            sys.exit(2)
        if count == bad_layer and kind == "hang":
            time.sleep(600)
        print(f"[{count}/{total}] Added rotated ellipse #{count} (delta -1.0)", flush=True)
        if count in saves:
            save(f"{output}.{count}.json")
            print(f"[{count}/{total}] Saved geometry checkpoint for shape count {count}", flush=True)
    save(output + ".json")
    print("FINISHED", flush=True)
    if kind == "linger":
        time.sleep(600)


main()
