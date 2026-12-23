# GRAVETONE

*Listen before you dig.*

A keyboard-only rhythm game about metal detecting in a churchyard. One night, about five minutes, headphones recommended.

**Play:** https://recycled-pathos.github.io/gravetone/

## How it plays

| | |
|---|---|
| **Sweep** | Swing the detector left and right on the beat. Good swings carry you forward and fill out the music. |
| **Listen** | Every buried metal sings its own rhythm. Silver limps, iron marches. Work out what it is by ear, then dig (`SPACE`) or walk on (`↑`). |
| **Answer** | Digging is call and response: it sings a bar, you play it back. How well you play decides what condition the find comes up in. |
| **Leave the red notes** | Some notes are not the metal's. |
| **The Gravetone** | The last grave holds the artifact every metal learned its song from. It plays in all their voices, and the tempo keeps climbing. |
| **Sell** | Take your finds to the shop and spend the money on upgrades. Your purse and upgrades are saved in the browser. |

Keys: `←` `→` `↑` `SPACE` (or `A` `D` `W`). `Esc` pauses, `M` mutes.

## Running it

It is a static site with no build step:

    python3 -m http.server 8000

Useful URL options: `?auto=1` plays itself, `?site=3` starts at the fourth grave, `?site=6` at the last one.

## How it is made

- `src/game.js`: the night's flow, input judging and the clock. Hits are judged against the audio clock, corrected for output latency, and the game calibrates itself to you during the walks.
- `src/content.js`: every rhythm, find and line of dialogue.
- `src/shop.js`: the shop, its upgrades and prices, and the save.
- `src/audio.js`: all sound is synthesised with WebAudio. There are no samples.
- `src/world.js`: the three.js scene. `src/ui.js`: the detector gauge and text.
- `tools/make_models.py`: builds every model in Blender (`blender -b -P tools/make_models.py`).

Inspired by the appraise-then-work loop of *Abyssal Lapidary*. Not affiliated with it. Uses [three.js](https://threejs.org) (MIT) and fonts under the SIL Open Font License (see `assets/fonts`).
