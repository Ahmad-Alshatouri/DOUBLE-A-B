/* ==========================================================================
   Deskora v1 — Main App Shell, Router, Notifications & Command Palette
   ========================================================================== */

(function (global) {
  "use strict";

  const Deskora = (global.Deskora = global.Deskora || {});

  let currentViewKey = "dashboard";
  let clockInterval = null;
  let syncInterval = null;

  const NAV_ITEMS = [
    {
      key: "dashboard",
      labelKey: "nav_dashboard",
      sectionKey: "nav_sec_workspace",
      icon: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/></svg>`,
      count: () => null,
    },
    {
      key: "tasks",
      labelKey: "nav_tasks",
      sectionKey: "nav_sec_workspace",
      icon: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>`,
      count: (user) => Deskora.Tasks.visible(user).filter(Deskora.Tasks.isOpen).length,
      countLabel: "open tasks",
    },
    {
      key: "notes",
      labelKey: "nav_notes",
      sectionKey: "nav_sec_workspace",
      icon: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>`,
      count: (user, state) => state.notes.filter((n) => Deskora.Store.canSeeItem(user, n)).length,
    },
    {
      key: "timer",
      labelKey: "nav_timer",
      sectionKey: "nav_sec_workspace",
      icon: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2"/><path d="M5 3 2 6"/><path d="m22 6-3-3"/><path d="M12 2v3"/></svg>`,
      count: () => null,
    },
    {
      key: "calendar",
      labelKey: "nav_calendar",
      sectionKey: "nav_sec_workspace",
      icon: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>`,
      count: (user, state) => {
        const today = Deskora.Store.toISODate(new Date());
        const events = state.events.filter((event) => Deskora.Store.canSeeItem(user, event) && event.date >= today);
        const tasks = Deskora.Tasks.visible(user).filter((task) => Deskora.Tasks.isOpen(task) && Deskora.Tasks.isDateKey(task.dueDate) && task.dueDate >= today);
        return events.length + tasks.length;
      },
      countLabel: "upcoming events and task deadlines",
    },
    {
      key: "files",
      labelKey: "nav_files",
      sectionKey: "nav_sec_workspace",
      icon: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>`,
      count: (user, state) => state.files.filter((f) => Deskora.Store.canSeeItem(user, f)).length,
    },
    {
      key: "activity",
      labelKey: "nav_activity",
      sectionKey: "nav_sec_collab",
      icon: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>`,
      count: (user, state) => (state.activityFeed || []).length,
    },
    {
      key: "settings",
      labelKey: "nav_settings",
      sectionKey: "nav_sec_collab",
      icon: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`,
      count: () => null,
    },
    {
      key: "admin",
      labelKey: "nav_admin",
      sectionKey: "nav_sec_admin",
      roles: ["admin", "member"],
      icon: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>`,
      count: (user, state) => state.users.length,
    },
  ];

  const VIEW_MAP = {
    dashboard: () => Deskora.Views.Dashboard,
    tasks: () => Deskora.Views.Tasks,
    notes: () => Deskora.Views.Notes,
    timer: () => Deskora.Views.Timer,
    calendar: () => Deskora.Views.Calendar,
    files: () => Deskora.Views.Files,
    activity: () => Deskora.Views.Activity,
    settings: () => Deskora.Views.Settings,
    admin: () => Deskora.Views.Admin,
  };

  function applyTheme(theme) {
    const val = theme === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", val);
    const label = document.getElementById("theme-label");
    const icon = document.getElementById("theme-icon");
    if (label && Deskora.I18n) {
      label.textContent = val === "dark" ? Deskora.I18n.t("theme_light") : Deskora.I18n.t("theme_dark");
    }
    if (icon) {
      icon.innerHTML =
        val === "dark"
          ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/></svg>`
          : `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;
    }
  }

  function renderNotifications() {
    const { Store, I18n } = Deskora;
    const t = I18n.t;
    const state = Store.getState();
    const { escapeHtml, formatRelativeTime } = Store;
    const list = state.notifications || [];
    const unreadCount = list.filter((n) => !n.isRead).length;

    const badge = document.getElementById("notif-badge");
    const pop = document.getElementById("notif-popover");
    if (badge) {
      badge.textContent = String(unreadCount);
      badge.classList.toggle("hidden", unreadCount === 0);
    }
    if (!pop) return;

    pop.innerHTML = `
      <div class="notif-popover-header">
        <span>${escapeHtml(t("notifications"))} (${unreadCount} ${escapeHtml(t("unread"))})</span>
        ${unreadCount > 0 ? `<button type="button" class="btn btn-xs btn-ghost" id="notif-mark-all">${escapeHtml(t("mark_all_read"))}</button>` : ""}
      </div>
      <div class="notif-list">
        ${
          list.length === 0
            ? `<div class="text-muted" style="padding:20px; text-align:center; font-size:12.5px;">${escapeHtml(t("no_notifications"))}</div>`
            : list
                .map(
                  (n) => `
                  <button type="button" class="notif-item ${n.isRead ? "" : "unread"}" data-notif-id="${escapeHtml(n.id)}" data-notif-type="${escapeHtml(n.entityType)}" data-notif-entity="${escapeHtml(n.entityId)}">
                    <div style="font-weight:600; font-size:12.5px;">${escapeHtml(n.title)}</div>
                    <div class="text-muted" style="font-size:12px; margin-top:2px;">${escapeHtml(n.message)}</div>
                    <div class="text-muted" style="font-size:11px; margin-top:4px;">${escapeHtml(formatRelativeTime(n.createdAt))}</div>
                  </button>
                `
                )
                .join("")
        }
      </div>
    `;

    const markAll = pop.querySelector("#notif-mark-all");
    if (markAll) {
      markAll.onclick = async (e) => {
        e.stopPropagation();
        if (Store.isBackendMode()) {
          await Store.api("POST", "/api/notifications/read-all", {});
          await Store.syncWorkspace();
        } else {
          state.notifications.forEach((n) => (n.isRead = true));
        }
        renderNotifications();
      };
    }

    pop.querySelectorAll("[data-notif-id]").forEach((btn) => {
      btn.onclick = async () => {
        const nid = btn.getAttribute("data-notif-id");
        const etype = btn.getAttribute("data-notif-type");
        const eid = btn.getAttribute("data-notif-entity");
        if (Store.isBackendMode()) {
          await Store.api("POST", `/api/notifications/${encodeURIComponent(nid)}/read`, {});
          await Store.syncWorkspace();
        } else {
          const item = state.notifications.find((n) => n.id === nid);
          if (item) item.isRead = true;
        }
        pop.classList.add("hidden");
        renderNotifications();
        if (etype === "task" && eid) {
          navigate("tasks");
          Deskora.Views.Tasks.openTaskDetailsModal(eid, { navigate, rerender });
        }
      };
    });
  }

  function renderSidebar(user) {
    const { Store, Auth, I18n } = Deskora;
    const t = I18n.t;
    const state = Store.getState();
    const { escapeHtml } = Store;
    const navEl = document.getElementById("sidebar-nav");
    const userCard = document.getElementById("sidebar-user-card");
    const cmdText = document.getElementById("cmd-trigger-text");
    if (cmdText) cmdText.textContent = t("cmd_placeholder");

    const sections = {};
    NAV_ITEMS.forEach((item) => {
      if (item.roles && !item.roles.includes(user.role)) return;
      const secName = t(item.sectionKey);
      sections[secName] = sections[secName] || [];
      sections[secName].push(item);
    });

    navEl.innerHTML = Object.keys(sections)
      .map((sec) => {
        const itemsHtml = sections[sec]
          .map((item) => {
            const c = item.count(user, state);
            return `
              <button type="button" class="nav-item ${currentViewKey === item.key ? "active" : ""}" data-nav="${item.key}">
                <span class="nav-item-left">
                  ${item.icon}
                  <span>${escapeHtml(t(item.labelKey))}</span>
                </span>
                ${c !== null ? `<span class="nav-count"${item.countLabel ? ` aria-label="${c} ${item.countLabel}" title="${c} ${item.countLabel}"` : ""}>${c}</span>` : ""}
              </button>
            `;
          })
          .join("");
        return `<div class="nav-section-label">${escapeHtml(sec)}</div>${itemsHtml}`;
      })
      .join("");

    navEl.querySelectorAll("[data-nav]").forEach((btn) => {
      btn.onclick = () => {
        navigate(btn.getAttribute("data-nav"));
        closeMobileSidebar();
      };
    });

    const roleInfo = Auth.ROLE_INFO[user.role] || Auth.ROLE_INFO.viewer;
    userCard.innerHTML = `
      <div class="avatar">${escapeHtml(Auth.getInitials(user.name))}</div>
      <div class="user-card-info">
        <div class="user-card-name">${escapeHtml(user.name)}</div>
        <div class="user-card-meta">
          <span class="badge ${roleInfo.badgeClass}">${escapeHtml(Auth.getRoleLabel(user.role))}</span>
          <span>@${escapeHtml(user.username || "")}</span>
        </div>
      </div>
    `;

    const langBtn = document.getElementById("lang-toggle-btn");
    if (langBtn) langBtn.textContent = I18n.getLang().toUpperCase();
  }

  function navigate(viewKey) {
    if (!VIEW_MAP[viewKey]) viewKey = "dashboard";
    currentViewKey = viewKey;
    rerender();
  }

  function rerender() {
    const user = Deskora.Auth.getCurrentUser();
    if (!user) {
      showAuthGate();
      return;
    }

    const { I18n, Store } = Deskora;
    applyTheme(Store.getState().theme);
    I18n.setLang(Store.getState().lang);

    const viewFactory = VIEW_MAP[currentViewKey] || VIEW_MAP.dashboard;
    const view = viewFactory();
    const ctx = { navigate, rerender };

    renderSidebar(user);
    renderNotifications();

    const viewerBanner = document.getElementById("viewer-banner");
    if (viewerBanner) {
      if (Store.isViewer(user)) {
        viewerBanner.textContent = I18n.t("viewer_banner");
        viewerBanner.classList.remove("hidden");
      } else {
        viewerBanner.classList.add("hidden");
      }
    }

    const titleEl = document.getElementById("view-title");
    const subEl = document.getElementById("view-subtitle");
    const actionsEl = document.getElementById("topbar-actions");
    const container = document.getElementById("view-container");

    if (titleEl) titleEl.textContent = view.title;
    if (subEl) subEl.textContent = view.subtitle || "";

    if (actionsEl) {
      actionsEl.innerHTML = "";
      const actions = typeof view.getTopbarActions === "function" ? view.getTopbarActions(ctx) : [];
      actions.forEach((act) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = `btn btn-sm ${act.variant || ""}`.trim();
        b.textContent = act.label;
        b.onclick = act.onClick;
        actionsEl.appendChild(b);
      });
    }

    view.render(container, ctx);
  }

  function openCommandPalette() {
    const user = Deskora.Auth.getCurrentUser();
    if (!user) return;
    const modal = document.getElementById("cmd-modal");
    const input = document.getElementById("cmd-input");
    input.placeholder = Deskora.I18n.t("cmd_input_placeholder");
    modal.classList.remove("hidden");
    input.value = "";
    renderCommandResults("");
    setTimeout(() => input.focus(), 10);
  }

  function closeCommandPalette() {
    document.getElementById("cmd-modal").classList.add("hidden");
  }

  function renderCommandResults(query) {
    const { Store, I18n } = Deskora;
    const user = Deskora.Auth.getCurrentUser();
    const state = Store.getState();
    const { escapeHtml } = Store;
    const q = (query || "").trim().toLowerCase();
    const ctx = { navigate, rerender };

    const items = [];
    NAV_ITEMS.forEach((nav) => {
      if (nav.roles && !nav.roles.includes(user.role)) return;
      items.push({
        label: I18n.t(nav.labelKey),
        hint: "Module",
        run: () => navigate(nav.key),
      });
    });

    if (Store.canWrite(user)) {
      items.push(
        {
          label: I18n.t("new_task"),
          hint: "Action",
          run: () => {
            navigate("tasks");
            Deskora.Views.Tasks.openTaskModal(null, ctx);
          },
        },
        {
          label: I18n.t("new_note"),
          hint: "Action",
          run: () => {
            navigate("notes");
            Deskora.Views.Notes.createNewNote(ctx);
          },
        },
        {
          label: "AI Summarize Selected Note & Extract Tasks",
          hint: "AI Action",
          run: () => {
            navigate("notes");
            const active = Deskora.Views.Notes.getSelectedNote?.();
            if (active && Deskora.AI) Deskora.AI.openSummarizerModal(active, ctx);
            else Store.showToast("Select or create a note first.", "info");
          },
        }
      );
    }

    items.push(
      {
        label: "Toggle Light / Dark Theme",
        hint: "Settings",
        run: () =>
          Deskora.Views.Settings.updatePreferences(
            { theme: state.theme === "dark" ? "light" : "dark" },
            ctx
          ),
      },
      {
        label: "Switch English / Türkçe (EN / TR)",
        hint: "Settings",
        run: () =>
          Deskora.Views.Settings.updatePreferences(
            { lang: state.lang === "tr" ? "en" : "tr" },
            ctx
          ),
      },
      {
        label: I18n.t("signout"),
        hint: "Session",
        run: () => {
          Deskora.Auth.signOut();
          showAuthGate();
        },
      }
    );

    if (q) {
      state.tasks
        .filter((t) => Store.canSeeItem(user, t) && t.title.toLowerCase().includes(q))
        .slice(0, 5)
        .forEach((t) =>
          items.push({
            label: t.title,
            hint: `Task (${t.status})`,
            run: () => {
              navigate("tasks");
              Deskora.Views.Tasks.openTaskDetailsModal(t.id, ctx);
            },
          })
        );

      state.notes
        .filter((n) => Store.canSeeItem(user, n) && `${n.title} ${n.folder} ${(n.tags || []).join(" ")}`.toLowerCase().includes(q))
        .slice(0, 5)
        .forEach((n) =>
          items.push({
            label: n.title,
            hint: `Note (${n.folder})`,
            run: () => {
              Deskora.Views.Notes.selectNote(n.id);
              navigate("notes");
            },
          })
        );

      state.files
        .filter((f) => Store.canSeeItem(user, f) && `${f.name} ${f.folder} ${(f.tags || []).join(" ")}`.toLowerCase().includes(q))
        .slice(0, 5)
        .forEach((f) =>
          items.push({
            label: f.name,
            hint: `File (${f.folder})`,
            run: () => {
              navigate("files");
              Deskora.Views.Files.openPreviewModal(f, ctx);
            },
          })
        );
    }

    const filtered = q ? items.filter((i) => `${i.label} ${i.hint}`.toLowerCase().includes(q)) : items;
    const resultsEl = document.getElementById("cmd-results");

    if (filtered.length === 0) {
      resultsEl.innerHTML = `<div class="text-muted" style="padding:14px; text-align:center;">No matches.</div>`;
      return;
    }

    resultsEl.innerHTML = filtered
      .slice(0, 12)
      .map(
        (it, idx) => `
        <button type="button" class="cmd-item ${idx === 0 ? "selected" : ""}" data-cmd-idx="${idx}">
          <span>${escapeHtml(it.label)}</span>
          <span class="badge badge-subtle">${escapeHtml(it.hint)}</span>
        </button>
      `
      )
      .join("");

    resultsEl.querySelectorAll("[data-cmd-idx]").forEach((btn) => {
      btn.onclick = () => {
        const chosen = filtered[Number(btn.getAttribute("data-cmd-idx"))];
        closeCommandPalette();
        if (chosen) chosen.run();
      };
    });
  }

  function updateClock() {
    const el = document.getElementById("topbar-clock");
    if (!el) return;
    el.textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  function closeMobileSidebar() {
    const sb = document.getElementById("sidebar");
    if (sb) sb.classList.remove("open");
  }

  function stopBackgroundSync() {
    if (syncInterval) {
      clearInterval(syncInterval);
      syncInterval = null;
    }
  }

  function refreshNavCounts(user) {
    const state = Deskora.Store.getState();
    for (const item of NAV_ITEMS) {
      const badge = document.querySelector(`[data-nav="${item.key}"] .nav-count`);
      if (!badge) continue;
      const count = item.count(user, state);
      if (badge.textContent === String(count)) continue;
      badge.textContent = count;
      if (item.countLabel) {
        const label = `${count} ${item.countLabel}`;
        badge.title = label;
        badge.setAttribute("aria-label", label);
      }
    }
  }

  function startBackgroundSync() {
    stopBackgroundSync();
    if (!Deskora.Store.isBackendMode()) return;
    syncInterval = setInterval(async () => {
      if (!Deskora.Auth.getCurrentUser()) return;
      try {
        await Deskora.Store.syncWorkspace();
        renderNotifications();
        const user = Deskora.Auth.getCurrentUser();
        if (user) refreshNavCounts(user);
      } catch (e) {}
    }, 8000);
  }

  function showAuthGate() {
    stopBackgroundSync();
    document.getElementById("app-shell").classList.add("hidden");
    document.getElementById("auth-screen").classList.remove("hidden");
    Deskora.Auth.renderAuthScreen(() => {
      currentViewKey = "dashboard";
      showAppShell();
    });
  }

  function showAppShell() {
    document.getElementById("auth-screen").classList.add("hidden");
    document.getElementById("app-shell").classList.remove("hidden");
    startBackgroundSync();
    rerender();
  }

  async function init() {
    const { Store, Auth, I18n } = Deskora;
    applyTheme(Store.getState().theme);
    I18n.setLang(Store.getState().lang);

    document.getElementById("theme-toggle-btn").onclick = () => {
      const next = Store.getState().theme === "dark" ? "light" : "dark";
      Deskora.Views.Settings.updatePreferences({ theme: next }, { navigate, rerender });
    };

    document.getElementById("lang-toggle-btn").onclick = () => {
      const next = I18n.getLang() === "tr" ? "en" : "tr";
      Deskora.Views.Settings.updatePreferences({ lang: next }, { navigate, rerender });
    };

    document.getElementById("signout-btn").onclick = () => {
      Auth.signOut();
      Store.showToast("Signed out", "info");
      showAuthGate();
    };
    document.getElementById("cmd-trigger-btn").onclick = openCommandPalette;

    const notifBell = document.getElementById("notif-bell-btn");
    const notifPop = document.getElementById("notif-popover");
    notifBell.onclick = (e) => {
      e.stopPropagation();
      notifPop.classList.toggle("hidden");
      renderNotifications();
    };
    document.addEventListener("click", (e) => {
      if (!notifPop.contains(e.target) && !notifBell.contains(e.target)) {
        notifPop.classList.add("hidden");
      }
    });

    const timerWidgetBtn = document.querySelector("#sidebar-timer-widget [data-nav='timer']");
    if (timerWidgetBtn) timerWidgetBtn.onclick = () => navigate("timer");

    document.getElementById("sidebar-open-btn").onclick = () => document.getElementById("sidebar").classList.add("open");
    document.getElementById("sidebar-close-btn").onclick = closeMobileSidebar;

    document.getElementById("app-modal-close").onclick = Store.closeModal;
    document.getElementById("app-modal").onclick = (e) => {
      if (e.target.id === "app-modal") Store.closeModal();
    };

    const cmdModal = document.getElementById("cmd-modal");
    const cmdInput = document.getElementById("cmd-input");
    cmdModal.onclick = (e) => {
      if (e.target.id === "cmd-modal") closeCommandPalette();
    };
    cmdInput.oninput = (e) => renderCommandResults(e.target.value);
    cmdInput.onkeydown = (e) => {
      if (e.key === "Enter") {
        const first = document.querySelector("#cmd-results .cmd-item");
        if (first) first.click();
      }
    };

    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (cmdModal.classList.contains("hidden")) openCommandPalette();
        else closeCommandPalette();
      } else if (e.key === "Escape") {
        closeCommandPalette();
        Store.closeModal();
        notifPop.classList.add("hidden");
      }
    });

    updateClock();
    if (!clockInterval) clockInterval = setInterval(updateClock, 15000);

    await Store.detectBackend();
    const restored = await Auth.restoreSession();
    if (restored) showAppShell();
    else showAuthGate();
  }

  Deskora.App = {
    init,
    navigate,
    rerender,
    applyTheme,
    getCurrentView: () => currentViewKey,
  };

  document.addEventListener("DOMContentLoaded", init);
})(window);
