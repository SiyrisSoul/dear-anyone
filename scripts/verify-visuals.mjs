import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const STILLS_DIR = '/Users/adam/.gemini/antigravity/brain/1d938d74-c878-49b9-a29e-9b3198cafeaf/stills-v2';
const PORT = 4181;
const BASE_URL = `http://127.0.0.1:${PORT}`;

fs.mkdirSync(STILLS_DIR, { recursive: true });

function startPreviewServer() {
  return new Promise((resolve, reject) => {
    const proc = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--host', '127.0.0.1', '--strictPort'], {
      cwd: process.cwd(),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let ready = false;
    const onData = (chunk) => {
      const s = chunk.toString();
      if (!ready && (s.includes(String(PORT)) || s.includes('Local:'))) {
        ready = true;
        setTimeout(() => resolve(proc), 350);
      }
    };
    proc.stdout.on('data', onData);
    proc.stderr.on('data', onData);
    proc.on('error', reject);
    proc.on('exit', (code) => {
      if (!ready) reject(new Error(`vite preview exited early with code ${code}`));
    });
    setTimeout(() => {
      if (!ready) {
        ready = true;
        resolve(proc);
      }
    }, 3000);
  });
}

async function waitForApp(page) {
  await page.waitForFunction(() => Boolean(window.__DEAR_ANYONE_DEBUG__), { timeout: 15000 });
  await page.waitForTimeout(250);
}

async function waitFrames(page, n = 6) {
  await page.evaluate(
    (count) =>
      new Promise((resolve) => {
        let i = 0;
        const step = () => {
          if (++i >= count) resolve();
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    n
  );
}

async function run() {
  const server = await startPreviewServer();
  const errors = [];
  const failedRequests = [];
  const checks = [];
  let browser;

  try {
    browser = await chromium.launch({
      executablePath: CHROME_PATH,
      headless: true,
      args: [
        '--use-gl=angle',
        '--use-angle=metal',
        '--enable-webgl',
        '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist',
        '--no-sandbox',
        '--disable-dev-shm-usage',
      ],
    });

    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();

    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`CONSOLE ERROR: ${msg.text()}`);
    });
    page.on('pageerror', (err) => errors.push(`PAGE ERROR: ${err.message}`));
    page.on('response', (res) => {
      if (res.status() >= 400 && !res.url().includes('favicon')) {
        failedRequests.push(`${res.status()} ${res.url()}`);
      }
    });

    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await waitForApp(page);
    await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.finishBootImmediate());
    await waitFrames(page, 8);

    // 1. Live 3D Cover on walnut desk
    await page.screenshot({ path: path.join(STILLS_DIR, '01-cover-desk-3d.png') });
    const coverState = await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.getState());
    checks.push({
      name: 'cover_live_3d_no_card_spoiler',
      ok: coverState.mode === 'cover' && coverState.turtleCardVisible === false && coverState.discrepancyCount === 0,
      detail: { mode: coverState.mode, card: coverState.turtleCardVisible, tier: coverState.qualityTier, gamut: coverState.colorGamut, render: `${coverState.renderWidth}x${coverState.renderHeight}` },
    });

    // 2. Track 1 first highlight + floating bookmark capsule
    await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.openTrack('track1', 15.6));
    await waitFrames(page, 6);
    await page.screenshot({ path: path.join(STILLS_DIR, '02-t1-first-highlight.png') });

    // 3. Track 1 smooth mid-page turn (find exact displayStart_s of page 1 via seek probing)
    await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.openTrack('track1', 35.1));
    await waitFrames(page, 6);
    let midTurn = await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.getState());
    // Sweep slightly if page 1 starts at a different second
    if (midTurn.cueState.outgoingPageIndex === null) {
      for (const probeT of [34.9, 34.4, 33.8, 33.0, 32.5, 56.5, 68.2, 67.5]) {
        await page.evaluate((t) => window.__DEAR_ANYONE_DEBUG__.seekTo(t), probeT);
        await waitFrames(page, 3);
        const s = await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.getState());
        if (s.cueState.outgoingPageIndex !== null && s.pageTurnOutProgress > 0.15 && s.pageTurnOutProgress < 0.85) {
          midTurn = s;
          break;
        }
      }
    }
    await page.screenshot({ path: path.join(STILLS_DIR, '03-t1-mid-page-turn.png') });
    checks.push({
      name: 't1_zero_pop_page_turn',
      ok: midTurn.cueState.outgoingPageIndex !== null && midTurn.pageTurnOutProgress > 0.05 && midTurn.pageTurnOutProgress < 0.95,
      detail: { time: midTurn.time, pageIndex: midTurn.pageIndex, outgoing: midTurn.cueState.outgoingPageIndex, turnOut: midTurn.pageTurnOutProgress },
    });

    // 4. Track 1 monotonic bridge burn check (NEVER decreases on bridge sheet!)
    const samples = [];
    for (const bt of [157.0, 158.33, 160.2, 164.0, 170.0]) {
      await page.evaluate((t) => window.__DEAR_ANYONE_DEBUG__.openTrack('track1', t), bt);
      await waitFrames(page, 4);
      const st = await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.getState());
      samples.push({ t: bt, page: st.pageIndex, burn: Number(st.cueState.burnAmount.toFixed(4)), ember: Number(st.cueState.emberIntensity.toFixed(4)) });
    }
    const bridgeSamples = samples.filter((s) => s.page === samples[samples.length - 1].page);
    let monotonic = bridgeSamples.length >= 3;
    for (let i = 1; i < bridgeSamples.length; i++) {
      if (bridgeSamples[i].burn < bridgeSamples[i - 1].burn - 0.0001) monotonic = false;
    }
    checks.push({
      name: 't1_bridge_burn_strictly_monotonic',
      ok: monotonic && bridgeSamples[bridgeSamples.length - 1].burn > 0.55,
      detail: samples,
    });

    await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.openTrack('track1', 160.2));
    await waitFrames(page, 6);
    await page.screenshot({ path: path.join(STILLS_DIR, '04-t1-bridge-burn.png') });

    // Confirm Track 1 has ZERO card spoiler
    const t1CardCheck = await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.getState());
    checks.push({
      name: 't1_no_keepsake_card_spoiler',
      ok: t1CardCheck.turtleCardVisible === false && t1CardCheck.cueState.turtleVisibility === 0,
      detail: { turtleCardVisible: t1CardCheck.turtleCardVisible },
    });

    // 5. Track 2 4K/5K widescreen shot (2560x1440 @ 2x DPR -> 5120x2880!)
    const ctx4k = await browser.newContext({
      viewport: { width: 2560, height: 1440 },
      deviceScaleFactor: 2,
    });
    const page4k = await ctx4k.newPage();
    page4k.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`4K CONSOLE ERROR: ${msg.text()}`);
    });
    page4k.on('pageerror', (err) => errors.push(`4K PAGE ERROR: ${err.message}`));
    await page4k.goto(BASE_URL, { waitUntil: 'networkidle' });
    await waitForApp(page4k);
    await page4k.evaluate(() => window.__DEAR_ANYONE_DEBUG__.openTrack('track2', 161.2));
    await waitFrames(page4k, 8);
    await page4k.screenshot({ path: path.join(STILLS_DIR, '05-t2-turtle-and-card-4k.png') });
    const state4k = await page4k.evaluate(() => window.__DEAR_ANYONE_DEBUG__.getState());
    checks.push({
      name: 't2_4k_resolution_and_1to1_card',
      ok: state4k.renderWidth >= 3840 && state4k.turtleCardVisible === true && state4k.cueState.turtleVisibility === 1,
      detail: { render: `${state4k.renderWidth}x${state4k.renderHeight}`, tier: state4k.qualityTier, card: state4k.turtleCardVisible, turtle: state4k.cueState.turtleVisibility },
    });
    await ctx4k.close();

    // 6. Track 2 turtle lifting gracefully above a turning page
    let liftFound = null;
    for (const probeT of [162.8, 162.5, 162.2, 163.1, 189.6, 189.9, 174.5, 175.5]) {
      await page.evaluate((t) => window.__DEAR_ANYONE_DEBUG__.openTrack('track2', t), probeT);
      await waitFrames(page, 4);
      const s = await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.getState());
      if (s.cueState.outgoingPageIndex !== null && s.turtleLift > 0.25) {
        liftFound = s;
        break;
      }
    }
    await page.screenshot({ path: path.join(STILLS_DIR, '06-t2-turtle-page-turn-lift.png') });
    checks.push({
      name: 't2_turtle_lifts_on_page_turn',
      ok: liftFound !== null && liftFound.turtleLift > 0.25,
      detail: liftFound ? { time: liftFound.time, page: liftFound.pageIndex, lift: Number(liftFound.turtleLift.toFixed(3)), turnOut: Number(liftFound.pageTurnOutProgress.toFixed(3)) } : 'no mid-turn lift found',
    });

    // 7. Track 2 final answer ("I love you, too.", dead ember, green Teeny Turtle resting peacefully)
    await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.openTrack('track2', 273.5));
    await waitFrames(page, 6);
    await page.screenshot({ path: path.join(STILLS_DIR, '07-t2-last-answer.png') });
    const finalState = await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.getState());
    checks.push({
      name: 't2_final_ember_dead_turtle_settled',
      ok: finalState.cueState.emberIntensity === 0 && finalState.cueState.turtleVisibility === 1 && finalState.turtleLift === 0 && finalState.cueState.isFinalSilence === true,
      detail: { ember: finalState.cueState.emberIntensity, turtle: finalState.cueState.turtleVisibility, lift: finalState.turtleLift },
    });

    // 8. Close-up check of Track 2 turtle on 1440x900
    await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.openTrack('track2', 161.2));
    await waitFrames(page, 6);
    await page.screenshot({ path: path.join(STILLS_DIR, '05b-t2-turtle-desktop.png') });

    // 9. Mobile portrait 390x844
    const mobileCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    });
    const mPage = await mobileCtx.newPage();
    mPage.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`MOBILE CONSOLE ERROR: ${msg.text()}`);
    });
    await mPage.goto(BASE_URL, { waitUntil: 'networkidle' });
    await waitForApp(mPage);
    await mPage.evaluate(() => window.__DEAR_ANYONE_DEBUG__.openTrack('track1', 15.6));
    await waitFrames(mPage, 6);
    await mPage.screenshot({ path: path.join(STILLS_DIR, '08-mobile-portrait-390.png') });
    const mobileState = await mPage.evaluate(() => window.__DEAR_ANYONE_DEBUG__.getState());
    checks.push({
      name: 'mobile_min_lyric_size',
      ok: mobileState.minLyricCssPx >= 17.5,
      detail: { minLyricCssPx: mobileState.minLyricCssPx },
    });

    // 10. Mobile landscape 844x390
    await mPage.setViewportSize({ width: 844, height: 390 });
    await waitFrames(mPage, 6);
    await mPage.screenshot({ path: path.join(STILLS_DIR, '09-mobile-landscape-844.png') });

    // Static fallback check
    const staticRes = await page.goto(`${BASE_URL}/static.html`, { waitUntil: 'networkidle' });
    checks.push({ name: 'static_html_ok', ok: staticRes && staticRes.status() === 200, detail: { status: staticRes?.status() } });

    console.log('\n=== AAA VERIFICATION CHECKS ===');
    for (const c of checks) {
      console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}  ${JSON.stringify(c.detail)}`);
    }
    console.log('\n=== ERRORS ===');
    console.log(errors.length === 0 ? 'NONE' : errors.join('\n'));
    console.log('\n=== FAILED REQUESTS ===');
    console.log(failedRequests.length === 0 ? 'NONE' : failedRequests.join('\n'));

    const allOk = checks.every((c) => c.ok) && errors.length === 0 && failedRequests.length === 0;
    if (!allOk) process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    server.kill('SIGTERM');
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
