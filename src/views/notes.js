/* ==========================================================================
   Deskora v0 — Notes & Markdown Knowledge Base View
   ========================================================================== */

(function (global) {
  "use strict";

  const Deskora = (global.Deskora = global.Deskora || {});

  const uiState = {
    selectedNoteId: null,
    search: "",
    folder: "All",
    editorMode: "split", // "write" | "split" | "preview"
  };

  function selectNote(noteId) {
    uiState.selectedNoteId = noteId;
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
        .replace(/\*([^*]+)\*/g, "<em>$1</em>");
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

      if (/^###\s+/.test(line)) {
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
      } else if (/^- \[x\]\s+/i.test(line)) {
        if (!inList) {
          out.push("<ul>");
          inList = true;
        }
        out.push(`<li>☑ ${inlineFormat(line.replace(/^- \[x\]\s+/i, ""))}</li>`);
      } else if (/^- \[ \]\s+/.test(line)) {
        if (!inList) {
          out.push("<ul>");
          inList = true;
        }
        out.push(`<li>☐ ${inlineFormat(line.replace(/^- \[ \]\s+/, ""))}</li>`);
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
      tags: [],
      content: "# Untitled Note\n\nStart writing here...",
      createdAt: now,
      updatedAt: now,
    };
    state.notes.unshift(note);
    uiState.selectedNoteId = note.id;
    Store.logAudit("NOTE_CREATED", note.title);
    Store.saveState();
    ctx.rerender();
  }

  function render(container, ctx) {
    const { Store, Auth } = Deskora;
    const state = Store.getState();
    const user = Auth.getCurrentUser();
    const { escapeHtml, formatRelativeTime } = Store;

    const visible = state.notes.filter((n) => Store.canSeeItem(user, n));
    const folders = ["All", ...Array.from(new Set(visible.map((n) => n.folder || "Personal")))];

    const filtered = visible
      .filter((n) => {
        if (uiState.folder !== "All" && n.folder !== uiState.folder) return false;
        if (uiState.search) {
          const q = uiState.search.toLowerCase();
          if (!`${n.title} ${n.content} ${n.folder}`.toLowerCase().includes(q)) return false;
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

    container.innerHTML = `
      <div class="notes-layout">
        <aside class="notes-sidebar">
          <div class="notes-sidebar-top">
            <div style="display:flex; gap:6px;">
              <input id="notes-search" type="search" placeholder="Search notes..." value="${escapeHtml(uiState.search)}" />
              <button type="button" class="btn btn-primary btn-sm" id="notes-new-btn">+ New</button>
            </div>
            <select id="notes-folder-filter">
              ${folders.map((f) => `<option value="${escapeHtml(f)}" ${uiState.folder === f ? "selected" : ""}>Folder: ${escapeHtml(f)}</option>`).join("")}
            </select>
          </div>
          <div class="notes-list">
            ${
              filtered.length === 0
                ? `<div class="text-muted" style="padding:18px; text-align:center; font-size:12.5px;">No matching notes</div>`
                : filtered
                    .map(
                      (n) => `
                    <button type="button" class="note-list-item ${n.id === uiState.selectedNoteId ? "active" : ""}" data-select-note="${escapeHtml(n.id)}">
                      <div class="note-list-title">
                        <span>${n.pinned ? "📌 " : ""}${escapeHtml(n.title || "Untitled")}</span>
                        ${n.scope === "shared" ? `<span class="badge badge-info">Shared</span>` : ""}
                      </div>
                      <div class="note-list-excerpt">${escapeHtml((n.content || "").replace(/[#*`>-]/g, "").slice(0, 72) || "Empty note")}</div>
                      <div class="text-muted" style="font-size:11px; margin-top:3px;">${escapeHtml(n.folder)} · ${escapeHtml(formatRelativeTime(n.updatedAt))}</div>
                    </button>
                  `
                    )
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
                    <select id="note-folder-select" style="width:120px; padding:4px 8px;" ${editable ? "" : "disabled"}>
                      ${["Personal", "Work", "Ideas", "Meeting Notes", "Shared"].map((f) => `<option value="${f}" ${activeNote.folder === f ? "selected" : ""}>${f}</option>`).join("")}
                    </select>
                    ${
                      canShare
                        ? `<select id="note-scope-select" style="width:110px; padding:4px 8px;">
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
                    <button type="button" class="btn btn-xs" id="note-pin-btn" ${editable ? "" : "disabled"}>${activeNote.pinned ? "Unpin" : "Pin"}</button>
                    <button type="button" class="btn btn-xs" id="note-export-btn">Export .md</button>
                    ${deletable ? `<button type="button" class="btn btn-xs btn-ghost text-danger" id="note-del-btn">Delete</button>` : ""}
                  </div>
                </div>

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
    container.querySelectorAll("[data-select-note]").forEach((btn) => {
      btn.onclick = () => {
        uiState.selectedNoteId = btn.getAttribute("data-select-note");
        render(container, ctx);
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
        const listBtn = container.querySelector(`[data-select-note="${activeNote.id}"] .note-list-title span`);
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

    const folderSel = container.querySelector("#note-folder-select");
    if (editable && folderSel) {
      folderSel.onchange = () => {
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

    const pinBtn = container.querySelector("#note-pin-btn");
    if (editable && pinBtn) {
      pinBtn.onclick = () => {
        activeNote.pinned = !activeNote.pinned;
        activeNote.updatedAt = new Date().toISOString();
        Store.saveState();
        render(container, ctx);
      };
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
    return `${words} word(s) · ${(text || "").length} chars`;
  }

  Deskora.Views = Deskora.Views || {};
  Deskora.Views.Notes = {
    title: "Notes",
    subtitle: "Markdown notes & knowledge base",
    render,
    selectNote,
    createNewNote,
    getTopbarActions: (ctx) => [
      { label: "+ New Note", variant: "btn-primary", onClick: () => createNewNote(ctx) },
    ],
  };
})(window);
