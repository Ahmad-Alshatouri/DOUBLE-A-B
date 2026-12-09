/* ==========================================================================
   Deskora — Dashboard widget: Today's Tasks
   Owner: Person 3

   Shows open tasks that are overdue, due today, or in progress,
   sorted overdue first, then by priority, then by due date.
   Each row can be ticked done or start a focus session on that task.
   ========================================================================== */

(function (global) {
  "use strict";

  const Deskora = (global.Deskora = global.Deskora || {});
  const MAX_ROWS = 6;
  const PRIORITY_RANK = { urgent: 0, high: 1, medium: 2, low: 3 };

  function priorityBadge(p) {
    if (p === "urgent") return "badge-danger";
    if (p === "high") return "badge-warning";
    if (p === "medium") return "badge-accent";
    return "badge-subtle";
  }

  // Exposed so other widgets (Focus Now, AI daily plan) use the same list.
  function getTodayTasks(user, state) {
    const { Store } = Deskora;
    const today = Store.toISODate(new Date());
    return state.tasks
      .filter((t) => Store.canSeeItem(user, t) && t.status !== "done")
      .filter((t) => (t.dueDate && t.dueDate <= today) || t.status === "in_progress")
      .map((t) => ({ task: t, overdue: !!t.dueDate && t.dueDate < today }))
      .sort((a, b) => {
        if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
        const pa = PRIORITY_RANK[a.task.priority] ?? 9;
        const pb = PRIORITY_RANK[b.task.priority] ?? 9;
        if (pa !== pb) return pa - pb;
        return (a.task.dueDate || "9999").localeCompare(b.task.dueDate || "9999");
      });
  }

  function render(user, state) {
    const { Store } = Deskora;
    const { escapeHtml, formatDateShort } = Store;
    const today = Store.toISODate(new Date());
    const items = getTodayTasks(user, state);
    const overdueCount = items.filter((i) => i.overdue).length;
    const current = Deskora.Timer ? Deskora.Timer.getCurrent() : null;

    const rows = items
      .slice(0, MAX_ROWS)
      .map(({ task: t, overdue }) => {
        const canEdit = Store.canEditItem(user, t);
        const inFocus = current && current.running && current.taskId === t.id;
        let dueText = "In progress";
        if (t.dueDate === today) dueText = "Due today";
        else if (overdue) dueText = `Overdue · ${formatDateShort(t.dueDate)}`;
        return `
          <div class="task-row widget-task-row ${overdue ? "is-overdue" : ""}">
            <div class="task-row-left">
              <input type="checkbox" class="task-check" data-today-toggle="${escapeHtml(t.id)}" ${canEdit ? "" : "disabled"} title="${canEdit ? "Mark done" : "You can't edit this task"}" />
              <div style="min-width:0;">
                <div class="task-title">${escapeHtml(t.title)}</div>
                <div class="task-meta">
                  <span class="badge ${priorityBadge(t.priority)}">${escapeHtml(t.priority)}</span>
                  <span class="${overdue ? "text-danger" : ""}">${escapeHtml(dueText)}</span>
                  ${t.scope === "shared" ? `<span class="badge badge-info">Shared</span>` : ""}
                </div>
              </div>
            </div>
            ${
              inFocus
                ? `<span class="badge badge-accent">In focus</span>`
                : `<button type="button" class="btn btn-xs" data-today-focus="${escapeHtml(t.id)}" title="Start a Pomodoro on this task">▶ Focus</button>`
            }
          </div>`;
      })
      .join("");

    const more = items.length - MAX_ROWS;

    return `
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Today's Tasks
            <span class="badge badge-subtle" style="margin-left:6px;">${items.length}</span>
            ${overdueCount ? `<span class="badge badge-danger" style="margin-left:4px;">${overdueCount} overdue</span>` : ""}
          </h3>
          <button type="button" class="btn btn-xs btn-ghost" data-dash-nav="tasks">Open Tasks</button>
        </div>
        ${
          items.length === 0
            ? `<div class="empty-state">Nothing due today. Enjoy the clear runway.</div>`
            : `<div class="task-list">${rows}</div>
               ${more > 0 ? `<button type="button" class="btn btn-xs btn-ghost" data-dash-nav="tasks" style="margin-top:8px;">+ ${more} more</button>` : ""}`
        }
      </div>`;
  }

  function bind(container, ctx) {
    const { Store, Auth, Tasks } = Deskora;
    const user = Auth.getCurrentUser();
    const state = Store.getState();

    container.querySelectorAll("[data-today-toggle]").forEach((cb) => {
      cb.addEventListener("change", async () => {
        const task = state.tasks.find((t) => t.id === cb.getAttribute("data-today-toggle"));
        if (!task || !Store.canEditItem(user, task)) return;
        cb.disabled = true;
        try {
          const updated = await Tasks.update(task.id, { status: cb.checked ? "done" : "todo" });
          Store.showToast(`Marked "${task.title}" as ${Tasks.statusLabel(updated.status)}`, "success");
          ctx.rerender();
        } catch (error) {
          cb.checked = !cb.checked;
          cb.disabled = false;
          Store.showToast(error.message, "danger");
        }
      });
    });

    container.querySelectorAll("[data-today-focus]").forEach((btn) => {
      btn.addEventListener("click", () => {
        Deskora.Timer.startForTask(btn.getAttribute("data-today-focus"));
      });
    });
  }

  Deskora.Widgets = Deskora.Widgets || {};
  Deskora.Widgets.TodayTasks = { render, bind, getTodayTasks };
})(window);
