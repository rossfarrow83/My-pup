# Supabase: accounts, progress sync, households and certificates

Trial Run works fully without this. Until a Supabase address and key are put in `www/config.js`, the app
never contacts Supabase and stores progress on the device only, exactly as before.

This folder holds the database set-up. The browser side is `www/js/cloud.js`, which uses the copy of the
Supabase library in `www/vendor/supabase.js`.

## What gets stored

| Table | What is in it | Who can see it |
|---|---|---|
| `profiles` | First name, where you live, when you plan to get a dog, "I am 18 or over" | Only that person |
| `consents` | Every consent given or withdrawn, with the exact wording and time. Rows are never changed or deleted by the app | Only that person |
| `progress` | One saved copy of the app's progress | Only that person |
| `households`, `household_members` | Shared puppy trials and who is in them | Members of that household |
| `household_invites` | Single-use invite codes, valid for 7 days | The household owner |
| `certificates` | One row per pass certificate | Only that person. Anyone with a code can check it, but sees only the first initial, nation, date and whether it is valid |
| `waitlist` | Sign-ups from the public waitlist form | Nobody through the app. Read it in the Supabase dashboard |

Every table has row-level security switched on, so the public key in `config.js` can only do what the
policies in `migrations/0001_init.sql` allow.

## 1. Create the project (London)

1. Sign in at https://supabase.com/dashboard and choose **New project**.
2. Name it, for example `trial-run`.
3. Set a strong **database password** and keep it in a password manager. It is not needed in the app.
4. **Region: West EU (London)**, `eu-west-2`. Region cannot be changed later.
5. Choose **Create new project** and wait a minute or two.

## 2. Run the migration

Pick one way.

**Option A: SQL editor (no tools needed)**

1. In the dashboard open **SQL Editor → New query**.
2. Paste the whole of `supabase/migrations/0001_init.sql` and choose **Run**.
3. It should finish with "Success. No rows returned". Run it only once: a second run stops with
   "relation already exists", which is harmless.

**Option B: Supabase command-line tool (for a developer)**

```
npx supabase login
npx supabase link --project-ref <your-project-ref>
npx supabase db push
```

The project ref is the part of the project URL before `.supabase.co`.

After either option, **Table Editor** lists the eight tables, each marked with RLS on. **Database → Functions**
lists `accept_invite`, `create_household`, `delete_my_account`, `issue_certificate` and `verify_certificate`.

## 3. Turn on email magic-link sign-in

1. **Authentication → Sign In / Providers → Email**: make sure **Email** is enabled. Leave
   "Confirm email" on. Passwords are not used: the app only sends magic links.
2. **Authentication → URL Configuration**:
   - **Site URL**: the live address, for example `https://rossfarrow83.github.io/My-pup/`
     (later your Cloudflare Pages or own domain).
   - **Redirect URLs**: add every address the app runs from, with `**` on the end, for example
     - `https://rossfarrow83.github.io/My-pup/**`
     - `https://<your-project>.pages.dev/**` and any custom domain
     - `http://localhost:5173/**` for local testing
     The link in the email takes people back to the page they asked from. If that address is not on this
     list, Supabase sends them to the Site URL instead.
3. **Authentication → Emails → Magic Link** (email template): the default template is fine for the
   website. For the iPhone app, add the six-digit code as well, because a link in an email opens Safari,
   not the app. For example, add the line `Or type this code in the app: {{ .Token }}`. The app can then
   sign in with `TRCloud.verifyCode(email, code)`.
4. **Before launch, set up your own email sender** under **Authentication → Emails → SMTP Settings**
   (for example Postmark, Resend or Amazon SES in an EU region). Supabase's built-in sender is for
   testing only and sends just a few emails an hour.
5. Optional: **Authentication → Rate Limits** to adjust how often one address can ask for a link.

Sign-in uses the PKCE flow: the link must be opened in the same browser the person asked for it from.
If they open it somewhere else, the app shows a friendly message asking them to request a new link
there, or to type the code.

## 4. Put the address and key into the app

1. In the dashboard open **Project Settings → API** (or **Connect**).
2. Copy the **Project URL** (looks like `https://abcdefgh.supabase.co`) and the **anon public** key
   (also called the publishable key).
3. Paste them into `www/config.js`:

```js
supabaseUrl: "https://abcdefgh.supabase.co",
supabaseAnonKey: "eyJhbGciOi...",
```

The anon key is meant to be public. **Never** put the `service_role` (secret) key in `config.js` or
anywhere in `www/`: it bypasses all the security rules.

## 5. Check it works

- In the browser console on the live site: `await TRCloud.verifyCertificate("TEST")` should return
  `{ ok: true, valid: false, ... }`.
- Sign in with your own email, make some progress, then open **Table Editor → progress**: your row
  appears within a few seconds.
- `delete_my_account()` deletes the person's row in `auth.users`. This works on Supabase today because
  the function runs as the `postgres` role. If Supabase ever blocks that, the developer should move
  account deletion to an Edge Function that uses the admin API.

## 6. Later: delete inactive accounts after 24 months

The privacy notice should say that accounts unused for 24 months are deleted. Set this up as a nightly
job once the app has real users. It needs the `pg_cron` extension (**Database → Extensions → pg_cron**).
It is left commented out so nothing is deleted by accident. A developer should test it on a copy first,
and ideally email people a warning a month before.

```sql
-- create extension if not exists pg_cron;
--
-- select cron.schedule(
--   'trialrun-retention-24-months',
--   '17 3 * * *',                      -- every night at 03:17 UTC
--   $$
--     -- Delete people who have not signed in or synced progress for 24 months.
--     -- Everything else about them goes too, through "on delete cascade".
--     delete from auth.users u
--     where coalesce(u.last_sign_in_at, u.created_at) < now() - interval '24 months'
--       and not exists (select 1 from public.progress p
--                       where p.user_id = u.id and p.updated_at >= now() - interval '24 months');
--
--     -- A household whose owner was deleted passes to its longest-standing member.
--     update public.household_members m set role = 'owner'
--     where (m.household_id, m.joined_at) in (select household_id, min(joined_at)
--                                             from public.household_members group by household_id)
--       and not exists (select 1 from public.household_members o
--                       where o.household_id = m.household_id and o.role = 'owner');
--
--     -- Remove households nobody is left in, and old waitlist sign-ups.
--     delete from public.households h
--     where not exists (select 1 from public.household_members m where m.household_id = h.id);
--     delete from public.waitlist w where w.created_at < now() - interval '24 months';
--   $$
-- );
--
-- To stop it later: select cron.unschedule('trialrun-retention-24-months');
```

## Admin tasks in the dashboard

- **Revoke a certificate**: Table Editor → `certificates` → set `revoked` to true. It then shows as
  not valid when checked.
- **Export the waitlist**: Table Editor → `waitlist` → Export to CSV. Remove duplicate emails, and only
  email people whose `marketing_consent` is true.
- **Handle an erasure request by email**: Authentication → Users → find the person → Delete user. Also
  delete their rows in `waitlist`.
