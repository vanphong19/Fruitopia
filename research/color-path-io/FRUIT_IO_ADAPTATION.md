# Fruit.io Adaptation Strategy (Cocos Creator 3.8.8 / TypeScript)

> **Purpose**: Translate our empirical observations of Color Path.io into a concrete, original, mobile-optimized design and technical blueprint for **Fruit.io**, leveraging the workspace's existing GLB fruit models while upgrading every visual, UX, combat, and performance weakness found in the reference.  
> **Scope Notice**: Research recommendation only — no Cocos scenes, GLB files, or scripts have been modified.

---

## 1. Existing Workspace Asset Audit (Critical Mobile Performance Finding!)

Inspection of the Fruit.io workspace (`assets/models/` and `assets/scenes/scene-2d.scene`) revealed three vital constraints that MUST shape our implementation plan:

| Workspace Asset | Observed Specs | Risk / Implication for Fruit.io | Mandatory Action Before Implementation |
| :--- | :--- | :--- | :--- |
| `assets/models/Orange.glb` | **24.2 MB**, **736,022 triangles**, 3 embedded JPEG textures, **0 skeletons** | Catastrophic for mobile WebGL / Cocos Creator (~736k tris for 1 casual runner will crash/stall mid-range phones & inflate bundle size by 24 MB). | **Decimate/retopologize to `2,000–3,500` triangles** (`<400 KB` with Draco/compressed `512×512` albedo + baked AO/normal). |
| `assets/models/Strawberry.glb` | **29.7 MB**, **913,640 triangles**, 3 embedded JPEG textures, **0 skeletons** | Same severe triangle & download budget hazard (~1.65M combined tris for just 2 skins!). | **Decimate/retopologize to `2,000–3,500` triangles** (`<400 KB`). Enable Cocos LODs if high-detail showcase is desired on Main Menu only. |
| `assets/scenes/scene-2d.scene` | Currently a default 2D canvas scene (`960×640`, ortho `cc.Camera`) | Color Path.io's tactile 3D tabletop charm relies on a **3D perspective camera (`~52°–55°` pitch)** viewing raised 3D slabs and 3D fruit characters + an overlaid 2D UI `Canvas`. | Use a dedicated **3D Main Camera** (perspective, `FOV ~48°`, pitch `~53°`) paired with a separate 2D UI `Canvas` camera (standard Cocos Creator 3.8.8 3D+UI dual-camera setup). |

---

## 2. What to Preserve vs. What to Redesign from Color Path.io

### Preserve (Proven Strengths)
1. **Portrait-First Framing (`9:16` / `7:12`)**: Confirmed as the intended casual mobile orientation; fits one-handed thumb play effortlessly.
2. **Continuous Auto-Run + Smooth Curved Turning (`~190°/s`, `R ≈ 2.5–3.0×` trail width)**: Feels far smoother, cuter, and more forgiving on mobile than rigid 90° grid snapping.
3. **Free-Angle Floating Touch Joystick + 8-Way Desktop Keyboard**: Preserve both! Add an optional subtle translucent floating joystick ring on touch down so mobile players immediately feel anchored.
4. **Bright 2.5D Extruded Tabletop Aesthetic**: Warm light arena floor + saturated candy-colored extruded territory slabs with ~25–30% darker vertical side walls creates instant readability and joyful visual appeal.
5. **Rigid Center Camera Lock (Fixed North-Up Yaw)**: Keeps motion sickness at zero and makes off-screen radar arrows effortless to read.
6. **Non-Lethal Forgiving Arena Perimeter**: Sliding/deflecting cleanly along a smooth circular/octagonal arena rim feels much friendlier for casual players than instant wall death.
7. **Zero-Friction Instant Start**: Single `PLAY` tap → immediate local-bot match with zero waiting room.

### Redesign & Fix (Observed Weaknesses in Color Path.io)
| Reference Flaw Observed | Fruit.io Upgrade |
| :--- | :--- |
| **Confusing Tron-style lethal enemy trails** (touching an enemy trail kills *you*, contradicting Paper.io intuition with zero explanation) | **Use Intuitive Classic Paper.io Trail-Cutting!** Crossing an opponent's exposed juice trail **slices and eliminates the opponent** (rewarding aggressive play with a juicy fruit-burst!), while touching your *own* trail still eliminates you. *(If a Tron mode is ever desired later, ship it as a distinct, clearly labeled "Trap Mode" with spiky/electric barrier trails.)* |
| **Wraparound Polygon-Wipe Bug** (`12-visual-details/03`–`04`) & **Rim Z-Fighting** (`12-visual-details/01`) | **Use a Rock-Solid Hybrid Territory Architecture**: Maintain ownership on a **fast 2D logical cell grid** (e.g., `160×160` or `200×200` `Uint8Array` = 40 KB RAM, guaranteed O(N) flood-fill capture that can **never** suffer polygon-wipe degeneracy or fail on >180° wraparounds or enemy-territory splits!) rendered via a **smooth extruded mesh / GPU texture + clean skirt shader** (or Marching Squares smoothed contour with explicit Y-offset separation to guarantee zero z-fighting!). |
| **Hidden Trail Beneath Enemy Territory** (`05-trail-system/03`) | Render active trails **SLIGHTLY ABOVE** territory tops (`y = territoryTopY + 0.03`) with a bright white/colored outline or glowing juice sheen so players **always** see their own vulnerable ribbon clearly, even while cutting through enemy turf! |
| **Void (`#4BDBE7`) Clashing With Cyan Territory (`#43E8FF`)** | Give the arena a bright **creamy picnic-cloth / cutting-board / sunny meadow** light surface with subtle low-contrast dot/check texture (for instant speed perception!) surrounded by a deep, distinct **rich berry/ocean-blue or warm wooden tabletop border** that never collides with any fruit color! |
| **Zero Capture Juice / Zero VFX** | Add tactile **fruit-juice polish**: subtle 3D slab pop-up bounce (`0.18s` overshoot tween), radial fruit-droplet splash particles on capture & elimination, floating `+3.4%` popups, combo banners (`"JUICY CAPTURE!"`, `"SLICED!"`), and subtle haptic tap on mobile! |
| **Broken HUD Overlaps & `#1: KILLED!` Ranking Bug** | Clean safe-area HUD: top-right compact Top-5 leaderboard displaying **`Name + Live %`** (always sorting eliminated fruits out/below living players), crisp inset boundary for off-screen enemy arrows (strictly clamped below leaderboard), live personal `%` progress pill top-left, mute/pause button, and a clean Game Over / Victory card showing **Final `%`, Eliminations, Best `%`, and Play Again + Home**. |
| **Robotic Bots with Sharp Polygonal Trails** | All AI Fruit Bots use the **exact same smooth angular turning controller** as the player, randomized cute fruit names (`Tangy`, `Berry`, `Melon`, `Kiwi`, `Mango`), lookahead trail avoidance, and varied casual personalities. |

---

## 3. Fruit.io Visual Identity & Character Direction

### Solving Round Fruit Heading Readability (`Orange.glb` & `Strawberry.glb`)
Unlike Color Path.io's bipedal stickmen (whose arms/legs visually show facing direction), `Orange.glb` and `Strawberry.glb` are plump, rounded, non-rigged 3D fruit meshes (`0` skeletons). To make movement direction **unmistakably readable at a glance** on mobile:
1. **Cute Stylized Face + Orientation**: Place expressive high-contrast kawaii eyes & smile on the **front (+Z)** of each fruit (or slightly tilted upward toward the `53°` camera so the face is always charmingly visible when running South/East/West!).
2. **Forward Motion Ring / Ground Arrow**: Attach a crisp subtle colored **directional chevron/shadow ring** at ground level right in front of the fruit's feet (`y = territoryTopY + 0.02`) plus a soft grounded contact blob shadow (fixing Color Path.io's floating shadowless look!).
3. **Procedural Juice Animation (Zero Skeleton Needed!)**:
   - **Running Hop & Roll**: Procedural sinusoidal vertical hop (`y = |sin(ωt)| * 0.12`) + rhythmic squash-and-stretch (`scaleY` / `scaleXZ` volume-preserving bounce) + slight forward pitch lean (`~12°`) while moving.
   - **Turn Banking**: Roll/bank smoothly (`±15°` around local forward Z-axis) into curves proportional to angular turn velocity — instantly sells weight, responsiveness, and cuteness!

### Fruit-Themed Territory & Trail Palette (Zero Color Collisions)

| Character | Fruit Theme | Territory Top | Extruded Side Wall | Active Juice Trail | Trail Visual Flair |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **Orange** (`Orange.glb`) | Citrus Splash | `#FF9A1F` (Zesty Orange) | `#C96D00` | `#FFB84D` + crisp white edge | Tiny citrus droplet specks |
| **Strawberry** (`Strawberry.glb`) | Berry Jam | `#FF3B6B` (Berry Pink-Red) | `#C21848` | `#FF7096` + crisp white edge | Tiny seed/jam sparkles |
| **Kiwi / Lime** (Future Bot/Skin) | Crisp Lime | `#5CD62E` | `#399B15` | `#8CF062` | Fresh lime slice accents |
| **Blueberry / Grape** (Future Bot/Skin) | Concord Grape | `#8C4BFF` | `#5E24CC` | `#B485FF` | Berry bubble accents |
| **Mango / Lemon** (Future Bot/Skin) | Sunny Lemon | `#FFD426` | `#CCA000` | `#FFE46B` | Sunburst shimmer |
| **Arena Floor** | Light Warm Cream Cutting Board | `#FFF9EC` with subtle `#F2E8D5` dot/tile micro-pattern | — | — | Gives effortless speed perception without clutter |
| **Arena Outer Rim & Backdrop** | Warm Wood / Deep Tropical Teal | Rim `#D99B66` wood rail; Backdrop `#1B6B8A` deep teal | — | — | 100% distinct from every bright fruit color |

---

## 4. Recommended Core Parameters for Fruit.io (Cocos Creator 3.8.8)

Starting baseline tuned directly from our empirical measurements in [MEASUREMENTS.md](MEASUREMENTS.md) (normalized to `1.0` world unit = character diameter):

| Parameter | Recommended Baseline | Rationale from Research |
| :--- | :---: | :--- |
| **Design Resolution / Orientation** | **Portrait `720 × 1280`** (`Fit Width` on tall phones, `Fit Height` on tablets/desktop) | Matches Color Path.io's portrait-first ergonomics while cleanly adapting to all mobile screens without double-pillarboxing. |
| **Arena Shape & Radius** | Circular arena, radius **`R_arena = 26` units** (diameter `52` units) | ~`7.5 s` end-to-end traversal; keeps 5–6 fruits in frequent thrilling contact without overcrowding. |
| **Starting Base Radius** | **`R_base = 3.6` units** (`~1.9%` of arena area) | Matches Color Path.io's circular spawn feel (~`7.5×` character width). |
| **Trail Width** | **`1.15` units** (slightly wider than character `1.0` unit) | Matches Color Path.io's `46 px` trail vs `36 px` character ratio for clear visual framing. |
| **Movement Speed** | **`6.8` units/sec** (constant) | Matches Color Path.io's brisk `~1.4` base-diameters/sec arcade tempo. |
| **Angular Turn Rate** | **`220°/sec`** (`R_turn ≈ 1.77` units; `90°` in `0.41 s`) | Slightly snappier than Color Path.io's `~190°/s` so players feel agile and suffer fewer accidental tight-hook self-kills. |
| **Self-Collision Grace Offset** | Ignore latest **`2.2` units** of own trail directly behind character | Eliminates false self-collision during tight turns while keeping genuine self-crossings fair. |
| **Camera Setup** | Perspective 3D, **FOV `48°`**, **Pitch `53°`**, distance **`22` units**, soft-damped center follow (`lerp 18/s`) + mild zoom-out up to `+15%` as territory grows | Preserves Color Path.io's stable perspective silhouette while rewarding growth with slightly broader tactical awareness. |
| **Contestants per Match** | **6 Fruits** (`1` Player + `5` AI Bots, all using smooth steering) | Slightly livelier than Color Path.io's 5 (where 2 early bot deaths leave the arena sparse). |
| **Controls** | **Mobile**: Floating thumb joystick (visible subtle translucent ring + knob on press, deadzone `10 px`, sliding anchor when dragged beyond `55 px` radius). **Desktop**: WASD / Arrows (8-way smooth) + Mouse click-and-drag joystick. | Combines Color Path.io's proven dual desktop/mobile controls with clear tactile feedback. |

---

## 5. Mobile Performance Architecture Notes (Cocos Creator 3.8.8)

1. **Territory Grid + Dynamic Texture / Chunked Mesh**:
   - Store arena ownership in a `180 × 180` `Uint8Array` (`32.4 KB`).
   - Run flood-fill capture **only on the frame a player re-enters owned territory** (`<1.5 ms` in TypeScript using a pre-allocated typed `Int32Array` BFS queue — zero GC allocations!).
   - Render territory visually via **either**:
     - **Option A (Ultra-Fast Mobile 60 FPS)**: A single dynamic `256×256` RGBA `Texture2D` (or `512×512` bilinear-smoothed SDF shader!) on a 2-layer stacked arena quad (raised top cap shader + offset darker shadow/extrusion layer in fragment shader) — **1 draw call for ALL territories combined, zero runtime mesh triangulation, zero z-fighting, guaranteed 60 FPS on budget Android/iOS!**
     - **Option B (True 3D Extruded Slabs)**: Chunked Marching-Squares contour + extruded skirt mesh rebuilt per dirty chunk on capture — richer side-wall silhouette at higher implementation complexity.
   - **Recommendation**: Start with **Option A (SDF-smoothed dynamic territory texture + dual-layer fake/shader 3D extrusion bevel)** or lightweight chunked meshes, because Option A guarantees **zero wraparound polygon bugs**, **zero z-fighting**, and **1 draw call**.
2. **Trail Rendering**: Single pooled dynamic ribbon mesh (`cc.Mesh` / pre-allocated vertex buffer) per active character — zero per-frame node spawning, zero GC churn, rendered at `y = territoryTopY + 0.03` with smooth mitered joints and rounded cap.
3. **Asset Budget Target**: Keep `Orange.glb` + `Strawberry.glb` under **1 MB combined** after decimation (`~2.5k–3.5k` tris each, single shared unlit/toon mobile PBR material with vertex/albedo texture).
4. **Onboarding & Ad Hygiene**:
   - Show a lightweight non-blocking `"DRAG TO STEER"` animated hand-arc overlay for the first `2.0 s` on Match 1 (dismisses immediately on first touch/key).
   - Never fire ads mid-run; place optional rewarded/interstitial placements cleanly between completed matches only.
