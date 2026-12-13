/* Deskora — Dashboard day plan */
(function (global) {
  "use strict";

  const Deskora = global.Deskora;
  const { Auth, DayPlanner, Store, Tasks } = Deskora;
  const { escapeHtml, formatDateShort } = Store;
  const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

  function render() {
    return `<section id="day-plan" class="card" aria-labelledby="day-plan-title">
      <div class="card-header">
        <h3 id="day-plan-title" class="card-title">Today's Plan</h3>
        <button type="button" id="generate-day-plan" class="btn btn-primary btn-sm">Plan My Day</button>
      </div>
      <div id="day-plan-results" aria-live="polite"></div>
    </section>`;
  }

  function dueText(task, today) {
    if (Tasks.isOverdue(task, today)) return `Overdue · ${formatDateShort(task.dueDate)}`;
    if (task.dueDate === today) return "Due today";
    return task.dueDate ? `Due ${formatDateShort(task.dueDate)}` : "No due date";
  }

  function formatBlock({ start, end }) {
    return `<time datetime="${new Date(start).toISOString()}">${escapeHtml(clock.format(start))}</time>
      – <time datetime="${new Date(end).toISOString()}">${escapeHtml(clock.format(end))}</time>`;
  }

  function showResults(results, { today, kind, items }) {
    const label = kind === "ai" ? "AI plan" : "Basic plan";
    const badge = `<span class="badge ${kind === "ai" ? "badge-accent" : "badge-subtle"}">${label}</span>`;
    if (!items.length) {
      results.innerHTML = `${badge}<p class="day-plan-message" role="status">No tasks to plan</p>`;
      return;
    }

    const noBlocks = items.every((item) => !item.block);
    results.innerHTML = `${badge}
      ${noBlocks ? '<p class="day-plan-message" role="status">No free focus slots today</p>' : ""}
      <ol class="task-list day-plan-list">${items.map(({ task, block }) => `
        <li class="task-row day-plan-row">
          <div class="task-copy">
            <div class="task-title">${escapeHtml(task.title)}</div>
            <div class="task-meta"><span>${escapeHtml(dueText(task, today))}</span>
              <span class="badge badge-subtle">${escapeHtml(task.priority)}</span>
            </div>
          </div>
          ${block ? `<div class="day-plan-focus"><span class="day-plan-time">${formatBlock(block)}</span>
            <button type="button" class="btn btn-xs" data-day-plan-task="${escapeHtml(task.id)}">Start Focus</button>
          </div>` : (noBlocks ? "" : '<span class="text-muted">Unscheduled</span>')}
        </li>`).join("")}</ol>`;
  }

  function bind(container) {
    const panel = container.querySelector("#day-plan");
    const button = panel.querySelector("#generate-day-plan");
    const results = panel.querySelector("#day-plan-results");
    let plan;

    button.onclick = async () => {
      const user = Auth.getCurrentUser();
      if (!user) return;
      button.disabled = true;
      results.textContent = "Building your plan…";
      try {
        const next = await DayPlanner.buildPlan(user);
        if (!panel.isConnected || Auth.getCurrentUser()?.id !== user.id) return;
        plan = next;
        showResults(results, plan);
      } catch {
        results.textContent = "The plan could not be loaded. Try again.";
      } finally {
        button.disabled = false;
      }
    };

    results.onclick = (event) => {
      const action = event.target.closest("[data-day-plan-task]");
      if (!action) return;
      const user = Auth.getCurrentUser();
      const id = action.dataset.dayPlanTask;
      const item = plan?.items.find(({ task }) => task.id === id);
      const task = Tasks.visible(user).find((task) => task.id === id && Tasks.isOpen(task));
      if (!task || !item?.block || plan.today !== Store.toISODate(new Date())) {
        Store.showToast("Regenerate your plan for the latest tasks.", "info");
        return;
      }
      Deskora.Timer.startForTask(id, { duration: (item.block.end - item.block.start) / 60_000 });
    };
  }

  Deskora.Widgets = Deskora.Widgets || {};
  Deskora.Widgets.DayPlan = { render, bind };
})(window);
