/* ==========================================================================
   Deskora v0 — Local File Vault View
   ========================================================================== */

(function (global) {
  "use strict";

  const Deskora = (global.Deskora = global.Deskora || {});

  const MAX_FILE_BYTES = 512 * 1024; // 512 KB per file for safe localStorage persistence

  const uiState = {
    folder: "All",
    search: "",
  };

  function openNewFileModal(ctx) {
    const { Store, Auth } = Deskora;
    const state = Store.getState();
    const user = Auth.getCurrentUser();
    const canShare = Store.canCreateShared(user);

    const html = `
      <form id="new-file-form">
        <div class="form-row">
          <div class="form-group">
            <label for="nf-name">File Name</label>
            <input id="nf-name" type="text" required placeholder="snippet.txt" />
          </div>
          <div class="form-group">
            <label for="nf-folder">Folder</label>
            <select id="nf-folder">
              <option value="Documents">Documents</option>
              <option value="Code & Snippets">Code &amp; Snippets</option>
              <option value="Shared Resources">Shared Resources</option>
            </select>
          </div>
        </div>
        <div class="form-group">
          <label for="nf-scope">Visibility Scope</label>
          <select id="nf-scope" ${canShare ? "" : "disabled"}>
            <option value="personal">Personal</option>
            <option value="shared">Shared Team</option>
          </select>
        </div>
        <div class="form-group">
          <label for="nf-content">Content</label>
          <textarea id="nf-content" rows="7" placeholder="Paste code, markdown, JSON, or plain text..."></textarea>
        </div>
        <div style="display:flex; justify-content:flex-end; gap:8px;">
          <button type="button" class="btn" id="nf-cancel">Cancel</button>
          <button type="submit" class="btn btn-primary">Save to Vault</button>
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
        const mimeMap = { md: "text/markdown", json: "application/json", csv: "text/csv", js: "text/javascript", html: "text/html" };

        state.files.unshift({
          id: Store.uid("fil"),
          name,
          folder: body.querySelector("#nf-folder").value,
          mimeType: mimeMap[ext] || "text/plain",
          size: new Blob([content]).size,
          isDataUrl: false,
          content,
          tags: [],
          scope: canShare ? body.querySelector("#nf-scope").value : "personal",
          ownerId: user.id,
          createdAt: now,
          updatedAt: now,
        });
        Store.logAudit("FILE_CREATED", name);
        Store.saveState();
        Store.closeModal();
        Store.showToast(`Saved "${name}" to File Vault`, "success");
        ctx.rerender();
      };
    });
  }

  function handleUploadedFiles(fileList, ctx) {
    const { Store, Auth } = Deskora;
    const state = Store.getState();
    const user = Auth.getCurrentUser();
    const files = Array.from(fileList || []);
    if (!files.length) return;

    files.forEach((file) => {
      if (file.size > MAX_FILE_BYTES) {
        Store.showToast(`"${file.name}" exceeds 512 KB localStorage limit.`, "warning");
        return;
      }
      const isImage = file.type.startsWith("image/");
      const reader = new FileReader();
      reader.onload = () => {
        const now = new Date().toISOString();
        state.files.unshift({
          id: Store.uid("fil"),
          name: file.name,
          folder: isImage ? "Images" : "Documents",
          mimeType: file.type || "application/octet-stream",
          size: file.size,
          isDataUrl: isImage || !isTextMime(file.type, file.name),
          content: reader.result,
          tags: ["uploaded"],
          scope: "personal",
          ownerId: user.id,
          createdAt: now,
          updatedAt: now,
        });
        Store.logAudit("FILE_UPLOADED", file.name);
        if (Store.saveState()) {
          Store.showToast(`Uploaded "${file.name}"`, "success");
        }
        ctx.rerender();
      };
      if (isImage || !isTextMime(file.type, file.name)) {
        reader.readAsDataURL(file);
      } else {
        reader.readAsText(file);
      }
    });
  }

  function isTextMime(mime, name) {
    if (mime && (mime.startsWith("text/") || mime === "application/json")) return true;
    return /\.(txt|md|json|csv|js|ts|css|html|xml|yml|yaml|py|log)$/i.test(name || "");
  }

  function openPreviewModal(file) {
    const { Store } = Deskora;
    const { escapeHtml, formatBytes } = Store;
    let bodyHtml = "";

    if (file.mimeType && file.mimeType.startsWith("image/")) {
      bodyHtml = `<div style="text-align:center;"><img src="${escapeHtml(file.content)}" alt="${escapeHtml(file.name)}" style="max-width:100%; max-height:60vh; border-radius:var(--radius-sm);" /></div>`;
    } else if (!file.isDataUrl) {
      bodyHtml = `<pre style="background:var(--bg-subtle); padding:12px; border-radius:var(--radius-sm); overflow:auto; max-height:60vh; font-size:12.5px;">${escapeHtml(file.content)}</pre>`;
    } else {
      bodyHtml = `<div class="empty-state">Binary file (${escapeHtml(file.mimeType)}, ${escapeHtml(formatBytes(file.size))}). Use Download to open locally.</div>`;
    }

    Store.openModal(file.name, bodyHtml);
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
    const { escapeHtml, formatBytes, formatRelativeTime } = Store;

    const visible = state.files.filter((f) => Store.canSeeItem(user, f));
    const folders = ["All", ...Array.from(new Set(visible.map((f) => f.folder || "Documents")))];

    const filtered = visible.filter((f) => {
      if (uiState.folder !== "All" && f.folder !== uiState.folder) return false;
      if (uiState.search && !f.name.toLowerCase().includes(uiState.search.toLowerCase())) return false;
      return true;
    });

    container.innerHTML = `
      <div class="files-dropzone" id="files-dropzone">
        <div style="font-weight:600; margin-bottom:4px;">Drop local files here or browse from your computer</div>
        <div class="text-muted" style="font-size:12px; margin-bottom:10px;">Supports text, markdown, JSON, CSV, and images (up to 512 KB each in localStorage)</div>
        <input id="file-upload-input" type="file" multiple class="hidden" />
        <div class="toolbar-group" style="justify-content:center;">
          <button type="button" class="btn btn-sm" id="file-browse-btn">Choose Files</button>
          <button type="button" class="btn btn-sm btn-primary" id="file-new-text-btn">+ Create Text File</button>
        </div>
      </div>

      <div class="toolbar">
        <div class="toolbar-group">
          <input id="files-search" type="search" style="width:220px;" placeholder="Search files..." value="${escapeHtml(uiState.search)}" />
          <select id="files-folder-filter" style="width:160px;">
            ${folders.map((f) => `<option value="${escapeHtml(f)}" ${uiState.folder === f ? "selected" : ""}>Folder: ${escapeHtml(f)}</option>`).join("")}
          </select>
        </div>
        <span class="text-muted" style="font-size:12.5px;">${filtered.length} file(s) in vault</span>
      </div>

      ${
        filtered.length === 0
          ? `<div class="empty-state">No files found in this folder.</div>`
          : `<div class="files-grid">
              ${filtered
                .map((f) => {
                  const deletable = Store.canDeleteItem(user, f);
                  const isImg = f.mimeType && f.mimeType.startsWith("image/");
                  return `
                    <div class="file-card">
                      <div>
                        <div class="file-thumb">
                          ${
                            isImg
                              ? `<img src="${escapeHtml(f.content)}" alt="${escapeHtml(f.name)}" />`
                              : !f.isDataUrl
                              ? `<div style="width:100%; height:100%; overflow:hidden; white-space:pre-wrap; text-align:left;">${escapeHtml((f.content || "").slice(0, 140))}</div>`
                              : `<span>${escapeHtml(f.mimeType || "FILE")}</span>`
                          }
                        </div>
                        <div style="font-weight:600; font-size:13.5px; margin-top:10px; word-break:break-word;">${escapeHtml(f.name)}</div>
                        <div class="task-meta">
                          <span class="badge badge-subtle">${escapeHtml(f.folder)}</span>
                          ${f.scope === "shared" ? `<span class="badge badge-info">Shared</span>` : ""}
                          <span>${escapeHtml(formatBytes(f.size))}</span>
                          <span>${escapeHtml(formatRelativeTime(f.updatedAt))}</span>
                        </div>
                      </div>
                      <div class="toolbar-group" style="justify-content:space-between; border-top:1px solid var(--border); padding-top:8px;">
                        <div class="toolbar-group">
                          <button type="button" class="btn btn-xs" data-file-preview="${escapeHtml(f.id)}">Preview</button>
                          <button type="button" class="btn btn-xs" data-file-dl="${escapeHtml(f.id)}">Download</button>
                        </div>
                        ${deletable ? `<button type="button" class="btn btn-xs btn-ghost text-danger" data-file-del="${escapeHtml(f.id)}">Delete</button>` : ""}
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

    container.querySelectorAll("[data-file-preview]").forEach((btn) => {
      btn.onclick = () => {
        const f = state.files.find((item) => item.id === btn.getAttribute("data-file-preview"));
        if (f) openPreviewModal(f);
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
    subtitle: "Local documents, snippets & uploads",
    render,
    getTopbarActions: (ctx) => [
      { label: "+ New Text File", variant: "btn-primary", onClick: () => openNewFileModal(ctx) },
    ],
  };
})(window);
