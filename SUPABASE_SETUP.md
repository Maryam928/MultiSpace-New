# Supabase setup for authentication (manual steps)

Everything the code can do is already done. These steps must be done **by you** in the Supabase
dashboard, because they are project settings, not code. Do them in this order.

Your project URL is in `.env`. Dashboard: https://supabase.com/dashboard → open your project.

---

## 1. Environment variables

1. Copy `.env.example` → `.env` (you already have one; check the names are exactly these):
   ```
   VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   ```
2. Both values are in **Project Settings → API Keys**. Use the **Publishable** key
   (or the legacy `anon` key).
3. **Never** use the **Secret** key (`sb_secret_…`) or the legacy **`service_role`** key. They bypass
   every security rule. The app refuses to start if it sees one.
4. Restart `npm run dev` after any change. Vite reads `.env` only at startup.
5. On your host add the same two variables in the project's environment settings and redeploy.
   `.env` is git-ignored and is not uploaded.
   - **GitHub Pages:** add them as **repository secrets** named exactly
     `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`
     (Settings → Secrets and variables → Actions → Secrets → New repository secret). The deploy
     workflow passes them to `npm run build`. These are GitHub secrets that **hold** the public
     URL and publishable key — do not put the Supabase secret/service-role key in them. Without
     them the published site shows the configuration error page.

> `.env.example` used to contain your real URL/key and the wrong prefix (`NEXT_PUBLIC_`, which is for
> Next.js). It now has placeholders. The publishable key is designed to be public, so nothing
> was leaked, but example files should not carry real values.

## 2. Create the database table and security rules (required)

1. **SQL Editor → New query**.
2. Paste the entire contents of `supabase/migrations/20261122120000_auth_profiles.sql` and click **Run**.
   It is safe to run again.
3. This creates `public.profiles`, turns on Row Level Security, creates the sign-up trigger and
   back-fills profiles for any users that already exist.

Check it worked: **Table Editor → profiles** exists with a shield icon (RLS enabled), and
**Authentication → Policies** shows `profiles_select_own` and `profiles_update_own`.

## 2b. Create workspace management tables and security rules (required for Phase 3)

1. **SQL Editor → New query**.
2. Paste the entire contents of `supabase/migrations/20261123120000_spaces_management.sql` and click **Run**.
   It is safe to run more than once.
3. This creates `public.workspaces` and space-scoped child tables (`tasks`, `files`, `connected_apps`,
   `code_projects`, `code_versions`), turns on Row Level Security with `(select auth.uid()) = user_id`,
   sets up minimal privileges for authenticated users, and configures cascade deletes.

Check it worked: **Table Editor → workspaces** exists with a shield icon (RLS enabled), and
**Authentication → Policies** shows `workspaces_select_own`, `workspaces_insert_own`,
`workspaces_update_own`, and `workspaces_delete_own`.

## 2c. Create Smart Code Vault tables, version tracking & Storage rules (Phase 12)

1. **SQL Editor → New query**.
2. Paste the entire contents of `supabase/migrations/20261124130000_smart_code_vault.sql` and click **Run**.
   It is safe to run more than once.
3. This creates:
   - Enhanced `public.code_projects` with `repo_url`, `language`, and `current_version_id`.
   - Enhanced `public.code_versions` with `is_current`, `version_notes`, `file_name`, and `snippet_language`.
   - Safe Row Level Security policies for code projects and version history.
   - Storage bucket `space-files` policies ensuring isolated paths (`code-vault/<userId>/<projectId>/...`).
   - Guarantees that historical versions are NEVER permanently overwritten.

Check it worked: **Table Editor → code_projects** and **code_versions** exist with RLS enabled, and
**Storage → Buckets** contains `space-files`.

## 2d. Space invites (required before inviting people)

1. **SQL Editor → New query**.
2. Paste the entire contents of `supabase/migrations/20261126120000_space_invites.sql` and click **Run**.
   Run it after the spaces, files, and code vault migrations. It is safe to run again.
3. This creates `workspace_members` and `workspace_invites`, plus functions to invite, accept,
   decline, revoke, remove, and leave. Members can open a shared space. Only the owner can
   edit or delete the space, or send invites.

If you later re-run `20261123120000_spaces_management.sql`, run the invites file again so the
membership policies are restored.

## 2e. Real connected accounts — Gmail, GitHub, Google Drive, YouTube (optional)

Google Calendar is switched off for now: the app neither offers it nor reads it. Its database migration
and the server code stay in place, so the steps about it below are only needed when it comes back.

Clicking Gmail / GitHub / Google Drive in **Connected Apps** opens a window with the user's **real**
inbox / notifications / files, plus a real notifications panel. These sites refuse to be shown inside
other websites (X-Frame-Options), so the window draws their data from the official APIs instead.
Other apps open the live site in the window when the site allows it.

Tokens never reach the browser: the Edge Functions do the OAuth sign-in, keep the tokens encrypted in
`connected_account_secrets`, and call the provider APIs. Access is **read-only**.

**1. Database** — SQL Editor → run `supabase/migrations/20261128120000_connected_accounts_and_notifications.sql`, then `supabase/migrations/20261128130000_youtube_integration.sql` and `supabase/migrations/20261128140000_google_calendar_integration.sql`.

**2. Create the OAuth apps.** The callback URL for both is
`https://<YOUR-PROJECT-REF>.supabase.co/functions/v1/oauth-callback`.

- **Google** (Gmail + Drive): Google Cloud Console → APIs & Services
  - *Library*: enable **Gmail API**, **Google Drive API**, **YouTube Data API v3** and **Google Calendar API**.
  - *OAuth consent screen*: External; add the scopes `gmail.readonly`, `drive.metadata.readonly`,
    `youtube.readonly`, `calendar.readonly`, `userinfo.email`, `userinfo.profile`. While the app is in **Testing**, add every person who will sign in
    under *Test users* (only they can connect). Publishing for everyone requires Google's verification,
    because `gmail.readonly` is a restricted scope.
  - *Credentials* → Create OAuth client ID → **Web application** → add the callback URL above under
    *Authorized redirect URIs*.
- **GitHub**: Settings → Developer settings → **OAuth Apps** → New → *Authorization callback URL* = the callback URL above.

**3. Function secrets** — Dashboard → Edge Functions → Secrets (or `supabase secrets set NAME=value`):

| Name | Value |
|---|---|
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | from the Google OAuth client |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | from the GitHub OAuth app |
| `OAUTH_TOKEN_ENCRYPTION_KEY` | a long random string (e.g. `openssl rand -base64 48`). Changing it later disconnects everyone. |
| `APP_ALLOWED_ORIGINS` | your site origins, comma-separated, e.g. `http://localhost:5173,https://multispace.example.com` |

`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are provided to functions automatically.

**4. Deploy the functions** (Supabase CLI, logged in and linked to the project):

```
supabase functions deploy oauth-start
supabase functions deploy oauth-callback --no-verify-jwt
supabase functions deploy accounts-manage
supabase functions deploy app-feed
```

`oauth-callback` needs `--no-verify-jwt` because Google/GitHub call it directly, with no user session.

**Check it worked:** Connected Apps → **Connect accounts** → *Sign in* next to GitHub → approve → you come
back to the same page with a "GitHub connected" message. Click your GitHub app card: the window shows
your real notifications and repositories. Until steps 1–4 are done, the window explains that
connections are not set up instead of showing anything fake.

## 3. Tell Supabase which URLs it may send people back to (required)

**Authentication → URL Configuration**

| Setting | Value |
|---|---|
| **Site URL** | Your production address, e.g. `https://maryam928.github.io/MultiSpace-New/` (for local-only work: `http://localhost:5173/`) |
| **Redirect URLs** | `http://localhost:5173/**` and `https://maryam928.github.io/MultiSpace-New/**` (add preview domains too) |

The app sends people to `<base>/auth/callback` (confirm e-mail) and `<base>/reset-password`
(reset). On GitHub Pages `<base>` is `/MultiSpace-New`; the code builds the full URL from
`window.location.origin` plus Vite's base, so the link does **not** land on the bare `github.io` root.
If an e-mail link opens a GitHub 404 or says the redirect is not allowed, this list is the cause.
The `/**` form is used because the client appends a small query parameter to these links.

> **Current project setting:** e-mail confirmation is disabled (`mailer_autoconfirm = true`) because
> Supabase's built-in mailer only sends **2 e-mails/hour per project**. New accounts are signed in
> immediately, so no confirmation e-mail is needed. To re-enable confirmation, set
> `mailer_autoconfirm = false` and configure custom SMTP (or a Send Email hook) first so the
> hourly limit can be raised.

For connected-account OAuth, the Edge Function also reads the `APP_ALLOWED_ORIGINS` secret.
Add `https://maryam928.github.io` there (comma-separated if you keep localhost too), otherwise
Gmail/GitHub return links will be rejected.

## 4. E-mail sign-in settings

**Authentication → Sign In / Providers → Email**

- **Enable Email provider**: on.
- **Confirm email**: your choice.
  - **On (recommended):** new users must click a link before they can log in. The app handles this
    (shows "Check your email", offers "Resend", and handles the link).
  - **Off:** users are logged in immediately after signing up. Also handled.
- **Minimum password length**: set to **8** and require letters + digits, so the server rule matches
  the checklist the sign-up form shows. (The server's rule always wins; the app shows a friendly
  message if it rejects a password.)

**Authentication → Email Templates**: leave the defaults. They use `{{ .ConfirmationURL }}`, which is
what this app's one-time-code (PKCE) flow expects. Don't switch them to custom token links.

## 5. E-mail delivery (needed before real users)

Supabase's built-in e-mail sender is for testing: it is heavily rate-limited and may only deliver to
members of your Supabase organisation. Before inviting real users, configure your own provider in
**Project Settings → Authentication → SMTP Settings** (e.g. Resend, Postmark, SendGrid, Amazon SES).
If sign-up works but no e-mail ever arrives, this is the first thing to check.

## 6. Optional hardening

- **Authentication → Attack Protection**: enable CAPTCHA and leaked-password protection if your plan allows.
- **Authentication → Sessions**: set session lifetime / inactivity timeout if you want people logged
  out after a while (the default keeps them logged in until they sign out).
- **Allow new users to sign up**: turn off if the app should be invite-only.

## 7. SPA rewrite on your host

Deep links such as `/reset-password` must serve `index.html`.

- **GitHub Pages:** the repo includes `public/404.html`. It redirects any unknown path back to the
  app base with `?spa-redirect=…`, and `index.html` restores the original path before React boots.
  Keep the base in `public/404.html` in sync with `base` in `vite.config.js`.
- **Netlify:** file `public/_redirects` containing `/*  /index.html  200`
- **Vercel:** file `vercel.json` containing `{ "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }] }`

---

## 8. Verify it (please do this)

1. **Database rules (no accounts needed):**
   - Profiles: SQL Editor → paste `supabase/tests/profiles_rls.test.sql` → Run. Must end with **ALL RLS TESTS PASSED**.
   - Workspaces: SQL Editor → paste `supabase/tests/workspaces_rls.test.sql` → Run. Must end with **ALL WORKSPACE RLS TESTS PASSED**.
   Both leave zero test data behind (rolled back transaction).
2. **Through the real API:** create two test accounts (sign up in the app and confirm them, or
   Authentication → Users → *Add user* with **Auto Confirm** ticked), then:
   ```
   TEST_USER_A_EMAIL=a@example.com TEST_USER_A_PASSWORD='...' \
   TEST_USER_B_EMAIL=b@example.com TEST_USER_B_PASSWORD='...' \
   npm run verify:rls
   npm run verify:spaces
   npm run verify:vault
   npm run verify:apps
   npm run verify:resources
   ```
   Every line must say PASS. (Type the passwords in the shell; do not save them in a file.)
3. **Click through once by hand:** sign up → confirm e-mail → land on Dashboard → refresh (still
   logged in) → sign out → *Forgot password* → click e-mail link → choose new password → log in.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| "Supabase isn't set up yet" screen | `.env` missing / wrong names / dev server not restarted |
| "Database error saving new user" when signing up | Step 2 not run, or it failed part-way: run it again |
| Name shows as the start of the e-mail address | Profile row missing: re-run step 2 (it back-fills) |
| E-mail link opens the Site URL instead of the right page | Step 3 redirect list |
| Reset/confirm link says "same browser" | The link was opened in a different browser than the one used to request it (by design: one-time codes are tied to the requesting browser). Request a new link |
| "We've reached the email limit for now" | Built-in Supabase e-mail provider allows only **2 emails/hour per project**. It cannot be raised without custom SMTP or a Send Email hook (step 5); wait up to an hour for the bucket to refill |
| Google sign-in: "Access blocked … has not completed the Google verification process" / `403 access_denied` | The Google OAuth consent screen is in **Testing**. Add that Google account under **Test users** (step 2e). To allow everyone, publish the app — but the read-only Gmail/Drive/YouTube/Calendar scopes require Google's verification |
