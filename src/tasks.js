/* Deskora — Task state and recurring schedules */
(function (global) {
  "use strict";

  const { Auth, Store } = global.Deskora;
  const statusLabels = { todo: "To Do", in_progress: "In Progress", done: "Done" };
  const priorities = ["low", "medium", "high", "urgent"];
  const recurrences = ["none", "daily", "weekly", "monthly", "yearly"];

  function visible(user) {
    return Store.getState().tasks.filter((task) => Store.canSeeItem(user, task));
  }

  function isOpen(task) {
    return task.status !== "done";
  }

  function statusLabel(status) {
    return global.Deskora.I18n.t(Object.hasOwn(statusLabels, status) ? status : "todo");
  }

  function boardOrder(tasks) {
    return tasks.slice().sort((a, b) => (a.boardOrder ?? Infinity) - (b.boardOrder ?? Infinity));
  }

  function isDateKey(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }

  function isOverdue(task, today = Store.toISODate(new Date())) {
    return isOpen(task) && isDateKey(task.dueDate) && task.dueDate < today;
  }

  function labels(value) {
    const seen = new Set();
    return (Array.isArray(value) ? value : []).flatMap((label) => {
      const text = typeof label === "string" ? label.trim() : "";
      const key = text.toLowerCase();
      if (!key || seen.has(key)) return [];
      seen.add(key);
      return [text];
    });
  }

  function idList(value) {
    const seen = new Set();
    return (Array.isArray(value) ? value : []).flatMap((item) => {
      const text = typeof item === "string" ? item.trim() : "";
      if (!text || seen.has(text)) return [];
      seen.add(text);
      return [text];
    });
  }

  function subtasks(value) {
    return (Array.isArray(value) ? value : []).flatMap((entry) => {
      const text = typeof entry === "string" ? entry : entry?.title;
      const title = typeof text === "string" ? text.trim() : "";
      return title ? [{ title, done: entry?.done === true }] : [];
    });
  }

  function applyFields(previous, changes, now) {
    const input = { ...previous, ...changes };
    const dueDate = isDateKey(input.dueDate) ? input.dueDate : "";
    const recurrence = recurrences.includes(input.recurrence) ? input.recurrence : "none";
    const keepAnchor = previous.dueDate === dueDate && previous.recurrence === recurrence;
    const status = Object.hasOwn(statusLabels, input.status) ? input.status : "todo";
    return {
      ...previous,
      title: input.title.trim(),
      description: (input.description || "").trim(),
      status,
      priority: priorities.includes(input.priority) ? input.priority : "medium",
      dueDate,
      scope: input.scope === "personal" ? "personal" : "shared",
      assigneeId: input.assigneeId ?? null,
      tags: labels(input.tags),
      linkedNoteIds: idList(input.linkedNoteIds),
      linkedFileIds: idList(input.linkedFileIds),
      subtasks: subtasks(input.subtasks),
      recurrence,
      recurrenceDay: keepAnchor && previous.recurrenceDay ? previous.recurrenceDay : Number(dueDate.slice(-2)),
      boardOrder: previous.status === status ? previous.boardOrder : null,
      completedAt: status === "done" ? previous.completedAt || now : null,
      updatedAt: now,
    };
  }

  function nextDueDate(dateKey, recurrence, anchorDay) {
    const date = new Date(`${dateKey}T00:00:00Z`);
    if (recurrence === "daily" || recurrence === "weekly") {
      date.setUTCDate(date.getUTCDate() + (recurrence === "weekly" ? 7 : 1));
    } else {
      date.setUTCDate(1);
      date.setUTCMonth(date.getUTCMonth() + (recurrence === "yearly" ? 12 : 1));
      const end = new Date(date);
      end.setUTCMonth(end.getUTCMonth() + 1, 0);
      date.setUTCDate(Math.min(anchorDay, end.getUTCDate()));
    }
    return date.toISOString().slice(0, 10);
  }

  function nextOccurrence(task, previousStatus, now) {
    if (previousStatus === "done" || isOpen(task) || task.recurrence === "none" || task.nextOccurrenceId) return null;
    const date = task.dueDate || Store.toISODate(now);
    const anchor = task.recurrenceDay || Number(date.slice(-2));
    const dueDate = nextDueDate(date, task.recurrence, anchor);
    if (!isDateKey(dueDate)) return null;
    const next = {
      ...task,
      id: Store.uid("tsk"),
      status: "todo",
      dueDate,
      subtasks: task.subtasks.map(({ title }) => ({ title, done: false })),
      recurrenceDay: anchor,
      nextOccurrenceId: "",
      boardOrder: null,
      completedAt: null,
      comments: [],
      createdAt: now.toISOString(),
    };
    task.nextOccurrenceId = next.id;
    return next;
  }

  async function saveLocal(local, tasks) {
    if (!Store.saveLocalFallback({ ...local, tasks })) throw new Error("Deskora could not save your tasks to browser storage.");
    await Store.syncWorkspace();
  }

  async function create(changes) {
    const user = Auth.getCurrentUser();
    if (!Store.canWrite(user) || !changes.title?.trim()) throw new Error("Task creation requires write access and a title.");
    const now = new Date();
    if (Store.isBackendMode()) {
      const created = await Store.api("POST", "/api/tasks", { ...changes, completionDate: Store.toISODate(now) });
      await Store.syncWorkspace();
      return created;
    }
    const local = Store.ensureLocalFallback();
    const task = applyFields({ id: Store.uid("tsk"), ownerId: user.id, assigneeId: user.id, comments: [], createdAt: now.toISOString() }, changes, now.toISOString());
    const successor = nextOccurrence(task, "todo", now);
    const next = [task, ...local.tasks];
    if (successor) next.push(successor);
    await saveLocal(local, next);
    return task;
  }

  async function update(id, changes, order) {
    const user = Auth.getCurrentUser();
    const local = Store.isBackendMode() ? null : Store.ensureLocalFallback();
    const records = local ? local.tasks : Store.getState().tasks;
    const previous = records.find((task) => task.id === id);
    if (!Store.canSeeItem(user, previous) || !Store.canEditItem(user, previous)) throw new Error("You do not have permission to edit this task.");
    if (Object.hasOwn(changes, "title") && !changes.title?.trim()) throw new Error("Task title is required.");

    const now = new Date();
    if (!local) {
      const payload = { ...changes, completionDate: Store.toISODate(now) };
      if (order) payload.boardBeforeId = order.beforeId ?? null;
      await Store.api("PATCH", `/api/tasks/${encodeURIComponent(id)}`, payload);
      await Store.syncWorkspace();
      return Store.getState().tasks.find((record) => record.id === id) || { ...previous, ...changes };
    }
    const task = applyFields(previous, changes, now.toISOString());
    const successor = nextOccurrence(task, previous.status, now);
    let next = records.map((record) => record.id === id ? task : record);
    if (order) {
      const column = boardOrder(next.filter((record) => record.id !== id && record.status === task.status));
      const before = column.findIndex((record) => record.id === order.beforeId && Store.canSeeItem(user, record));
      column.splice(before < 0 ? column.length : before, 0, task);
      const ranks = new Map(column.map((record, index) => [record.id, index + 1]));
      next = next.map((record) => ranks.has(record.id) ? { ...record, boardOrder: ranks.get(record.id) } : record);
    }
    if (successor) next.push(successor);
    await saveLocal(local, next);
    return task;
  }

  async function remove(id) {
    const user = Auth.getCurrentUser();
    const local = Store.isBackendMode() ? null : Store.ensureLocalFallback();
    const records = local ? local.tasks : Store.getState().tasks;
    const task = records.find((record) => record.id === id);
    if (!Store.canSeeItem(user, task) || !Store.canDeleteItem(user, task)) throw new Error("You do not have permission to delete this task.");
    if (local) await saveLocal(local, records.filter((record) => record.id !== id));
    else {
      await Store.api("DELETE", `/api/tasks/${encodeURIComponent(id)}`);
      await Store.syncWorkspace();
    }
  }

  global.Deskora.Tasks = { statusLabels, statusLabel, boardOrder, priorities, recurrences, visible, isOpen, isDateKey, isOverdue, labels, subtasks, create, update, remove };
})(window);
