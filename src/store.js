/* ==========================================================================
   Deskora v0 — LocalStorage State Store, Seed Data & Shared Utilities
   ========================================================================== */

(function (global) {
  "use strict";

  const Deskora = (global.Deskora = global.Deskora || {});
  const STORAGE_KEY = "deskora_v0_state";
  const SCHEMA_VERSION = 1;

  // Deterministic lightweight hash for local v0 demo credentials (works offline & file://)
  function hashPassword(raw) {
    const input = "deskora_v0_salt::" + String(raw || "");
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193;
    for (let i = 0; i < input.length; i++) {
      const c = input.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= c + i;
      h2 = Math.imul(h2, 0x85ebca6b);
    }
    return (
      (h1 >>> 0).toString(16).padStart(8, "0") +
      (h2 >>> 0).toString(16).padStart(8, "0")
    );
  }

  function uid(prefix) {
    return (
      (prefix ? prefix + "_" : "") +
      Date.now().toString(36) +
      "_" +
      Math.random().toString(36).slice(2, 7)
    );
  }

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function toISODate(date) {
    const d = date instanceof Date ? date : new Date(date);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function addDaysISO(offsetDays) {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    return toISODate(d);
  }

  function formatDateShort(iso) {
    if (!iso) return "No date";
    const parts = iso.split("-");
    if (parts.length !== 3) return iso;
    const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }

  function formatRelativeTime(isoTimestamp) {
    if (!isoTimestamp) return "";
    const diffMs = Date.now() - new Date(isoTimestamp).getTime();
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    return `${days}d ago`;
  }

  function formatBytes(bytes) {
    if (!bytes) return "0 B";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function createSeedState() {
    const now = new Date().toISOString();
    const today = addDaysISO(0);
    const tomorrow = addDaysISO(1);
    const plus3 = addDaysISO(3);
    const minus1 = addDaysISO(-1);

    const adminId = "usr_admin_alex";
    const staffId = "usr_staff_sam";
    const userId = "usr_user_jamie";

    return {
      schemaVersion: SCHEMA_VERSION,
      theme: "light",
      session: null,
      users: [
        {
          id: adminId,
          name: "Alex Rivera",
          email: "alex@deskora.app",
          passwordHash: hashPassword("admin123"),
          role: "admin",
          title: "Workspace Admin",
          active: true,
          createdAt: now,
        },
        {
          id: staffId,
          name: "Sam Chen",
          email: "sam@deskora.app",
          passwordHash: hashPassword("staff123"),
          role: "staff",
          title: "Operations Staff",
          active: true,
          createdAt: now,
        },
        {
          id: userId,
          name: "Jamie Park",
          email: "jamie@deskora.app",
          passwordHash: hashPassword("user123"),
          role: "user",
          title: "Workspace Member",
          active: true,
          createdAt: now,
        },
      ],
      tasks: [
        {
          id: "tsk_1",
          title: "Review Q4 personal productivity goals",
          description: "Audit top weekly milestones and trim low-priority backlog items.",
          status: "in_progress",
          priority: "high",
          dueDate: today,
          tags: ["planning", "focus"],
          scope: "personal",
          ownerId: adminId,
          assigneeId: adminId,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: "tsk_2",
          title: "Publish Deskora v0 onboarding checklist",
          description: "Shared operational guide for staff and members using the hub.",
          status: "todo",
          priority: "medium",
          dueDate: tomorrow,
          tags: ["team", "docs"],
          scope: "shared",
          ownerId: staffId,
          assigneeId: userId,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: "tsk_3",
          title: "Complete 2 deep work focus blocks",
          description: "Use the built-in 25m Pomodoro timer and link sessions.",
          status: "todo",
          priority: "urgent",
          dueDate: today,
          tags: ["deep-work"],
          scope: "personal",
          ownerId: userId,
          assigneeId: userId,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: "tsk_4",
          title: "Archive completed sprint notes",
          description: "Move finished project specs into the Notes archive folder.",
          status: "done",
          priority: "low",
          dueDate: minus1,
          tags: ["cleanup"],
          scope: "shared",
          ownerId: staffId,
          assigneeId: staffId,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: "tsk_5",
          title: "Prepare Friday demo deck assets",
          description: "Store reference snippets and export markdown summary to File Vault.",
          status: "in_progress",
          priority: "high",
          dueDate: plus3,
          tags: ["demo", "files"],
          scope: "shared",
          ownerId: adminId,
          assigneeId: staffId,
          createdAt: now,
          updatedAt: now,
        },
      ],
      notes: [
        {
          id: "nte_1",
          title: "Welcome to Deskora v0",
          folder: "Shared",
          pinned: true,
          scope: "shared",
          ownerId: adminId,
          tags: ["guide", "v0"],
          content:
            "# Welcome to Deskora v0\n\nDeskora is your **zero-server personal desktop productivity hub**.\n\n## Included Modules\n- **Dashboard**: Live summary of tasks, focus time, schedule, and quick capture\n- **Tasks**: List & Kanban workflow with priorities and due dates\n- **Notes**: Markdown editor with split live preview & `.md` export\n- **Focus Timer**: Pomodoro & Deep Work ring with session history\n- **Calendar**: Monthly planner synced with task due dates\n- **File Vault**: Local file cabinet with drag-and-drop & preview\n\n> Tip: Press `Ctrl + K` anywhere to open the Command Palette.\n",
          createdAt: now,
          updatedAt: now,
        },
        {
          id: "nte_2",
          title: "Weekly Focus & Energy Log",
          folder: "Personal",
          pinned: false,
          scope: "personal",
          ownerId: adminId,
          tags: ["journal"],
          content:
            "## Morning Intentions\n- [x] Clear inbox before 10:00\n- [ ] Finish two uninterrupted 25m sprints\n- [ ] Review tomorrow's calendar blocks\n\n```text\nKey principle: protect the first 90 minutes of the day for high-leverage work.\n```",
          createdAt: now,
          updatedAt: now,
        },
        {
          id: "nte_3",
          title: "Staff Operations Playbook",
          folder: "Work",
          pinned: true,
          scope: "shared",
          ownerId: staffId,
          tags: ["ops", "sop"],
          content:
            "## Shared SOP\n1. Tag shared tasks with `#team`.\n2. Upload templates to the **Shared Resources** folder in File Vault.\n3. Keep weekly review events on the shared calendar.",
          createdAt: now,
          updatedAt: now,
        },
        {
          id: "nte_4",
          title: "Reading & Ideas Scratchpad",
          folder: "Ideas",
          pinned: false,
          scope: "personal",
          ownerId: userId,
          tags: ["ideas"],
          content:
            "### Quick Ideas\n- Keyboard-first capture flow\n- Weekly retrospective template\n- Export workspace JSON every Friday",
          createdAt: now,
          updatedAt: now,
        },
      ],
      events: [
        {
          id: "evt_1",
          title: "Morning Deep Work Block",
          date: today,
          startTime: "09:30",
          endTime: "11:00",
          category: "focus",
          notes: "No notifications — work on top priority task.",
          scope: "personal",
          ownerId: adminId,
          createdAt: now,
        },
        {
          id: "evt_2",
          title: "Workspace Sync & Triage",
          date: today,
          startTime: "14:00",
          endTime: "14:45",
          category: "meeting",
          notes: "Review shared tasks and upcoming deadlines.",
          scope: "shared",
          ownerId: staffId,
          createdAt: now,
        },
        {
          id: "evt_3",
          title: "Deskora v0 Milestone Check",
          date: plus3,
          startTime: "16:00",
          endTime: "17:00",
          category: "deadline",
          notes: "Verify exported backups and task completion.",
          scope: "shared",
          ownerId: adminId,
          createdAt: now,
        },
      ],
      files: [
        {
          id: "fil_1",
          name: "deskora-shortcuts.txt",
          folder: "Shared Resources",
          mimeType: "text/plain",
          size: 214,
          isDataUrl: false,
          content:
            "Deskora Keyboard Shortcuts\n==========================\nCtrl+K : Open Command Palette\nEsc    : Close active modal / palette\n\nRoles:\n- Admin : Full workspace & user role management\n- Staff : Team & shared content management\n- User  : Personal productivity workspace",
          tags: ["shortcuts", "help"],
          scope: "shared",
          ownerId: adminId,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: "fil_2",
          name: "weekly-template.md",
          folder: "Documents",
          mimeType: "text/markdown",
          size: 168,
          isDataUrl: false,
          content:
            "# Weekly Review Template\n\n## Wins\n- \n\n## Carry Over\n- \n\n## Next Week Top 3\n1. \n2. \n3. \n",
          tags: ["template"],
          scope: "shared",
          ownerId: staffId,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: "fil_3",
          name: "scratch-config.json",
          folder: "Code & Snippets",
          mimeType: "application/json",
          size: 129,
          isDataUrl: false,
          content: JSON.stringify(
            {
              app: "Deskora",
              version: "0.1.0",
              pomodoroMinutes: 25,
              shortBreakMinutes: 5,
            },
            null,
            2
          ),
          tags: ["config"],
          scope: "personal",
          ownerId: userId,
          createdAt: now,
          updatedAt: now,
        },
      ],
      timerSessions: [
        {
          id: "tmr_1",
          userId: adminId,
          mode: "Pomodoro",
          minutes: 25,
          taskId: "tsk_1",
          completedAt: now,
        },
        {
          id: "tmr_2",
          userId: userId,
          mode: "Pomodoro",
          minutes: 25,
          taskId: "tsk_3",
          completedAt: now,
        },
      ],
      auditLog: [
        {
          id: "aud_1",
          actorId: adminId,
          actorName: "Alex Rivera",
          actorRole: "admin",
          action: "WORKSPACE_INITIALIZED",
          target: "Deskora v0 Seed Workspace",
          timestamp: now,
        },
      ],
    };
  }

  let state = loadState();

  function loadState() {
    try {
      const raw = global.localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const seeded = createSeedState();
        global.localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));
        return seeded;
      }
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.users)) {
        const seeded = createSeedState();
        global.localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));
        return seeded;
      }
      return parsed;
    } catch (err) {
      console.warn("Deskora: localStorage unavailable, using in-memory seed.", err);
      return createSeedState();
    }
  }

  function saveState() {
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (err) {
      showToast("Storage quota exceeded! Remove large files or export a backup.", "danger");
      return false;
    }
  }

  function getState() {
    return state;
  }

  function replaceState(nextState) {
    state = nextState;
    saveState();
  }

  function resetToDemoData() {
    const activeUser = Deskora.Auth ? Deskora.Auth.getCurrentUser() : null;
    state = createSeedState();
    if (activeUser) {
      const match = state.users.find((u) => u.email === activeUser.email) || state.users[0];
      state.session = { userId: match.id, signedInAt: new Date().toISOString() };
    }
    saveState();
  }

  function logAudit(action, target, persist = true) {
    const user = Deskora.Auth ? Deskora.Auth.getCurrentUser() : null;
    state.auditLog.unshift({
      id: uid("aud"),
      actorId: user ? user.id : "system",
      actorName: user ? user.name : "System",
      actorRole: user ? user.role : "system",
      action,
      target: target || "",
      timestamp: new Date().toISOString(),
    });
    if (state.auditLog.length > 150) {
      state.auditLog.length = 150;
    }
    if (persist) saveState();
  }

  function commitTasks(nextTasks, action, target) {
    const previousTasks = state.tasks;
    const previousAudit = state.auditLog;
    state.tasks = nextTasks;
    state.auditLog = previousAudit.slice();
    logAudit(action, target, false);
    if (saveState()) return true;
    state.tasks = previousTasks;
    state.auditLog = previousAudit;
    return false;
  }

  // Visibility & RBAC helpers
  function canSeeItem(user, item) {
    if (!user || !item) return false;
    if (user.role === "admin") {
      return item.ownerId === user.id || item.scope === "shared" || item.assigneeId === user.id;
    }
    if (user.role === "staff") {
      return item.ownerId === user.id || item.scope === "shared" || item.assigneeId === user.id;
    }
    return item.ownerId === user.id || item.scope === "shared" || item.assigneeId === user.id;
  }

  function canEditItem(user, item) {
    if (!user || !item) return false;
    if (user.role === "admin") return true;
    if (user.role === "staff") {
      return item.ownerId === user.id || item.scope === "shared" || item.assigneeId === user.id;
    }
    // Regular user can edit their own items, or tasks assigned directly to them
    return item.ownerId === user.id || item.assigneeId === user.id;
  }

  function canDeleteItem(user, item) {
    if (!user || !item) return false;
    if (user.role === "admin") return true;
    if (user.role === "staff") {
      return item.ownerId === user.id || item.scope === "shared";
    }
    return item.ownerId === user.id;
  }

  function canCreateShared(user) {
    return Boolean(user && (user.role === "admin" || user.role === "staff"));
  }

  // Toast & Modal helpers
  function showToast(message, variant) {
    const container = document.getElementById("toast-container");
    if (!container) return;
    const toast = document.createElement("div");
    toast.className = `toast ${variant || ""}`.trim();
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = "0";
      toast.style.transition = "opacity 0.2s ease";
      setTimeout(() => toast.remove(), 220);
    }, 3200);
  }

  function openModal(title, htmlContent, onMount) {
    const backdrop = document.getElementById("app-modal");
    const titleEl = document.getElementById("app-modal-title");
    const bodyEl = document.getElementById("app-modal-body");
    if (!backdrop || !titleEl || !bodyEl) return;
    titleEl.textContent = title;
    bodyEl.innerHTML = htmlContent;
    backdrop.classList.remove("hidden");
    if (typeof onMount === "function") {
      onMount(bodyEl);
    }
  }

  function closeModal() {
    const backdrop = document.getElementById("app-modal");
    if (backdrop) backdrop.classList.add("hidden");
  }

  Deskora.Store = {
    STORAGE_KEY,
    hashPassword,
    uid,
    escapeHtml,
    toISODate,
    addDaysISO,
    formatDateShort,
    formatRelativeTime,
    formatBytes,
    getState,
    saveState,
    replaceState,
    resetToDemoData,
    logAudit,
    commitTasks,
    canSeeItem,
    canEditItem,
    canDeleteItem,
    canCreateShared,
    showToast,
    openModal,
    closeModal,
  };
})(window);
