/* Deskora — Daily planning rules and on-device scheduling */
(function (global) {
  "use strict";

  const { Store, Tasks, TaskAssistant } = global.Deskora;
  const MINUTE = 60_000;
  const FOCUS_MINUTES = 25;
  const FOCUS_DURATION = FOCUS_MINUTES * MINUTE;
  const MAX_TASKS = 3;

  function taskBucket(task, today) {
    if (Tasks.isOverdue(task, today)) return 0;
    return task.dueDate === today ? 1 : 2;
  }

  function selectTasks(user, tasks, today) {
    return tasks.filter((task) => Tasks.isOpen(task) && Store.canSeeItem(user, task))
      .sort((first, second) => taskBucket(first, today) - taskBucket(second, today)
        || Tasks.priorities.indexOf(second.priority) - Tasks.priorities.indexOf(first.priority)
        || (first.dueDate || "9999").localeCompare(second.dueDate || "9999")
        || first.id.localeCompare(second.id))
      .slice(0, MAX_TASKS);
  }

  function shiftDay(day, days) {
    const shifted = new Date(day);
    shifted.setDate(shifted.getDate() + days);
    shifted.setHours(0, 0, 0, 0);
    return shifted;
  }

  function eventTime(day, time) {
    const match = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(time || "");
    if (!match || Number(match[1]) > 23 || Number(match[2]) > 59 || Number(match[3] || 0) > 59) return null;
    const date = new Date(day);
    return date.setHours(Number(match[1]), Number(match[2]), Number(match[3] || 0), 0);
  }

  function eventRange(event, day) {
    const nextDay = shiftDay(day, 1);
    const start = eventTime(day, event.startTime);
    if (start === null) return [day.getTime(), nextDay.getTime()];

    const end = eventTime(day, event.endTime);
    if (end === null) return [start, nextDay.getTime()];
    if (end < start) return [start, eventTime(nextDay, event.endTime)];
    return [start, Math.max(end, start + MINUTE)];
  }

  function freeRanges(user, events, today, day, nextDay, now) {
    const yesterday = shiftDay(day, -1);
    const yesterdayKey = Store.toISODate(yesterday);
    const dayEnd = nextDay.getTime();
    const busy = events.filter((event) => (event.date === today || event.date === yesterdayKey) && Store.canSeeItem(user, event))
      .map((event) => eventRange(event, event.date === today ? day : yesterday))
      .sort(([first], [second]) => first - second);

    const free = [];
    let cursor = Math.ceil(now.getTime() / MINUTE) * MINUTE;
    for (const [start, end] of busy) {
      if (end <= cursor || start >= dayEnd) continue;
      if (start - cursor >= FOCUS_DURATION) free.push([cursor, start]);
      cursor = Math.max(cursor, Math.ceil(end / MINUTE) * MINUTE);
    }
    if (dayEnd - cursor >= FOCUS_DURATION) free.push([cursor, dayEnd]);
    return free;
  }

  function snapshot(user, state, now) {
    const day = new Date(now);
    day.setHours(0, 0, 0, 0);
    const today = Store.toISODate(now);
    const nextDay = shiftDay(day, 1);
    return {
      today,
      dayStart: day.getTime(),
      tasks: selectTasks(user, state.tasks, today),
      free: freeRanges(user, state.events, today, day, nextDay, now),
    };
  }

  function firstStarts(free, limit) {
    const starts = [];
    for (const [start, end] of free) {
      for (let slot = start; slot + FOCUS_DURATION <= end && starts.length < limit; slot += FOCUS_DURATION) {
        starts.push(slot);
      }
      if (starts.length === limit) break;
    }
    return starts;
  }

  function validateStarts(result, { dayStart, free }, expected) {
    const offsets = result?.starts;
    if (!Array.isArray(offsets) || offsets.length !== expected || !offsets.every(Number.isSafeInteger)) return null;

    const starts = offsets.map((offset) => dayStart + offset * MINUTE);
    for (const [index, start] of starts.entries()) {
      if (index && start < starts[index - 1] + FOCUS_DURATION) return null;
      if (!free.some(([from, until]) => start >= from && start + FOCUS_DURATION <= until)) return null;
    }
    return starts;
  }

  function makePlan({ today, tasks }, starts, kind) {
    return {
      today,
      kind,
      items: tasks.map((task, index) => ({
        task,
        block: index < starts.length ? { start: starts[index], end: starts[index] + FOCUS_DURATION } : null,
      })),
    };
  }

  async function buildPlan(user, { readState = Store.getState, clock = () => new Date() } = {}) {
    const initial = snapshot(user, readState(), clock());
    const expected = firstStarts(initial.free, initial.tasks.length).length;
    if (!expected) return makePlan(initial, [], "basic");

    let proposal;
    try {
      proposal = await TaskAssistant.promptOnDevice(
        "Schedule focus blocks in the supplied free windows. Return exactly the requested number of ascending integer start minutes. Keep every whole block within one free window and leave a few minutes between blocks when practical.",
        JSON.stringify({ count: expected, duration: FOCUS_MINUTES, free: initial.free.map(([start, end]) => [
          (start - initial.dayStart) / MINUTE, Math.floor((end - initial.dayStart) / MINUTE),
        ]) }),
        { type: "object", properties: { starts: { type: "array", items: { type: "integer" }, minItems: expected, maxItems: expected } }, required: ["starts"] },
      );
    } catch {
      proposal = null;
    }

    // The workspace and today's free time can change while the model is running.
    const current = snapshot(user, readState(), clock());
    const basic = firstStarts(current.free, current.tasks.length);
    const suggested = current.today === initial.today && basic.length ? validateStarts(proposal, current, basic.length) : null;
    return suggested ? makePlan(current, suggested, "ai") : makePlan(current, basic, "basic");
  }

  global.Deskora.DayPlanner = { buildPlan };
})(window);
