/* ==========================================================================
   Deskora — Dashboard widget: Current Focus Session
   Owner: Person 3

   Live view of the running/paused timer (updates every tick through
   Deskora.Timer.subscribe). When idle, shows today's focus total and a
   one-click start on the top task for today.
   ========================================================================== */

(function (global) {
  "use strict";

  const Deskora = (global.Deskora = global.Deskora || {});
  let unsubscribe = null;
  let renderedState = null; // "running" | "paused" | "idle" when last drawn

  function formatMMSS(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function stateOf(cur) {
    return cur.running ? "running" : cur.active ? "paused" : "idle";
  }

  function render(user, state) {
    const { Store, Timer, Widgets } = Deskora;
    const { escapeHtml } = Store;
    const cur = Timer.getCurrent();
    const todaySessions = Timer.getSessions(user.id, "today");
    const todayMinutes = todaySessions.reduce((sum, s) => sum + s.actualMinutes, 0);
    renderedState = stateOf(cur);

    if (renderedState === "idle") {
      const next = Widgets.TodayTasks.getTodayTasks(user, state)[0];
      const breakNext = cur.type === "break";
      return `
        <div class="card focus-now-card">
          <div class="card-header">
            <h3 class="card-title">Focus Session</h3>
            <span class="badge badge-subtle">${todayMinutes}m today · ${todaySessions.length} session(s)</span>
          </div>
          <div class="text-muted" style="font-size:13px; margin-bottom:12px;">
            ${breakNext ? `You earned a ${escapeHtml(cur.label.toLowerCase())}. Take it, then start the next block.` : "No focus session running."}
          </div>
          ${
            next && !breakNext
              ? `<div class="focus-now-next">
                   <div style="min-width:0;">
                     <div class="kpi-label">Next up</div>
                     <div style="font-weight:600; font-size:13px;">${escapeHtml(next.task.title)}</div>
                   </div>
                   <button type="button" class="btn btn-sm btn-primary" data-focus-task="${escapeHtml(next.task.id)}">▶ Focus on this</button>
                 </div>`
              : ""
          }
          <div style="display:flex; gap:8px; margin-top:10px;">
            <button type="button" class="btn btn-sm ${next && !breakNext ? "" : "btn-primary"}" data-focus-action="start">${breakNext ? "Start " + escapeHtml(cur.label) : "Start Pomodoro"}</button>
            <button type="button" class="btn btn-sm btn-ghost" data-dash-nav="timer">Open Timer</button>
          </div>
        </div>`;
    }

    const taskTitle = cur.taskId ? (state.tasks.find((t) => t.id === cur.taskId) || {}).title : null;
    const pct = cur.totalSeconds ? Math.round((1 - cur.remainingSeconds / cur.totalSeconds) * 100) : 0;

    return `
      <div class="card focus-now-card is-active ${cur.type === "break" ? "is-break" : ""}">
        <div class="card-header">
          <h3 class="card-title">${renderedState === "running" ? `<span class="pulse-dot" style="display:inline-block; margin-right:6px;"></span>` : ""}Focus Session</h3>
          <span class="badge ${renderedState === "running" ? "badge-accent" : "badge-warning"}">${escapeHtml(cur.label)}${renderedState === "paused" ? " · Paused" : ""}</span>
        </div>
        <div class="focus-now-clock" id="focus-now-clock">${formatMMSS(cur.remainingSeconds)}</div>
        <div class="text-muted" style="font-size:13px; text-align:center; margin-bottom:10px;">
          ${taskTitle ? escapeHtml(taskTitle) : cur.type === "break" ? "Break time" : "General focus"}
        </div>
        <div class="focus-now-bar"><div id="focus-now-bar-fill" style="width:${pct}%;"></div></div>
        <div style="display:flex; gap:8px; justify-content:center; margin-top:12px;">
          <button type="button" class="btn btn-sm btn-primary" data-focus-action="toggle">${renderedState === "running" ? "Pause" : "Resume"}</button>
          ${cur.type === "focus" ? `<button type="button" class="btn btn-sm" data-focus-action="log">Log Now</button>` : ""}
          <button type="button" class="btn btn-sm btn-ghost" data-dash-nav="timer">Open Timer</button>
        </div>
        <div class="text-muted" style="font-size:12px; text-align:center; margin-top:8px;">${todayMinutes}m focused today</div>
      </div>`;
  }

  function bind(container, ctx) {
    const { Timer } = Deskora;

    container.querySelectorAll("[data-focus-task]").forEach((btn) => {
      btn.addEventListener("click", () => Timer.startForTask(btn.getAttribute("data-focus-task")));
    });

    container.querySelectorAll("[data-focus-action]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const action = btn.getAttribute("data-focus-action");
        const cur = Timer.getCurrent();
        if (action === "start") Timer.start();
        else if (action === "toggle") cur.running ? Timer.pause() : Timer.start();
        else if (action === "log") Timer.logNow();
        ctx.rerender();
      });
    });

    // Live updates: digits every tick, full redraw when the state changes.
    if (unsubscribe) unsubscribe();
    unsubscribe = Timer.subscribe((cur) => {
      const clock = document.getElementById("focus-now-clock");
      const onDashboard = Deskora.App && Deskora.App.getCurrentView() === "dashboard";
      if (!onDashboard) {
        unsubscribe();
        unsubscribe = null;
        return;
      }
      if (stateOf(cur) !== renderedState) {
        ctx.rerender();
        return;
      }
      if (clock) clock.textContent = formatMMSS(cur.remainingSeconds);
      const fill = document.getElementById("focus-now-bar-fill");
      if (fill && cur.totalSeconds) fill.style.width = `${Math.round((1 - cur.remainingSeconds / cur.totalSeconds) * 100)}%`;
    });
  }

  Deskora.Widgets = Deskora.Widgets || {};
  Deskora.Widgets.FocusNow = { render, bind };
})(window);
