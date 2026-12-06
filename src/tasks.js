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

  function subtasks(value) {
    return (Array.isArray(value) ? value : []).flatMap((entry) => {
      const text = typeof entry === "string" ? entry : entry?.title;
      const title = typeof text === "string" ? text.trim() : "";
      return title ? [{ title, done: entry?.done === true }] : [];
    });
  }

  function applyFields(previous, changes, user, now) {
    const input = { ...previous, ...changes };
    const dueDate = isDateKey(input.dueDate) ? input.dueDate : "";
    const recurrence = recurrences.includes(input.recurrence) ? input.recurrence : "none";
    const keepAnchor = previous.dueDate === dueDate && previous.recurrence === recurrence;
    const canShare = Store.canCreateShared(user);
    return {
      ...previous,
      title: input.title.trim(),
      description: (input.description || "").trim(),
      status: Object.hasOwn(statusLabels, input.status) ? input.status : "todo",
      priority: priorities.includes(input.priority) ? input.priority : "medium",
      dueDate,
      scope: canShare ? (input.scope === "shared" ? "shared" : "personal") : previous.scope || "personal",
      assigneeId: canShare ? input.assigneeId || user.id : previous.assigneeId || user.id,
      tags: labels(input.tags),
      subtasks: subtasks(input.subtasks),
      recurrence,
      recurrenceDay: keepAnchor && previous.recurrenceDay ? previous.recurrenceDay : Number(dueDate.slice(-2)),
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
      createdAt: now.toISOString(),
    };
    task.nextOccurrenceId = next.id;
    return next;
  }

  function create(changes) {
    const user = Auth.getCurrentUser();
    if (!user || !changes.title?.trim()) return null;
    const now = new Date();
    const task = applyFields({ id: Store.uid("tsk"), ownerId: user.id, createdAt: now.toISOString() }, changes, user, now.toISOString());
    const successor = nextOccurrence(task, "todo", now);
    const next = [task, ...Store.getState().tasks];
    if (successor) next.push(successor);
    return Store.commitTasks(next, "TASK_CREATED", task.title) ? task : null;
  }

  function update(id, changes, order) {
    const user = Auth.getCurrentUser();
    const records = Store.getState().tasks;
    const previous = records.find((task) => task.id === id);
    if (!Store.canSeeItem(user, previous) || !Store.canEditItem(user, previous)) return null;
    if (Object.hasOwn(changes, "title") && !changes.title?.trim()) return null;

    const now = new Date();
    const task = applyFields(previous, changes, user, now.toISOString());
    const successor = nextOccurrence(task, previous.status, now);
    const next = records.map((record) => record.id === id ? task : record);
    if (order) {
      next.splice(next.indexOf(task), 1);
      const before = next.findIndex((record) => record.id === order.beforeId && record.status === task.status);
      const last = next.findLastIndex((record) => record.status === task.status);
      next.splice(before >= 0 ? before : last >= 0 ? last + 1 : next.length, 0, task);
    }
    if (successor) next.push(successor);
    return Store.commitTasks(next, "TASK_UPDATED", task.title) ? task : null;
  }

  function remove(id) {
    const user = Auth.getCurrentUser();
    const records = Store.getState().tasks;
    const task = records.find((record) => record.id === id);
    if (!Store.canSeeItem(user, task) || !Store.canDeleteItem(user, task)) return false;
    return Store.commitTasks(records.filter((record) => record.id !== id), "TASK_DELETED", task.title);
  }

  global.Deskora.Tasks = { statusLabels, priorities, recurrences, visible, isOpen, isDateKey, isOverdue, labels, subtasks, create, update, remove };
})(window);
