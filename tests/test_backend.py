"""End-to-end API & RBAC test suite for Deskora v1 shared backend."""

from __future__ import annotations

import json
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from server import app as server_app  # noqa: E402
from server import db  # noqa: E402


class DeskoraBackendTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.tmpdir = tempfile.TemporaryDirectory()
        cls.db_path = Path(cls.tmpdir.name) / "test_deskora.db"
        db.init_db(cls.db_path)
        cls.httpd = ThreadingHTTPServer(("127.0.0.1", 0), server_app.DeskoraHandler)
        cls.httpd.db_path = str(cls.db_path)
        cls.port = cls.httpd.server_address[1]
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.tmpdir.cleanup()

    def request(self, method: str, path: str, body=None, token: str | None = None):
        url = f"http://127.0.0.1:{self.port}{path}"
        headers = {"Content-Type": "application/json"}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        data = json.dumps(body).encode("utf-8") if body is not None else None
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as err:
            return err.code, json.loads(err.read().decode("utf-8"))

    def login(self, email: str, password: str) -> str:
        status, data = self.request("POST", "/api/auth/login", {"email": email, "password": password})
        self.assertEqual(status, 200)
        return data["token"]

    def test_health_and_demo_users(self) -> None:
        status, data = self.request("GET", "/api/health")
        self.assertEqual(status, 200)
        self.assertTrue(data["ok"])

        status, users_data = self.request("GET", "/api/auth/demo-users")
        self.assertEqual(status, 200)
        roles = {u["role"] for u in users_data["users"]}
        self.assertEqual(roles, {"admin", "member", "viewer"})

    def test_viewer_cannot_mutate_workspace_but_can_set_preferences(self) -> None:
        viewer_token = self.login("jamie@deskora.app", "viewer123")

        s1, _ = self.request("POST", "/api/tasks", {"title": "Blocked"}, token=viewer_token)
        self.assertEqual(s1, 403)

        s2, _ = self.request("POST", "/api/tasks/tsk_1/comments", {"body": "Blocked @alex"}, token=viewer_token)
        self.assertEqual(s2, 403)

        s3, pref = self.request("PATCH", "/api/preferences", {"theme": "dark", "lang": "tr"}, token=viewer_token)
        self.assertEqual(s3, 200)
        self.assertEqual(pref["user"]["theme"], "dark")
        self.assertEqual(pref["user"]["lang"], "tr")

    def test_shared_task_assignee_comment_mention_notification_and_activity(self) -> None:
        member_token = self.login("sam@deskora.app", "member123")
        admin_token = self.login("alex@deskora.app", "admin123")

        # Member creates task assigned to Admin
        status, created = self.request(
            "POST",
            "/api/tasks",
            {"title": "Deploy Check", "assigneeId": "usr_admin_alex", "scope": "shared"},
            token=member_token,
        )
        self.assertEqual(status, 201)
        task_id = created["id"]

        # Member posts comment mentioning @alex
        status, cmt = self.request(
            "POST",
            f"/api/tasks/{task_id}/comments",
            {"body": "Hey @alex please check deployment."},
            token=member_token,
        )
        self.assertEqual(status, 201)
        self.assertIn("usr_admin_alex", cmt["mentions"])

        # Admin sees notification and activity feed
        status, ws = self.request("GET", "/api/workspace", token=admin_token)
        self.assertEqual(status, 200)
        self.assertTrue(any(n["type"] == "mention" and n["entityId"] == task_id for n in ws["notifications"]))
        self.assertTrue(any(a["action"] == "COMMENT_MENTION" and a["entityId"] == task_id for a in ws["activityFeed"]))

        # Admin marks all notifications read
        status, _ = self.request("POST", "/api/notifications/read-all", {}, token=admin_token)
        self.assertEqual(status, 200)

    def test_admin_only_role_change(self) -> None:
        member_token = self.login("sam@deskora.app", "member123")
        s_forbidden, _ = self.request(
            "PATCH",
            "/api/admin/users/usr_viewer_jamie",
            {"role": "member"},
            token=member_token,
        )
        self.assertEqual(s_forbidden, 403)

    def test_recurring_task_and_calendar_updates_in_shared_workspace(self) -> None:
        member_token = self.login("sam@deskora.app", "member123")
        viewer_token = self.login("jamie@deskora.app", "viewer123")
        status, created = self.request("POST", "/api/tasks", {
            "title": "Monthly review", "dueDate": "2028-01-31", "recurrence": "monthly",
            "subtasks": [{"title": "Check the dashboard", "done": True}],
            "tags": ["review", "Review"], "scope": "shared",
        }, token=member_token)
        self.assertEqual(status, 201)
        task_path = f"/api/tasks/{created['id']}"
        self.assertEqual(self.request("PATCH", task_path, {"dueDate": "2028-02-01"}, viewer_token)[0], 403)
        self.assertEqual(self.request("PATCH", task_path, {
            "status": "in_progress", "boardBeforeId": "tsk_1",
        }, member_token)[0], 200)
        self.assertEqual(self.request("PATCH", task_path, {"status": "done"}, member_token)[0], 200)
        self.assertEqual(self.request("PATCH", task_path, {"status": "todo"}, member_token)[0], 200)
        self.assertEqual(self.request("PATCH", task_path, {"status": "done"}, member_token)[0], 200)

        _, workspace = self.request("GET", "/api/workspace", token=viewer_token)
        matches = [task for task in workspace["tasks"] if task["title"] == "Monthly review"]
        self.assertEqual(len(matches), 2)
        first = next(task for task in matches if task["id"] == created["id"])
        next_task = next(task for task in matches if task["id"] == first["nextOccurrenceId"])
        self.assertEqual(next_task["dueDate"], "2028-02-29")
        self.assertEqual(next_task["recurrenceDay"], 31)
        self.assertEqual(next_task["ownerId"], first["ownerId"])
        self.assertEqual(next_task["tags"], ["review"])
        self.assertEqual(next_task["subtasks"], [{"title": "Check the dashboard", "done": False}])
        self.assertEqual(next_task["comments"], [])
        self.assertIsNotNone(first["completedAt"])

        self.assertEqual(self.request("PATCH", f"/api/tasks/{next_task['id']}", {
            "dueDate": "2028-03-06", "boardBeforeId": "tsk_2",
        }, member_token)[0], 200)
        _, workspace = self.request("GET", "/api/workspace", token=member_token)
        tasks = {task["id"]: task for task in workspace["tasks"]}
        self.assertEqual(tasks[next_task["id"]]["dueDate"], "2028-03-06")
        self.assertLess(tasks[next_task["id"]]["boardOrder"], tasks["tsk_2"]["boardOrder"])

    def test_notes_files_and_task_attachments(self) -> None:
        member_token = self.login("sam@deskora.app", "member123")
        viewer_token = self.login("jamie@deskora.app", "viewer123")

        # Create a note and file
        s_note, note_res = self.request(
            "POST",
            "/api/notes",
            {"title": "Vault Spec", "folder": "Work", "tags": ["spec"], "content": "- [ ] Review vault", "scope": "shared"},
            token=member_token,
        )
        self.assertEqual(s_note, 201)
        note_id = note_res["id"]

        s_file, file_res = self.request(
            "POST",
            "/api/files",
            {"name": "metrics.csv", "folder": "Documents", "mimeType": "text/csv", "size": 12, "content": "a,b\n1,2", "tags": ["csv"], "scope": "shared"},
            token=member_token,
        )
        self.assertEqual(s_file, 201)
        file_id = file_res["id"]

        # Update tags on note and pin/move file (viewer blocked)
        self.assertEqual(self.request("PATCH", f"/api/files/{file_id}", {"pinned": True}, token=viewer_token)[0], 403)
        self.assertEqual(self.request("PATCH", f"/api/notes/{note_id}", {"tags": ["spec", "qa"]}, token=member_token)[0], 200)
        self.assertEqual(self.request("PATCH", f"/api/files/{file_id}", {"pinned": True, "folder": "Meeting Assets", "tags": ["csv", "v1"]}, token=member_token)[0], 200)

        # Create task with linkedNoteIds and linkedFileIds
        s_task, task_res = self.request(
            "POST",
            "/api/tasks",
            {"title": "Attached Task", "linkedNoteIds": [note_id], "linkedFileIds": [file_id], "scope": "shared"},
            token=member_token,
        )
        self.assertEqual(s_task, 201)
        task_id = task_res["id"]

        _, ws = self.request("GET", "/api/workspace", token=member_token)
        task = next(t for t in ws["tasks"] if t["id"] == task_id)
        self.assertEqual(task["linkedNoteIds"], [note_id])
        self.assertEqual(task["linkedFileIds"], [file_id])
        f_obj = next(f for f in ws["files"] if f["id"] == file_id)
        self.assertTrue(f_obj["pinned"])
        self.assertEqual(f_obj["folder"], "Meeting Assets")

        # Deleting note removes dangling reference on task
        self.assertEqual(self.request("DELETE", f"/api/notes/{note_id}", token=member_token)[0], 200)
        _, ws2 = self.request("GET", "/api/workspace", token=member_token)
        task2 = next(t for t in ws2["tasks"] if t["id"] == task_id)
        self.assertEqual(task2["linkedNoteIds"], [])


if __name__ == "__main__":
    unittest.main()
