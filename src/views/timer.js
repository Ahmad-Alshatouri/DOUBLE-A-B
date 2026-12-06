/* ==========================================================================
   Deskora v1 — Focus Timer (Backend Sync + RBAC)
   ========================================================================== */

(function (global) {
  "use strict";

  const Deskora = (global.Deskora = global.Deskora || {});

  const MODES = [
    { id: "pomodoro", label: "Pomodoro", minutes: 25 },
    { id: "deep", label: "Deep Work", minutes: 50 },
    { id: "short", label: "Short Break", minutes: 5 },
    { id: "long", label: "Long Break", minutes: 15 },
  ];

  const timerState = {
    modeId: "pomodoro",
    customMinutes: 25,
    totalSeconds: 25 * 60,
    remainingSeconds: 25 * 60,
    running: false,
    linkedTaskId: "",
    intervalId: null,
  };

  function formatMMSS(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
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
    } catch (e) {}
  }

  function updateSidebarMiniWidget() {
    const widget = document.getElementById("sidebar-timer-widget");
    const clock = document.getElementById("sidebar-timer-clock");
    const modeEl = document.getElementById("sidebar-timer-mode");
    if (!widget || !clock || !modeEl) return;

    const currentMode = MODES.find((m) => m.id === timerState.modeId) || { label: "Custom" };
    if (timerState.running || timerState.remainingSeconds < timerState.totalSeconds) {
      widget.classList.remove("hidden");
      clock.textContent = formatMMSS(timerState.remainingSeconds);
      modeEl.textContent = timerState.running ? currentMode.label : `${currentMode.label} (Paused)`;
    } else {
      widget.classList.add("hidden");
    }
  }

  function tick() {
    if (!timerState.running) return;
    if (timerState.remainingSeconds > 0) {
      timerState.remainingSeconds -= 1;
      syncLiveDOM();
      updateSidebarMiniWidget();
      if (timerState.remainingSeconds === 0) {
        completeSession();
      }
    }
  }

  async function completeSession() {
    stopInterval();
    timerState.running = false;
    playChime();

    const { Store, Auth } = Deskora;
    const user = Auth.getCurrentUser();
    const modeObj = MODES.find((m) => m.id === timerState.modeId);
    const label = modeObj ? modeObj.label : "Custom Focus";
    const mins = Math.round(timerState.totalSeconds / 60);

    if (
      user &&
      Store.canWrite(user) &&
      (timerState.modeId === "pomodoro" || timerState.modeId === "deep" || timerState.modeId === "custom")
    ) {
      try {
        if (Store.isBackendMode()) {
          await Store.api("POST", "/api/timer-sessions", {
            mode: label,
            minutes: mins,
            taskId: timerState.linkedTaskId || null,
          });
          await Store.syncWorkspace();
        } else {
          const local = Store.ensureLocalFallback();
          local.timerSessions.unshift({
            id: Store.uid("tmr"),
            userId: user.id,
            mode: label,
            minutes: mins,
            taskId: timerState.linkedTaskId || null,
            completedAt: new Date().toISOString(),
          });
          Store.saveLocalFallback(local);
          await Store.syncWorkspace();
        }
      } catch (err) {
        Store.showToast(err.message, "warning");
      }
    }

    Store.showToast(`${label} (${mins}m) complete!`, "success");
    resetTimer();
    if (Deskora.App && Deskora.App.getCurrentView() === "timer") {
      Deskora.App.rerender();
    }
  }

  function startInterval() {
    if (timerState.intervalId) return;
    timerState.intervalId = setInterval(tick, 1000);
  }

  function stopInterval() {
    if (timerState.intervalId) {
      clearInterval(timerState.intervalId);
      timerState.intervalId = null;
    }
  }

  function setMode(modeId, minutes) {
    stopInterval();
    timerState.running = false;
    timerState.modeId = modeId;
    const mins = minutes || (MODES.find((m) => m.id === modeId) || { minutes: 25 }).minutes;
    timerState.totalSeconds = mins * 60;
    timerState.remainingSeconds = mins * 60;
    updateSidebarMiniWidget();
  }

  function toggleStartPause() {
    timerState.running = !timerState.running;
    if (timerState.running) startInterval();
    else stopInterval();
    updateSidebarMiniWidget();
  }

  function resetTimer() {
    stopInterval();
    timerState.running = false;
    timerState.remainingSeconds = timerState.totalSeconds;
    updateSidebarMiniWidget();
  }

  function syncLiveDOM() {
    const digitsEl = document.getElementById("timer-digits");
    const ringEl = document.getElementById("timer-ring-progress");
    if (digitsEl) digitsEl.textContent = formatMMSS(timerState.remainingSeconds);
    if (ringEl) {
      const r = 96;
      const circumference = 2 * Math.PI * r;
      const progress = timerState.totalSeconds > 0 ? timerState.remainingSeconds / timerState.totalSeconds : 0;
      ringEl.style.strokeDasharray = `${circumference}`;
      ringEl.style.strokeDashoffset = `${circumference * (1 - progress)}`;
    }
  }

  function render(container, ctx) {
    const { Store, Auth } = Deskora;
    const state = Store.getState();
    const user = Auth.getCurrentUser();
    const { escapeHtml, formatRelativeTime } = Store;
    const canWrite = Store.canWrite(user);

    const openTasks = state.tasks.filter((item) => Store.canSeeItem(user, item) && item.status !== "done");
    const mySessions = state.timerSessions.filter((s) => s.userId === user.id);
    const totalMinutes = mySessions.reduce((sum, s) => sum + (Number(s.minutes) || 0), 0);

    const taskNameById = {};
    state.tasks.forEach((item) => (taskNameById[item.id] = item.title));

    const r = 96;
    const circumference = 2 * Math.PI * r;
    const progress = timerState.totalSeconds > 0 ? timerState.remainingSeconds / timerState.totalSeconds : 0;
    const modeLabel = (MODES.find((m) => m.id === timerState.modeId) || { label: "Custom" }).label;

    container.innerHTML = `
      <div class="timer-layout">
        <div class="card timer-stage">
          <div class="segmented">
            ${MODES.map(
              (m) =>
                `<button type="button" class="${timerState.modeId === m.id ? "active" : ""}" data-timer-mode="${m.id}">${escapeHtml(m.label)} (${m.minutes}m)</button>`
            ).join("")}
          </div>

          <div class="timer-ring-wrap">
            <svg class="timer-ring-svg" width="220" height="220" viewBox="0 0 220 220">
              <circle class="timer-ring-bg" cx="110" cy="110" r="${r}"></circle>
              <circle id="timer-ring-progress" class="timer-ring-fg" cx="110" cy="110" r="${r}"
                stroke-dasharray="${circumference}"
                stroke-dashoffset="${circumference * (1 - progress)}"></circle>
            </svg>
            <div class="timer-readout">
              <div id="timer-digits" class="timer-digits">${formatMMSS(timerState.remainingSeconds)}</div>
              <div class="timer-mode-label">${escapeHtml(modeLabel)}</div>
            </div>
          </div>

          <div class="timer-controls">
            <button type="button" class="btn btn-primary" id="timer-start-btn" style="min-width:120px;">
              ${timerState.running ? "Pause" : timerState.remainingSeconds < timerState.totalSeconds ? "Resume" : "Start Focus"}
            </button>
            <button type="button" class="btn" id="timer-reset-btn">Reset</button>
            ${canWrite ? `<button type="button" class="btn btn-ghost" id="timer-finish-btn">Log Now</button>` : ""}
          </div>

          <div style="width:100%; max-width:360px; text-align:left; margin-top:4px;">
            <div class="form-group">
              <label for="timer-task-link">Linked Task</label>
              <select id="timer-task-link">
                <option value="">— None —</option>
                ${openTasks
                  .map(
                    (item) =>
                      `<option value="${escapeHtml(item.id)}" ${timerState.linkedTaskId === item.id ? "selected" : ""}>${escapeHtml(item.title)}</option>`
                  )
                  .join("")}
              </select>
            </div>
            <div style="display:flex; gap:8px; align-items:flex-end;">
              <div class="form-group" style="flex:1; margin-bottom:0;">
                <label for="timer-custom-mins">Custom Minutes</label>
                <input id="timer-custom-mins" type="number" min="1" max="180" value="${escapeHtml(timerState.customMinutes)}" />
              </div>
              <button type="button" class="btn btn-sm" id="timer-apply-custom">Set Custom</button>
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Focus History</h3>
            <span class="badge badge-accent">${totalMinutes} mins total</span>
          </div>
          ${
            mySessions.length === 0
              ? `<div class="empty-state">No logged focus sessions yet.</div>`
              : `<div style="display:flex; flex-direction:column; gap:8px;">
                  ${mySessions
                    .slice(0, 12)
                    .map(
                      (s) => `
                      <div style="display:flex; align-items:center; justify-content:space-between; padding:9px 11px; border:1px solid var(--border); border-radius:var(--radius-sm);">
                        <div>
                          <div style="font-weight:600; font-size:13px;">${escapeHtml(s.mode)} · ${escapeHtml(s.minutes)}m</div>
                          <div class="text-muted" style="font-size:12px;">${s.taskId && taskNameById[s.taskId] ? escapeHtml(taskNameById[s.taskId]) : "General focus"}</div>
                        </div>
                        <span class="text-muted" style="font-size:11.5px;">${escapeHtml(formatRelativeTime(s.completedAt))}</span>
                      </div>
                    `
                    )
                    .join("")}
                </div>`
          }
        </div>
      </div>
    `;

    container.querySelectorAll("[data-timer-mode]").forEach((btn) => {
      btn.onclick = () => {
        setMode(btn.getAttribute("data-timer-mode"));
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

    const finBtn = container.querySelector("#timer-finish-btn");
    if (finBtn) finBtn.onclick = () => completeSession();

    container.querySelector("#timer-task-link").onchange = (e) => {
      timerState.linkedTaskId = e.target.value;
    };

    container.querySelector("#timer-apply-custom").onclick = () => {
      const val = Math.max(1, Math.min(180, Number(container.querySelector("#timer-custom-mins").value) || 25));
      timerState.customMinutes = val;
      setMode("custom", val);
      render(container, ctx);
    };
  }

  Deskora.Views = Deskora.Views || {};
  Deskora.Views.Timer = {
    get title() {
      return Deskora.I18n.t("nav_timer");
    },
    get subtitle() {
      return Deskora.I18n.t("timer_subtitle");
    },
    render,
  };
})(window);
