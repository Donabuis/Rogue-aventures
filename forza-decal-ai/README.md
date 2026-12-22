# Forza Decal AI

Type a prompt, get a Forza Horizon 6 vinyl JSON.

```
prompt -> image model -> background removal and cleanup -> forza-painter GPU fitter -> JSON + preview
```

The app stops at the file. It never opens or writes to the game process; you import the JSON
yourself with [forza-painter-fh6](https://github.com/bvzrays/forza-painter-fh6/releases).

## Setup (Windows)

1. Install Python 3.10 or newer from python.org.
2. Double-click `setup.bat`. It installs Pillow and NumPy and downloads forza-painter-fh6's shape
   fitter (pinned version, checksum verified).
3. Pick where images come from:
   - **OpenAI**: put `OPENAI_API_KEY=...` in `.env`. Each image is billed to your account.
   - **Local**: start Stable Diffusion WebUI (AUTOMATIC1111 or Forge) with `--api` and choose `sdwebui`.
   - **Your own picture**: nothing to set up.
4. Double-click `run.bat`.

The fitter needs a GPU with current drivers (it loads `OpenCL.dll` and `vulkan-1.dll`).

## Import into FH6

1. In FH6, open the Vinyl Group Editor, load a template of plain circles and **ungroup** it. It needs
   at least the number of layers the app reports (drawn layers + 4 boundary layers).
2. In forza-painter-fh6, open Import, enter the template's exact layer count, add the JSON from
   `out/<job>/` and import. Stay in that game menu until it finishes.

Importing modifies the running game's memory. That can break the game's terms of service and put your
account at risk, privately or publicly shared.

## Presets

| Preset | Layers | Random samples | Use |
| --- | ---: | ---: | --- |
| test | 150 | 5,000 | Check the pipeline |
| fast | 1,000 | 60,000 | Drafts |
| balanced | 1,800 | 120,000 | Logos and most decals |
| slow | 2,500 | 220,000 | Characters |
| best | 2,996 | 350,000 | Full side panels |

## Command line

In a terminal in this folder, after `.venv\Scripts\activate`:

```
python -m decal_ai make "cyberpunk oni mask with neon teal horns"
python -m decal_ai make --image logo.png --preset slow
python -m decal_ai info  design.json
python -m decal_ai edit  design.json right-side.json --flip
python -m decal_ai edit  design.json blue.json --recolor "#c81e3a=#1e50c8" --tolerance 90
python -m decal_ai merge design.json logo.json combined.json --scale 0.3 --x 900 --y 400
```

- `edit` and `merge` never overwrite a file, and refuse results over 2,996 layers.
- Recoloring the JSON leaves some patches of the old color, because layers are semi-transparent and
  overlap. For a clean result, recolor `art.png` and run it again with `--image`.
- If part of the art vanishes with the background, lower `--tolerance`; if a rim is left, raise it.

## Tests

`pip install pytest`, then `pytest`.
