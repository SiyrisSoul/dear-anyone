# Dear Anyone — Playable Journal

A real-time 3D playable journal visualizer for the two-song EP **Dear Anyone**, built with Vite, TypeScript, Three.js (WebGL2), custom GLSL shaders, procedural cotton paper & ink rendering, and an accessible minimal interface.

## Launch Locally

```bash
npm install
npm run dev
```

Build, typecheck, and test:

```bash
npm test          # Vitest unit tests (alignment, pagination, binary search, cue director)
npm run typecheck # TypeScript strict check
npm run build     # Production build into dist/
npm run preview   # Serve production build locally
```

Visual verification (requires local Google Chrome):

```bash
node scripts/verify-visuals.mjs
```

A standalone zero-JS archival fallback is available at [`/static.html`](./public/static.html) (native `<audio controls>` and verbatim lyrics for both tracks).

## Controls & Keyboard Shortcuts

| Action | Shortcut |
| --- | --- |
| Play / Pause | `Space` or `K` |
| Seek ±5s | `ArrowLeft` / `ArrowRight` |
| Seek ±10s | `J` / `L` |
| Toggle Transcript | `T` |
| Mute / Unmute | `M` |
| Fullscreen | `F` |
| Replay Track | `R` |
| Close Drawer / Popover | `Escape` |

All controls in the bottom margin expose ≥44×44px touch targets, ARIA labels, and `:focus-visible` outlines. A discreet **Timing calibration** popover allows per-track millisecond offset and per-line offset overrides persisted in `localStorage`.

## Architecture

- **`src/lyrics/`** — Exact JSON-to-TXT character reconciliation (handling newline-spanning punctuation tokens cleanly without stretching silences), O(log N) binary search, speaker/margin tagging, and progressive pagination.
- **`src/director/CueDirector.ts`** — Pure, deterministic per-frame story director anchored to exact lyric timestamps (scrubbing backward restores paper, light, and burn states identically).
- **`src/canvas/`** — Cached cotton paper grain, woven petrol-teal cloth binding textures, multiplied chisel-tip lemon-gold highlighter with wet-to-dry curves and dry-brush tooth skips, dynamic `CanvasTexture` ink layout, and a `256×256` text-protection mask preventing active/upcoming lines from burning prematurely.
- **`src/scene/`** — Subdivided open-book arch mesh, deckled edges, kettle-stitch twine binding, custom GLSL 6-stage slow-burn cutout & rim curl shaders, cast shadows on the real ruled under-sheet, sparse curling smoke wisps, incandescent flecks, sculpted translucent turquoise glass turtle with refracted caustics, and seamless cover-lift transition.
- **`src/audio/AudioClock.ts`** — Single `HTMLAudioElement` master clock with lazy, gracefully degraded `MediaElementAudioSourceNode` analyser energy (strictly zero in silence).
- **`src/ui/`** — Archival cover overlay, minimal floating control bar with idle dimming, clickable transcript drawer, and WebGL2-unavailable fallback view.

## Verification Report

- **Automated unit tests (`npm test`)**: 12/12 passing across both actual kit JSON/TXT files (0 discrepancies, exact newline boundary preservation, determinism, reduced motion).
- **TypeScript & production build**: Clean strict `tsc --noEmit` and Vite build with all `@fontsource` fonts bundled locally (no external CDN requests).
- **Headless Chrome visual & behavioral suite (`scripts/verify-visuals.mjs`)**: 12/12 checks passing, 0 console errors, 0 page errors, 0 failed network requests across:
  - Desktop `1440×900` (2× DPR): cover, Track 1 opening highlight, Track 1 bridge corner burn + cutout + cast shadow, backward scrub restoration, Track 1 sparse final sheet, Track 2 `"Dear anyone"` alignment, Track 2 glass turtle + caustics, Track 2 final answer with dead ember, transcript drawer click-to-seek, reduced motion mode, font fallback resilience, and `/static.html`.
  - Mobile portrait `390×844` (2× DPR): cover framing, active lyrics (`19.07` CSS px min), zero-overlap 3-row 44px touch controls.
  - Mobile landscape `844×390` (2× DPR): wide viewport framing verified.
- **Untested physical hardware targets**: Physical iPhone iOS Safari hardware (safe-area bounce, hardware audio-interruption resumption, WebGL transmission shader perf) and physical desktop Safari were not directly tested in this headless macOS Chrome environment.

## Tuning Art Cues & Timing

- **Per-track / per-phrase sync offsets**: Adjustable live via the bottom bar calibration popover, or directly in `src/data/timingOverrides.ts`.
- **Directed moments & burn pacing**: `src/director/CueDirector.ts`.
- **Burn field shape, ember palette, caustics & lighting**: `src/scene/shaders/burnField.glsl.ts`, `src/scene/shaders/pageFragment.glsl.ts`, `src/scene/shaders/underPageFragment.glsl.ts`.
- **Highlighter wet/dry pigment & typography scale**: `src/canvas/Highlighter.ts` and `src/canvas/PageTextureRenderer.ts`.
