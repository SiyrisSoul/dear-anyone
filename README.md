# Dear Anyone — Playable Journal

A real-time 3D playable journal visualizer for the two-song EP **Dear Anyone**, built with Vite, TypeScript, Three.js (WebGL2 + custom `HalfFloatType` HDR selective bloom + Display-P3 support), procedural cotton paper & ink rendering, oiled-walnut desk environment, sculpted 1:1 reference props, and a diegetic archival interface.

## Launch Locally

```bash
npm install
npm run dev
```

Build, typecheck, and test:

```bash
npm test          # Vitest unit tests (alignment, pagination, binary search, monotonic burn & director)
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

## What's Inside

- **Live 3D Archival Stage (`src/scene/`)**
  - **Oiled-Walnut Desk & Props (`DeskEnvironment.ts`)** — `1024×1024` procedural woodgrain desk lit by a living diagonal amber sunbeam, matte-black & brushed-brass fountain pen, and translucent yellow chisel highlighter.
  - **Golden Dust Motes (`DustMotes.ts`)** — Sunbeam-lit dust particles drifting above the journal and desk (zero under Reduced Motion).
  - **HDR Selective Bloom & Display-P3 (`hdrPostPass.ts`, `JournalScene.ts`)** — `HalfFloatType` offscreen target with multisampling fallback, half-res bright-extract bloom (embers, rim glints, glass pinpoints only — never blurring lyrics), ACES Filmic tone mapping, 35mm micro-grain, Display-P3 color space detection, and `ultra` tier up to `5120×2880` backing resolution.
  - **Zero-Pop 3-Sheet Stack (`JournalScene.ts`)** — Dedicated `underPageMesh` (next sheet visible through real burnt cutouts), seated `activePageMesh`, curling `turningOutMesh` (outgoing sheet lifting smoothly with cast shadow), and `coverMesh`.
  - **1:1 Teeny Turtle & Keepsake Card (`GlassTurtle.ts`, `TurtleCard.ts`)** — Sculpted translucent emerald-green Teeny Turtle (oversized bulbous head, bead eyes, mouth dimple, 6-plate polar-UV painted shell with thick glossy black seams & rim, 4 chubby paws, bulb tail, lifting gracefully above turning pages) with emerald-lime & sunlit gold caustic lace, plus the cellophane-wrapped `"YOU'RE TURTLEY AWESOME"` keepsake card revealed beside the journal on Track II (zero spoilers on Cover or Track I).
- **Monotonic Burn Physics & Cue Director (`src/director/CueDirector.ts`)** — Strictly monotonic per-sheet burning (no un-burning backward on the same page during forward playback), early living warmth, Track I bridge breakthrough, smooth `turtleLift` page-turn arcs, complete quiet restraint during Track II's darkest passage, ember cooling strictly before `"I love you, too."`, and full determinism on backward scrub.
- **Diegetic UI (`src/ui/`, `src/styles/main.css`)** — Archival darkroom loading curtain with spun-gold progress thread, transparent live-3D cover overlay with brushed-brass `Open journal` button, floating smoked-petrol & brass-hairline bookmark controls capsule (docked 3-row 44px touch layout on mobile portrait), and folded-letter transcript drawer with Display-P3 CSS tokens.
- **Exact Lyric Alignment (`src/lyrics/`)** — Character-exact JSON-to-TXT reconciliation (0 discrepancies on both tracks; newline-spanning punctuation splits cleanly), O(log N) binary search, and `localStorage` timing calibration.

## Verification Report

- **Unit tests (`npm test`):** **15/15 passing** (alignment, pagination, monotonic Track I bridge burn, zero-pop page turn choreography, turtle lift arc, keepsake card secrecy, determinism, reduced motion).
- **TypeScript & production build:** Clean `tsc --noEmit` and Vite build (`dist/`), all `@fontsource` fonts bundled locally.
- **Headless Chrome visual & behavioral suite (`scripts/verify-visuals.mjs`):** All checks passing, **0 console errors**, **0 page errors**, **0 failed requests**, including `2560×1440` (`5120×2880` 5K backing @ `ultra` tier), `1440×900` desktop, `390×844` mobile portrait (`19.07` CSS px min lyric), and `844×390` mobile landscape.
- **Note on privacy & untested targets:** `refs/` and `Dear-Anyone-Kit.zip` are strictly excluded via `.gitignore`. Physical iPhone iOS Safari hardware and physical HDR Display-P3 panel calibration were not directly observed inside headless macOS Chrome.
