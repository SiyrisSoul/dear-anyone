# Dear Anyone

[Open the playable journal](https://dear-anyone.vercel.app) · [Static edition](https://dear-anyone.vercel.app/static.html)

Two recordings unfold as a handwritten journal on a walnut desk. Open the cover to listen in order, or select either title. Use **Read lyrics** to browse both transcripts and select a line to seek. The settings panel controls continuous playback, motion, volume where supported, and timing adjustments stored on this device.

The opening shot starts on the drop of ink. Tap or press Space, Enter, Escape or Tab to skip to the song index. An early tap on the loading frame skips the camera move once the journal is ready. Tap the cover itself to start the selected song. In **Read lyrics**, switch between handwriting and print. On supported touch devices, **Tilt to look around** in Playback requests motion access for this visit. Reduced motion skips the opening shot and disables tilt.

In the second song, tap the card to read it once it has appeared. Tap the turtle to look at it up close. The magnifier switches views, and moving the pointer or dragging changes the viewing angle. Playback continues unless you pause it. Use **Escape** or the close button to return to the journal.

## Track II listening comparison

Open [the edited refrain](https://dear-anyone.vercel.app/?audition=reply) or [the original](https://dear-anyone.vercel.app/?audition=original) and press the main button to listen from 03:04. Select either song title to start that song from the beginning. The ordinary journal and static edition use the original album.

The alternate file uses the existing vocal take isolated from the master. Pitch, formants and level change over the eight lines from 03:09, leaving the upper harmony in the handoff. The music bed comes from the original stereo mix. Run `node scripts/verify-reply.mjs` with FFmpeg to compare the encoded frames and both decoded channels outside 03:09.241–03:35.663.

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

The player checks delay the full-resolution artwork and confirm the illustrated book still opens. They also exercise the keyboard, early taps with the script delayed, transcript, settings, keepsake, screen rotation, tilt, zoom, song endings, blocked automatic playback, both listening links, replay and both fallbacks. In Chrome, they drag the timeline thumb by as little as three pixels on phone layouts. Run `npm run verify:player -- --webkit` with a matching Playwright WebKit installation for an additional engine.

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
- `src/scene/Framing.ts` and `src/canvas/fitPage.ts` share the physical writing area, accounting for aspect ratio, safe areas, and the player. A measured handwriting layout leaves space for keepsakes. `src/canvas/handwriting.ts` chooses a hand for each voice. Pressure, slant, spacing, connections and letterforms follow the phrase and the duration of the words. The transcript shares those choices.
- `src/director/CueDirector.ts` derives each sheet's burn, turn, lighting and prop movement from the playhead. A full curl fits the gap before each phrase. For closely spaced vocals only the corner moves as the new sheet settles. Lighting shifts from cool window light to amber through the second song's change of voice. The paper and ink are cached. Shader uniforms advance the chisel marker and let its pigment dry without repainting the whole page.
- `src/director/InkDirector.ts` times the writing of each row, including the instrumental opening and the two spoken replies. `CameraBeats.ts` derives the shot from the same playhead so a seek lands at the right framing.
- `src/scene/shaders/burnSource.glsl.ts` locates the hot edge for each smoke ribbon and ember, using the same page geometry, grain and heat field as the burning sheet. Unsung lines slow the entire front until the words are clear.
- `src/scene/BookThread.ts` follows the curved spine with two strands of flax. `PenNib.ts` models the vent, split, feed and ink on the pen. The player's lacquer reflects the same camera movement and tilt as the desk. The recessed scale responds to the recording’s level.
- `src/scene/WindowLight.ts` projects one moving shadow onto the desk, pens and leaves. The window narrows over the first line only after the preceding voice has finished. Reduced motion leaves the light steady.
- `src/scene/` builds the journal, binding, pens, turtle and card as Three.js geometry. A half-float render target allows selective bloom when supported. The renderer uses a direct path at the lowest tier. The operating system's motion preference is honored on launch. A paused scene settles and stops drawing until the next interaction. The first frame in `public/media/first-light.webp` is a square capture from the opening camera using the bundled artwork. The smaller poster in `arrival.webp` uses the same center crop. The HTML contains a tiny preview and the stylesheet so the shot can start before the external images arrive. The WebGL board and desk use bundled previews until the full textures load. The final display transform is sRGB on both standard and wide-gamut screens. The lens uses scene depth when available. The previous leaf settles on the open cover with the ink visible through its back.
- `src/canvas/PageTextureRenderer.ts` writes the upcoming leaf one line at a time during the final two seconds of each page. The uploaded ink becomes the outgoing sheet on the turn. A seek can finish the new page synchronously, including an interrupted or reversed turn.
- `src/canvas/StrokeTime.ts` caches stroke-order guides in a one-channel texture. Each guide follows the measured letter box, while the actual ink comes from the two hands. A separate height map catches the light on an impression left in the paper.
- `src/scene/shaders/fold.glsl.ts` shares the bend and cast shadow calculations between the paper and desk. `dew.glsl.ts` renders the water bead and wet paper. `KeepsakeStudy.ts` shares the actual card and turtle geometry with the main scene.
- `src/ui/` provides the player, transcript and non-WebGL experience. The [static HTML edition](./public/static.html) includes both audio players and the complete text without requiring JavaScript.

## Assets

The walnut surface uses a locally encoded copy of [Walnut Veneer 02 by Jenelle van Heerden, Poly Haven](https://polyhaven.com/a/walnut_veneer_02) (CC0). The typefaces are bundled locally via Fontsource, including La Belle Aurore and Reenie Beanie for the two hands. An original single-character face in `src/styles/initial.css` gives the first hand its capital I. The private reference photos and source kit stay outside version control and are excluded from deployment. Browser captures and development output are local only.

## Link to a song

[Song I](https://dear-anyone.vercel.app/?track=1) and [Song II](https://dear-anyone.vercel.app/?track=2) each select the original recording at the beginning. The journal waits for the listener to press play. The plain URL still opens Song I. If the interactive player cannot start, a song link goes to its matching heading in the static edition.
