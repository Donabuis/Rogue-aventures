# Forza Decal AI

Make decals (vinyl groups) for Forza Horizon 6 from words, a picture or a drawing. Change them as often
as you like. Then turn them into the colored ellipses the game can import. Use it through a window, or
let the AI apps on your PC use it as a tool.

```
words, picture or SVG -> cleaned artwork -> changes, with undo -> layers from your graphics card -> file to import
```

It stops at the file. It never opens the game or writes to it; the import stays in your hands.

## Setup (Windows)

1. Install Python 3.11 or newer (64-bit) from [python.org](https://www.python.org/downloads/).
2. Double-click `setup.bat`. It installs what is needed, downloads the shape fitter of
   [forza-painter-fh6](https://github.com/bvzrays/forza-painter-fh6) (pinned version, checksum verified) and
   does a test build on your graphics card. Run it again after every update of this folder.
3. Double-click `run.bat` for the window, `connect.bat` for your AI apps, or both.

Artwork can come from:

| Source | Needs | Costs |
| --- | --- | --- |
| Your AI app draws it as SVG | `connect.bat` | nothing extra |
| Your own picture (PNG, JPG, WebP, SVG) or layer JSON | nothing | nothing |
| OpenAI pictures | a key: "Picture service..." in the window, or `.env` | billed per picture, at most 25 a day unless you change that in `.env` |
| Stable Diffusion WebUI on your PC (AUTOMATIC1111 or Forge) | started with `--api` | nothing |

## Let your AIs use it

Double-click `connect.bat`. It finds Claude Desktop, Claude Code, ChatGPT and Codex, Cursor, LM Studio, Gemini CLI,
Copilot, Windsurf and Devin, and adds the tools to their settings. The old settings file is kept next to
the new one. Restart the apps, then just ask:

> Make me a decal of a wolf head in black and neon green, for the hood.
>
> Make the ears longer. Now build it.
>
> Mirror it for the other side, and put my number 27 under it.

The AI gets pictures back, not only text: it sees its own artwork, compares the layers with it and fixes what
is wrong. It can draw, edit, recolor, mirror, combine, build, sharpen weak spots and undo. What you tell it
about your taste is kept in `out/my-style.txt`, where every AI on the PC finds it. You can edit that file.

- **Any other app that supports MCP**: `connect.bat` prints the entry to paste into its settings.
- **Apps that want a web address**: start `serve.bat` and enter `http://127.0.0.1:8765/mcp`. Only programs on
  this PC can reach it.
- **AIs that cannot see pictures**: add `--no-pictures` to the entry's `args`. They get a map made of letters.
- **AIs that can only run commands**: `decal.bat --help`. Every command takes `--json`.

`connect.bat --remove` takes the tools out again.

## Change a decal

Every change makes a new version, so nothing is lost and Undo always works.

| What | How | Cost |
| --- | --- | --- |
| Anything you can say in a sentence | "Change" in the window. An image service redraws it, and everything outside the change is put back exactly as it was | one or two pictures |
| Colors, mirror, turn | Click a color, "Mirror", "Turn". Finished layers stay finished | free |
| Put a decal on another | "Add a decal...". Finished layers are reused | free |
| Paint, erase, exact shapes | Ask your AI, or `decal.bat paint` | free |
| More detail in one place | "Sharpen a spot" | free |

## Build the layers

| Detail | Layers | For |
| --- | --- | --- |
| draft | up to 500 | a quick look |
| auto | as many as help, up to 2,996 | almost everything |
| max | up to 2,996 and three times the search per layer | big, detailed side panels |

What it does so that a decal comes out right:

- Artwork is checked before a layer is made. Generated art that is cut off, cluttered or full of hairlines is
  asked for again, up to two times. What is left is shown as a note.
- Backgrounds, blurry edges and color noise are removed. Every pixel gets one of a few solid colors.
- Layers are tidied up after each round: every layer is nudged until its edges fit, colors are corrected, and
  useless layers are dropped so that others can take their place.
- If the graphics driver crashes or hangs, the build goes on from its last file, first with less load and then
  with Vulkan instead of OpenCL. After a crash of the PC, press Build again: it continues.
- A file is offered for import only after it has been read back and every layer has been checked.

It cannot promise a perfect decal. Ellipses copy large flat shapes well, and small text, hairlines and
gradients badly. The match in percent and the "Layers" picture show what you will get before you import it.

## Import into Forza Horizon 6

1. In the game, open the Vinyl Group Editor, load a template of plain white circles and **ungroup** it. It needs
   at least as many layers as the decal says (its layers plus 4, and never under 100).
2. In forza-painter-fh6, open Import, enter the exact number of layers of the template, choose the file from
   `out/ready/` and import. Stay in that menu of the game until it is finished.

Importing changes the memory of the running game. That can break the terms of service and put your account at
risk, whether you share the decal or not. Try new decals privately first.

## When something is wrong

| Problem | Fix |
| --- | --- |
| Anything about the setup | `decal.bat check` tests everything and says what to do |
| Windows warns about a `.bat` file | It does that for programs from the internet. If you got this folder from your own repository: "More info", then "Run anyway" |
| "Cannot use the graphics card" | Install current drivers from NVIDIA, AMD or Intel |
| Builds are very slow | `FITTER_SAMPLES=30000` in `.env`, or detail "draft" |
| Low match | Fewer and larger shapes in the artwork; "Sharpen a spot"; detail "max" |
| Parts vanish with the background | Use a picture with a transparent background, or import it with `--keep-background` |
| An AI app does not show the tools | Quit it completely, also next to the clock, and start it again |

Files are in `out/`: one folder per decal with all its versions, and `out/ready/` with what can be imported.
Decals from the first version of this app stay in `out/` too; bring them in with "Use my own picture or file...".

## Tests

`.venv\Scripts\python.exe -m pip install pytest`, then `.venv\Scripts\python.exe -m pytest`. They use a stand-in
for the shape fitter, so they need no graphics card, key or game.
