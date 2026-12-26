# Relay — Project Overview & Architecture Guide

> A presentation-ready reference covering what Relay does, how the system fits together, how the 2-person team splits ownership, and how the MVP is scoped (M0–M5).

---

## 1. What is Relay?

**Relay** is a video review and approval portal built for production teams shipping videos in **batches** (e.g., campaign teasers, walkthroughs, social cutdowns).

### The Problem
Video teams typically bounce between Google Drive/WeTransfer links, messy chat threads, and spreadsheets to track which cut is ready, what needs fixing at `00:12.5`, and whether a video is approved.

### How Relay Solves It
- **Batch-first workflow:** Editors group deliverables into a batch and upload multiple videos at once directly to cloud storage.
- **Instant web playback:** A background `ffmpeg` worker automatically generates lightweight web proxies, thumbnails, and metadata—with retry handling and an external transcode fallback.
- **Frame-accurate feedback:** Reviewers watch ready cuts with multi-language subtitles, leave timestamped threaded comments, and submit clear review decisions (`approved` / `revisions`).
- **Low-noise Telegram alerts:** A transactional notification outbox notifies the team on Telegram with strict anti-spam rules (**1 message per batch ready**, **5-minute batching for comments**).

---

## 2. High-Level System Architecture

```mermaid
flowchart LR
  subgraph Client["Next.js Web App (Frontend Owner)"]
    UI["Review UI & Video Player"]
  end

  subgraph API["Next.js API Routes (Backend Owner)"]
    Routes["app/api/* (Writes & Signed URLs)"]
  end

  subgraph Data["Supabase (Postgres + Auth + RLS)"]
    DB[("Postgres DB\nRLS-Protected Reads")]
    Outbox[("Notifications Outbox\n& Processing Jobs")]
  end

  subgraph Storage["Cloudflare R2"]
    R2[("Masters, Proxies,\nThumbnails, Subtitles")]
  end

  subgraph Workers["Background Workers (Backend Owner)"]
    FF["Transcode Worker\n(ffmpeg + External Fallback)"]
    TG["Notification Worker"]
  end

  Telegram["Telegram Chat / Topic"]

  UI -- "Direct reads (supabase-js + RLS)" --> DB
  UI -- "Mutations & signed playback URLs" --> Routes
  UI -- "Direct multipart PUT (presigned URLs)" --> R2
  UI -- "Signed GET (proxy, thumb, VTT)" --> R2

  Routes -- "service_role writes" --> DB
  Routes -- "Enqueue jobs & outbox events" --> Outbox
  Routes -- "Presign upload / playback URLs" --> R2

  FF -- "Claim jobs (SKIP LOCKED)" --> Outbox
  FF -- "Read master / write proxy & thumb" --> R2
  FF -- "Update version state -> ready/failed" --> DB

  TG -- "Poll due events (SKIP LOCKED)" --> Outbox
  TG -- "Send batched alerts" --> Telegram
```

### Key Architectural Pattern: Reads vs. Writes Split
1. **Direct Client Reads (`supabase-js` + RLS):** Listing projects, batches, videos, versions, and comments goes straight from the browser to Supabase, enforced by strict Row-Level Security (RLS) policies per user role. No boilerplate `GET` endpoints needed.
2. **Server-Mediated Writes (`apps/web/src/app/api/*`):** Every action with side effects (creating batches, presigning R2 uploads, completing/retrying uploads, posting/resolving comments, changing approval status, uploading subtitles, minting signed playback URLs) goes through Next.js API routes using `service_role`. Direct client `INSERT`/`UPDATE`/`DELETE` is locked down at the database privilege layer.
3. **Direct-to-R2 Media Transfer:** Large video files never pass through the Next.js server. The API issues presigned R2 multipart upload URLs and time-limited signed playback URLs.

---

## 3. End-to-End Workflow (Demo Script)

1. **Create Batch** — Editor creates a batch (`POST /api/batches`).
2. **Multipart Upload** — Editor selects multiple video files; `POST /api/uploads/init` creates `videos` + `video_versions` (`version_num = 1`, `state = 'uploading'`) and returns presigned R2 part URLs. Browser uploads chunks straight to R2.
3. **Complete & Transcode** — Browser sends ETags to `POST /api/uploads/complete`. Version flips to `processing`, a transcode job is queued, and the `ffmpeg` worker generates the web proxy, thumbnail, and metadata (width, height, fps, duration). If transcoding fails after retries, state becomes `failed` and the editor can trigger `POST /api/uploads/retry`.
4. **Batch Ready Alert** — Once ready, the outbox enqueues a `batch_ready` notification (enforced to **1 message per batch**).
5. **Playback & Review** — Reviewer opens the video; `GET /api/playback/[versionId]` returns signed URLs for the proxy, thumbnail, and subtitle tracks.
6. **Timestamped Feedback** — Reviewer leaves timestamped comments (`POST /api/comments`) and resolves threads (`PATCH /api/comments/[id]`). Comment notifications are coalesced into a **5-minute digest** before sending to Telegram.
7. **Approval Decision** — Reviewer approves or requests revisions (`POST /api/status`), updating the video's review status and recording the decision.

---

## 4. Team Split & Ownership (2-Person Split)

| Area | Owner | Responsibilities |
| :--- | :--- | :--- |
| **Frontend UI** | Frontend Engineer | Next.js pages, video player, timeline comments UI, uploader client, auth screens, direct `supabase-js` read queries |
| **Backend & Infra** | Backend & Infra Engineer | Supabase schema/migrations/RLS/seed, Next.js `app/api/*` routes, Cloudflare R2 presigning, `ffmpeg` worker (+ fallback interface), Telegram notifications outbox, `@relay/shared` types |

### Sync Rule
Any database schema change or API payload change **must** update TypeScript types in `packages/shared` (`@relay/shared`) so frontend and backend stay type-safe against a single source of truth.

---

## 5. Repository Structure

```text
relay/
├── apps/
│   └── web/
│       └── src/app/api/          # Next.js API routes (backend-owned writes & signed URLs)
├── packages/
│   └── shared/                   # @relay/shared — DB types, enums, and Agreed API Contract
│       └── src/
│           ├── enums.ts
│           ├── database.types.ts
│           ├── api.types.ts
│           └── index.ts
├── supabase/
│   ├── config.toml               # Local Supabase configuration
│   ├── migrations/               # SQL schema + strict RLS policy migrations
│   ├── seed.sql                  # 1 project, role users, 1 batch, 3 fake ready videos
│   └── tests/
│       └── rls_isolation.sql     # Automated rolled-back SQL verification of role isolation
├── workers/                      # ffmpeg transcode worker + Telegram outbox worker
├── docs/
│   ├── PROJECT_OVERVIEW.md       # This document
│   └── schema-review/            # Interactive local HTML deck + ER diagram (`npm run schema:review`)
├── ER-diagram-draft.pdf          # Team ER diagram draft (30 Nov 2026)
├── .env.example                  # Backend/infra environment variables template
└── package.json                  # npm workspaces root + DB/typecheck scripts
```

---

## 6. Database Schema & Security Model

### Schema (21 tables — Cutroom level-2 diagram, 15 Dec 2026)

| Domain | Tables | Purpose |
| :--- | :--- | :--- |
| **People & Access** | `users`, `roles`, `user_roles` | One row per person (`id = auth.users.id`), the role list, and one role per person per project |
| **Projects & batches** | `projects`, `project_telegram_settings`, `review_batches` | Team space, the Telegram group for that project, and a batch of videos. Reviewers see a batch after `sent_for_review_at` |
| **Videos & files** | `videos`, `video_versions`, `video_uploads`, `video_files`, `subtitles` | The video, each version, upload progress, the stored original / review copy / thumbnail, and subtitle tracks |
| **Review** | `comments`, `comment_replies`, `comment_status_changes`, `review_decisions` | A comment, its replies, status history (`open` / `fixed` / `resolved`), and each approve / revisions click. `videos.status` follows the latest decision |
| **Background work** | `notification_types`, `notification_preferences`, `notifications`, `notification_deliveries`, `processing_jobs`, `converter_status` | Message kinds, per-project on/off switches, one event, each Telegram send, the transcode queue, and whether the converter is alive |

> A video finds its project through its batch. `deleted_at` is on `review_batches` and `videos`. `carried_from_id` is stored for a later version; copying comments forward is not built yet. Roles are assigned with SQL for now.

### Role-Based Access & RLS Isolation

| Role | Projects | People | Batches and videos | Jobs, notifications, Telegram settings | Direct DB writes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`admin`** | Own projects | Everyone in those projects | All non-deleted rows, including drafts | Can read | Denied (API only) |
| **`editor`** | Own projects | Everyone in those projects | All non-deleted rows, including drafts | Hidden | Denied (API only) |
| **`reviewer`** | Own projects | Everyone in those projects | Only batches that were sent for review, including ones still processing | Hidden | Denied (API only) |
| **Outsider / `anon`** | None | Only themselves (outsider) / none (anon) | None | Hidden | Denied |
| **`service_role`** | Full (API and workers) | Full | Full | Full | Full |

---

## 7. Agreed API Contract

All payloads and response types are exported from `@relay/shared` (`packages/shared/src/api.types.ts`):

| Method & Route | Request Payload | Response |
| :--- | :--- | :--- |
| `POST /api/batches` | `{ projectId, title }` | `{ batchId }` |
| `POST /api/batches/[batchId]/send` | — | `{ batchId, sentForReviewAt }` |
| `POST /api/uploads/init` | `{ batchId, files[{ name, size, type }] }` | `{ videos[{ videoId, versionId, uploadId, partUrls[] }] }` |
| `POST /api/uploads/complete` | `{ versionId, uploadId, parts[{ partNumber, etag }] }` | `{ state: 'processing' }` |
| `GET /api/playback/[versionId]` | — | `{ proxyUrl, thumbUrl, subtitles[{ lang, url }] }` |
| `POST /api/comments` | `{ versionId, body, timestampMs?, parentId? }` | `comment` |
| `PATCH /api/comments/[id]` | `{ status }` (`open`, `fixed` or `resolved`) | `comment` plus `status`. Editors set `open`/`fixed`; only reviewers and admins resolve a note or reopen a resolved one |
| `POST /api/status` | `{ videoId, versionId, decision, message? }` | `video` |
| `POST /api/subtitles` | `{ versionId, lang, file }` (multipart) | `subtitle` |
| `POST /api/uploads/retry` | `{ versionId }` | `{ state: 'processing' }` |
| `PATCH /api/me` | `{ fullName }` | `{ fullName }` |
| `PATCH` / `DELETE /api/projects/[projectId]/members/[userId]` | `{ role?, telegramUsername? }` / — | Admins only. Refuses to leave a project without an admin |
| `GET` / `POST` / `DELETE /api/projects/[projectId]/telegram` | — | Admins only: group status and add link / send a test message / disconnect |
| `DELETE /api/projects/[projectId]/invites` | `{ role }` | Admins only. Resets the shareable link of that role (reviewer or editor) |
| `POST /api/notifications/[id]/retry` | — | Admins only. Queues a message again if Telegram certainly never got it |
| `GET /api/telegram/status` | — | `{ [projectId]: { state, error } }` for the caller’s projects |

---

## 8. Milestones (M0–M5) & v2 Boundaries

| Milestone | Scope |
| :--- | :--- |
| **M0** | Monorepo workspaces, TypeScript config, `.env.example`, shared package setup |
| **M1** | Supabase schema migrations, strict RLS policies, isolation verification SQL, seed data (unblocks frontend), `@relay/shared` types |
| **M2** | Cloudflare R2 multipart presigned uploads (`/api/uploads/init`, `/complete`, `/retry`) + signed playback & subtitle URLs (`/api/playback/[versionId]`, `/api/subtitles`) |
| **M3** | `ffmpeg` transcode worker (proxy, thumbnail, metadata, retries, `failed` state, external provider fallback interface) |
| **M4** *(Core Finish Line)* | Review mutations (`/api/batches`, `/api/comments`, `/api/comments/[id]`, `/api/status`) integrated end-to-end with frontend |
| **M5** | Reliable Notifications Outbox + Telegram worker (1-message-per-batch & 5-minute comment batching) |

### Explicitly Deferred to v2 (Out of MVP Scope)
- Queue mode / playlist autoplay
- Multi-version comparison & comment carry-over (`carried_from_id`) — MVP starts at `version_num = 1`
- Public share links & external webhooks
- Automated storage cleanup / soft-delete purge jobs
- Role management UI (MVP assigns `user_roles` via manual SQL/admin)

---

## 9. Quick Presentation Guide (5-Minute Pitch Outline)

1. **0:00–0:45 · The Problem & Product:** Why batch video review breaks in chat + Drive, and how Relay streamlines upload → playback → timestamped comments → approval → Telegram alerts.
2. **0:45–1:45 · System Architecture:** Show the Reads-vs-Writes split (direct RLS reads via `supabase-js`, side-effecting writes through Next.js API routes, direct browser-to-R2 multipart uploads so video files never bottleneck the web server).
3. **1:45–2:45 · Database & Security:** Walk the 21-table design. Reviewers see a batch only after it is sent. Postgres claims transcode jobs with `FOR UPDATE SKIP LOCKED`, and comment pings share one Telegram delivery for five minutes.
4. **2:45–3:45 · Team Execution (2-Person Split):** Show how `@relay/shared` + seeded ready videos unblock frontend and backend to build in parallel from Day 1.
5. **3:45–5:00 · Scope Discipline (M0–M5):** Emphasize M4 as the core finish line, M5 for Telegram outbox polish, and clear v2 boundaries so MVP ships on time.

### Common Q&A Talking Points
- **"Why not route video uploads through the Next.js API?"** — Video masters are hundreds of MBs to GBs; presigned R2 multipart URLs let browsers upload directly to R2 with resumable parts and zero server memory/bandwidth bottlenecks.
- **"How do you prevent Telegram notification spam when reviewers leave 15 comments?"** — Comments on one video share one `notifications` row and one `notification_deliveries` row for five minutes. The count goes up on that row. A batch announcement is stored once.
- **"What happens if `ffmpeg` crashes or a codec fails?"** — `processing_jobs` uses `locked_at` / `locked_by`. A lock older than 30 minutes can be claimed again, up to the attempt limit. The upload then shows `failed`, and `POST /api/uploads/retry` queues it again. `converter_status` shows whether the converter is alive.
- **"How do you prevent a reviewer from seeing a batch that is not ready to send?"** — Reviewers can read a batch only after `sent_for_review_at` is set. Soft-deleted batches and videos stay hidden. Playback still requires a review copy. `supabase/tests/rls_isolation.sql` checks this.
