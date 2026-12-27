# Rogue-aventures
It's a video game with a whole bunch of stuff try it out

**Common Atlas** is a living-history game. Pick a map and watch nations, rulers and borders change over the centuries, take command of a country, or play the turn-based Grand Conquest campaigns. It runs offline, in a browser or as an Android app.

## Play it

```
npm start
```

Then open http://localhost:8080/assets/europe.html. You need Node 20 or newer and nothing else. The local server applies the same file and security rules as the Android app, so a page that works here will load there.

## What's in here

| Folder | Contents |
|---|---|
| `app/` | The whole game. `europe.html` is the living-history game, `conquest.html` the turn-based one, `gorge.html` a scenario |
| `android/` | Android project: manifest, icon, the native wrapper from 2.09.0 and `build.sh` |
| `tests/` | Automated checks: `npm test` (about 20 seconds) |
| `tools/` | The local server |
| `development/` | The original 2.10 briefing sources. `app/briefing.mjs` replaces them |

Most modules in `app/` are minified, as they shipped in the APK. The ones edited since then are formatted and readable.

## New in 2.11

**Rise and fall.** New worlds let realms grow, overreach and collapse:

- Size, army, ruler and treasury decide wars. Before, whoever declared a war usually won it, whatever their size.
- War costs money. An empty treasury means a shrinking army.
- Hold a rival's capital for three seasons while you are winning, and it capitulates. A realm that has already lost most of its land is annexed.
- Conquered homelands can break away together, and a failing great power can lose its own outer provinces.
- A province held for thirty years becomes home for good.

Existing saves and authored campaigns keep the steady rules they were made with. Change any world under **Tools → World rules**, and the default for new worlds under **Settings** on the main menu. The balance lives in one table at the top of `app/fortunes.mjs`.

**World briefing.** Drag along a timeline of every realm's share of the land to see the borders and headline of any moment. Open it from Live or History.

**Also fixed:** bordering nations no longer share a colour, and the 2.10 briefing button is no longer hidden above the Live tabs.

## Build the Android app

```
android/build.sh preview    # installs next to the real app, for testing
android/build.sh release    # the real app, unsigned
```

The first run downloads Google's build tools. An update to the published app must be signed with the original "Common Atlas Android Release" key:

```
KEYSTORE=original.jks KEY_ALIAS=name android/build.sh release
```

The script refuses any other key. Android will not install an update signed with a different one, and uninstalling the app to get around that deletes its saved worlds.
