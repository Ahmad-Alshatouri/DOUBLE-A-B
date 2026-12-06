# Deskora v1 — Backend, Database Schema & Deployment Guide

## Architecture Overview

Deskora v1 runs a zero-dependency Python 3 HTTP REST API + SQLite database (`server/app.py`, `server/db.py`, `server/schema.sql`) that also serves the single-page frontend (`index.html`, `styles.css`, `src/`).

### Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `8000` | HTTP server port |
| `HOST` | `0.0.0.0` | Bind address |
| `DESKORA_DB_PATH` | `./server/deskora.db` | SQLite database file path |
| `DESKORA_SECRET` | Auto-generated in `server/.secret` | HMAC-SHA256 signing secret for bearer tokens |

## Database Schema

Defined in [server/schema.sql](server/schema.sql):

- `users` — Accounts, `@username` handles, PBKDF2-SHA256 password hashes, roles (`admin`, `member`, `viewer`), and per-user `theme` / `lang` preferences.
- `tasks` — Shared & personal tasks with status, priority, due date, tags, `owner_id`, and `assignee_id`.
- `task_comments` — Threaded task comments with parsed `mentions_json` user IDs.
- `notes`, `events`, `files`, `timer_sessions` — Shared & personal productivity records.
- `notifications` — Per-user unread/read alerts triggered by `@mentions`, task assignments, comments, and role updates.
- `activity_feed` — Workspace-wide chronological audit and collaboration stream.

## Running Locally (Team Wi-Fi / LAN)

```bash
python server/app.py
```

- Open `http://127.0.0.1:8000` on your machine.
- Teammates on the same Wi-Fi/LAN can open `http://<your-local-ip>:8000` and collaborate in real time against the shared SQLite database.

## Docker Deployment

```bash
docker build -t deskora-v1 .
docker run -d -p 8000:8000 -e DESKORA_SECRET="$(openssl rand -hex 32)" -v deskora_data:/data deskora-v1
```

## Render.com Blueprint

This repository includes [render.yaml](render.yaml) configured with a persistent `/data` disk and `/api/health` health check. Connect your GitHub repo to Render as a **Blueprint** to deploy.
