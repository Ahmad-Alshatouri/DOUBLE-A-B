/* ==========================================================================
   Deskora v0 — Dashboard View
   ========================================================================== */

(function (global) {
  "use strict";

  const Deskora = (global.Deskora = global.Deskora || {});

  function render(container, ctx) {
    const { Store, Auth, Tasks } = Deskora;
    const state = Store.getState();
    const user = Auth.getCurrentUser();
    const canWrite = Store.canWrite(user);
    const { escapeHtml, toISODate, formatDateShort, formatRelativeTime } = Store;
    const today = toISODate(new Date());

    const openTasks = Tasks.visible(user).filter(Tasks.isOpen);
    const dueTodayTasks = openTasks.filter((t) => t.dueDate === today);
    const overdueTasks = openTasks.filter((task) => Tasks.isOverdue(task, today));

    const visibleNotes = state.notes.filter((n) => Store.canSeeItem(user, n));
    const { DayPlan, TodayTasks, UpcomingEvents, FocusNow } = Deskora.Widgets;
    const visibleEvents = UpcomingEvents.getUpcomingEvents(user, state).map((i) => i.event);

    const visibleFiles = state.files.filter((f) => Store.canSeeItem(user, f));
    // Local-day filter (completedAt is UTC, so slicing it gave the wrong day near midnight)
    const mySessionsToday = Deskora.Timer.getSessions(user.id, "today");
    const focusMinutesToday = mySessionsToday.reduce((sum, s) => sum + s.actualMinutes, 0);

    const roleInfo = Auth.ROLE_INFO[user.role] || Auth.ROLE_INFO.user;
    const hour = new Date().getHours();
    const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

    container.innerHTML = `
      <div class="card" style="margin-bottom: 16px; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:12px;">
        <div>
          <h3 style="margin:0 0 4px 0; font-size:18px;">${escapeHtml(greeting)}, ${escapeHtml(user.name)}</h3>
          <div class="text-muted" style="font-size:13px;">
            Signed in as <span class="badge ${roleInfo.badgeClass}">${escapeHtml(roleInfo.label)}</span>
            · ${escapeHtml(roleInfo.description)}
          </div>
        </div>
        <div class="toolbar-group">
          <button type="button" class="btn btn-sm" data-dash-nav="timer">Start Focus Timer</button>
          <button type="button" class="btn btn-sm btn-primary" data-dash-nav="tasks">View All Tasks</button>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card" data-dash-nav="tasks">
          <div class="kpi-label">Active Tasks</div>
          <div class="kpi-value">${openTasks.length}</div>
          <div class="kpi-foot">${dueTodayTasks.length} due today · ${overdueTasks.length} overdue</div>
        </div>
        <div class="kpi-card" data-dash-nav="timer">
          <div class="kpi-label">Focus Today</div>
          <div class="kpi-value">${focusMinutesToday}m</div>
          <div class="kpi-foot">${mySessionsToday.length} focus session(s)</div>
        </div>
        <div class="kpi-card" data-dash-nav="notes">
          <div class="kpi-label">Notes</div>
          <div class="kpi-value">${visibleNotes.length}</div>
          <div class="kpi-foot">${visibleNotes.filter((n) => n.pinned).length} pinned</div>
        </div>
        <div class="kpi-card" data-dash-nav="calendar">
          <div class="kpi-label">Upcoming Events</div>
          <div class="kpi-value">${visibleEvents.length}</div>
          <div class="kpi-foot">${visibleEvents[0] ? `Next: ${formatDateShort(visibleEvents[0].date)}` : "Clear schedule"}</div>
        </div>
        <div class="kpi-card" data-dash-nav="files">
          <div class="kpi-label">File Vault</div>
          <div class="kpi-value">${visibleFiles.length}</div>
          <div class="kpi-foot">Stored locally</div>
        </div>
      </div>

      <div class="dashboard-grid">
        <div style="display:flex; flex-direction:column; gap:16px;">
          ${DayPlan.render()}
          ${TodayTasks.render(user, state)}

          ${canWrite ? `<div class="card">
            <div class="card-header">
              <h3 class="card-title">Quick Capture</h3>
              <span class="badge badge-subtle">Saves immediately</span>
            </div>
            <form id="dash-quick-capture">
              <div class="form-row">
                <div class="form-group">
                  <label for="qc-type">Type</label>
                  <select id="qc-type">
                    <option value="task">Task</option>
                    <option value="note">Quick Note</option>
                  </select>
                </div>
                <div class="form-group">
                  <label for="qc-priority">Priority / Folder</label>
                  <select id="qc-priority">
                    <option value="medium">Medium Priority / Personal</option>
                    <option value="high">High Priority / Work</option>
                    <option value="urgent">Urgent / Ideas</option>
                    <option value="low">Low Priority / Personal</option>
                  </select>
                </div>
              </div>
              <div class="form-group">
                <label for="qc-title">Title</label>
                <input id="qc-title" type="text" required placeholder="e.g. Draft release checklist or jot down an idea..." />
              </div>
              <div style="display:flex; justify-content:flex-end;">
                <button type="submit" class="btn btn-primary btn-sm">Add to Workspace</button>
              </div>
            </form>
          </div>` : ""}
        </div>

        <div style="display:flex; flex-direction:column; gap:16px;">
          ${FocusNow.render(user, state)}

          ${UpcomingEvents.render(user, state)}

          <div class="card">
            <div class="card-header">
              <h3 class="card-title">Pinned Notes</h3>
              <button type="button" class="btn btn-xs btn-ghost" data-dash-nav="notes">Open Notes</button>
            </div>
            ${
              visibleNotes.length === 0
                ? `<div class="empty-state">No notes yet.</div>`
                : `<div style="display:flex; flex-direction:column; gap:8px;">
                    ${visibleNotes
                      .slice()
                      .sort((a, b) => Number(b.pinned) - Number(a.pinned))
                      .slice(0, 4)
                      .map(
                        (n) => `
                        <button type="button" class="note-list-item" data-dash-note="${escapeHtml(n.id)}" style="border:1px solid var(--border);">
                          <div class="note-list-title">
                            <span>${n.pinned ? "📌 " : ""}${escapeHtml(n.title)}</span>
                            <span class="badge badge-subtle">${escapeHtml(n.folder)}</span>
                          </div>
                          <div class="note-list-excerpt">${escapeHtml(n.content.replace(/[#*`>-]/g, "").slice(0, 80))}</div>
                          <div class="text-muted" style="font-size:11px; margin-top:4px;">Updated ${escapeHtml(formatRelativeTime(n.updatedAt))}</div>
                        </button>
                      `
                      )
                      .join("")}
                  </div>`
            }
          </div>
        </div>
      </div>
    `;

    container.querySelectorAll("[data-dash-nav]").forEach((el) => {
      el.addEventListener("click", () => ctx.navigate(el.getAttribute("data-dash-nav")));
    });

    container.querySelectorAll("[data-dash-note]").forEach((el) => {
      el.addEventListener("click", () => {
        Deskora.Views.Notes.selectNote(el.getAttribute("data-dash-note"));
        ctx.navigate("notes");
      });
    });

    DayPlan.bind(container);
    TodayTasks.bind(container, ctx);
    UpcomingEvents.bind(container, ctx);
    FocusNow.bind(container, ctx);

    const qcForm = document.getElementById("dash-quick-capture");
    if (qcForm) {
      qcForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const type = document.getElementById("qc-type").value;
        const sel = document.getElementById("qc-priority").value;
        const title = document.getElementById("qc-title").value.trim();
        if (!title) return;
        const now = new Date().toISOString();

        const submit = qcForm.querySelector('[type="submit"]');
        if (submit.disabled) return;
        submit.disabled = true;
        try {
          if (type === "task") {
            await Tasks.create({ title, priority: sel, dueDate: today, tags: ["quick"], scope: "personal" });
            Store.showToast("Task added to Today's list", "success");
          } else {
            const folderMap = { medium: "Personal", high: "Work", urgent: "Ideas", low: "Personal" };
            const note = { title, folder: folderMap[sel] || "Personal", scope: "personal", tags: ["quick-note"], content: `# ${title}\n\nCaptured on ${today}.` };
            if (Store.isBackendMode()) await Store.api("POST", "/api/notes", note);
            else {
              const local = Store.ensureLocalFallback();
              local.notes.unshift({ ...note, id: Store.uid("nte"), ownerId: user.id, pinned: false, createdAt: now, updatedAt: now });
              if (!Store.saveLocalFallback(local)) throw new Error("Deskora could not save the note to browser storage.");
            }
            await Store.syncWorkspace();
            Store.showToast("Quick note saved", "success");
          }
          ctx.rerender();
        } catch (error) {
          Store.showToast(error.message, "danger");
        } finally {
          submit.disabled = false;
        }
      });
    }
  }

  Deskora.Views = Deskora.Views || {};
  Deskora.Views.Dashboard = {
    title: "Dashboard",
    subtitle: "Command center & daily overview",
    render,
    getTopbarActions: (ctx) => Deskora.Views.Tasks.getTopbarActions(ctx),
  };
})(window);
