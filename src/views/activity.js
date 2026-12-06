/* ==========================================================================
   Deskora v1 — Activity Feed View
   ========================================================================== */

(function (global) {
  "use strict";

  const Deskora = (global.Deskora = global.Deskora || {});

  const uiState = {
    filter: "all",
  };

  function actionBadge(action) {
    if (action.includes("MENTION")) return "badge-accent";
    if (action.includes("DELETED") || action.includes("SUSPENDED")) return "badge-danger";
    if (action.includes("CREATED") || action.includes("UPLOADED")) return "badge-success";
    if (action.includes("ASSIGNED") || action.includes("ROLE")) return "badge-info";
    return "badge-subtle";
  }

  function render(container, ctx) {
    const { Store, Auth, I18n } = Deskora;
    const state = Store.getState();
    const { escapeHtml, formatRelativeTime } = Store;

    const feed = (state.activityFeed || []).filter((item) => {
      if (uiState.filter === "all") return true;
      if (uiState.filter === "mentions") return item.action.includes("MENTION") || item.action.includes("COMMENT");
      return item.entityType === uiState.filter;
    });

    container.innerHTML = `
      <div class="toolbar">
        <div class="toolbar-group">
          <div class="segmented">
            <button type="button" class="${uiState.filter === "all" ? "active" : ""}" data-act-filter="all">All</button>
            <button type="button" class="${uiState.filter === "task" ? "active" : ""}" data-act-filter="task">Tasks</button>
            <button type="button" class="${uiState.filter === "mentions" ? "active" : ""}" data-act-filter="mentions">Comments &amp; @Mentions</button>
            <button type="button" class="${uiState.filter === "file" ? "active" : ""}" data-act-filter="file">Files</button>
            <button type="button" class="${uiState.filter === "user" ? "active" : ""}" data-act-filter="user">Access</button>
          </div>
        </div>
        <button type="button" class="btn btn-sm" id="act-refresh-btn">Refresh</button>
      </div>

      <div class="card">
        ${
          feed.length === 0
            ? `<div class="empty-state">No activity matching this filter yet.</div>`
            : `<div class="activity-list">
                ${feed
                  .map((a) => {
                    const roleInfo = Auth.ROLE_INFO[a.actorRole] || Auth.ROLE_INFO.member;
                    const isTask = a.entityType === "task" && state.tasks.some((t) => t.id === a.entityId);
                    return `
                      <div class="activity-row">
                        <div class="avatar avatar-sm">${escapeHtml(Auth.getInitials(a.actorName))}</div>
                        <div style="flex:1; min-width:0;">
                          <div style="display:flex; flex-wrap:wrap; align-items:center; gap:6px;">
                            <strong>${escapeHtml(a.actorName)}</strong>
                            <span class="badge ${roleInfo.badgeClass}">${escapeHtml(Auth.getRoleLabel(a.actorRole))}</span>
                            <span class="badge ${actionBadge(a.action)}">${escapeHtml(a.action)}</span>
                            <span class="text-muted" style="font-size:11.5px; margin-left:auto;">${escapeHtml(formatRelativeTime(a.createdAt))}</span>
                          </div>
                          <div style="margin-top:4px; font-size:13px;">
                            ${
                              isTask
                                ? `<button type="button" class="btn-link" data-open-act-task="${escapeHtml(a.entityId)}">${escapeHtml(a.targetLabel)}</button>`
                                : `<strong>${escapeHtml(a.targetLabel)}</strong>`
                            }
                            ${a.details ? `<span class="text-muted"> — ${escapeHtml(a.details)}</span>` : ""}
                          </div>
                        </div>
                      </div>
                    `;
                  })
                  .join("")}
              </div>`
        }
      </div>
    `;

    container.querySelectorAll("[data-act-filter]").forEach((btn) => {
      btn.onclick = () => {
        uiState.filter = btn.getAttribute("data-act-filter");
        render(container, ctx);
      };
    });

    container.querySelector("#act-refresh-btn").onclick = async () => {
      await Store.syncWorkspace();
      ctx.rerender();
    };

    container.querySelectorAll("[data-open-act-task]").forEach((btn) => {
      btn.onclick = () => {
        const tid = btn.getAttribute("data-open-act-task");
        ctx.navigate("tasks");
        Deskora.Views.Tasks.openTaskDetailsModal(tid, ctx);
      };
    });
  }

  Deskora.Views = Deskora.Views || {};
  Deskora.Views.Activity = {
    get title() {
      return Deskora.I18n.t("nav_activity");
    },
    get subtitle() {
      return Deskora.I18n.t("activity_subtitle");
    },
    render,
  };
})(window);
