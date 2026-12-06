/* ==========================================================================
   Deskora — Notes & Markdown Knowledge Base View
   ========================================================================== */

(function (global) {
  "use strict";

  const Deskora = (global.Deskora = global.Deskora || {});

  const DEFAULT_FOLDERS = ["Personal", "Work", "Ideas", "Meeting Notes", "Shared"];

  const uiState = {
    selectedNoteId: null,
    search: "",
    folder: "All",
    tag: "All",
    pinnedOnly: false,
    editorMode: "split", // "write" | "split" | "preview"
  };

  function selectNote(noteId) {
    uiState.selectedNoteId = noteId;
  }

  function getSelectedNote() {
    const state = Deskora.Store.getState();
    return state.notes.find((n) => n.id === uiState.selectedNoteId) || null;
  }

  // Safe lightweight Markdown renderer (escapes HTML first to avoid XSS)
  function renderMarkdown(raw) {
    const esc = Deskora.Store.escapeHtml(raw || "");
    const lines = esc.split("\n");
    const out = [];
    let inCode = false;
    let inList = false;

    function closeList() {
      if (inList) {
        out.push("</ul>");
        inList = false;
      }
    }

    function inlineFormat(text) {
      return text
        .replace(/`([^`]+)`/g, "<code>$1</code>")
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(/\*([^*]+)\*/g, "<em>$1</em>")
        .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+|mailto:[^)\s]+)\)/gi, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
    }

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.startsWith("```")) {
        closeList();
        if (!inCode) {
          inCode = true;
          out.push("<pre><code>");
        } else {
          inCode = false;
          out.push("</code></pre>");
        }
        continue;
      }
      if (inCode) {
        out.push(line + "\n");
        continue;
      }

      if (/^---+$/.test(line.trim())) {
        closeList();
        out.push("<hr />");
      } else if (/^###\s+/.test(line)) {
        closeList();
        out.push(`<h3>${inlineFormat(line.replace(/^###\s+/, ""))}</h3>`);
      } else if (/^##\s+/.test(line)) {
        closeList();
        out.push(`<h2>${inlineFormat(line.replace(/^##\s+/, ""))}</h2>`);
      } else if (/^#\s+/.test(line)) {
        closeList();
        out.push(`<h1>${inlineFormat(line.replace(/^#\s+/, ""))}</h1>`);
      } else if (/^&gt;\s?/.test(line)) {
        closeList();
        out.push(`<blockquote>${inlineFormat(line.replace(/^&gt;\s?/, ""))}</blockquote>`);
      } else if (/^[-*]\s+\[x\]\s+/i.test(line)) {
        if (!inList) {
          out.push("<ul>");
          inList = true;
        }
        out.push(`<li class="md-check done">☑ ${inlineFormat(line.replace(/^[-*]\s+\[x\]\s+/i, ""))}</li>`);
      } else if (/^[-*]\s+\[ \]\s+/.test(line)) {
        if (!inList) {
          out.push("<ul>");
          inList = true;
        }
        out.push(`<li class="md-check">☐ ${inlineFormat(line.replace(/^[-*]\s+\[ \]\s+/, ""))}</li>`);
      } else if (/^[-*]\s+/.test(line) || /^\d+\.\s+/.test(line)) {
        if (!inList) {
          out.push("<ul>");
          inList = true;
        }
        out.push(`<li>${inlineFormat(line.replace(/^([-*]|\d+\.)\s+/, ""))}</li>`);
      } else if (line.trim() === "") {
        closeList();
      } else {
        closeList();
        out.push(`<p>${inlineFormat(line)}</p>`);
      }
    }
    closeList();
    if (inCode) out.push("</code></pre>");
    return out.join("\n");
  }

  function getFolderOptions(notes) {
    const set = new Set(DEFAULT_FOLDERS);
    notes.forEach((n) => {
      if (n.folder) set.add(n.folder);
    });
    return Array.from(set);
  }

  function createNewNote(ctx) {
    const { Store, Auth } = Deskora;
    const state = Store.getState();
    const user = Auth.getCurrentUser();
    const now = new Date().toISOString();
    const note = {
      id: Store.uid("nte"),
      title: "Untitled Note",
      folder: uiState.folder !== "All" ? uiState.folder : "Personal",
      pinned: false,
      scope: "personal",
      ownerId: user.id,
      tags: uiState.tag !== "All" ? [uiState.tag] : [],
      content: "# Untitled Note\n\nStart writing here...\n\n- [ ] First action item",
      createdAt: now,
      updatedAt: now,
    };
    state.notes.unshift(note);
    uiState.selectedNoteId = note.id;
    Store.logAudit("NOTE_CREATED", note.title);
    Store.saveState();
    ctx.rerender();
  }

  function openLinkTasksModal(note, ctx) {
    const { Store, Auth } = Deskora;
    const state = Store.getState();
    const user = Auth.getCurrentUser();
    const { escapeHtml, formatDateShort } = Store;

    const editableTasks = state.tasks.filter(
      (t) => Store.canSeeItem(user, t) && Store.canEditItem(user, t)
    );

    const html = `
      <div style="margin-bottom:10px; font-size:12.5px;" class="text-muted">
        Select tasks to attach <strong>${escapeHtml(note.title || "Untitled")}</strong> to their task cards:
      </div>
      <div class="picker-list">
        ${
          editableTasks.length === 0
            ? `<div class="empty-state" style="padding:18px;">No editable tasks available.</div>`
            : editableTasks
                .map((t) => {
                  const linked = Array.isArray(t.linkedNoteIds) && t.linkedNoteIds.includes(note.id);
                  return `
                    <label class="picker-row">
                      <input type="checkbox" data-link-task="${escapeHtml(t.id)}" ${linked ? "checked" : ""} />
                      <div style="min-width:0; flex:1;">
                        <div style="font-weight:600; font-size:13px;">${escapeHtml(t.title)}</div>
                        <div class="text-muted" style="font-size:11.5px;">
                          ${escapeHtml(t.status)} · ${escapeHtml(t.priority)} · ${t.dueDate ? "Due " + escapeHtml(formatDateShort(t.dueDate)) : "No date"}
                        </div>
                      </div>
                    </label>
                  `;
                })
                .join("")
        }
      </div>
      <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:12px;">
        <button type="button" class="btn btn-sm btn-primary" id="nl-done-btn">Done</button>
      </div>
    `;

    Store.openModal("Link Note to Tasks", html, (body) => {
      body.querySelectorAll("[data-link-task]").forEach((cb) => {
        cb.onchange = () => {
          const taskId = cb.getAttribute("data-link-task");
          if (cb.checked) {
            Store.linkNoteToTask(taskId, note.id);
          } else {
            Store.unlinkNoteFromTask(taskId, note.id);
          }
        };
      });
      body.querySelector("#nl-done-btn").onclick = () => {
        Store.closeModal();
        ctx.rerender();
      };
    });
  }

  function openNewFolderModal(note, container, ctx) {
    const { Store } = Deskora;
    const html = `
      <form id="note-new-folder-form">
        <div class="form-group">
          <label for="nnf-name">New Folder Name</label>
          <input id="nnf-name" type="text" required maxlength="32" placeholder="e.g. Research, Projects, Archive" />
        </div>
        <div style="display:flex; justify-content:flex-end; gap:8px;">
          <button type="button" class="btn btn-sm" id="nnf-cancel">Cancel</button>
          <button type="submit" class="btn btn-sm btn-primary">Create &amp; Move</button>
        </div>
      </form>
    `;
    Store.openModal("Create Note Folder", html, (body) => {
      const inp = body.querySelector("#nnf-name");
      if (inp) setTimeout(() => inp.focus(), 10);
      body.querySelector("#nnf-cancel").onclick = () => {
        Store.closeModal();
        render(container, ctx);
      };
      body.querySelector("#note-new-folder-form").onsubmit = (e) => {
        e.preventDefault();
        const name = inp.value.trim();
        if (!name) return;
        note.folder = name;
        note.updatedAt = new Date().toISOString();
        Store.saveState();
        Store.closeModal();
        Store.showToast(`Moved note to "${name}"`, "success");
        render(container, ctx);
      };
    });
  }

  function openNotePreviewModal(noteId, ctx) {
    const { Store, Auth } = Deskora;
    const state = Store.getState();
    const user = Auth.getCurrentUser();
    const note = state.notes.find((n) => n.id === noteId);
    if (!note || !Store.canSeeItem(user, note)) {
      Store.showToast("This note is unavailable or restricted.", "warning");
      return;
    }

    const { escapeHtml, formatRelativeTime } = Store;
    const html = `
      <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; margin-bottom:12px;">
        <div class="toolbar-group">
          <span class="badge badge-subtle">${escapeHtml(note.folder)}</span>
          ${note.pinned ? `<span class="badge badge-warning">📌 Pinned</span>` : ""}
          ${note.scope === "shared" ? `<span class="badge badge-info">Shared</span>` : ""}
          ${(note.tags || []).map((t) => `<span class="badge badge-accent">#${escapeHtml(t)}</span>`).join("")}
        </div>
        <span class="text-muted" style="font-size:12px;">Updated ${escapeHtml(formatRelativeTime(note.updatedAt))}</span>
      </div>
      <div class="note-preview full" style="border:1px solid var(--border); border-radius:var(--radius-sm); max-height:52vh; overflow-y:auto;">
        ${renderMarkdown(note.content)}
      </div>
      <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:14px;">
        <button type="button" class="btn btn-sm" id="np-ai-btn">✨ AI Summarize</button>
        <button type="button" class="btn btn-sm btn-primary" id="np-open-btn">Open in Notes</button>
      </div>
    `;

    Store.openModal(
      note.title || "Note Preview",
      html,
      (body) => {
        body.querySelector("#np-ai-btn").onclick = () => {
          Deskora.AI.openSummarizerModal(note, ctx);
        };
        body.querySelector("#np-open-btn").onclick = () => {
          Store.closeModal();
          selectNote(note.id);
          ctx.navigate("notes");
        };
      },
      { wide: true }
    );
  }

  function applyMarkdownSnippet(textarea, type) {
    const start = textarea.selectionStart || 0;
    const end = textarea.selectionEnd || 0;
    const val = textarea.value;
    const selected = val.slice(start, end);

    let replacement = "";
    let cursorOffset = 0;

    switch (type) {
      case "h1":
        replacement = `# ${selected || "Heading"}`;
        cursorOffset = replacement.length;
        break;
      case "h2":
        replacement = `## ${selected || "Section"}`;
        cursorOffset = replacement.length;
        break;
      case "bold":
        replacement = `**${selected || "bold text"}**`;
        cursorOffset = selected ? replacement.length : 2;
        break;
      case "italic":
        replacement = `*${selected || "italic text"}*`;
        cursorOffset = selected ? replacement.length : 1;
        break;
      case "check":
        replacement = `${start > 0 && val[start - 1] !== "\n" ? "\n" : ""}- [ ] ${selected || "Action item"}`;
        cursorOffset = replacement.length;
        break;
      case "bullet":
        replacement = `${start > 0 && val[start - 1] !== "\n" ? "\n" : ""}- ${selected || "List item"}`;
        cursorOffset = replacement.length;
        break;
      case "code":
        replacement = selected.includes("\n")
          ? `\`\`\`\n${selected}\n\`\`\``
          : `\`${selected || "code"}\``;
        cursorOffset = replacement.length;
        break;
      case "quote":
        replacement = `${start > 0 && val[start - 1] !== "\n" ? "\n" : ""}> ${selected || "Quote"}`;
        cursorOffset = replacement.length;
        break;
      default:
        return;
    }

    textarea.value = val.slice(0, start) + replacement + val.slice(end);
    textarea.focus();
    const pos = start + cursorOffset;
    textarea.setSelectionRange(pos, pos);
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  }

  function render(container, ctx) {
    const { Store, Auth } = Deskora;
    const state = Store.getState();
    const user = Auth.getCurrentUser();
    const { escapeHtml, formatRelativeTime } = Store;

    const visible = state.notes.filter((n) => Store.canSeeItem(user, n));

    // Folder counts
    const folderCounts = new Map();
    visible.forEach((n) => {
      const f = n.folder || "Personal";
      folderCounts.set(f, (folderCounts.get(f) || 0) + 1);
    });
    const folders = ["All", ...Array.from(folderCounts.keys())];

    // Tag counts
    const tagCounts = new Map();
    visible.forEach((n) => {
      (n.tags || []).forEach((t) => {
        tagCounts.set(t, (tagCounts.get(t) || 0) + 1);
      });
    });
    const allTags = ["All", ...Array.from(tagCounts.keys()).sort((a, b) => a.localeCompare(b))];

    const filtered = visible
      .filter((n) => {
        if (uiState.pinnedOnly && !n.pinned) return false;
        if (uiState.folder !== "All" && n.folder !== uiState.folder) return false;
        if (uiState.tag !== "All" && !(n.tags || []).includes(uiState.tag)) return false;
        if (uiState.search) {
          const q = uiState.search.toLowerCase().trim();
          const cleanQ = q.replace(/^#/, "");
          const hay = `${n.title} ${n.content} ${n.folder} ${(n.tags || []).join(" ")}`.toLowerCase();
          if (!hay.includes(q) && !hay.includes(cleanQ)) return false;
        }
        return true;
      })
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));

    if (!uiState.selectedNoteId || !visible.some((n) => n.id === uiState.selectedNoteId)) {
      uiState.selectedNoteId = filtered[0] ? filtered[0].id : visible[0] ? visible[0].id : null;
    }

    const activeNote = visible.find((n) => n.id === uiState.selectedNoteId) || null;
    const editable = activeNote ? Store.canEditItem(user, activeNote) : false;
    const deletable = activeNote ? Store.canDeleteItem(user, activeNote) : false;
    const canShare = Store.canCreateShared(user);
    const hasActiveFilter =
      uiState.search !== "" || uiState.folder !== "All" || uiState.tag !== "All" || uiState.pinnedOnly;

    const folderOptions = activeNote ? getFolderOptions(visible) : DEFAULT_FOLDERS;
    const linkedTasks = activeNote ? Store.getTasksForNote(activeNote.id, user) : [];

    container.innerHTML = `
      <div class="notes-layout">
        <aside class="notes-sidebar">
          <div class="notes-sidebar-top">
            <div style="display:flex; gap:6px;">
              <input id="notes-search" type="search" placeholder="Search title, text, #tags..." value="${escapeHtml(uiState.search)}" />
              <button type="button" class="btn btn-primary btn-sm" id="notes-new-btn">+ New</button>
            </div>
            <div class="notes-filter-row">
              <select id="notes-folder-filter" title="Filter by folder">
                ${folders
                  .map((f) => {
                    const cnt = f === "All" ? visible.length : folderCounts.get(f) || 0;
                    return `<option value="${escapeHtml(f)}" ${uiState.folder === f ? "selected" : ""}>${f === "All" ? "All Folders" : escapeHtml(f)} (${cnt})</option>`;
                  })
                  .join("")}
              </select>
              <select id="notes-tag-filter" title="Filter by tag">
                ${allTags
                  .map((t) => {
                    const cnt = t === "All" ? visible.length : tagCounts.get(t) || 0;
                    return `<option value="${escapeHtml(t)}" ${uiState.tag === t ? "selected" : ""}>${t === "All" ? "All Tags" : "#" + escapeHtml(t) + " (" + cnt + ")"}</option>`;
                  })
                  .join("")}
              </select>
            </div>
            <div style="display:flex; align-items:center; justify-content:space-between; gap:6px;">
              <button type="button" class="btn btn-xs ${uiState.pinnedOnly ? "btn-primary" : ""}" id="notes-pinned-filter">
                📌 Pinned (${visible.filter((n) => n.pinned).length})
              </button>
              <span class="text-muted" style="font-size:11.5px;">
                ${filtered.length} of ${visible.length}
                ${hasActiveFilter ? `· <button type="button" class="btn-link" id="notes-clear-filters">Reset</button>` : ""}
              </span>
            </div>
          </div>
          <div class="notes-list">
            ${
              filtered.length === 0
                ? `<div class="text-muted" style="padding:18px; text-align:center; font-size:12.5px;">No matching notes</div>`
                : filtered
                    .map((n) => {
                      const canPinItem = Store.canEditItem(user, n);
                      const nLinkedCount = Store.getTasksForNote(n.id, user).length;
                      return `
                        <div class="note-list-item ${n.id === uiState.selectedNoteId ? "active" : ""}" data-select-note="${escapeHtml(n.id)}" role="button" tabindex="0">
                          <div class="note-list-title">
                            <span class="note-list-title-text">${n.pinned ? "📌 " : ""}${escapeHtml(n.title || "Untitled")}</span>
                            <div style="display:flex; align-items:center; gap:4px; flex-shrink:0;">
                              ${n.scope === "shared" ? `<span class="badge badge-info">Shared</span>` : ""}
                              ${
                                canPinItem
                                  ? `<button type="button" class="note-pin-mini ${n.pinned ? "pinned" : ""}" data-quick-pin="${escapeHtml(n.id)}" title="${n.pinned ? "Unpin note" : "Pin note"}">${n.pinned ? "★" : "☆"}</button>`
                                  : ""
                              }
                            </div>
                          </div>
                          <div class="note-list-excerpt">${escapeHtml((n.content || "").replace(/[#*`>-]/g, "").slice(0, 72) || "Empty note")}</div>
                          <div class="note-list-meta">
                            <span>${escapeHtml(n.folder)} · ${escapeHtml(formatRelativeTime(n.updatedAt))}</span>
                            ${nLinkedCount > 0 ? `<span class="badge badge-accent">🔗 ${nLinkedCount}</span>` : ""}
                          </div>
                          ${
                            n.tags && n.tags.length > 0
                              ? `<div class="note-list-tags">
                                  ${n.tags
                                    .slice(0, 3)
                                    .map((t) => `<span class="badge badge-subtle">#${escapeHtml(t)}</span>`)
                                    .join("")}
                                  ${n.tags.length > 3 ? `<span class="text-muted" style="font-size:10.5px;">+${n.tags.length - 3}</span>` : ""}
                                </div>`
                              : ""
                          }
                        </div>
                      `;
                    })
                    .join("")
            }
          </div>
        </aside>

        <section class="note-editor-pane">
          ${
            !activeNote
              ? `<div class="empty-state" style="margin:24px;">Select a note or click <strong>+ New</strong> to start writing.</div>`
              : `
                <div class="note-editor-toolbar">
                  <div style="flex:1; min-width:180px;">
                    <input id="note-title-input" class="note-title-input" type="text" value="${escapeHtml(activeNote.title)}" ${editable ? "" : "readonly"} />
                  </div>
                  <div class="toolbar-group">
                    <select id="note-folder-select" style="width:135px; padding:4px 8px;" ${editable ? "" : "disabled"}>
                      ${folderOptions
                        .map((f) => `<option value="${escapeHtml(f)}" ${activeNote.folder === f ? "selected" : ""}>${escapeHtml(f)}</option>`)
                        .join("")}
                      ${editable ? `<option value="__new__">+ New Folder...</option>` : ""}
                    </select>
                    ${
                      canShare
                        ? `<select id="note-scope-select" style="width:105px; padding:4px 8px;">
                            <option value="personal" ${activeNote.scope === "personal" ? "selected" : ""}>Personal</option>
                            <option value="shared" ${activeNote.scope === "shared" ? "selected" : ""}>Shared</option>
                          </select>`
                        : ""
                    }
                    <div class="segmented">
                      <button type="button" class="${uiState.editorMode === "write" ? "active" : ""}" data-note-mode="write">Write</button>
                      <button type="button" class="${uiState.editorMode === "split" ? "active" : ""}" data-note-mode="split">Split</button>
                      <button type="button" class="${uiState.editorMode === "preview" ? "active" : ""}" data-note-mode="preview">Preview</button>
                    </div>
                    <button type="button" class="btn btn-xs ${activeNote.pinned ? "btn-primary" : ""}" id="note-pin-btn" ${editable ? "" : "disabled"}>${activeNote.pinned ? "📌 Pinned" : "Pin"}</button>
                    <button type="button" class="btn btn-xs btn-ai" id="note-ai-btn" title="Summarize note & extract action items as tasks">✨ AI Summarize</button>
                    <button type="button" class="btn btn-xs" id="note-export-btn">Export .md</button>
                    ${deletable ? `<button type="button" class="btn btn-xs btn-ghost text-danger" id="note-del-btn">Delete</button>` : ""}
                  </div>
                </div>

                <div class="note-meta-bar">
                  <div class="note-tags-editor">
                    <span class="text-muted" style="font-size:11.5px; font-weight:600;">Tags:</span>
                    ${(activeNote.tags || [])
                      .map(
                        (tag) => `
                        <span class="tag-chip">
                          <button type="button" class="tag-chip-label" data-filter-tag="${escapeHtml(tag)}" title="Filter by #${escapeHtml(tag)}">#${escapeHtml(tag)}</button>
                          ${editable ? `<button type="button" class="tag-chip-remove" data-remove-tag="${escapeHtml(tag)}" title="Remove tag">×</button>` : ""}
                        </span>
                      `
                      )
                      .join("")}
                    ${
                      editable
                        ? `<input id="note-tag-input" class="note-tag-input" type="text" placeholder="+ add tag (Enter)" maxlength="24" />`
                        : !activeNote.tags || activeNote.tags.length === 0
                        ? `<span class="text-muted" style="font-size:11.5px;">None</span>`
                        : ""
                    }
                  </div>
                  <div class="note-links-bar">
                    <span class="text-muted" style="font-size:11.5px; font-weight:600;">Linked Tasks:</span>
                    ${linkedTasks
                      .map(
                        (t) => `
                        <button type="button" class="attachment-chip note-task-chip" data-open-linked-task="${escapeHtml(t.id)}" title="Open task: ${escapeHtml(t.title)}">
                          <span>${t.status === "done" ? "☑" : "☐"}</span>
                          <span>${escapeHtml(t.title)}</span>
                        </button>
                      `
                      )
                      .join("")}
                    <button type="button" class="btn btn-xs" id="note-link-task-btn">+ Link Task</button>
                  </div>
                </div>

                ${
                  uiState.editorMode !== "preview" && editable
                    ? `<div class="note-md-toolbar">
                        <button type="button" class="btn btn-xs btn-ghost" data-md-snippet="h1" title="Heading 1">H1</button>
                        <button type="button" class="btn btn-xs btn-ghost" data-md-snippet="h2" title="Heading 2">H2</button>
                        <button type="button" class="btn btn-xs btn-ghost" data-md-snippet="bold" title="Bold"><strong>B</strong></button>
                        <button type="button" class="btn btn-xs btn-ghost" data-md-snippet="italic" title="Italic"><em>I</em></button>
                        <button type="button" class="btn btn-xs btn-ghost" data-md-snippet="bullet" title="Bullet list">• List</button>
                        <button type="button" class="btn btn-xs btn-ghost" data-md-snippet="check" title="Checklist item">☐ Task</button>
                        <button type="button" class="btn btn-xs btn-ghost" data-md-snippet="code" title="Code">Code</button>
                        <button type="button" class="btn btn-xs btn-ghost" data-md-snippet="quote" title="Blockquote">Quote</button>
                      </div>`
                    : ""
                }

                <div class="note-body-grid ${uiState.editorMode === "split" ? "split" : ""}">
                  ${
                    uiState.editorMode !== "preview"
                      ? `<textarea id="note-content-input" class="note-textarea" ${editable ? "" : "readonly"} placeholder="Write Markdown here...">${escapeHtml(activeNote.content)}</textarea>`
                      : ""
                  }
                  ${
                    uiState.editorMode !== "write"
                      ? `<div id="note-preview-pane" class="note-preview ${uiState.editorMode === "preview" ? "full" : ""}">${renderMarkdown(activeNote.content)}</div>`
                      : ""
                  }
                </div>

                <div class="note-statusbar">
                  <span id="note-word-stats">${countStats(activeNote.content)}</span>
                  <span>${editable ? "Auto-saved locally" : "Read-only shared note"} · Updated ${escapeHtml(formatRelativeTime(activeNote.updatedAt))}</span>
                </div>
              `
          }
        </section>
      </div>
    `;

    // Sidebar listeners
    container.querySelector("#notes-new-btn").onclick = () => createNewNote(ctx);
    container.querySelector("#notes-search").oninput = (e) => {
      uiState.search = e.target.value;
      render(container, ctx);
      const s = container.querySelector("#notes-search");
      if (s) {
        s.focus();
        s.setSelectionRange(s.value.length, s.value.length);
      }
    };
    container.querySelector("#notes-folder-filter").onchange = (e) => {
      uiState.folder = e.target.value;
      render(container, ctx);
    };
    container.querySelector("#notes-tag-filter").onchange = (e) => {
      uiState.tag = e.target.value;
      render(container, ctx);
    };
    container.querySelector("#notes-pinned-filter").onclick = () => {
      uiState.pinnedOnly = !uiState.pinnedOnly;
      render(container, ctx);
    };
    const clearBtn = container.querySelector("#notes-clear-filters");
    if (clearBtn) {
      clearBtn.onclick = () => {
        uiState.search = "";
        uiState.folder = "All";
        uiState.tag = "All";
        uiState.pinnedOnly = false;
        render(container, ctx);
      };
    }

    container.querySelectorAll("[data-quick-pin]").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const id = btn.getAttribute("data-quick-pin");
        const target = state.notes.find((n) => n.id === id);
        if (!target || !Store.canEditItem(user, target)) return;
        target.pinned = !target.pinned;
        target.updatedAt = new Date().toISOString();
        Store.saveState();
        render(container, ctx);
      };
    });

    container.querySelectorAll("[data-select-note]").forEach((el) => {
      el.onclick = () => {
        uiState.selectedNoteId = el.getAttribute("data-select-note");
        render(container, ctx);
      };
      el.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          uiState.selectedNoteId = el.getAttribute("data-select-note");
          render(container, ctx);
        }
      };
    });

    if (!activeNote) return;

    container.querySelectorAll("[data-note-mode]").forEach((btn) => {
      btn.onclick = () => {
        uiState.editorMode = btn.getAttribute("data-note-mode");
        render(container, ctx);
      };
    });

    const titleInput = container.querySelector("#note-title-input");
    const contentInput = container.querySelector("#note-content-input");
    const previewPane = container.querySelector("#note-preview-pane");
    const wordStats = container.querySelector("#note-word-stats");

    if (editable && titleInput) {
      titleInput.oninput = () => {
        activeNote.title = titleInput.value || "Untitled Note";
        activeNote.updatedAt = new Date().toISOString();
        Store.saveState();
        const listBtn = container.querySelector(`[data-select-note="${activeNote.id}"] .note-list-title-text`);
        if (listBtn) listBtn.textContent = (activeNote.pinned ? "📌 " : "") + activeNote.title;
      };
    }

    if (editable && contentInput) {
      contentInput.oninput = () => {
        activeNote.content = contentInput.value;
        activeNote.updatedAt = new Date().toISOString();
        Store.saveState();
        if (previewPane) previewPane.innerHTML = renderMarkdown(activeNote.content);
        if (wordStats) wordStats.textContent = countStats(activeNote.content);
      };
    }

    container.querySelectorAll("[data-md-snippet]").forEach((btn) => {
      btn.onclick = () => {
        if (contentInput) applyMarkdownSnippet(contentInput, btn.getAttribute("data-md-snippet"));
      };
    });

    const folderSel = container.querySelector("#note-folder-select");
    if (editable && folderSel) {
      folderSel.onchange = () => {
        if (folderSel.value === "__new__") {
          openNewFolderModal(activeNote, container, ctx);
          return;
        }
        activeNote.folder = folderSel.value;
        activeNote.updatedAt = new Date().toISOString();
        Store.saveState();
        render(container, ctx);
      };
    }

    const scopeSel = container.querySelector("#note-scope-select");
    if (canShare && scopeSel) {
      scopeSel.onchange = () => {
        activeNote.scope = scopeSel.value;
        activeNote.updatedAt = new Date().toISOString();
        Store.saveState();
        render(container, ctx);
      };
    }

    // Tag editor
    const tagInput = container.querySelector("#note-tag-input");
    if (editable && tagInput) {
      const addTagFromInput = () => {
        const cleaned = tagInput.value.trim().replace(/^#+/, "").replace(/,+$/, "");
        if (!cleaned) return;
        activeNote.tags = Array.isArray(activeNote.tags) ? activeNote.tags : [];
        if (!activeNote.tags.some((t) => t.toLowerCase() === cleaned.toLowerCase())) {
          activeNote.tags.push(cleaned);
          activeNote.updatedAt = new Date().toISOString();
          Store.saveState();
        }
        render(container, ctx);
      };
      tagInput.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === ",") {
          e.preventDefault();
          addTagFromInput();
        }
      };
    }

    container.querySelectorAll("[data-remove-tag]").forEach((btn) => {
      btn.onclick = () => {
        if (!editable) return;
        const tag = btn.getAttribute("data-remove-tag");
        activeNote.tags = (activeNote.tags || []).filter((t) => t !== tag);
        activeNote.updatedAt = new Date().toISOString();
        Store.saveState();
        render(container, ctx);
      };
    });

    container.querySelectorAll("[data-filter-tag]").forEach((btn) => {
      btn.onclick = () => {
        const tag = btn.getAttribute("data-filter-tag");
        uiState.tag = uiState.tag === tag ? "All" : tag;
        render(container, ctx);
      };
    });

    // Linked tasks
    container.querySelectorAll("[data-open-linked-task]").forEach((btn) => {
      btn.onclick = () => {
        const tid = btn.getAttribute("data-open-linked-task");
        if (Deskora.Views.Tasks && Deskora.Views.Tasks.openTaskModal) {
          Deskora.Views.Tasks.openTaskModal(tid, ctx);
        }
      };
    });

    const linkTaskBtn = container.querySelector("#note-link-task-btn");
    if (linkTaskBtn) {
      linkTaskBtn.onclick = () => openLinkTasksModal(activeNote, ctx);
    }

    const pinBtn = container.querySelector("#note-pin-btn");
    if (editable && pinBtn) {
      pinBtn.onclick = () => {
        activeNote.pinned = !activeNote.pinned;
        activeNote.updatedAt = new Date().toISOString();
        Store.saveState();
        render(container, ctx);
      };
    }

    const aiBtn = container.querySelector("#note-ai-btn");
    if (aiBtn && Deskora.AI) {
      aiBtn.onclick = () => Deskora.AI.openSummarizerModal(activeNote, ctx);
    }

    const exportBtn = container.querySelector("#note-export-btn");
    if (exportBtn) {
      exportBtn.onclick = () => {
        const blob = new Blob([activeNote.content || ""], { type: "text/markdown;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${(activeNote.title || "note").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.md`;
        a.click();
        URL.revokeObjectURL(url);
        Store.showToast("Exported Markdown file", "success");
      };
    }

    const delBtn = container.querySelector("#note-del-btn");
    if (deletable && delBtn) {
      delBtn.onclick = () => {
        const idx = state.notes.findIndex((n) => n.id === activeNote.id);
        if (idx !== -1) {
          state.notes.splice(idx, 1);
          Store.cleanupDeletedNoteLinks(activeNote.id);
          Store.logAudit("NOTE_DELETED", activeNote.title);
          Store.saveState();
          uiState.selectedNoteId = null;
          Store.showToast("Note deleted", "info");
          ctx.rerender();
        }
      };
    }
  }

  function countStats(text) {
    const clean = (text || "").trim();
    const words = clean ? clean.split(/\s+/).length : 0;
    const mins = words ? Math.max(1, Math.ceil(words / 200)) : 0;
    return `${words} word(s) · ${(text || "").length} chars${mins ? ` · ~${mins} min read` : ""}`;
  }

  Deskora.Views = Deskora.Views || {};
  Deskora.Views.Notes = {
    title: "Notes",
    subtitle: "Markdown notes, tags, linked tasks & AI summarizer",
    render,
    renderMarkdown,
    selectNote,
    getSelectedNote,
    createNewNote,
    openNotePreviewModal,
    getTopbarActions: (ctx) => [
      { label: "+ New Note", variant: "btn-primary", onClick: () => createNewNote(ctx) },
    ],
  };
})(window);
