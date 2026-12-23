# Relay — Hosting, Telegram Mini App, and Transcoding

Team discussion notes. Goal: the team can use Relay, including Telegram, while the backend laptop is closed. Prefer free tiers.

Date: 23 Dec 2026

---

## 1. What we need

Relay has two apps:

| App | Repo | Role |
| :--- | :--- | :--- |
| Website | `Relay-Web` | UI for laptop and for the Telegram Mini App |
| API, database helpers, workers | `Relay` | Uploads, playback URLs, comments, transcoding, Telegram alerts |

Already online today:

- **Supabase** — database, login, job queue
- **Cloudflare R2** — original videos, review copies, thumbnails, subtitles

Still tied to a laptop today:

- Website
- API
- Transcode worker (`ffmpeg`)
- Notification worker (Telegram outbox)
- Signup bot (Telegram confirmation)

If the laptop is closed, people cannot upload, watch new videos, or get Telegram alerts. Saved data stays in Supabase and R2.

Telegram Mini App also **requires a public HTTPS URL**. `localhost` cannot be opened inside Telegram.

---

## 2. Hosting proposal

**Proposal:** put the two Next.js apps on **Vercel Hobby**, and run background work only when needed.

| Piece | Proposed host | Why |
| :--- | :--- | :--- |
| Relay-Web | Vercel Hobby | Free HTTPS, fits Next.js, required for Mini App |
| Relay API | Vercel Hobby | Same. API routes are short requests, not video encoding |
| Database / login | Supabase (already hosted) | Keep as is |
| Video files | Cloudflare R2 (already hosted) | Keep as is |
| Transcode | GitHub Actions, started only after an upload | Avoids a 24/7 machine. See section 4 |
| Telegram notifications | Same on-demand job, or a small always-on process later | Outbox already lives in Postgres |
| Signup bot | Telegram webhook on the API, after HTTPS exists | No polling process on a laptop |

### Why not the other free hosts

| Host | Problem for Relay |
| :--- | :--- |
| Render free | Sleeps after 15 minutes idle. Workers stop. Mini App would wait on wake-up |
| Railway free | About $5 of monthly credit. Not enough for always-on workers |
| Fly.io free | Needs a card. Going over $5 starts billing |
| Oracle Always Free VM | Can run `ffmpeg` 24/7, but needs a card check, server setup, and can run out of free capacity |

Vercel Hobby is for personal / non-commercial use. Fine for a team project. If Relay becomes a paid product, that plan has to change.

### What still has to be public

After deploy:

- Website URL, for example `https://relay-web.vercel.app`
- API URL, for example `https://relay-api.vercel.app`
- Relay-Web `RELAY_API_URL` must point at the API URL
- BotFather Mini App URL must be the **website** HTTPS URL

---

## 3. Telegram Mini App

**Status:** code is written locally. It cannot be tested inside Telegram until the website has HTTPS.

What the Mini App should do:

1. Reviewer opens Relay from the Telegram bot or a notification link
2. Relay reads Telegram login data
3. If that Telegram account is already linked, the user is signed in automatically
4. If not linked, they still need to sign up / log in first
5. Laptop users keep using the normal website

Already prepared in code:

- Backend checks Telegram Mini App data and starts a session: `POST /api/auth/telegram-mini-app`
- Relay-Web signs in when opened from Telegram
- Signup bot can show **Open Relay** after confirm, once the site is HTTPS
- Notification links can open the Mini App

Still needed from the team:

- Public website URL
- BotFather: set Mini App URL to that website
- After HTTPS: run bot setup so the menu button and webhook point at production

Mini App is shared work:

| Owner | Mini App work |
| :--- | :--- |
| Frontend | Layout inside Telegram, mobile review flow, player on a phone |
| Backend | HTTPS hosting, Telegram login check, bot webhook, notification links |

---

## 4. Transcode worker without 24/7

Playback currently waits for a 1280p review copy. The worker polls Postgres every 5 seconds. If nothing is running, uploads stay on **processing**.

Transcoding still has to run somewhere. It does **not** have to sit idle all day.

### Recommended: GitHub Actions, only after upload

1. Editor finishes upload
2. API queues the job, same as now
3. API starts a GitHub Action
4. Action installs `ffmpeg`, builds review copy + thumbnail, uploads to R2, marks the video ready
5. Action exits
6. Notification can go out after the review copy is ready

Why this fits:

- Free for a small team
- Private GitHub Free includes about **2,000 Linux minutes / month**
- Repo already uses GitHub Actions
- Nothing runs between uploads

Limits:

- Reviewers may wait **1–2 minutes** before the job starts
- Very large files, up to 5 GB, can be tight on runner disk
- Supabase and R2 secrets must be stored in GitHub
- If monthly minutes run out, transcoding stops until next month unless billing is enabled

### Options we should not pick for now

| Option | Why not |
| :--- | :--- |
| Skip transcoding and play the original | iPhone `.mov` / HEVC often fails in Chrome. Large files are slow |
| Transcode in the browser | 5 GB files and phones crash easily |
| Cloudflare Media Transformations | Input under 100 MB, output around 60 seconds, expects H.264 MP4 already |
| Cloudflare Stream | No free tier. Storage starts at $5 / month |
| Always-on VM | Works, but that is the 24/7 machine we are trying to avoid |

Keep the current `ffmpeg` worker code. Change **when** it runs.

---

## 5. Decisions for the team

Please confirm:

1. **Hosting:** Vercel for website + API? Yes / No
2. **Transcode:** GitHub Actions on upload, instead of a 24/7 worker? Yes / No
3. **Mini App URL:** which public website URL should BotFather use?
4. **Delay:** is 1–2 minutes extra wait after upload acceptable for reviewers?
5. **Scope:** laptop website stays, Mini App is the Telegram / phone entry. Agree?

---

## 6. Suggested order

1. Team agrees on hosting and transcode approach
2. Deploy Relay-Web and Relay API to Vercel
3. Point BotFather at the website HTTPS URL
4. Wire upload-complete to a GitHub Action for `ffmpeg`
5. Test on a phone: signup, open Mini App, watch, comment, approve
6. Turn off laptop workers after the hosted path works

---

## 7. Short version

- Supabase and R2 already stay up
- Website and API should go to Vercel so Telegram can open Relay
- Mini App code is ready locally, blocked on HTTPS
- Transcoding can run on GitHub Actions only when someone uploads, so no laptop and no 24/7 VM
