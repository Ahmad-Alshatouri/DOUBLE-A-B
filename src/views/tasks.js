/* ==========================================================================
   Deskora v0 — Tasks View (List & Kanban Board)
   ========================================================================== */

(function (global) {
  "use strict";

  const Deskora = (global.Deskora = global.Deskora || {});

  const uiState = {
    mode: "list", // "list" | "kanban"
    search: "",
    priorityFilter: "all",
    scopeFilter: "all",
  };

  function priorityBadge(p) {
    if (p === "urgent") return "badge-danger";
    if (p === "high") return "badge-warning";
    if (p === "medium") return "badge-accent";
    return "badge-subtle";
  }

  function statusLabel(s) {
    if (s === "in_progress") return "In Progress";
    if (s === "done") return "Done";
    return "To Do";
  }

  function openTaskModal(taskId, ctx) {
    const { Store, Auth } = Deskora;
    const state = Store.getState();
    const user = Auth.getCurrentUser();
    const existing = taskId ? state.tasks.find((t) => t.id === taskId) : null;
    if (existing && !Store.canEditItem(user, existing)) {
      Store.showToast("Read-only: you do not have permission to edit this task.", "warning");
      return;
    }

    const canShare = Store.canCreateShared(user);
    const { escapeHtml, toISODate } = Store;

    const userOptions = state.users
      .filter((u) => u.active)
      .map(
        (u) =>
          `<option value="${escapeHtml(u.id)}" ${(existing ? existing.assigneeId : user.id) === u.id ? "selected" : ""}>${escapeHtml(u.name)} (${escapeHtml(u.role)})</option>`
      )
      .join("");

    const html = `
      <form id="task-modal-form">
        <div class="form-group">
          <label for="tm-title">Task Title</label>
          <input id="tm-title" type="text" required value="${escapeHtml(existing ? existing.title : "")}" placeholder="What needs to get done?" />
        </div>
        <div class="form-group">
          <label for="tm-desc">Description</label>
          <textarea id="tm-desc" rows="3" placeholder="Details, links, acceptance criteria...">${escapeHtml(existing ? existing.description : "")}</textarea>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label for="tm-status">Status</label>
            <select id="tm-status">
              <option value="todo" ${!existing || existing.status === "todo" ? "selected" : ""}>To Do</option>
              <option value="in_progress" ${existing && existing.status === "in_progress" ? "selected" : ""}>In Progress</option>
              <option value="done" ${existing && existing.status === "done" ? "selected" : ""}>Done</option>
            </select>
          </div>
          <div class="form-group">
            <label for="tm-priority">Priority</label>
            <select id="tm-priority">
              <option value="low" ${existing && existing.priority === "low" ? "selected" : ""}>Low</option>
              <option value="medium" ${!existing || existing.priority === "medium" ? "selected" : ""}>Medium</option>
              <option value="high" ${existing && existing.priority === "high" ? "selected" : ""}>High</option>
              <option value="urgent" ${existing && existing.priority === "urgent" ? "selected" : ""}>Urgent</option>
            </select>
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label for="tm-due">Due Date</label>
            <input id="tm-due" type="date" value="${escapeHtml(existing ? existing.dueDate : toISODate(new Date()))}" />
          </div>
          <div class="form-group">
            <label for="tm-scope">Visibility Scope</label>
            <select id="tm-scope" ${canShare ? "" : "disabled"}>
              <option value="personal" ${!existing || existing.scope === "personal" ? "selected" : ""}>Personal</option>
              <option value="shared" ${existing && existing.scope === "shared" ? "selected" : ""}>Shared Team</option>
            </select>
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label for="tm-assignee">Assignee</label>
            <select id="tm-assignee" ${canShare ? "" : "disabled"}>${userOptions}</select>
          </div>
          <div class="form-group">
            <label for="tm-tags">Tags (comma-separated)</label>
            <input id="tm-tags" type="text" value="${escapeHtml(existing && existing.tags ? existing.tags.join(", ") : "")}" placeholder="focus, sprint" />
          </div>
        </div>
        <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:8px;">
          <button type="button" class="btn" id="tm-cancel">Cancel</button>
          <button type="submit" class="btn btn-primary">${existing ? "Save Changes" : "Create Task"}</button>
        </div>
      </form>
    `;

    Store.openModal(existing ? "Edit Task" : "New Task", html, (body) => {
      body.querySelector("#tm-cancel").onclick = Store.closeModal;
      body.querySelector("#task-modal-form").onsubmit = (e) => {
        e.preventDefault();
        const title = body.querySelector("#tm-title").value.trim();
        if (!title) return;
        const tags = body
          .querySelector("#tm-tags")
          .value.split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        const now = new Date().toISOString();

        const payload = {
          title,
          description: body.querySelector("#tm-desc").value.trim(),
          status: body.querySelector("#tm-status").value,
          priority: body.querySelector("#tm-priority").value,
          dueDate: body.querySelector("#tm-due").value,
          scope: canShare ? body.querySelector("#tm-scope").value : "personal",
          assigneeId: canShare ? body.querySelector("#tm-assignee").value : user.id,
          tags,
          updatedAt: now,
        };

        if (existing) {
          Object.assign(existing, payload);
          Store.logAudit("TASK_UPDATED", title);
          Store.showToast("Task updated", "success");
        } else {
          state.tasks.unshift(
            Object.assign(
              {
                id: Store.uid("tsk"),
                ownerId: user.id,
                createdAt: now,
              },
              payload
            )
          );
          Store.logAudit("TASK_CREATED", title);
          Store.showToast("Task created", "success");
        }
        Store.saveState();
        Store.closeModal();
        ctx.rerender();
      };
    });
  }

  function render(container, ctx) {
    const { Store, Auth } = Deskora;
    const state = Store.getState();
    const user = Auth.getCurrentUser();
    const { escapeHtml, formatDateShort } = Store;

    const filtered = state.tasks.filter((t) => {
      if (!Store.canSeeItem(user, t)) return false;
      if (uiState.priorityFilter !== "all" && t.priority !== uiState.priorityFilter) return false;
      if (uiState.scopeFilter !== "all" && t.scope !== uiState.scopeFilter) return false;
      if (uiState.search) {
        const q = uiState.search.toLowerCase();
        const hay = `${t.title} ${t.description} ${(t.tags || []).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const userNameById = {};
    state.users.forEach((u) => (userNameById[u.id] = u.name));

    container.innerHTML = `
      <div class="toolbar">
        <div class="toolbar-group">
          <div class="segmented" role="tablist">
            <button type="button" class="${uiState.mode === "list" ? "active" : ""}" data-task-mode="list">List</button>
            <button type="button" class="${uiState.mode === "kanban" ? "active" : ""}" data-task-mode="kanban">Kanban</button>
          </div>
          <input id="task-search" type="search" style="width:220px;" placeholder="Search tasks..." value="${escapeHtml(uiState.search)}" />
          <select id="task-priority-filter" style="width:140px;">
            <option value="all" ${uiState.priorityFilter === "all" ? "selected" : ""}>All Priorities</option>
            <option value="urgent" ${uiState.priorityFilter === "urgent" ? "selected" : ""}>Urgent</option>
            <option value="high" ${uiState.priorityFilter === "high" ? "selected" : ""}>High</option>
            <option value="medium" ${uiState.priorityFilter === "medium" ? "selected" : ""}>Medium</option>
            <option value="low" ${uiState.priorityFilter === "low" ? "selected" : ""}>Low</option>
          </select>
          <select id="task-scope-filter" style="width:130px;">
            <option value="all" ${uiState.scopeFilter === "all" ? "selected" : ""}>All Scopes</option>
            <option value="personal" ${uiState.scopeFilter === "personal" ? "selected" : ""}>Personal</option>
            <option value="shared" ${uiState.scopeFilter === "shared" ? "selected" : ""}>Shared</option>
          </select>
        </div>
        <div class="toolbar-group">
          <span class="text-muted" style="font-size:12.5px;">${filtered.length} task(s)</span>
          <button type="button" class="btn btn-primary btn-sm" id="add-task-btn">+ New Task</button>
        </div>
      </div>

      <div id="tasks-stage"></div>
    `;

    const stage = container.querySelector("#tasks-stage");
    if (uiState.mode === "list") {
      if (filtered.length === 0) {
        stage.innerHTML = `<div class="empty-state">No tasks match your current filters.</div>`;
      } else {
        stage.innerHTML = `<div class="task-list">
          ${filtered
            .map((t) => {
              const editable = Store.canEditItem(user, t);
              const deletable = Store.canDeleteItem(user, t);
              return `
                <div class="task-row ${t.status === "done" ? "done" : ""}">
                  <div class="task-row-left">
                    <input type="checkbox" class="task-check" data-task-toggle="${escapeHtml(t.id)}" ${t.status === "done" ? "checked" : ""} ${editable ? "" : "disabled"} />
                    <div>
                      <div class="task-title">${escapeHtml(t.title)}</div>
                      ${t.description ? `<div class="text-muted" style="font-size:12.5px; margin-top:2px;">${escapeHtml(t.description)}</div>` : ""}
                      <div class="task-meta">
                        <span class="badge ${priorityBadge(t.priority)}">${escapeHtml(t.priority)}</span>
                        <span class="badge badge-subtle">${escapeHtml(statusLabel(t.status))}</span>
                        <span>Due: ${escapeHtml(formatDateShort(t.dueDate))}</span>
                        <span>Owner: ${escapeHtml(userNameById[t.ownerId] || "Unknown")}</span>
                        ${t.scope === "shared" ? `<span class="badge badge-info">Shared</span>` : ""}
                        ${(t.tags || []).map((tag) => `<span class="badge badge-subtle">#${escapeHtml(tag)}</span>`).join("")}
                      </div>
                    </div>
                  </div>
                  <div class="toolbar-group">
                    ${
                      editable
                        ? `<button type="button" class="btn btn-xs" data-task-edit="${escapeHtml(t.id)}">Edit</button>`
                        : `<span class="badge badge-subtle">Read-only</span>`
                    }
                    ${
                      deletable
                        ? `<button type="button" class="btn btn-xs btn-ghost text-danger" data-task-del="${escapeHtml(t.id)}">Delete</button>`
                        : ""
                    }
                  </div>
                </div>
              `;
            })
            .join("")}
        </div>`;
      }
    } else {
      const cols = [
        { key: "todo", label: "To Do" },
        { key: "in_progress", label: "In Progress" },
        { key: "done", label: "Done" },
      ];
      stage.innerHTML = `<div class="kanban-board">
        ${cols
          .map((col) => {
            const items = filtered.filter((t) => t.status === col.key);
            return `
              <div class="kanban-col">
                <div class="kanban-col-header">
                  <span>${col.label}</span>
                  <span class="badge badge-subtle">${items.length}</span>
                </div>
                <div class="kanban-cards">
                  ${
                    items.length === 0
                      ? `<div class="text-muted" style="font-size:12px; text-align:center; padding:18px 8px;">Empty</div>`
                      : items
                          .map((t) => {
                            const editable = Store.canEditItem(user, t);
                            const deletable = Store.canDeleteItem(user, t);
                            return `
                              <div class="kanban-card">
                                <div style="display:flex; justify-content:space-between; gap:6px; align-items:flex-start;">
                                  <strong style="font-size:13px;">${escapeHtml(t.title)}</strong>
                                  <span class="badge ${priorityBadge(t.priority)}">${escapeHtml(t.priority)}</span>
                                </div>
                                ${t.description ? `<p class="text-muted" style="font-size:12px; margin:6px 0 0;">${escapeHtml(t.description)}</p>` : ""}
                                <div class="task-meta" style="margin-top:8px;">
                                  <span>${escapeHtml(formatDateShort(t.dueDate))}</span>
                                  ${t.scope === "shared" ? `<span class="badge badge-info">Shared</span>` : ""}
                                </div>
                                <div class="kanban-card-actions">
                                  <select class="btn-xs" data-kanban-move="${escapeHtml(t.id)}" ${editable ? "" : "disabled"} style="width:auto; padding:3px 6px; font-size:11.5px;">
                                    <option value="todo" ${t.status === "todo" ? "selected" : ""}>To Do</option>
                                    <option value="in_progress" ${t.status === "in_progress" ? "selected" : ""}>In Progress</option>
                                    <option value="done" ${t.status === "done" ? "selected" : ""}>Done</option>
                                  </select>
                                  <div class="toolbar-group">
                                    ${editable ? `<button type="button" class="btn btn-xs" data-task-edit="${escapeHtml(t.id)}">Edit</button>` : ""}
                                    ${deletable ? `<button type="button" class="btn btn-xs btn-ghost text-danger" data-task-del="${escapeHtml(t.id)}">×</button>` : ""}
                                  </div>
                                </div>
                              </div>
                            `;
                          })
                          .join("")
                  }
                </div>
              </div>
            `;
          })
          .join("")}
      </div>`;
    }

    // Event bindings
    container.querySelectorAll("[data-task-mode]").forEach((b) => {
      b.onclick = () => {
        uiState.mode = b.getAttribute("data-task-mode");
        render(container, ctx);
      };
    });
    container.querySelector("#task-search").oninput = (e) => {
      uiState.search = e.target.value;
      render(container, ctx);
      const input = container.querySelector("#task-search");
      if (input) {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
    };
    container.querySelector("#task-priority-filter").onchange = (e) => {
      uiState.priorityFilter = e.target.value;
      render(container, ctx);
    };
    container.querySelector("#task-scope-filter").onchange = (e) => {
      uiState.scopeFilter = e.target.value;
      render(container, ctx);
    };
    container.querySelector("#add-task-btn").onclick = () => openTaskModal(null, ctx);

    container.querySelectorAll("[data-task-toggle]").forEach((cb) => {
      cb.onchange = () => {
        const t = state.tasks.find((item) => item.id === cb.getAttribute("data-task-toggle"));
        if (!t || !Store.canEditItem(user, t)) return;
        t.status = cb.checked ? "done" : "todo";
        t.updatedAt = new Date().toISOString();
        Store.saveState();
        ctx.rerender();
      };
    });

    container.querySelectorAll("[data-kanban-move]").forEach((sel) => {
      sel.onchange = () => {
        const t = state.tasks.find((item) => item.id === sel.getAttribute("data-kanban-move"));
        if (!t || !Store.canEditItem(user, t)) return;
        t.status = sel.value;
        t.updatedAt = new Date().toISOString();
        Store.saveState();
        ctx.rerender();
      };
    });

    container.querySelectorAll("[data-task-edit]").forEach((btn) => {
      btn.onclick = () => openTaskModal(btn.getAttribute("data-task-edit"), ctx);
    });

    container.querySelectorAll("[data-task-del]").forEach((btn) => {
      btn.onclick = () => {
        const id = btn.getAttribute("data-task-del");
        const idx = state.tasks.findIndex((item) => item.id === id);
        if (idx === -1) return;
        if (!Store.canDeleteItem(user, state.tasks[idx])) return;
        const removed = state.tasks.splice(idx, 1)[0];
        Store.logAudit("TASK_DELETED", removed.title);
        Store.saveState();
        Store.showToast("Task deleted", "info");
        ctx.rerender();
      };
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
