/* ==========================================================================
   Deskora — Tasks View (List & Kanban Board with Note & File Attachments)
   ========================================================================== */

(function (global) {
  "use strict";

  const Deskora = (global.Deskora = global.Deskora || {});

  const uiState = {
    mode: "list", // "list" | "kanban"
    search: "",
    priorityFilter: "all",
    scopeFilter: "all",
    attachmentsOnly: false,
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

  function getResolvedAttachments(task, user) {
    const { Store } = Deskora;
    const state = Store.getState();
    const noteIds = Array.isArray(task.linkedNoteIds) ? task.linkedNoteIds : [];
    const fileIds = Array.isArray(task.linkedFileIds) ? task.linkedFileIds : [];

    const notes = noteIds
      .map((id) => state.notes.find((n) => n.id === id))
      .filter((n) => n && Store.canSeeItem(user, n));
    const files = fileIds
      .map((id) => state.files.find((f) => f.id === id))
      .filter((f) => f && Store.canSeeItem(user, f));

    return { notes, files };
  }

  function renderAttachmentChipsHtml(task, user) {
    const { escapeHtml, formatBytes } = Deskora.Store;
    const { notes, files } = getResolvedAttachments(task, user);
    if (notes.length === 0 && files.length === 0) return "";

    return `
      <div class="task-attachments">
        ${notes
          .map(
            (n) => `
            <button type="button" class="attachment-chip attachment-note" data-open-note="${escapeHtml(n.id)}" title="Preview note: ${escapeHtml(n.title)}">
              <span>📝</span>
              <span class="attachment-chip-text">${escapeHtml(n.title || "Untitled")}</span>
            </button>
          `
          )
          .join("")}
        ${files
          .map(
            (f) => `
            <button type="button" class="attachment-chip attachment-file" data-open-file="${escapeHtml(f.id)}" title="Preview file: ${escapeHtml(f.name)} (${escapeHtml(formatBytes(f.size))})">
              <span>📎</span>
              <span class="attachment-chip-text">${escapeHtml(f.name)}</span>
            </button>
          `
          )
          .join("")}
      </div>
    `;
  }

  function bindAttachmentChipClicks(root, ctx) {
    const { Store } = Deskora;
    const state = Store.getState();

    root.querySelectorAll("[data-open-note]").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const noteId = btn.getAttribute("data-open-note");
        if (Deskora.Views.Notes && Deskora.Views.Notes.openNotePreviewModal) {
          Deskora.Views.Notes.openNotePreviewModal(noteId, ctx);
        }
      };
    });

    root.querySelectorAll("[data-open-file]").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const fileId = btn.getAttribute("data-open-file");
        const file = state.files.find((f) => f.id === fileId);
        if (file && Deskora.Views.Files && Deskora.Views.Files.openPreviewModal) {
          Deskora.Views.Files.openPreviewModal(file, ctx);
        } else {
          Store.showToast("Attached file is unavailable.", "warning");
        }
      };
    });
  }

  function renderAttachmentPickerSection(selectedNoteIds, selectedFileIds, user, filterQuery) {
    const { Store } = Deskora;
    const state = Store.getState();
    const { escapeHtml, formatBytes } = Store;
    const q = (filterQuery || "").trim().toLowerCase();

    const visibleNotes = state.notes
      .filter((n) => Store.canSeeItem(user, n))
      .filter((n) => !q || `${n.title} ${n.folder} ${(n.tags || []).join(" ")}`.toLowerCase().includes(q))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));

    const visibleFiles = state.files
      .filter((f) => Store.canSeeItem(user, f))
      .filter((f) => !q || `${f.name} ${f.folder} ${(f.tags || []).join(" ")}`.toLowerCase().includes(q))
      .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.updatedAt.localeCompare(a.updatedAt));

    return `
      <div class="attach-picker-grid">
        <div class="attach-picker-col">
          <div class="attach-picker-head">Notes (${selectedNoteIds.size} selected)</div>
          <div class="picker-list compact">
            ${
              visibleNotes.length === 0
                ? `<div class="text-muted" style="font-size:12px; padding:10px;">No matching notes</div>`
                : visibleNotes
                    .map(
                      (n) => `
                    <label class="picker-row">
                      <input type="checkbox" data-pick-note="${escapeHtml(n.id)}" ${selectedNoteIds.has(n.id) ? "checked" : ""} />
                      <div style="min-width:0; flex:1;">
                        <div style="font-size:12.5px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${n.pinned ? "📌 " : ""}${escapeHtml(n.title)}</div>
                        <div class="text-muted" style="font-size:11px;">${escapeHtml(n.folder)}</div>
                      </div>
                    </label>
                  `
                    )
                    .join("")
            }
          </div>
        </div>

        <div class="attach-picker-col">
          <div class="attach-picker-head">File Vault (${selectedFileIds.size} selected)</div>
          <div class="picker-list compact">
            ${
              visibleFiles.length === 0
                ? `<div class="text-muted" style="font-size:12px; padding:10px;">No matching files</div>`
                : visibleFiles
                    .map(
                      (f) => `
                    <label class="picker-row">
                      <input type="checkbox" data-pick-file="${escapeHtml(f.id)}" ${selectedFileIds.has(f.id) ? "checked" : ""} />
                      <div style="min-width:0; flex:1;">
                        <div style="font-size:12.5px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(f.name)}</div>
                        <div class="text-muted" style="font-size:11px;">${escapeHtml(f.folder)} · ${escapeHtml(formatBytes(f.size))}</div>
                      </div>
                    </label>
                  `
                    )
                    .join("")
            }
          </div>
        </div>
      </div>
    `;
  }

  function openAttachModal(taskId, ctx) {
    const { Store, Auth } = Deskora;
    const state = Store.getState();
    const user = Auth.getCurrentUser();
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task || !Store.canEditItem(user, task)) {
      Store.showToast("Read-only: you cannot modify attachments on this task.", "warning");
      return;
    }

    const { escapeHtml } = Store;
    const selectedNoteIds = new Set(Array.isArray(task.linkedNoteIds) ? task.linkedNoteIds : []);
    const selectedFileIds = new Set(Array.isArray(task.linkedFileIds) ? task.linkedFileIds : []);
    let filterQuery = "";

    function renderModal(bodyEl) {
      bodyEl.innerHTML = `
        <div style="margin-bottom:10px; display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
          <input id="att-search" type="search" value="${escapeHtml(filterQuery)}" placeholder="Filter notes or files..." style="flex:1; min-width:180px;" />
          <input id="att-upload-inp" type="file" multiple class="hidden" />
          <button type="button" class="btn btn-sm" id="att-upload-btn">+ Upload File &amp; Attach</button>
        </div>
        <div id="att-picker-wrap">
          ${renderAttachmentPickerSection(selectedNoteIds, selectedFileIds, user, filterQuery)}
        </div>
        <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:14px;">
          <button type="button" class="btn btn-sm" id="att-cancel">Cancel</button>
          <button type="button" class="btn btn-sm btn-primary" id="att-save">Save Attachments (${selectedNoteIds.size + selectedFileIds.size})</button>
        </div>
      `;

      const searchInp = bodyEl.querySelector("#att-search");
      const pickerWrap = bodyEl.querySelector("#att-picker-wrap");
      const saveBtn = bodyEl.querySelector("#att-save");

      function bindPickerBoxes() {
        pickerWrap.querySelectorAll("[data-pick-note]").forEach((cb) => {
          cb.onchange = () => {
            const id = cb.getAttribute("data-pick-note");
            if (cb.checked) selectedNoteIds.add(id);
            else selectedNoteIds.delete(id);
            saveBtn.textContent = `Save Attachments (${selectedNoteIds.size + selectedFileIds.size})`;
          };
        });
        pickerWrap.querySelectorAll("[data-pick-file]").forEach((cb) => {
          cb.onchange = () => {
            const id = cb.getAttribute("data-pick-file");
            if (cb.checked) selectedFileIds.add(id);
            else selectedFileIds.delete(id);
            saveBtn.textContent = `Save Attachments (${selectedNoteIds.size + selectedFileIds.size})`;
          };
        });
      }

      bindPickerBoxes();

      searchInp.oninput = (e) => {
        filterQuery = e.target.value;
        pickerWrap.innerHTML = renderAttachmentPickerSection(selectedNoteIds, selectedFileIds, user, filterQuery);
        bindPickerBoxes();
      };

      const uploadInp = bodyEl.querySelector("#att-upload-inp");
      bodyEl.querySelector("#att-upload-btn").onclick = () => uploadInp.click();
      uploadInp.onchange = (e) => {
        if (!Deskora.Views.Files || !Deskora.Views.Files.uploadFilesToVault) return;
        Deskora.Views.Files.uploadFilesToVault(
          e.target.files,
          { scope: task.scope || "personal" },
          (uploaded) => {
            (uploaded || []).forEach((f) => selectedFileIds.add(f.id));
            pickerWrap.innerHTML = renderAttachmentPickerSection(selectedNoteIds, selectedFileIds, user, filterQuery);
            bindPickerBoxes();
            saveBtn.textContent = `Save Attachments (${selectedNoteIds.size + selectedFileIds.size})`;
          }
        );
      };

      bodyEl.querySelector("#att-cancel").onclick = Store.closeModal;
      saveBtn.onclick = () => {
        task.linkedNoteIds = Array.from(selectedNoteIds);
        task.linkedFileIds = Array.from(selectedFileIds);
        task.updatedAt = new Date().toISOString();
        Store.logAudit("TASK_ATTACHMENTS_UPDATED", task.title);
        Store.saveState();
        Store.closeModal();
        Store.showToast("Task attachments updated", "success");
        if (ctx && typeof ctx.rerender === "function") ctx.rerender();
      };
    }

    Store.openModal(`Attachments · ${task.title}`, `<div></div>`, renderModal, { wide: true });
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

    const selectedNoteIds = new Set(existing && Array.isArray(existing.linkedNoteIds) ? existing.linkedNoteIds : []);
    const selectedFileIds = new Set(existing && Array.isArray(existing.linkedFileIds) ? existing.linkedFileIds : []);
    let attachQuery = "";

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
          <textarea id="tm-desc" rows="2" placeholder="Details, links, acceptance criteria...">${escapeHtml(existing ? existing.description : "")}</textarea>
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

        <div class="form-group">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:6px; flex-wrap:wrap;">
            <label style="margin:0;">Attachments (Notes &amp; Vault Files)</label>
            <div class="toolbar-group">
              <input id="tm-att-search" type="search" placeholder="Filter notes/files..." style="width:165px; padding:4px 8px; font-size:12px;" />
              <input id="tm-att-upload-inp" type="file" multiple class="hidden" />
              <button type="button" class="btn btn-xs" id="tm-att-upload-btn">+ Upload &amp; Attach</button>
            </div>
          </div>
          <div id="tm-att-picker">${renderAttachmentPickerSection(selectedNoteIds, selectedFileIds, user, attachQuery)}</div>
        </div>

        <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:8px;">
          <button type="button" class="btn btn-sm" id="tm-cancel">Cancel</button>
          <button type="submit" class="btn btn-sm btn-primary">${existing ? "Save Changes" : "Create Task"}</button>
        </div>
      </form>
    `;

    Store.openModal(existing ? "Edit Task" : "New Task", html, (body) => {
      const pickerEl = body.querySelector("#tm-att-picker");

      function bindPicker() {
        pickerEl.querySelectorAll("[data-pick-note]").forEach((cb) => {
          cb.onchange = () => {
            const id = cb.getAttribute("data-pick-note");
            if (cb.checked) selectedNoteIds.add(id);
            else selectedNoteIds.delete(id);
          };
        });
        pickerEl.querySelectorAll("[data-pick-file]").forEach((cb) => {
          cb.onchange = () => {
            const id = cb.getAttribute("data-pick-file");
            if (cb.checked) selectedFileIds.add(id);
            else selectedFileIds.delete(id);
          };
        });
      }

      bindPicker();

      body.querySelector("#tm-att-search").oninput = (e) => {
        attachQuery = e.target.value;
        pickerEl.innerHTML = renderAttachmentPickerSection(selectedNoteIds, selectedFileIds, user, attachQuery);
        bindPicker();
      };

      const uploadInp = body.querySelector("#tm-att-upload-inp");
      body.querySelector("#tm-att-upload-btn").onclick = () => uploadInp.click();
      uploadInp.onchange = (e) => {
        if (!Deskora.Views.Files || !Deskora.Views.Files.uploadFilesToVault) return;
        const scopeVal = canShare ? body.querySelector("#tm-scope").value : "personal";
        Deskora.Views.Files.uploadFilesToVault(
          e.target.files,
          { scope: scopeVal },
          (uploaded) => {
            (uploaded || []).forEach((f) => selectedFileIds.add(f.id));
            pickerEl.innerHTML = renderAttachmentPickerSection(selectedNoteIds, selectedFileIds, user, attachQuery);
            bindPicker();
          }
        );
      };

      body.querySelector("#tm-cancel").onclick = Store.closeModal;
      body.querySelector("#task-modal-form").onsubmit = (e) => {
        e.preventDefault();
        const title = body.querySelector("#tm-title").value.trim();
        if (!title) return;
        const tags = Store.parseTags(body.querySelector("#tm-tags").value);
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
          linkedNoteIds: Array.from(selectedNoteIds),
          linkedFileIds: Array.from(selectedFileIds),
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
        if (ctx && typeof ctx.rerender === "function") ctx.rerender();
      };
    }, { wide: true });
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
      const att = getResolvedAttachments(t, user);
      const hasAtt = att.notes.length > 0 || att.files.length > 0;
      if (uiState.attachmentsOnly && !hasAtt) return false;
      if (uiState.search) {
        const q = uiState.search.toLowerCase();
        const attNames = att.notes.map((n) => n.title).concat(att.files.map((f) => f.name)).join(" ");
        const hay = `${t.title} ${t.description} ${(t.tags || []).join(" ")} ${attNames}`.toLowerCase();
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
          <input id="task-search" type="search" style="width:210px;" placeholder="Search tasks & attachments..." value="${escapeHtml(uiState.search)}" />
          <select id="task-priority-filter" style="width:135px;">
            <option value="all" ${uiState.priorityFilter === "all" ? "selected" : ""}>All Priorities</option>
            <option value="urgent" ${uiState.priorityFilter === "urgent" ? "selected" : ""}>Urgent</option>
            <option value="high" ${uiState.priorityFilter === "high" ? "selected" : ""}>High</option>
            <option value="medium" ${uiState.priorityFilter === "medium" ? "selected" : ""}>Medium</option>
            <option value="low" ${uiState.priorityFilter === "low" ? "selected" : ""}>Low</option>
          </select>
          <select id="task-scope-filter" style="width:125px;">
            <option value="all" ${uiState.scopeFilter === "all" ? "selected" : ""}>All Scopes</option>
            <option value="personal" ${uiState.scopeFilter === "personal" ? "selected" : ""}>Personal</option>
            <option value="shared" ${uiState.scopeFilter === "shared" ? "selected" : ""}>Shared</option>
          </select>
          <button type="button" class="btn btn-sm ${uiState.attachmentsOnly ? "btn-primary" : ""}" id="task-att-filter">📎 Attached</button>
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
              const attachmentsHtml = renderAttachmentChipsHtml(t, user);
              return `
                <div class="task-row ${t.status === "done" ? "done" : ""}">
                  <div class="task-row-left">
                    <input type="checkbox" class="task-check" data-task-toggle="${escapeHtml(t.id)}" ${t.status === "done" ? "checked" : ""} ${editable ? "" : "disabled"} />
                    <div style="min-width:0; flex:1;">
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
                      ${attachmentsHtml}
                    </div>
                  </div>
                  <div class="toolbar-group">
                    ${
                      editable
                        ? `<button type="button" class="btn btn-xs" data-task-attach="${escapeHtml(t.id)}" title="Attach notes or files">📎 Attach</button>
                           <button type="button" class="btn btn-xs" data-task-edit="${escapeHtml(t.id)}">Edit</button>`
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
                            const attachmentsHtml = renderAttachmentChipsHtml(t, user);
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
                                  ${(t.tags || []).slice(0, 2).map((tag) => `<span class="badge badge-subtle">#${escapeHtml(tag)}</span>`).join("")}
                                </div>
                                ${attachmentsHtml}
                                <div class="kanban-card-actions">
                                  <select class="btn-xs" data-kanban-move="${escapeHtml(t.id)}" ${editable ? "" : "disabled"} style="width:auto; padding:3px 6px; font-size:11.5px;">
                                    <option value="todo" ${t.status === "todo" ? "selected" : ""}>To Do</option>
                                    <option value="in_progress" ${t.status === "in_progress" ? "selected" : ""}>In Progress</option>
                                    <option value="done" ${t.status === "done" ? "selected" : ""}>Done</option>
                                  </select>
                                  <div class="toolbar-group" style="gap:4px;">
                                    ${editable ? `<button type="button" class="btn btn-xs" data-task-attach="${escapeHtml(t.id)}" title="Attach notes or files">📎</button>` : ""}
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
    bindAttachmentChipClicks(stage, ctx);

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
    container.querySelector("#task-att-filter").onclick = () => {
      uiState.attachmentsOnly = !uiState.attachmentsOnly;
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

    container.querySelectorAll("[data-task-attach]").forEach((btn) => {
      btn.onclick = () => openAttachModal(btn.getAttribute("data-task-attach"), ctx);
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
    subtitle: "List & Kanban task manager with note & file attachments",
    render,
    openTaskModal,
    openAttachModal,
    getTopbarActions: (ctx) => [
      { label: "+ New Task", variant: "btn-primary", onClick: () => openTaskModal(null, ctx) },
    ],
  };
})(window);
