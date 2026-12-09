/* ==========================================================================
   Deskora — Dashboard widget: Upcoming Events
   Owner: Person 3

   Shows events that have not ended yet (events from earlier today that are
   over are hidden), grouped by Today / Tomorrow / date, with ongoing ones
   marked "Now".
   ========================================================================== */

(function (global) {
  "use strict";

  const Deskora = (global.Deskora = global.Deskora || {});
  const MAX_ROWS = 5;

  function toMinutes(hhmm) {
    if (!hhmm) return null;
    const [h, m] = hhmm.split(":").map(Number);
    return h * 60 + (m || 0);
  }

  // Exposed so the KPI card and the AI daily plan use the same rule.
  function getUpcomingEvents(user, state, now) {
    const { Store } = Deskora;
    now = now || new Date();
    const today = Store.toISODate(now);
    const nowMin = now.getHours() * 60 + now.getMinutes();

    return state.events
      .filter((e) => Store.canSeeItem(user, e) && e.date >= today)
      .filter((e) => {
        if (e.date > today) return true;
        const end = toMinutes(e.endTime) ?? toMinutes(e.startTime);
        return end === null || end > nowMin; // all-day events stay all day
      })
      .map((e) => {
        const start = toMinutes(e.startTime);
        const end = toMinutes(e.endTime);
        const ongoing = e.date === today && start !== null && start <= nowMin && (end === null || end > nowMin);
        return { event: e, ongoing };
      })
      .sort((a, b) =>
        (a.event.date + (a.event.startTime || "00:00")).localeCompare(b.event.date + (b.event.startTime || "00:00"))
      );
  }

  function dayLabel(iso) {
    const { Store } = Deskora;
    const today = Store.toISODate(new Date());
    if (iso === today) return "Today";
    if (iso === Store.addDaysISO(1)) return "Tomorrow";
    return Store.formatDateShort(iso);
  }

  function render(user, state) {
    const { escapeHtml } = Deskora.Store;
    const items = getUpcomingEvents(user, state);
    let lastDay = null;

    const rows = items
      .slice(0, MAX_ROWS)
      .map(({ event: ev, ongoing }) => {
        const header = ev.date !== lastDay ? `<div class="widget-day-label">${escapeHtml(dayLabel(ev.date))}</div>` : "";
        lastDay = ev.date;
        const time = ev.startTime ? `${ev.startTime}${ev.endTime ? " – " + ev.endTime : ""}` : "All day";
        return `
          ${header}
          <div class="widget-event-row ${ongoing ? "is-now" : ""}">
            <div style="min-width:0;">
              <div style="font-weight:600; font-size:13px;">${escapeHtml(ev.title)}</div>
              <div class="text-muted" style="font-size:12px;">${escapeHtml(time)}</div>
            </div>
            <div style="display:flex; gap:4px; align-items:center;">
              ${ongoing ? `<span class="badge badge-success">Now</span>` : ""}
              <span class="badge badge-accent">${escapeHtml(ev.category || "event")}</span>
            </div>
          </div>`;
      })
      .join("");

    return `
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Upcoming Events</h3>
          <button type="button" class="btn btn-xs btn-ghost" data-dash-nav="calendar">Calendar</button>
        </div>
        ${
          items.length === 0
            ? `<div class="empty-state">No upcoming events scheduled.</div>`
            : `<div style="display:flex; flex-direction:column; gap:6px;">${rows}</div>`
        }
      </div>`;
  }

  function bind() {}

  Deskora.Widgets = Deskora.Widgets || {};
  Deskora.Widgets.UpcomingEvents = { render, bind, getUpcomingEvents };
})(window);
