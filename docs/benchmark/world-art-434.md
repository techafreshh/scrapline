# World art regression fixes (issue #434)

#425 shipped nine `decor.*` cells, palette routing, and effect wiring but
left the terrain untouched: the `tile.<theme>.*` frames were still the
flat fills from #287, the baked static layer painted underneath the
opaque arena rect (invisible on the Pixi backend), and the scatter put
dressing mid-air. This lap fixes all three plus the bounce art.

No new art was generated: every pixel still ships from the
already-committed CC0 packs (`pixel-platformer`,
`pixel-platformer-industrial-expansion`), so `LICENSES.md` gains no rows.

## Tilesets: re-cropped onto textured segments

All four frames per theme are 18px vendor cells again, but the flat
interior fill and the diagonal slope/corner pieces are gone. Backwalls
reuse the theme solid cell pre-darkened to 60% as before.

| theme | solid / backwall | oneway | bounce |
|---|---|---|---|
| kilima | `pixel-platformer` @18,0 grass-topped dirt | @54,18 plank (kept) | @162,36 banded block |
| dune | `pixel-platformer` @162,0 yellow-topped sand | @144,18 sand plank (kept) | @180,0 window block |
| frostbite | industrial @0,36 textured fill | industrial @144,108 deck | industrial @162,90 deck |

Side-by-side (vendor region left, staged frame right, 8x):
[`world-art-434-tileset-sidebyside.png`](./world-art-434-tileset-sidebyside.png).
`packages/client/test/render-tiles.test.ts` proves in CI that every
staged frame matches a cell of its vendor sheet, carries 4+ colors, and
that every bounce row spans the full cell width (no diagonal wedges).

## Dressing: snapped to surfaces

- `packages/core/src/maps/scatter.ts` samples perch tiles (solid with a
  free tile above) and rests each rect flush on the perch top; the old
  #421 frame/center split is gone. Greens (`grass-tuft`, `foliage`,
  `vines`) repeat in the pools so roughly three in four draws are
  foliage.
- The seven static rects per map moved off the sky band onto platform
  tops and the ground row (bottom edge exactly on a solid top).
- `World.spawnMapEntities` drops each crate/barrel onto the surface
  below its pad-adjacent cell (fixes two floating frostbite crates).
- Tests pin the contract on all three arenas: every static, scattered,
  and spawned-prop rect sits within 8px of a solid top with zero solid
  intersection, and greens are the clear scatter majority.

## Renderer: baked layer actually paints (Pixi)

The baked static-layer sprite was inserted at stage index 0, underneath
the immediate pass's opaque arena rect, so the Pixi backend showed
backdrop only while the vectors stayed skipped (`tilesBaked=true`).
The immediate pass is now split: `backGraphics` (sky/arena/backdrop/
tiles/decor, index 0) paints under the baked sprite (index 1) and the
live bounce pool (index 2), while entities keep painting into the
foreground node above. A `staticLayerSourcesReady` gate holds the
first upload until every tile/dressing image is decoded, so a
half-decoded bake can never lock in under its cache key.

## Captures (1280x720, live fire + jetpack burn)

Regenerated with `node scripts/capture-world-art.mjs` (same asserts as
#425: 100+ decor, live fx, equipment styles, fps floor):

| theme | capture | probes at capture |
|---|---|---|
| kilima | [`world-art-425-kilima-1280x720.png`](./world-art-425-kilima-1280x720.png) | decor=122, particles=235, baked=true, bounce=true, fps=38 |
| dune | [`world-art-425-dune-1280x720.png`](./world-art-425-dune-1280x720.png) | decor=151, particles=200, baked=true, bounce=true, fps=34.7 |
| frostbite | [`world-art-425-frostbite-1280x720.png`](./world-art-425-frostbite-1280x720.png) | decor=127, particles=260, baked=true, bounce=true, fps=33.5 |

Bundle stays under the 6 MB gate (staged dist assets ~2.8 MB); fps reads
33+ on every theme in headless Chromium with software GL.
