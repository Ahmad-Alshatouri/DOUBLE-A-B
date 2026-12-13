"""Deskora v1 — Shared Python REST API + SQLite + Static Web Server."""

from __future__ import annotations

import base64
import calendar
import hashlib
import hmac
import json
import mimetypes
import os
import re
import secrets
import sys
from datetime import date, timedelta
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urlparse

BASE_DIR = Path(__file__).resolve().parent
ROOT_DIR = BASE_DIR.parent

if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from server import db  # noqa: E402

SECRET_FILE = BASE_DIR / ".secret"
MENTION_RE = re.compile(r"@([a-zA-Z0-9._-]+)")
VALID_ROLES = {"admin", "member", "viewer"}


def get_secret() -> str:
    env_secret = os.environ.get("DESKORA_SECRET")
    if env_secret:
        return env_secret
    if SECRET_FILE.exists():
        return SECRET_FILE.read_text(encoding="utf-8").strip()
    generated = secrets.token_hex(32)
    SECRET_FILE.write_text(generated, encoding="utf-8")
    return generated


def sign_token(user_id: str) -> str:
    payload = base64.urlsafe_b64encode(
        json.dumps({"uid": user_id, "iat": db.utc_now_iso()}).encode("utf-8")
    ).decode("ascii")
    sig = hmac.new(get_secret().encode("utf-8"), payload.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{payload}.{sig}"


def verify_token(token: str) -> str | None:
    if not token or "." not in token:
        return None
    payload, sig = token.split(".", 1)
    expected = hmac.new(get_secret().encode("utf-8"), payload.encode("ascii"), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(sig, expected):
        return None
    try:
        data = json.loads(base64.urlsafe_b64decode(payload.encode("ascii")).decode("utf-8"))
        return data.get("uid")
    except Exception:
        return None


def public_user(row: Any) -> dict[str, Any]:
    return {
        "id": row["id"],
        "name": row["name"],
        "username": row["username"],
        "email": row["email"],
        "role": row["role"],
        "title": row["title"],
        "active": bool(row["active"]),
        "theme": row["theme"],
        "lang": row["lang"],
        "createdAt": row["created_at"],
    }


def make_username(conn, raw_name: str, email: str) -> str:
    base = re.sub(r"[^a-z0-9_]", "", (email.split("@")[0] or raw_name).lower()) or "member"
    candidate = base
    n = 1
    while conn.execute("SELECT 1 FROM users WHERE username = ?", (candidate,)).fetchone():
        n += 1
        candidate = f"{base}{n}"
    return candidate


def can_see(user: dict[str, Any], scope: str, owner_id: str, assignee_id: str | None = None) -> bool:
    if scope == "shared":
        return True
    if user["role"] == "admin":
        return owner_id == user["id"] or assignee_id == user["id"]
    return owner_id == user["id"] or assignee_id == user["id"]


def can_edit_item(user: dict[str, Any], scope: str, owner_id: str, assignee_id: str | None = None) -> bool:
    if user["role"] == "viewer":
        return False
    if user["role"] == "admin":
        return True
    return owner_id == user["id"] or scope == "shared" or assignee_id == user["id"]


def can_delete_item(user: dict[str, Any], scope: str, owner_id: str) -> bool:
    if user["role"] == "viewer":
        return False
    if user["role"] == "admin":
        return True
    return owner_id == user["id"]


def task_date(value: Any) -> date | None:
    if not isinstance(value, str):
        return None
    try:
        parsed = date.fromisoformat(value)
    except ValueError:
        return None
    return parsed if parsed.isoformat() == value else None


def task_labels(value: Any) -> list[str]:
    labels = []
    seen = set()
    if isinstance(value, list):
        for item in value:
            label = item.strip() if isinstance(item, str) else ""
            if label and label.casefold() not in seen:
                labels.append(label)
                seen.add(label.casefold())
    return labels


def id_list(value: Any) -> list[str]:
    if not isinstance(value, list):
        return []
    seen = set()
    out = []
    for item in value:
        text = str(item or "").strip()
        if text and text not in seen:
            seen.add(text)
            out.append(text)
    return out


def task_subtasks(value: Any) -> list[dict[str, Any]]:
    if not isinstance(value, list):
        return []
    result = []
    for item in value:
        if isinstance(item, str):
            item = {"title": item}
        if isinstance(item, dict) and isinstance(item.get("title"), str) and item["title"].strip():
            result.append({"title": item["title"].strip(), "done": item.get("done") is True})
    return result


def update_task_schedule(task: dict[str, Any], body: dict[str, Any]) -> None:
    due = task_date(body.get("dueDate", task.get("due_date")))
    due_date = due.isoformat() if due else ""
    repeat = body.get("recurrence", task.get("recurrence", "none"))
    if repeat not in ("daily", "weekly", "monthly", "yearly"):
        repeat = "none"
    if due_date != task.get("due_date") or repeat != task.get("recurrence"):
        task["recurrence_day"] = due.day if due else 0
    task["due_date"] = due_date
    task["recurrence"] = repeat
    if "subtasks" in body:
        task["subtasks_json"] = json.dumps(task_subtasks(body["subtasks"]))


def insert_task(conn, task: dict[str, Any]) -> None:
    task.setdefault("linked_note_ids_json", "[]")
    task.setdefault("linked_file_ids_json", "[]")
    conn.execute(
        """
        INSERT INTO tasks (id, title, description, status, priority, due_date, tags_json,
                           linked_note_ids_json, linked_file_ids_json, scope,
                           owner_id, assignee_id, created_at, updated_at, subtasks_json,
                           recurrence, recurrence_day, completed_at)
        VALUES (:id, :title, :description, :status, :priority, :due_date, :tags_json,
                :linked_note_ids_json, :linked_file_ids_json, :scope,
                :owner_id, :assignee_id, :created_at, :updated_at, :subtasks_json,
                :recurrence, :recurrence_day, :completed_at)
        """,
        task,
    )


def add_next_occurrence(conn, task: dict[str, Any], previous_status: str, completion: Any) -> None:
    repeat = task["recurrence"]
    if previous_status == "done" or task["status"] != "done" or repeat == "none" or task.get("next_occurrence_id"):
        return
    current = task_date(task["due_date"]) or task_date(completion) or date.fromisoformat(db.iso_day())
    anchor = task["recurrence_day"] or current.day
    try:
        if repeat in ("daily", "weekly"):
            next_date = current + timedelta(days=1 if repeat == "daily" else 7)
        else:
            months = current.year * 12 + current.month - 1 + (12 if repeat == "yearly" else 1)
            year, month = divmod(months, 12)
            month += 1
            next_date = date(year, month, min(anchor, calendar.monthrange(year, month)[1]))
    except (ValueError, OverflowError):
        return
    successor = {
        **task,
        "id": db.uid("tsk"),
        "status": "todo",
        "due_date": next_date.isoformat(),
        "recurrence_day": anchor,
        "subtasks_json": json.dumps([
            {"title": subtask["title"], "done": False}
            for subtask in json.loads(task["subtasks_json"])
        ]),
        "created_at": task["updated_at"],
        "completed_at": None,
    }
    insert_task(conn, successor)
    conn.execute("UPDATE tasks SET next_occurrence_id = ? WHERE id = ?", (successor["id"], task["id"]))


def reorder_task(conn, user: dict[str, Any], task: dict[str, Any], before: Any) -> None:
    rows = conn.execute(
        """SELECT id, scope, owner_id, assignee_id FROM tasks WHERE status = ? AND id != ?
           ORDER BY board_order IS NULL, board_order, updated_at DESC, id""",
        (task["status"], task["id"]),
    ).fetchall()
    ids = [row["id"] for row in rows]
    insertion = next((
        index for index, row in enumerate(rows)
        if row["id"] == before and can_see(user, row["scope"], row["owner_id"], row["assignee_id"])
    ), len(ids))
    ids.insert(insertion, task["id"])
    conn.executemany("UPDATE tasks SET board_order = ? WHERE id = ?", enumerate(ids, 1))


def record_activity(
    conn,
    actor: dict[str, Any],
    action: str,
    entity_type: str,
    entity_id: str,
    target_label: str,
    details: str = "",
) -> None:
    conn.execute(
        """
        INSERT INTO activity_feed (id, actor_id, actor_name, actor_role, action, entity_type, entity_id, target_label, details, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            db.uid("act"),
            actor["id"],
            actor["name"],
            actor["role"],
            action,
            entity_type,
            entity_id,
            target_label,
            details,
            db.utc_now_iso(),
        ),
    )


def create_notification(
    conn,
    user_id: str | None,
    actor_id: str | None,
    ntype: str,
    title: str,
    message: str,
    entity_type: str = "",
    entity_id: str = "",
) -> None:
    if not user_id or user_id == actor_id:
        return
    conn.execute(
        """
        INSERT INTO notifications (id, user_id, actor_id, type, title, message, entity_type, entity_id, is_read, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
        """,
        (
            db.uid("ntf"),
            user_id,
            actor_id,
            ntype,
            title,
            message,
            entity_type,
            entity_id,
            db.utc_now_iso(),
        ),
    )


def build_workspace_payload(conn, current_user: dict[str, Any]) -> dict[str, Any]:
    users = [public_user(r) for r in conn.execute("SELECT * FROM users ORDER BY created_at ASC").fetchall()]

    comments_by_task: dict[str, list[dict[str, Any]]] = {}
    for c in conn.execute("SELECT * FROM task_comments ORDER BY created_at ASC").fetchall():
        comments_by_task.setdefault(c["task_id"], []).append(
            {
                "id": c["id"],
                "taskId": c["task_id"],
                "authorId": c["author_id"],
                "body": c["body"],
                "mentions": json.loads(c["mentions_json"] or "[]"),
                "createdAt": c["created_at"],
            }
        )

    tasks = []
    for t in conn.execute("SELECT * FROM tasks ORDER BY updated_at DESC").fetchall():
        if can_see(current_user, t["scope"], t["owner_id"], t["assignee_id"]):
            tasks.append(
                {
                    "id": t["id"],
                    "title": t["title"],
                    "description": t["description"],
                    "status": t["status"],
                    "priority": t["priority"],
                    "dueDate": t["due_date"],
                    "tags": json.loads(t["tags_json"] or "[]"),
                    "linkedNoteIds": json.loads(t["linked_note_ids_json"] or "[]"),
                    "linkedFileIds": json.loads(t["linked_file_ids_json"] or "[]"),
                    "subtasks": json.loads(t["subtasks_json"] or "[]"),
                    "recurrence": t["recurrence"],
                    "recurrenceDay": t["recurrence_day"],
                    "nextOccurrenceId": t["next_occurrence_id"],
                    "boardOrder": t["board_order"],
                    "completedAt": t["completed_at"],
                    "scope": t["scope"],
                    "ownerId": t["owner_id"],
                    "assigneeId": t["assignee_id"],
                    "comments": comments_by_task.get(t["id"], []),
                    "createdAt": t["created_at"],
                    "updatedAt": t["updated_at"],
                }
            )

    notes = []
    for n in conn.execute("SELECT * FROM notes ORDER BY pinned DESC, updated_at DESC").fetchall():
        if can_see(current_user, n["scope"], n["owner_id"]):
            notes.append(
                {
                    "id": n["id"],
                    "title": n["title"],
                    "content": n["content"],
                    "folder": n["folder"],
                    "tags": json.loads(n["tags_json"] or "[]"),
                    "pinned": bool(n["pinned"]),
                    "scope": n["scope"],
                    "ownerId": n["owner_id"],
                    "createdAt": n["created_at"],
                    "updatedAt": n["updated_at"],
                }
            )

    events = []
    for e in conn.execute("SELECT * FROM events ORDER BY date ASC, start_time ASC").fetchall():
        if can_see(current_user, e["scope"], e["owner_id"]):
            events.append(
                {
                    "id": e["id"],
                    "title": e["title"],
                    "date": e["date"],
                    "startTime": e["start_time"],
                    "endTime": e["end_time"],
                    "category": e["category"],
                    "notes": e["notes"],
                    "scope": e["scope"],
                    "ownerId": e["owner_id"],
                    "createdAt": e["created_at"],
                }
            )

    files = []
    for f in conn.execute("SELECT * FROM files ORDER BY pinned DESC, updated_at DESC").fetchall():
        if can_see(current_user, f["scope"], f["owner_id"]):
            files.append(
                {
                    "id": f["id"],
                    "name": f["name"],
                    "folder": f["folder"],
                    "mimeType": f["mime_type"],
                    "size": f["size"],
                    "isDataUrl": bool(f["is_data_url"]),
                    "content": f["content"],
                    "tags": json.loads(f["tags_json"] or "[]"),
                    "pinned": bool(f["pinned"]),
                    "scope": f["scope"],
                    "ownerId": f["owner_id"],
                    "createdAt": f["created_at"],
                    "updatedAt": f["updated_at"],
                }
            )

    sessions = [
        {
            "id": s["id"],
            "userId": s["user_id"],
            "mode": s["mode"],
            "minutes": s["minutes"],
            "taskId": s["task_id"],
            "completedAt": s["completed_at"],
        }
        for s in conn.execute(
            "SELECT * FROM timer_sessions WHERE user_id = ? ORDER BY completed_at DESC LIMIT 50",
            (current_user["id"],),
        ).fetchall()
    ]

    notifications = [
        {
            "id": n["id"],
            "userId": n["user_id"],
            "actorId": n["actor_id"],
            "type": n["type"],
            "title": n["title"],
            "message": n["message"],
            "entityType": n["entity_type"],
            "entityId": n["entity_id"],
            "isRead": bool(n["is_read"]),
            "createdAt": n["created_at"],
        }
        for n in conn.execute(
            "SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 60",
            (current_user["id"],),
        ).fetchall()
    ]

    activity = [
        {
            "id": a["id"],
            "actorId": a["actor_id"],
            "actorName": a["actor_name"],
            "actorRole": a["actor_role"],
            "action": a["action"],
            "entityType": a["entity_type"],
            "entityId": a["entity_id"],
            "targetLabel": a["target_label"],
            "details": a["details"],
            "createdAt": a["created_at"],
        }
        for a in conn.execute(
            "SELECT * FROM activity_feed ORDER BY created_at DESC LIMIT 120"
        ).fetchall()
    ]

    return {
        "schemaVersion": 2,
        "users": users,
        "tasks": tasks,
        "notes": notes,
        "events": events,
        "files": files,
        "timerSessions": sessions,
        "notifications": notifications,
        "activityFeed": activity,
    }


class DeskoraHandler(BaseHTTPRequestHandler):
    server_version = "DeskoraHTTP/1.0"

    def log_message(self, format: str, *args: Any) -> None:
        # Quiet clean request logging unless DESKORA_VERBOSE=1
        if os.environ.get("DESKORA_VERBOSE") == "1":
            super().log_message(format, *args)

    def send_json(self, status: int, data: Any) -> None:
        raw = json.dumps(data).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def read_json(self) -> dict[str, Any]:
        length = int(self.headers.get("Content-Length", "0") or "0")
        if length <= 0:
            return {}
        if length > 4 * 1024 * 1024:
            raise ValueError("Payload too large")
        body = self.rfile.read(length).decode("utf-8")
        return json.loads(body) if body else {}

    def get_auth_user(self, conn) -> dict[str, Any] | None:
        header = self.headers.get("Authorization", "")
        if not header.startswith("Bearer "):
            return None
        uid = verify_token(header[7:].strip())
        if not uid:
            return None
        row = conn.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
        if not row or not row["active"]:
            return None
        return public_user(row)

    def require_auth(self, conn) -> dict[str, Any] | None:
        user = self.get_auth_user(conn)
        if not user:
            self.send_json(HTTPStatus.UNAUTHORIZED, {"error": "Authentication required"})
            return None
        return user

    def require_non_viewer(self, user: dict[str, Any]) -> bool:
        if user["role"] == "viewer":
            self.send_json(HTTPStatus.FORBIDDEN, {"error": "Viewer role is read-only"})
            return False
        return True

    # ------------------------------------------------------------------
    # HTTP Methods
    # ------------------------------------------------------------------
    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        if path.startswith("/api/"):
            conn = db.get_connection(getattr(self.server, "db_path", None))
            try:
                self.handle_api_get(conn, path)
            finally:
                conn.close()
            return

        self.serve_static(path)

    def do_POST(self) -> None:
        self._dispatch_write("POST")

    def do_PATCH(self) -> None:
        self._dispatch_write("PATCH")

    def do_DELETE(self) -> None:
        self._dispatch_write("DELETE")

    def _dispatch_write(self, method: str) -> None:
        parsed = urlparse(self.path)
        path = parsed.path
        if not path.startswith("/api/"):
            self.send_json(HTTPStatus.NOT_FOUND, {"error": "Not found"})
            return

        conn = db.get_connection(getattr(self.server, "db_path", None))
        try:
            payload = self.read_json() if method in ("POST", "PATCH") else {}
            self.handle_api_write(conn, method, path, payload)
        except ValueError as exc:
            self.send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
        except json.JSONDecodeError:
            self.send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid JSON body"})
        finally:
            conn.close()

    # ------------------------------------------------------------------
    # API GET Routes
    # ------------------------------------------------------------------
    def handle_api_get(self, conn, path: str) -> None:
        if path == "/api/health":
            self.send_json(HTTPStatus.OK, {"ok": True, "version": "1.0.0", "backend": "sqlite"})
            return

        if path == "/api/auth/demo-users":
            rows = conn.execute(
                "SELECT * FROM users WHERE active = 1 ORDER BY created_at ASC LIMIT 6"
            ).fetchall()
            self.send_json(HTTPStatus.OK, {"users": [public_user(r) for r in rows]})
            return

        user = self.require_auth(conn)
        if not user:
            return

        if path == "/api/auth/me":
            self.send_json(HTTPStatus.OK, {"user": user})
            return

        if path == "/api/workspace":
            self.send_json(HTTPStatus.OK, build_workspace_payload(conn, user))
            return

        if path == "/api/export":
            if user["role"] == "viewer":
                self.send_json(HTTPStatus.FORBIDDEN, {"error": "Viewer role cannot export workspace"})
                return
            payload = build_workspace_payload(conn, user)
            if user["role"] == "admin":
                # Admin export includes all table rows for full backup portability
                payload["rawUsers"] = [
                    dict(r) for r in conn.execute("SELECT * FROM users").fetchall()
                ]
            self.send_json(HTTPStatus.OK, payload)
            return

        self.send_json(HTTPStatus.NOT_FOUND, {"error": "API route not found"})

    # ------------------------------------------------------------------
    # API Write Routes
    # ------------------------------------------------------------------
    def handle_api_write(self, conn, method: str, path: str, body: dict[str, Any]) -> None:
        # Public auth routes
        if method == "POST" and path == "/api/auth/login":
            email = str(body.get("email", "")).strip().lower()
            password = str(body.get("password", ""))
            row = conn.execute("SELECT * FROM users WHERE lower(email) = ?", (email,)).fetchone()
            if not row:
                self.send_json(HTTPStatus.UNAUTHORIZED, {"error": "No account found with that email."})
                return
            if not row["active"]:
                self.send_json(HTTPStatus.FORBIDDEN, {"error": "This account has been suspended by an Admin."})
                return
            if not db.verify_password(password, row["password_hash"]):
                self.send_json(HTTPStatus.UNAUTHORIZED, {"error": "Incorrect password."})
                return
            u = public_user(row)
            record_activity(conn, u, "SIGN_IN", "auth", u["id"], u["email"])
            conn.commit()
            self.send_json(HTTPStatus.OK, {"token": sign_token(u["id"]), "user": u})
            return

        if method == "POST" and path == "/api/auth/demo-login":
            uid = str(body.get("userId", "")).strip()
            row = conn.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
            if not row or not row["active"]:
                self.send_json(HTTPStatus.BAD_REQUEST, {"error": "Demo account unavailable."})
                return
            u = public_user(row)
            record_activity(conn, u, "DEMO_SIGN_IN", "auth", u["id"], f"{u['email']} ({u['role']})")
            conn.commit()
            self.send_json(HTTPStatus.OK, {"token": sign_token(u["id"]), "user": u})
            return

        if method == "POST" and path == "/api/auth/register":
            name = str(body.get("name", "")).strip()
            email = str(body.get("email", "")).strip().lower()
            password = str(body.get("password", ""))
            role = str(body.get("role", "member")).strip().lower()
            if role not in VALID_ROLES:
                role = "member"
            if len(name) < 2:
                self.send_json(HTTPStatus.BAD_REQUEST, {"error": "Name must be at least 2 characters."})
                return
            if "@" not in email or "." not in email:
                self.send_json(HTTPStatus.BAD_REQUEST, {"error": "Enter a valid email address."})
                return
            if len(password) < 4:
                self.send_json(HTTPStatus.BAD_REQUEST, {"error": "Password must be at least 4 characters."})
                return
            if conn.execute("SELECT 1 FROM users WHERE lower(email) = ?", (email,)).fetchone():
                self.send_json(HTTPStatus.CONFLICT, {"error": "An account with this email already exists."})
                return

            new_id = db.uid("usr")
            username = make_username(conn, name, email)
            now = db.utc_now_iso()
            conn.execute(
                """
                INSERT INTO users (id, name, username, email, password_hash, role, title, active, theme, lang, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, 1, 'light', 'en', ?)
                """,
                (new_id, name, username, email, db.hash_password(password), role, role.capitalize(), now),
            )
            u = public_user(conn.execute("SELECT * FROM users WHERE id = ?", (new_id,)).fetchone())
            record_activity(conn, u, "USER_REGISTERED", "user", new_id, f"{email} ({role})")
            conn.commit()
            self.send_json(HTTPStatus.CREATED, {"token": sign_token(new_id), "user": u})
            return

        # Authenticated routes
        user = self.require_auth(conn)
        if not user:
            return

        # User personal preferences (allowed for all roles including viewer)
        if method == "PATCH" and path == "/api/preferences":
            theme = body.get("theme", user["theme"])
            lang = body.get("lang", user["lang"])
            if theme not in ("light", "dark"):
                theme = user["theme"]
            if lang not in ("en", "tr"):
                lang = user["lang"]
            conn.execute("UPDATE users SET theme = ?, lang = ? WHERE id = ?", (theme, lang, user["id"]))
            conn.commit()
            updated = public_user(conn.execute("SELECT * FROM users WHERE id = ?", (user["id"],)).fetchone())
            self.send_json(HTTPStatus.OK, {"user": updated})
            return

        # Notifications
        if method == "POST" and path == "/api/notifications/read-all":
            conn.execute("UPDATE notifications SET is_read = 1 WHERE user_id = ?", (user["id"],))
            conn.commit()
            self.send_json(HTTPStatus.OK, {"ok": True})
            return

        m_notif = re.fullmatch(r"/api/notifications/([^/]+)/read", path)
        if method == "POST" and m_notif:
            nid = m_notif.group(1)
            conn.execute("UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?", (nid, user["id"]))
            conn.commit()
            self.send_json(HTTPStatus.OK, {"ok": True})
            return

        # Tasks
        if method == "POST" and path == "/api/tasks":
            if not self.require_non_viewer(user):
                return
            title = str(body.get("title", "")).strip()
            if not title:
                self.send_json(HTTPStatus.BAD_REQUEST, {"error": "Task title is required"})
                return
            tid = db.uid("tsk")
            now = db.utc_now_iso()
            status = body.get("status", "todo")
            if status not in ("todo", "in_progress", "done"):
                status = "todo"
            priority = body.get("priority", "medium")
            if priority not in ("low", "medium", "high", "urgent"):
                priority = "medium"
            scope = body.get("scope", "shared")
            if scope not in ("personal", "shared"):
                scope = "shared"
            assignee_id = body.get("assigneeId", user["id"]) or None
            task = {
                "id": tid,
                "title": title,
                "description": str(body.get("description", "")).strip(),
                "status": status,
                "priority": priority,
                "tags_json": json.dumps(task_labels(body.get("tags"))),
                "linked_note_ids_json": json.dumps(id_list(body.get("linkedNoteIds"))),
                "linked_file_ids_json": json.dumps(id_list(body.get("linkedFileIds"))),
                "scope": scope,
                "owner_id": user["id"],
                "assignee_id": assignee_id,
                "created_at": now,
                "updated_at": now,
                "subtasks_json": "[]",
                "completed_at": now if status == "done" else None,
            }
            update_task_schedule(task, body)
            insert_task(conn, task)
            add_next_occurrence(conn, task, "todo", body.get("completionDate"))
            record_activity(conn, user, "TASK_CREATED", "task", tid, title)
            if assignee_id and assignee_id != user["id"]:
                create_notification(
                    conn,
                    assignee_id,
                    user["id"],
                    "task_assigned",
                    f"{user['name']} assigned you a task",
                    title,
                    "task",
                    tid,
                )
            conn.commit()
            self.send_json(HTTPStatus.CREATED, {"id": tid})
            return

        m_task = re.fullmatch(r"/api/tasks/([^/]+)", path)
        if m_task:
            tid = m_task.group(1)
            if method == "PATCH":
                # Check and complete the current occurrence in the same write transaction.
                conn.execute("BEGIN IMMEDIATE")
            row = conn.execute("SELECT * FROM tasks WHERE id = ?", (tid,)).fetchone()
            if not row:
                self.send_json(HTTPStatus.NOT_FOUND, {"error": "Task not found"})
                return
            if method == "PATCH":
                if not can_edit_item(user, row["scope"], row["owner_id"], row["assignee_id"]):
                    self.send_json(HTTPStatus.FORBIDDEN, {"error": "No permission to edit this task"})
                    return
                task = dict(row)
                title = str(body.get("title", row["title"])).strip() or row["title"]
                status = body.get("status", row["status"])
                if status not in ("todo", "in_progress", "done"):
                    raise ValueError("Invalid task status")
                priority = body.get("priority", row["priority"])
                if priority not in ("low", "medium", "high", "urgent"):
                    raise ValueError("Invalid task priority")
                scope = body.get("scope", row["scope"])
                if scope not in ("personal", "shared"):
                    raise ValueError("Invalid task scope")
                assignee_id = body.get("assigneeId", row["assignee_id"]) or None
                now = db.utc_now_iso()
                task.update(
                    title=title,
                    description=str(body.get("description", row["description"])).strip(),
                    status=status,
                    priority=priority,
                    scope=scope,
                    assignee_id=assignee_id,
                    updated_at=now,
                    board_order=row["board_order"] if status == row["status"] else None,
                    completed_at=(row["completed_at"] or now) if status == "done" else None,
                )
                if "tags" in body:
                    task["tags_json"] = json.dumps(task_labels(body["tags"]))
                if "linkedNoteIds" in body:
                    task["linked_note_ids_json"] = json.dumps(id_list(body["linkedNoteIds"]))
                if "linkedFileIds" in body:
                    task["linked_file_ids_json"] = json.dumps(id_list(body["linkedFileIds"]))
                update_task_schedule(task, body)

                conn.execute(
                    """
                    UPDATE tasks
                    SET title=:title, description=:description, status=:status, priority=:priority,
                        due_date=:due_date, tags_json=:tags_json, linked_note_ids_json=:linked_note_ids_json,
                        linked_file_ids_json=:linked_file_ids_json, scope=:scope, assignee_id=:assignee_id,
                        updated_at=:updated_at, subtasks_json=:subtasks_json, recurrence=:recurrence,
                        recurrence_day=:recurrence_day, board_order=:board_order, completed_at=:completed_at
                    WHERE id=:id
                    """,
                    task,
                )
                if "boardBeforeId" in body:
                    reorder_task(conn, user, task, body["boardBeforeId"])
                add_next_occurrence(conn, task, row["status"], body.get("completionDate"))
                if assignee_id and assignee_id != row["assignee_id"] and assignee_id != user["id"]:
                    create_notification(
                        conn,
                        assignee_id,
                        user["id"],
                        "task_assigned",
                        f"{user['name']} assigned you a task",
                        title,
                        "task",
                        tid,
                    )
                    record_activity(conn, user, "TASK_ASSIGNED", "task", tid, title)
                else:
                    record_activity(conn, user, "TASK_UPDATED", "task", tid, title, f"Status: {status}")
                conn.commit()
                self.send_json(HTTPStatus.OK, {"ok": True})
                return

            if method == "DELETE":
                if not can_delete_item(user, row["scope"], row["owner_id"]):
                    self.send_json(HTTPStatus.FORBIDDEN, {"error": "No permission to delete this task"})
                    return
                conn.execute("DELETE FROM tasks WHERE id = ?", (tid,))
                record_activity(conn, user, "TASK_DELETED", "task", tid, row["title"])
                conn.commit()
                self.send_json(HTTPStatus.OK, {"ok": True})
                return

        # Task Comments + @Mentions
        m_cmt = re.fullmatch(r"/api/tasks/([^/]+)/comments", path)
        if method == "POST" and m_cmt:
            if not self.require_non_viewer(user):
                return
            tid = m_cmt.group(1)
            task = conn.execute("SELECT * FROM tasks WHERE id = ?", (tid,)).fetchone()
            if not task:
                self.send_json(HTTPStatus.NOT_FOUND, {"error": "Task not found"})
                return
            text = str(body.get("body", "")).strip()
            if not text:
                self.send_json(HTTPStatus.BAD_REQUEST, {"error": "Comment cannot be empty"})
                return

            all_users = conn.execute("SELECT id, username, name, email FROM users WHERE active = 1").fetchall()
            mentioned_ids: list[str] = []
            mentioned_names: list[str] = []
            for token in MENTION_RE.findall(text):
                low = token.lower()
                for candidate in all_users:
                    if (
                        candidate["username"].lower() == low
                        or candidate["email"].lower() == low
                        or candidate["name"].lower().replace(" ", "") == low
                    ):
                        if candidate["id"] not in mentioned_ids:
                            mentioned_ids.append(candidate["id"])
                            mentioned_names.append(f"@{candidate['username']}")

            cid = db.uid("cmt")
            now = db.utc_now_iso()
            conn.execute(
                """
                INSERT INTO task_comments (id, task_id, author_id, body, mentions_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (cid, tid, user["id"], text, json.dumps(mentioned_ids), now),
            )
            conn.execute("UPDATE tasks SET updated_at = ? WHERE id = ?", (now, tid))

            for mid in mentioned_ids:
                create_notification(
                    conn,
                    mid,
                    user["id"],
                    "mention",
                    f"{user['name']} mentioned you on \"{task['title']}\"",
                    text[:140],
                    "task",
                    tid,
                )

            # Notify owner/assignee if not already mentioned and not the commenter
            for participant in {task["owner_id"], task["assignee_id"]}:
                if participant and participant not in mentioned_ids:
                    create_notification(
                        conn,
                        participant,
                        user["id"],
                        "comment",
                        f"{user['name']} commented on \"{task['title']}\"",
                        text[:140],
                        "task",
                        tid,
                    )

            details = f"Mentioned {', '.join(mentioned_names)}" if mentioned_names else text[:80]
            record_activity(
                conn,
                user,
                "COMMENT_MENTION" if mentioned_names else "TASK_COMMENTED",
                "task",
                tid,
                task["title"],
                details,
            )
            conn.commit()
            self.send_json(HTTPStatus.CREATED, {"id": cid, "mentions": mentioned_ids})
            return

        m_cmt_del = re.fullmatch(r"/api/tasks/([^/]+)/comments/([^/]+)", path)
        if method == "DELETE" and m_cmt_del:
            if not self.require_non_viewer(user):
                return
            cid = m_cmt_del.group(2)
            cmt = conn.execute("SELECT * FROM task_comments WHERE id = ?", (cid,)).fetchone()
            if not cmt:
                self.send_json(HTTPStatus.NOT_FOUND, {"error": "Comment not found"})
                return
            if user["role"] != "admin" and cmt["author_id"] != user["id"]:
                self.send_json(HTTPStatus.FORBIDDEN, {"error": "Cannot delete another user's comment"})
                return
            conn.execute("DELETE FROM task_comments WHERE id = ?", (cid,))
            conn.commit()
            self.send_json(HTTPStatus.OK, {"ok": True})
            return

        # Notes
        if method == "POST" and path == "/api/notes":
            if not self.require_non_viewer(user):
                return
            nid = db.uid("nte")
            now = db.utc_now_iso()
            title = str(body.get("title", "Untitled Note")).strip() or "Untitled Note"
            scope = body.get("scope", "personal")
            if scope not in ("personal", "shared"):
                scope = "personal"
            conn.execute(
                """
                INSERT INTO notes (id, title, content, folder, tags_json, pinned, scope, owner_id, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    nid,
                    title,
                    str(body.get("content", "")),
                    str(body.get("folder", "Personal")),
                    json.dumps(body.get("tags") or []),
                    1 if body.get("pinned") else 0,
                    scope,
                    user["id"],
                    now,
                    now,
                ),
            )
            record_activity(conn, user, "NOTE_CREATED", "note", nid, title)
            conn.commit()
            self.send_json(HTTPStatus.CREATED, {"id": nid})
            return

        m_note = re.fullmatch(r"/api/notes/([^/]+)", path)
        if m_note:
            nid = m_note.group(1)
            row = conn.execute("SELECT * FROM notes WHERE id = ?", (nid,)).fetchone()
            if not row:
                self.send_json(HTTPStatus.NOT_FOUND, {"error": "Note not found"})
                return
            if method == "PATCH":
                if not can_edit_item(user, row["scope"], row["owner_id"]):
                    self.send_json(HTTPStatus.FORBIDDEN, {"error": "No permission to edit this note"})
                    return
                now = db.utc_now_iso()
                next_tags = json.dumps(task_labels(body["tags"])) if "tags" in body else row["tags_json"]
                conn.execute(
                    """
                    UPDATE notes SET title=?, content=?, folder=?, tags_json=?, pinned=?, scope=?, updated_at=? WHERE id=?
                    """,
                    (
                        str(body.get("title", row["title"])).strip() or "Untitled Note",
                        str(body.get("content", row["content"])),
                        str(body.get("folder", row["folder"])),
                        next_tags,
                        1 if body.get("pinned", bool(row["pinned"])) else 0,
                        body.get("scope", row["scope"]),
                        now,
                        nid,
                    ),
                )
                conn.commit()
                self.send_json(HTTPStatus.OK, {"ok": True})
                return
            if method == "DELETE":
                if not can_delete_item(user, row["scope"], row["owner_id"]):
                    self.send_json(HTTPStatus.FORBIDDEN, {"error": "No permission to delete this note"})
                    return
                conn.execute("DELETE FROM notes WHERE id = ?", (nid,))
                for trow in conn.execute("SELECT id, linked_note_ids_json FROM tasks").fetchall():
                    ids = json.loads(trow["linked_note_ids_json"] or "[]")
                    if nid in ids:
                        conn.execute(
                            "UPDATE tasks SET linked_note_ids_json = ? WHERE id = ?",
                            (json.dumps([x for x in ids if x != nid]), trow["id"]),
                        )
                record_activity(conn, user, "NOTE_DELETED", "note", nid, row["title"])
                conn.commit()
                self.send_json(HTTPStatus.OK, {"ok": True})
                return

        # Events
        if method == "POST" and path == "/api/events":
            if not self.require_non_viewer(user):
                return
            eid = db.uid("evt")
            title = str(body.get("title", "")).strip()
            if not title:
                self.send_json(HTTPStatus.BAD_REQUEST, {"error": "Event title required"})
                return
            scope = body.get("scope", "personal")
            if scope not in ("personal", "shared"):
                scope = "personal"
            conn.execute(
                """
                INSERT INTO events (id, title, date, start_time, end_time, category, notes, scope, owner_id, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    eid,
                    title,
                    str(body.get("date", db.iso_day(0))),
                    str(body.get("startTime", "")),
                    str(body.get("endTime", "")),
                    str(body.get("category", "focus")),
                    str(body.get("notes", "")),
                    scope,
                    user["id"],
                    db.utc_now_iso(),
                ),
            )
            record_activity(conn, user, "EVENT_CREATED", "event", eid, title)
            conn.commit()
            self.send_json(HTTPStatus.CREATED, {"id": eid})
            return

        m_event = re.fullmatch(r"/api/events/([^/]+)", path)
        if m_event:
            eid = m_event.group(1)
            row = conn.execute("SELECT * FROM events WHERE id = ?", (eid,)).fetchone()
            if not row:
                self.send_json(HTTPStatus.NOT_FOUND, {"error": "Event not found"})
                return
            if method == "PATCH":
                if not can_edit_item(user, row["scope"], row["owner_id"]):
                    self.send_json(HTTPStatus.FORBIDDEN, {"error": "No permission to edit event"})
                    return
                conn.execute(
                    """
                    UPDATE events SET title=?, date=?, start_time=?, end_time=?, category=?, notes=?, scope=? WHERE id=?
                    """,
                    (
                        str(body.get("title", row["title"])).strip() or row["title"],
                        str(body.get("date", row["date"])),
                        str(body.get("startTime", row["start_time"])),
                        str(body.get("endTime", row["end_time"])),
                        str(body.get("category", row["category"])),
                        str(body.get("notes", row["notes"])),
                        body.get("scope", row["scope"]),
                        eid,
                    ),
                )
                conn.commit()
                self.send_json(HTTPStatus.OK, {"ok": True})
                return
            if method == "DELETE":
                if not can_delete_item(user, row["scope"], row["owner_id"]):
                    self.send_json(HTTPStatus.FORBIDDEN, {"error": "No permission to delete event"})
                    return
                conn.execute("DELETE FROM events WHERE id = ?", (eid,))
                record_activity(conn, user, "EVENT_DELETED", "event", eid, row["title"])
                conn.commit()
                self.send_json(HTTPStatus.OK, {"ok": True})
                return

        # Files
        if method == "POST" and path == "/api/files":
            if not self.require_non_viewer(user):
                return
            fid = db.uid("fil")
            now = db.utc_now_iso()
            name = str(body.get("name", "")).strip()
            if not name:
                self.send_json(HTTPStatus.BAD_REQUEST, {"error": "File name required"})
                return
            scope = body.get("scope", "shared")
            if scope not in ("personal", "shared"):
                scope = "shared"
            conn.execute(
                """
                INSERT INTO files (id, name, folder, mime_type, size, is_data_url, content, tags_json, pinned, scope, owner_id, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    fid,
                    name,
                    str(body.get("folder", "Documents")),
                    str(body.get("mimeType", "text/plain")),
                    int(body.get("size", 0)),
                    1 if body.get("isDataUrl") else 0,
                    str(body.get("content", "")),
                    json.dumps(task_labels(body.get("tags"))),
                    1 if body.get("pinned") else 0,
                    scope,
                    user["id"],
                    now,
                    now,
                ),
            )
            record_activity(conn, user, "FILE_UPLOADED", "file", fid, name)
            conn.commit()
            self.send_json(HTTPStatus.CREATED, {"id": fid})
            return

        m_file = re.fullmatch(r"/api/files/([^/]+)", path)
        if m_file:
            fid = m_file.group(1)
            row = conn.execute("SELECT * FROM files WHERE id = ?", (fid,)).fetchone()
            if not row:
                self.send_json(HTTPStatus.NOT_FOUND, {"error": "File not found"})
                return
            if method == "PATCH":
                if not can_edit_item(user, row["scope"], row["owner_id"]):
                    self.send_json(HTTPStatus.FORBIDDEN, {"error": "No permission to edit file"})
                    return
                now = db.utc_now_iso()
                next_name = str(body.get("name", row["name"])).strip() or row["name"]
                next_folder = str(body.get("folder", row["folder"])).strip() or "Documents"
                next_tags = json.dumps(task_labels(body["tags"])) if "tags" in body else row["tags_json"]
                next_pinned = 1 if body.get("pinned", bool(row["pinned"])) else 0
                next_scope = body.get("scope", row["scope"])
                if next_scope not in ("personal", "shared"):
                    next_scope = row["scope"]
                next_content = str(body["content"]) if "content" in body and not bool(row["is_data_url"]) else row["content"]
                next_size = len(next_content.encode("utf-8")) if "content" in body and not bool(row["is_data_url"]) else row["size"]
                conn.execute(
                    """
                    UPDATE files SET name=?, folder=?, tags_json=?, pinned=?, scope=?, content=?, size=?, updated_at=? WHERE id=?
                    """,
                    (next_name, next_folder, next_tags, next_pinned, next_scope, next_content, next_size, now, fid),
                )
                conn.commit()
                self.send_json(HTTPStatus.OK, {"ok": True})
                return
            if method == "DELETE":
                if not can_delete_item(user, row["scope"], row["owner_id"]):
                    self.send_json(HTTPStatus.FORBIDDEN, {"error": "No permission to delete file"})
                    return
                conn.execute("DELETE FROM files WHERE id = ?", (fid,))
                for trow in conn.execute("SELECT id, linked_file_ids_json FROM tasks").fetchall():
                    ids = json.loads(trow["linked_file_ids_json"] or "[]")
                    if fid in ids:
                        conn.execute(
                            "UPDATE tasks SET linked_file_ids_json = ? WHERE id = ?",
                            (json.dumps([x for x in ids if x != fid]), trow["id"]),
                        )
                record_activity(conn, user, "FILE_DELETED", "file", fid, row["name"])
                conn.commit()
                self.send_json(HTTPStatus.OK, {"ok": True})
                return

        # Timer sessions
        if method == "POST" and path == "/api/timer-sessions":
            if not self.require_non_viewer(user):
                return
            sid = db.uid("tmr")
            mode = str(body.get("mode", "Pomodoro"))
            minutes = int(body.get("minutes", 25))
            task_id = body.get("taskId") or None
            conn.execute(
                """
                INSERT INTO timer_sessions (id, user_id, mode, minutes, task_id, completed_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (sid, user["id"], mode, minutes, task_id, db.utc_now_iso()),
            )
            record_activity(conn, user, "FOCUS_COMPLETED", "timer", sid, f"{mode} ({minutes}m)")
            conn.commit()
            self.send_json(HTTPStatus.CREATED, {"id": sid})
            return

        # Admin User Management
        if method == "POST" and path == "/api/admin/users":
            if user["role"] != "admin":
                self.send_json(HTTPStatus.FORBIDDEN, {"error": "Admin role required"})
                return
            name = str(body.get("name", "")).strip()
            email = str(body.get("email", "")).strip().lower()
            password = str(body.get("password", "deskora123"))
            role = str(body.get("role", "member")).lower()
            if role not in VALID_ROLES:
                role = "member"
            if not name or "@" not in email:
                self.send_json(HTTPStatus.BAD_REQUEST, {"error": "Valid name and email required"})
                return
            if conn.execute("SELECT 1 FROM users WHERE lower(email) = ?", (email,)).fetchone():
                self.send_json(HTTPStatus.CONFLICT, {"error": "Email already exists"})
                return
            nid = db.uid("usr")
            username = make_username(conn, name, email)
            conn.execute(
                """
                INSERT INTO users (id, name, username, email, password_hash, role, title, active, theme, lang, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, 1, 'light', 'en', ?)
                """,
                (nid, name, username, email, db.hash_password(password), role, role.capitalize(), db.utc_now_iso()),
            )
            record_activity(conn, user, "USER_CREATED", "user", nid, f"{email} ({role})")
            conn.commit()
            self.send_json(HTTPStatus.CREATED, {"id": nid})
            return

        m_adm_user = re.fullmatch(r"/api/admin/users/([^/]+)", path)
        if method == "PATCH" and m_adm_user:
            if user["role"] != "admin":
                self.send_json(HTTPStatus.FORBIDDEN, {"error": "Admin role required"})
                return
            target_id = m_adm_user.group(1)
            row = conn.execute("SELECT * FROM users WHERE id = ?", (target_id,)).fetchone()
            if not row:
                self.send_json(HTTPStatus.NOT_FOUND, {"error": "User not found"})
                return
            role = body.get("role", row["role"])
            if role not in VALID_ROLES:
                role = row["role"]
            active = body.get("active", bool(row["active"]))
            conn.execute(
                "UPDATE users SET role=?, title=?, active=? WHERE id=?",
                (role, role.capitalize(), 1 if active else 0, target_id),
            )
            if role != row["role"]:
                create_notification(
                    conn,
                    target_id,
                    user["id"],
                    "role_changed",
                    "Workspace role updated",
                    f"{user['name']} changed your role to {role.capitalize()}",
                    "user",
                    target_id,
                )
                record_activity(conn, user, "ROLE_CHANGED", "user", target_id, f"{row['email']} -> {role}")
            else:
                record_activity(
                    conn,
                    user,
                    "USER_ACTIVATED" if active else "USER_SUSPENDED",
                    "user",
                    target_id,
                    row["email"],
                )
            conn.commit()
            self.send_json(HTTPStatus.OK, {"ok": True})
            return

        if method == "POST" and path == "/api/reset":
            if user["role"] != "admin":
                self.send_json(HTTPStatus.FORBIDDEN, {"error": "Admin role required"})
                return
            for table in (
                "activity_feed",
                "notifications",
                "timer_sessions",
                "task_comments",
                "tasks",
                "notes",
                "events",
                "files",
                "users",
            ):
                conn.execute(f"DELETE FROM {table}")
            db.seed_demo_data(conn)
            conn.commit()
            self.send_json(HTTPStatus.OK, {"ok": True})
            return

        if method == "POST" and path == "/api/import":
            if user["role"] != "admin":
                self.send_json(HTTPStatus.FORBIDDEN, {"error": "Admin role required"})
                return
            if not isinstance(body.get("tasks"), list):
                self.send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid Deskora backup JSON"})
                return
            # Import tasks, notes, events, files safely (preserving current users unless rawUsers included)
            for t in body.get("tasks", []):
                conn.execute(
                    """
                    INSERT OR REPLACE INTO tasks (id, title, description, status, priority, due_date, tags_json, scope, owner_id, assignee_id, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        t["id"],
                        t["title"],
                        t.get("description", ""),
                        t.get("status", "todo"),
                        t.get("priority", "medium"),
                        t.get("dueDate", ""),
                        json.dumps(t.get("tags", [])),
                        t.get("scope", "shared"),
                        user["id"] if not conn.execute("SELECT 1 FROM users WHERE id=?", (t.get("ownerId"),)).fetchone() else t["ownerId"],
                        t.get("assigneeId") if conn.execute("SELECT 1 FROM users WHERE id=?", (t.get("assigneeId"),)).fetchone() else user["id"],
                        t.get("createdAt", db.utc_now_iso()),
                        t.get("updatedAt", db.utc_now_iso()),
                    ),
                )
                schedule = {"subtasks_json": "[]", "recurrence_day": 0}
                update_task_schedule(schedule, t)
                anchor = t.get("recurrenceDay")
                if type(anchor) is int and 1 <= anchor <= 31:
                    schedule["recurrence_day"] = anchor
                conn.execute(
                    """UPDATE tasks SET subtasks_json=?, linked_note_ids_json=?, linked_file_ids_json=?,
                              recurrence=?, recurrence_day=?, next_occurrence_id=?, board_order=?, completed_at=? WHERE id=?""",
                    (
                        schedule["subtasks_json"],
                        json.dumps(id_list(t.get("linkedNoteIds"))),
                        json.dumps(id_list(t.get("linkedFileIds"))),
                        schedule["recurrence"],
                        schedule["recurrence_day"],
                        t.get("nextOccurrenceId") if isinstance(t.get("nextOccurrenceId"), str) else "",
                        t.get("boardOrder") if type(t.get("boardOrder")) is int else None,
                        t.get("completedAt") if isinstance(t.get("completedAt"), str) else None,
                        t["id"],
                    ),
                )
            for n in body.get("notes", []):
                owner = n.get("ownerId") if conn.execute("SELECT 1 FROM users WHERE id=?", (n.get("ownerId"),)).fetchone() else user["id"]
                conn.execute(
                    """
                    INSERT OR REPLACE INTO notes (id, title, content, folder, tags_json, pinned, scope, owner_id, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        n["id"],
                        n["title"],
                        n.get("content", ""),
                        n.get("folder", "Personal"),
                        json.dumps(n.get("tags", [])),
                        1 if n.get("pinned") else 0,
                        n.get("scope", "personal"),
                        owner,
                        n.get("createdAt", db.utc_now_iso()),
                        n.get("updatedAt", db.utc_now_iso()),
                    ),
                )
            for e in body.get("events", []):
                owner = e.get("ownerId") if conn.execute("SELECT 1 FROM users WHERE id=?", (e.get("ownerId"),)).fetchone() else user["id"]
                conn.execute(
                    """
                    INSERT OR REPLACE INTO events (id, title, date, start_time, end_time, category, notes, scope, owner_id, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        e["id"],
                        e["title"],
                        e["date"],
                        e.get("startTime", ""),
                        e.get("endTime", ""),
                        e.get("category", "focus"),
                        e.get("notes", ""),
                        e.get("scope", "personal"),
                        owner,
                        e.get("createdAt", db.utc_now_iso()),
                    ),
                )
            for f in body.get("files", []):
                owner = f.get("ownerId") if conn.execute("SELECT 1 FROM users WHERE id=?", (f.get("ownerId"),)).fetchone() else user["id"]
                conn.execute(
                    """
                    INSERT OR REPLACE INTO files (id, name, folder, mime_type, size, is_data_url, content, tags_json, pinned, scope, owner_id, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        f["id"],
                        f["name"],
                        f.get("folder", "Documents"),
                        f.get("mimeType", "text/plain"),
                        int(f.get("size", 0)),
                        1 if f.get("isDataUrl") else 0,
                        f.get("content", ""),
                        json.dumps(f.get("tags", [])),
                        1 if f.get("pinned") else 0,
                        f.get("scope", "personal"),
                        owner,
                        f.get("createdAt", db.utc_now_iso()),
                        f.get("updatedAt", db.utc_now_iso()),
                    ),
                )
            record_activity(conn, user, "BACKUP_IMPORTED", "workspace", "import", "JSON Workspace Backup")
            conn.commit()
            self.send_json(HTTPStatus.OK, {"ok": True})
            return

        self.send_json(HTTPStatus.NOT_FOUND, {"error": "API route not found"})

    # ------------------------------------------------------------------
    # Static Asset Serving
    # ------------------------------------------------------------------
    def serve_static(self, raw_path: str) -> None:
        rel = unquote(raw_path.lstrip("/")) or "index.html"
        if rel.startswith("server"):
            self.send_error(HTTPStatus.FORBIDDEN, "Forbidden")
            return
        candidate = (ROOT_DIR / rel).resolve()
        if ROOT_DIR not in candidate.parents and candidate != ROOT_DIR:
            self.send_error(HTTPStatus.FORBIDDEN, "Forbidden")
            return
        if not candidate.exists() or not candidate.is_file():
            candidate = ROOT_DIR / "index.html"

        mime, _ = mimetypes.guess_type(str(candidate))
        data = candidate.read_bytes()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", mime or "application/octet-stream")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)


def run_server(host: str | None = None, port: int | None = None, db_path: str | None = None) -> None:
    bind_host = host or os.environ.get("HOST", "0.0.0.0")
    bind_port = port or int(os.environ.get("PORT", "8000"))
    db.init_db(db_path)
    httpd = ThreadingHTTPServer((bind_host, bind_port), DeskoraHandler)
    httpd.db_path = db_path  # type: ignore[attr-defined]
    print(f"Deskora v1 shared server running on http://{bind_host}:{bind_port}")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down Deskora server...")
    finally:
        httpd.server_close()


if __name__ == "__main__":
    run_server()
