# Hirt Videos — Android TV app

A full-screen Android TV app that opens the family video site and makes it work with the TV remote.
The site's address is not in this repository: it is supplied at build time (see **Site URL** below).
It shows up on the TV home screen with a banner like any other app.

## What the remote does

| Button | On the video list | While a video is selected / full screen (laptop-style site) |
|---|---|---|
| Arrows | Move the yellow highlight between videos, links and buttons | Left/Right skip 10 s |
| OK (center) | Open the highlighted item | Play / pause |
| Play/Pause, FF, Rewind | Control the playing video | Same |
| Back | Go back a page; exits the app from the home page | Leave full screen |
| OK on the on-screen "Search by voice" button | Say what to look for; shows the results | n/a |

**Voice search.** On the TV home page, the "Search by voice" button opens Android's speech recognizer and shows the results for what you say. It only appears if the TV has a speech recognizer installed. On Android 10 and older the app listens itself (it asks for the microphone once), because Google's voice window can stay open there without returning the words. The remote's own mic button isn't used by the app; it opens Google Assistant instead.

All of this comes from `app/src/main/assets/tv-nav.js`, which the app injects into every page.
(The same file can also be added to the site with a `<script>` tag.)

**TV mode.** The app adds `HirtVideosTV` to its user agent. When the site sees it, it sets `data-tv` on `<html>` and shows a TV layout. The app then doesn't force full screen: the site plays the video, fills the screen after 5 seconds, shows the details on pause, and Back returns to the grid. The table above, with OK starting full screen and Back leaving it, is how the app works on the laptop-style site.

The site ([megahirt/yt-gallery](https://github.com/megahirt/yt-gallery)) plays videos in an embedded YouTube
player. `tv-nav.js` turns on YouTube's iframe API for it (`enablejsapi=1`) and sends it play, pause and seek
commands with `postMessage`. On the laptop-style site, pressing OK on a video's thumbnail starts it full screen; Back leaves full screen,
and the app also leaves full screen when the video ends.

## Site URL

The app needs the site's address when it is built. It is read from, in order:

1. the `SITE_URL` environment variable. On GitHub this is the **`SITE_URL` repository secret**
   (Settings → Secrets and variables → Actions → New repository secret);
2. a Gradle property: `gradle assembleRelease -PsiteUrl=https://...`;
3. a line `siteUrl=https://...` in `local.properties` (git-ignored; Android Studio creates this file).

The build stops with an error if none is set. Links to the site's host and its sibling subdomains stay
inside the app; any other link opens outside it.

## Build the APK

**Option 1: Android Studio**: add `siteUrl=...` to `local.properties`, then File → Open this folder, wait for Gradle sync, then
Build → Build App Bundle(s) / APK(s) → Build APK(s). The APK is in `app/build/outputs/apk/`.

**Option 2: GitHub, no Android Studio needed**: push this folder to a GitHub repo. The included
workflow (`.github/workflows/build.yml`) builds it automatically, using the `SITE_URL` secret. Download the APK from the
run's **Artifacts** on the Actions tab.

The APK is signed with a debug key, so it can be sideloaded as-is.

## Testing

**Automated (every push).** The `nav-test` job in `.github/workflows/build.yml` builds the real gallery with its
sample library, opens it in headless Chromium at two TV screen sizes, injects `tv-nav.js` and presses remote keys.
It checks focus movement, the sidebar, the search box, opening a video, full screen, play/pause/seek commands to
the player, and Back. YouTube is replaced by a stand-in, so it doesn't test the real YouTube player or Android's
WebView. To run it yourself:

```
git clone https://github.com/megahirt/yt-gallery
(cd yt-gallery/gallery && npm ci && npm run sample-data && VITE_VIDEOS_PATH=sample/videos.json npx vite build && npx vite preview --port 4173 &)
(cd tests && npm install && npx playwright install chromium)
node tests/tv-nav.test.js app/src/main/assets/tv-nav.js http://localhost:4173
```

**On an Android TV emulator (Mac, Windows or Linux).** This is the real test of the app itself.

1. Install [Android Studio](https://developer.android.com/studio).
2. Tools → Device Manager → Create Virtual Device → **TV** → *Television (1080p)* → a recent system image
   (API 34, "Android TV" with Google APIs; on an Apple-silicon Mac pick the arm64 image).
3. Start it, then drag the APK (from the Actions run's **Artifacts**) onto the emulator window to install it.
4. The keyboard arrows and Enter act as the D-pad; Esc is Back. The emulator's **⋯ (Extended controls) →
   Directional pad** has Back, Home and the media keys.

## Install on the TV

1. On the TV: Settings → Device Preferences → About → click **Build** 7 times to enable Developer options,
   then turn on **USB debugging** / **Network debugging** in Developer options.
2. From your computer on the same Wi-Fi: `adb connect <TV-IP>` then `adb install -r app-release.apk`.
   *Or* use the "Send Files to TV" app, then open the APK with a file manager (allow "unknown sources" for it).
3. "Hirt Videos" appears in the TV's apps row. You can move it to Favorites.

## Customize

- Site URL: see **Site URL** above
- App name: `app/src/main/res/values/strings.xml`
- Home-screen banner and app icon: `app/src/main/res/drawable-xhdpi/` and `drawable-xxxhdpi/` (`banner.png` is 320×180 dp, `icon.png` is 108 dp)
- Focus highlight color, skip length, etc.: top of `tv-nav.js`
- The app adds `HirtVideosTV/1.0` to its user agent, so the site can detect the TV and switch to larger
  thumbnails or fonts if you want.
