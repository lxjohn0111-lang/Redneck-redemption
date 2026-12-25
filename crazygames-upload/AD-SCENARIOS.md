# Backwoods Bounty: Ad Scenarios

This document lists every ad in the game: when each one appears, what the player gets, and which CrazyGames rule it follows.

All ads go through the CrazyGames SDK v3. The game never uses another ad network or its own ad timer.

| Type | Placements | Where |
|---|---|---|
| Midgame video | 5 natural breaks | **Every finished harvest**, start of a session, restart after a knock-out, waking up after resting, finishing a legendary hunt |
| Rewarded video | 18 optional rewards | Boosts screen, Dewey's shop, Bounty Board, Main Menu, death screen, legendary trophy screen |
| In-game banner | 2 slots (max. 2 per screen) | Menu screens players stay on (desktop, tablet **and phone**). Never during gameplay, never on the short trophy / knocked-out screens |

---

## Rules that apply to every video ad

1. **The UI is blocked while an ad runs.** From the request until `adFinished` / `adError`, a full-screen "Ad break" overlay blocks every click and the game world is frozen.
2. **Audio is muted** from `adStarted` until `adFinished` / `adError`, and then restored. The CrazyGames mute setting always wins over in-game volume.
3. **Gameplay events stop.** `gameplayStop` is sent while an ad runs. `gameplayStart` is only sent again when the player is back in control.
4. **The mouse is released** for the ad and the player clicks to continue afterwards. A mouse lock that the browser grants while an ad is already playing is released immediately.
5. **Errors are handled.** The "Ad break" overlay only darkens the screen once the ad actually starts (or after 0.3 s), so an instant `adCooldown` answer causes no flash.
   - `adError`, `adCooldown` or no fill on a midgame: the game simply continues.
   - On a rewarded ad: no reward, no cooldown, and a toast says "No video available right now. Try again in a bit!".
6. **Ad blockers:** the game always loads and plays normally.
   - The SDK script loads `async`, so a blocked or stalled script can never hold up the page (no black screen). Every SDK call at boot has a timeout (script 6 s, `init` 6 s, `getUser` 3 s).
   - An ad that never answers is released by a watchdog (12 s without `adStarted`, 150 s without an end): the game continues.
   - Midgames are skipped. Banner space is released.
   - Rewarded buttons turn into a disabled "Ad blocked" button, and a note explains why. No reward is ever given without a finished video.
   - Every boost that has a price can still be bought with in-game cash.
   - Tested with: script blocked, script stalling forever, `hasAdblock() = true`, `init()` never resolving, `getUser()` never resolving.
7. **Basic Launch.** CrazyGames disables ads during Basic Launch, and the game still runs normally:
   - midgames just continue;
   - banner space is released;
   - rewarded buttons never stay clickable without an effect.

---

## Midgame ads (5 natural breaks)

CrazyGames paces midgames itself (roughly one per 3 minutes). The game has **no timer of its own**: it only *asks* at natural breaks, and CrazyGames decides whether an ad plays.

Midgames are **never** requested:
- during a brand-new player's first-hunt tutorial: until they have harvested 2 animals or played 5 minutes (so their very first harvest never gets one);
- on navigation buttons (pause, menus, settings, opening or closing the shop, map, main menu);
- right after a rewarded video at the same break.

| # | Scenario | Trigger | Player flow |
|---|---|---|---|
| M0 | **Prey harvested** | Player finishes harvesting any animal that is not a legendary (cash and XP are paid out at that moment) | Harvest done → *midgame* → "Click to continue" → hunt |
| M1 | **Start a hunting session** | Returning player presses **▶ Play** on the Main Menu | Main Menu → Play → *midgame* → "Click to continue" → hunt |
| M2 | **Restart after a knock-out** | Player is knocked out by a bear, boar, wolf or moose and presses **Back to camp** (pays the 10% doctor's bill) | Death screen → Back to camp → *midgame* → respawn at camp |
| M3 | **Wake up after resting** | Player rests at the campfire (skips to morning or evening, heals, saves) | Rest fade-out → "Rise & Shine!" → *midgame* → hunt |
| M4 | **Legendary hunt finished** (level complete) | Player harvests a legendary: the trophy screen opens **right away**, and the midgame follows **Continue hunting** | Harvest → trophy screen → Continue → *midgame* → hunt |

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

Banners appear **only on menu screens players stay on**: Main Menu, Pause, Dewey's shop, Bounty Board, Boosts, Hunting Log, Map, Settings and Controls. The legendary trophy screen and the knocked-out screen are passed through quickly, so they have **no banner**.

They show in windowed and fullscreen mode, on desktop, tablets **and phones** (iPhone 14 gets a 320×50). They are **never shown during gameplay or during a video ad**: the container is hidden the moment the player returns to the hunt.

**Always there when a menu opens.** Each slot uses fixed standard sizes, and a hidden container keeps its loaded banner, so it is back **instantly** on the next menu (no new request, no 20 s wait). A new banner is only requested when there is none yet, when the shown one is older than 20 s, or when the window changes to a different slot size (then `clearBanner` first). Requests wait 0.35 s for the screen to settle; `notVisible` is retried after 1.2 / 2.4 / 4.8 … s, `videoAdPlaying` after 3 s, cooldown or no fill after 21 s.

| Slot | Container | Shown when | Sizes (CrazyGames responsive banner picks the best fit) |
|---|---|---|---|
| B1: bottom strip | `cg-banner`, centered at the bottom edge | Window ≥ 344 wide and ≥ 260 high | Largest that fits: height ≥ 560: 970×90 / 728×90 / 468×60 / 320×50. ≥ 480: 728×90 / 468×60 / 320×50. ≥ 380: 468×60 / 320×50. ≥ 260 (phones in landscape): 320×50 |
| B2: side rectangle | `cg-banner-side`, right edge | Desktop, window ≥ 1120 wide, at least 280 px of height free | 336×600 (300×600, 160×600 …) or 336×280 (300×250 …) |

How banners stay compliant:
- **No overlap, ever.** Space is reserved for the banners: every menu fits the remaining area on one screen, the HUD behind the menu is hidden, and the banner containers sit above everything else. Checked automatically on 14 menu screens at 13 sizes (desktop 764×385 to 1920×1080, iPhone SE / 14, Pixel 7, iPad mini / 11, portrait phones and tablets).
- **At most 2 per screen**, and each sits flush against a screen edge with a margin from the menu.
- **No refreshes faster than 20 s** per container. CrazyGames auto-refreshes visible banners.
- If CrazyGames answers `bannersDisabled` (Basic Launch, Kids mode, CrazyGames mobile app) or `maxRefreshReached`, or an ad blocker is detected, both slots are removed and the menu gets its full space back.
- Banner fill is decided by CrazyGames: when there is no ad to show, the slot stays empty (the game keeps requesting every 21 s).

---

## Example session (returning player)

| Time | What happens | Ads |
|---|---|---|
| 0:00 | Game loads → Main Menu | B1 + B2 banners; R17 daily gift ×2 |
| 0:20 | Opens Boosts, watches **Lucky Charm** | R1 rewarded |
| 0:40 | Presses **Play** | M1 midgame |
| 0:45–6:00 | Hunting (no banners); harvests a deer, then two rabbits | M0 after each harvest, if CrazyGames' pacing allows (~1 per 3 min) |
| 6:00 | Pause → Dewey's shop, buys an upgrade, tries the shotgun for free | B1 + B2; R13 rewarded |
| 6:30 | Bounty Board: doubles a bounty | B1 + B2; R15 rewarded |
| 7:00–12:00 | Hunting, harvesting | M0 midgames (paced by CrazyGames) |
| 12:00 | Knocked out by a bear → Back to camp | M2 midgame |
| 15:00 | Rests at the campfire | M3 midgame (if CrazyGames' pacing allows) |
| 25:00 | Harvests Sir Gobbles-a-Lot → trophy screen at once → Continue | M4 midgame |

---

## Seeing the ad spots outside CrazyGames

The test build (`window.__adPreview = true`) shows where everything goes:
- labeled **"AD · CrazyGames banner"** placeholders in both banner slots;
- a 2-second simulated "AD PREVIEW" overlay at every midgame and rewarded moment.

The CrazyGames upload build never shows placeholders. Outside CrazyGames without preview mode (or with the SDK blocked), there are no banners, midgames are skipped and video rewards are shown as unavailable.
