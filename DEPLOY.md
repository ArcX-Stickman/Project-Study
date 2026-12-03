# Deploy Project Study for free: Render (app) + Neon (saved data)

Render's free web service runs the app; its disk is wiped on every restart, so the app saves a copy of
its data to a free Neon Postgres database every 5 seconds (and on shutdown) and restores it on startup.
Set `DATABASE_URL` and this happens automatically (see `lib/persist.js`).

## 1. Neon (database)
1. Sign in at neon.tech → **New project** (any name, Postgres version default, region close to you).
2. On the project dashboard click **Connect**, and copy the **connection string**
   (starts with `postgresql://` and ends with `?sslmode=require…`). Keep it secret.

## 2. Render (app)
1. render.com → **New +** → **Web Service** → **Build and deploy from a Git repository** → pick `Project-Study`.
2. Settings:
   - **Runtime:** Node · **Branch:** main · **Root directory:** (blank)
   - **Build command:** `npm ci`
   - **Start command:** `node start.js`  ← not `npm start`: npm doesn't pass Render's shutdown signal on, so the final save would be skipped
   - **Instance type:** Free
3. **Environment variables** (Advanced → Add environment variable):
   - `DATABASE_URL` = your Neon connection string
   - `NODE_ENV` = `production`
   - (later) `PUBLIC_URL` = `https://<your-app>.onrender.com`
   - (optional) `SMTP_URL`, `MAIL_FROM` for parent emails
4. **Create Web Service** and wait for "Live". Logs should show `💾 Postgres connected`.
5. **Immediately** open the site and **sign up first**: the first account becomes the admin.

## 3. After the first deploy
- Settings → paste your Gemini key (saved in the database, survives restarts).
- Settings → Site owner details (name + contact email).
- Add `PUBLIC_URL` in Render → Environment (links in parent emails use it).
- Every `git push` to main redeploys automatically; data is kept.

## Limits of the free plans
- Render free services **sleep after ~15 minutes** without visitors; the first visit after that takes ~1 minute.
- If the server crashes hard (not a normal restart), up to ~5 seconds of changes can be lost.
- This setup is for **one** server instance. If you ever upgrade to several instances, move to a real Postgres data layer.

## Accounts keep disappearing?
- Open the site's login page: a red **"This site isn't saving accounts"** box means `DATABASE_URL` is missing or broken.
- Logged in as the owner: ⚙️ Settings shows **💾 Data saving** with the last save time and any error.
- Render → **Logs** should show `💾 Postgres connected` or `💾 Restored data from Postgres` after every start.
  `DATA IS NOT BEING SAVED` means `DATABASE_URL` isn't set; `Could not load saved data` means the value is wrong.
- Render → Settings → **Start Command** must be `node start.js`.
