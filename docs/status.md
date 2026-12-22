# Service status: the status page and the in-app notice

**What it is.** A way for the owner to tell people about an incident or planned work without a release:

- `www/status.html`, a public page: "Everything is running normally", or the owner's notice. English, German and
  Welsh (`?lang=en|de|cy`, else the language chosen in the app on that device, else the browser's). Readable at
  320 px, in light and dark, with a strict Content-Security-Policy; it reads without JavaScript too (in English).
- With the `statusBanner` flag on, the same notice as a dismissible banner at the top of the app, between the top bar
  and the screen (`www/js/app/features/status/index.js`): "Service notice", the message, "More on the status page"
  and "Dismiss". Dismissing hides that notice on that device; a new or changed notice shows again.

Both read one setting, `statusText` in `www/config.js`. Plain text only: anything that looks like markup is shown as
text.

## Posting a notice (Ross)

1. Edit `www/config.js`:

   ```js
   statusText: "The AI helper is resting today while we fix a problem. Everything else works as normal.",
   ```

   or one per language (a language with none shows the English, marked as English for screen readers):

   ```js
   statusText: { en: "Planned work tonight, 10pm to 11pm: sign-in may be slow.", de: "…", cy: "…" },
   ```

2. For the banner in the app as well, set `statusBanner: true` under `flags` (it ships `false`).
3. Commit and push to `main`. The site deploy takes a few minutes. `config.js` is never kept stale by the host
   (`deploy/cloudflare/_headers` sends it with `no-cache`); people see the notice on their next page load.
4. When it is over: set `statusText: ""` (and `statusBanner` back to `false` if you like) and push again.

To switch the banner off without a release, the remote switches (`www/flags.json`, `docs/release.md`) can set
`statusBanner: false`. They can never switch it on (`core/remote-flags.js` REMOTE_POLICY).

## Flag behaviour

- `statusBanner: false` (shipped), or `statusText` empty: nothing new is fetched (no module, no wording file), no
  banner; the app is exactly as before (`tests/status.js` section 1). `status.html` works either way; it is simply
  not linked from the app until the banner is on.
- `statusBanner: true` and a notice: the module and `strings-status.json` load after the first screen (`main.js`
  `later(..., { after: true })`). The banner is a labelled region (`role="region"`, not a live region: it is on the page
  from the start), keyboard reachable, 44 px targets, no animation; Dismiss puts focus on the screen.

## The AI helper resting

The AI helper's Worker has an overall daily and monthly spend cap (`worker/ask/src/budget.ts`,
`docs/launch-capacity.md`). Past it the Worker answers `503 { resting: true }`, and the question box shows "The helper
is resting right now. Please try again later. If you're worried about your pet's health, call your vet." in the page's
language (`ask.helper_resting` in `strings.json`, `www/js/ask.js`). This needs no flag: before the cap existed the
Worker never answered `resting`. If the helper is resting for long, post a notice as above.

## Files

`www/status.html`, `www/js/status.js`, `www/js/app/features/status/index.js`, `content/<en|de|cy>/strings-status.json`,
`statusText` and `flags.statusBanner` in `www/config.js`, `statusBanner` in `core/flags.js` and `core/remote-flags.js`,
one `later(...)` line in `main.js`; `tests/status.js`.

## Needs review

- German and Welsh wording of `strings-status.json` and `ask.helper_resting`: drafts by Claude, for the native
  speakers (`docs/i18n/glossary-de.md`, `docs/i18n/welsh.md`).
- The page promises nothing about response times; if the team wants to, add it in all three languages.
