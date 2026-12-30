# Invite-only sign-up (`signupMode`)

A switch that makes **new accounts need a pilot invite code**, for a soft launch where only invited people can make an
account. Signing in to an account that already exists, and everything that works without an account (the free start,
the game, the lessons, the test, the waitlist on `join.html`), need no code in either mode.

**As shipped it is off:** `signupMode: "open"` in `www/config.js`, and the database starts in `'open'` mode. Nothing
changes for anyone: `tests/signup.js` section 1 checks that the app fetches none of the new code and signs in exactly as
before, and `supabase/tests/signup_invite_check.sql` that the database makes accounts as before.

## The two halves (both must be switched)

| Half | Where | What it does |
|---|---|---|
| The app | `www/config.js` `signupMode: "invite"` | `js/cloud.js` stops asking Supabase to create an account on sign-in unless an invite code is given (`shouldCreateUser: false`), and sends the code in the sign-up data. `features/signup/index.js` (loaded only in this mode, with accounts on, after the first screen) adds a note to the account card and, when an address has no account, the "Invite code" field and "Create my account". Wording: `www/content/<lang>/strings-signup.json`. |
| The database | `supabase/migrations/0054_signup_invite.sql`, switched with `admin_set_signup_mode('invite', '<reason>')` | A trigger on every new account (`auth.users`) refuses it unless its sign-up data carries a valid pilot code: one that exists, is not cancelled or expired and has uses left (the same rules as `pilot_join()`, 0018). The account then joins that code's pilot group and the code is used once, in the same transaction. This is the real lock: someone calling Supabase's sign-up API directly with the public key, without the app, is refused too. |

Switch **the database first**, then the app (and back: the app first, then the database), so there is never a moment
where the app offers sign-up without a code while the database refuses it, or the other way round. With only the app
switched, the app asks for codes but the database does not check them (so it is not a lock); with only the database
switched, the app's "Email me a sign-in link" for a new address shows "The server had a problem" (the database
refuses, and the app in open mode does not know why).

### Switching on

1. In the Supabase SQL editor, as an admin of the app (a row in `admin_users` with role `admin`), or with the service
   role: `select public.admin_set_signup_mode('invite', 'soft launch: invited people only');` (recorded in the admin
   audit log with the reason). Check: `select public.signup_mode();` says `invite`.
   From the SQL editor (which runs as `postgres`, with no signed-in admin) use instead:
   `update public.signup_settings set mode = 'invite', updated_at = now();`
2. On a branch: `signupMode: "invite"` in `www/config.js`, `npm run sw`, commit, merge.
3. Make codes in the admin console's Pilot tab (`docs/pilot.md`) and send them out. A code for N people: "uses" N.

### Switching off

`signupMode: "open"` in `config.js` (merge), then `select public.admin_set_signup_mode('open', '<reason>');`.

## What people see (invite mode)

- The account card on Me: "New accounts need an invite code at the moment. Everything on this phone works without an
  account: the lessons, the game and the test."
- An address with an account: the sign-in link, as before. No code is asked for.
- An address with no account: "There is no account for that email address yet. New accounts need an invite code at the
  moment." and the **Invite code** field (focused), with a hint, "Create my account", and "No code? You can keep using
  everything on this phone without an account, or join the waitlist."
- A wrong, cancelled, expired or used-up code: "That invite code did not work. Check it, or ask the person who gave it to
  you for a new one." (one answer for all four, so codes cannot be probed for which ones exist).
- A good code: the usual "We emailed a sign-in link" step. The account is made when the email is sent (Supabase makes
  it then), and joins the pilot group.

Codes are 10 letters and numbers; spaces, dashes and lower case are fine.

## Who is let through without a code

- Anyone who **already has an account** (signing in adds no row, so the trigger never runs).
- Accounts an admin adds: **Invite user** in the Supabase dashboard (Authentication, Users), which sets `invited_at`;
  or the admin API (service role) with `app_metadata: {"signup_gate": "exempt"}`. People cannot set `app_metadata`
  themselves; putting the same in their own sign-up data (user metadata) does not work (tested).
- **The App Store reviewer demo** (`REVIEW_DEMO`, `docs/store-review.md`) makes its account with a magic link the first time it
  is used. In invite mode that is refused, so create the reviewer account first: sign it in once while the mode is
  open, or add it with **Invite user**.

## Limits and notes

- A wrong code is not counted against a rate limit in the database (the whole sign-up is undone, the count with it).
  Codes have 50 bits of randomness (10 characters from 32), and Supabase Auth limits sign-up emails per hour (its own
  rate limits, Authentication, Rate Limits), so guessing is not practical. `pilot_join()`'s per-account limit still
  applies to codes typed in Me after signing in.
- The code is kept in the account's sign-up data (`raw_user_meta_data.invite_code`) by Supabase, and in
  `pilot_members.code` (as since 0018). Both go when the account is deleted.
- `signup_mode()` can be read by anyone signed in (not with the public key); `signup_settings` is closed to the API.
- No feature flag: a setting in `config.js` plus a database switch, because the lock has to be in the database and
  remote flags may only switch things off. With the setting at `"open"` nothing new loads (`tests/signup.js`,
  `tests/structure.js` "every flag on, accounts off").
- Speed: the phone's JavaScript before the Road did not grow (the few lines added to `js/cloud.js` and `main.js` were
  paid for by shorter comments in `cloud.js` and `config.js`); the card's code loads after the first screen.

## Tests

- `node --test tests/cloud.test.js` ("sign-up mode"): both modes, what is sent to Supabase, and the two errors.
- `NODE_PATH=$(npm root -g) node tests/signup.js`: open (nothing fetched, as before), invite with accounts off, the
  whole invite flow, keyboard, 320 px, light and dark with axe, German and Welsh.
- `supabase/tests/signup_invite_check.sql` (via `supabase/tests/run.sh`): open and invite, every kind of bad code, the
  group and the use count, who is let through, admins only switch it (audited), grants, the retention inventory.

## Review needs

- **German and Welsh** wording in `strings-signup.json` is a draft (`docs/i18n/glossary-de.md`, `glossary-cy.md`).
- **Lawyer** (`docs/legal-review-list.md`, "Public launch and invite-only sign-up"): the privacy notice says how
  accounts are made; with invite mode on, the code is stored with the account and links it to a pilot group.
