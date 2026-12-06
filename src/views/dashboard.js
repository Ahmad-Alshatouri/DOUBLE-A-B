/* ==========================================================================
   Deskora v1 — Dashboard View (RBAC & Shared Activity Aware)
   ========================================================================== */

(function (global) {
  "use strict";

  const Deskora = (global.Deskora = global.Deskora || {});

  function priorityBadge(p) {
    if (p === "urgent") return "badge-danger";
    if (p === "high") return "badge-warning";
    if (p === "medium") return "badge-accent";
    return "badge-subtle";
  }

  function render(container, ctx) {
    const { Store, Auth, I18n } = Deskora;
    const t = I18n.t;
    const state = Store.getState();
    const user = Auth.getCurrentUser();
    const { escapeHtml, toISODate, formatDateShort, formatRelativeTime } = Store;
    const today = toISODate(new Date());
    const canWrite = Store.canWrite(user);

    const visibleTasks = state.tasks.filter((item) => Store.canSeeItem(user, item));
    const openTasks = visibleTasks.filter((item) => item.status !== "done");
    const dueTodayTasks = openTasks.filter((item) => item.dueDate === today);
    const overdueTasks = openTasks.filter((item) => item.dueDate && item.dueDate < today);

    const visibleNotes = state.notes.filter((n) => Store.canSeeItem(user, n));
    const visibleEvents = state.events
      .filter((e) => Store.canSeeItem(user, e) && e.date >= today)
      .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));

    const visibleFiles = state.files.filter((f) => Store.canSeeItem(user, f));
    const mySessionsToday = state.timerSessions.filter(
      (s) => s.userId === user.id && s.completedAt && s.completedAt.slice(0, 10) === today
    );
    const focusMinutesToday = mySessionsToday.reduce((sum, s) => sum + (Number(s.minutes) || 0), 0);

    const roleInfo = Auth.ROLE_INFO[user.role] || Auth.ROLE_INFO.viewer;
    const hour = new Date().getHours();
    const greeting =
      hour < 12 ? t("greeting_morning") : hour < 18 ? t("greeting_afternoon") : t("greeting_evening");

    container.innerHTML = `
      <div class="card" style="margin-bottom: 16px; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:12px;">
        <div>
          <h3 style="margin:0 0 4px 0; font-size:18px;">${escapeHtml(greeting)}, ${escapeHtml(user.name)}</h3>
          <div class="text-muted" style="font-size:13px;">
            <span class="badge ${roleInfo.badgeClass}">${escapeHtml(Auth.getRoleLabel(user.role))}</span>
            · ${escapeHtml(Auth.getRoleDesc(user.role))}
          </div>
        </div>
        <div class="toolbar-group">
          <button type="button" class="btn btn-sm" data-dash-nav="activity">${escapeHtml(t("nav_activity"))}</button>
          <button type="button" class="btn btn-sm btn-primary" data-dash-nav="tasks">${escapeHtml(t("nav_tasks"))}</button>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card" data-dash-nav="tasks">
          <div class="kpi-label">${escapeHtml(t("active_tasks"))}</div>
          <div class="kpi-value">${openTasks.length}</div>
          <div class="kpi-foot">${dueTodayTasks.length} today · ${overdueTasks.length} overdue</div>
        </div>
        <div class="kpi-card" data-dash-nav="timer">
          <div class="kpi-label">${escapeHtml(t("focus_today"))}</div>
          <div class="kpi-value">${focusMinutesToday}m</div>
          <div class="kpi-foot">${mySessionsToday.length} session(s)</div>
        </div>
        <div class="kpi-card" data-dash-nav="notes">
          <div class="kpi-label">${escapeHtml(t("notes_label"))}</div>
          <div class="kpi-value">${visibleNotes.length}</div>
          <div class="kpi-foot">${visibleNotes.filter((n) => n.pinned).length} pinned</div>
        </div>
        <div class="kpi-card" data-dash-nav="calendar">
          <div class="kpi-label">${escapeHtml(t("upcoming_events"))}</div>
          <div class="kpi-value">${visibleEvents.length}</div>
          <div class="kpi-foot">${visibleEvents[0] ? formatDateShort(visibleEvents[0].date) : "—"}</div>
        </div>
        <div class="kpi-card" data-dash-nav="files">
          <div class="kpi-label">${escapeHtml(t("file_vault"))}</div>
          <div class="kpi-value">${visibleFiles.length}</div>
          <div class="kpi-foot">${escapeHtml(Store.isBackendMode() ? t("backend_shared") : "Local")}</div>
        </div>
      </div>

      <div class="dashboard-grid">
        <div style="display:flex; flex-direction:column; gap:16px;">
          ${
            canWrite
              ? `
                <div class="card">
                  <div class="card-header">
                    <h3 class="card-title">${escapeHtml(t("quick_capture"))}</h3>
                    <span class="badge badge-subtle">Shared</span>
                  </div>
                  <form id="dash-quick-capture">
                    <div class="form-row">
                      <div class="form-group">
                        <label for="qc-type">Type</label>
                        <select id="qc-type">
                          <option value="task">Shared Task</option>
                          <option value="note">Quick Note</option>
                        </select>
                      </div>
                      <div class="form-group">
                        <label for="qc-priority">Priority / Folder</label>
                        <select id="qc-priority">
                          <option value="medium">Medium / Personal</option>
                          <option value="high">High / Work</option>
                          <option value="urgent">Urgent / Ideas</option>
                        </select>
                      </div>
                    </div>
                    <div class="form-group">
                      <label for="qc-title">Title</label>
                      <input id="qc-title" type="text" required placeholder="e.g. Review shared API endpoints..." />
                    </div>
                    <div style="display:flex; justify-content:flex-end;">
                      <button type="submit" class="btn btn-primary btn-sm">${escapeHtml(t("add_to_workspace"))}</button>
                    </div>
                  </form>
                </div>
              `
              : ""
          }

          <div class="card">
            <div class="card-header">
              <h3 class="card-title">${escapeHtml(t("priority_tasks"))}</h3>
              <button type="button" class="btn btn-xs btn-ghost" data-dash-nav="tasks">${escapeHtml(t("nav_tasks"))}</button>
            </div>
            ${
              openTasks.length === 0
                ? `<div class="empty-state">All caught up!</div>`
                : `<div class="task-list">
                    ${openTasks
                      .slice(0, 5)
                      .map((item) => {
                        const editable = Store.canEditItem(user, item);
                        return `
                          <div class="task-row">
                            <div class="task-row-left">
                              <input type="checkbox" class="task-check" data-dash-toggle="${escapeHtml(item.id)}" ${editable ? "" : "disabled"} />
                              <div>
                                <div class="task-title">${escapeHtml(item.title)}</div>
                                <div class="task-meta">
                                  <span class="badge ${priorityBadge(item.priority)}">${escapeHtml(item.priority)}</span>
                                  <span>${item.dueDate ? escapeHtml(formatDateShort(item.dueDate)) : "—"}</span>
                                  <span>💬 ${(item.comments || []).length}</span>
                                </div>
                              </div>
                            </div>
                            <button type="button" class="btn btn-xs" data-dash-task="${escapeHtml(item.id)}">${escapeHtml(t("open_details"))}</button>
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
              <h3 class="card-title">${escapeHtml(t("recent_activity"))}</h3>
              <button type="button" class="btn btn-xs btn-ghost" data-dash-nav="activity">${escapeHtml(t("nav_activity"))}</button>
            </div>
            ${
              (state.activityFeed || []).length === 0
                ? `<div class="empty-state">No recent activity.</div>`
                : `<div style="display:flex; flex-direction:column; gap:8px;">
                    ${state.activityFeed
                      .slice(0, 5)
                      .map(
                        (a) => `
                        <div style="display:flex; justify-content:space-between; gap:8px; font-size:12.5px; padding:7px 9px; border:1px solid var(--border); border-radius:var(--radius-sm);">
                          <div>
                            <strong>${escapeHtml(a.actorName)}</strong> · <span class="badge badge-subtle">${escapeHtml(a.action)}</span>
                            <div class="text-muted">${escapeHtml(a.targetLabel)}${a.details ? " — " + escapeHtml(a.details) : ""}</div>
                          </div>
                          <span class="text-muted" style="font-size:11px; white-space:nowrap;">${escapeHtml(formatRelativeTime(a.createdAt))}</span>
                        </div>
                      `
                      )
                      .join("")}
                  </div>`
            }
          </div>

          <div class="card">
            <div class="card-header">
              <h3 class="card-title">${escapeHtml(t("upcoming_schedule"))}</h3>
              <button type="button" class="btn btn-xs btn-ghost" data-dash-nav="calendar">${escapeHtml(t("nav_calendar"))}</button>
            </div>
            ${
              visibleEvents.length === 0
                ? `<div class="empty-state">No upcoming events.</div>`
                : `<div style="display:flex; flex-direction:column; gap:8px;">
                    ${visibleEvents
                      .slice(0, 4)
                      .map(
                        (ev) => `
                        <div style="display:flex; align-items:center; justify-content:space-between; padding:8px 10px; border:1px solid var(--border); border-radius:var(--radius-sm);">
                          <div>
                            <div style="font-weight:600; font-size:13px;">${escapeHtml(ev.title)}</div>
                            <div class="text-muted" style="font-size:12px;">${escapeHtml(formatDateShort(ev.date))} · ${escapeHtml(ev.startTime || "All day")}</div>
                          </div>
                          <span class="badge badge-accent">${escapeHtml(ev.category)}</span>
                        </div>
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
      el.onclick = () => ctx.navigate(el.getAttribute("data-dash-nav"));
    });

    container.querySelectorAll("[data-dash-task]").forEach((btn) => {
      btn.onclick = () => {
        const tid = btn.getAttribute("data-dash-task");
        ctx.navigate("tasks");
        Deskora.Views.Tasks.openTaskDetailsModal(tid, ctx);
      };
    });

    container.querySelectorAll("[data-dash-toggle]").forEach((cb) => {
      cb.onchange = async () => {
        const tid = cb.getAttribute("data-dash-toggle");
        try {
          await Deskora.Views.Tasks.persistTaskUpdate(tid, { status: cb.checked ? "done" : "todo" });
          ctx.rerender();
        } catch (err) {
          Store.showToast(err.message, "danger");
        }
      };
    });

    const qcForm = container.querySelector("#dash-quick-capture");
    if (qcForm) {
      qcForm.onsubmit = async (e) => {
        e.preventDefault();
        const type = container.querySelector("#qc-type").value;
        const sel = container.querySelector("#qc-priority").value;
        const title = container.querySelector("#qc-title").value.trim();
        if (!title) return;
        try {
          if (type === "task") {
            if (Store.isBackendMode()) {
              await Store.api("POST", "/api/tasks", {
                title,
                priority: sel,
                dueDate: today,
                scope: "shared",
                assigneeId: user.id,
                tags: ["quick"],
              });
              await Store.syncWorkspace();
            } else {
              const local = Store.ensureLocalFallback();
              local.tasks.unshift({
                id: Store.uid("tsk"),
                title,
                description: "",
                status: "todo",
                priority: sel,
                dueDate: today,
                tags: ["quick"],
                scope: "shared",
                ownerId: user.id,
                assigneeId: user.id,
                comments: [],
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              });
              Store.saveLocalFallback(local);
              await Store.syncWorkspace();
            }
            Store.showToast("Task added", "success");
          } else {
            const folderMap = { medium: "Personal", high: "Work", urgent: "Ideas" };
            if (Store.isBackendMode()) {
              await Store.api("POST", "/api/notes", {
                title,
                folder: folderMap[sel] || "Personal",
                scope: "shared",
                content: `# ${title}\n\nCaptured on ${today}.`,
              });
              await Store.syncWorkspace();
            } else {
              const local = Store.ensureLocalFallback();
              local.notes.unshift({
                id: Store.uid("nte"),
                title,
                folder: folderMap[sel] || "Personal",
                pinned: false,
                scope: "shared",
                ownerId: user.id,
                tags: [],
                content: `# ${title}\n\nCaptured on ${today}.`,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              });
              Store.saveLocalFallback(local);
              await Store.syncWorkspace();
            }
            Store.showToast("Note saved", "success");
          }
          ctx.rerender();
        } catch (err) {
          Store.showToast(err.message, "danger");
        }
      };
    }
  }

  Deskora.Views = Deskora.Views || {};
  Deskora.Views.Dashboard = {
    get title() {
      return Deskora.I18n.t("nav_dashboard");
    },
    get subtitle() {
      return Deskora.I18n.t("dash_subtitle");
    },
    render,
    getTopbarActions: (ctx) =>
      Deskora.Store.canWrite(Deskora.Auth.getCurrentUser())
        ? [
            {
              label: Deskora.I18n.t("new_task"),
              variant: "btn-primary",
              onClick: () => Deskora.Views.Tasks.openTaskModal(null, ctx),
            },
          ]
        : [],
  };
})(window);
