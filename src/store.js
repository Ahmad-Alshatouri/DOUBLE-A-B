/* ==========================================================================
   Deskora v1 — Shared API Client, Local Fallback Store & RBAC Helpers
   ========================================================================== */

(function (global) {
  "use strict";

  const Deskora = (global.Deskora = global.Deskora || {});
  const TOKEN_KEY = "deskora_v1_token";
  const LOCAL_KEY = "deskora_v1_fallback_state";
  const PREFS_KEY = "deskora_v1_prefs";

  let backendAvailable = false;
  let currentUser = null;

  let state = {
    schemaVersion: 2,
    theme: "light",
    lang: "en",
    users: [],
    tasks: [],
    notes: [],
    events: [],
    files: [],
    timerSessions: [],
    notifications: [],
    activityFeed: [],
  };

  // Load saved guest preferences (theme/lang) before login
  function loadLocalPrefs() {
    try {
      const raw = global.localStorage.getItem(PREFS_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        if (p.theme === "dark" || p.theme === "light") state.theme = p.theme;
        if (p.lang === "tr" || p.lang === "en") state.lang = p.lang;
      }
    } catch (e) {}
  }

  function saveLocalPrefs() {
    try {
      global.localStorage.setItem(
        PREFS_KEY,
        JSON.stringify({ theme: state.theme, lang: state.lang })
      );
    } catch (e) {}
  }

  loadLocalPrefs();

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
    if (!iso) return "—";
    const parts = iso.split("-");
    if (parts.length !== 3) return iso;
    const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    return d.toLocaleDateString(Deskora.I18n ? Deskora.I18n.getLang() : undefined, {
      month: "short",
      day: "numeric",
    });
  }

  function formatRelativeTime(isoTimestamp) {
    if (!isoTimestamp) return "";
    const diffMs = Date.now() - new Date(isoTimestamp).getTime();
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return Deskora.I18n && Deskora.I18n.getLang() === "tr" ? "az önce" : "just now";
    if (mins < 60) return `${mins}m`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h`;
    const days = Math.floor(hrs / 24);
    return `${days}d`;
  }

  function formatBytes(bytes) {
    if (!bytes) return "0 B";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function getToken() {
    try {
      return global.localStorage.getItem(TOKEN_KEY) || "";
    } catch (e) {
      return "";
    }
  }

  function setToken(token) {
    try {
      if (token) global.localStorage.setItem(TOKEN_KEY, token);
      else global.localStorage.removeItem(TOKEN_KEY);
    } catch (e) {}
  }

  async function detectBackend() {
    if (global.location.protocol === "file:") {
      backendAvailable = false;
      return false;
    }
    try {
      const res = await fetch("/api/health", { cache: "no-store" });
      backendAvailable = res.ok;
    } catch (e) {
      backendAvailable = false;
    }
    return backendAvailable;
  }

  async function api(method, path, body) {
    const headers = { "Content-Type": "application/json" };
    const token = getToken();
    if (token) headers["Authorization"] = `Bearer ${token}`;

    const res = await fetch(path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });

    const text = await res.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch (e) {
      data = { error: text };
    }

    if (!res.ok) {
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  // Fallback local seed if opened offline over file://
  function hashLocal(raw) {
    const input = "deskora_v1::" + String(raw || "");
    let h = 0x811c9dc5;
    for (let i = 0; i < input.length; i++) {
      h ^= input.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, "0");
  }

  function addNewYearEvents(workspace) {
    if (workspace.newYearEventsAdded || !Array.isArray(workspace.events)) return false;
    const owner = workspace.users.find((user) => user.id === "usr_admin_alex");
    if (!owner) return false;

    const defaults = [
      { id: "evt_new_year_eve_2026", title: "Last Day of the Year 🎉", date: "2026-12-31" },
      { id: "evt_new_year_day_2027", title: "First Day of the Year — Holiday 🎊", date: "2027-01-01" },
    ];
    const createdAt = new Date().toISOString();
    for (const event of defaults) {
      if (workspace.events.some((entry) => entry.id === event.id || (entry.title === event.title && entry.date === event.date))) continue;
      workspace.events.push({ ...event, startTime: "", endTime: "", category: "personal", notes: "", scope: "shared", ownerId: owner.id, createdAt });
    }
    workspace.newYearEventsAdded = true;
    return true;
  }

  function ensureLocalFallback() {
    try {
      const raw = global.localStorage.getItem(LOCAL_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.users)) {
          if (addNewYearEvents(parsed)) saveLocalFallback(parsed);
          return parsed;
        }
      }
    } catch (e) {}

    const now = new Date().toISOString();
    const today = addDaysISO(0);
    const seeded = {
      schemaVersion: 2,
      users: [
        { id: "usr_admin_alex", name: "Alex Rivera", username: "alex", email: "alex@deskora.app", passwordHash: hashLocal("admin123"), role: "admin", title: "Workspace Admin", active: true, theme: "light", lang: "en", createdAt: now },
        { id: "usr_member_sam", name: "Sam Chen", username: "sam", email: "sam@deskora.app", passwordHash: hashLocal("member123"), role: "member", title: "Product Member", active: true, theme: "light", lang: "en", createdAt: now },
        { id: "usr_viewer_jamie", name: "Jamie Park", username: "jamie", email: "jamie@deskora.app", passwordHash: hashLocal("viewer123"), role: "viewer", title: "Stakeholder Viewer", active: true, theme: "light", lang: "en", createdAt: now },
      ],
      tasks: [
        { id: "tsk_1", title: "Shared v1 Workspace Kickoff", description: "Assign tasks and test @mentions.", status: "in_progress", priority: "high", dueDate: today, tags: ["v1"], scope: "shared", ownerId: "usr_admin_alex", assigneeId: "usr_member_sam", comments: [{ id: "cmt_1", taskId: "tsk_1", authorId: "usr_admin_alex", body: "Welcome @sam and @jamie!", mentions: ["usr_member_sam", "usr_viewer_jamie"], createdAt: now }], createdAt: now, updatedAt: now },
      ],
      notes: [
        { id: "nte_1", title: "Deskora v1 Guide", content: "# Deskora v1\n\nOffline fallback mode active.", folder: "Shared", tags: ["guide"], pinned: true, scope: "shared", ownerId: "usr_admin_alex", createdAt: now, updatedAt: now },
      ],
      events: [
        { id: "evt_1", title: "Team Sync", date: today, startTime: "10:00", endTime: "10:45", category: "meeting", notes: "", scope: "shared", ownerId: "usr_admin_alex", createdAt: now },
      ],
      files: [],
      timerSessions: [],
      notifications: [],
      activityFeed: [],
    };
    addNewYearEvents(seeded);
    saveLocalFallback(seeded);
    return seeded;
  }

  function saveLocalFallback(data) {
    try {
      global.localStorage.setItem(LOCAL_KEY, JSON.stringify(data));
      return true;
    } catch (e) {
      return false;
    }
  }

  async function syncWorkspace() {
    if (backendAvailable) {
      const payload = await api("GET", "/api/workspace");
      state.users = payload.users || [];
      state.tasks = payload.tasks || [];
      state.notes = payload.notes || [];
      state.events = payload.events || [];
      state.files = payload.files || [];
      state.timerSessions = payload.timerSessions || [];
      state.notifications = payload.notifications || [];
      state.activityFeed = payload.activityFeed || [];
    } else {
      const local = ensureLocalFallback();
      state.users = local.users || [];
      state.tasks = local.tasks || [];
      state.notes = local.notes || [];
      state.events = local.events || [];
      state.files = local.files || [];
      state.timerSessions = local.timerSessions || [];
      state.notifications = (local.notifications || []).filter((n) => currentUser && n.userId === currentUser.id);
      state.activityFeed = local.activityFeed || [];
    }
    return state;
  }

  function getState() {
    return state;
  }

  function getCurrentUser() {
    return currentUser;
  }

  function setCurrentUser(user) {
    currentUser = user;
    if (user) {
      state.theme = user.theme || state.theme;
      state.lang = user.lang || state.lang;
      if (Deskora.I18n) Deskora.I18n.setLang(state.lang);
      saveLocalPrefs();
    }
  }

  // RBAC permissions matrix for Admin, Member, Viewer
  function isViewer(user) {
    return !user || user.role === "viewer";
  }

  function isAdmin(user) {
    return Boolean(user && user.role === "admin");
  }

  function canWrite(user) {
    return Boolean(user && (user.role === "admin" || user.role === "member"));
  }

  function canComment(user) {
    return canWrite(user);
  }

  function canSeeItem(user, item) {
    if (!user || !item) return false;
    if (item.scope === "shared") return true;
    return item.ownerId === user.id || item.assigneeId === user.id;
  }

  function canEditItem(user, item) {
    if (!user || !item || user.role === "viewer") return false;
    if (user.role === "admin") return true;
    return item.ownerId === user.id || item.scope === "shared" || item.assigneeId === user.id;
  }

  function canDeleteItem(user, item) {
    if (!user || !item || user.role === "viewer") return false;
    if (user.role === "admin") return true;
    return item.ownerId === user.id;
  }

  function canCreateShared(user) {
    return canWrite(user);
  }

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
    uid,
    escapeHtml,
    toISODate,
    addDaysISO,
    formatDateShort,
    formatRelativeTime,
    formatBytes,
    detectBackend,
    isBackendMode: () => backendAvailable,
    api,
    getToken,
    setToken,
    syncWorkspace,
    getState,
    getCurrentUser,
    setCurrentUser,
    loadLocalPrefs,
    saveLocalPrefs,
    ensureLocalFallback,
    saveLocalFallback,
    hashLocal,
    isViewer,
    isAdmin,
    canWrite,
    canComment,
    canSeeItem,
    canEditItem,
    canDeleteItem,
    canCreateShared,
    showToast,
    openModal,
    closeModal,
  };
})(window);
