"""Decals on disk, and everything that can be done to them.

The window, the command line and the tools for AIs all work through this file.

out/
  oni-mask/            one decal
    decal.json         name, history, and which version is current
    v1/, v2/ ...       one folder per version; changing the art always makes a new one
      art.png          cleaned artwork, the target for the layers
      layers.json      finished layers, with preview.png
      source.png       what came from the image service or the user
      design.svg       the drawing, if the decal was drawn as SVG
      start.json       layers carried over from the version before
      work/            files of a running or interrupted build
  ready/               finished files to import, one per decal
"""
import io
import os
import re
import shutil
import threading
import time
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError

from . import build, cleanup, config, files, fitter, flatten, geometry, providers, refine, svg
from .errors import DecalError, Stopped

UNITS = 1000   # coordinates for people and AIs: the longest side of a canvas is 1000 units
TRIES = 3      # pictures requested per decal at most, counting the first
GOOD = 90.0    # a build that ended early is offered for import only if it matches this well
RANK = {"imported": 0, "draft": 0, "auto": 1, "max": 2}
RELATED = 0.12  # OKLab distance up to which a color name means the closest color in the design
# Folder names that are taken, here or by Windows itself.
TAKEN = {"ready", "con", "prn", "aux", "nul", *(f"{port}{n}" for port in ("com", "lpt") for n in range(1, 10))}


class Decal:
    def __init__(self, folder):
        self.folder = Path(folder)
        self.id = self.folder.name
        self.record = files.read_json(self.folder / "decal.json")
        if not self.record:
            raise DecalError(f"{self.folder} is not a decal.")

    @property
    def number(self):
        return self.record["current"]

    @property
    def version(self):
        return self.record["versions"][str(self.number)]

    def path(self, name, number=None):
        return self.folder / f"v{number or self.number}" / name

    def art(self):
        return flatten.from_art(Image.open(self.path("art.png")).convert("RGBA"))

    def layers(self):
        """The finished layers of the current version, or None."""
        path = self.path("layers.json")
        return geometry.load(path) if path.is_file() else None

    def starting_layers(self):
        """Layers a next version can build on. See-through ones from other tools cannot be continued."""
        layers = self.layers() or build.load_or_none(self.path("start.json"))
        return layers if layers and geometry.is_solid(layers) else None


class Studio:
    def __init__(self, folder=None, log=lambda text: None):
        self.folder = Path(folder or config.out_dir())
        self.log = log
        self.jobs = {}
        self._lock = files.SharedLock(self.folder / ".lock")

    # --- finding ------------------------------------------------------------

    def decals(self):
        """All decals, last changed first."""
        found = []
        for path in self.folder.glob("*/decal.json"):
            try:
                decal = Decal(path.parent)
            except DecalError:
                continue
            if decal.number:  # 0: a crash while saving the very first version
                found.append(decal)
        return sorted(found, key=lambda d: d.record["changed"], reverse=True)

    def find(self, name="latest"):
        """A decal by id, part of an id, or 'latest'. A Decal is read again from disk."""
        if isinstance(name, Decal):
            return Decal(name.folder)
        name = (name or "latest").strip()
        everything = self.decals()
        if not everything:
            raise DecalError("There are no decals yet. Create one first.")
        if name == "latest":
            return everything[0]
        exact = [d for d in everything if d.id == name]
        close = exact or [d for d in everything if slugify(name) in d.id]
        if len(close) == 1:
            return close[0]
        known = ", ".join(d.id for d in (close or everything)[:12])
        raise DecalError(f"{'Several decals match' if close else 'There is no decal called'} '{name}'. Choose: {known}")

    # --- making -------------------------------------------------------------

    def create(self, prompt, shape="square", quality="medium", provider=None, name=None):
        """Have an image service draw the art."""
        prompt = _text(prompt, "Describe the decal first.")
        name_of_service, service = providers.choose(provider)
        self.log(f"Asking {name_of_service} for artwork...")
        wish = " ".join([prompt.rstrip(".") + ".", self.style()]).strip()
        art = self._until_good(lambda fix: service.create(f"{wish} {fix}".strip(" ."), shape, quality), service)
        return self._new(name or prompt, art, f"Created from: {prompt}")

    def draw(self, text, name=None, decal=None, keep_background=False):
        """Use an SVG drawing as the art, for a new decal or as the next version of one."""
        art = cleanup.judge(svg.draw(text, cleanup.SIDE_MAX), keep_background=keep_background)
        extra = {"design.svg": text}
        if decal:
            decal = self._quiet(decal)
            return self._next(decal, art.flat, "Redrawn from SVG", decal.starting_layers(), art=art, extra=extra)
        return self._new(name or "drawing", art, "Drawn from SVG", extra)

    def bring_in(self, path, name=None, keep_background=False):
        """Use a picture, an SVG file or a forza-painter layer JSON from this PC."""
        path = Path(os.path.expandvars(str(path).strip().strip('"'))).expanduser()
        try:
            data = path.read_bytes()
        except OSError as exc:
            raise DecalError(f"Could not read {path}: {exc.strerror or exc}") from exc
        name = name or path.stem
        if path.suffix.lower() == ".svg":
            return self.draw(data.decode("utf-8", "replace"), name, keep_background=keep_background)
        if path.suffix.lower() == ".json":
            return self._bring_in_layers(path, name)
        art = cleanup.judge(open_image(data), keep_background=keep_background)
        return self._new(name, art, f"Made from the picture {path.name}")

    def _bring_in_layers(self, path, name):
        design = geometry.load(path)
        width, height = geometry.size(design)
        scale = min(1.0, cleanup.SIDE_MAX / max(width, height))
        canvas = max(1, round(width * scale)), max(1, round(height * scale))
        notes = ["Its solid background was left out."] if design["shapes"][0]["color"][3] else []
        design = geometry.place(design, canvas, (canvas[0] / 2, canvas[1] / 2), scale)
        geometry.check(design)
        picture = geometry.render(design, max(canvas)).resize(canvas)
        flat = flatten.flatten(picture)
        if flat is None:
            raise DecalError("That JSON has no visible layers.")
        decal = self._new(name, cleanup.Art(flat, picture, []), f"Made from the layers in {path.name}", notes=notes)
        return self._finished(decal, decal.number, design, _report(design, flat, "imported", None))

    def _until_good(self, ask, service):
        """Ask for art until it passes every check, then keep the best try."""
        best, fix, failure = None, "", None
        for attempt in range(TRIES):
            try:
                self._pay(service)
            except DecalError:
                if best:
                    break
                raise
            try:
                art = cleanup.judge(open_image(ask(fix)), generated=True)
            except cleanup.Unusable as exc:
                failure, fix = exc, exc.fix
                self.log(f"{exc} Asking again...")
                continue
            except DecalError:
                if best:
                    break
                raise
            if best is None or _weight(art) < _weight(best):
                best = art
            if _weight(art) < 2:
                break
            fix = " ".join(p.fix for p in art.problems)
            if attempt < TRIES - 1:
                self.log(f"{art.problems[0].text} Asking again...")
        if best is None:
            raise DecalError(f"The image service made no usable picture in {TRIES} tries. {failure}")
        return best

    def _pay(self, service):
        """Count paid pictures, so that an AI in a loop cannot run up a bill."""
        if not service.paid:
            return
        try:
            limit = int(os.environ.get("MAX_PAID_IMAGES_PER_DAY") or 25)
        except ValueError:
            raise DecalError("MAX_PAID_IMAGES_PER_DAY in .env must be a whole number.") from None
        today, path = time.strftime("%Y-%m-%d"), self.folder / "usage.json"
        with self._lock:
            used = files.read_json(path, {}).get(today, 0)
            if used >= limit:
                raise DecalError(f"Today's limit of {limit} paid pictures is reached. It protects your wallet; change "
                                 "MAX_PAID_IMAGES_PER_DAY in .env to raise it. Drawing as SVG and exact edits are free.")
            files.write_json(path, {today: used + 1})

    # --- changing -----------------------------------------------------------

    def change(self, decal, instruction, quality="medium", provider=None):
        """Have an image service edit the art from a sentence."""
        instruction = _text(instruction, "Say what to change.").rstrip(".")
        decal = self.find(decal)
        name_of_service, service = providers.choose(provider)
        old = decal.art()
        shape, big, left, top = _frame(old.image.size)
        old = flatten.on_canvas(old, big, left, top)  # room around it, for a change that adds something outside
        size = providers.SIZES[shape]
        picture = _png(old.image.resize(size, Image.Resampling.LANCZOS))
        self.log(f"Asking {name_of_service} to change the artwork...")
        fix, new, share, answer = "", None, 0.0, None
        for _ in range(TRIES - 1):
            self._pay(service)
            answer = open_image(service.edit(picture, f"{instruction}. {fix}".strip(" ."), shape, quality))
            try:
                # pad() resizes; a picture of another shape than asked for gets room instead of being stretched.
                clean = ImageOps.pad(cleanup.without_background(answer), big, Image.Resampling.LANCZOS, (0, 0, 0, 0))
            except DecalError as exc:
                fix = "Put it on a completely plain, solid white background."
                self.log(f"{exc} Asking again...")
                continue
            new = flatten.flatten(clean)
            if new is None:
                continue
            merged, share = flatten.only_real_changes(old, new)
            if share < 0.6 and merged:  # past that it is a new picture; take it whole
                new = merged
            if share > 0.002:
                break
            self.log("The service changed nothing visible. Asking again...")
        if new is None:
            raise DecalError("The image service did not return a usable picture. Try other words.")
        if share <= 0.002:
            raise DecalError("The image service left the picture as it was. Describe the change more concretely, "
                             "or paint it as SVG.")
        note = (f"{max(1, round(share * 100))}% of the design changed; the rest is exactly as before." if share < 0.6
                else "The service redrew the whole design, not only what was asked. Undo if you do not like it.")
        return self._cropped(self._quiet(decal), new, left, top, f"Changed: {instruction}", notes=[note],
                             extra={"source.png": _png(answer)})

    def paint(self, decal, text, erase=False):
        """Draw SVG on top of the art, or erase what the SVG covers. Coordinates are canvas units."""
        decal = self.find(decal)
        old = decal.art()
        width, height = old.image.size
        picture = svg.overlay(text, width, height, max(width, height) / UNITS)
        if erase:
            covered = picture.crop((width // 2, height // 2, width // 2 + width, height // 2 + height))
            pixels = old.image.copy()
            pixels.paste((0, 0, 0, 0), mask=covered.getchannel("A").point(lambda a: 255 if a >= 128 else 0))
            new = flatten.from_art(pixels)
            if new is None:
                raise DecalError("That would erase the whole decal.")
            if (new.labels >= 0).sum() == (old.labels >= 0).sum():
                raise DecalError(f"The SVG covers nothing of the decal. Its canvas is {describe_canvas(old)}.")
            decal = self._quiet(decal)
            return self._next(decal, new, "Erased a part", decal.starting_layers())
        piece = flatten.flatten(picture)
        if piece is None:
            raise DecalError(f"The SVG draws nothing on or near the canvas, which is {describe_canvas(old)}.")
        return self._on_top(self._quiet(decal), old, piece, None, "Painted on it")

    def combine(self, decal, other, x=None, y=None, width=300):
        """Put another decal on top, its middle at x, y (canvas units) and `width` units wide."""
        decal, other = self.find(decal), self.find(other)
        old, added = decal.art(), other.art()
        unit = max(old.image.size) / UNITS
        if not 10 <= width <= 2 * UNITS:
            raise DecalError("The width must be between 10 and 2000 units; the canvas is 1000 units long.")
        scale = width * unit / added.image.width
        size = max(1, round(added.image.width * scale)), max(1, round(added.image.height * scale))
        big = 2 * old.image.width, 2 * old.image.height
        middle = (old.image.width / 2 + (old.image.width / 2 if x is None else x * unit),
                  old.image.height / 2 + (old.image.height / 2 if y is None else y * unit))
        left, top = round(middle[0] - size[0] / 2), round(middle[1] - size[1] / 2)
        if left < 0 or top < 0 or left + size[0] > big[0] or top + size[1] > big[1]:
            raise DecalError(f"That is too far outside the canvas, which is {describe_canvas(old)}.")
        piece = flatten.on_canvas(flatten.resize(added, *size), big, left, top)
        layers = other.layers()
        if layers and geometry.is_solid(layers):
            layers = geometry.place(layers, big, (left + size[0] / 2, top + size[1] / 2), scale)
        else:
            layers = None
        return self._on_top(self._quiet(decal), old, piece, layers, f"Put {other.id} on it")

    def _on_top(self, decal, old, piece, piece_layers, what):
        """piece is art on a canvas twice as large as the old one, which sits in its middle."""
        left, top = old.image.width // 2, old.image.height // 2
        both = flatten.put_on_top(flatten.on_canvas(old, piece.image.size, left, top), piece)
        if both is None:
            raise DecalError("Together these have too many colors. Use flat colors in the drawing.")
        return self._cropped(decal, both, left, top, what, piece_layers)

    def _cropped(self, decal, new, left, top, what, new_layers=None, notes=(), extra=None):
        """Save art made on a bigger canvas on which the old art started at (left, top).

        The old canvas stays if everything still fits on it, so that existing
        layers stay where they are. Otherwise it grows and they move along.
        """
        with Image.open(decal.path("art.png")) as before:
            width, height = before.size
        box = new.image.getbbox()
        if box is None:
            raise DecalError("Nothing would be left of the decal.")
        if box[0] >= left and box[1] >= top and box[2] <= left + width and box[3] <= top + height:
            box = left, top, left + width, top + height
        else:
            box = _with_margin(box)
        layers = decal.starting_layers()
        if layers:
            layers = geometry.place(layers, new.image.size, (left + width / 2, top + height / 2))
            if new_layers:
                layers = geometry.stack(layers, new_layers)
        new, layers = _cut(new, layers, box)
        return self._next(decal, new, what, layers, exact=bool(layers and new_layers), notes=notes, extra=extra)

    def adjust(self, decal, recolor=(), mirror=False, rotate=0.0):
        """Exact changes: colors as (old, new) pairs, mirror, and turning clockwise in degrees."""
        if not (recolor or mirror or rotate % 360):
            raise DecalError("Nothing to adjust. Give colors to change, mirror, or degrees to rotate.")
        decal = self.find(decal)
        flat, done = decal.art(), []
        if recolor:
            flat = self._recolored(flat, recolor)
            done.append("recolored " + ", ".join(f"{old} to {new}" for old, new in recolor))
        decal = self._quiet(decal)
        layers = decal.starting_layers()
        if not recolor:
            layers = layers or decal.layers()  # moving works on any layers, recoloring only on solid ones
        width, height = flat.image.size
        if mirror:
            flat = flatten.from_art(ImageOps.mirror(flat.image))
            layers = layers and geometry.place(layers, (width, height), (width / 2, height / 2), mirror=True)
            done.append("mirrored")
        if rotate % 360:
            flat = flatten.turn(flat, rotate)
            canvas = flat.image.size
            layers = layers and geometry.place(layers, canvas, (canvas[0] / 2, canvas[1] / 2), rotate=rotate)
            flat, layers = _cut(flat, layers, _with_margin(flat.image.getbbox()))
            done.append(f"turned {rotate:g} degrees")
        what = ", ".join(done)
        return self._next(decal, flat, what[0].upper() + what[1:], layers, exact=True)

    def _recolored(self, flat, pairs):
        palette = flat.palette.copy()
        look = flatten.oklab(flat.palette)
        for old, new in pairs:
            target = flatten.oklab([geometry.parse_color(old)])[0]
            distance = ((look - target) ** 2).sum(axis=1) ** 0.5
            nearest = int(distance.argmin())
            if distance[nearest] > RELATED:
                used = ", ".join(c for c, _ in colors_of(flat))
                raise DecalError(f"{old} is not a color of this decal. Its colors are: {used}")
            palette[nearest] = geometry.parse_color(new)
        return flatten.from_art(flatten.paint(flat.labels, palette))

    def undo(self, decal, version=None):
        """Go back to the version before, or to any version by number. Nothing is deleted."""
        decal = self._quiet(decal)
        with self._lock:
            decal = Decal(decal.folder)
            target = version or decal.version["from"]
            if target is None:
                raise DecalError("This is the first version; there is nothing to undo.")
            if str(target) not in decal.record["versions"]:
                raise DecalError(f"There is no version {target}. Versions: {', '.join(decal.record['versions'])}")
            decal.record["current"] = int(target)
            self._save(decal, changed=True)
            self._publish(decal)
        return decal

    # --- building -----------------------------------------------------------

    def build(self, decal, detail="auto", area=None):
        """Start fitting layers in the background, or join the build that is running."""
        decal = self.find(decal)
        if detail not in build.DETAILS:
            raise DecalError(f"Detail must be one of: {', '.join(build.DETAILS)}.")
        if self.status(decal)["state"] == "building" or (area is None and self.is_finished(decal, detail)):
            return decal
        fitter.find_fitter()
        if area is not None:
            if not decal.starting_layers():
                raise DecalError("Build the layers first; then one area can be sharpened.")
            with Image.open(decal.path("art.png")) as art:
                area = pixels_of(area, art.size)
        job = Job(self, decal, detail, area)
        self.jobs[decal.id] = job
        job.start()
        job.began.wait(10)
        return decal

    def is_finished(self, decal, detail):
        """Whether building again with this detail would change nothing."""
        done = self.find(decal).version["built"]
        return bool(done) and not done["ended_early"] and RANK[detail] <= RANK[done["detail"]]

    def status(self, decal):
        """state is 'building', 'built' or 'not built', with details."""
        decal = self.find(decal)
        work = decal.path("work")
        seen = files.read_json(work / "status.json", {})
        if files.is_held(work / "lock"):
            return {"state": "building", **seen}
        if decal.version["built"]:
            return {"state": "built", **decal.version["built"]}
        return {"state": "not built", **({"error": seen["error"]} if seen.get("error") else {})}

    def wait(self, decal, seconds):
        """Wait until the build ends, at most this long. Returns the status."""
        until = time.monotonic() + seconds
        while (status := self.status(decal))["state"] == "building" and time.monotonic() < until:
            time.sleep(0.2)
        return status

    def stop(self, decal):
        """End a build early, here or in another program, and keep what it has."""
        decal = self.find(decal)
        if self.status(decal)["state"] != "building":
            return False
        files.write(decal.path("work") / "stop", "")
        return True

    def close(self):
        """End all builds started here. Interrupted ones continue at the next build."""
        for job in self.jobs.values():
            job.closing = True
            job.stopping.set()
        for job in self.jobs.values():
            job.join(3)

    # --- the user's taste, shared by every AI on this PC -----------------------

    def style(self):
        path = self.folder / "my-style.txt"
        lines = path.read_text(encoding="utf-8-sig").splitlines() if path.is_file() else []
        return " ".join(line.strip() for line in lines if line.strip() and not line.startswith("#"))

    def add_style(self, note):
        note = " ".join(_text(note, "Write down what the user likes or dislikes.").split())
        if len(note) > 200:
            raise DecalError("Keep a style note under 200 characters.")
        with self._lock:
            path = self.folder / "my-style.txt"
            old = path.read_text(encoding="utf-8-sig") if path.is_file() else (
                "# What you like in decals. Added to every request for artwork. Edit or delete lines freely.\n")
            if note not in old:
                files.write(path, old.rstrip("\n") + "\n" + note + "\n")
        return self.style()

    # --- saving -------------------------------------------------------------

    def _quiet(self, decal):
        """The decal, with any running build ended first: a change makes that build pointless."""
        if self.stop(decal):
            self.wait(decal, 30)
        return self.find(decal)

    def _new(self, name, art, what, extra=None, notes=()):
        base = slugify(name)
        with self._lock:
            for suffix in ["", *(f"-{n}" for n in range(2, 1000))]:
                folder = self.folder / (base + suffix)
                if folder.name not in TAKEN and not folder.exists():
                    break
            folder.mkdir(parents=True)
            now = _now()
            files.write_json(folder / "decal.json", {
                "name": " ".join(name.split())[:80], "created": now, "changed": now, "current": 0, "versions": {}})
        return self._next(Decal(folder), art.flat, what, art=art, extra=extra, notes=notes)

    def _next(self, decal, flat, what, layers=None, exact=False, notes=(), art=None, extra=None):
        """Save a new version. With exact, layers already fit the new art and are finished at once."""
        notes = [*notes, *(p.text for p in art.problems)] if art else list(notes)
        extra = dict(extra or {})
        if art:
            extra.setdefault("source.png", _png(art.source))
        origin = decal.number or None  # another program may have added versions meanwhile
        before = decal.version["built"] if origin else None
        with self._lock:
            decal = Decal(decal.folder)
            number = max((int(n) for n in decal.record["versions"]), default=0) + 1
            shutil.rmtree(decal.folder / f"v{number}", ignore_errors=True)  # left over from a crash while saving
            (decal.folder / f"v{number}").mkdir()
            files.write(decal.path("art.png", number), _png(flat.image))
            for name, data in extra.items():
                files.write(decal.path(name, number), data)
            if layers:
                geometry.save(layers, decal.path("start.json", number), limit=None)
            decal.record["versions"][str(number)] = {
                "from": origin, "what": what, "when": _now(), "notes": notes, "built": None}
            decal.record["current"] = number
            self._save(decal, changed=True)
            self._publish(decal)
        if exact and layers and before:
            solid = geometry.is_solid(layers)
            design = refine.trim(layers, flat, geometry.MAX_LAYERS)[0] if solid else layers
            report = _report(design, flat, before["detail"], before["ended_early"])
            if solid and report["match"] < before["match"]:  # turned or scaled layers are rounded a little
                design = refine.finish(refine.polish(design, flat), flat)[0]
                report = _report(design, flat, before["detail"], before["ended_early"])
            if report["match"] >= before["match"] - 2:
                return self._finished(decal, number, design, report)
        return decal

    def _finished(self, decal, number, design, report):
        """Write finished layers, read them back, and hand them over only if they check out."""
        with self._lock:
            decal = Decal(decal.folder)
            path = decal.path("layers.json", number)
            geometry.save(geometry.settle(design), path)
            checked = geometry.load(path)
            geometry.check(checked)
            files.write(decal.path("preview.png", number), _png(geometry.render(checked)))
            decal.record["versions"][str(number)]["built"] = report
            self._save(decal)
            if decal.number == number:
                self._publish(decal)
        return decal

    def _publish(self, decal):
        """Keep the folder to import from in step: the current version if it is finished, else nothing."""
        report = decal.version["built"]
        finished = report and (not report["ended_early"] or report["match"] >= GOOD)
        for ending, name in ((".json", "layers.json"), (".png", "preview.png")):
            target = self.folder / "ready" / (decal.id + ending)
            if finished:
                target.parent.mkdir(exist_ok=True)
                files.write(target, decal.path(name).read_bytes())
            else:
                files.remove(target)

    def ready_file(self, decal):
        """The file to import for the current version, or None."""
        path = self.folder / "ready" / f"{decal.id}.json"
        layers = decal.path("layers.json")
        same = path.is_file() and layers.is_file() and path.read_bytes() == layers.read_bytes()
        return path if same else None

    def _save(self, decal, changed=False):
        if changed:  # a build that ends does not make an old decal the latest one again
            decal.record["changed"] = _now()
        files.write_json(decal.folder / "decal.json", decal.record)


class Job(threading.Thread):
    """One build. Other programs see it through files in the version's work folder."""

    def __init__(self, studio, decal, detail, area):
        super().__init__(daemon=True, name=f"build {decal.id}")
        self.studio, self.decal, self.detail, self.area = studio, decal, detail, area
        self.number = decal.number
        self.work = decal.path("work")
        self.stopping, self.began = threading.Event(), threading.Event()
        self.closing, self.error = False, None
        self.shown = {"layers": 0, "limit": build.DETAILS[detail].limit, "match": 0.0, "message": "Starting"}
        self.told = self.looked = 0.0

    def run(self):
        lock, gpu = files.FileLock(self.work / "lock"), files.FileLock(self.studio.folder / ".gpu.lock")
        for _ in range(20):  # looking at the lock takes it for a moment, so one failure means little
            if lock.take():
                break
            time.sleep(0.05)
        else:
            self.began.set()
            return  # another program is already building this version
        done = False
        try:
            (self.work / "stop").unlink(missing_ok=True)
            self.tell(force=True)
            self.began.set()
            while not gpu.take():
                self.tell("Waiting for another build to finish")
                if self.is_set():
                    raise Stopped()
                time.sleep(0.5)
            design, report = self.make()
            if not self.closing:
                self.studio._finished(self.decal, self.number, design, report)
                done = True
        except DecalError as exc:
            self.error = str(exc)
        except Exception as exc:  # keep the program alive and say what broke
            self.error = f"Unexpected {type(exc).__name__}: {exc}"
        finally:
            self.began.set()
            if self.error and not self.closing:
                files.write_json(self.work / "status.json", {"error": self.error})
            gpu.free()
            lock.free()
        if done:
            shutil.rmtree(self.work, ignore_errors=True)
        if self.error:
            self.studio.log(self.error)

    def make(self):
        art = self.decal.path("art.png", self.number)
        start = self.decal.starting_layers()
        options = dict(progress=self.progress, stop=self, log=self.tell)
        if self.area:
            return build.sharpen(art, self.work, start, self.area, self.detail, **options)
        return build.build(art, self.work, self.detail, start, **options)

    def progress(self, layers, limit, match):
        self.shown.update(layers=layers, limit=limit, match=match, message="")
        self.tell()

    def tell(self, message=None, force=False):
        message = message if message != self.shown["message"] else None
        if message:
            self.shown["message"] = message
            self.studio.log(message)
        if force or message or time.monotonic() - self.told > 0.5:
            self.told = time.monotonic()
            files.write_json(self.work / "status.json", {**self.shown, "detail": self.detail})

    def is_set(self):
        """Works like an Event for the builder; also notices a stop from another program."""
        if time.monotonic() - self.looked > 0.5:
            self.looked = time.monotonic()
            if (self.work / "stop").exists():
                self.stopping.set()
        return self.stopping.is_set()


# --- small helpers -------------------------------------------------------------

def _report(design, flat, detail, ended):
    if not geometry.is_solid(design):
        # See-through layers come from other tools. The art was made from them, not they from the art.
        size = flat.image.size
        flat = flatten.Flat(geometry.render(design, max(size)).resize(size), flat.labels, flat.palette)
    return build.report_on(design, flat, detail, ended, 0)


def _with_margin(box):
    margin = round(0.03 * max(box[2] - box[0], box[3] - box[1]))
    return box[0] - margin, box[1] - margin, box[2] + margin, box[3] + margin


def _cut(flat, layers, box):
    """Cut art and layers to a box, which may be larger than the canvas, and limit the size."""
    middle = flat.image.width / 2 - box[0], flat.image.height / 2 - box[1]
    flat = flatten.from_art(flat.image.crop(box))
    layers = layers and geometry.place(layers, flat.image.size, middle)
    if max(flat.image.size) > cleanup.SIDE_MAX:
        scale = cleanup.SIDE_MAX / max(flat.image.size)
        size = tuple(max(1, round(v * scale)) for v in flat.image.size)
        flat = flatten.resize(flat, *size)
        layers = layers and geometry.place(layers, size, (size[0] / 2, size[1] / 2), scale)
    return flat, layers


def slugify(text):
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:40].strip("-") or "decal"


def colors_of(flat):
    """Palette as (hex, share of the design), biggest first."""
    counts = [(flat.labels == i).sum() for i in range(len(flat.palette))]
    total = max(1, sum(counts))
    pairs = [("#%02x%02x%02x" % tuple(int(v) for v in c), float(n / total)) for c, n in zip(flat.palette, counts)]
    return sorted(pairs, key=lambda pair: -pair[1])


def canvas_units(size):
    longest = max(size)
    return round(size[0] * UNITS / longest), round(size[1] * UNITS / longest)


def pixels_of(area, size):
    """An area in canvas units (x, y, width, height) as a box of art pixels."""
    unit = max(size) / UNITS
    try:
        x, y, width, height = (float(v) * unit for v in area)
        box = max(0, round(x)), max(0, round(y)), min(size[0], round(x + width)), min(size[1], round(y + height))
    except (TypeError, ValueError, OverflowError):
        raise DecalError("The area is four numbers: x, y, width, height, in canvas units.") from None
    if box[2] - box[0] < 8 or box[3] - box[1] < 8:
        raise DecalError("That area is outside the canvas or too small.")
    return box


def describe_canvas(flat):
    width, height = canvas_units(flat.image.size)
    return f"{width} units wide and {height} high, with 0,0 at the top left"


def open_image(data):
    try:
        image = Image.open(io.BytesIO(data))
        image.load()
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError, Image.DecompressionBombError) as exc:
        raise DecalError("That is not a readable picture.") from exc
    image = ImageOps.exif_transpose(image).convert("RGBA")
    image.thumbnail((2400, 2400), Image.Resampling.LANCZOS)  # art ends up at most 1600 long
    return image


def _png(image):
    buffer = io.BytesIO()
    image.save(buffer, "PNG")
    return buffer.getvalue()


def _weight(art):
    return sum(p.weight for p in art.problems)


def _text(value, complaint):
    value = (value or "").strip()
    if not value:
        raise DecalError(complaint)
    return value


def _now():
    return time.strftime("%Y-%m-%dT%H:%M:%S") + f".{time.time_ns() % 10**9 // 10**6:03d}"


def _frame(size):
    """The picture shape that suits this art, and a canvas of that shape with the art in its middle."""
    width, height = size
    shape = "wide" if width > 1.25 * height else "tall" if height > 1.25 * width else "square"
    across, down = providers.SIZES[shape]
    scale = max(width / across, height / down) / 0.86
    big = round(across * scale), round(down * scale)
    return shape, big, (big[0] - width) // 2, (big[1] - height) // 2
