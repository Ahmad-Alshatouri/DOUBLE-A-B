const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const member = { id: "member", role: "member" };
const today = "2026-12-13";
const morning = new Date(2026, 11, 13, 9, 0, 40);
const open = (id, dueDate, priority, extra) => ({ id, title: id, dueDate, priority, status: "todo", scope: "shared", ...extra });
const event = (startTime, endTime, extra) => ({ startTime, endTime, date: today, scope: "shared", ...extra });

function runtime({ model, timeout = setTimeout } = {}) {
  const storage = new Map();
  const context = vm.createContext({
    Date, Intl, AbortController, console, setTimeout: timeout, clearTimeout,
    setInterval: () => 1, clearInterval() {}, addEventListener() {},
    document: { addEventListener() {}, getElementById: () => null },
    localStorage: { getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    LanguageModel: model,
  });
  context.window = context;
  function load(file) {
    vm.runInContext(readFileSync(path.join(__dirname, "..", "src", file), "utf8"), context, { filename: file });
    return context.Deskora;
  }
  ["store.js", "auth.js", "tasks.js", "task-assistant.js", "day-planner.js"].forEach(load);
  return { ...context.Deskora, load, storage };
}

function workspace() {
  return {
    tasks: [
      open("due-now", today, "urgent"),
      open("older-medium", "2026-12-11", "medium"),
      open("overdue-high", "2026-12-12", "high"),
      open("future-urgent", "2026-12-14", "urgent"),
      open("due-now-low", today, "low"),
      open("finished", "2026-12-10", "urgent", { status: "done" }),
      open("private", "2026-12-10", "urgent", { scope: "personal", ownerId: "someone-else" }),
    ],
    events: [
      event("08:55", "09:20"), event("09:10", "09:45"), event("10:10", "10:40"),
      event("09:45", "11:00", { scope: "personal", ownerId: "someone-else" }),
      event("", "", { date: "2026-12-14" }),
    ],
  };
}

function build(planner, state, now = morning) {
  return planner.buildPlan(member, { readState: () => state, clock: () => now });
}

function blockMinutes(plan) {
  const minuteOfDay = (instant) => {
    const date = new Date(instant);
    return date.getHours() * 60 + date.getMinutes();
  };
  return Array.from(plan.items, ({ block }) => block && [minuteOfDay(block.start), minuteOfDay(block.end)]);
}

function modelWith(starts) {
  return {
    availability: async () => "available",
    create: async () => ({ prompt: async () => JSON.stringify({ starts }), destroy() {} }),
  };
}

test("criterion 1 — ranks up to three visible, open tasks by deadline bucket and priority", async () => {
  const { DayPlanner } = runtime();
  const plan = await build(DayPlanner, workspace());
  assert.deepEqual(Array.from(plan.items, ({ task }) => task.id), ["overdue-high", "older-medium", "due-now"]);

  const withoutOverdue = workspace();
  withoutOverdue.tasks = withoutOverdue.tasks.filter((task) => !task.dueDate || task.dueDate >= today);
  const dueAndFuture = await build(DayPlanner, withoutOverdue);
  assert.deepEqual(Array.from(dueAndFuture.items, ({ task }) => task.id), ["due-now", "due-now-low", "future-urgent"]);

  const noTasks = await build(DayPlanner, { tasks: [open("done", today, "high", { status: "done" })], events: [] });
  assert.equal(noTasks.items.length, 0);
});

test("criterion 2 — finds 25-minute slots around overlapping commitments", async () => {
  const { DayPlanner } = runtime();
  const plan = await build(DayPlanner, workspace());
  assert.deepEqual(blockMinutes(plan), [[585, 610], [640, 665], [665, 690]]);
  for (const { block } of plan.items) assert.equal(block.end - block.start, 25 * 60_000);
});

test("criterion 2 — honors all-day, overnight, and end-of-day limits", async () => {
  const { DayPlanner } = runtime();
  const tasks = workspace().tasks;
  const allDay = await build(DayPlanner, { tasks, events: [event("", "")] });
  assert.deepEqual(blockMinutes(allDay), [null, null, null]);

  const overnight = await build(DayPlanner, { tasks, events: [event("23:00", "01:00", { date: "2026-12-12" })] }, new Date(2026, 11, 13, 0, 5));
  assert.deepEqual(blockMinutes(overnight)[0], [60, 85]);

  const late = await build(DayPlanner, { tasks, events: [] }, new Date(2026, 11, 13, 23, 35));
  assert.deepEqual(blockMinutes(late), [[1415, 0], null, null]);
  assert.equal(new Date(late.items[0].block.end).getDate(), 14);
});

test("criterion 2 — starting a planned block switches an idle 50-minute timer to 25 minutes", () => {
  const app = runtime();
  app.Store.setCurrentUser(member);
  app.storage.set("deskora_timer_state_v1", JSON.stringify({ modeId: "deep", totalSeconds: 3000, remainingSeconds: 3000 }));
  const { Timer } = app.load("views/timer.js");
  Timer.startForTask("planned-task", { duration: 25 });
  const session = Timer.getCurrent();
  assert.equal(session.running, true);
  assert.equal(session.modeId, "pomodoro");
  assert.equal(session.totalSeconds, 1500);
  assert.equal(session.taskId, "planned-task");

  Timer.startForTask("other-task", { duration: 25 });
  assert.equal(Timer.getCurrent().taskId, "planned-task");
});

test("criterion 3 — shows the same basic plan when the model is unavailable, errors or returns an invalid schedule", async () => {
  const models = [undefined, { availability: async () => { throw Error("offline"); } }, modelWith([580, 605, 630])];
  for (const model of models) {
    const { DayPlanner } = runtime({ model });
    const plan = await build(DayPlanner, workspace());
    assert.equal(plan.kind, "basic");
    assert.deepEqual(blockMinutes(plan), [[585, 610], [640, 665], [665, 690]]);
  }
});

test("criterion 3 — a stalled model times out and releases the session", async () => {
  let signal;
  let released = false;
  const model = {
    availability: async () => "available",
    create: async (options) => ({
      prompt: () => { signal = options.signal; return new Promise(() => {}); },
      destroy: () => { released = true; },
    }),
  };
  const { DayPlanner } = runtime({ model, timeout: (handler, ms) => setTimeout(handler, Math.min(ms, 25)) });
  const plan = await build(DayPlanner, workspace());
  assert.equal(plan.kind, "basic");
  assert.equal(signal.aborted, true);
  assert.equal(released, true);
  assert.deepEqual(blockMinutes(plan), [[585, 610], [640, 665], [665, 690]]);
});

test("keeps a valid AI schedule while enforcing the same ranked task list", async () => {
  const { DayPlanner } = runtime({ model: modelWith([641, 672, 700]) });
  const plan = await build(DayPlanner, workspace());
  assert.equal(plan.kind, "ai");
  assert.deepEqual(Array.from(plan.items, ({ task }) => task.id), ["overdue-high", "older-medium", "due-now"]);
  assert.deepEqual(blockMinutes(plan), [[641, 666], [672, 697], [700, 725]]);
});
