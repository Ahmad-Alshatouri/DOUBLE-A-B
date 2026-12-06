/* ==========================================================================
   Deskora v1 — Team & Access Control View (Admin / Member Directory)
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
              <option value="member">Member</option>
              <option value="viewer">Viewer</option>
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
      body.querySelector("#admin-create-user-form").onsubmit = async (e) => {
        e.preventDefault();
        const errEl = body.querySelector("#cu-err");
        errEl.classList.add("hidden");
        const name = body.querySelector("#cu-name").value.trim();
        const email = body.querySelector("#cu-email").value.trim().toLowerCase();
        const password = body.querySelector("#cu-password").value;
        const role = body.querySelector("#cu-role").value;

        try {
          if (Store.isBackendMode()) {
            await Store.api("POST", "/api/admin/users", { name, email, password, role });
            await Store.syncWorkspace();
          } else {
            const local = Store.ensureLocalFallback();
            if (local.users.some((u) => u.email.toLowerCase() === email)) throw new Error("Email already exists.");
            local.users.push({
              id: Store.uid("usr"),
              name,
              username: email.split("@")[0].replace(/[^a-z0-9_]/g, ""),
              email,
              passwordHash: Store.hashLocal(password),
              role,
              title: role,
              active: true,
              theme: "light",
              lang: "en",
              createdAt: new Date().toISOString(),
            });
            Store.saveLocalFallback(local);
            await Store.syncWorkspace();
          }
          Store.closeModal();
          Store.showToast(`Added ${name} (${role})`, "success");
          ctx.rerender();
        } catch (err) {
          errEl.textContent = err.message;
          errEl.classList.remove("hidden");
        }
      };
    });
  }

  function render(container, ctx) {
    const { Store, Auth, I18n } = Deskora;
    const state = Store.getState();
    const currentUser = Auth.getCurrentUser();
    const { escapeHtml, formatRelativeTime } = Store;

    if (!Auth.hasRole(["admin", "member"])) {
      container.innerHTML = `
        <div class="card empty-state">
          <h3 style="margin-top:0;">Access Restricted</h3>
          <p>Only <strong>Admin</strong> and <strong>Member</strong> roles can access Team &amp; Access.</p>
          <button type="button" class="btn btn-primary btn-sm" id="back-to-dash">Return to Dashboard</button>
        </div>
      `;
      container.querySelector("#back-to-dash").onclick = () => ctx.navigate("dashboard");
      return;
    }

    const isAdmin = currentUser.role === "admin";

    container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">User Accounts &amp; Role Matrix</h3>
            <div class="text-muted" style="font-size:12px;">
              ${isAdmin ? "Admin controls enabled: add users, change roles (Admin/Member/Viewer), or suspend access." : "Member directory: read-only view of team roles."}
            </div>
          </div>
          ${isAdmin ? `<button type="button" class="btn btn-primary btn-sm" id="adm-add-user">+ Add User</button>` : ""}
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Handle</th>
                <th>Email</th>
                <th>Role</th>
                <th>Status</th>
                <th>Joined</th>
                ${isAdmin ? "<th>Actions</th>" : ""}
              </tr>
            </thead>
            <tbody>
              ${state.users
                .map((u) => {
                  const info = Auth.ROLE_INFO[u.role] || Auth.ROLE_INFO.viewer;
                  const isSelf = u.id === currentUser.id;
                  return `
                    <tr>
                      <td><strong>${escapeHtml(u.name)}</strong> ${isSelf ? `<span class="badge badge-subtle">You</span>` : ""}</td>
                      <td class="text-muted">@${escapeHtml(u.username || "")}</td>
                      <td>${escapeHtml(u.email)}</td>
                      <td>
                        ${
                          isAdmin && !isSelf
                            ? `<select data-role-select="${escapeHtml(u.id)}" style="width:118px; padding:4px 8px;">
                                <option value="admin" ${u.role === "admin" ? "selected" : ""}>Admin</option>
                                <option value="member" ${u.role === "member" ? "selected" : ""}>Member</option>
                                <option value="viewer" ${u.role === "viewer" ? "selected" : ""}>Viewer</option>
                              </select>`
                            : `<span class="badge ${info.badgeClass}">${escapeHtml(Auth.getRoleLabel(u.role))}</span>`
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
    `;

    if (isAdmin) {
      container.querySelector("#adm-add-user").onclick = () => openCreateUserModal(ctx);

      container.querySelectorAll("[data-role-select]").forEach((sel) => {
        sel.onchange = async () => {
          const targetId = sel.getAttribute("data-role-select");
          try {
            if (Store.isBackendMode()) {
              await Store.api("PATCH", `/api/admin/users/${encodeURIComponent(targetId)}`, { role: sel.value });
              await Store.syncWorkspace();
            } else {
              const local = Store.ensureLocalFallback();
              const u = local.users.find((x) => x.id === targetId);
              if (u) u.role = sel.value;
              Store.saveLocalFallback(local);
              await Store.syncWorkspace();
            }
            Store.showToast("Role updated", "success");
            ctx.rerender();
          } catch (err) {
            Store.showToast(err.message, "danger");
          }
        };
      });

      container.querySelectorAll("[data-toggle-active]").forEach((btn) => {
        btn.onclick = async () => {
          const targetId = btn.getAttribute("data-toggle-active");
          const target = state.users.find((u) => u.id === targetId);
          if (!target) return;
          try {
            if (Store.isBackendMode()) {
              await Store.api("PATCH", `/api/admin/users/${encodeURIComponent(targetId)}`, { active: !target.active });
              await Store.syncWorkspace();
            } else {
              const local = Store.ensureLocalFallback();
              const u = local.users.find((x) => x.id === targetId);
              if (u) u.active = !u.active;
              Store.saveLocalFallback(local);
              await Store.syncWorkspace();
            }
            Store.showToast("Account status updated", "info");
            ctx.rerender();
          } catch (err) {
            Store.showToast(err.message, "danger");
          }
        };
      });
    }
  }

  Deskora.Views = Deskora.Views || {};
  Deskora.Views.Admin = {
    get title() {
      return Deskora.I18n.t("nav_admin");
    },
    get subtitle() {
      return Deskora.I18n.t("admin_subtitle");
    },
    render,
  };
})(window);
