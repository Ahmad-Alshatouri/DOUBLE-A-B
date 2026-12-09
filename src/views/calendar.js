/* ==========================================================================
   Deskora v1 — Calendar View (Backend Sync + RBAC)
   ========================================================================== */

(function (global) {
  "use strict";

  const Deskora = (global.Deskora = global.Deskora || {});

  const now = new Date();
  const uiState = {
    year: now.getFullYear(),
    month: now.getMonth(),
    selectedDate: null,
  };

  function categoryBadge(cat) {
    if (cat === "focus") return "badge-accent";
    if (cat === "meeting") return "badge-info";
    if (cat === "deadline") return "badge-danger";
    return "badge-success";
  }

  function taskClass(task, overdue) {
    if (task.status === "done") return "badge-subtle calendar-task-done";
    return overdue ? "badge-danger" : "badge-warning";
  }

  function openEventModal(eventId, defaultDate, ctx) {
    const { Store, Auth, I18n } = Deskora;
    const t = I18n.t;
    const state = Store.getState();
    const user = Auth.getCurrentUser();
    if (!Store.canWrite(user)) {
      Store.showToast(t("viewer_banner"), "warning");
      return;
    }

    const existing = eventId ? state.events.find((e) => e.id === eventId) : null;
    if (existing && !Store.canEditItem(user, existing)) {
      Store.showToast("No permission to edit event.", "warning");
      return;
    }

    const { escapeHtml, toISODate } = Store;
    const dateVal = existing ? existing.date : defaultDate || toISODate(new Date());

    const html = `
      <form id="event-modal-form">
        <div class="form-group">
          <label for="ev-title">Event Title</label>
          <input id="ev-title" type="text" required value="${escapeHtml(existing ? existing.title : "")}" />
        </div>
        <div class="form-row">
          <div class="form-group">
            <label for="ev-date">Date</label>
            <input id="ev-date" type="date" required value="${escapeHtml(dateVal)}" />
          </div>
          <div class="form-group">
            <label for="ev-category">Category</label>
            <select id="ev-category">
              <option value="focus" ${!existing || existing.category === "focus" ? "selected" : ""}>Focus</option>
              <option value="meeting" ${existing && existing.category === "meeting" ? "selected" : ""}>Meeting</option>
              <option value="deadline" ${existing && existing.category === "deadline" ? "selected" : ""}>Deadline</option>
              <option value="personal" ${existing && existing.category === "personal" ? "selected" : ""}>Personal</option>
            </select>
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label for="ev-start">Start Time</label>
            <input id="ev-start" type="time" value="${escapeHtml(existing ? existing.startTime : "09:00")}" />
          </div>
          <div class="form-group">
            <label for="ev-end">End Time</label>
            <input id="ev-end" type="time" value="${escapeHtml(existing ? existing.endTime : "10:00")}" />
          </div>
        </div>
        <div class="form-group">
          <label for="ev-scope">Scope</label>
          <select id="ev-scope">
            <option value="shared" ${!existing || existing.scope === "shared" ? "selected" : ""}>Shared Team</option>
            <option value="personal" ${existing && existing.scope === "personal" ? "selected" : ""}>Personal</option>
          </select>
        </div>
        <div class="form-group">
          <label for="ev-notes">Notes</label>
          <textarea id="ev-notes" rows="2">${escapeHtml(existing ? existing.notes : "")}</textarea>
        </div>
        <div style="display:flex; justify-content:flex-end; gap:8px;">
          <button type="button" class="btn" id="ev-cancel">${escapeHtml(t("cancel"))}</button>
          <button type="submit" class="btn btn-primary">${escapeHtml(t("save"))}</button>
        </div>
      </form>
    `;

    Store.openModal(existing ? t("edit") : t("new_event"), html, (body) => {
      body.querySelector("#ev-cancel").onclick = Store.closeModal;
      body.querySelector("#event-modal-form").onsubmit = async (e) => {
        e.preventDefault();
        const title = body.querySelector("#ev-title").value.trim();
        if (!title) return;
        const payload = {
          title,
          date: body.querySelector("#ev-date").value,
          category: body.querySelector("#ev-category").value,
          startTime: body.querySelector("#ev-start").value,
          endTime: body.querySelector("#ev-end").value,
          scope: body.querySelector("#ev-scope").value,
          notes: body.querySelector("#ev-notes").value.trim(),
        };

        try {
          if (Store.isBackendMode()) {
            if (existing) {
              await Store.api("PATCH", `/api/events/${encodeURIComponent(existing.id)}`, payload);
            } else {
              await Store.api("POST", "/api/events", payload);
            }
            await Store.syncWorkspace();
          } else {
            const local = Store.ensureLocalFallback();
            if (existing) {
              const target = local.events.find((x) => x.id === existing.id);
              if (target) Object.assign(target, payload);
            } else {
              local.events.push(Object.assign({ id: Store.uid("evt"), ownerId: user.id, createdAt: new Date().toISOString() }, payload));
            }
            Store.saveLocalFallback(local);
            await Store.syncWorkspace();
          }
          uiState.selectedDate = payload.date;
          Store.closeModal();
          Store.showToast(existing ? "Event updated" : "Event added", "success");
          ctx.rerender();
        } catch (err) {
          Store.showToast(err.message, "danger");
        }
      };
    });
  }

  function render(container, ctx) {
    const { Store, Auth, I18n, Tasks } = Deskora;
    const t = I18n.t;
    const state = Store.getState();
    const user = Auth.getCurrentUser();
    const { escapeHtml, toISODate, formatDateShort } = Store;
    const canWrite = Store.canWrite(user);

    const todayISO = toISODate(new Date());
    if (!uiState.selectedDate) uiState.selectedDate = todayISO;

    const visibleEvents = state.events.filter((e) => Store.canSeeItem(user, e));
    const visibleTasksWithDue = Tasks.visible(user).filter((task) => Tasks.isDateKey(task.dueDate));

    const monthStart = new Date(uiState.year, uiState.month, 1);
    const monthLabel = monthStart.toLocaleDateString(I18n.getLang(), { month: "long", year: "numeric" });
    const startWeekday = monthStart.getDay();
    const gridStart = new Date(uiState.year, uiState.month, 1 - startWeekday);

    const cells = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(gridStart);
      d.setDate(gridStart.getDate() + i);
      const iso = toISODate(d);
      cells.push({
        iso,
        dayNum: d.getDate(),
        inMonth: d.getMonth() === uiState.month,
        isToday: iso === todayISO,
        isSelected: iso === uiState.selectedDate,
        events: visibleEvents.filter((e) => e.date === iso),
        tasks: visibleTasksWithDue.filter((item) => item.dueDate === iso),
      });
    }

    const selEvents = visibleEvents
      .filter((e) => e.date === uiState.selectedDate)
      .sort((a, b) => (a.startTime || "").localeCompare(b.startTime || ""));
    const selTasks = visibleTasksWithDue.filter((item) => item.dueDate === uiState.selectedDate);

    container.innerHTML = `
      <div class="calendar-layout">
        <div class="card">
          <div class="toolbar" style="margin-bottom:12px;">
            <div class="toolbar-group">
              <button type="button" class="btn btn-sm" id="cal-prev">&larr;</button>
              <strong style="font-size:15px; min-width:140px; text-align:center;">${escapeHtml(monthLabel)}</strong>
              <button type="button" class="btn btn-sm" id="cal-next">&rarr;</button>
            </div>
            <div class="toolbar-group">
              <button type="button" class="btn btn-sm" id="cal-today">Today</button>
              ${canWrite ? `<button type="button" class="btn btn-primary btn-sm" id="cal-add-btn">${escapeHtml(t("new_event"))}</button>` : ""}
            </div>
          </div>
          ${canWrite ? '<p class="task-board-hint">Drag a task to another day, or open it to edit its due date.</p>' : ""}
          <div class="calendar-grid-viewport" tabindex="0" role="region" aria-label="Month grid">
            <div class="calendar-grid">
            ${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
              .map((d) => `<div class="calendar-dow">${d}</div>`)
              .join("")}
            ${cells
              .map((c) => {
                const chips = c.tasks.map((task) => {
                  const title = escapeHtml(task.title);
                  const id = escapeHtml(task.id);
                  const overdue = Tasks.isOverdue(task, todayISO);
                  const state = overdue ? "Overdue" : Tasks.statusLabel(task.status);
                  const caption = `${title} · ${escapeHtml(state)}`;
                  const classes = `calendar-dot-chip calendar-task-chip ${taskClass(task, overdue)}`;
                  if (!Store.canEditItem(user, task)) return `<span class="${classes}" title="${caption}">${title}</span>`;
                  return `<button type="button" class="${classes}" title="${caption}" aria-label="${caption}" draggable="true" data-task-drag="${id}" data-cal-task="${id}">${title}</button>`;
                });
                for (const event of c.events) {
                  chips.push(`<span class="calendar-dot-chip ${categoryBadge(event.category)}" title="${escapeHtml(event.title)}">${escapeHtml(event.title)}</span>`);
                }
                const dateLabel = new Date(`${c.iso}T12:00:00`).toLocaleDateString(I18n.getLang(), { dateStyle: "full" });
                return `
                  <div class="calendar-cell ${c.inMonth ? "" : "other-month"} ${c.isToday ? "today" : ""} ${c.isSelected ? "selected" : ""}" data-cal-date="${c.iso}">
                    <button type="button" class="calendar-day-num" aria-label="${escapeHtml(dateLabel)}" aria-pressed="${c.isSelected}" ${c.isToday ? 'aria-current="date"' : ""}>${c.dayNum}</button>
                    ${chips.length ? `<div class="calendar-cell-items">${chips.join("")}</div>` : ""}
                  </div>
                `;
              })
              .join("")}
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Agenda · ${escapeHtml(formatDateShort(uiState.selectedDate))}</h3>
            ${canWrite ? `<button type="button" class="btn btn-xs btn-primary" id="cal-add-selected">+ Add</button>` : ""}
          </div>

          <div style="margin-bottom:14px;">
            <div class="text-muted" style="font-size:11.5px; font-weight:700; text-transform:uppercase; margin-bottom:8px;">Events (${selEvents.length})</div>
            ${
              selEvents.length === 0
                ? `<div class="text-muted" style="font-size:12.5px;">No events on this date.</div>`
                : `<div style="display:flex; flex-direction:column; gap:8px;">
                    ${selEvents
                      .map((ev) => {
                        const editable = Store.canEditItem(user, ev);
                        const deletable = Store.canDeleteItem(user, ev);
                        return `
                          <div style="padding:10px; border:1px solid var(--border); border-radius:var(--radius-sm);">
                            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
                              <div>
                                <div style="font-weight:600; font-size:13.5px;">${escapeHtml(ev.title)}</div>
                                <div class="text-muted" style="font-size:12px;">${escapeHtml(ev.startTime || "All day")}${ev.endTime ? " – " + escapeHtml(ev.endTime) : ""}</div>
                              </div>
                              <span class="badge ${categoryBadge(ev.category)}">${escapeHtml(ev.category)}</span>
                            </div>
                            ${ev.notes ? `<div class="text-muted" style="font-size:12px; margin-top:6px;">${escapeHtml(ev.notes)}</div>` : ""}
                            ${
                              editable || deletable
                                ? `<div class="toolbar-group" style="margin-top:8px;">
                                    ${editable ? `<button type="button" class="btn btn-xs" data-ev-edit="${escapeHtml(ev.id)}">${escapeHtml(t("edit"))}</button>` : ""}
                                    ${deletable ? `<button type="button" class="btn btn-xs btn-ghost text-danger" data-ev-del="${escapeHtml(ev.id)}">${escapeHtml(t("del"))}</button>` : ""}
                                  </div>`
                                : ""
                            }
                          </div>
                        `;
                      })
                      .join("")}
                  </div>`
            }
          </div>

          <div>
            <div class="text-muted" style="font-size:11.5px; font-weight:700; text-transform:uppercase; margin-bottom:8px;">Tasks Due (${selTasks.length})</div>
            ${
              selTasks.length === 0
                ? `<div class="text-muted" style="font-size:12.5px;">No tasks due.</div>`
                : `<div style="display:flex; flex-direction:column; gap:6px;">
                    ${selTasks
                      .map((task) => {
                        const id = escapeHtml(task.id);
                        const canEdit = Store.canEditItem(user, task);
                        const overdue = Tasks.isOverdue(task, todayISO);
                        return `<div class="calendar-agenda-task ${overdue ? "task-overdue" : ""}" ${canEdit ? `draggable="true" data-task-drag="${id}"` : ""}>
                          <span class="${task.status === "done" ? "calendar-task-done" : ""}">${escapeHtml(task.title)}</span>
                          <div class="toolbar-group">
                            <span class="badge ${overdue ? "badge-danger" : "badge-subtle"}">${overdue ? "Overdue" : escapeHtml(Tasks.statusLabel(task.status))}</span>
                            ${canEdit ? `<button type="button" class="btn btn-xs" data-cal-task="${id}">Edit</button>` : ""}
                          </div>
                        </div>`;
                      })
                      .join("")}
                  </div>`
            }
          </div>
        </div>
      </div>
    `;

    container.querySelector("#cal-prev").onclick = () => {
      uiState.month -= 1;
      if (uiState.month < 0) {
        uiState.month = 11;
        uiState.year -= 1;
      }
      render(container, ctx);
    };
    container.querySelector("#cal-next").onclick = () => {
      uiState.month += 1;
      if (uiState.month > 11) {
        uiState.month = 0;
        uiState.year += 1;
      }
      render(container, ctx);
    };
    container.querySelector("#cal-today").onclick = () => {
      const today = new Date();
      uiState.year = today.getFullYear();
      uiState.month = today.getMonth();
      uiState.selectedDate = toISODate(today);
      render(container, ctx);
    };

    const addBtn = container.querySelector("#cal-add-btn");
    if (addBtn) addBtn.onclick = () => openEventModal(null, uiState.selectedDate, ctx);
    const addSel = container.querySelector("#cal-add-selected");
    if (addSel) addSel.onclick = () => openEventModal(null, uiState.selectedDate, ctx);

    container.querySelectorAll("[data-cal-date]").forEach((cell) => {
      cell.onclick = (event) => {
        if (event.target.closest("[data-cal-task]")) return;
        uiState.selectedDate = cell.dataset.calDate;
        render(container, ctx);
        container.querySelector(`[data-cal-date="${uiState.selectedDate}"] .calendar-day-num`)?.focus();
      };
    });

    container.querySelectorAll("[data-cal-task]").forEach((button) => {
      button.onclick = () => Deskora.Views.Tasks.openTaskModal(button.dataset.calTask, ctx);
    });

    Deskora.bindTaskDrag(container.querySelector(".calendar-layout"), {
      target: "[data-cal-date]",
      async onDrop(id, cell) {
        const dueDate = cell.dataset.calDate;
        if (visibleTasksWithDue.find((task) => task.id === id)?.dueDate === dueDate) return;
        try {
          await Tasks.update(id, { dueDate });
          uiState.selectedDate = dueDate;
          Store.showToast(`Task moved to ${formatDateShort(dueDate)}`, "success");
          ctx.rerender();
        } catch (error) {
          Store.showToast(error.message, "danger");
        }
      },
    });

    container.querySelectorAll("[data-ev-edit]").forEach((btn) => {
      btn.onclick = () => openEventModal(btn.getAttribute("data-ev-edit"), uiState.selectedDate, ctx);
    });

    container.querySelectorAll("[data-ev-del]").forEach((btn) => {
      btn.onclick = async () => {
        const eid = btn.getAttribute("data-ev-del");
        try {
          if (Store.isBackendMode()) {
            await Store.api("DELETE", `/api/events/${encodeURIComponent(eid)}`);
            await Store.syncWorkspace();
          } else {
            const local = Store.ensureLocalFallback();
            local.events = local.events.filter((e) => e.id !== eid);
            Store.saveLocalFallback(local);
            await Store.syncWorkspace();
          }
          Store.showToast("Event deleted", "info");
          ctx.rerender();
        } catch (err) {
          Store.showToast(err.message, "danger");
        }
      };
    });
  }

  Deskora.Views = Deskora.Views || {};
  Deskora.Views.Calendar = {
    get title() {
      return Deskora.I18n.t("nav_calendar");
    },
    get subtitle() {
      return Deskora.I18n.t("calendar_subtitle");
    },
    render,
    openEventModal,
    getTopbarActions: (ctx) =>
      Deskora.Store.canWrite(Deskora.Auth.getCurrentUser())
        ? [
            {
              label: Deskora.I18n.t("new_event"),
              variant: "btn-primary",
              onClick: () => openEventModal(null, uiState.selectedDate, ctx),
            },
          ]
        : [],
  };
})(window);
