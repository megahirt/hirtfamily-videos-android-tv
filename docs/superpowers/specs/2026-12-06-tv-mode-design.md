# TV mode for the family video site — design

Date: 2026-12-06
Repos: `megahirt/yt-gallery` (the website, most of the work) and `megahirt/hirtfamily-videos-android-tv` (the TV app).

## Why

The Hirt Videos TV app opens the family video site full screen on a Sony Bravia (Google TV) and makes it work with the remote (`tv-nav.js`). It works, but the site was built for a laptop: a sidebar, sort menu, grid-size toggle, typed search, and on the video page a Back link, Copy link, Watch on YouTube, previous/next, collection and tag chips, and a "More from…" grid. With a remote every one of those is another stop for the highlight. The family mostly scrolls the grid and picks by thumbnail, and wants voice search as an option, like the YouTube TV app.

Goal: when the site runs in the TV app it looks and behaves like a TV app — few things to click, the video front and centre — while laptop visitors see no change.

## Goals

- A TV home screen: big thumbnail grid by year, a thin year strip on the left for jumping between years, and a "Search by voice" button.
- A TV video page: player and details only. Opening a video plays it; after 5 s it fills the screen; pausing shows the details; playing again fills the screen after 5 s; when it ends it stays on the page.
- Voice search from the remote, through the TV app.
- TV mode can be turned on in a laptop browser for checking and automated tests.

## Non-goals

- No change to the laptop/phone site.
- No sorting, collections, grid sizes, people/places, site switcher or typed search on TV.
- No "play next" / autoplay of the following video.
- No Google TV system-wide search integration (the app showing up in the TV's own search).
- No change to how the site is fetched, built or deployed.

## Anti-goals (would make it a failure even if it works)

- The laptop site changes or gets slower for laptop visitors.
- More things to click on TV than today, or the highlight landing somewhere invisible / getting stuck.
- The TV app silently breaking because it depends on the site's exact markup.
- Video that won't start, won't pause, or leaves the screen black.

## Constraints found in the code

- **The site already gets a TV marker.** `MainActivity.java` appends ` HirtVideosTV/1.0` to the WebView user agent. The site does not use it yet.
- **`tv-nav.js` owns the remote.** It listens for keys in the capture phase on `document` and calls `preventDefault` + `stopPropagation` for arrows and Enter. Page code never sees arrow keys, so the site cannot customise arrow behaviour with its own key handlers; it can react to focus changes, and `tv-nav.js` can be taught small hooks.
- **`tv-nav.js` currently forces real full screen** (`requestFullscreen`) when a YouTube iframe appears within 4 s of pressing OK, and leaves full screen when the video ends. That fights the new 5-second behaviour and must be switched off in TV mode.
- **Real full screen needs a user gesture.** `requestFullscreen()` from a 5-second timer is not reliably allowed (user activation expires). The app's WebView is already full screen, so "full screen" in TV mode is done by the page: the player is expanded with CSS to cover the whole window. No fullscreen API, no Android custom view.
- **Autoplay:** the app sets `setMediaPlaybackRequiresUserGesture(false)`, so `autoplay=1` plays with sound in the app. In a laptop browser with `?tv=1` the browser may block autoplay; acceptable for testing.
- **Back:** the app asks `window.__tvBack()` first, then goes back in WebView history, then exits. On the video page Back must go back to the grid even while the player fills the screen.
- **Releases:** `yt-gallery` only goes live when a `v*` tag is pushed (deploy builds the newest tag). The TV app ships as a sideloaded APK built by its GitHub workflow.
- **Several sites on one domain** (`/`, `/work/`, `/other/`). TV mode is site-independent; internal links must keep using `base`.
- Android WebView does not support the Web Speech API, so voice must be done by the app.

## Approaches considered

1. **TV mode inside the website, switched on automatically (chosen).** The site detects `HirtVideosTV` in the user agent (or `?tv=1`) and renders TV versions of the home and video pages. One set of routes; laptop unchanged; `tv-nav.js` keeps doing focus and keys with small changes.
2. **A separate `/tv` section of the site.** App opens `/tv`, own routes `/tv` and `/tv/video/…`. Clear separation, but two sets of routes to keep in step and links must know which section they're in.
3. **App-only: `tv-nav.js` hides and restyles the laptop page.** No site change, but tied to the site's exact markup and breaks quietly when it changes; timing logic fights the page. Ruled out.

Picked: **1**, because it is one set of pages, needs no URL juggling, and builds on the marker the app already sends.

## Design

### Turning TV mode on

- `src/lib/tv.ts` exports `isTV`, true when `navigator.userAgent` contains `HirtVideosTV`, or `?tv=1` is in the URL, or `sessionStorage.tv === '1'` (set when `?tv=1` is seen so it survives navigation). `?tv=0` clears it.
- When TV mode is on, the root layout sets `data-tv` on `<html>`. `tv-nav.js` and CSS key off that attribute.
- `+page.svelte` and `video/[id]/+page.svelte` render a TV component (`TvHome.svelte`, `TvVideo.svelte`) when `isTV`, otherwise today's markup unchanged. TV components live in `src/lib/components/tv/`.

### TV home screen

```
┌──────────────────────────────────────────────────────────────┐
│ Hirt Videos                                [🎤 Search by voice] │
│ ┌────┐ 2026                                                    │
│ │2026│ [thumb][thumb][thumb][thumb]                            │
│ │2025│ [thumb][thumb][thumb][thumb]                            │
│ │2024│ 2025                                                    │
│ │ …  │ [thumb][thumb][thumb][thumb]                            │
│ └────┘                                                         │
└──────────────────────────────────────────────────────────────┘
```

- Top bar: site name; "Search by voice" button (shown only when the app offers voice — see below).
- Year strip: a thin vertical list of every year that has videos, newest first, one button each. The year whose section is currently at the top of the grid is shown as current.
- Grid: videos grouped by year (same grouping as today's default sort, "video date", newest first), 4 big thumbnails per row with title and date under each, duration badge kept. The "memory" hero (`MemorySlot`) is not shown.
- Remote:
  - Arrows move around the grid as today.
  - Left from the first column moves into the year strip **on that video's own year** (*design call*: spatial navigation alone would pick whichever year button is level with the card on screen, which could be a different year and scroll the grid away). Each first-column card gets `data-tv-left` pointing at its year's button.
  - Up/down in the strip moves between years; the grid scrolls so that year's heading is at the top as the highlight moves (react to `focus` on the year button). Arriving from the grid via Left lands on the year already on screen, so that scroll is a no-op.
  - Right from a year goes to the first video of that year. Needs a small hook in `tv-nav.js`: an element with `data-tv-right="<css selector>"` sends Right to that element instead of the spatial pick.
  - OK on a video opens its page.
  - Back on the home screen exits the app (unchanged), except when a search is active (see below).
- Loading / error / empty states: same messages as today, larger.

### TV video page

```
┌──────────────────────────────────────────────────────────────┐
│ ┌──────────────────────────────┐  Christmas morning           │
│ │                              │  Filmed December 25, 2026 · 4:12 │
│ │         ▶ player             │  Opening presents at…       │
│ │                              │  Christmas · Family          │
│ └──────────────────────────────┘                              │
└──────────────────────────────────────────────────────────────┘
```

- Player on the left (about 60% of the width), details on the right: title, filmed/uploaded date, duration, description (clamped to fit the screen), collection names and tags as plain text.
- The player is the only focusable element. No Back link, Copy link, Watch on YouTube, previous/next, chips or "More from…".
- Behaviour:
  1. The page opens with the YouTube embed already loaded and `autoplay=1` (no thumbnail-then-click step).
  2. When the player reports **playing**, start a 5-second timer. When it fires and the video is still playing, the player **expands** to cover the whole window (CSS: fixed, inset 0, black background, details hidden).
  3. When the player reports **paused**, cancel the timer and **collapse** to the side-by-side layout with details.
  4. Play again → back to step 2.
  5. When the video **ends**, collapse and stay on the page showing details. OK starts it again from the beginning.
  6. **Back** at any time returns to the grid, with the highlight on the video you came from (existing focus memory in `tv-nav.js`).
  7. Buffering does not count as paused (doesn't collapse).
- Player state: in TV mode the embed URL includes `enablejsapi=1&origin=…`; the page listens to the YouTube iframe API state messages (the same `postMessage` protocol `tv-nav.js` already uses) to know playing / paused / ended. `tv-nav.js` keeps sending play/pause/seek commands from the remote. (Builder may instead use the official IFrame API script; the requirement is that the page and `tv-nav.js` agree on state.)
- Remote while on the video page: OK / Play-Pause toggles; Left/Right skip 10 s; FF/Rewind skip 30 s (unchanged from today).

### Voice search

- **App:** `MainActivity` adds a JavaScript interface `HirtTV` with `voiceSearch()`. It is added only if a speech recognizer exists on the device (`RecognizerIntent.ACTION_RECOGNIZE_SPEECH` resolves). `voiceSearch()` launches the recognizer; on a result it calls `window.__tvVoiceResult(text)` in the page; on cancel it does nothing.
- **Site:** the "Search by voice" button is shown only when `window.HirtTV?.voiceSearch` exists. Pressing it calls `HirtTV.voiceSearch()`. `__tvVoiceResult(text)` navigates (pushState) to the home page with `?q=<text>`, so Back clears the search.
- With a search active, the home screen shows "Results for “beach”" under the top bar, the grid shows only matching videos. **Matching is per word** (decided by Chris): the spoken phrase is lowercased and split into words, common filler words ("a", "an", "the", "at", "in", "on", "of", "and", "to", "for", "with", "from", "my", "our") are dropped, and a video matches when every remaining word appears somewhere in its title, description, tags or collection names (e.g. "christmas at grandma's" matches a video titled "Grandma's" in the "Christmas" collection). If every word is a filler word, use the whole phrase. The laptop's typed search keeps today's whole-phrase matching, and the year strip lists only years with results. No results → "No videos found for “beach”".
- The remote's own mic / Assistant button is not used: on Google TV it normally opens Google Assistant for the whole TV.

### Changes to `tv-nav.js` (TV app)

- When `<html data-tv>` is present: don't call `requestFullscreen` when a player appears, and don't exit full screen on end (the page handles expand/collapse).
- Support `data-tv-right="<selector>"` (and, for symmetry, `data-tv-left/up/down`) to override the spatial pick.
- `__tvBack`: unchanged logic; the page's CSS expand is not real full screen, so Back falls through to WebView history → grid, as intended.
- Keep working on the laptop site exactly as today when `data-tv` is absent (older site versions, other sites).

## Rollout order

1. Merge TV mode into `yt-gallery` `main` without tagging (*design call*). Nothing goes live: the deploy only builds `v*` tags. This is needed because the TV repo's `nav-test` CI job builds the gallery from its default branch, and the new `?tv=1` tests need TV mode there.
2. Ship the `tv-nav.js` changes + voice in a new APK; they are harmless against the live site (no `data-tv`, voice button not shown).
3. Then tag a `yt-gallery` release, which puts TV mode live.

If the site goes first with the old app, the old `tv-nav.js` would force real full screen right after opening a video, so the 5-second behaviour would not happen until the APK is updated.

## Testing

- `yt-gallery`: Playwright e2e for TV mode via `?tv=1`: home shows year strip + grid and none of the laptop controls; video page shows no laptop buttons; laptop mode unchanged (existing tests keep passing). Expand/collapse logic tested with a stand-in YouTube player like the one in this repo's `tests/tv-nav.test.js`.
- TV app repo: extend `tests/tv-nav.test.js` to run against the gallery with `?tv=1`: year strip navigation and `data-tv-right`, no forced full screen, play → expand after 5 s, pause → collapse, Back → grid.
- On the Bravia: voice search end to end, autoplay with sound, expand/collapse timing, Back.

## Left to the builder

- Exact sizes, spacing, fonts for TV (keep the site's colours and fonts; readable at 3 m).
- How the year strip shows the current year while scrolling (e.g. IntersectionObserver).
- Whether to use raw `postMessage` or the official IFrame API script for player state.
- Description clamping and how long titles wrap.
