# Common Atlas — native edition

A native remake of Common Atlas (the living-world strategy sandbox) built with **Godot 4.8 (.NET)**.
The previous edition was a web page inside an Android WebView; this one is a real engine project:
GPU-rendered map, native touch camera, native UI, native saves.

## How it is put together

| Layer | Where | What it does |
| --- | --- | --- |
| Rules | `game/rules/*.mjs` | The game's own rule modules (worlds, wars, charters, dynasties, history…), unchanged from 2.11.0. |
| Rules host | `game/src/Rules`, `game/src/Sim` | Runs the rule modules in an embedded script engine (Jint) on its own thread, with the hottest loop (supply spread) replaced by a C# kernel and the rasterised base map of Europe cached (`game/cache`). `rules/host-bridge.mjs` starts worlds and advances seasons exactly the way the web page did. |
| Map | `game/src/Map`, `game/shaders/map.gdshader` | The map is drawn by one shader from two small textures (cell state + nation inks): smooth frontiers and coasts, terrain, rivers. Labels, city marks and landmark art are drawn on top in screen space. |
| Interface | `game/src/Ui`, `game/src/App.cs` | Title screen, HUD, event wire, sheets (nations, places, wars, history, menu), saves, Android back handling. |
| Sound | `game/src/Audio`, `game/assets/audio`, `tools/audio` | The web edition synthesises its sound in code. `tools/audio/render.mjs` runs that code and writes the effects, the landscape loops and the two scores as files; `AudioDirector` plays them at the original's levels and on the original's cues. |

Because the rules are the original modules, a world played here evolves exactly as it does in the
web edition. `tools/rules-check` proves it: it runs the same seasons through the C# host and through
Node and compares a hash of the complete world state.

```
cd tools/rules-check
dotnet build -c Release
node reference.mjs ../../game/rules '{"mapId":"europe"}' 240
dotnet bin/Release/net10.0/RulesCheck.dll ../../game/rules '{"mapId":"europe"}' 240
# both print the same STATE line (tick, rng, events, owner hash, world hash)

# after changing rules/geography.mjs, rebuild the cache that ships with the game:
rm -rf ../../game/cache && dotnet bin/Release/net10.0/RulesCheck.dll ../../game/rules '{"mapId":"europe"}' 1 --cache ../../game/cache
```

## Building

Requirements: Godot 4.8 **.NET** editor, .NET 10 SDK. For Android: the Android SDK
(platform-tools, build-tools 36.1.0, platform 36), a JDK, and the Godot 4.8 .NET export templates.

```
cd game
dotnet build CommonAtlas.csproj            # compile the C# code
godot --path . --import                     # first time only: import art, fonts and sound
godot --path .                              # run on the desktop

node ../tools/audio/render.mjs              # only after changing the sound code in rules/: re-render assets/audio (needs ffmpeg)

# Android (set your own keystore; a debug keystore works for sideloading)
export GODOT_ANDROID_KEYSTORE_RELEASE_PATH=/path/to/your.keystore
export GODOT_ANDROID_KEYSTORE_RELEASE_USER=alias
export GODOT_ANDROID_KEYSTORE_RELEASE_PASSWORD=password
godot --headless --path . --export-release "Android" build/CommonAtlas.apk
```

The Android preset builds arm64-v8a. The app id is `com.commonatlas.atlas`, so it installs next to
the WebView edition instead of replacing it.

Scripted runs (used for automated screenshots) take steps after `--`:

```
godot --path game --fixed-fps 60 -- 'start={"mapId":"europe"}' seasons=20 shot=/tmp/map.png tap=206,520 shot=/tmp/nation.png quit
```

## Status

Working: title screen, Smart Mode (the original adaptive clock picks the stories, sets the pace and
moves the camera), the 15 guided
stories that ship as saved worlds, the four prebuilt worlds, generated worlds
(continents / islands / one landmass, four sizes, custom seed), the three campaigns (take command or
watch), live map with pan / pinch / double-tap zoom, night atlas, political / terrain / province
layers, nation sheets with flags, places, wars, history, event wire, speed control, single-season
step, taking command of a nation with war / peace / alliance / training orders, quick save, autosave
and resume (saves use the original campaign save format), sound and music (both scores, the wind and
water beds, and the effects for buttons, map taps and each season's news, with switches in the menus).

Not ported yet: the stories that the web edition generates on the fly, First towns and Blank world
(town placement), front orders and god tools on the map, the charter studio and campaign planner, the chamber / archive /
house book, replay and film export, the sound desk (volume sliders, choosing the score), Smart Mode's story cards and recap,
Grand Conquest, the Columbia Gorge scenario and LAN play.

Known limit: the rules run in an interpreter, so a season costs more than in a browser's JIT
(about 30 ms on a desktop for Europe, against 2 ms in Node). Normal watching speeds are fine; the
fastest speeds on large worlds will lag until more of the hot paths move to C#.

## Credits

Paintings on the title screen are public-domain works from The Metropolitan Museum of Art's Open
Access collection (credits in `game/assets/art/paintings/paintings.json`). Typefaces: Cormorant and
DM Sans (SIL Open Font License). Script engine: Jint and Acornima (BSD licences), fetched by NuGet.
