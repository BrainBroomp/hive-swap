# Supabase setup for HiveSwap Explore

HiveSwap Explore works **offline in local mode** by default (localStorage seeds, publishes and votes).
To enable a shared community backend with Google sign-in, follow the steps below. Nothing here is
required for local development or for the static GitHub Pages build until you paste your own values.

## 1. Create a Supabase project

1. Sign in at <https://supabase.com/dashboard> and click **New project**.
2. Choose an organization, a project name (e.g. `hiveswap`), a strong database password, and a region.
3. Wait for provisioning. Note the **Project Ref** (the subdomain in `https://<ref>.supabase.co`) —
   you will need it in step 2. Current project values for this repo:
   **Project Ref** `umwrqwbqnzlrpwxzuweq`, **Project URL**
   `https://umwrqwbqnzlrpwxzuweq.supabase.co`.

## 2. Google Cloud: OAuth consent screen + OAuth client

1. Open <https://console.cloud.google.com/apis/credentials> and select/create a project.
2. **OAuth consent screen**: choose **External**, set **App name** to exactly `HiveSwap` (this is
   the name shown in Google's account chooser instead of the Supabase project ref), fill in user
   support email and developer contact email. Save and continue through the scopes and test users
   screens. For a personal/demo deployment you can leave the app in **Testing** and add your own
   Google account as a test user; for the branded chooser to show `HiveSwap` to everyone, click
   **Publish app** (a Google verification may be required if you request sensitive scopes — the
   default `openid/email/profile` scopes usually do not need it).
3. **Credentials → Create credentials → OAuth client ID → Web application**.
4. Under **Authorized JavaScript origins**, add:

   ```
   https://brainbroomp.github.io
   http://localhost:5173
   ```

   These are required for Google Identity Services (GIS) One Tap / popup sign-in on the site domain.
5. Under **Authorized redirect URIs**, add **exactly**:

   ```
   https://umwrqwbqnzlrpwxzuweq.supabase.co/auth/v1/callback
   ```

   (Template: `https://<ref>.supabase.co/auth/v1/callback`, no trailing slash. Keep this even when
   GIS is configured — it is used by the redirect fallback path.)
6. Copy the **Client ID** (non-secret; used by GIS in the browser) and **Client secret** (secret;
   goes into Supabase only).

## 3. Supabase: enable the Google provider

1. In Supabase Dashboard go to **Authentication → Providers → Google**.
2. Toggle **Enable Sign in with Google** on.
3. Paste the Google **Client ID** and **Client secret** from step 2 and save.

## 4. Supabase: Auth URL configuration

1. Go to **Authentication → URL Configuration**.
2. Set **Site URL** to:

   ```
   https://brainbroomp.github.io/hive-swap/
   ```

3. Add the same URL (and `http://localhost:5173/**` for local dev) to **Redirect URLs**.
   Supabase uses these allowlists after the Google callback to redirect back to the app.

## 5. Run the schema

Two equivalent copies of the same schema are committed:

- [`supabase/schema.sql`](../supabase/schema.sql) — paste into **SQL Editor → New query → Run**.
- [`supabase/migrations/20261227140406_explore_hives_votes.sql`](../supabase/migrations/20261227140406_explore_hives_votes.sql)
  — Supabase CLI migration for `supabase db push`.

It is safe to re-run: policies, triggers and indexes are dropped/recreated idempotently.
It creates `public.hives` and `public.votes`, counter-sync triggers, indexes for `top`/`new`
sorting and `color`/`size` filters, and enables RLS so only the author of a hive (or owner of a
vote) can modify their rows.

**CLI link + dry-run/push (run locally after you authenticate; not executed by this lane):**

```bash
bunx supabase login
bunx supabase link --project-ref umwrqwbqnzlrpwxzuweq
bunx supabase db push --dry-run   # inspect SQL before touching the hosted DB
bunx supabase db push             # apply migration to the hosted DB
```

If your CLI version lacks `--dry-run`, use `bunx supabase db diff --linked` to preview first.

## 6. Copy Project URL + anon key and wire the build

1. In Supabase Dashboard go to **Project Settings → API** (or **Connect → API Keys**).
2. Copy **Project URL** and the **anon / publishable key** (starts with `eyJ...` in older projects
   or `sb_publishable_...` in newer ones). Values for the current hosted project:

   | Env var | Value |
   | --- | --- |
   | `VITE_HIVESWAP_SUPABASE_URL` | `https://umwrqwbqnzlrpwxzuweq.supabase.co` |
   | `VITE_HIVESWAP_SUPABASE_ANON_KEY` | `sb_publishable_1C0Zc9u0RjruQ9PPSL5Mow_o228TkSV` |

3. Provide them at build time as environment variables:

   ```bash
   VITE_HIVESWAP_SUPABASE_URL='https://umwrqwbqnzlrpwxzuweq.supabase.co' \
   VITE_HIVESWAP_SUPABASE_ANON_KEY='sb_publishable_1C0Zc9u0RjruQ9PPSL5Mow_o228TkSV' \
   bun run build
   ```

   For local dev you can put the same two lines in a git-ignored `.env.local` file.
   `vite.config.ts` defines `__HIVESWAP_SUPABASE_URL__` and `__HIVESWAP_SUPABASE_ANON_KEY__`
   from these env vars; `getHiveApi()` selects the Supabase adapter only when **both** are non-empty.
   With neither set (or with only one set), the app falls back to the existing HTTP/local adapters
   unchanged — no cloud project needed.

4. **Branded Google chooser (GIS):** to show `HiveSwap` instead of the Supabase project ref in
   Google's account chooser, also pass the **non-secret** Google Web **Client ID** from step 2 as
   `VITE_HIVESWAP_GOOGLE_CLIENT_ID` (`__HIVESWAP_GOOGLE_CLIENT_ID__` define). The GIS script
   `https://accounts.google.com/gsi/client` is loaded lazily on first sign-in; its ID token is
   exchanged via `supabase.auth.signInWithIdToken({ provider: 'google', token })`. If the Client ID
   is absent, GIS fails to load, or the One Tap prompt is blocked, the client falls back to the
   existing Supabase OAuth redirect path. Set the GitHub repo variable
   `HIVESWAP_GOOGLE_CLIENT_ID` (and add it to the Build step `env:` in `.github/workflows/deploy.yml`)
   once the user provides the Client ID; until then the redirect fallback remains active.

4. **GitHub Actions TODO:** the deploy workflow (`.github/workflows/*`) is owned by a separate lane
   and is **not modified here**. After that lane lands, add the two values as repository secrets
   (e.g. `VITE_HIVESWAP_SUPABASE_URL`, `VITE_HIVESWAP_SUPABASE_ANON_KEY`) and pass them as build
   `env:` in the deploy job so GitHub Pages builds with the Supabase adapter enabled. Until then,
   builds from GitHub Actions stay in local mode unless the secrets/env wiring is added.

## Security notes

- The **anon / publishable key is public-safe ONLY because RLS is enabled** on every table
  (`supabase/schema.sql`). It is embedded in the static bundle by design; it is not a secret.
- **Never** put the **service_role / secret key** in the repo, the client bundle, or `VITE_*` env vars.
  It bypasses RLS and grants full database access.
- RLS rules: `hives` is readable by anyone, writable only when `author_id = auth.uid()`;
  `votes` is readable by anyone, writable only when `user_id = auth.uid()`. Vote counters are
  maintained by a `SECURITY DEFINER` trigger on `votes`, so users cannot forge like counts by
  updating `hives` directly.
- If you later restrict access to a specific origin, configure **Authentication → URL Configuration**
  and consider Supabase's rate limiting / captcha for sign-ups.

## Local development alternative (Supabase CLI / Docker)

If you want to test the Supabase adapter without a cloud project:

```bash
# Requires Docker; install the Supabase CLI (https://supabase.com/docs/guides/local-development)
supabase init
supabase start                      # starts Postgres, GoTrue, PostgREST, Studio locally
supabase db reset                   # applies supabase/migrations/*.sql automatically
```

Then copy the local **API URL** and **anon key** printed by `supabase status` into
`.env.local` as `VITE_HIVESWAP_SUPABASE_URL` and `VITE_HIVESWAP_SUPABASE_ANON_KEY`.
For local Google OAuth, create a second Google OAuth client with the local callback
`http://127.0.0.1:54321/auth/v1/callback` and configure it in `supabase/config.toml`,
or use the CLI's built-in local OAuth/Mail auth for development. Note that local GoTrue
redirects to `http://localhost:5173`, which must be in the local Site URL / Redirect URLs.
