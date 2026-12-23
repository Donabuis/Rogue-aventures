"""Command line. AIs that can run programs but do not speak MCP can use it with --json."""
import argparse
import json
import sys
import time
from pathlib import Path

from . import build, config, connect, doctor, fitter, look
from .errors import DecalError
from .providers import PROVIDERS, QUALITIES, SIZES
from .studio import Studio

DECAL = dict(nargs="?", default="latest", help="name of the decal (default: the one changed last)")


def build_parser():
    parser = argparse.ArgumentParser(
        prog="decal", description="Make, edit and build decals for Forza Horizon 6.",
        epilog="Positions and sizes are canvas units: the longest side is 1000, 0,0 is the top left.")
    shared = argparse.ArgumentParser(add_help=False)
    shared.add_argument("--json", action="store_true", help="print the result as JSON")
    commands = parser.add_subparsers(dest="command", required=True, metavar="command")

    def add(name, text):
        return commands.add_parser(name, help=text, description=text, parents=[shared])

    create = add("create", "have an image service draw a new decal")
    create.add_argument("description")
    create.add_argument("--shape", choices=SIZES, default="square")
    create.add_argument("--quality", choices=QUALITIES, default="medium")
    create.add_argument("--provider", choices=PROVIDERS)
    create.add_argument("--name")

    draw = add("draw", "make a decal from an SVG drawing")
    draw.add_argument("svg", help="SVG file, or - to read it from standard input")
    draw.add_argument("--name")
    draw.add_argument("--replace", metavar="DECAL", help="make it the next version of this decal")
    draw.add_argument("--keep-background", action="store_true")

    bring = add("import", "make a decal from a picture, an SVG file or a layer JSON")
    bring.add_argument("file")
    bring.add_argument("--name")
    bring.add_argument("--keep-background", action="store_true")

    edit = add("edit", "have an image service change a decal")
    edit.add_argument("decal", help="name of the decal, or latest")
    edit.add_argument("change", help="what to change, in one sentence")
    edit.add_argument("--quality", choices=QUALITIES, default="medium")
    edit.add_argument("--provider", choices=PROVIDERS)

    paint = add("paint", "paint SVG shapes on a decal, or erase with them")
    paint.add_argument("decal", help="name of the decal, or latest")
    paint.add_argument("svg", help="SVG file, or - to read it from standard input")
    paint.add_argument("--erase", action="store_true")

    adjust = add("adjust", "recolor, mirror or turn a decal")
    adjust.add_argument("decal", **DECAL)
    adjust.add_argument("--recolor", action="append", default=[], metavar="OLD=NEW", help="such as #ff0000=#00ffcc")
    adjust.add_argument("--mirror", action="store_true", help="for the other side of the car")
    adjust.add_argument("--rotate", type=float, default=0, metavar="DEGREES", help="clockwise")

    combine = add("combine", "put a copy of one decal on another")
    combine.add_argument("decal")
    combine.add_argument("other", help="the decal that goes on top")
    combine.add_argument("--x", type=float, help="where its middle goes (default: center)")
    combine.add_argument("--y", type=float)
    combine.add_argument("--width", type=float, default=300)

    undo = add("undo", "go back to an earlier version")
    undo.add_argument("decal", **DECAL)
    undo.add_argument("--version", type=int, help="default: the one before")

    make = add("build", "turn the artwork into layers for the game")
    make.add_argument("decal", **DECAL)
    make.add_argument("--detail", choices=build.DETAILS, default="auto")
    make.add_argument("--sharpen", type=float, nargs=4, metavar=("X", "Y", "WIDTH", "HEIGHT"),
                      help="spend extra layers on one area")

    stop = add("stop", "end a running build and keep what it has")
    stop.add_argument("decal", **DECAL)

    see = add("look", "save a picture of a decal")
    see.add_argument("decal", **DECAL)
    see.add_argument("--view", choices=["best", "art", "layers", "compare", "letters"], default="best")
    see.add_argument("--area", type=float, nargs=4, metavar=("X", "Y", "WIDTH", "HEIGHT"))
    see.add_argument("--grid", action="store_true", help="draw lines with coordinates")
    see.add_argument("--output", type=Path, help="default: look.png in the folder of the decal")

    add("list", "all decals")
    style = add("style", "show what you like, or add a note that goes into every request for artwork")
    style.add_argument("note", nargs="?")
    add("check", "test the graphics card and everything else a build needs")
    add("setup", "download the shape fitter")
    ai = add("connect", "add the decal tools to the AI apps on this PC")
    ai.add_argument("--yes", action="store_true", help="do not ask")
    ai.add_argument("--remove", action="store_true", help="take them out again")
    serve = add("serve", "run the tool server for AI apps")
    serve.add_argument("--http", action="store_true", help="on http://127.0.0.1 instead of standard input and output")
    serve.add_argument("--port", type=int, default=config.PORT)
    serve.add_argument("--no-pictures", action="store_true", help="for AIs that cannot see: letters instead")
    add("gui", "open the window")
    return parser


def run(args, studio):
    command = args.command
    if command == "create":
        return studio.create(args.description, args.shape, args.quality, args.provider, args.name)
    if command == "draw":
        return studio.draw(_svg(args.svg), args.name or Path(args.svg).stem.strip("-") or None, args.replace,
                           args.keep_background)
    if command == "import":
        return studio.bring_in(args.file, args.name, args.keep_background)
    if command == "edit":
        return studio.change(args.decal, args.change, args.quality, args.provider)
    if command == "paint":
        return studio.paint(args.decal, _svg(args.svg), args.erase)
    if command == "adjust":
        return studio.adjust(args.decal, [tuple(pair.split("=", 1)) for pair in args.recolor if _pair(pair)],
                             args.mirror, args.rotate)
    if command == "combine":
        return studio.combine(args.decal, args.other, args.x, args.y, args.width)
    if command == "undo":
        return studio.undo(args.decal, args.version)
    if command == "build":
        return _build(studio, args)
    if command == "stop":
        if not studio.stop(args.decal):
            raise DecalError("Nothing is being built for that decal.")
        studio.wait(args.decal, 30)
        return studio.find(args.decal)
    if command == "look":
        return _look(studio, args)
    if command == "list":
        rows = [{"decal": d.id, "version": d.number, "what": d.version["what"], "layers": studio.status(d)}
                for d in studio.decals()]
        text = [f"{row['decal']:42} version {row['version']:<3} {_state(row['layers'])}" for row in rows]
        return {"decals": rows}, "\n".join(text) or "No decals yet."
    if command == "style":
        notes = studio.add_style(args.note) if args.note else studio.style()
        return {"style": notes}, notes or "No notes yet. Add one with: style \"I like neon colors on black\""
    if command == "check":
        results = doctor.check(studio)
        return {"checks": [{"fine": fine, "text": text} for fine, text in results]}, doctor.report(results)
    if command == "setup":
        path = fitter.download_fitter()
        return {"fitter": str(path)}, f"Shape fitter ready: {path}"
    if command == "connect":
        return _connect(args)
    raise AssertionError(command)


def _svg(name):
    if name == "-":
        return sys.stdin.read()
    try:
        return Path(name).read_text(encoding="utf-8-sig")
    except (OSError, UnicodeDecodeError) as exc:
        raise DecalError(f"Could not read {name}: {exc}") from exc


def _pair(text):
    if "=" not in text:
        raise DecalError(f"'{text}' should look like #ff0000=#00ffcc.")
    return True


def _state(status):
    if status["state"] == "built":
        return f"{status['layers']} layers, {status['match']:.1f}% match"
    return status["state"]


def _build(studio, args):
    decal = studio.build(args.decal, args.detail, args.sharpen)
    began = time.monotonic()
    try:
        while (status := studio.wait(decal, 1))["state"] == "building":
            if not args.json:
                print(f"\r{look.progress(status)}, {time.monotonic() - began:.0f} s   ", end="", flush=True)
    except KeyboardInterrupt:
        print("\nStopping...", file=sys.stderr)
        studio.stop(decal)
        status = studio.wait(decal, 30)
    if not args.json:
        print()
    if status["state"] != "built":
        raise DecalError(status.get("error") or "The build ended without layers.")
    return studio.find(decal)


def _look(studio, args):
    decal = studio.find(args.decal)
    facts = look.summary(studio, decal)
    if args.view == "letters":
        text = look.letter_map(decal, args.area)
        return {**facts, "letters": text}, f"{look.describe(facts)}\n{text}"
    path = (args.output or decal.folder / "look.png").resolve()
    image = look.picture(decal, args.view, args.area, args.grid)
    try:
        image.save(path)
    except (OSError, ValueError) as exc:
        raise DecalError(f"Could not save {path}: {exc}") from exc
    return {**facts, "picture": str(path)}, f"{look.describe(facts)}\nPicture: {path}"


def _connect(args):
    apps = connect.find_apps()
    names = ", ".join(app.name for app in apps)
    if not apps:
        return {"connected": []}, "None of the AI apps this can set up were found.\n\n" + connect.by_hand()
    if not args.yes and not args.json:
        question = "Take the decal tools out of" if args.remove else "Add the decal tools to"
        print(f"AI apps on this PC: {names}")
        if input(f"{question} all of them? Enter = yes, n = no: ").strip().lower() not in ("", "y", "yes"):
            return {"connected": []}, "Nothing was changed.\n\n" + connect.by_hand()
    text = connect.connect_all(apps, connect.disconnect if args.remove else connect.connect)
    if not args.remove:
        text += ("\nThen ask for a decal, for example: \"Make me a decal of a wolf head in black and neon green.\"\n\n"
                 + connect.by_hand())
    done = [line[4:] for line in text.splitlines() if line.startswith("OK  ")]
    return {"removed" if args.remove else "connected": done}, text


def main(argv=None):
    for stream in (sys.stdin, sys.stdout, sys.stderr):  # programs that call this one expect UTF-8, also on Windows
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    args = build_parser().parse_args(argv)
    config.load_env()
    if args.command == "gui":
        from .gui import main as gui

        return gui()
    if args.command == "serve":
        from .server import serve

        return serve(args.http, args.port, not args.no_pictures)
    # News replaces the progress line of a build, which stays on one line of the terminal.
    studio = Studio(log=lambda text: None if args.json else print(f"\r{text:<60}", file=sys.stderr))
    try:
        result = run(args, studio)
        if not isinstance(result, tuple):
            facts = look.summary(studio, result)
            result = facts, look.describe(facts)
        print(json.dumps(result[0], indent=1) if args.json else result[1])
        return 0
    except DecalError as exc:
        print(json.dumps({"error": str(exc)}) if args.json else f"Error: {exc}",
              file=sys.stdout if args.json else sys.stderr)
        return 1
    except KeyboardInterrupt:
        print("\nStopped.", file=sys.stderr)
        return 130
    finally:
        studio.close()
