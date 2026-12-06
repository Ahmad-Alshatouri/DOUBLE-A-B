/* Deskora — Task list, Kanban board and task editor */
(function (global) {
  "use strict";

  const Deskora = global.Deskora;
  const { Auth, Store, Tasks, TaskAssistant } = Deskora;
  const { escapeHtml, formatDateShort } = Store;
  const uiState = { mode: "list", search: "", priorityFilter: "all", scopeFilter: "all" };

  function priorityBadge(priority) {
    return { urgent: "badge-danger", high: "badge-warning", medium: "badge-accent" }[priority] || "badge-subtle";
  }

  function options(entries, selected) {
    return entries.map(([value, label]) =>
      `<option value="${escapeHtml(value)}" ${value === selected ? "selected" : ""}>${escapeHtml(label)}</option>`
    ).join("");
  }

  function titleCase(value) {
    return value.charAt(0).toUpperCase() + value.slice(1);
  }

  function subtaskRow({ title, done }) {
    return `<div class="subtask-row">
      <input type="checkbox" data-subtask-done aria-label="Subtask complete" ${done ? "checked" : ""} />
      <input type="text" data-subtask-title aria-label="Subtask title" maxlength="160" value="${escapeHtml(title)}" />
      <button type="button" class="btn btn-xs btn-ghost" data-subtask-remove aria-label="Remove subtask">×</button>
    </div>`;
  }

  function openTaskModal(taskId, ctx, draft = {}) {
    const user = Auth.getCurrentUser();
    const existing = taskId ? Tasks.visible(user).find((task) => task.id === taskId) : null;
    if (taskId && (!existing || !Store.canEditItem(user, existing))) {
      Store.showToast("Read-only: you do not have permission to edit this task.", "warning");
      return;
    }

    const task = existing || draft;
    const canShare = Store.canCreateShared(user);
    const dueDate = existing ? existing.dueDate : draft.dueDate ?? Store.toISODate(new Date());
    const assignees = Store.getState().users.filter((candidate) => candidate.active || candidate.id === task.assigneeId);
    const repeatOptions = Tasks.recurrences.map((value) => [value, value === "none" ? "Does not repeat" : titleCase(value)]);
    const html = `
      <form id="task-modal-form">
        <div class="form-group">
          <label for="tm-title">Task Title</label>
          <input id="tm-title" type="text" required maxlength="500" value="${escapeHtml(task.title)}" placeholder="What needs to get done?" />
        </div>
        <div class="form-group">
          <label for="tm-desc">Description</label>
          <textarea id="tm-desc" rows="3" placeholder="Details, links, acceptance criteria...">${escapeHtml(task.description)}</textarea>
        </div>
        <div class="form-row">
          <div class="form-group"><label for="tm-status">Status</label>
            <select id="tm-status">${options(Object.entries(Tasks.statusLabels), task.status || "todo")}</select>
          </div>
          <div class="form-group"><label for="tm-priority">Priority</label>
            <select id="tm-priority">${options(Tasks.priorities.map((value) => [value, titleCase(value)]), task.priority || "medium")}</select>
          </div>
        </div>
        <div class="form-row">
          <div class="form-group"><label for="tm-due">Due Date</label>
            <input id="tm-due" type="date" value="${escapeHtml(dueDate)}" />
          </div>
          <div class="form-group"><label for="tm-repeat">Repeat</label>
            <select id="tm-repeat">${options(repeatOptions, task.recurrence || "none")}</select>
          </div>
        </div>
        <div class="form-row">
          <div class="form-group"><label for="tm-scope">Visibility Scope</label>
            <select id="tm-scope" ${canShare ? "" : "disabled"}>${options([["personal", "Personal"], ["shared", "Shared Team"]], task.scope || "personal")}</select>
          </div>
          <div class="form-group"><label for="tm-assignee">Assignee</label>
            <select id="tm-assignee" ${canShare ? "" : "disabled"}>${options(assignees.map((candidate) => [candidate.id, `${candidate.name} (${candidate.role})`]), task.assigneeId || user.id)}</select>
          </div>
        </div>
        <div class="form-group"><label for="tm-tags">Labels (comma-separated)</label>
          <input id="tm-tags" type="text" value="${escapeHtml(Tasks.labels(task.tags).join(", "))}" placeholder="focus, sprint" />
        </div>
        <div class="form-group">
          <div class="subtasks-heading"><h4>Subtasks</h4><button type="button" class="btn btn-sm" id="tm-breakdown">Break Down Task</button></div>
          <div id="tm-subtasks">${Tasks.subtasks(task.subtasks).map(subtaskRow).join("")}</div>
          <div class="subtask-entry">
            <input id="tm-subtask-new" type="text" maxlength="160" aria-label="New subtask" placeholder="Add a subtask" />
            <button type="button" class="btn btn-sm" id="tm-subtask-add">Add</button>
          </div>
          <p id="tm-breakdown-message" class="task-feedback" role="status"></p>
        </div>
        <div class="task-modal-actions">
          <button type="button" class="btn" id="tm-cancel">Cancel</button>
          <button type="submit" class="btn btn-primary">${existing ? "Save Changes" : "Create Task"}</button>
        </div>
      </form>`;

    Store.openModal(existing ? "Edit Task" : "New Task", html, (body) => {
      const form = body.querySelector("#task-modal-form");
      const field = (id) => form.querySelector(`#tm-${id}`);
      const pending = field("subtask-new");
      const rows = field("subtasks");
      const feedback = field("breakdown-message");
      const breakdown = field("breakdown");
      field("title").oninput = () => field("title").setCustomValidity("");

      function taskTitle() {
        const title = field("title").value.trim();
        if (!title) {
          field("title").setCustomValidity("Enter a task title.");
          field("title").reportValidity();
        }
        return title;
      }

      function readSubtasks() {
        const items = Array.from(rows.children, (row) => ({
          title: row.querySelector("[data-subtask-title]").value,
          done: row.querySelector("[data-subtask-done]").checked,
        }));
        if (pending.value.trim()) items.push({ title: pending.value, done: false });
        return Tasks.subtasks(items);
      }

      function addPending() {
        const title = pending.value.trim();
        if (!title) return;
        rows.insertAdjacentHTML("beforeend", subtaskRow({ title, done: false }));
        pending.value = "";
        pending.focus();
      }

      rows.addEventListener("click", (event) => {
        const button = event.target.closest("[data-subtask-remove]");
        if (!button) return;
        button.closest(".subtask-row").remove();
        pending.focus();
      });
      field("subtask-add").onclick = addPending;
      pending.onkeydown = (event) => {
        if (event.key !== "Enter" || event.isComposing) return;
        event.preventDefault();
        addPending();
      };

      breakdown.onclick = async () => {
        const title = taskTitle();
        const description = field("desc").value.trim();
        if (!title) return;
        breakdown.disabled = true;
        feedback.textContent = "Generating subtasks…";
        try {
          const suggestions = await TaskAssistant.suggestSubtasks({ title, description, subtasks: readSubtasks() });
          if (!form.isConnected || form.closest(".modal-backdrop").classList.contains("hidden")) return;
          if (title !== field("title").value.trim() || description !== field("desc").value.trim()) {
            feedback.textContent = "The task changed. Generate subtasks again for the current details.";
            return;
          }
          const names = new Set(readSubtasks().map((item) => item.title.toLowerCase()));
          const fresh = suggestions.filter((suggestion) => !names.has(suggestion.toLowerCase()));
          rows.insertAdjacentHTML("beforeend", fresh.map((suggestion) => subtaskRow({ title: suggestion, done: false })).join(""));
          feedback.textContent = fresh.length ? `${fresh.length} suggested subtasks added.` : "No additional subtasks to add.";
        } catch {
          feedback.textContent = "Subtasks could not be generated. Try again.";
        } finally {
          breakdown.disabled = false;
        }
      };

      field("cancel").onclick = Store.closeModal;
      field("title").focus();
      form.onsubmit = (event) => {
        event.preventDefault();
        const title = taskTitle();
        if (!title) return;
        const payload = {
          title,
          description: field("desc").value,
          status: field("status").value,
          priority: field("priority").value,
          dueDate: field("due").value,
          recurrence: field("repeat").value,
          scope: field("scope").value,
          assigneeId: field("assignee").value,
          tags: field("tags").value.split(","),
          subtasks: readSubtasks(),
        };
        const saved = existing ? Tasks.update(existing.id, payload) : Tasks.create(payload);
        if (!saved) return;
        Store.showToast(existing ? "Task updated" : "Task created", "success");
        Store.closeModal();
        ctx.rerender();
      };
    });
  }

  function taskMetadata(task, today, ownerName) {
    const checks = Tasks.subtasks(task.subtasks);
    const completed = checks.filter((item) => item.done).length;
    return `<div class="task-meta">
      ${ownerName ? `<span class="badge badge-subtle">${escapeHtml(Tasks.statusLabels[task.status])}</span>` : ""}
      <span>${task.dueDate ? `Due ${escapeHtml(formatDateShort(task.dueDate))}` : "No due date"}</span>
      ${Tasks.isOverdue(task, today) ? '<span class="badge badge-danger">Overdue</span>' : ""}
      ${ownerName ? `<span>Owner: ${escapeHtml(ownerName)}</span>` : ""}
      ${task.scope === "shared" ? '<span class="badge badge-info">Shared</span>' : ""}
      ${checks.length ? `<span>${completed}/${checks.length} subtasks</span>` : ""}
      ${task.recurrence && task.recurrence !== "none" ? `<span class="badge badge-accent">Repeats ${escapeHtml(task.recurrence)}</span>` : ""}
      ${Tasks.labels(task.tags).map((label) => `<span class="badge badge-subtle task-label">#${escapeHtml(label)}</span>`).join("")}
    </div>`;
  }

  function taskActions(task, user) {
    const id = escapeHtml(task.id);
    return `<div class="toolbar-group">
      ${Store.canEditItem(user, task) ? `<button type="button" class="btn btn-xs" data-task-edit="${id}">Edit</button>` : '<span class="badge badge-subtle">Read-only</span>'}
      ${Store.canDeleteItem(user, task) ? `<button type="button" class="btn btn-xs btn-ghost text-danger" data-task-del="${id}">Delete</button>` : ""}
    </div>`;
  }

  function taskList(tasks, user, today, names) {
    if (!tasks.length) return '<div class="empty-state">No tasks match your current filters.</div>';
    return `<div class="task-list">${tasks.map((task) => `<div class="task-row ${task.status === "done" ? "done" : ""} ${Tasks.isOverdue(task, today) ? "task-overdue" : ""}">
      <div class="task-row-left">
        <input type="checkbox" class="task-check" data-task-toggle="${escapeHtml(task.id)}" aria-label="Mark ${escapeHtml(task.title)} complete" ${task.status === "done" ? "checked" : ""} ${Store.canEditItem(user, task) ? "" : "disabled"} />
        <div class="task-copy">
          <div class="task-title">${escapeHtml(task.title)}</div>
          ${task.description ? `<p class="task-description text-muted">${escapeHtml(task.description)}</p>` : ""}
          <span class="badge ${priorityBadge(task.priority)}">${escapeHtml(task.priority)}</span>
          ${taskMetadata(task, today, names.get(task.ownerId) || "Unknown")}
        </div>
      </div>
      ${taskActions(task, user)}
    </div>`).join("")}</div>`;
  }

  function kanbanBoard(tasks, user, today) {
    return `<p class="task-board-hint">Drag tasks between columns or use the status menu on a card.</p>
      <div class="kanban-board">${Object.entries(Tasks.statusLabels).map(([status, label]) => {
        const items = tasks.filter((task) => task.status === status);
        return `<section class="kanban-col" data-kanban-status="${status}" aria-label="${label}">
          <div class="kanban-col-header"><span>${label}</span><span class="badge badge-subtle">${items.length}</span></div>
          <div class="kanban-cards">${items.map((task) => {
            const editable = Store.canEditItem(user, task);
            return `<article class="kanban-card ${Tasks.isOverdue(task, today) ? "task-overdue" : ""}" data-task-drag="${escapeHtml(task.id)}" draggable="${editable}">
              <div class="kanban-task-heading">
                <strong>${escapeHtml(task.title)}</strong><span class="badge ${priorityBadge(task.priority)}">${escapeHtml(task.priority)}</span>
              </div>
              ${task.description ? `<p class="task-description text-muted">${escapeHtml(task.description)}</p>` : ""}
              ${taskMetadata(task, today)}
              <div class="kanban-card-actions">
                ${editable ? `<select data-kanban-move="${escapeHtml(task.id)}" aria-label="Move ${escapeHtml(task.title)}">${options(Object.entries(Tasks.statusLabels), task.status)}</select>` : ""}
                ${taskActions(task, user)}
              </div>
            </article>`;
          }).join("") || '<div class="empty-state kanban-empty">No tasks</div>'}</div>
        </section>`;
      }).join("")}</div>`;
  }

  function render(container, ctx) {
    const user = Auth.getCurrentUser();
    const today = Store.toISODate(new Date());
    const query = uiState.search.toLowerCase();
    const filtered = Tasks.visible(user).filter((task) => {
      if (uiState.priorityFilter !== "all" && task.priority !== uiState.priorityFilter) return false;
      if (uiState.scopeFilter !== "all" && task.scope !== uiState.scopeFilter) return false;
      return `${task.title} ${task.description} ${Tasks.labels(task.tags).join(" ")}`.toLowerCase().includes(query);
    });
    const names = new Map(Store.getState().users.map((entry) => [entry.id, entry.name]));

    container.innerHTML = `
      <form class="card task-entry" id="task-quick-entry">
        <div><label for="task-natural-language">Describe a task</label>
          <input id="task-natural-language" type="text" required maxlength="500" placeholder="e.g. Draft the release notes by Friday #work" />
        </div>
        <button class="btn" type="submit">Review Task</button>
      </form>
      <div class="toolbar task-toolbar">
        <div class="toolbar-group">
          <div class="segmented" role="group" aria-label="Task view">
            <button type="button" class="${uiState.mode === "list" ? "active" : ""}" data-task-mode="list" aria-pressed="${uiState.mode === "list"}">List</button>
            <button type="button" class="${uiState.mode === "kanban" ? "active" : ""}" data-task-mode="kanban" aria-pressed="${uiState.mode === "kanban"}">Kanban</button>
          </div>
          <input id="task-search" type="search" aria-label="Search tasks" placeholder="Search tasks..." value="${escapeHtml(uiState.search)}" />
          <select id="task-priority-filter" aria-label="Filter by priority">${options([["all", "All Priorities"], ...Tasks.priorities.map((value) => [value, titleCase(value)])], uiState.priorityFilter)}</select>
          <select id="task-scope-filter" aria-label="Filter by scope">${options([["all", "All Scopes"], ["personal", "Personal"], ["shared", "Shared"]], uiState.scopeFilter)}</select>
        </div>
        <span class="text-muted">${filtered.length} ${filtered.length === 1 ? "task" : "tasks"}</span>
      </div>
      <div id="tasks-stage">${uiState.mode === "list" ? taskList(filtered, user, today, names) : kanbanBoard(filtered, user, today)}</div>`;

    const entry = container.querySelector("#task-quick-entry");
    entry.onsubmit = async (event) => {
      event.preventDefault();
      const input = entry.querySelector("input");
      const submit = entry.querySelector("button");
      const text = input.value.trim();
      if (!text || submit.disabled) return;
      submit.disabled = true;
      submit.textContent = "Preparing…";
      try {
        const draft = await TaskAssistant.interpretTask(text);
        if (entry.isConnected && input.value.trim() === text && document.getElementById("app-modal").classList.contains("hidden")) {
          openTaskModal(null, ctx, { ...draft, tags: draft.labels });
        }
      } catch {
        Store.showToast("Task entry could not be interpreted. Try again.", "warning");
      } finally {
        submit.disabled = false;
        submit.textContent = "Review Task";
      }
    };

    container.querySelectorAll("[data-task-mode]").forEach((button) => {
      button.onclick = () => { uiState.mode = button.dataset.taskMode; render(container, ctx); };
    });
    container.querySelector("#task-search").oninput = (event) => {
      uiState.search = event.target.value;
      const caret = event.target.selectionStart;
      render(container, ctx);
      const input = container.querySelector("#task-search");
      input.focus();
      input.setSelectionRange(caret, caret);
    };
    container.querySelector("#task-priority-filter").onchange = (event) => { uiState.priorityFilter = event.target.value; render(container, ctx); };
    container.querySelector("#task-scope-filter").onchange = (event) => { uiState.scopeFilter = event.target.value; render(container, ctx); };

    container.querySelectorAll("[data-task-toggle]").forEach((input) => {
      input.onchange = () => {
        if (!Tasks.update(input.dataset.taskToggle, { status: input.checked ? "done" : "todo" })) input.checked = !input.checked;
        else ctx.rerender();
      };
    });
    container.querySelectorAll("[data-kanban-move]").forEach((select) => {
      select.onchange = () => {
        Tasks.update(select.dataset.kanbanMove, { status: select.value });
        ctx.rerender();
      };
    });
    container.querySelectorAll("[data-task-edit]").forEach((button) => {
      button.onclick = () => openTaskModal(button.dataset.taskEdit, ctx);
    });
    container.querySelectorAll("[data-task-del]").forEach((button) => {
      button.onclick = () => {
        if (!Tasks.remove(button.dataset.taskDel)) return;
        Store.showToast("Task deleted", "info");
        ctx.rerender();
      };
    });

    const board = container.querySelector(".kanban-board");
    if (board) Deskora.bindTaskDrag(board, {
      target: "[data-kanban-status]",
      insertionPoint(column, source, pointerY) {
        return Array.from(column.querySelectorAll("[data-task-drag]")).find((card) => {
          if (card === source) return false;
          const bounds = card.getBoundingClientRect();
          return pointerY < bounds.top + bounds.height / 2;
        });
      },
      onDrop(id, column, beforeId) {
        const status = column.dataset.kanbanStatus;
        if (Tasks.update(id, { status }, { beforeId })) ctx.rerender();
      },
    });
  }

  Deskora.Views = Deskora.Views || {};
  Deskora.Views.Tasks = {
    title: "Tasks",
    subtitle: "List & Kanban task manager",
    render,
    openTaskModal,
    getTopbarActions: (ctx) => [
      { label: "+ New Task", variant: "btn-primary", onClick: () => openTaskModal(null, ctx) },
    ],
  };
})(window);
