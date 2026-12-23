"""Art in, layers out: fit in rounds, tidy up after each, stop when more layers stop helping."""
import os
import shutil
import time
from dataclasses import dataclass, replace
from pathlib import Path

import numpy as np
from PIL import Image

from . import fitter, flatten, geometry, refine
from .errors import DecalError, Stopped
from .fitter import MAX_LAYERS, Effort, FitterFailed

ROUND = 300      # layers per round; each round starts the fitter again, which costs a few seconds
REFILLS = 3      # rounds that only reuse layers freed by tidying up, once the limit is reached
KEEP = 0.4       # layers of an earlier version are reused when they still draw this much of the art
SHARPEN = 400    # most layers added to sharpen one area, in rounds of a quarter of that


@dataclass(frozen=True)
class Detail:
    limit: int      # most layers it may use
    effort: Effort
    enough: float   # stop at this match
    worth: float    # stop when a round adds fewer points than this


DETAILS = {
    "draft": Detail(500, Effort(60000, 3000), 98.0, 0.0),
    "auto": Detail(MAX_LAYERS, Effort(120000, 5000), 99.5, 0.25),
    "max": Detail(MAX_LAYERS, Effort(350000, 10000), 100.0, 0.0),
}


def effort_for(detail):
    samples = os.environ.get("FITTER_SAMPLES")  # for slow graphics cards
    if not samples:
        return DETAILS[detail].effort
    try:
        return Effort(max(100, int(samples)), max(1000, int(samples) // 20))
    except ValueError:
        raise DecalError("FITTER_SAMPLES in .env must be a whole number.") from None


def build(art_path, work, detail="auto", start=None, progress=lambda layers, limit, match: None, stop=None,
          log=lambda text: None, seed=1):
    """Fit layers to finished art and return (design, report).

    start is a design to continue from. A crash, a hung driver or a stop never
    loses finished rounds: the best design so far is returned, and the report
    says why it ended early. Only a build with nothing to show raises.
    """
    plan = DETAILS[detail]
    job = _Job(art_path, work, effort_for(detail), stop, log, seed)
    job.begin([start, *job.left_behind()], plan.limit)
    refills = 0
    while job.count < plan.limit and job.match < plan.enough:
        goal = min(plan.limit, job.count + ROUND)
        fitted = job.fit(job.design if job.count else None, goal, lambda done: progress(done, plan.limit, job.match))
        if fitted is None:
            break
        gain = job.take(fitted)
        if gain is None or job.ended or gain < plan.worth:
            break
        if goal == plan.limit:
            refills += 1
            if refills > REFILLS or plan.limit - job.count < 0.01 * plan.limit:
                break
    return job.result(detail)


def sharpen(art_path, work, design, box, detail="auto", progress=lambda layers, limit, match: None, stop=None,
            log=lambda text: None, seed=1):
    """Spend extra layers on one box (left, top, right, bottom in art pixels) of a built design."""
    job = _Job(art_path, work, effort_for(detail), stop, log, seed, box)
    job.begin([design, *job.left_behind()], MAX_LAYERS - SHARPEN // 2)
    if job.design is None:
        raise DecalError("The layers do not match the artwork well enough yet. Build the whole decal first.")
    # With everything else transparent, the fitter can only work inside the box.
    pixels = np.asarray(job.art)
    alone = np.zeros_like(pixels)
    left, top, right, bottom = box
    alone[top:bottom, left:right] = pixels[top:bottom, left:right]
    region = job.work / "region.png"
    Image.fromarray(alone).save(region)
    if not alone[..., 3].any():
        raise DecalError("There is nothing in that area to sharpen.")

    limit = min(MAX_LAYERS, job.count + SHARPEN)
    while job.count < limit and job.match < 99.5:
        near = geometry.touching(job.design, box)
        base, more = geometry.layer_count(near), min(SHARPEN // 4, limit - job.count)
        others = job.count - base
        fitted = job.fit(near if base else None, base + more, lambda done: progress(others + done, limit, job.match),
                         region)
        if fitted is None:
            break
        new = geometry.with_layers(near, geometry.added(near, fitted))
        gain = job.take(geometry.stack(job.design, new))
        if gain is None or job.ended or gain < 0.5:
            break
    return job.result(detail)


def report_on(design, flat, detail, ended, seconds):
    return {
        "layers": geometry.layer_count(design),
        "template_layers": geometry.template_layers_needed(design),
        **refine.score(design, flat.image),
        "detail": detail,
        "colors": len(flat.palette),
        "seconds": round(seconds),
        "ended_early": ended,
    }


def load_or_none(path):
    try:
        return geometry.load(path)
    except DecalError:
        return None


class _Job:
    """A design that gets better round by round, and a fitter that copes with driver trouble."""

    def __init__(self, art_path, work, effort, stop, log, seed, box=None):
        self.art_path, self.work, self.stop, self.log, self.seed, self.box = art_path, Path(work), stop, log, seed, box
        self.work.mkdir(parents=True, exist_ok=True)
        self.saved = self.work / "progress.json"
        self.art = Image.open(art_path).convert("RGBA")
        if self.art.getextrema()[3][0] == 255:
            # Without a single empty pixel the fitter puts a background of its own under the layers.
            self.art.putpixel((0, 0), (0, 0, 0, 0))
            self.art_path = self.work / "art.png"
            self.art.save(self.art_path)
        self.flat = flatten.from_art(self.art)
        if self.flat is None:
            raise DecalError("The artwork is empty or has too many colors; clean it up first.")
        self.design, self.count, self.right, self.match, self.ended = None, 0, 0.0, 0.0, None
        self.started = time.monotonic()
        smaller = replace(effort, samples=max(1000, effort.samples // 3))
        # Same again (a hiccup), then less work per step (weak card), then the other driver.
        self.efforts = [effort, effort, smaller, replace(smaller, backend="vulkan")]

    def left_behind(self):
        """What a build that was cut off left: its finished rounds, and the last file of the round after them."""
        files = sorted(self.work.glob("fit*.json"), key=lambda path: path.stat().st_mtime)
        return [load_or_none(path) for path in [self.saved, *files[-1:]]]

    def begin(self, designs, limit):
        """Start from the most complete earlier design that fits this art, if any is worth keeping."""
        self.right = KEEP * (self.flat.labels >= 0).sum()
        for design in designs:
            if design and geometry.is_solid(design) and geometry.size(design) == self.art.size:
                tidy, right = refine.trim(design, self.flat, limit)
                if right > self.right and geometry.layer_count(tidy):
                    self.design, self.right = tidy, right
        if self.design:
            self._measure()
        else:
            self.right = 0.0

    def _measure(self):
        self.count = geometry.layer_count(self.design)
        self.match = refine.score(self.design, self.art, self.box)["match"]

    def fit(self, design, goal, progress, art_path=None):
        """One round of the fitter, up to `goal` layers. None if it ended without anything new; self.ended says why."""
        resume, start = None, design and geometry.whole(design)
        if start:
            resume = self.work / "start.json"
            geometry.save(start, resume)

        def result(path):
            """The run's new layers on top of the ones we had, which are more exact than what came back of them."""
            fitted = geometry.load(path)
            return geometry.with_layers(design, design["shapes"][1:] + geometry.added(start, fitted)) if start else fitted

        while True:
            self.seed += 1  # a crash that depends on the random numbers does not repeat
            try:
                # The fitter tries smaller shapes the closer it is to its planned total. Planning each round
                # to its own end gave better matches at every step than planning for the final number. The
                # one layer extra makes it end at a saved file instead of waiting for the program to exit.
                return result(fitter.fit(art_path or self.art_path, self.work, goal + 1, self.efforts[0], goal,
                                         resume, self.seed, progress, self.stop))
            except Stopped as exc:
                self.ended = str(exc)
                if not (exc.checkpoint or self.count):
                    raise
                return result(exc.checkpoint) if exc.checkpoint else None
            except FitterFailed as exc:
                if exc.checkpoint:
                    resume = self.work / "start.json"
                    shutil.copyfile(exc.checkpoint, resume)
                if len(self.efforts) > 1:
                    self.log(f"{exc}\nTrying again a safer way.")
                    self.efforts.pop(0)  # what failed once is not tried again in later rounds
                    continue
                self.ended = str(exc)
                if not resume:
                    raise
                return result(resume)

    def take(self, fitted):
        """Tidy a round's result up. Returns the points gained, or None if it is no better."""
        fitted, _ = refine.finish(geometry.settle(fitted), self.flat)
        fitted, right = refine.finish(refine.polish(fitted, self.flat, self.box, self.stop), self.flat)
        if right <= self.right:
            return None
        before = self.match
        self.design, self.right = fitted, right
        self._measure()
        geometry.save(self.design, self.saved)
        self.log(f"{self.count} layers, {self.match:.1f}% match")
        return self.match - before

    def result(self, detail):
        if self.design is None:
            raise DecalError("The build produced no layers.")
        design, _ = refine.finish(self.design, self.flat)
        return design, report_on(design, self.flat, detail, self.ended, time.monotonic() - self.started)
