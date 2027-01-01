# Progress between devices while each is open (the `deviceSync` flag)

Off as shipped. It only does anything with accounts switched on (`config.js` `supabaseUrl` and `supabaseAnonKey`,
`docs/switch-on-accounts.md`) and someone signed in.

## Why

With accounts on, progress already follows a person between phone, tablet and computer (`www/js/cloud.js`,
`features/account.js`): a device uploads its copy about 3 seconds after each change, and takes in the account's copy
when the app starts or someone signs in (the newer of the two wins; the other is kept in `trialrun.v1.backup`). The
integration journey `devices` (`tests/integration/journeys.mjs`) proves this against a real local Supabase, with a
phone (390 x 844) and a computer (1280 x 800), including the fix that stops an older phone sent to the background from
uploading over newer progress (`onboarding2/home.js` saves locally only when the app is hidden).

Two gaps are left, and this flag closes them:

- A device that **stays open** (a computer tab, a tablet on the kitchen table) does not see what was done on the
  phone until it is restarted.
- An upload replaces the account's copy whole. If a device that was not restarted finishes a lesson, its upload puts
  its older copy over what another device finished in the meantime (the other device's lesson is still in that
  device, and comes back the next time it uploads, but the account copy goes backwards for a while).

## What it does

`features/devicesync/` (loaded after the first screen, only with the flag on and accounts enabled):

- **Catching up** (`index.js`, `catchUp`): when the app comes back into view, the window gets focus or the connection
  comes back (at most every 2 seconds), and 1.5 seconds after signing in, it reads the account's copy
  (`TRCloud.pullProgress`). The first time on a device for an account it only notes the copy's time. After that, if
  another device saved since, this device takes it in, plus anything finished only here (`merge.js`), keeps its own
  screen, lesson and game under way (`features/robust.js` `takeOver`, the same as another tab), keeps a test part
  under way and its local-help area, and says so in a toast ("Progress from your other device is shown here too.").
  If it added something the other device did not have, it uploads the two together.
- **Before each upload** (`guard`, through `TRCloud.setSyncHooks`): if another device saved since this one last had
  the account's copy, the two are put together first (this device's copy, plus everything finished on the other), so
  nothing finished on either is lost; this device then shows the result too, with a toast ("Progress from your other
  device was added here, so nothing is lost.").
- **Putting two copies together** (`merge.js`, pure, `tests/device-sync.test.mjs`): everything that only ever grows is
  kept from both: lessons, stops on the Road (the earlier time), the trial done, the first run done, badges, steps,
  journey steps, quiz answers and review cards, skill levels (the higher), best scores (the higher; accidents the
  fewer), the daily best, the points (the higher), test parts passed (unless one is under way here), an online
  certificate. Settings (name, puppy, language, choices) come from the copy that is newer: the other device's when
  catching up, unless this device changed something since and has not uploaded it yet; this device's before an
  upload.

"Since this one last had it" is the account copy's time on the server's clock, kept on the device in
`trialrun.v1.syncedAt` with the account it belongs to (the random account id, not the email) and when that was on the
device's clock. Device clocks are never compared with the server's. Nothing else is stored or sent: the same
`public.progress` row as before, no migration.

## Switching it on

After accounts are on and the integration journeys pass (`docs/switch-on-accounts.md`, step 5): `www/config.js`
`flags.deviceSync = true`, then `npm run sw`. The remote switches (`flags.json`) can only turn it off again
(`core/remote-flags.js`). Turning it off goes back to the shipped behaviour at the next start; nothing needs
cleaning up (`trialrun.v1.syncedAt` is then unused).

## Tests

- `node --test tests/device-sync.test.mjs`: the merge rules.
- `NODE_PATH=$(npm root -g) node tests/device-sync.js`: flag off (nothing fetched, no hook, nothing read), on without
  accounts, the remote switches; a phone and a computer with a stand-in accounts service: catching up without a
  reload, the screen kept, the toast (polite, no focus), the local-help area kept on the phone, an older device's
  upload putting the two together, signed out nothing read; German and Welsh; 320 px light and dark, reduced motion,
  axe. Also run through `tests/a11y.js` (section 8).
- `tests/integration/journeys.mjs`, journey `devices`, second part: the same with the real `cloud.js` and a local
  Supabase (and in the launch-by-hand rehearsal, `IT_BYHAND=1`).

## Limits

- Two devices changing a **setting** (the puppy's name, say) at the same time: the copy uploaded last wins, as before.
- Something undone on one device (progress reset while signed in) is not undone on the other: the merge keeps what
  was finished, so the other device can bring it back. Sign out before starting again on a shared account.
- A device that never comes back into view (a tab left hidden for days) catches up at its next upload.
- The German and Welsh toasts are drafts (`docs/i18n/translation-gaps.md`). Legal: P182.
