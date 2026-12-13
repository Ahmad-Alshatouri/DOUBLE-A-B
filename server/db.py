"""Deskora v1 — SQLite database helper, password hashing, and seed setup."""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import secrets
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

BASE_DIR = Path(__file__).resolve().parent
SCHEMA_PATH = BASE_DIR / "schema.sql"
DEFAULT_DB_PATH = Path(os.environ.get("DESKORA_DB_PATH", str(BASE_DIR / "deskora.db")))
NEW_YEAR_EVENTS = (
    ("evt_new_year_eve_2026", "Last Day of the Year 🎉", "2026-12-31"),
    ("evt_new_year_day_2027", "First Day of the Year — Holiday 🎊", "2027-01-01"),
)


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def iso_day(offset_days: int = 0) -> str:
    return (datetime.now(timezone.utc) + timedelta(days=offset_days)).strftime("%Y-%m-%d")


def uid(prefix: str = "") -> str:
    token = secrets.token_hex(5)
    return f"{prefix}_{token}" if prefix else token


def hash_password(password: str, salt: str | None = None) -> str:
    salt = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt.encode("utf-8"),
        120_000,
    ).hex()
    return f"{salt}${digest}"


def verify_password(password: str, stored_hash: str) -> bool:
    if "$" not in stored_hash:
        return False
    salt, expected = stored_hash.split("$", 1)
    candidate = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt.encode("utf-8"),
        120_000,
    ).hex()
    return hmac.compare_digest(candidate, expected)


def get_connection(db_path: Path | str | None = None) -> sqlite3.Connection:
    path = Path(db_path) if db_path else DEFAULT_DB_PATH
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def add_new_year_events(conn: sqlite3.Connection, owner_id: str) -> None:
    now = utc_now_iso()
    for event_id, title, day in NEW_YEAR_EVENTS:
        conn.execute(
            """
            INSERT INTO events (id, title, date, start_time, end_time, category, notes, scope, owner_id, created_at)
            SELECT ?, ?, ?, '', '', 'personal', '', 'shared', ?, ?
            WHERE NOT EXISTS (SELECT 1 FROM events WHERE id = ? OR (title = ? AND date = ?))
            """,
            (event_id, title, day, owner_id, now, event_id, title, day),
        )


def init_db(db_path: Path | str | None = None, seed: bool = True) -> None:
    conn = get_connection(db_path)
    try:
        schema_sql = SCHEMA_PATH.read_text(encoding="utf-8")
        conn.executescript(schema_sql)
        conn.execute("BEGIN IMMEDIATE")
        task_columns = {row["name"] for row in conn.execute("PRAGMA table_info(tasks)")}
        task_additions = {
            "subtasks_json": "TEXT NOT NULL DEFAULT '[]'",
            "linked_note_ids_json": "TEXT NOT NULL DEFAULT '[]'",
            "linked_file_ids_json": "TEXT NOT NULL DEFAULT '[]'",
            "recurrence": "TEXT NOT NULL DEFAULT 'none'",
            "recurrence_day": "INTEGER NOT NULL DEFAULT 0",
            "next_occurrence_id": "TEXT NOT NULL DEFAULT ''",
            "board_order": "INTEGER",
            "completed_at": "TEXT",
        }
        for name, definition in task_additions.items():
            if name not in task_columns:
                conn.execute(f"ALTER TABLE tasks ADD COLUMN {name} {definition}")
        file_columns = {row["name"] for row in conn.execute("PRAGMA table_info(files)")}
        if "pinned" not in file_columns:
            conn.execute("ALTER TABLE files ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0")
        if seed:
            row = conn.execute("SELECT COUNT(*) AS cnt FROM users").fetchone()
            version = conn.execute("PRAGMA user_version").fetchone()[0]
            if row["cnt"] == 0:
                seed_demo_data(conn)
            elif version < 1:
                owner = conn.execute("SELECT id FROM users WHERE id = 'usr_admin_alex'").fetchone()
                if owner:
                    add_new_year_events(conn, owner["id"])
            if version < 1:
                conn.execute("PRAGMA user_version = 1")
        conn.commit()
    finally:
        conn.close()


def seed_demo_data(conn: sqlite3.Connection) -> None:
    now = utc_now_iso()
    today = iso_day(0)
    tomorrow = iso_day(1)
    plus3 = iso_day(3)
    minus1 = iso_day(-1)

    admin_id = "usr_admin_alex"
    member_id = "usr_member_sam"
    viewer_id = "usr_viewer_jamie"

    users = [
        (
            admin_id,
            "Alex Rivera",
            "alex",
            "alex@deskora.app",
            hash_password("admin123"),
            "admin",
            "Workspace Admin",
            1,
            "light",
            "en",
            now,
        ),
        (
            member_id,
            "Sam Chen",
            "sam",
            "sam@deskora.app",
            hash_password("member123"),
            "member",
            "Product Member",
            1,
            "light",
            "en",
            now,
        ),
        (
            viewer_id,
            "Jamie Park",
            "jamie",
            "jamie@deskora.app",
            hash_password("viewer123"),
            "viewer",
            "Stakeholder Viewer",
            1,
            "light",
            "en",
            now,
        ),
    ]
    conn.executemany(
        """
        INSERT INTO users (id, name, username, email, password_hash, role, title, active, theme, lang, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        users,
    )

    tasks = [
        (
            "tsk_1",
            "Finalize Deskora v1 database & deployment",
            "Review SQLite schema, Render/Docker config, and role permission matrix.",
            "in_progress",
            "high",
            today,
            json.dumps(["backend", "v1"]),
            json.dumps(["nte_2"]),
            json.dumps(["fil_2"]),
            "shared",
            admin_id,
            member_id,
            now,
            now,
        ),
        (
            "tsk_2",
            "Test @mention notifications across team",
            "Comment on shared tasks using @alex or @sam to confirm live notifications.",
            "todo",
            "urgent",
            tomorrow,
            json.dumps(["collab", "qa"]),
            json.dumps(["nte_1"]),
            json.dumps(["fil_1"]),
            "shared",
            member_id,
            admin_id,
            now,
            now,
        ),
        (
            "tsk_3",
            "Verify Viewer read-only UI restrictions",
            "Confirm Viewer cannot create, edit, or delete tasks, notes, or files.",
            "todo",
            "medium",
            plus3,
            json.dumps(["rbac", "security"]),
            json.dumps([]),
            json.dumps([]),
            "shared",
            admin_id,
            viewer_id,
            now,
            now,
        ),
        (
            "tsk_4",
            "Archive v0 local prototype checklist",
            "All v0 local features migrated cleanly to v1 shared workspace.",
            "done",
            "low",
            minus1,
            json.dumps(["cleanup"]),
            json.dumps([]),
            json.dumps([]),
            "shared",
            member_id,
            member_id,
            now,
            now,
        ),
    ]
    conn.executemany(
        """
        INSERT INTO tasks (id, title, description, status, priority, due_date, tags_json, linked_note_ids_json, linked_file_ids_json, scope, owner_id, assignee_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        tasks,
    )

    comments = [
        (
            "cmt_1",
            "tsk_1",
            admin_id,
            "Schema is live in SQLite. @sam please verify the shared task comments and assignment flow!",
            json.dumps([member_id]),
            now,
        ),
        (
            "cmt_2",
            "tsk_1",
            member_id,
            "On it @alex! Also tagging @jamie so they can inspect it in Viewer mode.",
            json.dumps([admin_id, viewer_id]),
            now,
        ),
    ]
    conn.executemany(
        """
        INSERT INTO task_comments (id, task_id, author_id, body, mentions_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        comments,
    )

    notes = [
        (
            "nte_1",
            "Deskora v1 Shared Workspace Guide",
            "# Deskora v1\n\nWelcome to the **shared multi-user workspace**.\n\n## Roles\n- **Admin**: Full workspace control & user management\n- **Member**: Collaborate on shared tasks, comments, notes, files\n- **Viewer**: Read-only access across shared modules\n\n> Try switching language (**EN / TR**) or theme (**Light / Dark**) in **Settings**.",
            "Shared",
            json.dumps(["guide", "v1"]),
            1,
            "shared",
            admin_id,
            now,
            now,
        ),
        (
            "nte_2",
            "Backend & Deployment Notes",
            "## Stack\n- Python 3 HTTP REST API + SQLite (`server/deskora.db`)\n- Docker & Render ready (`Dockerfile`, `render.yaml`)\n- Full JSON Export/Import in Settings",
            "Work",
            json.dumps(["ops", "deploy"]),
            0,
            "shared",
            member_id,
            now,
            now,
        ),
        (
            "nte_3",
            "Q4 Release Planning Meeting",
            "# Q4 Release Planning Meeting\n\nDiscussed final milestones for the Notes & File Vault update and team QA schedule.\n\n## Decisions\n- Keep shared SQLite sync and offline fallback aligned\n- Attach reference specs directly to Kanban and list task cards\n\n## Action Items\n- [ ] Finalize QA checklist for file previews by Friday\n- [ ] Need to review shared permissions with Sam tomorrow\n- [ ] Urgent: Update onboarding guide with shortcut examples today\n- Schedule 30-minute stakeholder walkthrough next week",
            "Meeting Notes",
            json.dumps(["meeting", "release", "q4"]),
            0,
            "shared",
            admin_id,
            now,
            now,
        ),
    ]
    conn.executemany(
        """
        INSERT INTO notes (id, title, content, folder, tags_json, pinned, scope, owner_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        notes,
    )

    events = [
        (
            "evt_1",
            "v1 Architecture Sync",
            today,
            "10:00",
            "10:45",
            "meeting",
            "Walk through RBAC roles, comments, and deployment.",
            "shared",
            admin_id,
            now,
        ),
        (
            "evt_2",
            "Deep Work: Backend QA",
            tomorrow,
            "14:00",
            "15:30",
            "focus",
            "End-to-end API & UI verification.",
            "shared",
            member_id,
            now,
        ),
        (
            "evt_3",
            "Release Deployment Window",
            plus3,
            "16:00",
            "17:00",
            "deadline",
            "Deploy shared Deskora v1 instance.",
            "shared",
            admin_id,
            now,
        ),
    ]
    conn.executemany(
        """
        INSERT INTO events (id, title, date, start_time, end_time, category, notes, scope, owner_id, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        events,
    )
    add_new_year_events(conn, admin_id)

    files = [
        (
            "fil_1",
            "deskora-v1-roles.md",
            "Shared Resources",
            "text/markdown",
            224,
            0,
            "# Deskora v1 Role Matrix\n\n- **Admin**: Full access + user management + reset/import\n- **Member**: Create/edit shared & personal items, comment & @mention\n- **Viewer**: Read-only access (UI hides write/delete actions)\n",
            json.dumps(["rbac", "docs"]),
            1,
            "shared",
            admin_id,
            now,
            now,
        ),
        (
            "fil_2",
            "deployment-env.example",
            "Code & Snippets",
            "text/plain",
            116,
            0,
            "PORT=8000\nDESKORA_DB_PATH=./server/deskora.db\nDESKORA_SECRET=change-me-in-production\n",
            json.dumps(["deploy"]),
            0,
            "shared",
            member_id,
            now,
            now,
        ),
    ]
    conn.executemany(
        """
        INSERT INTO files (id, name, folder, mime_type, size, is_data_url, content, tags_json, pinned, scope, owner_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        files,
    )

    conn.execute(
        """
        INSERT INTO timer_sessions (id, user_id, mode, minutes, task_id, completed_at)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        ("tmr_1", admin_id, "Pomodoro", 25, "tsk_1", now),
    )

    notifications = [
        (
            "ntf_1",
            member_id,
            admin_id,
            "mention",
            "Alex Rivera mentioned you",
            "@sam please verify the shared task comments and assignment flow!",
            "task",
            "tsk_1",
            0,
            now,
        ),
        (
            "ntf_2",
            viewer_id,
            member_id,
            "mention",
            "Sam Chen mentioned you",
            "Also tagging @jamie so they can inspect it in Viewer mode.",
            "task",
            "tsk_1",
            0,
            now,
        ),
        (
            "ntf_3",
            admin_id,
            member_id,
            "task_assigned",
            "Task assigned to you",
            "Test @mention notifications across team",
            "task",
            "tsk_2",
            0,
            now,
        ),
    ]
    conn.executemany(
        """
        INSERT INTO notifications (id, user_id, actor_id, type, title, message, entity_type, entity_id, is_read, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        notifications,
    )

    activities = [
        (
            "act_1",
            admin_id,
            "Alex Rivera",
            "admin",
            "WORKSPACE_INITIALIZED",
            "workspace",
            "v1",
            "Deskora v1 Shared Workspace",
            "Initialized SQLite schema with Admin, Member, and Viewer accounts",
            now,
        ),
        (
            "act_2",
            admin_id,
            "Alex Rivera",
            "admin",
            "COMMENT_MENTION",
            "task",
            "tsk_1",
            "Finalize Deskora v1 database & deployment",
            "Mentioned @sam in a task comment",
            now,
        ),
        (
            "act_3",
            member_id,
            "Sam Chen",
            "member",
            "TASK_ASSIGNED",
            "task",
            "tsk_2",
            "Test @mention notifications across team",
            "Assigned to Alex Rivera",
            now,
        ),
    ]
    conn.executemany(
        """
        INSERT INTO activity_feed (id, actor_id, actor_name, actor_role, action, entity_type, entity_id, target_label, details, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        activities,
    )
