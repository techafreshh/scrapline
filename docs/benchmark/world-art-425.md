# World art pack vs HU-01 (issue #425)

Mid-match screen tileset, dressing, character, and effect pass against the
`docs/ui-prompts/results/HU-01-hud-v1.jpg` composition target. Side-by-side:
open each capture below next to HU-01 at the same size; the table at the
bottom records what matches and what remains.

No new art was generated for this lap: every pixel below ships from the
already-committed CC0 packs (`pixel-platformer`,
`pixel-platformer-industrial-expansion`, `platformer-characters`,
`particle-pack`), so no world-prompts pack was generated for this lap
and `LICENSES.md` gains no rows (all four packs were already listed).

## Captures (1280x720, live fire + jetpack burn)

The three PNGs below were regenerated under #434; the probe cells match [world-art-434.md](./world-art-434.md) and supersede the original #425 capture values.

| theme | capture | probes at capture |
|---|---|---|
| kilima | [`world-art-425-kilima-1280x720.png`](./world-art-425-kilima-1280x720.png) | decor=122, particles=235, baked=true, bounce=true, fps=38 |
| dune | [`world-art-425-dune-1280x720.png`](./world-art-425-dune-1280x720.png) | decor=151, particles=200, baked=true, bounce=true, fps=34.7 |
| frostbite | [`world-art-425-frostbite-1280x720.png`](./world-art-425-frostbite-1280x720.png) | decor=127, particles=260, baked=true, bounce=true, fps=33.5 |

Cumulative emitter counts at capture prove the full combat loop fired on
every theme (kilima muzzle=50/impact=53, dune 60/53, frostbite 60/46),
and a jet flame burns on a player in every frame. Regenerate with
`node scripts/capture-world-art.mjs` (holds fire at canvas center plus a
Space jetpack burn, waits for the local player to be alive again so the
#418 death veil never dims the still, then asserts density, live fx,
equipment styles, and fps before accepting each frame; up to 3
match-seed retries per theme keep the 100+ decor gate deterministic).

## Tilesets: no flat fills

Each theme renders an authored tileset instead of a colour tint:

- **kilima** bakes the `pixel-platformer` ground cluster (solid),
  platform run (oneway), and block run (bounce) with the solid cell
  pre-darkened to 60% as the backwall, graded toward slate-dusk 208.
- **dune** bakes industrial-expansion orange pipe-deck solids/backwalls
  with `pixel-platformer` oneway/bounce cells, graded toward golden 33.
- **frostbite** bakes industrial-expansion deck solids/backwalls with
  `pixel-platformer` oneway/bounce cells, graded toward cold 207.

The Pixi backend bakes the static layers (solid/backwall/oneway) once
per theme/arena/seed into a single arena-sized texture
(`syncBakedStaticLayer`, `baked=true` in the probe surface) with live
pooled bounce-pad sprites that keep the squash animation
(`syncBounceSprites`, `bounceLive`); the vectors stay underneath as the
decode-miss fallback. The canvas2d backend overlays the same staged
cells over its vector quads (`paintTileSprites2D`, unchanged). The
`__scrapline.tileFrameAt` probe resolves every cell to its
`tile.<theme>.<kind>` key on both backends.

## Characters: equipped kits, bots distinct by sprite

Every match soldier now reads as kitted: a helmet cap over the head
crown plus a jetpack body behind the torso (`equipmentParts` in
`view/soldier.ts`), painted on canvas2d as vectors and baked into the
Pixi tinted card before the roster tint, so the kit survives the
vector/sprite swap on both backends. The held weapon (per-weapon gun +
icon well) is the third equipment read. The pauldron is deliberately
omitted (sub-4px at the 26px box width; the pose cards carry the
shoulder read).

Bots keep their per-set silhouette cards (Adventurer/Zombie/Female/
Player) and additionally ride per-set kit geometry
(`botEquipmentVariant`: `equip.adventurer/zombie/female/player` vs the
local `equip.soldier`), so bots are distinguishable from the local
player by sprite as well as colour. The capture asserts
`equip.soldier` locally with pairwise-distinct non-soldier styles on
every bot; `packages/client/test/world-art.test.ts` pins the roster
mapping and the local/enemy palette split (locker accent locally when
set, team families on enemies).

## Dressing: real art on the #403 density

The fifteen painted decoration kinds resolve onto nine staged 18px
cells cropped from the same two tileset sheets
(`decor.foliage/vines/weeds/rock/crate/pipe/gantry/rail/vent`), graded
through the existing theme rows (no new hues). Canvas2d overlays the
cell over each vector quad; Pixi bakes the cells into the static-layer
texture. Counts hold at 100+ per screen on every theme with zero
occluded tiles, exactly as in #403 — this lap only changes what pixels
each cell paints, never the layout.

## Effects: pack art at firing/impact/jetpack events

- Firing: cycling `fx.muzzle.*` cards over the muzzle dot plus the
  `fx.trail.*` card stretched along each tracer (canvas2d overlays;
  Pixi emitters already resolved pack textures via
  `FX_EMITTER_TEXTURES`, unchanged).
- Impact: cycling `fx.spark.*` cards over impact sparks.
- Explosion: `fx.flash.0` (flare) on explode blasts, `fx.flash.1`
  (light) on shots/bounces, `fx.fire.*` over kill bursts.
- Jetpack: the `fx.flame.*` vendor cards (unchanged, #403) plus the
  `fx.trail.1` roulette in the Pixi jet emitter.

## Theme accents and budget

`tokens.css` gains the per-theme accent ramps
(`--theme-kilima/dune/frostbite-accent/muted`); the pad-label rings and
menu-adjacent glows consume them per `data-theme` (set on `#stage` at
match start), so no stylesheet carries raw theme hex. The atlas grows
by nine ~1–2 KB dressing cells (1.78 MB total, 119 frames) and the
staged bundle stays under the 6 MB gate (`tools/check-budget.js`).

## What matches HU-01 now

- **Terrain.** No theme renders flat colour fills: every platform,
  plank, pad, and backwall samples authored tileset art in its theme
  grade (baked texture on Pixi, staged overlays on canvas2d).
- **Characters.** Helmets, jetpacks, and held weapons read on every
  soldier; bots field four distinct silhouette+kit reads against the
  local kit.
- **Density.** 100+ dressing rects per screen with vendor-art pixels,
  placed to frame traversal at the #403 mockup density.
- **Effects.** Muzzle cards, trail-lined tracers, spark/flare impact
  art, and jet flames fire together in every still.

Remaining gap: the HU-01 target is a composed menu-plus-arena plate
while these stills are raw mid-match frames (no menu chrome); the
component kit (`SH-01-v1.jpg`) already covers the chrome side.
