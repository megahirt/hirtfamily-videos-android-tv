/*
 * tv-nav.js — injected by the Hirt Videos TV app into every page.
 * Lets a TV remote (D-pad) drive any normal website:
 *   arrows  = move between things you can click (spatial navigation)
 *   OK      = click / play-pause when a video is selected
 *   Back    = leave full screen, otherwise go back a page (handled by the app)
 * In a video: left/right = skip 10s, OK = play/pause.
 * It can also be added to the website itself with a <script> tag.
 */
(function () {
  if (window.__tvNavLoaded) return;
  window.__tvNavLoaded = true;

  // ---------- Look ----------
  var css = document.createElement('style');
  css.textContent = [
    '.tv-focusable:focus, a:focus, button:focus, video:focus, [tabindex]:focus {',
    '  outline: 5px solid #FFD54F !important; outline-offset: 4px !important;',
    '  box-shadow: 0 0 0 10px rgba(255,213,79,.35) !important;',
    '  transform: scale(1.04); transition: transform .12s ease; }',
    'video:focus { transform: none; }',
    'html { scroll-behavior: smooth; }',
    'body { cursor: none; }'
  ].join('\n');
  (document.head || document.documentElement).appendChild(css);

  // ---------- What counts as "clickable" ----------
  var BASE = 'a[href], button, input, select, textarea, video, summary, ' +
             '[role="button"], [role="link"], [role="tab"], [role="menuitem"], ' +
             '[onclick], [tabindex]:not([tabindex="-1"])';
  var MAYBE = 'div, li, figure, article, img, span, section, td, label, h2, h3';

  function visible(el) {
    if (!el.isConnected) return false;
    var r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8) return false;
    var cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && parseFloat(cs.opacity) > 0.05;
  }

  function candidates() {
    var list = Array.prototype.slice.call(document.querySelectorAll(BASE));
    // Picks up thumbnails/cards that are clickable via JavaScript (cursor: pointer)
    // but aren't links or buttons.
    var extra = document.querySelectorAll(MAYBE);
    for (var i = 0; i < extra.length; i++) {
      var el = extra[i];
      if (el.closest(BASE)) continue;
      if (getComputedStyle(el).cursor === 'pointer' &&
          !(el.parentElement && getComputedStyle(el.parentElement).cursor === 'pointer')) {
        if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '0');
        el.classList.add('tv-focusable');
        list.push(el);
      }
    }
    return list.filter(function (el) {
      return !el.disabled && visible(el);
    }).sort(function (a, b) {   // keep page order
      return a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
    });
  }

  // ---------- Moving focus ----------
  function center(r) { return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }

  function best(dir) {
    var cur = document.activeElement;
    if (!cur || cur === document.body || !visible(cur)) return firstVisible();
    var a = cur.getBoundingClientRect(), ac = center(a);
    var win = null, winScore = Infinity;
    candidates().forEach(function (el) {
      if (el === cur || cur.contains(el) || el.contains(cur)) return;
      var b = el.getBoundingClientRect(), bc = center(b);
      var dx = bc.x - ac.x, dy = bc.y - ac.y, main, cross;
      // Must actually be in that direction (edge-based, so rows/columns line up).
      if (dir === 'right') { if (b.left < a.right - 4 && bc.x <= ac.x + 4) return; main = dx; cross = dy; }
      if (dir === 'left')  { if (b.right > a.left + 4 && bc.x >= ac.x - 4) return; main = -dx; cross = dy; }
      if (dir === 'down')  { if (b.top < a.bottom - 4 && bc.y <= ac.y + 4) return; main = dy; cross = dx; }
      if (dir === 'up')    { if (b.bottom > a.top + 4 && bc.y >= ac.y - 4) return; main = -dy; cross = dx; }
      if (main <= 0) return;
      // Prefer things straight ahead; heavily penalise sideways drift.
      var score = main + Math.abs(cross) * 3;
      if (score < winScore) { winScore = score; win = el; }
    });
    return win;
  }

  function firstVisible() {
    var list = candidates();
    var inView = list.filter(function (el) {
      var r = el.getBoundingClientRect();
      return r.top >= 0 && r.top < innerHeight;
    });
    // Skip a header of tiny nav links if there's a bigger card on screen.
    var pick = inView.find(function (el) {
      var r = el.getBoundingClientRect(); return r.width > 120 && r.height > 80;
    });
    return pick || inView[0] || list[0] || null;
  }

  function focusEl(el) {
    if (!el) return false;
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' });
    return true;
  }

  // ---------- Video player ----------
  function activeVideo() {
    var fs = document.fullscreenElement || document.webkitFullscreenElement;
    if (fs) {
      if (fs.tagName === 'VIDEO') return fs;
      var v = fs.querySelector('video'); if (v) return v;
    }
    if (document.activeElement && document.activeElement.tagName === 'VIDEO') return document.activeElement;
    var vids = Array.prototype.slice.call(document.querySelectorAll('video'));
    return vids.find(function (v) { return !v.paused; }) || vids.find(visible) || null;
  }

  window.__tvPlayer = function (action, secs) {
    var v = activeVideo();
    if (!v) return false;
    if (action === 'toggle') { if (v.paused) v.play(); else v.pause(); }
    if (action === 'play') v.play();
    if (action === 'pause') v.pause();
    if (action === 'seek') {
      var t = v.currentTime + secs;
      v.currentTime = Math.max(0, Math.min(isFinite(v.duration) ? v.duration - 0.5 : t, t));
    }
    showToast(action === 'seek' ? (secs > 0 ? '⏩ +' : '⏪ ') + secs + 's'
                               : (v.paused ? '⏸' : '▶'));
    return true;
  };

  var toast;
  function showToast(text) {
    if (!toast) {
      toast = document.createElement('div');
      toast.style.cssText = 'position:fixed;top:40px;right:60px;z-index:2147483647;' +
        'background:rgba(0,0,0,.7);color:#fff;font:600 32px sans-serif;padding:12px 24px;' +
        'border-radius:12px;pointer-events:none;transition:opacity .3s;opacity:0';
      document.body.appendChild(toast);
    }
    toast.textContent = text;
    toast.style.opacity = '1';
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { toast.style.opacity = '0'; }, 900);
  }

  // ---------- Keys ----------
  var DIRS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

  document.addEventListener('keydown', function (e) {
    var el = document.activeElement;
    var tag = el && el.tagName;

    // Typing in a search box: let arrows move the cursor left/right.
    if ((tag === 'INPUT' || tag === 'TEXTAREA') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return;

    // A video is selected: left/right skip, OK toggles, up/down leave it.
    if (tag === 'VIDEO') {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault(); e.stopPropagation();
        window.__tvPlayer('seek', e.key === 'ArrowRight' ? 10 : -10); return;
      }
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault(); e.stopPropagation();
        window.__tvPlayer('toggle'); return;
      }
    }

    var dir = DIRS[e.key];
    if (dir) {
      e.preventDefault(); e.stopPropagation();
      if (!focusEl(best(dir))) {
        // Nothing further that way: just scroll the page.
        if (dir === 'down') scrollBy(0, innerHeight * 0.6);
        if (dir === 'up') scrollBy(0, -innerHeight * 0.6);
      }
      return;
    }

    if (e.key === 'Enter' && el && el !== document.body &&
        !/^(A|BUTTON|INPUT|SELECT|TEXTAREA|SUMMARY)$/.test(tag)) {
      // Cards/thumbnails that are only clickable via JavaScript.
      e.preventDefault();
      el.click();
    }
  }, true);

  // ---------- Back button (called by the app) ----------
  window.__tvBack = function () {
    var fs = document.fullscreenElement || document.webkitFullscreenElement;
    if (fs) { (document.exitFullscreen || document.webkitExitFullscreen).call(document); return true; }
    var dlg = document.querySelector('dialog[open]');
    if (dlg) { dlg.close(); return true; }
    return false; // app will go back a page or exit
  };

  // ---------- Keep something focused (also for pages that load content late) ----------
  window.__tvRefocus = function () {
    var el = document.activeElement;
    if (!el || el === document.body || !visible(el)) focusEl(firstVisible());
  };

  var pending;
  new MutationObserver(function () {
    clearTimeout(pending);
    pending = setTimeout(window.__tvRefocus, 250);
  }).observe(document.documentElement, { childList: true, subtree: true });

  // Single-page sites change "pages" without reloading.
  ['pushState', 'replaceState'].forEach(function (m) {
    var orig = history[m];
    history[m] = function () {
      var r = orig.apply(this, arguments);
      setTimeout(function () { document.activeElement && document.activeElement.blur(); window.__tvRefocus(); }, 300);
      return r;
    };
  });

  setTimeout(window.__tvRefocus, 300);
})();
