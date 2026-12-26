# Deploying Mind Masters

Two pieces go online: the **database** (all school data) and the **app** (this code, packaged by `Dockerfile`).

## 1. Database: Supabase (Mumbai)

1. Create a project at supabase.com. Choose region **South Asia (Mumbai)** and a strong database password.
2. Use a paid plan for real schools (daily backups; free projects pause when idle).
3. Project Settings → Database → Connection string → **URI**. Use the pooler (port 6543). This is `DATABASE_URL`.

Tables, security policies and indexes are created automatically when the app first starts (`db/migrations`).
The production database starts empty: no demo schools, no test data.

## 2. Settings (environment variables)

Set these on the host. Never put them in the code or on GitHub.

| Variable | Value |
|---|---|
| `DATABASE_URL` | Supabase connection string (step 1) |
| `SESSION_SECRET` | 64 random characters. Generate once, **never change it** (it also encrypts each school's Razorpay keys). `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` |
| `APP_URL` | Your public address, e.g. `https://app.yourdomain.in` |
| `OPENROUTER_API_KEY` | OpenRouter key (`sk-or-…`) |
| `OPENROUTER_MODEL` | `google/gemini-3.8-flash` |
| `RESEND_API_KEY`, `RESEND_FROM` | Email for invites and password resets (verify your domain in Resend) |
| `WASENDER_API_KEY` | WhatsApp alerts (optional) |
| `ALLOW_SIGNUP` | `false` if you add schools yourself; `true` lets anyone register a school at `/signup` |
| `SEED_DEMO`, `SHOW_DEMO_LOGINS` | leave unset (off) in production |

The app refuses to start in production without `DATABASE_URL`, so data can never silently go to a local file.

## 3. App hosting (pick one)

**A. Railway or Render (easiest).** Connect the GitHub repo, set the root directory to `web`, choose "Dockerfile", add the variables above, then add your domain. HTTPS is automatic. Pick the region nearest India (Singapore).

**B. Your own server in India (AWS Lightsail Mumbai, DigitalOcean Bangalore).** 2 GB RAM is enough to start.

```sh
# on the server, once
sudo apt-get update && sudo apt-get install -y docker.io caddy git
git clone https://github.com/<you>/<repo>.git && cd <repo>/web
nano .env.production          # paste the variables from step 2
sudo docker build -t mindmasters .
sudo docker run -d --name mindmasters --restart unless-stopped -p 127.0.0.1:3000:3000 --env-file .env.production mindmasters

# HTTPS: point your domain's A record at the server IP, then
echo 'app.yourdomain.in {
  reverse_proxy 127.0.0.1:3000
}' | sudo tee /etc/caddy/Caddyfile && sudo systemctl reload caddy
```

Update later: `git pull && sudo docker build -t mindmasters . && sudo docker rm -f mindmasters && (the docker run line again)`.

**C. Vercel.** Import the GitHub repo, set **Root Directory** to `web`, add the variables above, deploy, then Settings → Domains → add your domain and create the CNAME it shows at your DNS provider. Functions run in the region set in `vercel.json`; keep it next to the database (`bom1` for a Mumbai database, `dub1` for Ireland), because every page makes several database round trips. Vercel caps uploads at about 4.5 MB: the app shrinks photos automatically and asks for large PDFs to be split or compressed (limit 4 MB there, 25 MB on A/B). The free Hobby plan is for non-commercial use; use Pro once schools pay.

## 4. After the first deploy

1. Open `https://<your-domain>/api/health`. It should say `"ok": true` and `"database": "postgres"`.
2. Create the first school at `/signup` (or temporarily set `ALLOW_SIGNUP=true`).
3. On a real phone over HTTPS, check: install the app, class check-in (camera + location), a register scan, a Razorpay **test** payment, an email invite.
4. In Supabase, confirm daily backups are on. Add an uptime monitor (e.g. UptimeRobot) on `/api/health`.

## What the app stores, and where

Everything lives in the one Postgres database. Uploaded PDFs and photos are read and only the extracted text is kept; check-in selfies are stored as small JPEGs. Passwords are hashed; Razorpay secrets are encrypted with `SESSION_SECRET`. AI requests go to Gemini through OpenRouter, restricted to zero-data-retention endpoints.
