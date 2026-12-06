# Deskora (v0)

**Deskora** is a zero-server personal desktop productivity hub built with vanilla HTML, CSS, and JavaScript, persisted in `localStorage`, and protected by role-based access control (`admin`, `staff`, `user`).

## Features in Version 0

- **Authentication & Role-Based Access Control (RBAC)** ([src/auth.js](src/auth.js))
  - Sign in, sign up, or use 1-click demo accounts.
  - **Admin**: Full access to all modules, user creation, role assignment, account suspension, JSON backup import/export, demo reset, and audit logs.
  - **Staff**: Personal workspace + shared team tasks, notes, events, and files + read-only team directory.
  - **User**: Personal workspace + read-only access to shared team resources.
- **Dashboard** ([src/views/dashboard.js](src/views/dashboard.js)) — Daily overview, live KPIs, quick capture for tasks/notes, priority task toggle, upcoming schedule, and pinned notes.
- **Tasks** ([src/views/tasks.js](src/views/tasks.js)) — List and Kanban board views with status, priority, due dates, tags, scope (`Personal` / `Shared`), and search/filtering.
- **Notes** ([src/views/notes.js](src/views/notes.js)) — Folder-organized Markdown notes with Write / Split / Preview modes, pin support, word counter, and `.md` export.
- **Focus Timer** ([src/views/timer.js](src/views/timer.js)) — Pomodoro, Deep Work, Break, and custom minute presets with circular progress ring, optional task linking, sidebar mini-widget, Web Audio chime, and session history.
- **Calendar** ([src/views/calendar.js](src/views/calendar.js)) — Interactive monthly grid and daily agenda that displays both scheduled events and task due dates.
- **File Vault** ([src/views/files.js](src/views/files.js)) — Local file cabinet supporting drag-and-drop uploads (up to 512 KB per file in `localStorage`), in-app text/code/markdown file creation, image/text preview, and download.
- **Command Palette (`Ctrl+K`) & Light/Dark Theme** ([src/app.js](src/app.js)).

## How to Run

No build step or server is required:

1. **Direct file open**: Double-click `index.html` (or open it in any modern browser).
2. **Optional local static server**:
   ```bash
   python -m http.server 8080
   ```
   Then visit `http://localhost:8080`.

## Demo Accounts

| Role  | Email              | Password   |
|-------|--------------------|------------|
| Admin | `alex@deskora.app` | `admin123` |
| Staff | `sam@deskora.app`  | `staff123` |
| User  | `jamie@deskora.app`| `user123`  |
