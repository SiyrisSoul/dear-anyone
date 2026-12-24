# Dear Anyone

[Open the playable journal](https://dear-anyone.vercel.app) · [Static edition](https://dear-anyone.vercel.app/static.html)

Two recordings unfold as a handwritten journal on a walnut desk. Open the cover to listen in order, or select either title. Use **Read lyrics** to browse both transcripts and select a line to seek. The settings panel controls continuous playback, motion, volume where supported, and timing adjustments stored on this device.

In the second song, tap the card to read it once it has appeared. Tap the turtle to look at it up close. The magnifier switches views, and moving the pointer or dragging changes the viewing angle. Playback continues unless you pause it. Use **Escape** or the close button to return to the journal.

## Development

```sh
npm ci
npm run dev
```

## Checks

```sh
npm test
npm run typecheck
npm run build
npm run verify
npm run verify:player
```

The visual checks start a temporary Vite preview of `dist/` and write stills to `output/playwright/verification/`. They use local Chrome on macOS or the installed Playwright Chromium elsewhere. Override the browser with `CHROME_PATH`, the target with `VISUALIZER_URL`, and the evidence directory with `STILLS_DIR`. The large-display check expects a WebGL2-capable browser on a machine that qualifies for the high-resolution tier.

The player checks exercise the keyboard, transcript, settings, keepsake, screen rotation, zoom, real song endings, blocked automatic playback, replay and both fallbacks. Run `npm run verify:player -- --webkit` with a matching Playwright WebKit installation for an additional engine.

## Keyboard

| Shortcut | Action |
| --- | --- |
| Space or K | Play or pause |
| Left or right | Seek five seconds |
| J or L | Seek ten seconds |
| T | Open or close lyrics |
| M | Mute or unmute |
| F | Toggle fullscreen where supported |
| R | Replay |
| Escape | Close the active panel |

## Rendering and playback

- `src/audio/AudioClock.ts` reads the media clock. Song files, artwork and lyric data are local in `public/media/`.
- `src/lyrics/` reconciles the timed JSON with the original text. The stanza plan stays independent of the reading layout. Small screens can split a long stanza between phrases without changing the recording or word timing.
- `src/scene/Framing.ts` and `src/canvas/fitPage.ts` share the physical writing area, accounting for aspect ratio, safe areas, and the player. A measured handwriting layout leaves space for keepsakes. Different hands distinguish the two voices.
- `src/director/CueDirector.ts` derives each sheet's burn, turn, lighting and prop movement from the playhead. A full curl fits the gap before each phrase. For closely spaced vocals only the corner moves as the new sheet settles. Lighting shifts from cool window light to amber through the second song's change of voice. The paper and ink are cached. Shader uniforms advance the chisel marker and let its pigment dry without repainting the whole page.
- `src/scene/` builds the journal, binding, pens, turtle and card as Three.js geometry. A half-float render target allows selective bloom when supported. The renderer uses a direct path at the lowest tier. The operating system's motion preference is honored on launch. A paused scene settles and stops drawing until the next interaction. The initial poster, WebGL cover and no-WebGL edition all use the bundled EP art.
- `src/scene/shaders/fold.glsl.ts` shares the bend and cast shadow calculations between the paper and desk. `dew.glsl.ts` renders the water bead and wet paper. `KeepsakeStudy.ts` shares the actual card and turtle geometry with the main scene.
- `src/ui/` provides the player, transcript and non-WebGL experience. The [static HTML edition](./public/static.html) includes both audio players and the complete text without requiring JavaScript.

## Assets

The walnut surface uses a locally encoded copy of [Walnut Veneer 02 by Jenelle van Heerden, Poly Haven](https://polyhaven.com/a/walnut_veneer_02) (CC0). The typefaces are bundled via Fontsource. The private reference photos and source kit stay outside version control and are excluded from deployment. Browser captures and development output are local only.
