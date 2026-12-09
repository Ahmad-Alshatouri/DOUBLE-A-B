Team: TeamName
## Muhammed ALTHIAB 
person 3 . Dashboard widgets + Focus timer 
# Deskora (v1)

**Deskora** is a shared multi-user desktop productivity hub powered by a zero-dependency Python 3 + SQLite backend (`server/app.py`) and a bilingual (`EN` / `TR`), themed (`Light` / `Dark`) web interface.

## What's New in Version 1

- **Login & Role-Based UI Permissions (`Admin`, `Member`, `Viewer`)**
  - **Admin**: Full access, user & role management, JSON import/export, demo reset.
  - **Member**: Shared & personal tasks, assignees, comments, `@mentions`, notes, calendar, files, JSON export.
  - **Viewer**: Read-only observer — creation, editing, commenting, upload, and delete controls are automatically hidden in the UI and enforced (`403 Forbidden`) by the backend.
- **Shared Tasks with Assignees, Comments & `@Mentions`**
  - Assign tasks to teammates, discuss in threaded comments, and type `@username` (e.g. `@alex`, `@sam`, `@jamie`) to notify teammates.
- **Tasks & Calendar**
  - Drag tasks between Kanban columns or reorder them within a column. Tasks support labels, checkable subtasks, overdue highlighting, and daily, weekly, monthly, or yearly repeats. Completing a recurring task creates its next occurrence with unchecked subtasks.
  - The Calendar shows events and dated tasks. Drag editable tasks to reschedule them, or change the due date in the task editor. The sidebar counts open tasks and upcoming calendar items.
  - Enter a phrase such as `Draft the release notes by Friday #work` and select **Review Task** to check the proposed fields. The editor's **Break Down Task** action suggests subtasks. Assistance uses an available on-device browser model with a local rules fallback.
- **Activity Feed & Notifications**
  - Live workspace activity stream ([src/views/activity.js](src/views/activity.js)) and topbar notification bell with unread counts and direct task deep-links.
- **Settings, Light/Dark Theme, Turkish/English (`TR`/`EN`) Toggle & Export/Import**
  - Full UI translation ([src/i18n.js](src/i18n.js)), persisted theme/language preferences, and JSON backup import/export ([src/views/settings.js](src/views/settings.js)).
- **Shared SQLite Backend & Deployment**
  - SQLite schema ([server/schema.sql](server/schema.sql)), REST API ([server/app.py](server/app.py)), Docker ([Dockerfile](Dockerfile)), Render blueprint ([render.yaml](render.yaml)), and [DEPLOYMENT.md](DEPLOYMENT.md).

## Quick Start

```bash
python server/app.py
```

Then open `http://127.0.0.1:8000`.

## Demo Accounts

| Role | Handle | Email | Password |
|------|--------|-------|----------|
| Admin | `@alex` | `alex@deskora.app` | `admin123` |
| Member | `@sam` | `sam@deskora.app` | `member123` |
| Viewer | `@jamie` | `jamie@deskora.app` | `viewer123` |
