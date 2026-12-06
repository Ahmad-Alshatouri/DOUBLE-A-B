/* ==========================================================================
   Deskora v1 — Settings View (Theme, EN/TR Language, Permissions, Export/Import)
   ========================================================================== */

(function (global) {
  "use strict";

  const Deskora = (global.Deskora = global.Deskora || {});

  async function updatePreferences(patch, ctx) {
    const { Store, I18n, App } = Deskora;
    const state = Store.getState();
    const user = Store.getCurrentUser();

    if (patch.theme) state.theme = patch.theme;
    if (patch.lang) {
      state.lang = patch.lang;
      I18n.setLang(patch.lang);
    }
    if (user) {
      user.theme = state.theme;
      user.lang = state.lang;
    }
    Store.saveLocalPrefs();
    App.applyTheme(state.theme);

    if (Store.isBackendMode() && user) {
      try {
        await Store.api("PATCH", "/api/preferences", {
          theme: state.theme,
          lang: state.lang,
        });
      } catch (err) {
        Store.showToast(err.message, "warning");
      }
    } else if (user) {
      const local = Store.ensureLocalFallback();
      const target = local.users.find((u) => u.id === user.id);
      if (target) {
        target.theme = state.theme;
        target.lang = state.lang;
        Store.saveLocalFallback(local);
      }
    }
    ctx.rerender();
  }

  function render(container, ctx) {
    const { Store, Auth, I18n } = Deskora;
    const t = I18n.t;
    const state = Store.getState();
    const user = Auth.getCurrentUser();
    const { escapeHtml } = Store;

    const isAdmin = Store.isAdmin(user);
    const canExport = Store.canWrite(user);
    const roleInfo = Auth.ROLE_INFO[user.role] || Auth.ROLE_INFO.viewer;

    container.innerHTML = `
      <div class="dashboard-grid">
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">${escapeHtml(t("settings_appearance"))}</h3>
            <span class="badge badge-subtle">${escapeHtml(Store.isBackendMode() ? t("backend_shared") : t("backend_local"))}</span>
          </div>

          <div class="setting-row">
            <div>
              <strong>${escapeHtml(t("settings_theme_label"))}</strong>
              <div class="text-muted" style="font-size:12.5px;">${escapeHtml(t("settings_theme_desc"))}</div>
            </div>
            <div class="segmented">
              <button type="button" class="${state.theme === "light" ? "active" : ""}" data-set-theme="light">☀️ ${escapeHtml(t("theme_light"))}</button>
              <button type="button" class="${state.theme === "dark" ? "active" : ""}" data-set-theme="dark">🌙 ${escapeHtml(t("theme_dark"))}</button>
            </div>
          </div>

          <div class="setting-row">
            <div>
              <strong>${escapeHtml(t("settings_lang_label"))}</strong>
              <div class="text-muted" style="font-size:12.5px;">${escapeHtml(t("settings_lang_desc"))}</div>
            </div>
            <div class="segmented">
              <button type="button" class="${state.lang === "en" ? "active" : ""}" data-set-lang="en">English (EN)</button>
              <button type="button" class="${state.lang === "tr" ? "active" : ""}" data-set-lang="tr">Türkçe (TR)</button>
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <h3 class="card-title">${escapeHtml(t("settings_profile"))}</h3>
            <span class="badge ${roleInfo.badgeClass}">${escapeHtml(Auth.getRoleLabel(user.role))}</span>
          </div>
          <div style="display:flex; align-items:center; gap:12px; margin-bottom:14px;">
            <div class="avatar">${escapeHtml(Auth.getInitials(user.name))}</div>
            <div>
              <div style="font-weight:700;">${escapeHtml(user.name)} <span class="text-muted" style="font-weight:400;">@${escapeHtml(user.username || "")}</span></div>
              <div class="text-muted" style="font-size:12.5px;">${escapeHtml(user.email)}</div>
            </div>
          </div>
          <div class="text-muted" style="font-size:12.5px; margin-bottom:10px;">${escapeHtml(Auth.getRoleDesc(user.role))}</div>
          <div class="perm-grid">
            <span class="badge ${Store.canWrite(user) ? "badge-success" : "badge-subtle"}">${Store.canWrite(user) ? "✓" : "✕"} Create / Edit Tasks &amp; Notes</span>
            <span class="badge ${Store.canComment(user) ? "badge-success" : "badge-subtle"}">${Store.canComment(user) ? "✓" : "✕"} Comments &amp; @Mentions</span>
            <span class="badge ${Store.canWrite(user) ? "badge-success" : "badge-subtle"}">${Store.canWrite(user) ? "✓" : "✕"} Upload Files</span>
            <span class="badge ${isAdmin ? "badge-success" : "badge-subtle"}">${isAdmin ? "✓" : "✕"} Admin User &amp; Import Control</span>
          </div>
        </div>
      </div>

      <div class="card" style="margin-top:16px;">
        <div class="card-header">
          <h3 class="card-title">${escapeHtml(t("settings_backup"))}</h3>
          <span class="badge badge-subtle">JSON</span>
        </div>
        <p class="text-muted" style="font-size:13px; margin-top:0;">
          ${
            canExport
              ? "Download a portable JSON backup of shared tasks, notes, calendar events, and files. Admins can also import backups or reset demo seed data."
              : escapeHtml(t("viewer_banner"))
          }
        </p>
        <div class="toolbar-group">
          ${canExport ? `<button type="button" class="btn btn-sm" id="set-export-btn">${escapeHtml(t("export_json"))}</button>` : ""}
          ${
            isAdmin
              ? `
                <input type="file" id="set-import-input" accept=".json,application/json" class="hidden" />
                <button type="button" class="btn btn-sm" id="set-import-btn">${escapeHtml(t("import_json"))}</button>
                <button type="button" class="btn btn-sm btn-danger" id="set-reset-btn">${escapeHtml(t("reset_demo"))}</button>
              `
              : ""
          }
        </div>
      </div>
    `;

    container.querySelectorAll("[data-set-theme]").forEach((btn) => {
      btn.onclick = () => updatePreferences({ theme: btn.getAttribute("data-set-theme") }, ctx);
    });

    container.querySelectorAll("[data-set-lang]").forEach((btn) => {
      btn.onclick = () => updatePreferences({ lang: btn.getAttribute("data-set-lang") }, ctx);
    });

    const exportBtn = container.querySelector("#set-export-btn");
    if (exportBtn) {
      exportBtn.onclick = async () => {
        try {
          const data = Store.isBackendMode() ? await Store.api("GET", "/api/export") : Store.getState();
          const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json;charset=utf-8" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = `deskora-backup-${Store.toISODate(new Date())}.json`;
          a.click();
          URL.revokeObjectURL(url);
          Store.showToast("Exported JSON backup", "success");
        } catch (err) {
          Store.showToast(err.message, "danger");
        }
      };
    }

    if (isAdmin) {
      const importInput = container.querySelector("#set-import-input");
      container.querySelector("#set-import-btn").onclick = () => importInput.click();
      importInput.onchange = (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async () => {
          try {
            const parsed = JSON.parse(reader.result);
            if (Store.isBackendMode()) {
              await Store.api("POST", "/api/import", parsed);
              await Store.syncWorkspace();
            } else {
              Store.saveLocalFallback(parsed);
              await Store.syncWorkspace();
            }
            Store.showToast("Workspace imported", "success");
            ctx.rerender();
          } catch (err) {
            Store.showToast(err.message || "Invalid JSON backup", "danger");
          }
        };
        reader.readAsText(file);
      };

      container.querySelector("#set-reset-btn").onclick = async () => {
        try {
          if (Store.isBackendMode()) {
            await Store.api("POST", "/api/reset", {});
            await Store.syncWorkspace();
          } else {
            global.localStorage.removeItem("deskora_v1_fallback_state");
            await Store.syncWorkspace();
          }
          Store.showToast("Demo data reset", "info");
          ctx.rerender();
        } catch (err) {
          Store.showToast(err.message, "danger");
        }
      };
    }
  }

  Deskora.Views = Deskora.Views || {};
  Deskora.Views.Settings = {
    get title() {
      return Deskora.I18n.t("nav_settings");
    },
    get subtitle() {
      return Deskora.I18n.t("settings_subtitle");
    },
    updatePreferences,
    render,
  };
})(window);
