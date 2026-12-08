# Combat Analysis — Color Path.io

## 1. Critical Finding: Lethal-Barrier Trail Combat (`Confirmed`, High Confidence)

> **Warning against Paper.io assumptions**: One of the most consequential findings of actually playing Color Path.io is that **its core combat rule is inverted relative to classic Paper.io**.

In classic Paper.io, running into an opponent's exposed trail **kills the opponent** (trail cutting).  
In **Color Path.io**, **every active trail functions like a lethal Tron / Snake energy barrier**: **whoever runs into an active trail (their own OR an opponent's) is immediately eliminated, while the trail owner survives.**

### Four-Way Empirical Verification Matrix

| Scenario Tested | Action Executed | Actual Outcome Observed | Evidence | Status |
| :--- | :--- | :--- | :--- | :--- |
| **1. `YOU` hits `YOU`'s own trail** | Session 4A: Exit North, curve East → South → West tightly back into own yellow trail with zero enemies nearby. | **`YOU` dies instantly (`YOU LOSE / GAME OVER`)**. | [07-combat/01_self_trail_before_turn.png](screenshots/07-combat/01_self_trail_before_turn.png) → [04_self_trail_hit_f01.png](screenshots/07-combat/04_self_trail_hit_f01.png) → [04_self_trail_hit_f02.png](screenshots/07-combat/04_self_trail_hit_f02.png) (`videos/04_combat_opponents.webm` `00:42–00:44`) | `Confirmed` (`High`) |
| **2. `YOU` hits `PAUL`'s purple trail** | Session 4B Round 2: `YOU` turns NW and steps squarely onto `PAUL`'s active purple trail (clear of `YOU`'s own yellow trail). | **`YOU` dies instantly (`GAME OVER`); `4: PAUL` survives!** | [07-combat/07_stepping_on_paul_purple_trail.png](screenshots/07-combat/07_stepping_on_paul_purple_trail.png) → [08_killed_by_paul_trail.png](screenshots/07-combat/08_killed_by_paul_trail.png) (`videos/04_combat_opponents.webm` `02:00.0–02:00.2`) | `Confirmed` (`High`) |
| **3. `YOU` hits `ROBBY`'s red trail perpendicularly** | Session 5 Part 1: Run straight East directly across `ROBBY`'s angled red trail (`YOU`'s yellow trail cleanly straight behind to West). | **`YOU` dies instantly (`GAME OVER`); `5: ROBBY` survives!** | [07-combat/09_before_crossing_robby_red_trail.png](screenshots/07-combat/09_before_crossing_robby_red_trail.png) → [10_killed_by_robby_red_trail.png](screenshots/07-combat/10_killed_by_robby_red_trail.png) (`videos/05_progression_victory.webm` `00:27.4–00:27.8`) | `Confirmed` (`High`) |
| **4. `ROBBY` hits `YOU`'s yellow trail** | Session 4B Test A & Session 8: Lay a straight vertical yellow trail north through `ROBBY`'s sector while `YOU` stays clear at the north wall/red base. `ROBBY`'s red arrow converges straight onto our yellow trail. | **`ROBBY` dies (`5: KILLED!` / `1: KILLED!`) and red arrow + red territory vanish; `YOU` survives with yellow trail intact!** | [07-combat/11_before_robby_hits_yellow_trail.png](screenshots/07-combat/11_before_robby_hits_yellow_trail.png) → [12_after_robby_killed_by_yellow_trail.png](screenshots/07-combat/12_after_robby_killed_by_yellow_trail.png) (`videos/04b_combat_trail_rule_test.webm` `00:56.5–00:58.0`); Session 8 (`01:10–01:12`) | `Confirmed` (`High`) |

*Corroboration from Jumpcade page copy (`11-mobile/portrait_01_landing.png`)*: *"Strategize by drawing paths around your opponents to trap them and secure your victory."* — directly aligned with our empirical finding that trails act as offensive walls/traps rather than vulnerable weak points!

## 2. Character-to-Character Collision & Fresh-Trail Grace Zone (`Confirmed`, High Confidence)

In Session 4 Round 2 (`videos/04_combat_opponents.webm`, `01:59.4–02:00.2`), we captured a direct head-on body clash with `PAUL` at 25 FPS:
- **`119.4s`** ([07-combat/05_paul_approach_before_clash.png](screenshots/07-combat/05_paul_approach_before_clash.png)): `YOU` (heading South) and `PAUL` (heading ENE) converge directly on each other.
- **`119.6s`** ([07-combat/06_paul_body_overlap_no_kill.png](screenshots/07-combat/06_paul_body_overlap_no_kill.png)): `YOU` and `PAUL`'s 3D meshes **directly overlap body-to-body** (`PAUL` crosses right over the freshly spawned segment directly beneath `YOU`'s feet). **Neither player dies and neither bounces/deflects.**
- **`120.0s`** ([07-combat/07_stepping_on_paul_purple_trail.png](screenshots/07-combat/07_stepping_on_paul_purple_trail.png)): `PAUL` continues East unharmed; `YOU` curves NW onto an older segment of `PAUL`'s purple trail and dies `200 ms` later (`120.2s`).

**Deductions**:
1. **Body-to-body collisions are non-lethal and non-solid** (`Confirmed`, `High`).
2. **Trail collider activation grace offset**: Because `PAUL` crossed right behind `YOU`'s feet at `119.6s` without dying — AND because `YOU` does not self-collide on freshly emitted trail pixels — active trail segments appear to have a short **maturity/distance grace zone** (`~1–2` body lengths behind the character) before becoming lethal (`Inferred`, `Medium-High`).

## 3. Entering Enemy Territory in Combat (`Confirmed`, High Confidence)
- Running across an enemy's solid territory (both `CHARLES`'s huge cyan polygon in Session 1 and `ROBBY`'s red base/polygon in Sessions 4B & 8) triggers **no damage, no slowdown, and no elimination** ([07-combat/testA_red_cross_f05.png](screenshots/07-combat/testA_red_cross_f05.png), [06-territory-capture/09_on_enemy_territory_before_steal.png](screenshots/06-territory-capture/09_on_enemy_territory_before_steal.png)).
- **Risk**: Because the runner's active trail renders *below* the enemy's raised 3D slab, it becomes invisible while traversing enemy territory, making accidental self-intersection much harder to avoid.

## 4. Elimination Presentation & Aftermath (`Confirmed`, High Confidence)

- **Player Elimination**: Immediate world freeze + dark dim overlay + pulsing red angry face + `RETRY` button + drop-in `"YOU LOSE / GAME OVER"` text. Zero death animation, zero ragdoll, zero burst particles, and zero "Killed by [Name]" attribution ([10-game-over/01_game_over_lose_screen.png](screenshots/10-game-over/01_game_over_lose_screen.png)).
- **Opponent Elimination**:
  - Leaderboard slot switches from the bot's name (e.g., `ROBBY`) to **`KILLED!`** in the bot's team color ([07-combat/12_after_robby_killed_by_yellow_trail.png](screenshots/07-combat/12_after_robby_killed_by_yellow_trail.png), [09-ui-hud/04_s5b_final_hud.png](screenshots/09-ui-hud/04_s5b_final_hud.png)).
  - The eliminated bot's off-screen directional arrow vanishes immediately.
  - The eliminated bot's entire colored territory vanishes immediately back to bare `#FFFFEF` floor ([08-enemies/01_match1_explore_01.png](screenshots/08-enemies/01_match1_explore_01.png)).
  - **No kill feed notification, no kill sound/visual callout, no bonus points**, and **no respawning** — eliminations are permanent for the remainder of the match.

## 5. Strategic Implications & Design Critique for Fruit.io

Color Path.io's lethal-barrier trail rule creates a **cognitive expectation trap** for modern `.io` players accustomed to Paper.io:
- Visually, trails look like soft, translucent ribbons — nothing visually communicates *"touching an enemy's ribbon will kill YOU, not them!"*
- Because there is zero tutorial and zero kill attribution (`"You hit PAUL's trail!"`), a player who aggressively chases `PAUL` to cut `PAUL`'s tail dies instantly and feels confused or cheated.
- **Recommendation for Fruit.io**: Decide cleanly upfront — either adopt **classic Paper.io trail-cutting** (recommended for intuitive casual joy!) OR, if adopting Tron-style barrier trails, give trails unmistakable visual hazard styling (electric glow/thorns/wall height) plus a 2-second onboarding callout and explicit death-reason feedback.
