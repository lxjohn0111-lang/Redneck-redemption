# Backwoods Bounty

A bright, low-poly, first-person hunting game for the browser, built for **CrazyGames** with the CrazyGames SDK v3 integrated.

You hunt googly-eyed critters across a stylized valley, sell their pelts to Uncle Dewey at his Jerky Wagon, and track down six legendary animals. First-time players drop straight into play after loading; returning players land on the Main Menu. Other menus appear when you pause, die, or talk to Dewey.

> The title is a single constant: `GAME_TITLE` in `src/game/data.js` (also change the `<title>` in `index.html`).

## Features

- **FPS feel.** Seven weapons with procedural viewmodels, hands and animations:
  - bolt rifle, revolver, break-action shotgun, recurve bow, lever-action, scoped sniper and a belt-fed LMG
  - aim-down-sights, recoil, bolt/lever cycling, per-weapon reloads, shell ejection, muzzle flash and smoke
- **Hunting.**
  - Ten species: rabbit, turkey, duck, doe, buck, fox, boar, wolf, grizzly and moose.
  - Animals react to sight, sound, wind, crouching and stillness.
  - Herds flee together; boars, wolves and bears fight back.
  - Pelt quality (1–3 stars) depends on weapon choice, shot placement and one-shot kills.
- **Legendaries.** Sir Gobbles-a-Lot, Old Crown, Tusker Tom, The Ghost, Moosifer and Big Earl. They unlock as you level and appear on the map with big payouts.
- **Abilities.** Hunter Sense (V) highlights animals through foliage. Focus (Q) gives slow motion. Long kill shots sometimes trigger a bullet cam.
- **Progression.**
  - XP and ranks, bounty contracts with combos, and weapon tiers.
  - Upgrades: health, stamina, focus, sense, camo and luck.
  - A hunting log and a world map.
  - Saves to CrazyGames cloud storage (with a localStorage fallback).
- **World.**
  - A day/night cycle, a campfire you can rest at to skip time, and climbable hunting stands.
  - An old cabin, a lake dock, and beehives you can shoot for honey (watch out for the bees).
  - Fireflies, butterflies and fully synthesized audio and music; no audio files are needed.
- **Characters.** All animals and Dewey are procedural skinned rigs with connected limbs, bouncing googly eyes and many animation states.

## Controls

| Input | Action |
| --- | --- |
| WASD | Move |
| Mouse | Look |
| Left click | Shoot (hold to draw the bow) |
| Right click | Aim down sights |
| Shift | Sprint |
| C | Crouch |
| Space | Jump |
| R | Reload |
| E | Interact / hold to harvest |
| 1–7 / wheel | Switch weapon |
| V | Hunter Sense |
| Q | Focus (slow motion) |
| M | Map |
| P / Tab | Pause menu (Esc is left to the browser: release mouse / exit fullscreen) |
| H | Show / hide the on-screen controls panel (desktop) |

Touch devices get a virtual stick, drag-to-look and on-screen buttons automatically.

## Develop

```bash
npm install
npm run dev        # http://localhost:5173
```

Optional URL parameters:
- `?q=low|medium|high` forces a graphics quality.
- `?autoplay=1` skips the click-to-start prompt (and midgame ads); it is used by the automated tests in `dev/`.
- `?title` opens the Main Menu even on a first visit.

## Build and upload to CrazyGames

```bash
npm run build:crazygames
```

This builds the game and packs it into **one self-contained `index.html`**, with JS, CSS and fonts inlined. The result is zipped as `crazygames-upload/backwoods-bounty-crazygames.zip`, which holds just that one file; upload it in the CrazyGames Developer Portal as an HTML5 game.

`crazygames-upload/` also holds:
- the submission text (`DESCRIPTION.txt`: description, features, keyboard and touch controls)
- two 10-second gameplay videos: landscape 1920×1080 and portrait 1080×1620

Re-record the videos with `node dev/record-video.cjs <w> <h> <out.mp4> [seconds] [fps]` while `npm run preview` is running.

The SDK is loaded by the `<script>` tag in `index.html`, and `src/core/sdk.js` wraps it:
- loading start/stop; gameplay start/stop from one per-frame check (start only while the player is in control; stop for menus, main menu, death, ads, resting and the bullet cam)
- `happytime` on level-ups and legendary kills, `reportGameCompletedPercentage` (legendaries bagged) and `setGameContext`
- midgame ads only at natural breaks: every finished harvest, Play from the Main Menu, Back to camp, waking up after resting, and finishing a legendary hunt. There is no own timer (CrazyGames paces them), none during the tutorial, none on navigation buttons
- 18 rewarded placements (`src/game/boosts.js`): 12 boosts plus weapon test-drive, bounty swap, double bounty, keep-your-cash revive, double daily gift and double trophy reward. Each has a video icon and its own cooldown, and none stack
- up to 2 responsive in-game banners on the menu screens players stay on (bottom strip on every device incl. phones, side rectangle on wide desktops), in reserved space with fixed standard sizes; a hidden container keeps its banner so it is back instantly; never during gameplay, never on the trophy / knocked-out screens (`syncBanner` in `src/main.js`, `showBanner` in `src/core/sdk.js`)
- ad blockers can't break the game: the SDK script loads `async`, every boot call has a timeout and video ads have a watchdog; without the SDK there are no banners or midgames and video rewards show as unavailable
- every ad placement is documented in `crazygames-upload/AD-SCENARIOS.md`; set `window.__adPreview = true` in a test build to see placeholder banners and simulated video ads
- the **data module** for saves (cloud for signed-in players, SDK-managed for guests); read at boot and on auth change, written only when the save changed
- the user module (username/avatar on the Main Menu, Log in button, auth listener)
- the mute-audio setting, which overrides in-game volume; audio is hard-muted from adStarted to adFinished/adError

Outside CrazyGames (local dev or another host) the wrapper falls back gracefully. Video rewards show as unavailable (or are simulated with `window.__adPreview = true`), midgame ads are skipped, banners are not shown, and saves go to localStorage.

## Project layout

```
src/
  main.js            game bootstrap, state flow, main loop
  core/              SDK wrapper, input (mouse/keyboard/touch), noise, utils
  gfx/               renderer (HDR, god rays, grading, adaptive resolution), materials, geometry helpers
  world/             terrain, sky/day-night, vegetation, grass, water, props (wagon, camp, stands, cabin, dock)
  models/            procedural rigs: animals, humans, weapons, googly-eye physics
  game/              player, weapons, animal AI, progression/economy, effects, game data
  ui/                HUD and menus
  audio/             synthesized SFX, ambience and music
dev/                 Playwright harness used for automated play-testing
```
