/* ==========================================================================
   Deskora — Focus Timer (Pomodoro & Deep Work)
   Owner: Person 3

   - Counts down from a fixed end time (Date.now based), so it stays correct
     when the tab is in the background or the page is refreshed.
   - Running / paused state is persisted in localStorage (TIMER_KEY).
   - "Log Now" logs the time actually spent, marked as interrupted.
   - After a focus block, the next break is picked automatically
     (short break, long break after every 4th focus block).
   - Public API for other modules: Deskora.Timer.startForTask(taskId),
     getCurrent(), subscribe(fn), getSessions(userId, range).
   ========================================================================== */

(function (global) {
  "use strict";

  const Deskora = (global.Deskora = global.Deskora || {});

  const TIMER_KEY = "deskora_timer_state_v1";
  const MIN_LOG_SECONDS = 60; // shorter partial sessions are not logged
  const LONG_BREAK_EVERY = 4;

  const MODES = [
    { id: "pomodoro", label: "Pomodoro", minutes: 25, type: "focus" },
    { id: "deep", label: "Deep Work", minutes: 50, type: "focus" },
    { id: "short", label: "Short Break", minutes: 5, type: "break" },
    { id: "long", label: "Long Break", minutes: 15, type: "break" },
  ];
  const CUSTOM_MODE = { id: "custom", label: "Custom Focus", type: "focus" };

  function defaultTimerState() {
    return {
      userId: null,
      modeId: "pomodoro",
      customMinutes: 25,
      totalSeconds: 25 * 60,
      remainingSeconds: 25 * 60, // used while paused / idle
      endsAt: null, // epoch ms, set while running
      running: false,
      startedAt: null, // ISO, first start of the current block
      linkedTaskId: "",
      focusStreak: 0, // focus blocks completed in the current cycle
    };
  }

  let timerState = loadTimerState();
  let tickId = null;
  let historyRange = "today"; // today | week | all
  const listeners = [];

  /* ---------------------------- persistence ---------------------------- */

  function loadTimerState() {
    try {
      const raw = global.localStorage.getItem(TIMER_KEY);
      if (!raw) return defaultTimerState();
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return defaultTimerState();
      return Object.assign(defaultTimerState(), parsed);
    } catch (e) {
      return defaultTimerState();
    }
  }

  function persist() {
    try {
      global.localStorage.setItem(TIMER_KEY, JSON.stringify(timerState));
    } catch (e) {
      // storage full or unavailable: timer keeps working in memory
    }
  }

  /* ------------------------------ helpers ------------------------------ */

  function getMode(modeId) {
    return MODES.find((m) => m.id === modeId) || CUSTOM_MODE;
  }

  function isFocusMode(modeId) {
    return getMode(modeId).type === "focus";
  }

  function getRemainingSeconds() {
    if (timerState.running && timerState.endsAt) {
      return Math.max(0, Math.ceil((timerState.endsAt - Date.now()) / 1000));
    }
    return timerState.remainingSeconds;
  }

  function getElapsedSeconds() {
    return Math.max(0, timerState.totalSeconds - getRemainingSeconds());
  }

  function hasProgress() {
    return timerState.running || timerState.remainingSeconds < timerState.totalSeconds;
  }

  function formatMMSS(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function formatClock(iso) {
    if (!iso) return "";
    return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  // Older sessions (seed data, v0) only have {mode, minutes, completedAt}.
  function normalizeSession(s) {
    const actual = Number(s.actualMinutes != null ? s.actualMinutes : s.minutes) || 0;
    return {
      ...s,
      type: s.type || "focus",
      actualMinutes: actual,
      plannedMinutes: Number(s.plannedMinutes != null ? s.plannedMinutes : actual) || actual,
      endedAt: s.endedAt || s.completedAt,
      status: s.status || "completed",
    };
  }

  function startOfDay(date) {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    return d;
  }

  function getSessions(userId, range) {
    const state = Deskora.Store.getState();
    const all = (state.timerSessions || []).filter((s) => s.userId === userId).map(normalizeSession);
    if (!range || range === "all") return all;
    const from = startOfDay(new Date());
    if (range === "week") from.setDate(from.getDate() - 6);
    return all.filter((s) => s.endedAt && new Date(s.endedAt) >= from);
  }

  function notify() {
    const snapshot = getCurrent();
    listeners.slice().forEach((fn) => {
      try {
        fn(snapshot);
      } catch (e) {
        console.warn("Deskora.Timer listener failed", e);
      }
    });
  }

  /* --------------------------- session logging --------------------------- */

  function logSession(status, elapsedSeconds, endedAtMs) {
    const { Store, Auth } = Deskora;
    const current = Auth.getCurrentUser();
    const userId = timerState.userId || (current && current.id);
    if (!userId || !isFocusMode(timerState.modeId)) return null;

    const mode = getMode(timerState.modeId);
    const endMs = endedAtMs || Date.now();
    const actualMinutes = Math.round(elapsedSeconds / 60);
    const endedAt = new Date(endMs).toISOString();
    const startedAt = timerState.startedAt || new Date(endMs - elapsedSeconds * 1000).toISOString();

    const session = {
      id: Store.uid("tmr"),
      userId,
      taskId: timerState.linkedTaskId || null,
      type: "focus",
      mode: mode.label,
      modeId: timerState.modeId,
      plannedMinutes: Math.round(timerState.totalSeconds / 60),
      actualMinutes,
      minutes: actualMinutes, // kept for v0 readers (dashboard KPI)
      startedAt,
      endedAt,
      completedAt: endedAt, // kept for v0 readers
      status,
    };
    Store.getState().timerSessions.unshift(session);
    Store.logAudit(
      status === "completed" ? "FOCUS_COMPLETED" : "FOCUS_INTERRUPTED",
      `${mode.label} (${actualMinutes}m)`
    );
    Store.saveState();
    return session;
  }

  /* ----------------------------- transitions ----------------------------- */

  function applyMode(modeId, minutes) {
    const mode = getMode(modeId);
    const mins = minutes || mode.minutes || timerState.customMinutes || 25;
    timerState.modeId = modeId;
    timerState.totalSeconds = mins * 60;
    timerState.remainingSeconds = mins * 60;
    timerState.endsAt = null;
    timerState.running = false;
    timerState.startedAt = null;
  }

  function setMode(modeId, minutes) {
    if (timerState.running) return; // switching would silently drop the running block
    applyMode(modeId, minutes);
    persist();
    refreshUI();
  }

  function start() {
    if (timerState.running) return;
    const user = Deskora.Auth.getCurrentUser();
    if (user) timerState.userId = user.id;
    if (!timerState.startedAt) timerState.startedAt = new Date().toISOString();
    timerState.endsAt = Date.now() + timerState.remainingSeconds * 1000;
    timerState.running = true;
    persist();
    startTicking();
    refreshUI();
  }

  function pause() {
    if (!timerState.running) return;
    timerState.remainingSeconds = getRemainingSeconds();
    timerState.endsAt = null;
    timerState.running = false;
    persist();
    refreshUI();
  }

  function toggleStartPause() {
    if (timerState.running) pause();
    else start();
  }

  function resetTimer() {
    applyMode(timerState.modeId, Math.round(timerState.totalSeconds / 60));
    persist();
    refreshUI();
  }

  // Called when the countdown reaches zero (live, or detected after a refresh).
  function completeSession(endedAtMs) {
    const wasFocus = isFocusMode(timerState.modeId);
    const mode = getMode(timerState.modeId);
    const mins = Math.round(timerState.totalSeconds / 60);

    if (wasFocus) logSession("completed", timerState.totalSeconds, endedAtMs);
    playChime();

    if (wasFocus) {
      timerState.focusStreak += 1;
      const nextBreak = timerState.focusStreak % LONG_BREAK_EVERY === 0 ? "long" : "short";
      applyMode(nextBreak);
      Deskora.Store.showToast(
        `${mode.label} (${mins}m) complete! Time for a ${getMode(nextBreak).label.toLowerCase()}.`,
        "success"
      );
    } else {
      if (timerState.modeId === "long") timerState.focusStreak = 0;
      applyMode("pomodoro");
      Deskora.Store.showToast("Break over. Ready for the next focus block.", "info");
    }
    persist();
    refreshUI(true);
  }

  // "Log Now": stop early and log the time actually spent.
  function logNow() {
    const elapsed = getElapsedSeconds();
    if (!isFocusMode(timerState.modeId)) {
      Deskora.Store.showToast("Breaks are not logged. Use Reset to end the break.", "info");
      return;
    }
    if (elapsed < MIN_LOG_SECONDS) {
      Deskora.Store.showToast("Less than 1 minute of focus. Nothing logged.", "info");
      return;
    }
    if (getRemainingSeconds() === 0) {
      completeSession();
      return;
    }
    const session = logSession("interrupted", elapsed);
    applyMode(timerState.modeId, Math.round(timerState.totalSeconds / 60));
    persist();
    if (session) Deskora.Store.showToast(`Logged ${session.actualMinutes}m of focus.`, "success");
    refreshUI(true);
  }

  function startForTask(taskId, { duration } = {}) {
    if (duration && hasProgress()) {
      Deskora.Store.showToast("Finish or reset your current timer before starting a planned focus block.", "info");
      Deskora.App?.navigate("timer");
      return;
    }
    if (timerState.running) {
      timerState.linkedTaskId = taskId || "";
      persist();
      Deskora.Store.showToast("Timer already running. Linked it to this task.", "info");
    } else {
      if (duration || !isFocusMode(timerState.modeId) || hasProgress()) applyMode("pomodoro", duration);
      timerState.linkedTaskId = taskId || "";
      start();
    }
    if (Deskora.App) Deskora.App.navigate("timer");
  }

  function getCurrent() {
    const mode = getMode(timerState.modeId);
    return {
      running: timerState.running,
      active: hasProgress(),
      modeId: timerState.modeId,
      label: mode.label,
      type: mode.type,
      remainingSeconds: getRemainingSeconds(),
      totalSeconds: timerState.totalSeconds,
      taskId: timerState.linkedTaskId || null,
      startedAt: timerState.startedAt,
      focusStreak: timerState.focusStreak,
    };
  }

  function subscribe(fn) {
    listeners.push(fn);
    return () => {
      const i = listeners.indexOf(fn);
      if (i >= 0) listeners.splice(i, 1);
    };
  }

  /* ------------------------------- ticking ------------------------------- */

  function startTicking() {
    if (tickId) return;
    tickId = setInterval(tick, 500);
  }

  function stopTicking() {
    if (tickId) {
      clearInterval(tickId);
      tickId = null;
    }
  }

  function tick() {
    if (!timerState.running) {
      stopTicking();
      return;
    }
    if (getRemainingSeconds() === 0) {
      stopTicking();
      // Another open tab may have finished this block already.
      const fresh = loadTimerState();
      if (!fresh.running || fresh.endsAt !== timerState.endsAt) {
        timerState = fresh;
        if (timerState.running) startTicking();
        refreshUI(true);
        return;
      }
      completeSession(timerState.endsAt);
      return;
    }
    syncLiveDOM();
    updateSidebarMiniWidget();
    updateDocumentTitle();
    notify();
  }

  /* ------------------------------ live DOM ------------------------------ */

  let baseTitle = null;

  function updateDocumentTitle() {
    if (baseTitle === null) baseTitle = document.title;
    if (timerState.running) {
      document.title = `${formatMMSS(getRemainingSeconds())} · ${getMode(timerState.modeId).label} — Deskora`;
    } else {
      document.title = baseTitle;
    }
  }

  function updateSidebarMiniWidget() {
    const widget = document.getElementById("sidebar-timer-widget");
    const clock = document.getElementById("sidebar-timer-clock");
    const modeEl = document.getElementById("sidebar-timer-mode");
    if (!widget || !clock || !modeEl) return;

    const mode = getMode(timerState.modeId);
    if (hasProgress() && Deskora.Auth.getCurrentUser()) {
      widget.classList.remove("hidden");
      clock.textContent = formatMMSS(getRemainingSeconds());
      modeEl.textContent = timerState.running ? mode.label : `${mode.label} (Paused)`;
    } else {
      widget.classList.add("hidden");
    }
  }

  function syncLiveDOM() {
    const remaining = getRemainingSeconds();
    const digitsEl = document.getElementById("timer-digits");
    const ringEl = document.getElementById("timer-ring-progress");
    if (digitsEl) digitsEl.textContent = formatMMSS(remaining);
    if (ringEl) {
      const circumference = 2 * Math.PI * 96;
      const progress = timerState.totalSeconds > 0 ? remaining / timerState.totalSeconds : 0;
      ringEl.style.strokeDasharray = `${circumference}`;
      ringEl.style.strokeDashoffset = `${circumference * (1 - progress)}`;
    }
  }

  // full = also re-render the timer view (after state changes, not every tick)
  function refreshUI(full) {
    syncLiveDOM();
    updateSidebarMiniWidget();
    updateDocumentTitle();
    notify();
    if (full && Deskora.App && Deskora.Auth.getCurrentUser() && Deskora.App.getCurrentView() === "timer") {
      Deskora.App.rerender();
    }
  }

  function playChime() {
    try {
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(660, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.18);
      gain.gain.setValueAtTime(0.14, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.65);
    } catch (e) {
      // AudioContext may be blocked if no user gesture
    }
  }

  /* -------------------------------- view -------------------------------- */

  const RANGE_LABELS = { today: "today", week: "in the last 7 days", all: "yet" };
  const RANGE_BUTTONS = { today: "Today", week: "7 days", all: "All" };

  function renderHistory(user, escapeHtml, taskNameById) {
    const { formatDateShort, toISODate } = Deskora.Store;
    const sessions = getSessions(user.id, historyRange);
    const totalMinutes = sessions.reduce((sum, s) => sum + s.actualMinutes, 0);
    const completed = sessions.filter((s) => s.status === "completed").length;
    const interrupted = sessions.length - completed;

    const rows = sessions
      .slice(0, 30)
      .map((s) => {
        const taskName = s.taskId && taskNameById[s.taskId] ? taskNameById[s.taskId] : "General focus";
        const minutesText =
          s.status === "interrupted" ? `${s.actualMinutes}m of ${s.plannedMinutes}m` : `${s.actualMinutes}m`;
        const timeText = s.startedAt ? `${formatClock(s.startedAt)} – ${formatClock(s.endedAt)}` : formatClock(s.endedAt);
        const dateText = s.endedAt ? formatDateShort(toISODate(new Date(s.endedAt))) : "";
        const done = s.status === "completed";
        return `
          <div class="timer-history-row">
            <div>
              <div style="font-weight:600; font-size:13px;">${escapeHtml(s.mode)} · ${escapeHtml(minutesText)}</div>
              <div class="text-muted" style="font-size:12px;">${escapeHtml(taskName)}</div>
            </div>
            <div style="text-align:right;">
              <span class="badge ${done ? "badge-success" : "badge-warning"}">${done ? "Completed" : "Stopped early"}</span>
              <div class="text-muted" style="font-size:11.5px; margin-top:3px;">${escapeHtml(dateText)} · ${escapeHtml(timeText)}</div>
            </div>
          </div>`;
      })
      .join("");

    return `
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Focus History</h3>
          <div class="segmented segmented-sm">
            ${Object.keys(RANGE_BUTTONS)
              .map(
                (r) =>
                  `<button type="button" class="${historyRange === r ? "active" : ""}" data-history-range="${r}">${RANGE_BUTTONS[r]}</button>`
              )
              .join("")}
          </div>
        </div>
        <div class="timer-history-stats">
          <div><div class="kpi-label">Focus time</div><div class="timer-stat-value">${totalMinutes}m</div></div>
          <div><div class="kpi-label">Completed</div><div class="timer-stat-value">${completed}</div></div>
          <div><div class="kpi-label">Stopped early</div><div class="timer-stat-value">${interrupted}</div></div>
        </div>
        ${
          sessions.length === 0
            ? `<div class="empty-state">No focus sessions ${RANGE_LABELS[historyRange]}. Complete a focus block to build your history.</div>`
            : `<div class="timer-history-list">${rows}</div>`
        }
      </div>`;
  }

  function render(container, ctx) {
    const { Store, Auth } = Deskora;
    const state = Store.getState();
    const user = Auth.getCurrentUser();
    const { escapeHtml } = Store;

    const openTasks = state.tasks.filter((t) => Store.canSeeItem(user, t) && t.status !== "done");
    const taskNameById = {};
    state.tasks.forEach((t) => (taskNameById[t.id] = t.title));

    const remaining = getRemainingSeconds();
    const circumference = 2 * Math.PI * 96;
    const progress = timerState.totalSeconds > 0 ? remaining / timerState.totalSeconds : 0;
    const mode = getMode(timerState.modeId);
    const locked = timerState.running;
    const cyclePos = timerState.focusStreak % LONG_BREAK_EVERY;

    container.innerHTML = `
      <div class="timer-layout">
        <div class="card timer-stage">
          <div class="segmented">
            ${MODES.map(
              (m) =>
                `<button type="button" class="${timerState.modeId === m.id ? "active" : ""}" data-timer-mode="${m.id}" ${locked ? "disabled" : ""}>${escapeHtml(m.label)} (${m.minutes}m)</button>`
            ).join("")}
          </div>

          <div class="timer-ring-wrap">
            <svg class="timer-ring-svg" width="220" height="220" viewBox="0 0 220 220">
              <circle class="timer-ring-bg" cx="110" cy="110" r="96"></circle>
              <circle id="timer-ring-progress" class="timer-ring-fg ${mode.type === "break" ? "is-break" : ""}" cx="110" cy="110" r="96"
                stroke-dasharray="${circumference}"
                stroke-dashoffset="${circumference * (1 - progress)}"></circle>
            </svg>
            <div class="timer-readout">
              <div id="timer-digits" class="timer-digits">${formatMMSS(remaining)}</div>
              <div class="timer-mode-label">${escapeHtml(mode.label)}</div>
            </div>
          </div>

          <div class="timer-cycle" title="Long break after ${LONG_BREAK_EVERY} focus blocks">
            ${Array.from({ length: LONG_BREAK_EVERY })
              .map((_, i) => `<span class="timer-cycle-dot ${i < cyclePos ? "done" : ""}"></span>`)
              .join("")}
            <span class="text-muted" style="font-size:12px;">${cyclePos}/${LONG_BREAK_EVERY} until long break</span>
          </div>

          <div class="timer-controls">
            <button type="button" class="btn btn-primary" id="timer-start-btn" style="min-width:120px;">
              ${timerState.running ? "Pause" : hasProgress() ? "Resume" : mode.type === "break" ? "Start Break" : "Start Focus"}
            </button>
            <button type="button" class="btn" id="timer-reset-btn" title="Discard this block without logging">Reset</button>
            <button type="button" class="btn btn-ghost" id="timer-finish-btn" title="Stop now and log the time spent">Log Now</button>
          </div>

          <div style="width:100%; max-width:360px; text-align:left; margin-top:4px;">
            <div class="form-group">
              <label for="timer-task-link">Linked Task (optional)</label>
              <select id="timer-task-link">
                <option value="">— No linked task —</option>
                ${openTasks
                  .map(
                    (t) =>
                      `<option value="${escapeHtml(t.id)}" ${timerState.linkedTaskId === t.id ? "selected" : ""}>${escapeHtml(t.title)}</option>`
                  )
                  .join("")}
              </select>
            </div>
            <div style="display:flex; gap:8px; align-items:flex-end;">
              <div class="form-group" style="flex:1; margin-bottom:0;">
                <label for="timer-custom-mins">Custom Minutes</label>
                <input id="timer-custom-mins" type="number" min="1" max="180" value="${escapeHtml(timerState.customMinutes)}" ${locked ? "disabled" : ""} />
              </div>
              <button type="button" class="btn btn-sm" id="timer-apply-custom" ${locked ? "disabled" : ""}>Set Custom</button>
            </div>
          </div>
        </div>

        ${renderHistory(user, escapeHtml, taskNameById)}
      </div>
    `;

    container.querySelectorAll("[data-timer-mode]").forEach((btn) => {
      btn.onclick = () => {
        setMode(btn.getAttribute("data-timer-mode"));
        render(container, ctx);
      };
    });

    container.querySelectorAll("[data-history-range]").forEach((btn) => {
      btn.onclick = () => {
        historyRange = btn.getAttribute("data-history-range");
        render(container, ctx);
      };
    });

    container.querySelector("#timer-start-btn").onclick = () => {
      toggleStartPause();
      render(container, ctx);
    };

    container.querySelector("#timer-reset-btn").onclick = () => {
      resetTimer();
      render(container, ctx);
    };

    container.querySelector("#timer-finish-btn").onclick = () => {
      logNow();
      render(container, ctx);
    };

    container.querySelector("#timer-task-link").onchange = (e) => {
      timerState.linkedTaskId = e.target.value;
      persist();
      notify();
    };

    container.querySelector("#timer-apply-custom").onclick = () => {
      const val = Math.max(1, Math.min(180, Number(container.querySelector("#timer-custom-mins").value) || 25));
      timerState.customMinutes = val;
      setMode("custom", val);
      render(container, ctx);
    };
  }

  /* -------------------------------- boot -------------------------------- */

  // Registered before app.js's listener (deferred scripts run in order),
  // so a block that ended while the page was closed is logged first.
  function boot() {
    if (timerState.running) {
      if (getRemainingSeconds() === 0) {
        completeSession(timerState.endsAt);
      } else {
        startTicking();
      }
    }
    updateSidebarMiniWidget();
    updateDocumentTitle();
  }

  document.addEventListener("DOMContentLoaded", boot);

  // Keep several open tabs in step.
  global.addEventListener("storage", (e) => {
    if (e.key !== TIMER_KEY) return;
    timerState = loadTimerState();
    if (timerState.running) startTicking();
    else stopTicking();
    refreshUI(true);
  });

  Deskora.Timer = {
    MODES,
    startForTask,
    getCurrent,
    subscribe,
    getSessions,
    start,
    pause,
    logNow,
  };

  Deskora.Views = Deskora.Views || {};
  Deskora.Views.Timer = {
    title: "Focus Timer",
    subtitle: "Pomodoro & deep work tracker",
    render,
  };
})(window);
