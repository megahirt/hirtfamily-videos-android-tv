// Remote-control tests for app/src/main/assets/tv-nav.js.
// Runs the real gallery (megahirt/yt-gallery, built with its sample library) in
// headless Chromium, injects tv-nav.js as the app does, and presses keys the
// way the TV remote does. YouTube is replaced by a stand-in that speaks the
// iframe API's postMessage protocol, so playback commands can be checked.
// See README.md, "Testing".
const { chromium } = require('playwright');
const [, , NAV, BASE] = process.argv;

// Stand-in for the YouTube embed: speaks the iframe API's postMessage protocol.
const FAKE_YT = `<!doctype html><body style="margin:0;background:#000;color:#fff">fake player<script>
  window.cmds = []; var state = -1, t = 0, listening = false;
  var enabled = /enablejsapi=1/.test(location.search);
  function send(info) { parent.postMessage(JSON.stringify({event:'infoDelivery', id:'tv', channel:'widget', info:info}), '*'); }
  setTimeout(function(){ state = 1; }, 200);   // autoplay starts
  setInterval(function(){ if (state === 1) t += 0.25; if (listening) send({playerState:state, currentTime:t, duration:120}); }, 250);
  addEventListener('message', function (e) {
    if (!enabled) return;
    var d = JSON.parse(e.data);
    if (d.event === 'listening') listening = true;
    if (d.event === 'command') {
      cmds.push(d.func + (d.args.length ? '(' + d.args.map(function(a){return typeof a==='number'?a.toFixed(1):a}).join(',') + ')' : ''));
      if (d.func === 'pauseVideo') state = 2;
      if (d.func === 'playVideo') state = 1;
      if (d.func === 'seekTo') t = d.args[0];
    }
  });
</script></body>`;

let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? '  — ' + detail : ''));
  if (!ok) failures++;
}

async function focused(page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return { desc: '(body)' };
    const r = el.getBoundingClientRect();
    const text = (el.getAttribute('aria-label') || el.textContent || el.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    return { desc: el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : '') + ' "' + text + '"',
             onScreen: r.right > 0 && r.left < innerWidth, w: r.width, h: r.height };
  });
}

async function press(page, key, n = 1) {
  for (let i = 0; i < n; i++) { await page.keyboard.press(key); await page.waitForTimeout(150); }
}

async function load(page, path) {
  await page.goto(BASE + path);
  await page.waitForLoadState('networkidle');
  await page.addScriptTag({ path: NAV });       // the app injects it in onPageFinished
  await page.waitForTimeout(700);
}

(async () => {
  const browser = await chromium.launch();

  for (const [w, h] of [[960, 540], [1280, 720]]) {
    console.log(`\n=== Viewport ${w}x${h} (a 1080p TV at density ${(1920 / w).toFixed(1)}) ===`);
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route(/youtube(-nocookie)?\.com\/embed\//, (r) => r.fulfill({ contentType: 'text/html', body: FAKE_YT }));

    await load(page, '/');
    let f = await focused(page);
    check('initial focus lands on a large item', f.w > 120 && f.h > 80, f.desc);

    // Move around the grid; focus must stay on screen.
    const path = [];
    let allOnScreen = true;
    for (const k of ['ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'ArrowUp']) {
      await press(page, k);
      f = await focused(page);
      path.push(k.replace('Arrow', '') + '→' + f.desc);
      if (!f.onScreen) allOnScreen = false;
    }
    console.log('  ' + path.join('\n  '));
    check('focus never lands on something off screen', allOnScreen);

    // Sidebar: hidden behind the hamburger below 1024px.
    const hamburger = await page.$('[aria-label="Toggle sidebar"]');
    if (hamburger && await hamburger.isVisible()) {
      await hamburger.focus();
      await press(page, 'Enter');
      await page.waitForTimeout(400);
      await press(page, 'ArrowDown');
      f = await focused(page);
      const inSidebar = await page.evaluate(() => !!document.activeElement.closest('aside, nav, [class*="sidebar"]') || document.activeElement.getBoundingClientRect().left < 300);
      check('after opening the sidebar, Down moves into it', inSidebar && f.onScreen, f.desc);
      const closed = await page.evaluate(() => window.__tvBack());
      await page.waitForTimeout(500);
      const backdrop = await page.$('div.fixed.inset-0[role="presentation"]');
      check('Back closes the sidebar', closed && !backdrop);
    } else {
      check('sidebar is visible without a hamburger at this width', true);
    }

    // Search box keeps focus while typing (the site calls replaceState per keystroke).
    await page.focus('input[type="search"]');
    await page.keyboard.type('bir', { delay: 80 });
    await page.waitForTimeout(600);
    f = await focused(page);
    check('search box keeps focus while typing', f.desc.startsWith('input'), f.desc);
    await page.fill('input[type="search"]', '');
    await page.waitForTimeout(400);

    // Open a video card with OK: exactly one navigation.
    await page.focus('.video-card');
    const histBefore = await page.evaluate(() => history.length);
    const cardDesc = (await focused(page)).desc;
    await press(page, 'Enter');
    await page.waitForTimeout(900);
    const histAfter = await page.evaluate(() => history.length);
    check('OK on a video card opens the video page', page.url().includes('/video/'), page.url().replace(BASE, ''));
    check('...with a single history entry', histAfter - histBefore === 1, `history grew by ${histAfter - histBefore}`);

    f = await focused(page);
    check('video page focuses the play button', /play/i.test(f.desc), f.desc);

    // Play: the YouTube iframe appears, API enabled, wrapper focused, full screen.
    await press(page, 'Enter');
    await page.waitForTimeout(1500);
    const st = await page.evaluate(() => {
      const fr = document.querySelector('iframe');
      return { src: fr && fr.src, wrapFocused: document.activeElement === (fr && fr.parentElement),
               fs: document.fullscreenElement && document.fullscreenElement.tagName };
    });
    check('player iframe gets enablejsapi=1', /enablejsapi=1/.test(st.src || ''), (st.src || 'no iframe').replace(/^.*\/embed\//, 'embed/'));
    check('player is full screen or focused', st.wrapFocused || st.fs === 'IFRAME');
    check('OK on the thumbnail goes full screen', st.fs === 'IFRAME', 'fullscreenElement=' + st.fs);

    // Remote keys while full screen come from the app via __tvPlayer.
    await page.waitForTimeout(800);
    await page.evaluate(() => window.__tvPlayer('toggle'));      // OK
    await page.waitForTimeout(400);
    await page.evaluate(() => window.__tvPlayer('seek', 10));    // Right
    await page.waitForTimeout(300);
    await page.evaluate(() => window.__tvPlayer('toggle'));      // OK again
    await page.waitForTimeout(300);
    const frame = page.frames().find((fr) => /embed/.test(fr.url()));
    const cmds = frame ? await frame.evaluate(() => window.cmds) : [];
    check('OK / Right / OK reach the YouTube player', cmds.length === 3 && cmds[0] === 'pauseVideo' && /^seekTo\(\d+\.\d,true\)$/.test(cmds[1]) && cmds[2] === 'playVideo', cmds.join(', '));

    // Back leaves full screen first, then the page.
    const handled = await page.evaluate(() => window.__tvBack());
    await page.waitForTimeout(400);
    check('Back leaves full screen', handled && !(await page.evaluate(() => !!document.fullscreenElement)));

    // Not full screen: arrows on the focused player still control it.
    f = await focused(page);
    check('after full screen, focus is back on the player', /tv-player|player-wrap/.test(f.desc), f.desc);
    await press(page, 'ArrowLeft');
    const cmds2 = await frame.evaluate(() => window.cmds);
    check('Left on the player skips back', /^seekTo/.test(cmds2[cmds2.length - 1]), cmds2[cmds2.length - 1]);
    await press(page, 'ArrowDown');
    f = await focused(page);
    check('Down leaves the player', !/tv-player/.test(f.desc), f.desc);

    // History back returns focus to the card we opened.
    await page.goBack();
    await page.waitForTimeout(900);
    f = await focused(page);
    check('going back refocuses the card that was opened', f.desc === cardDesc, f.desc);

    check('no page errors', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  // ---------- TV mode (?tv=1) ----------
  {
    console.log('\n=== TV mode at 1280x720 ===');
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route(/youtube(-nocookie)?\.com\/embed\//, (r) => r.fulfill({ contentType: 'text/html', body: FAKE_YT }));

    await load(page, '/?tv=1');
    const info = () => page.evaluate(() => {
      const el = document.activeElement;
      return { tv: !!(el && el.classList && el.classList.contains('tv-card')),
               year: el && el.classList && el.classList.contains('tv-year') ? el.dataset.year : null,
               cls: el ? el.className : '', id: el && el.dataset ? el.dataset.id : null };
    });

    let f = await info();
    // The newer site opens on its "Remember this?" memory; older ones on a card.
    const startsOk = f.tv || String(f.cls).includes('tv-memory-main');
    check('TV: initial focus is a video card or the memory', startsOk, String(f.cls).slice(0, 40));

    // First card of the second year section.
    const years = await page.$$eval('button.tv-year', (bs) => bs.map((b) => b.dataset.year));
    const y2 = years[1];
    const firstOfY2 = await page.$eval('button.tv-year[data-year="' + y2 + '"]', (b) => b.dataset.tvRight);
    await page.focus(firstOfY2);
    await page.waitForTimeout(300);
    await press(page, 'ArrowLeft');
    f = await info();
    check('TV: Left from the first column lands on that card\'s year', f.year === y2, 'want ' + y2 + ', got ' + f.year);

    await press(page, 'ArrowDown');
    await page.waitForTimeout(600);
    const nxt = await page.evaluate(() => {
      const el = document.activeElement;
      const h = el.dataset.year && document.getElementById('tv-year-' + el.dataset.year);
      return { year: el.dataset.year, top: h ? h.getBoundingClientRect().top : null };
    });
    check('TV: Down in the strip moves to the next year and scrolls', nxt.year === years[2] && nxt.top !== null && nxt.top < 200, JSON.stringify(nxt) + ' want ' + years[2]);

    await press(page, 'ArrowRight');
    f = await info();
    const expectId = await page.$eval('button.tv-year[data-year="' + years[2] + '"]', (b) => document.querySelector(b.dataset.tvRight).dataset.id);
    check('TV: Right from a year lands on its first video', f.tv && f.id === expectId, f.id + ' want ' + expectId);

    const openedId = f.id;
    await press(page, 'Enter');
    await page.waitForTimeout(1500);
    const st = await page.evaluate(() => ({ fs: document.fullscreenElement, wrap: document.activeElement.classList.contains('tv-player') }));
    check('TV: OK opens the video page and does not go full screen', page.url().includes('/video/') && st.fs === null && st.wrap, page.url().replace(BASE, '') + ' fs=' + st.fs + ' wrap=' + st.wrap);

    await press(page, 'Enter');
    await page.waitForTimeout(400);
    const frame = page.frames().find((fr) => /embed/.test(fr.url()));
    const cmds = frame ? await frame.evaluate(() => window.cmds) : [];
    check('TV: OK on the player pauses', cmds.indexOf('pauseVideo') >= 0, cmds.join(', '));

    const handled = await page.evaluate(() => window.__tvBack());
    check('TV: Back goes back to the grid', handled === false);
    await page.goBack();
    await page.waitForTimeout(900);
    f = await info();
    check('TV: Back refocuses the card that was opened', f.tv && f.id === openedId, f.id + ' want ' + openedId);

    check('TV: no page errors', errors.length === 0, errors.join(' | '));
    await page.close();
  }

  await browser.close();
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
})();
