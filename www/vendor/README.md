# Third-party code kept in this folder

These files are copied in as they are, so the app needs no build step and no CDN. Do not edit them.
To update one, replace the file with a newer copy and change the version below.

## supabase.js

| | |
|---|---|
| Package | [`@supabase/supabase-js`](https://github.com/supabase/supabase-js) |
| Version | **2.120.0** (bundles `@supabase/auth-js`, `postgrest-js`, `realtime-js`, `storage-js` and `functions-js` 2.120.0) |
| File in the package | `dist/umd/supabase.js` (the official browser build: one self-contained file, minified) |
| What it adds | `window.supabase`, with `window.supabase.createClient(...)` |
| Licence | MIT, Copyright (c) 2020 Supabase. The full licence text is at https://github.com/supabase/supabase-js/blob/master/LICENSE |
| Size | 222,811 bytes |
| SHA-256 | `41d8bb734a812c41b876a55beb410fe817b5f3910effa2c0cae5199efdd1e474` |

Used only by `www/js/cloud.js`, and only when Supabase is set up in `www/config.js`.

How to update it:

```
mkdir /tmp/sbjs && cd /tmp/sbjs && npm init -y && npm install --no-save @supabase/supabase-js
cp node_modules/@supabase/supabase-js/dist/umd/supabase.js <repo>/www/vendor/supabase.js
grep '"version"' node_modules/@supabase/supabase-js/package.json
sha256sum <repo>/www/vendor/supabase.js
```

Then update the version, size and SHA-256 above, and run `node --test tests/cloud.test.js`.
