# Hirt Videos — Android TV app

A full-screen Android TV app that opens the family video site and makes it work with the TV remote.
The site's address is not in this repository: it is supplied at build time (see **Site URL** below).
It shows up on the TV home screen with a banner like any other app.

## What the remote does

| Button | On the video list | While a video is selected / full screen |
|---|---|---|
| Arrows | Move the yellow highlight between videos, links and buttons | Left/Right skip 10 s |
| OK (center) | Open the highlighted item | Play / pause |
| Play/Pause, FF, Rewind | Control the playing video | Same |
| Back | Go back a page; exits the app from the home page | Leave full screen |

All of this comes from `app/src/main/assets/tv-nav.js`, which the app injects into every page, so the website
doesn't need any changes. (The same file can also be added to the site with a `<script>` tag.)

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

## Install on the TV

1. On the TV: Settings → Device Preferences → About → click **Build** 7 times to enable Developer options,
   then turn on **USB debugging** / **Network debugging** in Developer options.
2. From your computer on the same Wi-Fi: `adb connect <TV-IP>` then `adb install -r app-release.apk`.
   *Or* use the "Send Files to TV" app, then open the APK with a file manager (allow "unknown sources" for it).
3. "Hirt Videos" appears in the TV's apps row. You can move it to Favorites.

## Customize

- Site URL: see **Site URL** above
- App name: `app/src/main/res/values/strings.xml`
- Home-screen banner: `app/src/main/res/drawable/banner.xml` (or drop in a 320×180 `drawable-xhdpi/banner.png`)
- Focus highlight color, skip length, etc.: top of `tv-nav.js`
- The app adds `HirtVideosTV/1.0` to its user agent, so the site can detect the TV and switch to larger
  thumbnails or fonts if you want.
