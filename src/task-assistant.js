/* Deskora — On-device task assistance with a local rules fallback */
(function (global) {
  "use strict";

  const { isDateKey, priorities: PRIORITIES, recurrences: RECURRENCES } = global.Deskora.Tasks;
  const todayKey = global.Deskora.Store.toISODate;

  const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONTHS = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  const INPUT_RECURRENCES = ['', ...RECURRENCES.filter((recurrence) => recurrence !== 'none')];
  const FREQUENCIES = {
    day: 'daily', daily: 'daily', week: 'weekly', weekly: 'weekly',
    month: 'monthly', monthly: 'monthly', year: 'yearly', yearly: 'yearly', annually: 'yearly',
  };
  const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
  const WEEKDAY_PATTERN = abbreviatedNames(WEEKDAYS);
  const MONTH_PATTERN = abbreviatedNames(MONTHS);
  const DATE_PREFIX = '\\b(?:due(?:\\s+(?:on|by))?|by|on|before|starting(?:\\s+on)?)\\s+';
  const DAY_NUMBER = '(\\d{1,2})(?:st|nd|rd|th)?';

  const DATE_RULES = [
    ['(\\d{4}-\\d{2}-\\d{2})', ([, date]) => date],
    [`(${MONTH_PATTERN})\\.?\\s+${DAY_NUMBER}(?:[,]?\\s+(\\d{4}))?`,
      ([, month, day, year], today) => namedDate(month, day, year, today)],
    [`${DAY_NUMBER}\\s+(${MONTH_PATTERN})(?:[,]?\\s+(\\d{4}))?`,
      ([, day, month, year], today) => namedDate(month, day, year, today)],
    ['(the day after tomorrow|day after tomorrow|tomorrow|today|tonight)',
      ([, relative], today) => relativeDate(relative, today)],
    [`in\\s+(\\d+|a|an|${NUMBER_WORDS.join('|')})\\s+(day|week|month|year)s?`,
      ([, amount, unit], today) => dateFrom(today, parseAmount(amount), unit.toLowerCase())],
    ['next\\s+(week|month|year)', ([, unit], today) => dateFrom(today, 1, unit.toLowerCase())],
    ['(?:this\\s+)?weekend', (match, today) => nextWeekday(today, 6)],
    [`(?:(this|next)\\s+)?(${WEEKDAY_PATTERN})`,
      ([, modifier, weekday], today) => nextWeekday(today, nameIndex(WEEKDAYS, weekday), modifier?.toLowerCase() === 'next')],
    ['the\\s+(\\d{1,2})(?:st|nd|rd|th)', ([, day], today) => nextDayOfMonth(Number(day), today)],
  ].map(([fragment, resolve]) => ({
    explicit: new RegExp(`${DATE_PREFIX}${fragment}\\b(?!['’])`, 'i'),
    inferred: new RegExp(`\\b${fragment}\\b(?!['’])`, 'i'),
    resolve,
  }));

  function abbreviatedNames(names) {
    return names.flatMap((name) => [name, name.slice(0, 3)]).join('|');
  }

  function nameIndex(names, abbreviation) {
    const prefix = abbreviation.toLowerCase().slice(0, 3);
    return names.findIndex((name) => name.toLowerCase().startsWith(prefix));
  }

  function dateFrom(today, amount, unit) {
    if (unit === 'day' || unit === 'week') {
      return daysFrom(today, amount * (unit === 'week' ? 7 : 1));
    }

    const months = amount * (unit === 'year' ? 12 : 1);
    const month = new Date(today.getFullYear(), today.getMonth() + months, 1, 12);
    const endOfMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0, 12).getDate();
    month.setDate(Math.min(today.getDate(), endOfMonth));
    return todayKey(month);
  }

  function daysFrom(today, days) {
    return todayKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() + days, 12));
  }

  function relativeDate(relative, today) {
    const phrase = relative.toLowerCase();
    if (phrase.includes('after')) return daysFrom(today, 2);
    if (phrase === 'tomorrow') return daysFrom(today, 1);
    return todayKey(today);
  }

  function nextWeekday(today, weekday, followingWeek = false) {
    const offset = (weekday - today.getDay() + 7) % 7;
    if (!followingWeek) return daysFrom(today, offset);

    const elapsedThisWeek = (today.getDay() + 6) % 7;
    const targetInWeek = (weekday + 6) % 7;
    return daysFrom(today, 7 - elapsedThisWeek + targetInWeek);
  }

  function nextDayOfMonth(day, today) {
    if (day < 1 || day > 31) return '';
    const offset = day < today.getDate() ? 1 : 0;
    const date = new Date(today.getFullYear(), today.getMonth() + offset, day, 12);
    if (date.getDate() !== day) date.setDate(day);
    return todayKey(date);
  }

  function namedDate(month, day, year, today) {
    const monthNumber = String(nameIndex(MONTHS, month) + 1).padStart(2, '0');
    const dateSuffix = `${monthNumber}-${day.padStart(2, '0')}`;
    if (year) return `${year}-${dateSuffix}`;
    const todayDate = todayKey(today);
    const sameYear = `${today.getFullYear()}-${dateSuffix}`;
    return sameYear >= todayDate ? sameYear : `${today.getFullYear() + 1}-${dateSuffix}`;
  }

  function parseAmount(amount) {
    if (/^an?$/i.test(amount)) return 1;
    return /^\d+$/.test(amount) ? Number(amount) : NUMBER_WORDS.indexOf(amount.toLowerCase());
  }

  function removeClause(input, match) {
    return `${input.slice(0, match.index)} ${input.slice(match.index + match[0].length)}`;
  }

  function collectLabels(input) {
    const labels = [];
    const title = input.replace(/(^|[\s,])#([\p{L}\p{N}_-]+)/gu, (match, separator, label) => {
      labels.push(label);
      return separator;
    });

    return { title, labels: uniqueText(labels, 12, 48) };
  }

  function extractRecurrence(input, today) {
    const weekday = input.match(new RegExp(`\\bevery\\s+(${WEEKDAY_PATTERN})\\b`, 'i'));
    if (weekday) {
      return {
        title: removeClause(input, weekday),
        recurrence: 'weekly',
        recurrenceStart: nextWeekday(today, nameIndex(WEEKDAYS, weekday[1])),
      };
    }

    const interval = input.match(/\b(?:every\s+(day|week|month|year)|(?:(?:repeat(?:s|ing)?|recurs?)\s+)?(daily|weekly|monthly|yearly|annually)(?=\s*(?:[,.!;]|$|(?:on|by|starting|due)\b)))/i);
    if (!interval) return { title: input, recurrence: '', recurrenceStart: '' };

    return {
      title: removeClause(input, interval),
      recurrence: FREQUENCIES[(interval[1] || interval[2]).toLowerCase()],
      recurrenceStart: todayKey(today),
    };
  }

  function extractPriority(input) {
    const match = input.match(/\b(low|medium|normal|high|urgent)\s+priority\b/i)
      || input.match(/\bpriority(?:\s*:\s*|\s+)(low|medium|normal|high|urgent)\b/i)
      || input.match(/^(urgent)\b\s*[:!-]/i)
      || input.match(/(?:[,\s]\s*|\(\s*)(urgent)\s*\)?\s*[.!]?\s*$/i);

    if (!match) return { title: input, priority: 'medium' };
    const priority = match[1].toLowerCase();
    return {
      title: removeClause(input, match),
      priority: priority === 'normal' ? 'medium' : priority,
    };
  }

  function extractDueDate(input, today) {
    for (const kind of ['explicit', 'inferred']) {
      for (const rule of DATE_RULES) {
        const match = input.match(rule[kind]);
        if (!match) continue;

        const dueDate = rule.resolve(match, today);
        if (isDateKey(dueDate)) return { title: removeClause(input, match), dueDate };
      }
    }

    return { title: input, dueDate: '' };
  }

  function cleanTitle(title) {
    return title
      .replace(/^\s*(?:please\s+)?(?:remind me to|(?:add|create|make) (?:a |new )?task (?:to|for|called|named))\s+/i, '')
      .replace(/\s+([,.!?;])/g, '$1')
      .replace(/(?:\s*[,.:;!?–—-])+\s*$/u, '')
      .replace(/^\s*[,.:;!?–—-]+\s*/u, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  function parseTaskInput(input, today = new Date()) {
    input = input.trim();
    const labeled = collectLabels(input);
    const recurring = extractRecurrence(labeled.title, today);
    const scheduled = extractDueDate(recurring.title, today);
    const prioritized = extractPriority(scheduled.title);

    return {
      title: cleanTitle(prioritized.title),
      dueDate: scheduled.dueDate || recurring.recurrenceStart,
      priority: prioritized.priority,
      labels: labeled.labels,
      recurrence: recurring.recurrence,
    };
  }

  const TASK_SCHEMA = {
    type: 'object',
    properties: {
      title: { type: 'string' },
      dueDate: { type: 'string' },
      priority: { type: 'string', enum: PRIORITIES },
      labels: { type: 'array', items: { type: 'string' } },
      recurrence: { type: 'string', enum: INPUT_RECURRENCES },
    },
    required: ['title', 'dueDate', 'priority', 'labels', 'recurrence'],
  };

  const SUBTASK_SCHEMA = { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 5 };

  async function promptOnDevice(instruction, input, schema, timeoutMs = 4500) {
    const model = globalThis.LanguageModel;
    if (!model) return null;

    const options = {
      expectedInputs: [{ type: 'text', languages: ['en'] }],
      expectedOutputs: [{ type: 'text', languages: ['en'] }],
    };
    const controller = new AbortController();
    const { signal } = controller;
    let timer;
    let session;

    async function request() {
      if (await model.availability(options) !== 'available' || signal.aborted) return null;
      const created = await model.create({
        ...options,
        signal,
        initialPrompts: [{ role: 'system', content: instruction }],
      });
      if (signal.aborted) {
        created.destroy();
        return null;
      }
      session = created;
      const result = await session.prompt(input, { responseConstraint: schema, signal });
      return JSON.parse(result);
    }

    try {
      const deadline = new Promise((resolve) => {
        timer = setTimeout(() => {
          resolve(null);
          controller.abort();
        }, timeoutMs);
      });
      return await Promise.race([request(), deadline]);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      try { session?.destroy(); } catch {}
    }
  }

  function uniqueText(items, limit, maxLength, excluded = []) {
    const comparisonKey = (value) => value.replace(/[.!?]+$/, '').trim().toLowerCase();
    const seen = new Set(excluded.filter((item) => typeof item === 'string').map(comparisonKey));
    const result = [];
    for (const item of items) {
      if (typeof item !== 'string') continue;
      const clean = item.trim().replace(/\s+/g, ' ').slice(0, maxLength).trim();
      const key = comparisonKey(clean);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      result.push(clean);
      if (result.length >= limit) break;
    }

    return result;
  }

  async function interpretTask(input, today = new Date()) {
    const fallback = parseTaskInput(input, today);
    if (!input.trim()) return fallback;

    const result = await promptOnDevice(
      `Extract one task. Today is ${todayKey(today)} in the user's local calendar. Keep the user's wording for the action. Only extract explicitly stated scheduling, recurrence, priority, and labels. Use YYYY-MM-DD for dueDate, or an empty string if no date is stated. Labels are explicitly tagged names without the hash. Use medium for unmarked priority and an empty string if the task does not recur.`,
      input.slice(0, 3000), TASK_SCHEMA,
    );
    if (typeof result?.title !== 'string' || !result.title.trim()) return fallback;

    return {
      title: cleanTitle(result.title).slice(0, 500) || fallback.title,
      dueDate: fallback.dueDate || (isDateKey(result.dueDate) ? result.dueDate : ''),
      priority: fallback.priority !== 'medium' || !PRIORITIES.includes(result.priority) ? fallback.priority : result.priority,
      labels: uniqueText([...fallback.labels, ...(Array.isArray(result.labels) ? result.labels : [])], 12, 48),
      recurrence: fallback.recurrence || (INPUT_RECURRENCES.includes(result.recurrence) ? result.recurrence : ''),
    };
  }

  const BREAKDOWN_RULES = [
    [/\b(fix|bug|debug|troubleshoot|repair)\b/i, [
      'Reproduce the issue and capture the expected behavior', 'Identify the cause and apply a fix',
      'Verify the fix and check related behavior',
    ]],
    [/\b(write|draft|outline|article|report|presentation|proposal|essay|document)\b/i, [
      'Gather the references and outline the main points', 'Write the first draft',
      'Review, revise, and prepare the final version',
    ]],
    [/\b(schedule|book|meeting|appointment|reservation|interview)\b/i, [
      'Confirm the time, location, and people involved', 'Book a slot and send any invitations',
      'Save the confirmation and prepare what you need',
    ]],
    [/\b(buy|order|purchase|groceries|shop)\b/i, [
      'List what you need and confirm quantities', 'Compare available options and prices',
      'Make the purchase and confirm pickup or delivery',
    ]],
    [/\b(plan|organize|trip|event|workshop)\b/i, [
      'Set the date, scope, and budget', 'List the materials, people, and reservations needed',
      'Confirm arrangements and share the plan',
    ]],
    [/\b(build|implement|design|create|develop|website|app|feature)\b/i, [
      'Outline the requirements and acceptance criteria', 'Build the first working version',
      'Test the result and address feedback',
    ]],
    [/\b(research|review|compare|study|audit|analyze)\b/i, [
      'List the questions and criteria to cover', 'Gather and review the relevant material',
      'Summarize the findings and next actions',
    ]],
    [/\b(clean|tidy|sort|declutter)\b/i, [
      'Gather supplies and clear the area', 'Sort items and work through each section',
      'Put everything away and check what remains',
    ]],
    [/\b(call|email|message|contact|follow up)\b/i, [
      'Confirm the contact details and what you need to ask', 'Send the message or make the call',
      'Record the reply and any follow-up action',
    ]],
  ];

  function localBreakdown(title, description) {
    const checklist = description.split(/\n/).map((line) => line.match(/^\s*(?:[-*]|\d+[.)])\s+(?:\[[ xX]\]\s*)?(.+)/)?.[1]);
    const explicitSteps = checklist.filter(Boolean);
    if (explicitSteps.length >= 2) return explicitSteps;

    const actions = title.split(/\s+(?:and\s+then|then)\s+/i);
    if (actions.length >= 2) return actions.map((action) => cleanTitle(action));

    const category = BREAKDOWN_RULES.find(([pattern]) => pattern.test(title));
    return category?.[1] ?? [
      `Gather what you need for “${title}”`,
      'Complete the work and record any follow-up items',
      'Check the result against what you set out to do',
    ];
  }

  async function suggestSubtasks(task) {
    const { title = '', description = '', subtasks = [] } = task;
    if (!title.trim()) return [];

    const existing = subtasks.map((subtask) => typeof subtask === 'string' ? subtask : subtask?.title);
    const result = await promptOnDevice(
      'Break this task into two to five short, specific and distinct actions that lead to its completion. Use the description for context. Avoid repeating the task title or any existing subtasks. Return only a JSON array of plain strings.',
      JSON.stringify({ title, description: description.slice(0, 2000), existing }), SUBTASK_SCHEMA,
    );

    const suggestions = Array.isArray(result) ? uniqueText(result, 5, 140, [title, ...existing]) : [];
    if (suggestions.length) return suggestions;
    return uniqueText(localBreakdown(title, description), 5, 140, [title, ...existing]);
  }

  global.Deskora.TaskAssistant = { parseTaskInput, interpretTask, suggestSubtasks, promptOnDevice };
})(window);
