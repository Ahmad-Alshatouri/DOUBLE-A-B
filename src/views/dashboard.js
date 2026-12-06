/* ==========================================================================
   Deskora v0 — Dashboard View
   ========================================================================== */

(function (global) {
  "use strict";

  const Deskora = (global.Deskora = global.Deskora || {});

  function render(container, ctx) {
    const { Store, Auth } = Deskora;
    const state = Store.getState();
    const user = Auth.getCurrentUser();
    const { escapeHtml, toISODate, formatDateShort, formatRelativeTime } = Store;
    const today = toISODate(new Date());

    const visibleTasks = state.tasks.filter((t) => Store.canSeeItem(user, t));
    const openTasks = visibleTasks.filter((t) => t.status !== "done");
    const dueTodayTasks = openTasks.filter((t) => t.dueDate === today);
    const overdueTasks = openTasks.filter((t) => t.dueDate && t.dueDate < today);

    const visibleNotes = state.notes.filter((n) => Store.canSeeItem(user, n));
    const visibleEvents = state.events
      .filter((e) => Store.canSeeItem(user, e) && e.date >= today)
      .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));

    const visibleFiles = state.files.filter((f) => Store.canSeeItem(user, f));
    const mySessionsToday = state.timerSessions.filter(
      (s) => s.userId === user.id && s.completedAt && s.completedAt.slice(0, 10) === today
    );
    const focusMinutesToday = mySessionsToday.reduce((sum, s) => sum + (Number(s.minutes) || 0), 0);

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
          <div class="kpi-foot">${mySessionsToday.length} completed session(s)</div>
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
          <div class="card">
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
          </div>

          <div class="card">
            <div class="card-header">
              <h3 class="card-title">Priority &amp; Due Tasks</h3>
              <button type="button" class="btn btn-xs btn-ghost" data-dash-nav="tasks">Open Tasks</button>
            </div>
            ${
              openTasks.length === 0
                ? `<div class="empty-state">All caught up! No active tasks.</div>`
                : `<div class="task-list">
                    ${openTasks
                      .slice(0, 5)
                      .map((t) => {
                        const canEdit = Store.canEditItem(user, t);
                        const attCount =
                          (Array.isArray(t.linkedNoteIds) ? t.linkedNoteIds.length : 0) +
                          (Array.isArray(t.linkedFileIds) ? t.linkedFileIds.length : 0);
                        return `
                          <div class="task-row">
                            <div class="task-row-left">
                              <input type="checkbox" class="task-check" data-dash-toggle="${escapeHtml(t.id)}" ${canEdit ? "" : "disabled"} />
                              <div>
                                <div class="task-title">${escapeHtml(t.title)}</div>
                                <div class="task-meta">
                                  <span class="badge ${priorityBadge(t.priority)}">${escapeHtml(t.priority)}</span>
                                  <span>${t.dueDate ? "Due " + escapeHtml(formatDateShort(t.dueDate)) : "No due date"}</span>
                                  ${t.scope === "shared" ? `<span class="badge badge-info">Shared</span>` : ""}
                                  ${attCount > 0 ? `<span class="badge badge-subtle">📎 ${attCount}</span>` : ""}
                                </div>
                              </div>
                            </div>
                          </div>
                        `;
                      })
                      .join("")}
                  </div>`
            }
          </div>
        </div>

        <div style="display:flex; flex-direction:column; gap:16px;">
          <div class="card">
            <div class="card-header">
              <h3 class="card-title">Upcoming Schedule</h3>
              <button type="button" class="btn btn-xs btn-ghost" data-dash-nav="calendar">Calendar</button>
            </div>
            ${
              visibleEvents.length === 0
                ? `<div class="empty-state">No upcoming events scheduled.</div>`
                : `<div style="display:flex; flex-direction:column; gap:8px;">
                    ${visibleEvents
                      .slice(0, 5)
                      .map(
                        (ev) => `
                        <div style="display:flex; align-items:center; justify-content:space-between; padding:9px 11px; border:1px solid var(--border); border-radius:var(--radius-sm);">
                          <div>
                            <div style="font-weight:600; font-size:13px;">${escapeHtml(ev.title)}</div>
                            <div class="text-muted" style="font-size:12px;">
                              ${escapeHtml(formatDateShort(ev.date))} · ${escapeHtml(ev.startTime || "All day")}${ev.endTime ? " – " + escapeHtml(ev.endTime) : ""}
                            </div>
                          </div>
                          <span class="badge badge-accent">${escapeHtml(ev.category)}</span>
                        </div>
                      `
                      )
                      .join("")}
                  </div>`
            }
          </div>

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

    container.querySelectorAll("[data-dash-toggle]").forEach((cb) => {
      cb.addEventListener("change", () => {
        const id = cb.getAttribute("data-dash-toggle");
        const task = state.tasks.find((t) => t.id === id);
        if (!task || !Store.canEditItem(user, task)) return;
        task.status = cb.checked ? "done" : "todo";
        task.updatedAt = new Date().toISOString();
        Store.saveState();
        Store.showToast(`Marked "${task.title}" as ${task.status}`, "success");
        ctx.rerender();
      });
    });

    const qcForm = document.getElementById("dash-quick-capture");
    if (qcForm) {
      qcForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const type = document.getElementById("qc-type").value;
        const sel = document.getElementById("qc-priority").value;
        const title = document.getElementById("qc-title").value.trim();
        if (!title) return;
        const now = new Date().toISOString();

        if (type === "task") {
          state.tasks.unshift({
            id: Store.uid("tsk"),
            title,
            description: "",
            status: "todo",
            priority: sel,
            dueDate: today,
            tags: ["quick"],
            scope: "personal",
            ownerId: user.id,
            assigneeId: user.id,
            createdAt: now,
            updatedAt: now,
          });
          Store.logAudit("TASK_CREATED", title);
          Store.showToast("Task added to Today's list", "success");
        } else {
          const folderMap = { medium: "Personal", high: "Work", urgent: "Ideas", low: "Personal" };
          const noteId = Store.uid("nte");
          state.notes.unshift({
            id: noteId,
            title,
            folder: folderMap[sel] || "Personal",
            pinned: false,
            scope: "personal",
            ownerId: user.id,
            tags: ["quick-note"],
            content: `# ${title}\n\nCaptured on ${today}.`,
            createdAt: now,
            updatedAt: now,
          });
          Store.logAudit("NOTE_CREATED", title);
          Store.showToast("Quick note saved", "success");
        }
        Store.saveState();
        ctx.rerender();
      });
    }
  }

  function priorityBadge(p) {
    if (p === "urgent") return "badge-danger";
    if (p === "high") return "badge-warning";
    if (p === "medium") return "badge-accent";
    return "badge-subtle";
  }

  Deskora.Views = Deskora.Views || {};
  Deskora.Views.Dashboard = {
    title: "Dashboard",
    subtitle: "Command center & daily overview",
    render,
    getTopbarActions: (ctx) => [
      { label: "+ New Task", variant: "btn-primary", onClick: () => Deskora.Views.Tasks.openTaskModal(null, ctx) },
    ],
  };
})(window);
