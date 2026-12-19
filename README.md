# Drop

Drop is a small app for quitting one habit at a time. A tree grows with your
streak. If you slip, you hold one button for three seconds, the streak resets
to day 0, and your best streak and history are kept.

It is a static web app (plain HTML, CSS and JavaScript, no build step, no
dependencies, no server). It runs fullscreen from the iPhone Home Screen and
works offline.

Drop is not medical advice. If you are struggling, talk to someone you trust
or a professional.

## Install on iPhone

1. Open the GitHub Pages URL in Safari:
   `https://<your-username>.github.io/addiction-quitter/`
2. Tap Share.
3. Tap Add to Home Screen, then Add.
4. Open Drop from the Home Screen. It now runs fullscreen and offline.

It has to be Safari for step 1. The Home Screen copy keeps its own data,
separate from the Safari tab, so set up your tracker after installing.

## Your data

Everything is stored on your phone only, in the browser's local storage for
this app. There are no accounts, no analytics and no network requests after
the app has loaded. Anyone you share the link with gets their own private,
separate data on their own device.

Because the data lives only on the phone, back it up now and then:

- Settings > Export saves a JSON backup file (to Files, iCloud Drive, etc).
- Settings > Import reads a backup file, checks it is valid, and restores it.
  Importing replaces what is currently on the device.

Deleting the app from the Home Screen, or clearing Safari website data,
deletes the data. Export first.

## Host it on GitHub Pages

1. Push this repository to GitHub (the repository must be public for free
   Pages hosting; the code is public, your data is not in it).
2. On GitHub: Settings > Pages.
3. Source: Deploy from a branch.
4. Branch: `main`, folder: `/ (root)`. Save.
5. After a minute the site is live at
   `https://<your-username>.github.io/addiction-quitter/`.

The empty `.nojekyll` file tells GitHub Pages to serve the files as they are.
All paths in the app are relative, so it works under any repository name.

## Updates

Push to `main`. GitHub Pages redeploys in about a minute.

The app always starts from its offline copy. Each time it is opened it checks
for a newer release in the background and downloads all of it; the new
release is used the next time the app is opened. So an update shows up the
second time you open the app after a deploy (close it fully and open it
again). A release is only adopted once every file has arrived, so a bad
connection can never leave the app half updated. Your data is not touched by
updates.

When you add, rename or remove a file the app loads, update the `SHELL` list
in `sw.js` to match. If a release ever needs to throw away every cache, bump
the `CACHE` constant at the top of `sw.js` (for example `drop-v2` to
`drop-v3`).

## Local development

```
python3 -m http.server 8000
```

Then open `http://localhost:8000/`. Any static file server works. The app
must be served over http(s); opening `index.html` from disk will not work
because it uses ES modules and a service worker.

While developing, the service worker serves the previous copy on the first
reload after an edit. Reload twice, or unregister it in the browser dev tools
(Application > Service Workers).

Tests (Node 22; the browser tests need Playwright with Chromium):

```
node --test tests/store.test.mjs   # state, clock, import/export rules
node tests/e2e.mjs                 # every flow in an iPhone-sized browser
node tests/sw-update.mjs           # offline cache and all-or-nothing updates
```

For testing time-dependent behaviour, the app's clock can be shifted from the
console: `localStorage.setItem('drop.debugOffsetMs', String(3 * 86400000))`
moves it three days ahead. Remove the key to go back to real time.

Regenerate the PNG icons after editing `icons/icon.svg` (needs Node and
Playwright):

```
node tests/make-icons.mjs
```

## Project structure

```
index.html             app shell and markup
css/styles.css         all styles (dark only)
js/app.js              UI wiring (may import js/ui/*.js)
js/store.js            state, localStorage, clock, export/import
js/data.js             presets, milestones, health timelines, UI text
js/tree.js             the procedurally drawn tree
js/fx.js               particles, haptics, easing and number animation
sw.js                  service worker (offline cache, whole-release updates)
manifest.webmanifest   install metadata
icons/                 app icons (icon.svg is the source)
tests/                 node tests, Playwright scripts, fx-demo.html
.nojekyll              serve files as-is on GitHub Pages
```
