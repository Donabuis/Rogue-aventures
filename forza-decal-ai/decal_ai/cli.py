import argparse
import sys
from pathlib import Path

from . import config, fitter, geometry, pipeline
from .errors import DecalError
from .providers import PROVIDERS, SIZES


def build_parser():
    parser = argparse.ArgumentParser(prog="decal_ai", description="AI decal maker for Forza Horizon 6")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("setup", help="download the shape fitter")
    commands.add_parser("gui", help="open the window")

    make = commands.add_parser("make", help="prompt or image -> layer JSON")
    make.add_argument("prompt", nargs="?")
    make.add_argument("--image", type=Path, help="use this picture instead of a prompt")
    make.add_argument("--provider", choices=PROVIDERS, default="openai")
    make.add_argument("--shape", choices=SIZES, default="square")
    make.add_argument("--quality", choices=["low", "medium", "high"], default="medium", help="image quality")
    make.add_argument("--preset", choices=fitter.PRESETS, default="balanced", help="layer fitting preset")
    make.add_argument("--layers", type=int, help=f"override the preset, up to {fitter.MAX_LAYERS}")
    make.add_argument("--tolerance", type=int, default=48, help="background removal strength, 0-255")
    make.add_argument("--keep-background", action="store_true")
    make.add_argument("--seed", type=int)

    info = commands.add_parser("info", help="layer count and main colors")
    info.add_argument("json", type=Path)

    edit = commands.add_parser("edit", help="recolor, scale, rotate or mirror")
    edit.add_argument("json", type=Path)
    edit.add_argument("output", type=Path)
    edit.add_argument("--recolor", action="append", default=[], metavar="OLD=NEW", help="e.g. #ff0000=#00ffcc")
    edit.add_argument("--tolerance", type=int, default=60)
    edit.add_argument("--scale", type=float, default=1.0)
    edit.add_argument("--rotate", type=float, default=0.0, help="degrees clockwise")
    edit.add_argument("--flip", action="store_true", help="mirror, for the other side of the car")

    merge = commands.add_parser("merge", help="put one design on top of another")
    merge.add_argument("base", type=Path)
    merge.add_argument("overlay", type=Path)
    merge.add_argument("output", type=Path)
    merge.add_argument("--scale", type=float, default=1.0, help="overlay size")
    merge.add_argument("--x", type=float, help="overlay center (default: middle)")
    merge.add_argument("--y", type=float)
    return parser


def _write(result, path):
    if path.suffix.lower() != ".json":
        raise DecalError("The output file must end in .json.")
    if path.exists():
        raise DecalError(f"{path} already exists; choose another name.")
    result = geometry.grow_canvas(result)
    geometry.save(result, path)
    preview = path.with_suffix(".preview.png")
    geometry.render(result).save(preview)
    print(f"Wrote {path} and {preview.name}")
    print(f"Needs a template of at least {geometry.template_layers_needed(result)} layers.")


def run(args):
    if args.command == "setup":
        print(f"Shape fitter ready: {fitter.download_fitter()}")
    elif args.command == "gui":
        from .gui import main as gui

        gui()
    elif args.command == "make":
        options = {k: v for k, v in vars(args).items() if k != "command"}

        def progress(done, total):
            if done % 25 == 0 or done == total:
                print(f"\r  {done}/{total} layers", end="\n" if done == total else "", flush=True)

        result = pipeline.make(**options, progress=progress)
        print(f"\nJSON:    {result.json}\nPreview: {result.preview}")
        print(f"{result.layers} layers; needs a template of at least {result.template_layers}.")
        print("Check the preview, then import the JSON yourself in forza-painter-fh6's Import tab.")
    elif args.command == "info":
        data = geometry.load(args.json)
        width, height = geometry.size(data)
        print(f"{geometry.layer_count(data)} layers on {width:g}x{height:g}; "
              f"needs a template of at least {geometry.template_layers_needed(data)}")
        for color, share in geometry.palette(data):
            print(f"  {color}  {share:.0%}")
    elif args.command == "edit":
        data = geometry.load(args.json)
        for pair in args.recolor:
            old, _, new = pair.partition("=")
            data, changed = geometry.recolor(data, old, new, args.tolerance)
            print(f"{pair}: {changed} layers changed")
        _write(geometry.transform(data, args.scale, args.rotate, flip=args.flip), args.output)
    elif args.command == "merge":
        _write(geometry.merge(geometry.load(args.base), geometry.load(args.overlay), args.scale, args.x, args.y),
               args.output)


def main(argv=None):
    args = build_parser().parse_args(argv)
    config.load_env()
    try:
        run(args)
    except DecalError as exc:
        print(f"\nError: {exc}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print("\nStopped.", file=sys.stderr)
        return 130
    return 0
