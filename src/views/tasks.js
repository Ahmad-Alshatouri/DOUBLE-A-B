/* ==========================================================================
   Deskora v1 — Shared Tasks View (Assignees, Comments & @Mentions)
   ========================================================================== */

(function (global) {
  "use strict";

  const Deskora = (global.Deskora = global.Deskora || {});

  const uiState = {
    mode: "list",
    search: "",
    priorityFilter: "all",
    scopeFilter: "all",
    assigneeFilter: "all",
  };

  function priorityBadge(p) {
    if (p === "urgent") return "badge-danger";
    if (p === "high") return "badge-warning";
    if (p === "medium") return "badge-accent";
    return "badge-subtle";
  }

  function statusLabel(s) {
    const t = Deskora.I18n.t;
    if (s === "in_progress") return t("in_progress");
    if (s === "done") return t("done");
    return t("todo");
  }

  function highlightMentions(rawBody) {
    const escaped = Deskora.Store.escapeHtml(rawBody || "");
    return escaped.replace(/@([a-zA-Z0-9._-]+)/g, `<span class="mention-chip">@$1</span>`);
  }

  async function persistTaskCreate(payload) {
    const { Store } = Deskora;
    if (Store.isBackendMode()) {
      await Store.api("POST", "/api/tasks", payload);
      await Store.syncWorkspace();
      return;
    }
    const local = Store.ensureLocalFallback();
    const user = Store.getCurrentUser();
    const now = new Date().toISOString();
    const tid = Store.uid("tsk");
    local.tasks.unshift(
      Object.assign({ id: tid, ownerId: user.id, comments: [], createdAt: now, updatedAt: now }, payload)
    );
    Store.saveLocalFallback(local);
    await Store.syncWorkspace();
  }

  async function persistTaskUpdate(taskId, payload) {
    const { Store } = Deskora;
    if (Store.isBackendMode()) {
      await Store.api("PATCH", `/api/tasks/${encodeURIComponent(taskId)}`, payload);
      await Store.syncWorkspace();
      return;
    }
    const local = Store.ensureLocalFallback();
    const target = local.tasks.find((t) => t.id === taskId);
    if (target) Object.assign(target, payload, { updatedAt: new Date().toISOString() });
    Store.saveLocalFallback(local);
    await Store.syncWorkspace();
  }

  async function persistTaskDelete(taskId) {
    const { Store } = Deskora;
    if (Store.isBackendMode()) {
      await Store.api("DELETE", `/api/tasks/${encodeURIComponent(taskId)}`);
      await Store.syncWorkspace();
      return;
    }
    const local = Store.ensureLocalFallback();
    local.tasks = local.tasks.filter((t) => t.id !== taskId);
    Store.saveLocalFallback(local);
    await Store.syncWorkspace();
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

  function openTaskModal(taskId, ctx) {
    const { Store, Auth, I18n } = Deskora;
    const t = I18n.t;
    const state = Store.getState();
    const user = Auth.getCurrentUser();
    if (!Store.canWrite(user)) {
      Store.showToast(t("viewer_banner"), "warning");
      return;
    }

    const existing = taskId ? state.tasks.find((item) => item.id === taskId) : null;
    if (existing && !Store.canEditItem(user, existing)) {
      Store.showToast("No permission to edit this task.", "warning");
      return;
    }

    const { escapeHtml, toISODate } = Store;
    const userOptions = state.users
      .filter((u) => u.active)
      .map(
        (u) =>
          `<option value="${escapeHtml(u.id)}" ${(existing ? existing.assigneeId : user.id) === u.id ? "selected" : ""}>${escapeHtml(u.name)} (@${escapeHtml(u.username || "")} · ${escapeHtml(Auth.getRoleLabel(u.role))})</option>`
      )
      .join("");

    const html = `
      <form id="task-modal-form">
        <div class="form-group">
          <label for="tm-title">Title</label>
          <input id="tm-title" type="text" required value="${escapeHtml(existing ? existing.title : "")}" />
        </div>
        <div class="form-group">
          <label for="tm-desc">Description</label>
          <textarea id="tm-desc" rows="3">${escapeHtml(existing ? existing.description : "")}</textarea>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label for="tm-status">Status</label>
            <select id="tm-status">
              <option value="todo" ${!existing || existing.status === "todo" ? "selected" : ""}>${escapeHtml(t("todo"))}</option>
              <option value="in_progress" ${existing && existing.status === "in_progress" ? "selected" : ""}>${escapeHtml(t("in_progress"))}</option>
              <option value="done" ${existing && existing.status === "done" ? "selected" : ""}>${escapeHtml(t("done"))}</option>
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
            <label for="tm-scope">Scope</label>
            <select id="tm-scope">
              <option value="shared" ${!existing || existing.scope === "shared" ? "selected" : ""}>Shared Team</option>
              <option value="personal" ${existing && existing.scope === "personal" ? "selected" : ""}>Personal</option>
            </select>
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label for="tm-assignee">${escapeHtml(t("assignee"))}</label>
            <select id="tm-assignee">${userOptions}</select>
          </div>
          <div class="form-group">
            <label for="tm-tags">Tags (comma-separated)</label>
            <input id="tm-tags" type="text" value="${escapeHtml(existing && existing.tags ? existing.tags.join(", ") : "")}" placeholder="backend, collab" />
          </div>
        </div>
        <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:8px;">
          <button type="button" class="btn" id="tm-cancel">${escapeHtml(t("cancel"))}</button>
          <button type="submit" class="btn btn-primary">${escapeHtml(t("save"))}</button>
        </div>
      </form>
    `;

    Store.openModal(existing ? t("edit") : t("new_task"), html, (body) => {
      body.querySelector("#tm-cancel").onclick = Store.closeModal;
      body.querySelector("#task-modal-form").onsubmit = async (e) => {
        e.preventDefault();
        const title = body.querySelector("#tm-title").value.trim();
        if (!title) return;
        const payload = {
          title,
          description: body.querySelector("#tm-desc").value.trim(),
          status: body.querySelector("#tm-status").value,
          priority: body.querySelector("#tm-priority").value,
          dueDate: body.querySelector("#tm-due").value,
          scope: body.querySelector("#tm-scope").value,
          assigneeId: body.querySelector("#tm-assignee").value,
          tags: body
            .querySelector("#tm-tags")
            .value.split(",")
            .map((s) => s.trim())
            .filter(Boolean),
        };
        try {
          if (existing) {
            await persistTaskUpdate(existing.id, payload);
            Store.showToast("Task updated", "success");
          } else {
            await persistTaskCreate(payload);
            Store.showToast("Task created", "success");
          }
          Store.closeModal();
          ctx.rerender();
        } catch (err) {
          Store.showToast(err.message, "danger");
        }
      };
    });
  }

  function openTaskDetailsModal(taskId, ctx) {
    const { Store, Auth, I18n } = Deskora;
    const t = I18n.t;
    const state = Store.getState();
    const user = Auth.getCurrentUser();
    const task = state.tasks.find((x) => x.id === taskId);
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
            <span class="badge badge-subtle">${escapeHtml(statusLabel(task.status))}</span>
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
    const { Store, Auth, I18n } = Deskora;
    const t = I18n.t;
    const state = Store.getState();
    const user = Auth.getCurrentUser();
    const { escapeHtml, formatDateShort } = Store;
    const canWrite = Store.canWrite(user);

    const usersById = {};
    state.users.forEach((u) => (usersById[u.id] = u));

    const filtered = state.tasks.filter((item) => {
      if (!Store.canSeeItem(user, item)) return false;
      if (uiState.priorityFilter !== "all" && item.priority !== uiState.priorityFilter) return false;
      if (uiState.scopeFilter !== "all" && item.scope !== uiState.scopeFilter) return false;
      if (uiState.assigneeFilter !== "all" && item.assigneeId !== uiState.assigneeFilter) return false;
      if (uiState.search) {
        const q = uiState.search.toLowerCase();
        const hay = `${item.title} ${item.description} ${(item.tags || []).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    container.innerHTML = `
      <div class="toolbar">
        <div class="toolbar-group">
          <div class="segmented" role="tablist">
            <button type="button" class="${uiState.mode === "list" ? "active" : ""}" data-task-mode="list">${escapeHtml(t("list_view"))}</button>
            <button type="button" class="${uiState.mode === "kanban" ? "active" : ""}" data-task-mode="kanban">${escapeHtml(t("kanban_view"))}</button>
          </div>
          <input id="task-search" type="search" style="width:200px;" placeholder="${escapeHtml(t("search_tasks"))}" value="${escapeHtml(uiState.search)}" />
          <select id="task-priority-filter" style="width:135px;">
            <option value="all" ${uiState.priorityFilter === "all" ? "selected" : ""}>${escapeHtml(t("all_priorities"))}</option>
            <option value="urgent" ${uiState.priorityFilter === "urgent" ? "selected" : ""}>Urgent</option>
            <option value="high" ${uiState.priorityFilter === "high" ? "selected" : ""}>High</option>
            <option value="medium" ${uiState.priorityFilter === "medium" ? "selected" : ""}>Medium</option>
            <option value="low" ${uiState.priorityFilter === "low" ? "selected" : ""}>Low</option>
          </select>
          <select id="task-assignee-filter" style="width:145px;">
            <option value="all" ${uiState.assigneeFilter === "all" ? "selected" : ""}>${escapeHtml(t("all_assignees"))}</option>
            ${state.users
              .map(
                (u) =>
                  `<option value="${escapeHtml(u.id)}" ${uiState.assigneeFilter === u.id ? "selected" : ""}>${escapeHtml(u.name)}</option>`
              )
              .join("")}
          </select>
          <select id="task-scope-filter" style="width:125px;">
            <option value="all" ${uiState.scopeFilter === "all" ? "selected" : ""}>${escapeHtml(t("all_scopes"))}</option>
            <option value="shared" ${uiState.scopeFilter === "shared" ? "selected" : ""}>Shared</option>
            <option value="personal" ${uiState.scopeFilter === "personal" ? "selected" : ""}>Personal</option>
          </select>
        </div>
        <div class="toolbar-group">
          <span class="text-muted" style="font-size:12.5px;">${filtered.length}</span>
          ${canWrite ? `<button type="button" class="btn btn-primary btn-sm" id="add-task-btn">${escapeHtml(t("new_task"))}</button>` : ""}
        </div>
      </div>

      <div id="tasks-stage"></div>
    `;

    const stage = container.querySelector("#tasks-stage");
    if (uiState.mode === "list") {
      if (filtered.length === 0) {
        stage.innerHTML = `<div class="empty-state">No tasks match your filters.</div>`;
      } else {
        stage.innerHTML = `<div class="task-list">
          ${filtered
            .map((item) => {
              const editable = Store.canEditItem(user, item);
              const deletable = Store.canDeleteItem(user, item);
              const assignee = usersById[item.assigneeId];
              const cCount = (item.comments || []).length;
              return `
                <div class="task-row ${item.status === "done" ? "done" : ""}">
                  <div class="task-row-left">
                    <input type="checkbox" class="task-check" data-task-toggle="${escapeHtml(item.id)}" ${item.status === "done" ? "checked" : ""} ${editable ? "" : "disabled"} />
                    <div>
                      <div class="task-title">${escapeHtml(item.title)}</div>
                      ${item.description ? `<div class="text-muted" style="font-size:12.5px; margin-top:2px;">${escapeHtml(item.description)}</div>` : ""}
                      <div class="task-meta">
                        <span class="badge ${priorityBadge(item.priority)}">${escapeHtml(item.priority)}</span>
                        <span class="badge badge-subtle">${escapeHtml(statusLabel(item.status))}</span>
                        <span>Due: ${escapeHtml(formatDateShort(item.dueDate))}</span>
                        ${
                          assignee
                            ? `<span class="badge badge-subtle">👤 ${escapeHtml(assignee.name)} (@${escapeHtml(assignee.username || "")})</span>`
                            : ""
                        }
                        ${item.scope === "shared" ? `<span class="badge badge-info">Shared</span>` : ""}
                        ${(item.tags || []).map((tag) => `<span class="badge badge-subtle">#${escapeHtml(tag)}</span>`).join("")}
                      </div>
                    </div>
                  </div>
                  <div class="toolbar-group">
                    <button type="button" class="btn btn-xs" data-task-details="${escapeHtml(item.id)}">
                      💬 ${cCount} · ${escapeHtml(t("open_details"))}
                    </button>
                    ${editable ? `<button type="button" class="btn btn-xs" data-task-edit="${escapeHtml(item.id)}">${escapeHtml(t("edit"))}</button>` : ""}
                    ${deletable ? `<button type="button" class="btn btn-xs btn-ghost text-danger" data-task-del="${escapeHtml(item.id)}">${escapeHtml(t("del"))}</button>` : ""}
                  </div>
                </div>
              `;
            })
            .join("")}
        </div>`;
      }
    } else {
      const cols = [
        { key: "todo", label: t("todo") },
        { key: "in_progress", label: t("in_progress") },
        { key: "done", label: t("done") },
      ];
      stage.innerHTML = `<div class="kanban-board">
        ${cols
          .map((col) => {
            const items = filtered.filter((x) => x.status === col.key);
            return `
              <div class="kanban-col">
                <div class="kanban-col-header">
                  <span>${escapeHtml(col.label)}</span>
                  <span class="badge badge-subtle">${items.length}</span>
                </div>
                <div class="kanban-cards">
                  ${
                    items.length === 0
                      ? `<div class="text-muted" style="font-size:12px; text-align:center; padding:18px 8px;">Empty</div>`
                      : items
                          .map((item) => {
                            const editable = Store.canEditItem(user, item);
                            const deletable = Store.canDeleteItem(user, item);
                            const assignee = usersById[item.assigneeId];
                            const cCount = (item.comments || []).length;
                            return `
                              <div class="kanban-card">
                                <div style="display:flex; justify-content:space-between; gap:6px; align-items:flex-start;">
                                  <strong style="font-size:13px;">${escapeHtml(item.title)}</strong>
                                  <span class="badge ${priorityBadge(item.priority)}">${escapeHtml(item.priority)}</span>
                                </div>
                                ${item.description ? `<p class="text-muted" style="font-size:12px; margin:6px 0 0;">${escapeHtml(item.description)}</p>` : ""}
                                <div class="task-meta" style="margin-top:8px;">
                                  <span>${escapeHtml(formatDateShort(item.dueDate))}</span>
                                  ${assignee ? `<span class="badge badge-subtle">👤 ${escapeHtml(assignee.name)}</span>` : ""}
                                  <button type="button" class="btn btn-xs btn-ghost" data-task-details="${escapeHtml(item.id)}">💬 ${cCount}</button>
                                </div>
                                <div class="kanban-card-actions">
                                  <select class="btn-xs" data-kanban-move="${escapeHtml(item.id)}" ${editable ? "" : "disabled"} style="width:auto; padding:3px 6px; font-size:11.5px;">
                                    <option value="todo" ${item.status === "todo" ? "selected" : ""}>${escapeHtml(t("todo"))}</option>
                                    <option value="in_progress" ${item.status === "in_progress" ? "selected" : ""}>${escapeHtml(t("in_progress"))}</option>
                                    <option value="done" ${item.status === "done" ? "selected" : ""}>${escapeHtml(t("done"))}</option>
                                  </select>
                                  <div class="toolbar-group">
                                    ${editable ? `<button type="button" class="btn btn-xs" data-task-edit="${escapeHtml(item.id)}">${escapeHtml(t("edit"))}</button>` : ""}
                                    ${deletable ? `<button type="button" class="btn btn-xs btn-ghost text-danger" data-task-del="${escapeHtml(item.id)}">×</button>` : ""}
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
    container.querySelector("#task-assignee-filter").onchange = (e) => {
      uiState.assigneeFilter = e.target.value;
      render(container, ctx);
    };
    container.querySelector("#task-scope-filter").onchange = (e) => {
      uiState.scopeFilter = e.target.value;
      render(container, ctx);
    };

    const addBtn = container.querySelector("#add-task-btn");
    if (addBtn) addBtn.onclick = () => openTaskModal(null, ctx);

    container.querySelectorAll("[data-task-toggle]").forEach((cb) => {
      cb.onchange = async () => {
        const item = state.tasks.find((x) => x.id === cb.getAttribute("data-task-toggle"));
        if (!item || !Store.canEditItem(user, item)) return;
        try {
          await persistTaskUpdate(item.id, { status: cb.checked ? "done" : "todo" });
          ctx.rerender();
        } catch (err) {
          Store.showToast(err.message, "danger");
        }
      };
    });

    container.querySelectorAll("[data-kanban-move]").forEach((sel) => {
      sel.onchange = async () => {
        const item = state.tasks.find((x) => x.id === sel.getAttribute("data-kanban-move"));
        if (!item || !Store.canEditItem(user, item)) return;
        try {
          await persistTaskUpdate(item.id, { status: sel.value });
          ctx.rerender();
        } catch (err) {
          Store.showToast(err.message, "danger");
        }
      };
    });

    container.querySelectorAll("[data-task-details]").forEach((btn) => {
      btn.onclick = () => openTaskDetailsModal(btn.getAttribute("data-task-details"), ctx);
    });
    container.querySelectorAll("[data-task-edit]").forEach((btn) => {
      btn.onclick = () => openTaskModal(btn.getAttribute("data-task-edit"), ctx);
    });
    container.querySelectorAll("[data-task-del]").forEach((btn) => {
      btn.onclick = async () => {
        try {
          await persistTaskDelete(btn.getAttribute("data-task-del"));
          Store.showToast("Task deleted", "info");
          ctx.rerender();
        } catch (err) {
          Store.showToast(err.message, "danger");
        }
      };
    });
  }

  Deskora.Views = Deskora.Views || {};
  Deskora.Views.Tasks = {
    get title() {
      return Deskora.I18n.t("nav_tasks");
    },
    get subtitle() {
      return Deskora.I18n.t("tasks_subtitle");
    },
    render,
    openTaskModal,
    openTaskDetailsModal,
    persistTaskUpdate,
    getTopbarActions: (ctx) =>
      Deskora.Store.canWrite(Deskora.Auth.getCurrentUser())
        ? [{ label: Deskora.I18n.t("new_task"), variant: "btn-primary", onClick: () => openTaskModal(null, ctx) }]
        : [],
  };
})(window);
