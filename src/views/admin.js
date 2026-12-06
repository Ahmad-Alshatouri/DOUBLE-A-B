/* ==========================================================================
   Deskora v0 — Admin & Team Access Control View
   ========================================================================== */

(function (global) {
  "use strict";

  const Deskora = (global.Deskora = global.Deskora || {});

  function openCreateUserModal(ctx) {
    const { Store, Auth } = Deskora;
    if (!Auth.hasRole("admin")) return;

    const html = `
      <form id="admin-create-user-form">
        <div class="form-group">
          <label for="cu-name">Full Name</label>
          <input id="cu-name" type="text" required placeholder="Taylor Morgan" />
        </div>
        <div class="form-group">
          <label for="cu-email">Email</label>
          <input id="cu-email" type="email" required placeholder="taylor@deskora.app" />
        </div>
        <div class="form-row">
          <div class="form-group">
            <label for="cu-password">Temporary Password</label>
            <input id="cu-password" type="password" required minlength="4" value="deskora123" />
          </div>
          <div class="form-group">
            <label for="cu-role">Role</label>
            <select id="cu-role">
              <option value="user">User</option>
              <option value="staff">Staff</option>
              <option value="admin">Admin</option>
            </select>
          </div>
        </div>
        <div id="cu-err" class="form-error hidden"></div>
        <div style="display:flex; justify-content:flex-end; gap:8px;">
          <button type="button" class="btn" id="cu-cancel">Cancel</button>
          <button type="submit" class="btn btn-primary">Create User</button>
        </div>
      </form>
    `;

    Store.openModal("Add Workspace User", html, (body) => {
      body.querySelector("#cu-cancel").onclick = Store.closeModal;
      body.querySelector("#admin-create-user-form").onsubmit = (e) => {
        e.preventDefault();
        const state = Store.getState();
        const name = body.querySelector("#cu-name").value.trim();
        const email = body.querySelector("#cu-email").value.trim().toLowerCase();
        const password = body.querySelector("#cu-password").value;
        const role = body.querySelector("#cu-role").value;
        const errEl = body.querySelector("#cu-err");

        if (state.users.some((u) => u.email.toLowerCase() === email)) {
          errEl.textContent = "Email already exists.";
          errEl.classList.remove("hidden");
          return;
        }

        state.users.push({
          id: Store.uid("usr"),
          name,
          email,
          passwordHash: Store.hashPassword(password),
          role,
          title: Auth.ROLE_INFO[role].label,
          active: true,
          createdAt: new Date().toISOString(),
        });
        Store.logAudit("USER_CREATED_BY_ADMIN", `${email} (${role})`);
        Store.saveState();
        Store.closeModal();
        Store.showToast(`Added ${name} (${role})`, "success");
        ctx.rerender();
      };
    });
  }

  function render(container, ctx) {
    const { Store, Auth } = Deskora;
    const state = Store.getState();
    const currentUser = Auth.getCurrentUser();
    const { escapeHtml, formatRelativeTime } = Store;

    if (!Auth.hasRole(["admin", "staff"])) {
      container.innerHTML = `
        <div class="card empty-state">
          <h3 style="margin-top:0;">Access Restricted</h3>
          <p>Only <strong>Admin</strong> and <strong>Staff</strong> roles can view Workspace &amp; User Management.</p>
          <button type="button" class="btn btn-primary btn-sm" id="back-to-dash">Return to Dashboard</button>
        </div>
      `;
      container.querySelector("#back-to-dash").onclick = () => ctx.navigate("dashboard");
      return;
    }

    const isAdmin = currentUser.role === "admin";

    container.innerHTML = `
      <div class="card" style="margin-bottom:16px;">
        <div class="card-header">
          <div>
            <h3 class="card-title">User Accounts &amp; Role Matrix</h3>
            <div class="text-muted" style="font-size:12px;">
              ${isAdmin ? "Admin controls enabled: add users, change roles, or toggle access." : "Staff view: read-only team directory."}
            </div>
          </div>
          ${isAdmin ? `<button type="button" class="btn btn-primary btn-sm" id="adm-add-user">+ Add User</button>` : ""}
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Status</th>
                <th>Created</th>
                ${isAdmin ? "<th>Actions</th>" : ""}
              </tr>
            </thead>
            <tbody>
              ${state.users
                .map((u) => {
                  const info = Auth.ROLE_INFO[u.role] || Auth.ROLE_INFO.user;
                  const isSelf = u.id === currentUser.id;
                  return `
                    <tr>
                      <td><strong>${escapeHtml(u.name)}</strong> ${isSelf ? `<span class="badge badge-subtle">You</span>` : ""}</td>
                      <td>${escapeHtml(u.email)}</td>
                      <td>
                        ${
                          isAdmin && !isSelf
                            ? `<select data-role-select="${escapeHtml(u.id)}" style="width:110px; padding:4px 8px;">
                                <option value="admin" ${u.role === "admin" ? "selected" : ""}>Admin</option>
                                <option value="staff" ${u.role === "staff" ? "selected" : ""}>Staff</option>
                                <option value="user" ${u.role === "user" ? "selected" : ""}>User</option>
                              </select>`
                            : `<span class="badge ${info.badgeClass}">${escapeHtml(info.label)}</span>`
                        }
                      </td>
                      <td>
                        <span class="badge ${u.active ? "badge-success" : "badge-danger"}">${u.active ? "Active" : "Suspended"}</span>
                      </td>
                      <td class="text-muted">${escapeHtml(formatRelativeTime(u.createdAt))}</td>
                      ${
                        isAdmin
                          ? `<td>
                              ${
                                isSelf
                                  ? `<span class="text-muted" style="font-size:12px;">Current session</span>`
                                  : `<button type="button" class="btn btn-xs" data-toggle-active="${escapeHtml(u.id)}">${u.active ? "Suspend" : "Activate"}</button>`
                              }
                            </td>`
                          : ""
                      }
                    </tr>
                  `;
                })
                .join("")}
            </tbody>
          </table>
        </div>
      </div>

      <div class="dashboard-grid">
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Backup &amp; Workspace Data</h3>
            <span class="badge badge-subtle">localStorage</span>
          </div>
          <p class="text-muted" style="font-size:13px; margin-top:0;">
            Export the entire Deskora workspace (users, tasks, notes, events, files, timer logs) as JSON, restore from a backup file, or reset to demo seed data.
          </p>
          <div class="toolbar-group">
            <button type="button" class="btn btn-sm" id="adm-export-json">Export JSON Backup</button>
            ${
              isAdmin
                ? `
                  <input type="file" id="adm-import-input" accept=".json,application/json" class="hidden" />
                  <button type="button" class="btn btn-sm" id="adm-import-btn">Import JSON</button>
                  <button type="button" class="btn btn-sm btn-danger" id="adm-reset-btn">Reset Demo Data</button>
                `
                : ""
            }
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Recent Audit Log</h3>
            <span class="badge badge-subtle">${state.auditLog.length} events</span>
          </div>
          <div style="max-height:240px; overflow-y:auto; display:flex; flex-direction:column; gap:6px;">
            ${state.auditLog
              .slice(0, 25)
              .map(
                (a) => `
                <div style="display:flex; justify-content:space-between; gap:8px; font-size:12px; padding:6px 8px; border-radius:var(--radius-sm); background:var(--bg-app);">
                  <div>
                    <strong>${escapeHtml(a.action)}</strong>
                    <span class="text-muted">· ${escapeHtml(a.actorName)} (${escapeHtml(a.actorRole)})</span>
                    ${a.target ? `<div>${escapeHtml(a.target)}</div>` : ""}
                  </div>
                  <span class="text-muted" style="white-space:nowrap;">${escapeHtml(formatRelativeTime(a.timestamp))}</span>
                </div>
              `
              )
              .join("")}
          </div>
        </div>
      </div>
    `;

    if (isAdmin) {
      container.querySelector("#adm-add-user").onclick = () => openCreateUserModal(ctx);

      container.querySelectorAll("[data-role-select]").forEach((sel) => {
        sel.onchange = () => {
          const target = state.users.find((u) => u.id === sel.getAttribute("data-role-select"));
          if (!target) return;
          target.role = sel.value;
          target.title = Auth.ROLE_INFO[sel.value].label;
          Store.logAudit("ROLE_CHANGED", `${target.email} -> ${sel.value}`);
          Store.saveState();
          Store.showToast(`Updated ${target.name}'s role to ${sel.value}`, "success");
          ctx.rerender();
        };
      });

      container.querySelectorAll("[data-toggle-active]").forEach((btn) => {
        btn.onclick = () => {
          const target = state.users.find((u) => u.id === btn.getAttribute("data-toggle-active"));
          if (!target) return;
          target.active = !target.active;
          Store.logAudit(target.active ? "USER_ACTIVATED" : "USER_SUSPENDED", target.email);
          Store.saveState();
          Store.showToast(`${target.name} is now ${target.active ? "Active" : "Suspended"}`, "info");
          ctx.rerender();
        };
      });

      const importInput = container.querySelector("#adm-import-input");
      container.querySelector("#adm-import-btn").onclick = () => importInput.click();
      importInput.onchange = (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const parsed = JSON.parse(reader.result);
            if (!parsed || !Array.isArray(parsed.users) || !Array.isArray(parsed.tasks)) {
              throw new Error("Invalid Deskora backup file");
            }
            Store.replaceState(parsed);
            Store.logAudit("BACKUP_IMPORTED", file.name);
            Store.showToast("Workspace restored from backup", "success");
            ctx.rerender();
          } catch (err) {
            Store.showToast("Invalid JSON backup file.", "danger");
          }
        };
        reader.readAsText(file);
      };

      container.querySelector("#adm-reset-btn").onclick = () => {
        Store.resetToDemoData();
        Store.showToast("Workspace reset to demo seed data", "info");
        ctx.rerender();
      };
    }

    container.querySelector("#adm-export-json").onclick = () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `deskora-v0-backup-${Store.toISODate(new Date())}.json`;
      a.click();
      URL.revokeObjectURL(url);
      Store.logAudit("BACKUP_EXPORTED", "Full JSON workspace");
      Store.showToast("Exported Deskora JSON backup", "success");
    };
  }

  Deskora.Views = Deskora.Views || {};
  Deskora.Views.Admin = {
    title: "Team & Access",
    subtitle: "Roles, user accounts, backups & audit log",
    render,
  };
})(window);
