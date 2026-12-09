/* Deskora — Task list, Kanban board and task editor */
(function (global) {
  "use strict";

  const Deskora = global.Deskora;
  const { Auth, Store, Tasks, TaskAssistant, I18n } = Deskora;
  const { escapeHtml, formatDateShort } = Store;
  const t = I18n.t;
  const uiState = { mode: "list", search: "", priorityFilter: "all", scopeFilter: "all", assigneeFilter: "all" };

  function statusOptions(selected) {
    return options(Object.keys(Tasks.statusLabels).map((status) => [status, Tasks.statusLabel(status)]), selected);
  }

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

  function highlightMentions(body) {
    return escapeHtml(body).replace(/@([a-zA-Z0-9._-]+)/g, '<span class="mention-chip">@$1</span>');
  }

  async function persistCommentAdd(taskId, body) {
    const { Store } = Deskora;
    if (Store.isBackendMode()) {
      await Store.api("POST", `/api/tasks/${encodeURIComponent(taskId)}/comments`, { body });
      await Store.syncWorkspace();
      return;
    }
    const local = Store.ensureLocalFallback();
    const user = Store.getCurrentUser();
    const task = local.tasks.find((t) => t.id === taskId);
    if (task) {
      task.comments = task.comments || [];
      task.comments.push({
        id: Store.uid("cmt"),
        taskId,
        authorId: user.id,
        body,
        mentions: [],
        createdAt: new Date().toISOString(),
      });
    }
    Store.saveLocalFallback(local);
    await Store.syncWorkspace();
  }

  async function persistCommentDelete(taskId, commentId) {
    const { Store } = Deskora;
    if (Store.isBackendMode()) {
      await Store.api(
        "DELETE",
        `/api/tasks/${encodeURIComponent(taskId)}/comments/${encodeURIComponent(commentId)}`
      );
      await Store.syncWorkspace();
      return;
    }
    const local = Store.ensureLocalFallback();
    const task = local.tasks.find((t) => t.id === taskId);
    if (task && Array.isArray(task.comments)) {
      task.comments = task.comments.filter((c) => c.id !== commentId);
    }
    Store.saveLocalFallback(local);
    await Store.syncWorkspace();
  }

  function openTaskModal(taskId, ctx, draft = {}) {
    const user = Auth.getCurrentUser();
    if (!Store.canWrite(user)) {
      Store.showToast(t("viewer_banner"), "warning");
      return;
    }
    const existing = taskId ? Tasks.visible(user).find((task) => task.id === taskId) : null;
    if (taskId && (!existing || !Store.canEditItem(user, existing))) {
      Store.showToast("Read-only: you do not have permission to edit this task.", "warning");
      return;
    }

    const task = existing || draft;
    const dueDate = existing ? existing.dueDate : draft.dueDate ?? Store.toISODate(new Date());
    const assignees = Store.getState().users.filter((candidate) => candidate.active || candidate.id === task.assigneeId);
    const assigneeOptions = [["", "Unassigned"], ...assignees.map((candidate) => [candidate.id, `${candidate.name} (@${candidate.username || ""} · ${Auth.getRoleLabel(candidate.role)})`])];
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
            <select id="tm-status">${statusOptions(task.status || "todo")}</select>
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
            <select id="tm-scope">${options([["shared", "Shared Team"], ["personal", "Personal"]], task.scope || "shared")}</select>
          </div>
          <div class="form-group"><label for="tm-assignee">${escapeHtml(t("assignee"))}</label>
            <select id="tm-assignee">${options(assigneeOptions, existing ? task.assigneeId || "" : user.id)}</select>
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
          <button type="button" class="btn" id="tm-cancel">${escapeHtml(t("cancel"))}</button>
          <button type="submit" class="btn btn-primary">${escapeHtml(t("save"))}</button>
        </div>
      </form>`;

    Store.openModal(existing ? t("edit") : t("new_task"), html, (body) => {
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
      form.onsubmit = async (event) => {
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
          assigneeId: field("assignee").value || null,
          tags: field("tags").value.split(","),
          subtasks: readSubtasks(),
        };
        const submit = form.querySelector('[type="submit"]');
        if (submit.disabled) return;
        submit.disabled = true;
        try {
          if (existing) await Tasks.update(existing.id, payload);
          else await Tasks.create(payload);
          Store.showToast(existing ? "Task updated" : "Task created", "success");
          if (form.isConnected) Store.closeModal();
          ctx.rerender();
        } catch (error) {
          Store.showToast(error.message, "danger");
        } finally {
          submit.disabled = false;
        }
      };
    });
  }

  function taskMetadata(task, today, users, showStatus = false) {
    const checks = Tasks.subtasks(task.subtasks);
    const completed = checks.filter((item) => item.done).length;
    return `<div class="task-meta">
      ${showStatus ? `<span class="badge badge-subtle">${escapeHtml(Tasks.statusLabel(task.status))}</span>` : ""}
      <span>${task.dueDate ? `Due ${escapeHtml(formatDateShort(task.dueDate))}` : "No due date"}</span>
      ${Tasks.isOverdue(task, today) ? '<span class="badge badge-danger">Overdue</span>' : ""}
      ${users.has(task.assigneeId) ? `<span class="badge badge-subtle">👤 ${escapeHtml(users.get(task.assigneeId).name)} (@${escapeHtml(users.get(task.assigneeId).username || "")})</span>` : ""}
      ${task.scope === "shared" ? '<span class="badge badge-info">Shared</span>' : ""}
      ${checks.length ? `<span>${completed}/${checks.length} subtasks</span>` : ""}
      ${task.recurrence && task.recurrence !== "none" ? `<span class="badge badge-accent">Repeats ${escapeHtml(task.recurrence)}</span>` : ""}
      ${Tasks.labels(task.tags).map((label) => `<span class="badge badge-subtle task-label">#${escapeHtml(label)}</span>`).join("")}
    </div>`;
  }

  function taskActions(task, user) {
    const id = escapeHtml(task.id);
    return `<div class="toolbar-group">
      <button type="button" class="btn btn-xs" data-task-details="${id}">💬 ${(task.comments || []).length} · ${escapeHtml(t("open_details"))}</button>
      ${Store.canEditItem(user, task) ? `<button type="button" class="btn btn-xs" data-task-edit="${id}">${escapeHtml(t("edit"))}</button>` : ""}
      ${Store.canDeleteItem(user, task) ? `<button type="button" class="btn btn-xs btn-ghost text-danger" data-task-del="${id}">${escapeHtml(t("del"))}</button>` : ""}
    </div>`;
  }

  function taskList(tasks, user, today, users) {
    if (!tasks.length) return '<div class="empty-state">No tasks match your current filters.</div>';
    return `<div class="task-list">${tasks.map((task) => `<div class="task-row ${task.status === "done" ? "done" : ""} ${Tasks.isOverdue(task, today) ? "task-overdue" : ""}">
      <div class="task-row-left">
        <input type="checkbox" class="task-check" data-task-toggle="${escapeHtml(task.id)}" aria-label="Mark ${escapeHtml(task.title)} complete" ${task.status === "done" ? "checked" : ""} ${Store.canEditItem(user, task) ? "" : "disabled"} />
        <div class="task-copy">
          <div class="task-title">${escapeHtml(task.title)}</div>
          ${task.description ? `<p class="task-description text-muted">${escapeHtml(task.description)}</p>` : ""}
          <span class="badge ${priorityBadge(task.priority)}">${escapeHtml(task.priority)}</span>
          ${taskMetadata(task, today, users, true)}
        </div>
      </div>
      ${taskActions(task, user)}
    </div>`).join("")}</div>`;
  }

  function kanbanBoard(tasks, user, today, users) {
    return `<p class="task-board-hint">Drag tasks between columns or use the status menu on a card.</p>
      <div class="kanban-board">${Object.keys(Tasks.statusLabels).map((status) => {
        const label = escapeHtml(Tasks.statusLabel(status));
        const items = Tasks.boardOrder(tasks.filter((task) => task.status === status));
        return `<section class="kanban-col" data-kanban-status="${status}" aria-label="${label}">
          <div class="kanban-col-header"><span>${label}</span><span class="badge badge-subtle">${items.length}</span></div>
          <div class="kanban-cards">${items.map((task) => {
            const editable = Store.canEditItem(user, task);
            return `<article class="kanban-card ${Tasks.isOverdue(task, today) ? "task-overdue" : ""}" data-task-drag="${escapeHtml(task.id)}" draggable="${editable}">
              <div class="kanban-task-heading">
                <strong>${escapeHtml(task.title)}</strong><span class="badge ${priorityBadge(task.priority)}">${escapeHtml(task.priority)}</span>
              </div>
              ${task.description ? `<p class="task-description text-muted">${escapeHtml(task.description)}</p>` : ""}
              ${taskMetadata(task, today, users)}
              <div class="kanban-card-actions">
                ${editable ? `<select data-kanban-move="${escapeHtml(task.id)}" aria-label="Move ${escapeHtml(task.title)}">${statusOptions(task.status)}</select>` : ""}
                ${taskActions(task, user)}
              </div>
            </article>`;
          }).join("") || '<div class="empty-state kanban-empty">No tasks</div>'}</div>
        </section>`;
      }).join("")}</div>`;
  }

  function openTaskDetailsModal(taskId, ctx) {
    const { Store, Auth, I18n } = Deskora;
    const t = I18n.t;
    const state = Store.getState();
    const user = Auth.getCurrentUser();
    const task = Tasks.visible(user).find((entry) => entry.id === taskId);
    if (!task) return;

    const { escapeHtml, formatDateShort, formatRelativeTime } = Store;
    const usersById = {};
    state.users.forEach((u) => (usersById[u.id] = u));

    const owner = usersById[task.ownerId];
    const assignee = usersById[task.assigneeId];
    const canComment = Store.canComment(user);
    const comments = task.comments || [];

    const mentionPills = state.users
      .filter((u) => u.active && u.username)
      .map(
        (u) =>
          `<button type="button" class="btn btn-xs mention-insert-btn" data-mention="@${escapeHtml(u.username)}">@${escapeHtml(u.username)} (${escapeHtml(u.name)})</button>`
      )
      .join("");

    const commentsHtml =
      comments.length === 0
        ? `<div class="empty-state" style="padding:18px;">No comments yet.</div>`
        : comments
            .map((c) => {
              const author = usersById[c.authorId] || { name: "Unknown", username: "user", role: "member" };
              const canDel = Store.canWrite(user) && (user.role === "admin" || c.authorId === user.id);
              return `
                <div class="comment-card">
                  <div class="comment-header">
                    <div style="display:flex; align-items:center; gap:8px;">
                      <div class="avatar avatar-sm">${escapeHtml(Auth.getInitials(author.name))}</div>
                      <div>
                        <strong>${escapeHtml(author.name)}</strong>
                        <span class="text-muted" style="font-size:11.5px;">@${escapeHtml(author.username || "")} · ${escapeHtml(formatRelativeTime(c.createdAt))}</span>
                      </div>
                    </div>
                    ${canDel ? `<button type="button" class="btn btn-xs btn-ghost text-danger" data-del-comment="${escapeHtml(c.id)}">×</button>` : ""}
                  </div>
                  <div class="comment-body">${highlightMentions(c.body)}</div>
                </div>
              `;
            })
            .join("");

    const html = `
      <div style="display:flex; flex-direction:column; gap:14px;">
        <div>
          <div style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:8px;">
            <span class="badge ${priorityBadge(task.priority)}">${escapeHtml(task.priority)}</span>
            <span class="badge badge-subtle">${escapeHtml(Tasks.statusLabel(task.status))}</span>
            <span class="badge ${task.scope === "shared" ? "badge-info" : "badge-subtle"}">${escapeHtml(task.scope)}</span>
            <span class="badge badge-subtle">Due: ${escapeHtml(formatDateShort(task.dueDate))}</span>
          </div>
          ${task.description ? `<p style="margin:0; color:var(--text-secondary);">${escapeHtml(task.description)}</p>` : ""}
          <div class="text-muted" style="font-size:12px; margin-top:8px;">
            ${escapeHtml(t("assignee"))}: <strong>${escapeHtml(assignee ? assignee.name : "Unassigned")}</strong>
            ${assignee ? `(@${escapeHtml(assignee.username || "")})` : ""}
            · Owner: ${escapeHtml(owner ? owner.name : "Unknown")}
          </div>
        </div>

        <hr style="border:none; border-top:1px solid var(--border); margin:0;" />

        <div>
          <div style="font-weight:700; font-size:13.5px; margin-bottom:10px;">
            ${escapeHtml(t("comments"))} (${comments.length})
          </div>
          <div class="comments-list">${commentsHtml}</div>
        </div>

        ${
          canComment
            ? `
              <form id="comment-form">
                <div class="form-group" style="margin-bottom:8px;">
                  <textarea id="comment-input" rows="2" required placeholder="${escapeHtml(t("comment_placeholder"))}"></textarea>
                </div>
                <div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center; justify-content:space-between;">
                  <div style="display:flex; flex-wrap:wrap; gap:4px; align-items:center;">
                    <span class="text-muted" style="font-size:11.5px;">Mention:</span>
                    ${mentionPills}
                  </div>
                  <button type="submit" class="btn btn-primary btn-sm">${escapeHtml(t("add_comment"))}</button>
                </div>
              </form>
            `
            : `<div class="badge badge-warning" style="padding:8px 12px; border-radius:var(--radius-sm);">${escapeHtml(t("viewer_banner"))}</div>`
        }
      </div>
    `;

    Store.openModal(task.title, html, (body) => {
      body.querySelectorAll("[data-mention]").forEach((btn) => {
        btn.onclick = () => {
          const input = body.querySelector("#comment-input");
          if (!input) return;
          const token = btn.getAttribute("data-mention");
          input.value = (input.value ? input.value.trimEnd() + " " : "") + token + " ";
          input.focus();
        };
      });

      body.querySelectorAll("[data-del-comment]").forEach((btn) => {
        btn.onclick = async () => {
          try {
            await persistCommentDelete(task.id, btn.getAttribute("data-del-comment"));
            ctx.rerender();
            openTaskDetailsModal(task.id, ctx);
          } catch (err) {
            Store.showToast(err.message, "danger");
          }
        };
      });

      const form = body.querySelector("#comment-form");
      if (form) {
        form.onsubmit = async (e) => {
          e.preventDefault();
          const input = body.querySelector("#comment-input");
          const text = input.value.trim();
          if (!text) return;
          try {
            await persistCommentAdd(task.id, text);
            Store.showToast("Comment posted", "success");
            ctx.rerender();
            openTaskDetailsModal(task.id, ctx);
          } catch (err) {
            Store.showToast(err.message, "danger");
          }
        };
      }
    });
  }

  function render(container, ctx) {
    const user = Auth.getCurrentUser();
    const canWrite = Store.canWrite(user);
    const today = Store.toISODate(new Date());
    const query = uiState.search.toLowerCase();
    const filtered = Tasks.visible(user).filter((task) => {
      if (uiState.priorityFilter !== "all" && task.priority !== uiState.priorityFilter) return false;
      if (uiState.scopeFilter !== "all" && task.scope !== uiState.scopeFilter) return false;
      if (uiState.assigneeFilter !== "all" && task.assigneeId !== uiState.assigneeFilter) return false;
      return `${task.title} ${task.description} ${Tasks.labels(task.tags).join(" ")}`.toLowerCase().includes(query);
    });
    const users = new Map(Store.getState().users.map((entry) => [entry.id, entry]));

    container.innerHTML = `
      ${canWrite ? `<form class="card task-entry" id="task-quick-entry">
        <div><label for="task-natural-language">Describe a task</label>
          <input id="task-natural-language" type="text" required maxlength="500" placeholder="e.g. Draft the release notes by Friday #work" />
        </div>
        <button class="btn" type="submit">Review Task</button>
      </form>` : ""}
      <div class="toolbar task-toolbar">
        <div class="toolbar-group">
          <div class="segmented" role="group" aria-label="Task view">
            <button type="button" class="${uiState.mode === "list" ? "active" : ""}" data-task-mode="list" aria-pressed="${uiState.mode === "list"}">${escapeHtml(t("list_view"))}</button>
            <button type="button" class="${uiState.mode === "kanban" ? "active" : ""}" data-task-mode="kanban" aria-pressed="${uiState.mode === "kanban"}">${escapeHtml(t("kanban_view"))}</button>
          </div>
          <input id="task-search" type="search" aria-label="${escapeHtml(t("search_tasks"))}" placeholder="${escapeHtml(t("search_tasks"))}" value="${escapeHtml(uiState.search)}" />
          <select id="task-priority-filter" aria-label="Filter by priority">${options([["all", t("all_priorities")], ...Tasks.priorities.map((value) => [value, titleCase(value)])], uiState.priorityFilter)}</select>
          <select id="task-assignee-filter" aria-label="${escapeHtml(t("assignee"))}">${options([["all", t("all_assignees")], ...Array.from(users.values(), (candidate) => [candidate.id, candidate.name])], uiState.assigneeFilter)}</select>
          <select id="task-scope-filter" aria-label="Filter by scope">${options([["all", t("all_scopes")], ["personal", "Personal"], ["shared", "Shared"]], uiState.scopeFilter)}</select>
        </div>
        <span class="text-muted">${filtered.length} ${filtered.length === 1 ? "task" : "tasks"}</span>
      </div>
      <div id="tasks-stage">${uiState.mode === "list" ? taskList(filtered, user, today, users) : kanbanBoard(filtered, user, today, users)}</div>`;

    const entry = container.querySelector("#task-quick-entry");
    if (entry) entry.onsubmit = async (event) => {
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
    container.querySelector("#task-assignee-filter").onchange = (event) => { uiState.assigneeFilter = event.target.value; render(container, ctx); };

    async function refreshAfter(action) {
      try {
        await action();
      } catch (error) {
        Store.showToast(error.message, "danger");
      }
      ctx.rerender();
    }

    container.querySelectorAll("[data-task-toggle]").forEach((input) => {
      input.onchange = () => refreshAfter(() => Tasks.update(input.dataset.taskToggle, { status: input.checked ? "done" : "todo" }));
    });
    container.querySelectorAll("[data-kanban-move]").forEach((select) => {
      select.onchange = () => refreshAfter(() => Tasks.update(select.dataset.kanbanMove, { status: select.value }));
    });
    container.querySelectorAll("[data-task-edit]").forEach((button) => {
      button.onclick = () => openTaskModal(button.dataset.taskEdit, ctx);
    });
    container.querySelectorAll("[data-task-details]").forEach((button) => {
      button.onclick = () => openTaskDetailsModal(button.dataset.taskDetails, ctx);
    });
    container.querySelectorAll("[data-task-del]").forEach((button) => {
      button.onclick = () => refreshAfter(async () => {
        await Tasks.remove(button.dataset.taskDel);
        Store.showToast("Task deleted", "info");
      });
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
        return refreshAfter(() => Tasks.update(id, { status }, { beforeId }));
      },
    });
  }

  Deskora.Views = Deskora.Views || {};
  Deskora.Views.Tasks = {
    get title() { return t("nav_tasks"); },
    get subtitle() { return t("tasks_subtitle"); },
    render,
    openTaskModal,
    openTaskDetailsModal,
    persistTaskUpdate: Tasks.update,
    getTopbarActions: (ctx) => Store.canWrite(Auth.getCurrentUser())
      ? [{ label: t("new_task"), variant: "btn-primary", onClick: () => openTaskModal(null, ctx) }]
      : [],
  };
})(window);
