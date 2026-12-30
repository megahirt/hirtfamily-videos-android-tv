/*
 * tv-nav.js — injected by the Hirt Videos TV app into every page.
 * Lets a TV remote (D-pad) drive the video site:
 *   arrows  = move between things you can click (spatial navigation)
 *   OK      = click; on the player, play/pause
 *   Back    = leave full screen, close the sidebar, otherwise go back a page
 * On the player: left/right = skip 10 s, OK = play/pause.
 *
 * Videos play in an embedded YouTube player (a cross-origin iframe), which
 * page scripts can't reach directly. The script turns on YouTube's iframe
 * API for those players and drives them with postMessage.
 *
 * It can also be added to the website itself with a <script> tag.
 */
(function () {
  if (window.__tvNavLoaded) return;
  window.__tvNavLoaded = true;

  // ---------- Look ----------
  var css = document.createElement('style');
  css.textContent = [
    'a:focus, button:focus, input:focus, video:focus, [tabindex]:focus {',
    '  outline: 5px solid #FFD54F !important; outline-offset: 4px !important;',
    '  box-shadow: 0 0 0 10px rgba(255,213,79,.35) !important;',
    '  transform: scale(1.04); transition: transform .12s ease; }',
    'video:focus, .tv-player:focus { transform: none; }',
    'html { scroll-behavior: smooth; }',
    'body { cursor: none; }'
  ].join('\n');
  (document.head || document.documentElement).appendChild(css);

  // ---------- What counts as "clickable" ----------
  // The site marks everything clickable properly (links, buttons, and
  // role="button" tabindex="0" on video cards), so no guessing is needed.
  var FOCUSABLE = 'a[href], button, input, select, textarea, video, summary, ' +
                  '[role="button"], [role="link"], [role="tab"], [role="menuitem"], ' +
                  '[tabindex]:not([tabindex="-1"])';

  function visible(el) {
    if (!el || !el.isConnected) return false;
    var r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8) return false;
    // Off-canvas, e.g. the sidebar slid out to the left on narrower screens.
    if (r.right <= 0 || r.left >= innerWidth) return false;
    var cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && parseFloat(cs.opacity) > 0.05;
  }

  function candidates() {
    return Array.prototype.filter.call(document.querySelectorAll(FOCUSABLE), function (el) {
      return !el.disabled && visible(el);
    });   // querySelectorAll already returns page order
  }

  function isPlayer(el) {
    return !!el && (el.tagName === 'VIDEO' || el.classList.contains('tv-player'));
  }

  // ---------- Moving focus ----------
  function center(r) { return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }

  // The TV-mode gallery sets data-tv-<direction>="<css selector>" on things
  // whose neighbour spatial navigation would get wrong (a card's year, a
  // year's first card). It wins when it matches something visible.
  function override(cur, dir) {
    var sel = cur.getAttribute('data-tv-' + dir);
    if (!sel) return null;
    try {
      var el = document.querySelector(sel);
      return el && visible(el) ? el : null;
    } catch (_) { return null; }
  }

  function tvMode() { return document.documentElement.hasAttribute('data-tv'); }

  function best(dir) {
    var cur = document.activeElement;
    if (!cur || cur === document.body || !visible(cur)) return firstVisible();
    var forced = override(cur, dir);
    if (forced) return forced;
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
    var player = list.find(isPlayer);
    if (player) return player;
    var inView = list.filter(function (el) {
      var r = el.getBoundingClientRect();
      return r.top >= 0 && r.top < innerHeight;
    });
    // Skip the top bar's small buttons if there's a bigger card on screen.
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

  // The gallery scrolls inside a panel, not the window.
  function scroller(el) {
    for (var p = el; p && p !== document.body; p = p.parentElement) {
      var oy = getComputedStyle(p).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight) return p;
    }
    return document.querySelector('.main-content') || document.scrollingElement;
  }

  // ---------- YouTube players ----------
  var YT_FRAME = 'iframe[src*="youtube.com/embed/"], iframe[src*="youtube-nocookie.com/embed/"]';
  var yt = { state: -1, time: 0, at: 0, duration: 0 };
  var lastEnter = 0;

  function ytPost(frame, msg) {
    if (frame && frame.contentWindow) {
      msg.id = 'tv'; msg.channel = 'widget';
      frame.contentWindow.postMessage(JSON.stringify(msg), '*');
    }
  }
  function ytCommand(frame, func, args) { ytPost(frame, { event: 'command', func: func, args: args || [] }); }

  // Called whenever the page changes. Sets up any new YouTube player.
  function setUpYouTube() {
    var frames = document.querySelectorAll(YT_FRAME);
    for (var i = 0; i < frames.length; i++) {
      var f = frames[i];
      if (f.__tv) continue;
      f.__tv = true;
      yt = { state: -1, time: 0, at: 0, duration: 0 };

      // The player only takes commands with enablejsapi=1. Setting it right
      // after the iframe appears just restarts a load that has barely begun.
      var src = f.getAttribute('src');
      if (!/[?&]enablejsapi=1/.test(src)) {
        f.src = src + (src.indexOf('?') < 0 ? '?' : '&') +
                'enablejsapi=1&origin=' + encodeURIComponent(location.origin);
      }
      f.addEventListener('load', listenTo.bind(null, f));

      // The remote talks to the wrapper; focus inside the iframe would send
      // the keys to YouTube's page instead of this script.
      f.setAttribute('tabindex', '-1');
      var wrap = f.parentElement;
      wrap.classList.add('tv-player');
      if (!wrap.hasAttribute('tabindex')) wrap.setAttribute('tabindex', '0');
      focusEl(wrap);

      // Pressing OK on the thumbnail starts the player: go straight to full
      // screen while that key press still counts as a user action.
      if (!tvMode() && Date.now() - lastEnter < 4000 && f.requestFullscreen) {
        f.requestFullscreen().catch(function () {});
      }
    }
  }

  // Ask the player to report its state and time; retry until it's ready.
  function listenTo(frame) {
    var tries = 0, heardAt = yt.at;
    (function ask() {
      ytPost(frame, { event: 'listening' });
      if (++tries < 20 && yt.at === heardAt) setTimeout(ask, 500);
    })();
  }

  window.addEventListener('message', function (e) {
    if (!/(^|\.)youtube(-nocookie)?\.com$/.test(hostOf(e.origin))) return;
    var d;
    try { d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch (_) { return; }
    if (!d) return;
    var info = d.info;
    if (d.event === 'onStateChange' && typeof info === 'number') info = { playerState: info };
    if (!info || typeof info !== 'object') return;
    if (typeof info.currentTime === 'number') { yt.time = info.currentTime; yt.at = Date.now(); }
    if (typeof info.duration === 'number' && info.duration > 0) yt.duration = info.duration;
    if (typeof info.playerState === 'number') {
      yt.state = info.playerState;
      if (!yt.at) yt.at = Date.now();
      // Leave full screen when the video ends.
      if (yt.state === 0 && !tvMode() && fullscreenEl()) exitFullscreen();
    }
  });

  function hostOf(url) { try { return new URL(url).hostname; } catch (_) { return ''; } }

  function ytNow() {
    var t = yt.time;
    if (yt.state === 1 && yt.at) t += (Date.now() - yt.at) / 1000;
    return t;
  }

  function activeYouTube() {
    var fs = fullscreenEl();
    if (fs && fs.matches && fs.matches(YT_FRAME)) return fs;
    var frames = Array.prototype.slice.call(document.querySelectorAll(YT_FRAME));
    return frames.find(visible) || frames[0] || null;
  }

  // ---------- Players (YouTube or plain <video>) ----------
  function fullscreenEl() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function exitFullscreen() {
    var fn = document.exitFullscreen || document.webkitExitFullscreen;
    if (fn) { var p = fn.call(document); if (p && p.catch) p.catch(function () {}); }
  }

  function activeVideo() {
    var fs = fullscreenEl();
    if (fs) {
      if (fs.tagName === 'VIDEO') return fs;
      var v = fs.querySelector && fs.querySelector('video'); if (v) return v;
    }
    if (document.activeElement && document.activeElement.tagName === 'VIDEO') return document.activeElement;
    var vids = Array.prototype.slice.call(document.querySelectorAll('video'));
    return vids.find(function (v) { return !v.paused; }) || vids.find(visible) || null;
  }

  window.__tvPlayer = function (action, secs) {
    var v = activeVideo();
    if (v) {
      if (action === 'toggle') { if (v.paused) v.play(); else v.pause(); }
      if (action === 'play') v.play();
      if (action === 'pause') v.pause();
      if (action === 'seek') {
        var t = v.currentTime + secs;
        v.currentTime = Math.max(0, Math.min(isFinite(v.duration) ? v.duration - 0.5 : t, t));
      }
      showToast(action === 'seek' ? seekLabel(secs) : (v.paused ? '⏸' : '▶'));
      return true;
    }
    var f = activeYouTube();
    if (!f) return false;
    var playing = yt.state === 1 || yt.state === 3;   // playing or buffering
    if (action === 'toggle') action = playing ? 'pause' : 'play';
    if (action === 'play') { ytCommand(f, 'playVideo'); showToast('▶'); }
    if (action === 'pause') { ytCommand(f, 'pauseVideo'); showToast('⏸'); }
    if (action === 'seek') {
      var to = Math.max(0, ytNow() + secs);
      if (yt.duration) to = Math.min(to, yt.duration - 0.5);
      ytCommand(f, 'seekTo', [to, true]);
      yt.time = to; yt.at = Date.now();
      showToast(seekLabel(secs));
    }
    return true;
  };

  function seekLabel(secs) { return (secs > 0 ? '⏩ +' : '⏪ ') + secs + 's'; }

  // Shown on the page. While a YouTube video is full screen the toast isn't
  // visible, since only the player is on screen.
  var toast;
  function showToast(text) {
    if (!toast || !toast.isConnected) {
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
    if (e.key === 'Enter') lastEnter = Date.now();

    // Typing in the search box: let arrows move the cursor left/right.
    if ((tag === 'INPUT' || tag === 'TEXTAREA') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return;

    // On the player: left/right skip, OK toggles, up/down leave it.
    if (isPlayer(el)) {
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
        // Nothing further that way: just scroll.
        var s = scroller(el && el !== document.body ? el : document.body);
        if (dir === 'down') s.scrollBy(0, innerHeight * 0.6);
        if (dir === 'up') s.scrollBy(0, -innerHeight * 0.6);
      }
      return;
    }

    if (e.key === 'Enter' && el && el !== document.body &&
        !/^(A|BUTTON|INPUT|SELECT|TEXTAREA|SUMMARY)$/.test(tag)) {
      // Video cards are divs with role="button". They handle Enter
      // themselves too; stop that so the card doesn't navigate twice.
      e.preventDefault(); e.stopPropagation();
      el.click();
    }
  }, true);

  // Going full screen drops focus to the page body, and nothing changes on
  // the page when it ends. Put focus back on the player once it's over.
  ['fullscreenchange', 'webkitfullscreenchange'].forEach(function (ev) {
    document.addEventListener(ev, function () {
      if (fullscreenEl()) return;
      setTimeout(function () {
        var player = document.querySelector('.tv-player');
        if (player && visible(player)) focusEl(player); else window.__tvRefocus();
      }, 100);
    });
  });

  // If focus slips into the YouTube iframe, pull it back to the player
  // wrapper so the remote keeps working.
  window.addEventListener('blur', function () {
    setTimeout(function () {
      var el = document.activeElement;
      if (el && el.tagName === 'IFRAME' && el.parentElement && el.parentElement.classList.contains('tv-player')) {
        el.parentElement.focus({ preventScroll: true });
      }
    }, 0);
  });

  // ---------- Back button (called by the app) ----------
  window.__tvBack = function () {
    if (fullscreenEl()) { exitFullscreen(); return true; }
    var dlg = document.querySelector('dialog[open]');
    if (dlg) { dlg.close(); return true; }
    // The gallery's sidebar, when open as an overlay, has a backdrop that closes it.
    var backdrop = document.querySelector('div.fixed.inset-0[role="presentation"]');
    if (backdrop && visible(backdrop)) { backdrop.click(); setTimeout(window.__tvRefocus, 300); return true; }
    return false; // the app goes back a page or exits
  };

  // ---------- Keep something focused (also for content that loads late) ----------
  window.__tvRefocus = function () {
    var el = document.activeElement;
    if (!el || el === document.body || !visible(el)) focusEl(firstVisible());
  };

  var pending;
  new MutationObserver(function () {
    setUpYouTube();
    clearTimeout(pending);
    pending = setTimeout(window.__tvRefocus, 250);
  }).observe(document.documentElement, { childList: true, subtree: true });

  // ---------- Page changes in the single-page site ----------
  // Remember which item was focused on each page, so Back returns to it.
  var focusMemory = {};
  function pageKey() { return location.pathname + location.search; }
  function remember() {
    var i = candidates().indexOf(document.activeElement);
    if (i >= 0) focusMemory[pageKey()] = i;
  }

  // Only pushState is a new page. The gallery calls replaceState on every
  // keystroke in the search box and every filter change, and moving focus
  // then would pull it out of the search box.
  var origPush = history.pushState;
  history.pushState = function () {
    remember();
    var r = origPush.apply(this, arguments);
    setTimeout(function () {
      if (document.activeElement) document.activeElement.blur();
      window.__tvRefocus();
    }, 300);
    return r;
  };

  window.addEventListener('popstate', function () {
    setTimeout(function () {
      var i = focusMemory[pageKey()], list = candidates();
      if (i !== undefined && list[i]) focusEl(list[i]);
      else { if (document.activeElement) document.activeElement.blur(); window.__tvRefocus(); }
    }, 300);
  });

  setUpYouTube();
  setTimeout(window.__tvRefocus, 300);
})();
