/* ==========================================================================
   Deskora v0 — Main Application Shell, Router & Command Palette
   ========================================================================== */

(function (global) {
  "use strict";

  const Deskora = (global.Deskora = global.Deskora || {});

  let currentViewKey = "dashboard";
  let clockInterval = null;

  const NAV_ITEMS = [
    {
      key: "dashboard",
      label: "Dashboard",
      section: "Workspace",
      icon: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/></svg>`,
      count: () => null,
    },
    {
      key: "tasks",
      label: "Tasks",
      section: "Workspace",
      icon: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>`,
      count: (user, state) =>
        state.tasks.filter((t) => Deskora.Store.canSeeItem(user, t) && t.status !== "done").length,
    },
    {
      key: "notes",
      label: "Notes",
      section: "Workspace",
      icon: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>`,
      count: (user, state) => state.notes.filter((n) => Deskora.Store.canSeeItem(user, n)).length,
    },
    {
      key: "timer",
      label: "Focus Timer",
      section: "Workspace",
      icon: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2"/><path d="M5 3 2 6"/><path d="m22 6-3-3"/><path d="M12 2v3"/></svg>`,
      count: () => null,
    },
    {
      key: "calendar",
      label: "Calendar",
      section: "Workspace",
      icon: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>`,
      count: (user, state) => {
        const today = Deskora.Store.toISODate(new Date());
        return state.events.filter((e) => Deskora.Store.canSeeItem(user, e) && e.date >= today).length;
      },
    },
    {
      key: "files",
      label: "File Vault",
      section: "Workspace",
      icon: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>`,
      count: (user, state) => state.files.filter((f) => Deskora.Store.canSeeItem(user, f)).length,
    },
    {
      key: "admin",
      label: "Team & Access",
      section: "Administration",
      roles: ["admin", "staff"],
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
    admin: () => Deskora.Views.Admin,
  };

  function applyTheme(theme) {
    const val = theme === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", val);
    const label = document.getElementById("theme-label");
    const icon = document.getElementById("theme-icon");
    if (label) label.textContent = val === "dark" ? "Light" : "Dark";
    if (icon) {
      icon.innerHTML =
        val === "dark"
          ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/></svg>`
          : `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;
    }
  }

  function toggleTheme() {
    const state = Deskora.Store.getState();
    state.theme = state.theme === "dark" ? "light" : "dark";
    Deskora.Store.saveState();
    applyTheme(state.theme);
  }

  function renderSidebar(user) {
    const state = Deskora.Store.getState();
    const { escapeHtml } = Deskora.Store;
    const navEl = document.getElementById("sidebar-nav");
    const userCard = document.getElementById("sidebar-user-card");

    const sections = {};
    NAV_ITEMS.forEach((item) => {
      if (item.roles && !item.roles.includes(user.role)) return;
      sections[item.section] = sections[item.section] || [];
      sections[item.section].push(item);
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
                  <span>${escapeHtml(item.label)}</span>
                </span>
                ${c !== null ? `<span class="nav-count">${c}</span>` : ""}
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

    const roleInfo = Deskora.Auth.ROLE_INFO[user.role] || Deskora.Auth.ROLE_INFO.user;
    userCard.innerHTML = `
      <div class="avatar">${escapeHtml(Deskora.Auth.getInitials(user.name))}</div>
      <div class="user-card-info">
        <div class="user-card-name">${escapeHtml(user.name)}</div>
        <div class="user-card-meta">
          <span class="badge ${roleInfo.badgeClass}">${escapeHtml(roleInfo.label)}</span>
        </div>
      </div>
    `;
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

    const viewFactory = VIEW_MAP[currentViewKey] || VIEW_MAP.dashboard;
    const view = viewFactory();
    const ctx = { navigate, rerender };

    renderSidebar(user);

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

  // Command Palette
  function openCommandPalette() {
    const user = Deskora.Auth.getCurrentUser();
    if (!user) return;
    const modal = document.getElementById("cmd-modal");
    const input = document.getElementById("cmd-input");
    modal.classList.remove("hidden");
    input.value = "";
    renderCommandResults("");
    setTimeout(() => input.focus(), 10);
  }

  function closeCommandPalette() {
    document.getElementById("cmd-modal").classList.add("hidden");
  }

  function renderCommandResults(query) {
    const user = Deskora.Auth.getCurrentUser();
    const state = Deskora.Store.getState();
    const { escapeHtml } = Deskora.Store;
    const q = (query || "").trim().toLowerCase();
    const ctx = { navigate, rerender };

    const items = [];

    // Navigation commands
    NAV_ITEMS.forEach((nav) => {
      if (nav.roles && !nav.roles.includes(user.role)) return;
      items.push({
        label: `Go to ${nav.label}`,
        hint: "Module",
        run: () => navigate(nav.key),
      });
    });

    // Quick creation actions
    items.push(
      {
        label: "Create New Task",
        hint: "Action",
        run: () => {
          navigate("tasks");
          Deskora.Views.Tasks.openTaskModal(null, ctx);
        },
      },
      {
        label: "Create New Note",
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
          const active = Deskora.Views.Notes.getSelectedNote();
          if (active && Deskora.AI) {
            Deskora.AI.openSummarizerModal(active, ctx);
          } else {
            Deskora.Store.showToast("Select or create a note first.", "info");
          }
        },
      },
      {
        label: "Create Calendar Event",
        hint: "Action",
        run: () => {
          navigate("calendar");
          Deskora.Views.Calendar.openEventModal(null, Deskora.Store.toISODate(new Date()), ctx);
        },
      },
      {
        label: "Toggle Light / Dark Theme",
        hint: "Preference",
        run: () => toggleTheme(),
      },
      {
        label: "Sign Out",
        hint: "Session",
        run: () => {
          Deskora.Auth.signOut();
          showAuthGate();
        },
      }
    );

    // Search tasks & notes when query present
    if (q) {
      state.tasks
        .filter((t) => Deskora.Store.canSeeItem(user, t) && t.title.toLowerCase().includes(q))
        .slice(0, 5)
        .forEach((t) =>
          items.push({
            label: t.title,
            hint: `Task (${t.status})`,
            run: () => {
              navigate("tasks");
              Deskora.Views.Tasks.openTaskModal(t.id, ctx);
            },
          })
        );

      state.notes
        .filter(
          (n) =>
            Deskora.Store.canSeeItem(user, n) &&
            `${n.title} ${n.folder} ${(n.tags || []).join(" ")}`.toLowerCase().includes(q)
        )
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
        .filter(
          (f) =>
            Deskora.Store.canSeeItem(user, f) &&
            `${f.name} ${f.folder} ${(f.tags || []).join(" ")}`.toLowerCase().includes(q)
        )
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
      resultsEl.innerHTML = `<div class="text-muted" style="padding:14px; text-align:center;">No matching commands or items.</div>`;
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
    const now = new Date();
    el.textContent = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  function closeMobileSidebar() {
    const sb = document.getElementById("sidebar");
    if (sb) sb.classList.remove("open");
  }

  function showAuthGate() {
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
    rerender();
  }

  function init() {
    const state = Deskora.Store.getState();
    applyTheme(state.theme);

    // Global buttons
    document.getElementById("theme-toggle-btn").onclick = toggleTheme;
    document.getElementById("signout-btn").onclick = () => {
      Deskora.Auth.signOut();
      Deskora.Store.showToast("Signed out", "info");
      showAuthGate();
    };
    document.getElementById("cmd-trigger-btn").onclick = openCommandPalette;

    // Sidebar timer mini widget quick link
    const timerWidgetBtn = document.querySelector("#sidebar-timer-widget [data-nav='timer']");
    if (timerWidgetBtn) {
      timerWidgetBtn.onclick = () => navigate("timer");
    }

    // Mobile sidebar controls
    document.getElementById("sidebar-open-btn").onclick = () => {
      document.getElementById("sidebar").classList.add("open");
    };
    document.getElementById("sidebar-close-btn").onclick = closeMobileSidebar;

    // Modal close handlers
    document.getElementById("app-modal-close").onclick = Deskora.Store.closeModal;
    document.getElementById("app-modal").onclick = (e) => {
      if (e.target.id === "app-modal") Deskora.Store.closeModal();
    };

    // Command palette handlers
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

    // Keyboard shortcuts
    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (cmdModal.classList.contains("hidden")) {
          openCommandPalette();
        } else {
          closeCommandPalette();
        }
      } else if (e.key === "Escape") {
        closeCommandPalette();
        Deskora.Store.closeModal();
      }
    });

    updateClock();
    if (!clockInterval) clockInterval = setInterval(updateClock, 15000);

    if (Deskora.Auth.getCurrentUser()) {
      showAppShell();
    } else {
      showAuthGate();
    }
  }

  Deskora.App = {
    init,
    navigate,
    rerender,
    getCurrentView: () => currentViewKey,
  };

  document.addEventListener("DOMContentLoaded", init);
})(window);
