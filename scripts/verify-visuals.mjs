import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const STILLS_DIR = '/Users/adam/.gemini/antigravity/brain/1d938d74-c878-49b9-a29e-9b3198cafeaf/stills';
const PORT = 4179;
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
  await page.waitForTimeout(300);
}

async function waitFrames(page, n = 4) {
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
      if (msg.type() === 'error') {
        const text = msg.text();
        errors.push(`CONSOLE ERROR: ${text}`);
      }
    });
    page.on('pageerror', (err) => {
      errors.push(`PAGE ERROR: ${err.message}`);
    });
    page.on('response', (res) => {
      if (res.status() >= 400 && !res.url().includes('favicon')) {
        failedRequests.push(`${res.status()} ${res.url()}`);
      }
    });

    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await waitForApp(page);
    await waitFrames(page, 6);

    // 1. Cover desktop
    await page.screenshot({ path: path.join(STILLS_DIR, '01-cover-desktop.png') });
    const coverState = await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.getState());
    checks.push({ name: 'cover_loaded', ok: coverState.mode === 'cover' && coverState.discrepancyCount === 0, detail: coverState });

    // 2. Track 1 first highlight ("Oh my God, you'd have died")
    await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.openTrack('track1', 15.6));
    await page.waitForTimeout(780);
    await waitFrames(page, 5);
    await page.screenshot({ path: path.join(STILLS_DIR, '03-t1-first-highlight.png') });

    // 3. Track 1 bridge burn ("I kept my word enough for two")
    await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.openTrack('track1', 160.2));
    await waitFrames(page, 6);
    await page.screenshot({ path: path.join(STILLS_DIR, '04-t1-bridge-burn.png') });
    const burnState = await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.getState());
    const burnCanvasPng = await page.evaluate(() => {
      const c = document.querySelector('canvas');
      return c ? c.toDataURL('image/png').slice(-80) : '';
    });
    checks.push({
      name: 't1_bridge_burn_active',
      ok: burnState.cueState.burnAmount > 0.35 && burnState.cueState.emberIntensity > 0.3,
      detail: { burnAmount: burnState.cueState.burnAmount, emberIntensity: burnState.cueState.emberIntensity, pageIndex: burnState.pageIndex },
    });

    // Rapid scrub backward from burn (160.2s) to calm (20.0s) — verify burn restores immediately!
    await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.seekTo(20.0));
    await waitFrames(page, 4);
    const rewoundState = await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.getState());
    const rewoundCanvasPng = await page.evaluate(() => {
      const c = document.querySelector('canvas');
      return c ? c.toDataURL('image/png').slice(-80) : '';
    });
    checks.push({
      name: 'scrub_backward_restores_paper',
      ok: rewoundState.cueState.burnAmount < 0.08 && rewoundState.cueState.emberIntensity === 0 && burnCanvasPng !== rewoundCanvasPng,
      detail: { burnAmount: rewoundState.cueState.burnAmount, emberIntensity: rewoundState.cueState.emberIntensity },
    });

    // 4. Track 1 blank final sheet ("Why am I crying?")
    await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.openTrack('track1', 253.5));
    await waitFrames(page, 5);
    await page.screenshot({ path: path.join(STILLS_DIR, '05-t1-blank-final.png') });

    // Switch mid-burn to Track 2 opening
    await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.openTrack('track1', 160.2));
    await waitFrames(page, 3);
    await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.openTrack('track2', 5.0));
    await waitFrames(page, 4);
    const t2IntroState = await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.getState());
    checks.push({
      name: 'switch_mid_burn_to_t2',
      ok: t2IntroState.trackId === 'track2' && t2IntroState.cueState.turtleVisibility === 0 && t2IntroState.cueState.ambientCoolness > 0.4,
      detail: { ambientCoolness: t2IntroState.cueState.ambientCoolness, burn: t2IntroState.cueState.burnAmount },
    });

    // 5. Track 2 "Dear anyone" cover alignment
    await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.openTrack('track2', 134.0));
    await waitFrames(page, 5);
    await page.screenshot({ path: path.join(STILLS_DIR, '06a-t2-dear-anyone.png') });

    // 6. Track 2 glass turtle reveal ("How'd that little glass turtle...")
    await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.openTrack('track2', 160.5));
    await waitFrames(page, 6);
    await page.screenshot({ path: path.join(STILLS_DIR, '06-t2-turtle-reveal.png') });
    const turtleState = await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.getState());
    checks.push({
      name: 't2_turtle_visible',
      ok: turtleState.cueState.turtleVisibility > 0.9 && turtleState.cueState.isMaleVoiceSection === true,
      detail: { turtleVisibility: turtleState.cueState.turtleVisibility },
    });

    // 7. Track 2 final answer ("I love you, too.")
    await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.openTrack('track2', 273.5));
    await waitFrames(page, 6);
    await page.screenshot({ path: path.join(STILLS_DIR, '07-t2-last-answer.png') });
    const finalState = await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.getState());
    checks.push({
      name: 't2_final_ember_dead_turtle_present',
      ok: finalState.cueState.emberIntensity === 0 && finalState.cueState.turtleVisibility > 0.95 && finalState.cueState.isFinalSilence === true,
      detail: { ember: finalState.cueState.emberIntensity, turtle: finalState.cueState.turtleVisibility, silence: finalState.cueState.isFinalSilence },
    });

    // End-of-track quiet prompt test
    await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.triggerEnded());
    await waitFrames(page, 4);
    const endedState = await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.getState());
    checks.push({
      name: 'ended_prompt_appears_after_ended',
      ok: endedState.endedPromptVisible === true,
      detail: { endedPromptVisible: endedState.endedPromptVisible },
    });

    // 8. Transcript drawer + click-to-seek test
    await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.openTrack('track1', 15.6));
    await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.setTranscriptOpen(true));
    await waitFrames(page, 4);
    await page.screenshot({ path: path.join(STILLS_DIR, '09-transcript-drawer.png') });
    const transcriptLine = page.locator('.transcript-line').nth(4);
    await transcriptLine.click();
    await waitFrames(page, 4);
    const afterClickState = await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.getState());
    checks.push({
      name: 'transcript_click_to_seek',
      ok: afterClickState.time > 20,
      detail: { time: afterClickState.time },
    });
    await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.setTranscriptOpen(false));

    // 9. Reduced motion test
    await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.setReducedMotion(true));
    await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.openTrack('track1', 160.2));
    await waitFrames(page, 4);
    await page.screenshot({ path: path.join(STILLS_DIR, '10-reduced-motion.png') });
    const rmState = await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.getState());
    checks.push({
      name: 'reduced_motion_disables_smoke_and_ember',
      ok: rmState.reducedMotion === true && rmState.cueState.smokeIntensity === 0 && rmState.cueState.emberIntensity === 0,
      detail: { smoke: rmState.cueState.smokeIntensity, ember: rmState.cueState.emberIntensity },
    });

    // Font fallback resilience test
    await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.forceFontFallback(true));
    await waitFrames(page, 3);
    const fbState = await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.getState());
    checks.push({ name: 'font_fallback_graceful', ok: fbState.fontsFailed === true, detail: { fontsFailed: fbState.fontsFailed } });
    await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.forceFontFallback(false));
    await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.setReducedMotion(false));

    // 10. Mobile 390x844 portrait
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
    mPage.on('pageerror', (err) => errors.push(`MOBILE PAGE ERROR: ${err.message}`));
    await mPage.goto(BASE_URL, { waitUntil: 'networkidle' });
    await waitForApp(mPage);
    await waitFrames(mPage, 5);
    await mPage.screenshot({ path: path.join(STILLS_DIR, '02-cover-mobile.png') });

    await mPage.evaluate(() => window.__DEAR_ANYONE_DEBUG__.openTrack('track1', 15.6));
    await mPage.waitForTimeout(780);
    await waitFrames(mPage, 5);
    await mPage.screenshot({ path: path.join(STILLS_DIR, '08-mobile-active.png') });
    const mobileState = await mPage.evaluate(() => window.__DEAR_ANYONE_DEBUG__.getState());
    checks.push({
      name: 'mobile_min_lyric_size',
      ok: mobileState.minLyricCssPx >= 17.5,
      detail: { minLyricCssPx: mobileState.minLyricCssPx },
    });

    // Landscape 844x390 check
    await mPage.setViewportSize({ width: 844, height: 390 });
    await waitFrames(mPage, 5);
    await mPage.screenshot({ path: path.join(STILLS_DIR, '11-landscape-active.png') });

    // Static fallback check
    const staticRes = await page.goto(`${BASE_URL}/static.html`, { waitUntil: 'networkidle' });
    checks.push({ name: 'static_html_ok', ok: staticRes && staticRes.status() === 200, detail: { status: staticRes?.status() } });

    console.log('\n=== VERIFICATION CHECKS ===');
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
