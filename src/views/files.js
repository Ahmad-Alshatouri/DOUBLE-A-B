/* ==========================================================================
   Deskora — Local File Vault View
   Upload, rich preview, folder/tag organization, and task linking
   ========================================================================== */

(function (global) {
  "use strict";

  const Deskora = (global.Deskora = global.Deskora || {});

  const MAX_FILE_BYTES = 512 * 1024; // 512 KB per file for safe localStorage persistence
  const DEFAULT_FOLDERS = ["Documents", "Code & Snippets", "Images", "Shared Resources", "Meeting Assets"];

  const uiState = {
    folder: "All",
    tag: "All",
    search: "",
    pinnedOnly: false,
    sort: "recent", // "recent" | "name" | "size_desc" | "size_asc"
    viewMode: "grid", // "grid" | "list"
    uploadFolder: "auto",
    uploadScope: "personal",
    uploadTags: "",
  };

  function isTextMime(mime, name) {
    if (mime && (mime.startsWith("text/") || mime === "application/json" || mime === "application/xml")) {
      return true;
    }
    return /\.(txt|md|markdown|json|csv|js|ts|jsx|tsx|css|html|xml|yml|yaml|py|sh|sql|log)$/i.test(name || "");
  }

  function isMarkdownFile(file) {
    return file.mimeType === "text/markdown" || /\.(md|markdown)$/i.test(file.name || "");
  }

  function isCsvFile(file) {
    return file.mimeType === "text/csv" || /\.csv$/i.test(file.name || "");
  }

  function isJsonFile(file) {
    return file.mimeType === "application/json" || /\.json$/i.test(file.name || "");
  }

  function isPdfFile(file) {
    return file.mimeType === "application/pdf" || /\.pdf$/i.test(file.name || "");
  }

  function getFolderOptions(files) {
    const set = new Set(DEFAULT_FOLDERS);
    (files || []).forEach((f) => {
      if (f.folder) set.add(f.folder);
    });
    return Array.from(set);
  }

  function getFileTypeLabel(file) {
    if (file.mimeType && file.mimeType.startsWith("image/")) return "IMAGE";
    if (isPdfFile(file)) return "PDF";
    if (file.mimeType && file.mimeType.startsWith("audio/")) return "AUDIO";
    if (file.mimeType && file.mimeType.startsWith("video/")) return "VIDEO";
    if (isMarkdownFile(file)) return "MD";
    if (isCsvFile(file)) return "CSV";
    if (isJsonFile(file)) return "JSON";
    const ext = (file.name || "").split(".").pop();
    return ext && ext !== file.name ? ext.toUpperCase().slice(0, 6) : "FILE";
  }

  function parseCsvRows(text) {
    const rows = [];
    let row = [];
    let cell = "";
    let inQuotes = false;
    const str = String(text || "");

    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      const next = str[i + 1];
      if (inQuotes) {
        if (ch === '"' && next === '"') {
          cell += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          cell += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        row.push(cell);
        cell = "";
      } else if (ch === "\n" || (ch === "\r" && next === "\n")) {
        if (ch === "\r") i++;
        row.push(cell);
        rows.push(row);
        row = [];
        cell = "";
      } else if (ch !== "\r") {
        cell += ch;
      }
    }
    if (cell.length > 0 || row.length > 0) {
      row.push(cell);
      rows.push(row);
    }
    return rows;
  }

  function renderCsvTable(text) {
    const { escapeHtml } = Deskora.Store;
    const rows = parseCsvRows(text).filter((r) => r.some((c) => c.trim() !== ""));
    if (rows.length === 0) {
      return `<div class="empty-state">CSV file is empty.</div>`;
    }
    const header = rows[0];
    const body = rows.slice(1, 201);
    return `
      <div class="table-wrap" style="max-height:52vh; overflow:auto; border:1px solid var(--border); border-radius:var(--radius-sm);">
        <table class="data-table">
          <thead>
            <tr>${header.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr>
          </thead>
          <tbody>
            ${body
              .map(
                (r) =>
                  `<tr>${header
                    .map((_, idx) => `<td>${escapeHtml(r[idx] != null ? r[idx] : "")}</td>`)
                    .join("")}</tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
      ${rows.length > 201 ? `<div class="text-muted" style="font-size:11.5px; margin-top:6px;">Showing first 200 rows of ${rows.length - 1}.</div>` : ""}
    `;
  }

  function openNewFileModal(ctx) {
    const { Store, Auth } = Deskora;
    const state = Store.getState();
    const user = Auth.getCurrentUser();
    const canShare = Store.canCreateShared(user);
    const folderOptions = getFolderOptions(state.files);
    const defaultFolder = uiState.folder !== "All" ? uiState.folder : "Documents";
    const { escapeHtml } = Store;

    const html = `
      <form id="new-file-form">
        <div class="form-row">
          <div class="form-group">
            <label for="nf-name">File Name</label>
            <input id="nf-name" type="text" required placeholder="notes.md or data.csv" />
          </div>
          <div class="form-group">
            <label for="nf-folder">Folder</label>
            <select id="nf-folder">
              ${folderOptions
                .map((f) => `<option value="${escapeHtml(f)}" ${defaultFolder === f ? "selected" : ""}>${escapeHtml(f)}</option>`)
                .join("")}
            </select>
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label for="nf-tags">Tags (comma-separated)</label>
            <input id="nf-tags" type="text" placeholder="spec, draft, team" />
          </div>
          <div class="form-group">
            <label for="nf-scope">Visibility Scope</label>
            <select id="nf-scope" ${canShare ? "" : "disabled"}>
              <option value="personal">Personal</option>
              <option value="shared">Shared Team</option>
            </select>
          </div>
        </div>
        <div class="form-group">
          <label for="nf-content">Content</label>
          <textarea id="nf-content" rows="8" placeholder="Paste markdown, CSV, JSON, code, or plain text..."></textarea>
        </div>
        <div style="display:flex; justify-content:flex-end; gap:8px;">
          <button type="button" class="btn btn-sm" id="nf-cancel">Cancel</button>
          <button type="submit" class="btn btn-sm btn-primary">Save to Vault</button>
        </div>
      </form>
    `;

    Store.openModal("Create Text File", html, (body) => {
      body.querySelector("#nf-cancel").onclick = Store.closeModal;
      body.querySelector("#new-file-form").onsubmit = (e) => {
        e.preventDefault();
        const name = body.querySelector("#nf-name").value.trim();
        const content = body.querySelector("#nf-content").value;
        if (!name) return;
        const now = new Date().toISOString();
        const ext = name.split(".").pop().toLowerCase();
        const mimeMap = {
          md: "text/markdown",
          markdown: "text/markdown",
          json: "application/json",
          csv: "text/csv",
          js: "text/javascript",
          html: "text/html",
          css: "text/css",
          xml: "application/xml",
        };
        const tags = Store.parseTags(body.querySelector("#nf-tags").value);

        state.files.unshift({
          id: Store.uid("fil"),
          name,
          folder: body.querySelector("#nf-folder").value,
          mimeType: mimeMap[ext] || "text/plain",
          size: new Blob([content]).size,
          isDataUrl: false,
          pinned: false,
          content,
          tags,
          scope: canShare ? body.querySelector("#nf-scope").value : "personal",
          ownerId: user.id,
          createdAt: now,
          updatedAt: now,
        });
        Store.logAudit("FILE_CREATED", name);
        Store.saveState();
        Store.closeModal();
        Store.showToast(`Saved "${name}" to File Vault`, "success");
        if (ctx && typeof ctx.rerender === "function") ctx.rerender();
      };
    });
  }

  function uploadFilesToVault(fileList, options, onUploaded) {
    const { Store, Auth } = Deskora;
    const state = Store.getState();
    const user = Auth.getCurrentUser();
    const canShare = Store.canCreateShared(user);
    const opts = options || {};
    const files = Array.from(fileList || []);
    if (!files.length) return;

    let remaining = files.length;
    const createdFiles = [];

    files.forEach((file) => {
      if (file.size > MAX_FILE_BYTES) {
        Store.showToast(`"${file.name}" exceeds 512 KB localStorage limit.`, "warning");
        remaining--;
        if (remaining === 0 && typeof onUploaded === "function") onUploaded(createdFiles);
        return;
      }

      const isImage = file.type && file.type.startsWith("image/");
      const asText = !isImage && isTextMime(file.type, file.name);
      const reader = new FileReader();

      reader.onload = () => {
        const now = new Date().toISOString();
        let folder = opts.folder && opts.folder !== "auto" ? opts.folder : null;
        if (!folder) {
          if (isImage) folder = "Images";
          else if (/\.(js|ts|jsx|tsx|json|css|html|py|sh|sql|yml|yaml)$/i.test(file.name)) folder = "Code & Snippets";
          else folder = "Documents";
        }

        const extraTags = Array.isArray(opts.tags) ? opts.tags : Store.parseTags(opts.tags || "");
        const tags = Array.from(new Set(extraTags.length ? extraTags : ["uploaded"]));

        const record = {
          id: Store.uid("fil"),
          name: file.name,
          folder,
          mimeType: file.type || (asText ? "text/plain" : "application/octet-stream"),
          size: file.size,
          isDataUrl: !asText,
          pinned: false,
          content: reader.result,
          tags,
          scope: canShare && opts.scope === "shared" ? "shared" : "personal",
          ownerId: user.id,
          createdAt: now,
          updatedAt: now,
        };
        state.files.unshift(record);
        createdFiles.push(record);
        Store.logAudit("FILE_UPLOADED", file.name);
        if (Store.saveState()) {
          Store.showToast(`Uploaded "${file.name}"`, "success");
        }
        remaining--;
        if (remaining === 0 && typeof onUploaded === "function") {
          onUploaded(createdFiles);
        }
      };

      reader.onerror = () => {
        Store.showToast(`Failed to read "${file.name}"`, "danger");
        remaining--;
        if (remaining === 0 && typeof onUploaded === "function") onUploaded(createdFiles);
      };

      if (asText) {
        reader.readAsText(file);
      } else {
        reader.readAsDataURL(file);
      }
    });
  }

  function handleUploadedFiles(fileList, ctx) {
    const folder = uiState.uploadFolder !== "auto" ? uiState.uploadFolder : uiState.folder !== "All" ? uiState.folder : "auto";
    uploadFilesToVault(
      fileList,
      {
        folder,
        scope: uiState.uploadScope,
        tags: uiState.uploadTags,
      },
      () => {
        if (ctx && typeof ctx.rerender === "function") ctx.rerender();
      }
    );
  }

  function openEditFileModal(file, ctx) {
    const { Store, Auth } = Deskora;
    const state = Store.getState();
    const user = Auth.getCurrentUser();
    if (!Store.canEditItem(user, file)) {
      Store.showToast("Read-only: you cannot edit this file.", "warning");
      return;
    }

    const canShare = Store.canCreateShared(user);
    const { escapeHtml } = Store;
    const folderOptions = getFolderOptions(state.files);
    const editableText = !file.isDataUrl;

    const html = `
      <form id="edit-file-form">
        <div class="form-row">
          <div class="form-group">
            <label for="ef-name">File Name</label>
            <input id="ef-name" type="text" required value="${escapeHtml(file.name)}" />
          </div>
          <div class="form-group">
            <label for="ef-folder">Folder</label>
            <select id="ef-folder">
              ${folderOptions
                .map((f) => `<option value="${escapeHtml(f)}" ${file.folder === f ? "selected" : ""}>${escapeHtml(f)}</option>`)
                .join("")}
              <option value="__new__">+ New Folder...</option>
            </select>
          </div>
        </div>
        <div class="form-group hidden" id="ef-new-folder-wrap">
          <label for="ef-new-folder">New Folder Name</label>
          <input id="ef-new-folder" type="text" maxlength="32" placeholder="e.g. Contracts, Design Assets" />
        </div>
        <div class="form-row">
          <div class="form-group">
            <label for="ef-tags">Tags (comma-separated)</label>
            <input id="ef-tags" type="text" value="${escapeHtml((file.tags || []).join(", "))}" placeholder="spec, reference" />
          </div>
          <div class="form-group">
            <label for="ef-scope">Visibility Scope</label>
            <select id="ef-scope" ${canShare ? "" : "disabled"}>
              <option value="personal" ${file.scope === "personal" ? "selected" : ""}>Personal</option>
              <option value="shared" ${file.scope === "shared" ? "selected" : ""}>Shared Team</option>
            </select>
          </div>
        </div>
        ${
          editableText
            ? `<div class="form-group">
                <label for="ef-content">File Content</label>
                <textarea id="ef-content" rows="9" style="font-family:var(--font-mono); font-size:12.5px;">${escapeHtml(file.content || "")}</textarea>
              </div>`
            : ""
        }
        <div style="display:flex; justify-content:flex-end; gap:8px;">
          <button type="button" class="btn btn-sm" id="ef-cancel">Cancel</button>
          <button type="submit" class="btn btn-sm btn-primary">Save Changes</button>
        </div>
      </form>
    `;

    Store.openModal(`Organize "${file.name}"`, html, (body) => {
      const folderSel = body.querySelector("#ef-folder");
      const newFolderWrap = body.querySelector("#ef-new-folder-wrap");
      const newFolderInp = body.querySelector("#ef-new-folder");

      folderSel.onchange = () => {
        const isNew = folderSel.value === "__new__";
        newFolderWrap.classList.toggle("hidden", !isNew);
        if (isNew && newFolderInp) newFolderInp.focus();
      };

      body.querySelector("#ef-cancel").onclick = Store.closeModal;
      body.querySelector("#edit-file-form").onsubmit = (e) => {
        e.preventDefault();
        const nextName = body.querySelector("#ef-name").value.trim();
        if (!nextName) return;
        let nextFolder = folderSel.value;
        if (nextFolder === "__new__") {
          nextFolder = (newFolderInp.value || "").trim() || "Documents";
        }

        file.name = nextName;
        file.folder = nextFolder;
        file.tags = Store.parseTags(body.querySelector("#ef-tags").value);
        if (canShare) {
          file.scope = body.querySelector("#ef-scope").value;
        }
        if (editableText) {
          const nextContent = body.querySelector("#ef-content").value;
          file.content = nextContent;
          file.size = new Blob([nextContent]).size;
        }
        file.updatedAt = new Date().toISOString();

        Store.logAudit("FILE_UPDATED", file.name);
        Store.saveState();
        Store.closeModal();
        Store.showToast(`Updated "${file.name}"`, "success");
        if (ctx && typeof ctx.rerender === "function") ctx.rerender();
      };
    }, { wide: editableText });
  }

  function openLinkTasksModal(file, ctx) {
    const { Store, Auth } = Deskora;
    const state = Store.getState();
    const user = Auth.getCurrentUser();
    const { escapeHtml, formatDateShort } = Store;

    const editableTasks = state.tasks.filter(
      (t) => Store.canSeeItem(user, t) && Store.canEditItem(user, t)
    );

    const html = `
      <div style="margin-bottom:10px; font-size:12.5px;" class="text-muted">
        Select tasks to attach <strong>${escapeHtml(file.name)}</strong> to their task cards:
      </div>
      <div class="picker-list">
        ${
          editableTasks.length === 0
            ? `<div class="empty-state" style="padding:18px;">No editable tasks available.</div>`
            : editableTasks
                .map((t) => {
                  const linked = Array.isArray(t.linkedFileIds) && t.linkedFileIds.includes(file.id);
                  return `
                    <label class="picker-row">
                      <input type="checkbox" data-link-file-task="${escapeHtml(t.id)}" ${linked ? "checked" : ""} />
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
        <button type="button" class="btn btn-sm btn-primary" id="fl-done-btn">Done</button>
      </div>
    `;

    Store.openModal("Attach File to Tasks", html, (body) => {
      body.querySelectorAll("[data-link-file-task]").forEach((cb) => {
        cb.onchange = () => {
          const taskId = cb.getAttribute("data-link-file-task");
          if (cb.checked) {
            Store.linkFileToTask(taskId, file.id);
          } else {
            Store.unlinkFileFromTask(taskId, file.id);
          }
        };
      });
      body.querySelector("#fl-done-btn").onclick = () => {
        Store.closeModal();
        if (ctx && typeof ctx.rerender === "function") ctx.rerender();
      };
    });
  }

  function openPreviewModal(file, ctx) {
    const { Store, Auth } = Deskora;
    const user = Auth.getCurrentUser();
    const { escapeHtml, formatBytes, formatRelativeTime } = Store;

    const editable = Store.canEditItem(user, file);
    const isImg = file.mimeType && file.mimeType.startsWith("image/");
    const isMd = !file.isDataUrl && isMarkdownFile(file);
    const isCsv = !file.isDataUrl && isCsvFile(file);
    const isJson = !file.isDataUrl && isJsonFile(file);
    const isPdf = file.isDataUrl && isPdfFile(file);
    const isAudio = file.isDataUrl && file.mimeType && file.mimeType.startsWith("audio/");
    const isVideo = file.isDataUrl && file.mimeType && file.mimeType.startsWith("video/");

    let viewMode = isMd || isCsv ? "rich" : "raw"; // "rich" | "raw"

    function renderBody(bodyEl) {
      const linkedTasks = Store.getTasksForFile(file.id, user);
      let contentHtml = "";

      if (isImg) {
        contentHtml = `
          <div style="text-align:center; background:var(--bg-subtle); padding:14px; border-radius:var(--radius-sm);">
            <img id="preview-img-el" src="${escapeHtml(file.content)}" alt="${escapeHtml(file.name)}" style="max-width:100%; max-height:56vh; border-radius:var(--radius-sm);" />
            <div id="preview-img-dims" class="text-muted" style="font-size:11.5px; margin-top:6px;"></div>
          </div>
        `;
      } else if (isPdf) {
        contentHtml = `
          <iframe src="${escapeHtml(file.content)}" title="${escapeHtml(file.name)}" style="width:100%; height:56vh; border:1px solid var(--border); border-radius:var(--radius-sm); background:#fff;"></iframe>
        `;
      } else if (isAudio) {
        contentHtml = `
          <div style="padding:24px; text-align:center; background:var(--bg-subtle); border-radius:var(--radius-sm);">
            <audio controls src="${escapeHtml(file.content)}" style="width:100%; max-width:460px;"></audio>
          </div>
        `;
      } else if (isVideo) {
        contentHtml = `
          <div style="text-align:center; background:#000; border-radius:var(--radius-sm); overflow:hidden;">
            <video controls src="${escapeHtml(file.content)}" style="max-width:100%; max-height:56vh;"></video>
          </div>
        `;
      } else if (!file.isDataUrl) {
        if (isMd && viewMode === "rich" && Deskora.Views.Notes && Deskora.Views.Notes.renderMarkdown) {
          contentHtml = `
            <div class="note-preview full" style="border:1px solid var(--border); border-radius:var(--radius-sm); max-height:54vh; overflow-y:auto;">
              ${Deskora.Views.Notes.renderMarkdown(file.content)}
            </div>
          `;
        } else if (isCsv && viewMode === "rich") {
          contentHtml = renderCsvTable(file.content);
        } else {
          let displayText = file.content || "";
          if (isJson) {
            try {
              displayText = JSON.stringify(JSON.parse(displayText), null, 2);
            } catch (e) {
              // Keep raw text if invalid JSON
            }
          }
          contentHtml = `<pre class="file-preview-pre">${escapeHtml(displayText)}</pre>`;
        }
      } else {
        contentHtml = `
          <div class="empty-state">
            Binary file (${escapeHtml(file.mimeType || "unknown")}, ${escapeHtml(formatBytes(file.size))}).
            <br />Use <strong>Download</strong> to open locally.
          </div>
        `;
      }

      bodyEl.innerHTML = `
        <div class="file-preview-meta">
          <div class="toolbar-group">
            <span class="badge badge-subtle">${escapeHtml(file.folder)}</span>
            <span class="badge badge-accent">${escapeHtml(getFileTypeLabel(file))}</span>
            ${file.scope === "shared" ? `<span class="badge badge-info">Shared</span>` : ""}
            <span class="text-muted" style="font-size:12px;">${escapeHtml(formatBytes(file.size))} · Updated ${escapeHtml(formatRelativeTime(file.updatedAt))}</span>
          </div>
          ${
            isMd || isCsv
              ? `<div class="segmented">
                  <button type="button" class="${viewMode === "rich" ? "active" : ""}" data-preview-mode="rich">${isCsv ? "Table" : "Rendered"}</button>
                  <button type="button" class="${viewMode === "raw" ? "active" : ""}" data-preview-mode="raw">Raw</button>
                </div>`
              : ""
          }
        </div>

        ${
          file.tags && file.tags.length > 0
            ? `<div class="toolbar-group" style="margin-bottom:10px;">
                ${file.tags.map((t) => `<span class="badge badge-subtle">#${escapeHtml(t)}</span>`).join("")}
              </div>`
            : ""
        }

        ${contentHtml}

        ${
          linkedTasks.length > 0
            ? `<div class="toolbar-group" style="margin-top:12px;">
                <span class="text-muted" style="font-size:12px; font-weight:600;">Attached to Tasks:</span>
                ${linkedTasks
                  .map(
                    (t) =>
                      `<button type="button" class="attachment-chip" data-fp-task="${escapeHtml(t.id)}">${t.status === "done" ? "☑" : "☐"} ${escapeHtml(t.title)}</button>`
                  )
                  .join("")}
              </div>`
            : ""
        }

        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-top:14px;">
          <div class="toolbar-group">
            <button type="button" class="btn btn-sm" id="fp-link-task">Link to Task</button>
            ${editable ? `<button type="button" class="btn btn-sm" id="fp-edit-file">${!file.isDataUrl ? "Edit / Organize" : "Organize"}</button>` : ""}
          </div>
          <div class="toolbar-group">
            <button type="button" class="btn btn-sm btn-primary" id="fp-download">Download</button>
          </div>
        </div>
      `;

      const imgEl = bodyEl.querySelector("#preview-img-el");
      const dimsEl = bodyEl.querySelector("#preview-img-dims");
      if (imgEl && dimsEl) {
        const updateDims = () => {
          if (imgEl.naturalWidth) {
            dimsEl.textContent = `${imgEl.naturalWidth} × ${imgEl.naturalHeight} px`;
          }
        };
        if (imgEl.complete) updateDims();
        else imgEl.onload = updateDims;
      }

      bodyEl.querySelectorAll("[data-preview-mode]").forEach((btn) => {
        btn.onclick = () => {
          viewMode = btn.getAttribute("data-preview-mode");
          renderBody(bodyEl);
        };
      });

      bodyEl.querySelectorAll("[data-fp-task]").forEach((btn) => {
        btn.onclick = () => {
          const tid = btn.getAttribute("data-fp-task");
          if (Deskora.Views.Tasks && Deskora.Views.Tasks.openTaskModal) {
            Deskora.Views.Tasks.openTaskModal(tid, ctx);
          }
        };
      });

      bodyEl.querySelector("#fp-link-task").onclick = () => openLinkTasksModal(file, ctx);
      const editBtn = bodyEl.querySelector("#fp-edit-file");
      if (editBtn) editBtn.onclick = () => openEditFileModal(file, ctx);
      bodyEl.querySelector("#fp-download").onclick = () => downloadFile(file);
    }

    Store.openModal(file.name, `<div></div>`, renderBody, { wide: true });
  }

  function downloadFile(file) {
    const a = document.createElement("a");
    if (file.isDataUrl) {
      a.href = file.content;
    } else {
      const blob = new Blob([file.content || ""], { type: file.mimeType || "text/plain;charset=utf-8" });
      a.href = URL.createObjectURL(blob);
    }
    a.download = file.name;
    a.click();
  }

  function render(container, ctx) {
    const { Store, Auth } = Deskora;
    const state = Store.getState();
    const user = Auth.getCurrentUser();
    const canShare = Store.canCreateShared(user);
    const { escapeHtml, formatBytes, formatRelativeTime } = Store;

    const visible = state.files.filter((f) => Store.canSeeItem(user, f));

    // Folder & tag counts
    const folderCounts = new Map();
    visible.forEach((f) => {
      const folder = f.folder || "Documents";
      folderCounts.set(folder, (folderCounts.get(folder) || 0) + 1);
    });
    const folders = ["All", ...Array.from(folderCounts.keys())];
    const allFolderChoices = getFolderOptions(visible);

    const tagCounts = new Map();
    visible.forEach((f) => {
      (f.tags || []).forEach((t) => {
        tagCounts.set(t, (tagCounts.get(t) || 0) + 1);
      });
    });
    const allTags = ["All", ...Array.from(tagCounts.keys()).sort((a, b) => a.localeCompare(b))];

    const filtered = visible
      .filter((f) => {
        if (uiState.pinnedOnly && !f.pinned) return false;
        if (uiState.folder !== "All" && f.folder !== uiState.folder) return false;
        if (uiState.tag !== "All" && !(f.tags || []).includes(uiState.tag)) return false;
        if (uiState.search) {
          const q = uiState.search.toLowerCase().trim();
          const cleanQ = q.replace(/^#/, "");
          const textSnippet = !f.isDataUrl ? String(f.content || "").slice(0, 2000) : "";
          const hay = `${f.name} ${f.folder} ${(f.tags || []).join(" ")} ${textSnippet}`.toLowerCase();
          if (!hay.includes(q) && !hay.includes(cleanQ)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (uiState.sort === "name") return a.name.localeCompare(b.name);
        if (uiState.sort === "size_desc") return (b.size || 0) - (a.size || 0);
        if (uiState.sort === "size_asc") return (a.size || 0) - (b.size || 0);
        return Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.updatedAt.localeCompare(a.updatedAt);
      });

    const storage = Store.getStorageUsage();
    const hasActiveFilter =
      uiState.search !== "" || uiState.folder !== "All" || uiState.tag !== "All" || uiState.pinnedOnly;

    container.innerHTML = `
      <div class="files-dropzone" id="files-dropzone">
        <div style="font-weight:600; margin-bottom:4px;">Drop local files here or browse from your computer</div>
        <div class="text-muted" style="font-size:12px; margin-bottom:10px;">Supports documents, Markdown, CSV, JSON, code, PDF, audio/video, and images (up to 512 KB each)</div>
        <input id="file-upload-input" type="file" multiple class="hidden" />

        <div class="files-upload-opts">
          <select id="upload-folder-sel" style="width:165px; padding:4px 8px; font-size:12px;" title="Target folder for uploads">
            <option value="auto" ${uiState.uploadFolder === "auto" ? "selected" : ""}>Folder: Auto-detect</option>
            ${allFolderChoices
              .map((f) => `<option value="${escapeHtml(f)}" ${uiState.uploadFolder === f ? "selected" : ""}>Folder: ${escapeHtml(f)}</option>`)
              .join("")}
          </select>
          ${
            canShare
              ? `<select id="upload-scope-sel" style="width:125px; padding:4px 8px; font-size:12px;" title="Visibility scope for uploads">
                  <option value="personal" ${uiState.uploadScope === "personal" ? "selected" : ""}>Personal</option>
                  <option value="shared" ${uiState.uploadScope === "shared" ? "selected" : ""}>Shared Team</option>
                </select>`
              : ""
          }
          <input id="upload-tags-inp" type="text" value="${escapeHtml(uiState.uploadTags)}" placeholder="Tags on upload (e.g. spec, v1)" style="width:190px; padding:4px 8px; font-size:12px;" />
          <button type="button" class="btn btn-sm" id="file-browse-btn">Choose Files</button>
          <button type="button" class="btn btn-sm btn-primary" id="file-new-text-btn">+ Create Text File</button>
        </div>

        <div class="vault-storage-bar">
          <div class="vault-storage-track">
            <div class="vault-storage-fill ${storage.percent > 80 ? "warn" : ""}" style="width:${storage.percent}%;"></div>
          </div>
          <span class="text-muted" style="font-size:11px;">Vault storage: ${escapeHtml(formatBytes(storage.usedBytes))} / ${escapeHtml(formatBytes(storage.maxBytes))} (${storage.percent}%)</span>
        </div>
      </div>

      <div class="toolbar">
        <div class="toolbar-group">
          <input id="files-search" type="search" style="width:210px;" placeholder="Search name, #tag, content..." value="${escapeHtml(uiState.search)}" />
          <select id="files-folder-filter" style="width:165px;">
            ${folders
              .map((f) => {
                const cnt = f === "All" ? visible.length : folderCounts.get(f) || 0;
                return `<option value="${escapeHtml(f)}" ${uiState.folder === f ? "selected" : ""}>${f === "All" ? "All Folders" : escapeHtml(f)} (${cnt})</option>`;
              })
              .join("")}
          </select>
          <select id="files-tag-filter" style="width:140px;">
            ${allTags
              .map((t) => {
                const cnt = t === "All" ? visible.length : tagCounts.get(t) || 0;
                return `<option value="${escapeHtml(t)}" ${uiState.tag === t ? "selected" : ""}>${t === "All" ? "All Tags" : "#" + escapeHtml(t) + " (" + cnt + ")"}</option>`;
              })
              .join("")}
          </select>
          <button type="button" class="btn btn-sm ${uiState.pinnedOnly ? "btn-primary" : ""}" id="files-pinned-filter">
            ★ Starred (${visible.filter((f) => f.pinned).length})
          </button>
        </div>
        <div class="toolbar-group">
          <select id="files-sort-select" style="width:145px;">
            <option value="recent" ${uiState.sort === "recent" ? "selected" : ""}>Starred &amp; Newest</option>
            <option value="name" ${uiState.sort === "name" ? "selected" : ""}>Name (A–Z)</option>
            <option value="size_desc" ${uiState.sort === "size_desc" ? "selected" : ""}>Largest First</option>
            <option value="size_asc" ${uiState.sort === "size_asc" ? "selected" : ""}>Smallest First</option>
          </select>
          <div class="segmented">
            <button type="button" class="${uiState.viewMode === "grid" ? "active" : ""}" data-vault-view="grid">Grid</button>
            <button type="button" class="${uiState.viewMode === "list" ? "active" : ""}" data-vault-view="list">List</button>
          </div>
          <span class="text-muted" style="font-size:12px;">
            ${filtered.length}/${visible.length}
            ${hasActiveFilter ? `· <button type="button" class="btn-link" id="files-clear-filters">Reset</button>` : ""}
          </span>
        </div>
      </div>

      ${
        filtered.length === 0
          ? `<div class="empty-state">No files match your current filters.</div>`
          : uiState.viewMode === "list"
          ? `<div class="card" style="padding:0; overflow:hidden;">
              <div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>File</th>
                      <th>Folder</th>
                      <th>Tags</th>
                      <th>Tasks</th>
                      <th>Size</th>
                      <th>Updated</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${filtered
                      .map((f) => {
                        const editable = Store.canEditItem(user, f);
                        const deletable = Store.canDeleteItem(user, f);
                        const linkedTasks = Store.getTasksForFile(f.id, user);
                        return `
                          <tr>
                            <td>
                              <div style="display:flex; align-items:center; gap:8px;">
                                ${
                                  editable
                                    ? `<button type="button" class="note-pin-mini ${f.pinned ? "pinned" : ""}" data-file-pin="${escapeHtml(f.id)}" title="${f.pinned ? "Unstar" : "Star file"}">${f.pinned ? "★" : "☆"}</button>`
                                    : ""
                                }
                                <span class="badge badge-accent">${escapeHtml(getFileTypeLabel(f))}</span>
                                <button type="button" class="btn-link" style="font-weight:600;" data-file-preview="${escapeHtml(f.id)}">${escapeHtml(f.name)}</button>
                                ${f.scope === "shared" ? `<span class="badge badge-info">Shared</span>` : ""}
                              </div>
                            </td>
                            <td><span class="badge badge-subtle">${escapeHtml(f.folder)}</span></td>
                            <td>
                              <div class="toolbar-group" style="gap:4px;">
                                ${(f.tags || []).map((t) => `<span class="badge badge-subtle">#${escapeHtml(t)}</span>`).join("")}
                              </div>
                            </td>
                            <td>
                              ${
                                linkedTasks.length > 0
                                  ? `<span class="badge badge-accent">🔗 ${linkedTasks.length}</span>`
                                  : `<span class="text-muted" style="font-size:12px;">—</span>`
                              }
                            </td>
                            <td class="text-muted">${escapeHtml(formatBytes(f.size))}</td>
                            <td class="text-muted">${escapeHtml(formatRelativeTime(f.updatedAt))}</td>
                            <td>
                              <div class="toolbar-group">
                                <button type="button" class="btn btn-xs" data-file-preview="${escapeHtml(f.id)}">Preview</button>
                                <button type="button" class="btn btn-xs" data-file-link="${escapeHtml(f.id)}">Link</button>
                                ${editable ? `<button type="button" class="btn btn-xs" data-file-edit="${escapeHtml(f.id)}">Organize</button>` : ""}
                                <button type="button" class="btn btn-xs" data-file-dl="${escapeHtml(f.id)}">DL</button>
                                ${deletable ? `<button type="button" class="btn btn-xs btn-ghost text-danger" data-file-del="${escapeHtml(f.id)}">×</button>` : ""}
                              </div>
                            </td>
                          </tr>
                        `;
                      })
                      .join("")}
                  </tbody>
                </table>
              </div>
            </div>`
          : `<div class="files-grid">
              ${filtered
                .map((f) => {
                  const editable = Store.canEditItem(user, f);
                  const deletable = Store.canDeleteItem(user, f);
                  const isImg = f.mimeType && f.mimeType.startsWith("image/");
                  const linkedTasks = Store.getTasksForFile(f.id, user);
                  return `
                    <div class="file-card">
                      <div>
                        <div class="file-thumb" data-file-preview="${escapeHtml(f.id)}" style="cursor:pointer;" title="Click to preview">
                          ${
                            isImg
                              ? `<img src="${escapeHtml(f.content)}" alt="${escapeHtml(f.name)}" />`
                              : !f.isDataUrl
                              ? `<div style="width:100%; height:100%; overflow:hidden; white-space:pre-wrap; text-align:left;">${escapeHtml((f.content || "").slice(0, 140))}</div>`
                              : `<span class="badge badge-accent">${escapeHtml(getFileTypeLabel(f))}</span>`
                          }
                        </div>
                        <div style="display:flex; align-items:flex-start; justify-content:space-between; gap:6px; margin-top:10px;">
                          <div style="font-weight:600; font-size:13.5px; word-break:break-word;">${escapeHtml(f.name)}</div>
                          ${
                            editable
                              ? `<button type="button" class="note-pin-mini ${f.pinned ? "pinned" : ""}" data-file-pin="${escapeHtml(f.id)}" title="${f.pinned ? "Unstar" : "Star file"}">${f.pinned ? "★" : "☆"}</button>`
                              : ""
                          }
                        </div>
                        <div class="task-meta">
                          <span class="badge badge-subtle">${escapeHtml(f.folder)}</span>
                          <span class="badge badge-accent">${escapeHtml(getFileTypeLabel(f))}</span>
                          ${f.scope === "shared" ? `<span class="badge badge-info">Shared</span>` : ""}
                          <span>${escapeHtml(formatBytes(f.size))}</span>
                          <span>${escapeHtml(formatRelativeTime(f.updatedAt))}</span>
                        </div>
                        ${
                          (f.tags && f.tags.length > 0) || linkedTasks.length > 0
                            ? `<div class="task-meta" style="margin-top:6px;">
                                ${(f.tags || []).slice(0, 3).map((t) => `<span class="badge badge-subtle">#${escapeHtml(t)}</span>`).join("")}
                                ${linkedTasks.length > 0 ? `<span class="badge badge-accent">🔗 ${linkedTasks.length} task${linkedTasks.length === 1 ? "" : "s"}</span>` : ""}
                              </div>`
                            : ""
                        }
                      </div>
                      <div class="toolbar-group" style="justify-content:space-between; border-top:1px solid var(--border); padding-top:8px;">
                        <div class="toolbar-group" style="gap:4px;">
                          <button type="button" class="btn btn-xs" data-file-preview="${escapeHtml(f.id)}">Preview</button>
                          <button type="button" class="btn btn-xs" data-file-link="${escapeHtml(f.id)}">Link</button>
                          ${editable ? `<button type="button" class="btn btn-xs" data-file-edit="${escapeHtml(f.id)}">Edit</button>` : ""}
                          <button type="button" class="btn btn-xs" data-file-dl="${escapeHtml(f.id)}" title="Download">↓</button>
                        </div>
                        ${deletable ? `<button type="button" class="btn btn-xs btn-ghost text-danger" data-file-del="${escapeHtml(f.id)}" title="Delete">×</button>` : ""}
                      </div>
                    </div>
                  `;
                })
                .join("")}
            </div>`
      }
    `;

    const dropzone = container.querySelector("#files-dropzone");
    const fileInput = container.querySelector("#file-upload-input");

    container.querySelector("#upload-folder-sel").onchange = (e) => {
      uiState.uploadFolder = e.target.value;
    };
    const uploadScopeSel = container.querySelector("#upload-scope-sel");
    if (uploadScopeSel) {
      uploadScopeSel.onchange = (e) => {
        uiState.uploadScope = e.target.value;
      };
    }
    container.querySelector("#upload-tags-inp").oninput = (e) => {
      uiState.uploadTags = e.target.value;
    };

    container.querySelector("#file-browse-btn").onclick = () => fileInput.click();
    container.querySelector("#file-new-text-btn").onclick = () => openNewFileModal(ctx);

    fileInput.onchange = (e) => handleUploadedFiles(e.target.files, ctx);
    dropzone.ondragover = (e) => {
      e.preventDefault();
      dropzone.classList.add("dragover");
    };
    dropzone.ondragleave = () => dropzone.classList.remove("dragover");
    dropzone.ondrop = (e) => {
      e.preventDefault();
      dropzone.classList.remove("dragover");
      handleUploadedFiles(e.dataTransfer.files, ctx);
    };

    container.querySelector("#files-search").oninput = (e) => {
      uiState.search = e.target.value;
      render(container, ctx);
      const s = container.querySelector("#files-search");
      if (s) {
        s.focus();
        s.setSelectionRange(s.value.length, s.value.length);
      }
    };
    container.querySelector("#files-folder-filter").onchange = (e) => {
      uiState.folder = e.target.value;
      render(container, ctx);
    };
    container.querySelector("#files-tag-filter").onchange = (e) => {
      uiState.tag = e.target.value;
      render(container, ctx);
    };
    container.querySelector("#files-pinned-filter").onclick = () => {
      uiState.pinnedOnly = !uiState.pinnedOnly;
      render(container, ctx);
    };
    container.querySelector("#files-sort-select").onchange = (e) => {
      uiState.sort = e.target.value;
      render(container, ctx);
    };
    container.querySelectorAll("[data-vault-view]").forEach((btn) => {
      btn.onclick = () => {
        uiState.viewMode = btn.getAttribute("data-vault-view");
        render(container, ctx);
      };
    });
    const clearBtn = container.querySelector("#files-clear-filters");
    if (clearBtn) {
      clearBtn.onclick = () => {
        uiState.search = "";
        uiState.folder = "All";
        uiState.tag = "All";
        uiState.pinnedOnly = false;
        render(container, ctx);
      };
    }

    container.querySelectorAll("[data-file-pin]").forEach((btn) => {
      btn.onclick = () => {
        const f = state.files.find((item) => item.id === btn.getAttribute("data-file-pin"));
        if (!f || !Store.canEditItem(user, f)) return;
        f.pinned = !f.pinned;
        f.updatedAt = new Date().toISOString();
        Store.saveState();
        render(container, ctx);
      };
    });

    container.querySelectorAll("[data-file-preview]").forEach((btn) => {
      btn.onclick = () => {
        const f = state.files.find((item) => item.id === btn.getAttribute("data-file-preview"));
        if (f) openPreviewModal(f, ctx);
      };
    });
    container.querySelectorAll("[data-file-link]").forEach((btn) => {
      btn.onclick = () => {
        const f = state.files.find((item) => item.id === btn.getAttribute("data-file-link"));
        if (f) openLinkTasksModal(f, ctx);
      };
    });
    container.querySelectorAll("[data-file-edit]").forEach((btn) => {
      btn.onclick = () => {
        const f = state.files.find((item) => item.id === btn.getAttribute("data-file-edit"));
        if (f) openEditFileModal(f, ctx);
      };
    });
    container.querySelectorAll("[data-file-dl]").forEach((btn) => {
      btn.onclick = () => {
        const f = state.files.find((item) => item.id === btn.getAttribute("data-file-dl"));
        if (f) downloadFile(f);
      };
    });
    container.querySelectorAll("[data-file-del]").forEach((btn) => {
      btn.onclick = () => {
        const id = btn.getAttribute("data-file-del");
        const idx = state.files.findIndex((item) => item.id === id);
        if (idx === -1) return;
        if (!Store.canDeleteItem(user, state.files[idx])) return;
        const removed = state.files.splice(idx, 1)[0];
        Store.cleanupDeletedFileLinks(removed.id);
        Store.logAudit("FILE_DELETED", removed.name);
        Store.saveState();
        Store.showToast(`Removed "${removed.name}"`, "info");
        ctx.rerender();
      };
    });
  }

  Deskora.Views = Deskora.Views || {};
  Deskora.Views.Files = {
    title: "File Vault",
    subtitle: "Upload, preview, organize & attach files to tasks",
    render,
    uploadFilesToVault,
    openPreviewModal,
    downloadFile,
    getTopbarActions: (ctx) => [
      { label: "+ New Text File", variant: "btn-primary", onClick: () => openNewFileModal(ctx) },
    ],
  };
})(window);
