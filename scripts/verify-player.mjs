// Run after npm run build, or point VISUALIZER_URL at an existing server.
// CHROME_PATH overrides Chrome detection. --webkit uses Playwright's WebKit.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { preview } from 'vite';

const { chromium, webkit } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const useWebKit = process.argv.includes('--webkit');
const macChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const errors = [];

async function launch() {
  if (useWebKit) return webkit.launch({ headless: true });
  return chromium.launch({
    executablePath: process.env.CHROME_PATH || (existsSync(macChrome) ? macChrome : chromium.executablePath()),
    args: ['--mute-audio', '--enable-webgl', '--ignore-gpu-blocklist',
      ...(process.platform === 'darwin' ? ['--use-angle=metal'] : ['--enable-unsafe-swiftshader'])],
  });
}

function monitor(page) {
  page.setDefaultTimeout(15_000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => {
    if (msg.type() === 'error' || /blocked aria-hidden|WebGL: INVALID_|GL_INVALID_/i.test(msg.text())) errors.push(msg.text());
  });
}

async function visit(page, url) {
  monitor(page);
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.boot-curtain.is-done', { state: 'attached' });
  await page.evaluate(() => document.fonts.ready);
  // WebKit has no Chromium --mute-audio flag. Exercise the player's mute shortcut.
  if (useWebKit) await page.keyboard.press('m');
}

// Only read state. Exercise the public UI for every transition and seek.
const state = page => page.evaluate(() => window.__DEAR_ANYONE_DEBUG__.getState());
const action = (page, name) => page.locator('[data-action="' + name + '"]');
const active = (page, selector) => page.waitForFunction(sel => document.activeElement?.matches(sel), selector);
const playing = (page, track) => page.waitForFunction(id => {
  const s = window.__DEAR_ANYONE_DEBUG__.getState();
  return !s.paused && s.trackId === id && s.time > 0;
}, track);

async function earlyTap(browser, url) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  monitor(page);
  let release;
  const loading = new Promise(resolve => { release = resolve; });
  await page.route(/\/(?:assets\/index-[^/]+\.js|src\/main\.ts)(?:\?.*)?$/, async route => {
    await loading;
    await route.continue();
  });
  try {
    await page.goto(url, { waitUntil: 'commit' });
    await page.locator('.boot-frame').waitFor();
    await page.touchscreen.tap(190, 370);
    await page.waitForSelector('.boot-curtain[data-skip]', { state: 'attached' });
    assert.ok(!await page.evaluate(() => window.__DEAR_ANYONE_DEBUG__), 'still loading');
    release();
    await page.waitForSelector('.boot-curtain.is-done', { state: 'attached' });
    assert.equal(await page.locator('.is-exposing').count(), 0, 'honor skip before the code loaded');
    const s = await state(page);
    assert.ok(s.mode === 'cover' && s.paused, 'one early tap leaves the cover silent');
  } finally {
    release();
    await page.close();
  }
  console.log('PASS a tap on the first frame before the player downloads');
}

async function slowArtwork(browser, url) {
  const page = await browser.newPage({ viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true });
  let release;
  const waiting = new Promise(resolve => { release = resolve; });
  // WebKit's document.fonts.ready also waits for the document load event.
  // Deliberately skip it here, since the very images under test defer load.
  const blocked = [];
  await page.route(/\/(cover-plate|first-light|arrival|walnut-[^/]+)\.webp$/, async route => {
    blocked.push(route.request().url());
    await waiting;
    await route.continue();
  });
  try {
    monitor(page);
    await page.goto(url, {waitUntil: 'domcontentloaded'});
    await page.waitForSelector('.boot-curtain.is-done', {state:'attached'});
    if (useWebKit) await page.keyboard.press('m');
    assert.ok(blocked.some(url => url.endsWith('cover-plate.webp')), 'full-size cover is delayed');
    assert.ok((await state(page)).mode === 'cover', 'the book is closed without external images');
    // A raycast only hits the cover if the board is actually visible.
    await page.locator('.journal-stage canvas').tap();
    await playing(page,'track1');
    release();
    await page.waitForLoadState('load');
    assert.ok((await state(page)).mode === 'playing', 'late artwork never resets playback');
  } finally {
    release();
    await page.close();
  }
  console.log('PASS closed journal and playback while external artwork is delayed');
}

async function arrival(browser, url, mobile) {
  const viewport = mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 };
  const page = await browser.newPage({
    viewport, isMobile: mobile, hasTouch: mobile, reducedMotion: 'no-preference',
  });
  monitor(page);
  if (mobile) await page.addInitScript(() => {
    // Model an iOS-style permission prompt without requesting a real sensor.
    // Desktop WebKit enables tap events but still reports zero touch points.
    if (!navigator.maxTouchPoints) Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 });
    window.tiltRequests = 0;
    Object.defineProperty(window, 'DeviceOrientationEvent', {
      configurable: true,
      value: class {
        static async requestPermission() {
          return ++window.tiltRequests === 1 ? 'denied' : 'granted';
        }
      },
    });
  });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.boot-curtain.is-exposing:not(.is-done)', { state: 'attached' });
  assert.ok(await page.locator('.cover-overlay').evaluate(el => el.inert), 'index stays inert during arrival');
  if (mobile) await page.touchscreen.tap(viewport.width / 2, viewport.height / 2);
  else await page.keyboard.press('Space');
  // A full arrival takes over two seconds. The first input must finish it
  // without falling through to the same gesture's playback action.
  await page.waitForSelector('.boot-curtain.is-done', { state: 'attached', timeout: 1000 });
  const skipped = await state(page);
  assert.ok(skipped.mode === 'cover' && skipped.paused, 'skipping should leave a silent, closed journal');
  assert.ok(await action(page, 'open-journal').isVisible(), 'index appears on skip');
  if (useWebKit) await page.keyboard.press('m');
  const canvas = page.locator('.journal-stage canvas');
  await canvas.click({ position: { x: 5, y: 5 } });
  assert.equal((await state(page)).mode, 'cover', 'the bare desk is outside the book hit area');
  if (mobile) await canvas.tap();
  else await canvas.click();
  await playing(page, 'track1');
  if (mobile) await verifyTilt(page);
  await page.close();
  console.log('PASS', mobile ? 'tap skip, cover hit area and opt-in tilt' : 'keyboard skip and cover hit area');
}

async function verifyTilt(page) {
  // Count actual readings, including after revocation, without peeking at
  // internal listener state or relying on a particular camera position.
  const sample = (beta, gamma) => page.evaluate(([beta, gamma]) => {
    let reads = 0;
    const event = new Event('deviceorientation');
    Object.defineProperties(event, {
      beta: { get: () => { reads++; return beta; } },
      gamma: { value: gamma },
    });
    window.dispatchEvent(event);
    return reads;
  }, [beta, gamma]);
  const tilt = action(page, 'toggle-tilt');
  const motion = action(page, 'toggle-motion');
  const warning = page.locator('.ui-notice').filter({ hasText: /tilt/i });
  await action(page, 'toggle-play').tap();
  await action(page, 'toggle-calibration').tap();
  assert.equal(await page.evaluate(() => window.tiltRequests), 0, 'no request without consent');
  assert.equal(await sample(30, 0), 0, 'sensor idle before opt-in');
  await tilt.tap();
  await warning.waitFor();
  assert.match(await tilt.textContent(), /retry/i);
  assert.equal(await sample(30, 0), 0, 'denial keeps sensor off');
  await tilt.tap();
  assert.equal(await page.evaluate(() => window.tiltRequests), 2);
  assert.ok(await tilt.isDisabled(), 'grant waits for the first reading');
  await sample(null, 0);
  assert.equal(await tilt.getAttribute('aria-pressed'), 'false', 'ignore empty sensor data');
  assert.equal(await sample(30, 0), 1, 'calibrate the neutral pose');
  assert.equal(await tilt.getAttribute('aria-pressed'), 'true');
  assert.ok(await warning.isHidden(), 'a successful retry clears the old denial notice');
  const glint = () => page.locator('.desk-reflection').evaluate(el =>
    parseFloat(el.style.getPropertyValue('--reflection-offset')) || 0);
  const neutral = await glint();
  // A portrait viewport in desktop WebKit can still have a 90° screen.
  // Rotate the simulated reading so the phone always leans to the left.
  const angle = await page.evaluate(() => (screen.orientation?.angle ?? window.orientation ?? 0) * Math.PI / 180);
  assert.equal(await sample(30 - 12 * Math.sin(angle), -12 * Math.cos(angle)), 1, 'lean left');
  await page.waitForFunction(start => {
    const el = document.querySelector('.desk-reflection');
    return (parseFloat(el.style.getPropertyValue('--reflection-offset')) || 0) < start - 1;
  }, neutral, { timeout: 2000 });
  await motion.tap();
  assert.ok((await state(page)).reducedMotion && await tilt.isDisabled());
  assert.equal(await tilt.getAttribute('aria-pressed'), 'false');
  assert.equal(await sample(36, -8), 0, 'reduced motion disconnects the sensor');
  assert.equal(await glint(), 0, 'reduced motion recentres the reflection');
  await motion.tap();
  assert.ok(await tilt.isEnabled());
  assert.equal(await sample(36, -8), 0, 'tilt requires a new opt-in');
}

async function checkTargets(page, scope) {
  const issues = await page.locator(scope).evaluate(root => {
    const errors = [];
    const all = [...root.querySelectorAll('button, input')].filter(el =>
      el.getClientRects().length && getComputedStyle(el).visibility === 'visible');
    const rects = all.map(el => el.getBoundingClientRect());
    all.forEach((el, i) => {
      const name = el.dataset.action || el.dataset.coverTrack || el.id || el.className;
      const rect = rects[i];
      if (!el.getAttribute('aria-label') && !el.textContent.trim()) errors.push(name + ' lacks a label');
      if (el.hasAttribute('aria-controls') && !document.getElementById(el.getAttribute('aria-controls'))) {
        errors.push(name + ' has a missing control target');
      }
      if (rect.width < 43.9 || rect.height < 43.9) errors.push(name + ' below 44px');
      if (rect.left < -0.5 || rect.right > innerWidth + .5 || rect.top < -.5 || rect.bottom > innerHeight + .5) {
        errors.push(name + ' outside viewport');
      }
      for (let j = 0; j < i; j++) {
        const other = rects[j];
        if (Math.min(rect.right, other.right) - Math.max(rect.left, other.left) > .5 &&
            Math.min(rect.bottom, other.bottom) - Math.max(rect.top, other.top) > .5) {
          errors.push(name + ' overlaps ' + (all[j].dataset.action || all[j].className));
        }
      }
    });
    return errors;
  });
  assert.deepEqual(issues, [], scope + ' ' + JSON.stringify(page.viewportSize()) + ' ' + issues.join(', '));
}

async function keyboard(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await visit(page, url);
  await checkTargets(page, '.cover-margin');
  await action(page, 'open-journal').press('Enter');
  await playing(page, 'track1');
  await active(page, '[data-action="toggle-play"]');
  await page.keyboard.press('k');
  await page.waitForFunction(() => window.__DEAR_ANYONE_DEBUG__.getState().paused);
  await checkTargets(page, '.controls-bar');
  const seek = page.locator('#journal-seek-slider');
  await seek.click();
  const time = (await state(page)).time;
  assert.ok(time > 100 && time < 160, 'seek by clicking the midpoint');
  await seek.press('ArrowRight');
  assert.ok(Math.abs((await state(page)).time - time - 5) < .5, 'five second keyboard seek');

  await page.keyboard.press('t');
  await active(page, '.transcript-close-btn');
  await page.locator('.transcript-line.is-active').waitFor();
  const line = await page.locator('.transcript-line.is-active').getAttribute('data-line-index');
  await page.locator('[role="tab"][aria-selected="true"]').press('ArrowRight');
  assert.equal(await page.locator('[role="tab"][aria-selected="true"]').getAttribute('data-transcript-track'), 'track2');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await page.locator('.transcript-line.is-active').getAttribute('data-line-index'), line);
  await page.locator('.transcript-line.is-active').press('ArrowDown');
  await action(page, 'follow-lyrics').click();
  await active(page, '.transcript-line.is-active');
  await page.keyboard.press('Escape');
  await active(page, '#journal-seek-slider');

  await action(page, 'toggle-calibration').click();
  await action(page, 'track-offset-plus').click();
  assert.equal(await page.locator('[data-calib="track-val"]').textContent(), '+50 ms');
  await action(page, 'calib-reset').click();
  assert.equal(await page.locator('[data-calib="track-val"]').textContent(), '0 ms');
  await page.locator('[data-calib="track-slider"]').press('Escape');
  await active(page, '.ctrl-settings');

  await action(page, 'toggle-track-popover').press('Enter');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await playing(page, 'track2');
  await page.waitForSelector('.controls-bar.is-dimmed', { state: 'attached' });
  await page.mouse.move(12, 12);
  await page.waitForSelector('.controls-bar.is-dimmed', { state: 'detached' });
  await action(page, 'toggle-play').click();
  const box = await seek.boundingBox();
  await seek.click({ position: { x: box.width * .59, y: box.height / 2 } });
  const card = page.locator('.keepsake-card');
  await card.click();
  const viewer = page.locator('dialog.keepsake-inspection[open]');
  await viewer.waitFor();
  await page.keyboard.press('t');
  assert.equal((await state(page)).transcriptOpen, false, 'shortcuts stay inside dialog');
  await viewer.locator('.keepsake-zoom').click();
  await page.keyboard.press('Escape');
  await viewer.waitFor({ state: 'hidden' });
  await active(page, '.keepsake-card');
  await card.press('Enter');
  await viewer.locator('.keepsake-close').press('Space');
  await viewer.waitFor({ state: 'hidden' });
  await active(page, '.keepsake-card');
  await page.close();
  console.log('PASS keyboard, playback, transcript, settings, keepsake and idle controls');
}

async function shortScrub(page) {
  const slider = page.locator('#journal-seek-slider');
  const duration = Number(await slider.getAttribute('max'));
  const thumb = await slider.evaluate(el => parseFloat(getComputedStyle(el).getPropertyValue('--thumb-width')));
  const cdp = useWebKit ? null : await page.context().newCDPSession(page);
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    const rect = await slider.boundingBox();
    const span = rect.width - thumb;
    const left = rect.x + thumb / 2;
    const y = Math.round(rect.y + rect.height * .68);
    const start = Math.round(left + span * .69);
    await page.touchscreen.tap(start, y);
    const before = await state(page);
    assert.ok(before.paused && Math.abs(before.time - duration * .69) < 2, 'tap to seek');
    if (!cdp) continue;
    // Browser-level touch events. The entire gesture is shorter than
    // Chromium's native touch threshold, even on the smallest viewport.
    const drag = (type, x) => cdp.send('Input.dispatchTouchEvent', {
      type, touchPoints: x === undefined ? [] : [{ x, y, id: 1 }],
    });
    for (const dx of [-7, 3, 14, -5]) {
      const { time } = await state(page);
      const x = Math.round(left + time * span / duration);
      await drag('touchStart', x);
      await drag('touchMove', x + Math.trunc(dx / 2));
      await drag('touchMove', x + dx);
      await drag('touchEnd');
      const after = await state(page);
      const error = Math.abs(after.time - time - dx * duration / span);
      assert.ok(after.paused && error < .1, 'short scrub at ' + width + 'px missed by ' + error + 's');
    }
  }
  await cdp?.detach();
  console.log('PASS touch seek' + (cdp ? ' and short thumb drags' : ''));
}

async function touch(browser, url) {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce',
  });
  await visit(page, url);
  const tap = name => action(page, name).tap();
  assert.equal((await state(page)).reducedMotion, true);
  await page.locator('[data-cover-track="track2"]').tap();
  await playing(page, 'track2');
  await tap('toggle-play');
  await shortScrub(page);
  await tap('toggle-transcript');
  await page.locator('[data-transcript-track="track1"]').tap();
  const line = page.locator('.transcript-line').nth(2);
  const start = Number(await line.getAttribute('data-line-start'));
  await line.tap();
  await page.waitForFunction(t => {
    const s = window.__DEAR_ANYONE_DEBUG__.getState();
    return s.trackId === 'track1' && Math.abs(s.time - t) < .5;
  }, start);
  await tap('close-transcript');
  await tap('return-cover');

  for (const [width, height, largeText = false] of [
    [320, 568], [390, 844], [568, 320], [844, 390], [768, 1024], [640, 360], [320, 568, true], [844, 390, true],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(big => {
      const css = document.documentElement.style;
      css.fontSize = big ? '200%' : '';
      const landscape = innerWidth > innerHeight;
      css.setProperty('--safe-left', landscape ? '44px' : '0px');
      css.setProperty('--safe-right', landscape ? '44px' : '0px');
      css.setProperty('--safe-bottom', landscape ? '21px' : '34px');
      dispatchEvent(new Event('resize'));
    }, largeText);
    await checkTargets(page, '.cover-margin');
    await tap('open-journal');
    await playing(page, 'track1');
    await tap('toggle-play');
    await checkTargets(page, '.controls-bar');
    if (width === 568 || largeText) {
      await tap('toggle-calibration');
      await tap('toggle-play-both');
      await tap('close-settings');
      await tap('toggle-transcript');
      await page.locator('.transcript-line').nth(1).tap();
      await tap('close-transcript');
    }
    await tap('return-cover');
  }
  await page.close();
  console.log('PASS touch, rotation, safe areas, reduced motion and 200% text');
}

async function endings(browser, url) {
  const page = await browser.newPage({ viewport: { width: 844, height: 390 }, reducedMotion: 'reduce' });
  // Simulate an autoplay restriction on the handoff only. A subsequent
  // explicit Play must succeed without showing an ending at the beginning.
  await page.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    let block = true;
    HTMLMediaElement.prototype.play = function() {
      if (block && this.src.includes('Tell-Me-Something-Specific')) {
        block = false;
        return Promise.reject(new DOMException('Denied by test', 'NotAllowedError'));
      }
      return play.call(this);
    };
  });
  await visit(page, url);
  const click = name => action(page, name).click();
  const finish = () => page.locator('#journal-seek-slider').press('End');
  await click('open-journal');
  await playing(page, 'track1');
  await finish();
  await page.locator('.ui-notice').waitFor();
  const stopped = await state(page);
  assert.ok(stopped.trackId === 'track2' && stopped.paused && !stopped.endedPromptVisible);
  await click('toggle-play');
  await playing(page, 'track2');
  await page.locator('.ui-notice').waitFor({ state: 'hidden', timeout: 1300 });
  await finish();
  await action(page, 'ended-replay').waitFor();
  await checkTargets(page, '.controls-bar');
  const top = (await page.locator('.controls-bar').boundingBox()).y;
  const turtle = await page.locator('.keepsake-turtle').boundingBox();
  assert.ok(turtle && turtle.y + turtle.height < top, 'the ending leaves the turtle clear');
  await click('ended-replay');
  await playing(page, 'track2');
  assert.ok((await state(page)).time < 3);
  await click('return-cover');
  await page.locator('[data-cover-track="track1"]').click();
  await playing(page, 'track1');
  await click('toggle-calibration');
  await click('toggle-play-both');
  await click('close-settings');
  await finish();
  await action(page, 'ended-continue').waitFor();
  for (const [width, height] of [[844,390],[568,320],[390,844],[320,568],[768,1024],[1440,900]]) {
    await page.setViewportSize({width,height});
    await checkTargets(page, '.controls-bar');
  }
  await click('ended-continue');
  await playing(page, 'track2');
  await finish();
  await click('ended-cover');
  assert.equal((await state(page)).mode, 'cover');
  await page.close();
  console.log('PASS actual song endings, blocked autostart, recovery, replay and final framing');
}

async function audition(browser, url) {
  for (const take of ['reply', 'original']) {
    const reply = take === 'reply';
    const page = await browser.newPage({
      viewport: reply ? { width: 320, height: 568 } : { width: 1280, height: 800 },
      isMobile: reply, hasTouch: reply, reducedMotion: reply ? 'no-preference' : 'reduce',
    });
    const files = new Set();
    page.on('request', req => {
      const path = new URL(req.url()).pathname;
      if (path.endsWith('.mp3')) files.add(path);
    });
    await visit(page, new URL('?audition=' + take, url).href);
    const cover = await state(page);
    assert.ok(cover.trackId === 'track2' && cover.mode === 'cover' && cover.paused);
    const play = action(page, 'open-journal');
    assert.equal(await play.innerText().then(s => s.toLowerCase()), reply ? 'hear edit' : 'hear original');
    if (reply) {
      await play.tap();
      assert.ok(await page.locator('.keepsake-card').isHidden(), 'No lens hovering over a closed journal');
    } else await page.keyboard.press('k');
    await playing(page, 'track2');
    await page.waitForFunction(() => window.__DEAR_ANYONE_DEBUG__.getState().time > 184.15);
    await page.locator('.keepsake-card').waitFor({ state: 'visible' });
    const cue = await state(page);
    assert.ok(cue.time < 188, 'Both auditions cue before the first edited word');
    assert.deepEqual([...files], ['/media/Tell-Me-Something-Specific' + (reply ? '-Reply' : '') + '.mp3']);
    if (await action(page, 'return-cover').isVisible()) await action(page, 'return-cover').click();
    else {
      await action(page, 'toggle-track-popover').click();
      await action(page, 'picker-cover').click();
    }
    assert.equal(await play.getAttribute('aria-label'), 'Open journal');
    await page.locator('[data-cover-track="track2"]').click();
    await playing(page, 'track2');
    assert.ok((await state(page)).time < 4, 'The full recording remains accessible from the title');
    await page.close();
  }
  console.log('PASS both Track II comparison links, cue, recording and full replay');
}

async function fallback(browser, url) {
  const options = { viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true };
  const page = await browser.newPage(options);
  monitor(page);
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(type, ...args) {
      return type === 'webgl2' ? null : getContext.call(this, type, ...args);
    };
  });
  await page.goto(url);
  await page.locator('.fallback-audio').evaluate(node => { node.muted = true; });
  await page.locator('[data-fallback-track="track2"]').tap();
  await page.locator('.fallback-line').nth(3).tap();
  await page.waitForFunction(() => document.querySelector('audio')?.currentTime > 1);
  assert.ok(await page.locator('.fallback-view').evaluate(el => el.scrollWidth <= el.clientWidth));
  await page.goto(new URL('?audition=reply', url).href);
  await page.waitForFunction(() => {
    const audio = document.querySelector('audio');
    return audio?.readyState && audio.currentTime >= 183.9 && audio.currentSrc.endsWith('-Reply.mp3');
  });
  await page.close();
  const staticPage = await browser.newPage({ ...options, javaScriptEnabled: false });
  monitor(staticPage);
  await staticPage.goto(url);
  await staticPage.getByRole('link', { name: 'Open static edition' }).tap();
  await staticPage.waitForURL('**/static.html');
  assert.equal(await staticPage.locator('audio[controls]').count(), 2);
  await staticPage.close();
  console.log('PASS fallback playback and no-JavaScript edition');
}

const server = process.env.VISUALIZER_URL ? null :
  await preview({ preview: { host: '127.0.0.1', port: 4182, strictPort: false } });
const url = process.env.VISUALIZER_URL || server.resolvedUrls.local[0];
let browser;
try {
  browser = await launch();
  console.log(useWebKit ? 'WebKit' : 'Chromium', url);
  await arrival(browser, url, false);
  await arrival(browser, url, true);
  await earlyTap(browser, url);
  await slowArtwork(browser, url);
  await keyboard(browser, url);
  await touch(browser, url);
  await endings(browser, url);
  await fallback(browser, url);
  await audition(browser, url);
  assert.deepEqual(errors, [], 'Browser errors: ' + errors.join('\n'));
} finally {
  await browser?.close();
  await server?.close();
}
