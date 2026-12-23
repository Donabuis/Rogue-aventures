"""MCP server: gives any AI app on this PC eyes and hands for making decals.

MCP is the common plug between AI apps and tools. An app starts this program and
talks to it through stdin and stdout, or connects to it on localhost.
"""
import functools
import threading
import time
import traceback
from concurrent.futures import ThreadPoolExecutor, wait
from typing import Annotated, Literal

import anyio.from_thread
from mcp.server.mcpserver import Context, Image, MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp_types import ToolAnnotations
from pydantic import Field

from . import __version__, doctor, look
from .config import PORT
from .errors import DecalError
from .studio import Studio

PATIENCE = 45  # seconds a tool may take; many AI apps give up after 60

GUIDE = """\
Make decals (vinyl groups) for Forza Horizon 6. A decal starts as artwork, which is then rebuilt from up to 2,996 \
colored ellipses, the only thing the game can import.

How to get a good one:
1. Artwork. draw_decal: you write SVG. Free and exact; best for logos, numbers, letters, stripes, emblems and \
simple mascots. create_decal: an image service paints it; best for characters and animals, but it can cost the user \
money and needs a key.
2. Look at the picture you get back, critically. Is it what the user asked for? Would it read from ten meters away on a \
moving car? Is anything cut off, lopsided, misspelled or floating loose? Fix it with paint_decal, adjust_decal, \
edit_decal or a better draw_decal. Two or three rounds beat one.
3. build_layers. It runs on the user's graphics card for minutes. Then compare layers with artwork and sharpen weak \
areas that matter, such as eyes and letters.
4. Tell the user where the finished file is. They import it by hand: Forza Horizon 6 open in the Vinyl Group Editor on \
an ungrouped template of plain white circles, then the Import tab of forza-painter. These tools never touch the game, \
and neither should you.

What ellipses copy well: large shapes in 3 to 8 flat, contrasting colors with thick outlines (at least 12 units). \
What they copy badly: gradients, hairlines, small text, textures, transparency.

Coordinates: the longest side of the canvas is 1000 units, 0,0 is the top left, y points down. Pictures of the whole \
canvas have one pixel per unit. Every change makes a new version, so nothing is ever lost; undo_decal goes back."""

DecalName = Annotated[str, Field(description="Which decal: its name, or 'latest' for the one changed last.")]
Quality = Annotated[Literal["low", "medium", "high"], Field(description="Better pictures cost more.")]
Area = Annotated[list[float] | None, Field(description="x, y, width, height in canvas units.")]
NewName = Annotated[str | None, Field(description="A short name for the decal, such as 'oni-mask'.")]
KeepBackground = Annotated[bool, Field(description="Keep the background as part of the design. "
                                                   "Normally a plain background is removed.")]


class Errands:
    """Slow work that goes on in the background when its caller cannot wait any longer.

    Asking for the same thing again joins the running work, or picks up its
    result, so an impatient AI never pays for the same picture twice.
    """

    def __init__(self):
        self.running, self.lock, self.pool = {}, threading.Lock(), ThreadPoolExecutor(4, "errand")

    def do(self, key, work, tick):
        with self.lock:
            task = self.running.get(key) or self.pool.submit(work)
            self.running[key] = task
        until = time.monotonic() + PATIENCE
        while not task.done() and time.monotonic() < until:
            tick()
            wait([task], 1)
        if not task.done():
            return None
        with self.lock:
            self.running.pop(key, None)
        return task.result()


def make_server(studio, pictures=True):
    taste = studio.style()
    guide = GUIDE + (f"\n\nWhat this user likes: {taste}" if taste else "")
    server = MCPServer("forza-decals", title="Forza decals", instructions=guide, version=__version__,
                       log_level="WARNING")
    errands = Errands()

    def tool(title, reads=False, outside=False):
        """Register a function as a tool that reports problems in words an AI can act on."""
        hints = ToolAnnotations(readOnlyHint=reads, destructiveHint=False, openWorldHint=outside)

        def register(function):
            @functools.wraps(function)
            def safe(*args, **kwargs):
                try:
                    return function(*args, **kwargs)
                except DecalError as exc:
                    raise ToolError(str(exc)) from exc
                except Exception as exc:
                    raise ToolError(f"Unexpected {type(exc).__name__}: {exc}. {note_down(function.__name__)}") from exc

            return server.tool(title=title, annotations=hints, structured_output=False)(safe)

        return register

    def note_down(tool_name):
        log = studio.folder / "problems.log"
        try:
            studio.folder.mkdir(parents=True, exist_ok=True)
            with open(log, "a", encoding="utf-8") as file:
                file.write(f"{time.ctime()} {tool_name}\n{traceback.format_exc()}\n")
        except OSError as exc:
            return f"It could not be written to {log} either: {exc}"
        return f"Details are in {log}"

    def show(decal, advice=None, view="best", area=None, grid=False):
        text = look.describe(look.summary(studio, decal))
        if pictures:
            return [f"{text}\n{advice}" if advice else text,
                    Image(data=look.as_jpeg(look.picture(decal, view, area, grid)), format="jpeg")]
        return "\n".join(filter(None, [text, look.letter_map(decal, area), advice]))

    def artwork(decal):
        likes = studio.style()
        fixing = ("Next: compare this picture with what the user asked for" + (f" and what they like ({likes})" if likes
                  else "") + ", and fix what is wrong. ")
        built = decal.version["built"]
        return show(decal, fixing + ("The layers are finished as well." if built else "When it is right, call build_layers."))

    def ticker(ctx, message, status=None):
        """Tells apps that show progress what is going on."""
        began = time.monotonic()

        def tick():
            done, total = (status() if status else (time.monotonic() - began, None))
            try:
                anyio.from_thread.run(ctx.report_progress, done, total, message)
            except Exception:
                pass  # the app is not interested or gone; the work goes on

        return tick

    # --- artwork ------------------------------------------------------------

    @tool("Draw a decal")
    def draw_decal(
        svg: Annotated[str, Field(description="A complete SVG drawing with a viewBox, such as "
                                              "<svg viewBox=\"0 0 1000 600\">...</svg>. Leave the background empty.")],
        name: NewName = None,
        replace: Annotated[str | None, Field(description="Name of an existing decal: the drawing becomes its next "
                                                         "version instead of a new decal.")] = None,
        keep_background: KeepBackground = False,
    ):
        """Make decal artwork from SVG that you write. Free, exact, instant.

        Draw like a sticker maker: a strong silhouette, 3 to 8 flat colors with high contrast, outlines at least 12
        units thick at a viewBox 1000 wide, no gradients, filters or thin lines. Text works (font-family sans-serif,
        heavy weight); paths and polygons are safer for special lettering. You get the picture back: check it, and
        send a better version with `replace` until it is right.
        """
        return artwork(studio.draw(svg, name, replace, keep_background))

    @tool("Create a decal from words", outside=True)
    def create_decal(
        ctx: Context,
        description: Annotated[str, Field(description="What the decal shows: subject, pose, view, colors, mood. "
                                                      "One subject. Style rules for decals are added for you.")],
        shape: Literal["square", "wide", "tall"] = "square",
        quality: Quality = "medium",
        name: NewName = None,
    ):
        """Have an image service paint decal artwork. Uses the user's OpenAI key (costs money) or local Stable Diffusion.

        The picture is checked for cut-off edges, tiny detail, hairlines and shading, and asked for again up to twice
        if it fails. It can take minutes. If it is not ready in time you are told so: call again with exactly the same
        arguments to go on waiting. That does not start or pay for another picture.
        """
        decal = errands.do(("create", description, shape, quality, name),
                           lambda: studio.create(description, shape, quality, name=name),
                           ticker(ctx, "Waiting for the picture"))
        if decal is None:
            return "The picture is not ready yet. Call create_decal again with exactly the same arguments to get it."
        return artwork(decal)

    @tool("Import a file from this PC")
    def import_file(
        path: Annotated[str, Field(description="Full path of a PNG, JPG, WebP or SVG picture, or of a layer JSON "
                                               "made by forza-painter.")],
        name: NewName = None,
        keep_background: KeepBackground = False,
    ):
        """Make a decal from a picture or a finished layer file on this PC."""
        return artwork(studio.bring_in(path, name, keep_background))

    # --- changes --------------------------------------------------------------

    @tool("Edit a decal with words", outside=True)
    def edit_decal(
        ctx: Context,
        change: Annotated[str, Field(description="One clear change, such as 'make the horns longer and gold'.")],
        decal: DecalName = "latest",
        quality: Quality = "medium",
    ):
        """Have an image service change the artwork. Everything the change does not touch stays exactly as it was.

        For new colors, mirroring or turning use adjust_decal, and for adding or erasing plain shapes use paint_decal:
        both are free and exact. If the picture is not ready in time, call again with exactly the same arguments.
        """
        changed = errands.do(("edit", change, decal, quality), lambda: studio.change(decal, change, quality),
                             ticker(ctx, "Waiting for the picture"))
        if changed is None:
            return "The picture is not ready yet. Call edit_decal again with exactly the same arguments to get it."
        return artwork(changed)

    @tool("Paint on a decal or erase")
    def paint_decal(
        svg: Annotated[str, Field(description="SVG in canvas units, such as <svg><circle cx=\"500\" cy=\"300\" "
                                              "r=\"40\" fill=\"#ffd60a\"/></svg>. It may stick out of the canvas, "
                                              "which then grows.")],
        decal: DecalName = "latest",
        erase: Annotated[bool, Field(description="Remove what the SVG covers instead of painting it.")] = False,
    ):
        """Paint SVG shapes on top of the artwork, or erase parts of it. Free and exact.

        Find the right coordinates first with look_at_decal and its grid.
        """
        return artwork(studio.paint(decal, svg, erase))

    @tool("Recolor, mirror or turn a decal")
    def adjust_decal(
        decal: DecalName = "latest",
        recolor: Annotated[dict[str, str] | None, Field(description="Colors of the decal and their replacements, "
                                                                    "such as {\"#d62828\": \"#00b4d8\"}.")] = None,
        mirror: Annotated[bool, Field(description="Swap left and right, for the other side of the car.")] = False,
        rotate: Annotated[float, Field(description="Degrees, clockwise.")] = 0,
    ):
        """Change colors, mirror or turn a decal. Free, exact, and finished layers stay finished."""
        return artwork(studio.adjust(decal, list((recolor or {}).items()), mirror, rotate))

    @tool("Put one decal on another")
    def combine_decals(
        decal: Annotated[str, Field(description="The decal that gets the other one on top.")],
        other: Annotated[str, Field(description="The decal to put on it.")],
        x: Annotated[float | None, Field(description="Where its middle goes, in canvas units. Default: center.")] = None,
        y: float | None = None,
        width: Annotated[float, Field(description="How wide it becomes, in canvas units.")] = 300,
    ):
        """Put a copy of one decal on top of another, for example a number on a badge. Finished layers are reused."""
        return artwork(studio.combine(decal, other, x, y, width))

    @tool("Undo")
    def undo_decal(
        decal: DecalName = "latest",
        version: Annotated[int | None, Field(description="Go to this version. Default: the one before.")] = None,
    ):
        """Go back to an earlier version. Later versions are kept, so an undo can be undone as well."""
        return artwork(studio.undo(decal, version))

    # --- layers -----------------------------------------------------------------

    @tool("Build the layers")
    def build_layers(
        ctx: Context,
        decal: DecalName = "latest",
        detail: Annotated[Literal["draft", "auto", "max"], Field(
            description="draft: 500 layers, a quick look. auto: as many as help, best for almost everything. "
                        "max: up to 2,996 and much slower, for big detailed panels.")] = "auto",
        sharpen: Annotated[list[float] | None, Field(
            description="Spend up to 400 extra layers on one area of a built decal: x, y, width, height in canvas "
                        "units.")] = None,
    ):
        """Turn the finished artwork into layers for the game, on the user's graphics card.

        Takes minutes. If it is still running after 45 seconds you get the progress: call again with the same decal to
        go on waiting, or tell the user it is running and check later. Interrupted builds continue where they stopped.
        """
        chosen = studio.build(decal, detail, sharpen)
        until = time.monotonic() + PATIENCE

        def status():
            now = studio.status(chosen)
            return now.get("layers", 0), now.get("limit")

        tick = ticker(ctx, "Building layers", status)
        while time.monotonic() < until and studio.wait(chosen, 2)["state"] == "building":
            tick()
        state = studio.status(chosen)
        if state["state"] == "building":
            text = look.describe(look.summary(studio, chosen))
            return f"{text}\nStill running. Call build_layers for '{chosen.id}' again to go on waiting, or stop_build " \
                   "to keep what is there."
        if state["state"] != "built":
            raise ToolError(state.get("error") or "The build ended without layers. Call check_setup to find out why.")
        return show(studio.find(chosen), "This is what the game will show. Look closely: if a spot that matters is rough, "
                                         "sharpen it. Then tell the user where the file is.", "layers")

    @tool("Stop a build")
    def stop_build(decal: DecalName = "latest"):
        """End a running build and keep the layers it has so far."""
        if not studio.stop(decal):
            return "Nothing is being built for that decal."
        studio.wait(decal, 30)
        return show(studio.find(decal))

    # --- looking ------------------------------------------------------------------

    @tool("Look at a decal", reads=True)
    def look_at_decal(
        decal: DecalName = "latest",
        view: Annotated[Literal["best", "art", "layers", "compare", "letters"], Field(
            description="art: the artwork. layers: what the game will show. compare: artwork beside layers. "
                        "letters: a map made of text, for AIs that cannot see pictures.")] = "best",
        area: Area = None,
        grid: Annotated[bool, Field(description="Draw lines with coordinates, to find exact places.")] = False,
    ):
        """See a decal, whole or zoomed in on an area, with its colors, size, notes and progress."""
        found = studio.find(decal)
        if view == "letters":
            return f"{look.describe(look.summary(studio, found))}\n{look.letter_map(found, area)}"
        return show(found, None, view, area, grid)

    @tool("List decals", reads=True)
    def list_decals():
        """All decals on this PC, last changed first, and what the user likes."""
        lines = []
        for decal in studio.decals()[:40]:
            state = studio.status(decal)
            built = f"{state['layers']} layers, {state['match']:.0f}% match" if state["state"] == "built" else state["state"]
            lines.append(f"{decal.id}: version {decal.number}, {built}. {decal.version['what']}")
        likes = studio.style()
        return "\n".join(lines or ["No decals yet."]) + (f"\nThe user likes: {likes}" if likes else "")

    @tool("Check the setup", reads=True)
    def check_setup():
        """Test the graphics card, the shape fitter and the image service, and say what to fix. Takes a few seconds."""
        return doctor.report(doctor.check(studio))

    @tool("Remember the user's taste")
    def save_style_note(
        note: Annotated[str, Field(description="One short sentence, such as 'Prefers neon colors on black'.")],
    ):
        """Remember something the user said they like or dislike in decals.

        Every AI on this PC sees the note, and it is added to every request for artwork. Only save what the user said.
        """
        return f"Saved. All notes: {studio.add_style(note)}\nThe user can edit them in {studio.folder / 'my-style.txt'}"

    return server


def serve(http=False, port=PORT, pictures=True):
    studio = Studio()
    studio.folder.mkdir(parents=True, exist_ok=True)
    server = make_server(studio, pictures)
    try:
        if http:
            server.run("streamable-http", host="127.0.0.1", port=port)
        else:
            server.run("stdio")
    except KeyboardInterrupt:
        pass
    finally:
        studio.close()
