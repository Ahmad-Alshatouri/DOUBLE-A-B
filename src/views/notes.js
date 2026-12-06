/* ==========================================================================
   Deskora v1 — Notes & Markdown Knowledge Base (Backend + RBAC)
   ========================================================================== */

(function (global) {
  "use strict";

  const Deskora = (global.Deskora = global.Deskora || {});

  const uiState = {
    selectedNoteId: null,
    search: "",
    folder: "All",
    editorMode: "split",
  };

  let saveTimer = null;

  function selectNote(noteId) {
    uiState.selectedNoteId = noteId;
  }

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
        inCode = !inCode;
        out.push(inCode ? "<pre><code>" : "</code></pre>");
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

  async function saveNotePatch(note) {
    const { Store } = Deskora;
    if (Store.isBackendMode()) {
      await Store.api("PATCH", `/api/notes/${encodeURIComponent(note.id)}`, {
        title: note.title,
        content: note.content,
        folder: note.folder,
        pinned: note.pinned,
        scope: note.scope,
      });
    } else {
      const local = Store.ensureLocalFallback();
      const target = local.notes.find((n) => n.id === note.id);
      if (target) Object.assign(target, note);
      Store.saveLocalFallback(local);
    }
  }

  async function createNewNote(ctx) {
    const { Store, Auth, I18n } = Deskora;
    const user = Auth.getCurrentUser();
    if (!Store.canWrite(user)) {
      Store.showToast(I18n.t("viewer_banner"), "warning");
      return;
    }
    const payload = {
      title: "Untitled Note",
      folder: uiState.folder !== "All" ? uiState.folder : "Shared",
      pinned: false,
      scope: "shared",
      content: "# Untitled Note\n\nStart writing here...",
    };
    try {
      if (Store.isBackendMode()) {
        const res = await Store.api("POST", "/api/notes", payload);
        uiState.selectedNoteId = res.id;
        await Store.syncWorkspace();
      } else {
        const local = Store.ensureLocalFallback();
        const id = Store.uid("nte");
        const now = new Date().toISOString();
        local.notes.unshift(Object.assign({ id, ownerId: user.id, tags: [], createdAt: now, updatedAt: now }, payload));
        Store.saveLocalFallback(local);
        uiState.selectedNoteId = id;
        await Store.syncWorkspace();
      }
      ctx.rerender();
    } catch (err) {
      Store.showToast(err.message, "danger");
    }
  }

  function render(container, ctx) {
    const { Store, Auth, I18n } = Deskora;
    const t = I18n.t;
    const state = Store.getState();
    const user = Auth.getCurrentUser();
    const { escapeHtml, formatRelativeTime } = Store;
    const canWrite = Store.canWrite(user);

    const visible = state.notes.filter((n) => Store.canSeeItem(user, n));
    const folders = ["All", ...Array.from(new Set(visible.map((n) => n.folder || "Personal")))];

    const filtered = visible
      .filter((n) => {
        if (uiState.folder !== "All" && n.folder !== uiState.folder) return false;
        if (uiState.search && !`${n.title} ${n.content} ${n.folder}`.toLowerCase().includes(uiState.search.toLowerCase())) {
          return false;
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
    const effectiveMode = !editable ? "preview" : uiState.editorMode;

    container.innerHTML = `
      <div class="notes-layout">
        <aside class="notes-sidebar">
          <div class="notes-sidebar-top">
            <div style="display:flex; gap:6px;">
              <input id="notes-search" type="search" placeholder="Search notes..." value="${escapeHtml(uiState.search)}" />
              ${canWrite ? `<button type="button" class="btn btn-primary btn-sm" id="notes-new-btn">+ New</button>` : ""}
            </div>
            <select id="notes-folder-filter">
              ${folders.map((f) => `<option value="${escapeHtml(f)}" ${uiState.folder === f ? "selected" : ""}>${escapeHtml(f)}</option>`).join("")}
            </select>
          </div>
          <div class="notes-list">
            ${
              filtered.length === 0
                ? `<div class="text-muted" style="padding:18px; text-align:center; font-size:12.5px;">No notes</div>`
                : filtered
                    .map(
                      (n) => `
                    <button type="button" class="note-list-item ${n.id === uiState.selectedNoteId ? "active" : ""}" data-select-note="${escapeHtml(n.id)}">
                      <div class="note-list-title">
                        <span>${n.pinned ? "📌 " : ""}${escapeHtml(n.title || "Untitled")}</span>
                        ${n.scope === "shared" ? `<span class="badge badge-info">Shared</span>` : ""}
                      </div>
                      <div class="note-list-excerpt">${escapeHtml((n.content || "").replace(/[#*`>-]/g, "").slice(0, 72) || "Empty")}</div>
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
              ? `<div class="empty-state" style="margin:24px;">No note selected.</div>`
              : `
                <div class="note-editor-toolbar">
                  <div style="flex:1; min-width:180px;">
                    <input id="note-title-input" class="note-title-input" type="text" value="${escapeHtml(activeNote.title)}" ${editable ? "" : "readonly"} />
                  </div>
                  <div class="toolbar-group">
                    ${
                      editable
                        ? `
                          <select id="note-folder-select" style="width:120px; padding:4px 8px;">
                            ${["Personal", "Work", "Ideas", "Meeting Notes", "Shared"].map((f) => `<option value="${f}" ${activeNote.folder === f ? "selected" : ""}>${f}</option>`).join("")}
                          </select>
                          <select id="note-scope-select" style="width:105px; padding:4px 8px;">
                            <option value="shared" ${activeNote.scope === "shared" ? "selected" : ""}>Shared</option>
                            <option value="personal" ${activeNote.scope === "personal" ? "selected" : ""}>Personal</option>
                          </select>
                          <div class="segmented">
                            <button type="button" class="${effectiveMode === "write" ? "active" : ""}" data-note-mode="write">Write</button>
                            <button type="button" class="${effectiveMode === "split" ? "active" : ""}" data-note-mode="split">Split</button>
                            <button type="button" class="${effectiveMode === "preview" ? "active" : ""}" data-note-mode="preview">Preview</button>
                          </div>
                          <button type="button" class="btn btn-xs" id="note-pin-btn">${activeNote.pinned ? "Unpin" : "Pin"}</button>
                        `
                        : `<span class="badge badge-subtle">${escapeHtml(t("readonly_badge"))}</span>`
                    }
                    <button type="button" class="btn btn-xs" id="note-export-btn">Export .md</button>
                    ${deletable ? `<button type="button" class="btn btn-xs btn-ghost text-danger" id="note-del-btn">${escapeHtml(t("del"))}</button>` : ""}
                  </div>
                </div>

                <div class="note-body-grid ${effectiveMode === "split" ? "split" : ""}">
                  ${
                    effectiveMode !== "preview"
                      ? `<textarea id="note-content-input" class="note-textarea">${escapeHtml(activeNote.content)}</textarea>`
                      : ""
                  }
                  ${
                    effectiveMode !== "write"
                      ? `<div id="note-preview-pane" class="note-preview ${effectiveMode === "preview" ? "full" : ""}">${renderMarkdown(activeNote.content)}</div>`
                      : ""
                  }
                </div>

                <div class="note-statusbar">
                  <span id="note-word-stats">${countStats(activeNote.content)}</span>
                  <span>${editable ? "Synced" : t("readonly_badge")} · ${escapeHtml(formatRelativeTime(activeNote.updatedAt))}</span>
                </div>
              `
          }
        </section>
      </div>
    `;

    const newBtn = container.querySelector("#notes-new-btn");
    if (newBtn) newBtn.onclick = () => createNewNote(ctx);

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

    const scheduleSave = () => {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        saveNotePatch(activeNote).catch((err) => Store.showToast(err.message, "danger"));
      }, 350);
    };

    if (editable && titleInput) {
      titleInput.oninput = () => {
        activeNote.title = titleInput.value || "Untitled Note";
        activeNote.updatedAt = new Date().toISOString();
        scheduleSave();
      };
    }

    if (editable && contentInput) {
      contentInput.oninput = () => {
        activeNote.content = contentInput.value;
        activeNote.updatedAt = new Date().toISOString();
        if (previewPane) previewPane.innerHTML = renderMarkdown(activeNote.content);
        if (wordStats) wordStats.textContent = countStats(activeNote.content);
        scheduleSave();
      };
    }

    const folderSel = container.querySelector("#note-folder-select");
    if (editable && folderSel) {
      folderSel.onchange = async () => {
        activeNote.folder = folderSel.value;
        await saveNotePatch(activeNote);
        render(container, ctx);
      };
    }

    const scopeSel = container.querySelector("#note-scope-select");
    if (editable && scopeSel) {
      scopeSel.onchange = async () => {
        activeNote.scope = scopeSel.value;
        await saveNotePatch(activeNote);
        render(container, ctx);
      };
    }

    const pinBtn = container.querySelector("#note-pin-btn");
    if (editable && pinBtn) {
      pinBtn.onclick = async () => {
        activeNote.pinned = !activeNote.pinned;
        await saveNotePatch(activeNote);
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
      };
    }

    const delBtn = container.querySelector("#note-del-btn");
    if (deletable && delBtn) {
      delBtn.onclick = async () => {
        try {
          if (Store.isBackendMode()) {
            await Store.api("DELETE", `/api/notes/${encodeURIComponent(activeNote.id)}`);
            await Store.syncWorkspace();
          } else {
            const local = Store.ensureLocalFallback();
            local.notes = local.notes.filter((n) => n.id !== activeNote.id);
            Store.saveLocalFallback(local);
            await Store.syncWorkspace();
          }
          uiState.selectedNoteId = null;
          Store.showToast("Note deleted", "info");
          ctx.rerender();
        } catch (err) {
          Store.showToast(err.message, "danger");
        }
      };
    }
  }

  function countStats(text) {
    const clean = (text || "").trim();
    const words = clean ? clean.split(/\s+/).length : 0;
    return `${words} words · ${(text || "").length} chars`;
  }

  Deskora.Views = Deskora.Views || {};
  Deskora.Views.Notes = {
    get title() {
      return Deskora.I18n.t("nav_notes");
    },
    get subtitle() {
      return Deskora.I18n.t("notes_subtitle");
    },
    render,
    selectNote,
    createNewNote,
    getTopbarActions: (ctx) =>
      Deskora.Store.canWrite(Deskora.Auth.getCurrentUser())
        ? [{ label: Deskora.I18n.t("new_note"), variant: "btn-primary", onClick: () => createNewNote(ctx) }]
        : [],
  };
})(window);
