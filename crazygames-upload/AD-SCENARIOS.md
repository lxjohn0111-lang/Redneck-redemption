# Backwoods Bounty: Ad Scenarios

This document lists every ad in the game: when each one appears, what the player gets, and which CrazyGames rule it follows.

All ads go through the CrazyGames SDK v3. The game never uses another ad network or its own ad timer.

| Type | Placements | Where |
|---|---|---|
| Midgame video | 4 natural breaks | Start of a session, restart after a knock-out, waking up after resting, finishing a legendary hunt |
| Rewarded video | 18 optional rewards | Boosts screen, Dewey's shop, Bounty Board, Main Menu, death screen, legendary trophy screen |
| In-game banner | 2 slots (max. 2 per screen) | Every menu screen. Never during gameplay |

---

## Rules that apply to every video ad

1. **The UI is blocked while an ad runs.** From the request until `adFinished` / `adError`, a full-screen "Ad break" overlay blocks every click and the game world is frozen.
2. **Audio is muted** from `adStarted` until `adFinished` / `adError`, and then restored. The CrazyGames mute setting always wins over in-game volume.
3. **Gameplay events stop.** `gameplayStop` is sent while an ad runs. `gameplayStart` is only sent again when the player is back in control.
4. **The mouse is released** for the ad and the player clicks to continue afterwards. A mouse lock that the browser grants while an ad is already playing is released immediately.
5. **Errors are handled.**
   - `adError`, `adCooldown` or no fill on a midgame: the game simply continues.
   - On a rewarded ad: no reward, no cooldown, and a toast says "No video available right now. Try again in a bit!".
6. **Ad blockers:**
   - Rewarded buttons turn into a disabled "Ad blocked" button, and a note explains why.
   - The game stays fully playable, and every boost that has a price can still be bought with in-game cash.
7. **Basic Launch.** CrazyGames disables ads during Basic Launch, and the game still runs normally:
   - midgames just continue;
   - banner space is released;
   - rewarded buttons never stay clickable without an effect.

---

## Midgame ads (4 natural breaks)

CrazyGames paces midgames itself (roughly one per 3 minutes). The game has **no timer of its own**: it only *asks* at natural breaks, and CrazyGames decides whether an ad plays.

Midgames are **never** requested:
- during the first-hunt tutorial (until the player has harvested 2 pelts or played 5 minutes);
- on navigation buttons (pause, menus, settings, opening or closing the shop, map, main menu);
- right after a rewarded video at the same break.

| # | Scenario | Trigger | Player flow |
|---|---|---|---|
| M1 | **Start a hunting session** | Returning player presses **▶ Play** on the Main Menu | Main Menu → Play → *midgame* → "Click to continue" → hunt |
| M2 | **Restart after a knock-out** | Player is knocked out by a bear, boar, wolf or moose and presses **Back to camp** (pays the 10% doctor's bill) | Death screen → Back to camp → *midgame* → respawn at camp |
| M3 | **Wake up after resting** | Player rests at the campfire (skips to morning or evening, heals, saves) | Rest fade-out → "Rise & Shine!" → *midgame* → hunt |
| M4 | **Legendary hunt finished** (level complete) | Player bags a legendary and presses **Continue hunting** on the trophy screen | Trophy screen → Continue → *midgame* → hunt |

On M2, if the player chooses the rewarded **Keep your cash** instead, no midgame follows. On M4, if the player chooses the rewarded **Double it**, no midgame follows either. A midgame and a rewarded ad are never chained.

---

## Rewarded ads (18 placements)

Every rewarded button:
- shows a **red video icon**;
- is **optional**, and where a non-ad choice sits next to it (Buy, Claim, Back to camp, Continue hunting), both have the same size, font and color;
- has its **own cooldown** after it is claimed, shown as a countdown on the button;
- **never stacks**: a boost that is running shows "Active · m:ss" instead of a button.

Rewards are given only on `adFinished`, and a toast plus a banner announce exactly what was received. Rewarded buttons are only on menu screens, never over active gameplay.

### Boosts (12): Boosts screen (pause menu or Main Menu) and the Boosts tab in Dewey's shop

| # | Boost | Reward | Lasts | Cooldown after claiming | Cash alternative |
|---|---|---|---|---|---|
| R1 | 🍀 Lucky Charm | Every pelt sells for **double** | 3 min | 6 min | $120 |
| R2 | 📚 Campfire Tales | **Double XP** | 3 min | 6 min | $120 |
| R3 | 💰 Dewey's Tip Jar | Instant cash ($60 + $30 per level) | instant | 5 min | (it *is* cash) |
| R4 | 🐕 Bloodhound | Marks every animal within 300 m | 3 min | 6 min | $90 |
| R5 | ✨ Pelt Polish | Next 3 harvested pelts are Perfect ★★★ | 3 pelts | 8 min | $150 |
| R6 | 🎒 Bottomless Bag | No reloading (bow excluded) | 2 min | 6 min | $90 |
| R7 | ⏳ Iron Nerves | Unlimited Focus slow motion | 90 s | 5 min | $80 |
| R8 | 🧉 Sweet Tea | Unlimited sprint stamina | 3 min | 5 min | $60 |
| R9 | 🧥 Thick Coat | Half damage from animals | 3 min | 6 min | $80 |
| R10 | 📯 Critter Call | Three groups of animals wander in close | instant | 5 min | $70 |
| R11 | 🤝 Haggle | Next purchase at Dewey's is 50% off | next buy | 8 min | (none) |
| R12 | 🩹 Dewey's Liniment | Full heal (offered only when hurt) | instant | 4 min | $25 |

### Situational rewards (6)

| # | Name | Where | Reward | Cooldown | Non-ad option next to it |
|---|---|---|---|---|---|
| R13 | 🔫 **Try 3 min** | Dewey's shop, on every weapon not owned yet (also locked ones) | Borrow that weapon for 3 minutes, then it goes back and the rifle is equipped | 8 min | Buy the weapon |
| R14 | 🔄 **Swap** bounty | Bounty Board, each open bounty | A fresh bounty replaces it | 3 min | Swap for $15 |
| R15 | 💵 **Double reward** | Bounty Board, each open bounty | That bounty pays ×2 | 8 min | Just complete it |
| R16 | 🚑 **Keep your cash** | Death screen, only when the doctor's bill is above $0 | Respawn without losing 10% of your cash | 10 min (not on every death) | **Back to camp** |
| R17 | 🎁 **Claim ×2** daily gift | Main Menu, once per day | Double the daily gift ($75+, grows with level and streak) | once per day | **Claim** (same size) |
| R18 | 👑 **Double it** | Legendary trophy screen | Legendary reward paid twice | once per legendary | **Continue hunting** (same size) |

---

## In-game banners (2 slots)

Banners appear **only on menu screens**, which are useful screens with content: Main Menu, Pause, Dewey's shop, Bounty Board, Boosts, Hunting Log, Map, Settings, Controls, death screen and legendary trophy screen.

They show in windowed and fullscreen mode, on desktop and on mobile web. They are **never shown during gameplay**: they are cleared (`clearBanner`) the moment the player returns to the hunt, and they are also cleared during video ads.

| Slot | Container | Shown when | Sizes (CrazyGames responsive banner picks the best fit) |
|---|---|---|---|
| B1: bottom strip | `cg-banner`, centered at the bottom edge | Window ≥ 336×300 | ≥ 760×560: up to 970×90 (970×90, 728×90, 468×60, 320×50). ≥ 500×400: 468×60. Smaller: 320×50 |
| B2: side rectangle | `cg-banner-side`, right edge | Desktop, window ≥ 1120 wide, at least 280 px of height free | 336 × up to 600 (336×280, 300×250, 300×600, 160×600...) |

How banners stay compliant:
- **No overlap, ever.** Space is reserved for the banners: the menu shrinks into the remaining area, and the HUD behind the menu is hidden while banners are up. Checked automatically at 764×385, 907×510, 1024×600, 1280×720, 1920×1080 and a phone in landscape.
- **At most 2 per screen**, and each sits flush against a screen edge with a margin from the menu.
- **No refreshes faster than 20 s** per container. CrazyGames auto-refreshes visible banners.
- If CrazyGames answers `bannersDisabled` (Basic Launch, Kids mode, CrazyGames mobile app) or `maxRefreshReached`, both slots are removed and the menu gets its full space back.

---

## Example session (returning player)

| Time | What happens | Ads |
|---|---|---|
| 0:00 | Game loads → Main Menu | B1 + B2 banners; R17 daily gift ×2 |
| 0:20 | Opens Boosts, watches **Lucky Charm** | R1 rewarded |
| 0:40 | Presses **Play** | M1 midgame |
| 0:45–6:00 | Hunting (no ads, no banners) | none |
| 6:00 | Pause → Dewey's shop, sells pelts, tries the shotgun for free | B1 + B2; R13 rewarded |
| 6:30 | Bounty Board: doubles a bounty | B1 + B2; R15 rewarded |
| 7:00–12:00 | Hunting | none |
| 12:00 | Knocked out by a bear → Back to camp | B1 + B2 on the death screen; M2 midgame |
| 15:00 | Rests at the campfire | M3 midgame (if CrazyGames' pacing allows) |
| 25:00 | Bags Sir Gobbles-a-Lot → Continue | B1 + B2 on the trophy screen; M4 midgame |

---

## Seeing the ad spots outside CrazyGames

The test build (`window.__adPreview = true`) shows where everything goes:
- labeled **"AD · CrazyGames banner"** placeholders in both banner slots;
- a 2-second simulated "AD PREVIEW" overlay at every midgame and rewarded moment.

The CrazyGames upload build never shows placeholders. Outside CrazyGames without preview mode, there are no banners, midgames are skipped and rewarded buttons grant their reward after a short delay.
