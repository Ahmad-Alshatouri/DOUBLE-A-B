/* ==========================================================================
   Deskora — AI Note Summarizer & Action Item Extractor
   Zero-server built-in smart analyzer + optional OpenAI / Gemini BYOK support
   ========================================================================== */

(function (global) {
  "use strict";

  const Deskora = (global.Deskora = global.Deskora || {});

  const STOP_WORDS = new Set([
    "the", "and", "for", "that", "this", "with", "from", "into", "your", "have",
    "will", "are", "was", "were", "been", "being", "about", "after", "before",
    "under", "over", "also", "just", "more", "some", "such", "than", "then",
    "when", "where", "which", "while", "what", "who", "how", "can", "could",
    "should", "would", "need", "must", "make", "sure", "each", "other", "both",
    "note", "notes", "item", "items", "list", "task", "tasks", "work", "using",
  ]);

  const ACTION_VERBS = [
    "add", "archive", "assign", "audit", "build", "call", "check", "clean",
    "complete", "confirm", "contact", "coordinate", "create", "decide", "define",
    "deliver", "deploy", "design", "document", "draft", "email", "export",
    "finalize", "finish", "fix", "follow up", "implement", "import", "install",
    "investigate", "invite", "keep", "launch", "link", "meet", "migrate", "move",
    "notify", "organize", "outline", "pin", "plan", "prepare", "publish",
    "refactor", "remove", "replace", "research", "resolve", "review", "run",
    "schedule", "send", "set up", "setup", "share", "ship", "submit",
    "summarize", "sync", "tag", "test", "track", "update", "upload", "verify",
    "write",
  ];

  const ACTION_VERB_RE = new RegExp(
    "^(?:" + ACTION_VERBS.map((v) => v.replace(/\s+/g, "\\s+")).join("|") + ")\\b",
    "i"
  );

  function stripMarkdown(text) {
    return String(text || "")
      .replace(/^#{1,6}\s+/gm, "")
      .replace(/^\s*[-*+]\s+\[[ xX]\]\s*/gm, "")
      .replace(/^\s*[-*+]\s+/gm, "")
      .replace(/^\s*\d+\.\s+/gm, "")
      .replace(/^\s*>\s?/gm, "")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/\*([^*]+)\*/g, "$1")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .trim();
  }

  function inferPriority(text) {
    const lower = text.toLowerCase();
    if (/\b(urgent|asap|immediately|critical|blocker|p0)\b/.test(lower)) return "urgent";
    if (/\b(high priority|important|deadline|tomorrow|must|finalize|eod|crucial)\b/.test(lower)) return "high";
    if (/\b(low priority|optional|later|nice to have|cleanup|archive|someday)\b/.test(lower)) return "low";
    return "medium";
  }

  function inferDueDate(text) {
    const { addDaysISO, toISODate } = Deskora.Store;
    const lower = text.toLowerCase();
    if (/\b(today|eod|tonight|asap)\b/.test(lower)) return addDaysISO(0);
    if (/\btomorrow\b/.test(lower)) return addDaysISO(1);
    if (/\bnext week\b/.test(lower)) return addDaysISO(7);

    const weekdays = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
    for (let i = 0; i < weekdays.length; i++) {
      if (new RegExp(`\\b${weekdays[i]}\\b`, "i").test(lower)) {
        const now = new Date();
        const current = now.getDay();
        let diff = (i - current + 7) % 7;
        if (diff === 0) diff = 7;
        const target = new Date(now);
        target.setDate(now.getDate() + diff);
        return toISODate(target);
      }
    }
    return addDaysISO(0);
  }

  function cleanActionTitle(raw) {
    let text = stripMarkdown(raw)
      .replace(/^(?:todo|action(?:\s+item)?|next(?:\s+step)?|follow[\s-]?up|task)\s*:\s*/i, "")
      .replace(/^(?:urgent|high\s+priority|important)\s*:\s*/i, "")
      .replace(/^(?:we\s+|i\s+|team\s+)?(?:need\s+to|must|should|have\s+to|remember\s+to|plan\s+to)\s+/i, "")
      .replace(/[.]+$/, "")
      .trim();
    if (!text) return "";
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  function extractTopics(note, plainLines) {
    const counts = new Map();
    const existing = Array.isArray(note.tags) ? note.tags : [];
    const blob = `${note.title || ""} ${plainLines.join(" ")}`.toLowerCase();
    const words = blob.match(/[a-z][a-z0-9-]{3,}/g) || [];
    words.forEach((w) => {
      if (STOP_WORDS.has(w)) return;
      counts.set(w, (counts.get(w) || 0) + 1);
    });

    const ranked = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([word]) => word);

    const merged = [];
    const seen = new Set();
    existing.concat(ranked).forEach((t) => {
      const k = t.toLowerCase();
      if (!seen.has(k) && merged.length < 5) {
        seen.add(k);
        merged.push(t);
      }
    });
    return merged;
  }

  function summarizeNoteLocal(note) {
    const raw = String(note && note.content ? note.content : "");
    const lines = raw.split(/\r?\n/);

    const headings = [];
    const proseSentences = [];
    const highlights = [];
    const actionItems = [];
    const seenActions = new Set();
    let inCode = false;

    function addAction(rawText, sourceType) {
      const title = cleanActionTitle(rawText);
      if (!title || title.length < 4) return;
      const key = title.toLowerCase();
      if (seenActions.has(key)) return;
      seenActions.add(key);
      actionItems.push({
        title: title.length > 140 ? title.slice(0, 137) + "..." : title,
        priority: inferPriority(rawText),
        dueDate: inferDueDate(rawText),
        selected: true,
        sourceType,
      });
    }

    lines.forEach((line) => {
      const trimmed = line.trim();
      if (trimmed.startsWith("```")) {
        inCode = !inCode;
        return;
      }
      if (inCode || !trimmed) return;

      // Completed checkbox — skip for action items, include context if helpful
      if (/^[-*+]\s+\[[xX]\]\s+/.test(trimmed)) {
        return;
      }

      // Unchecked Markdown task
      if (/^[-*+]\s+\[\s\]\s+/.test(trimmed)) {
        addAction(trimmed, "Checklist");
        return;
      }

      // Headings
      if (/^#{1,6}\s+/.test(trimmed)) {
        const h = stripMarkdown(trimmed);
        if (h && h.toLowerCase() !== (note.title || "").trim().toLowerCase()) {
          headings.push(h);
        }
        return;
      }

      // Explicit action markers anywhere at start of line/bullet
      const withoutBullet = trimmed.replace(/^[-*+]\s+/, "").replace(/^\d+\.\s+/, "");
      if (/^(?:todo|action(?:\s+item)?|next(?:\s+step)?|follow[\s-]?up|task)\s*:/i.test(withoutBullet)) {
        addAction(withoutBullet, "Explicit Marker");
        return;
      }

      // Obligation / action-verb bullet or sentence
      const isListLine = /^([-*+]|\d+\.)\s+/.test(trimmed);
      const cleanLine = stripMarkdown(trimmed);
      if (!cleanLine) return;

      const hasObligation = /\b(need to|must|should|have to|remember to|plan to|don't forget to|make sure to)\b/i.test(
        withoutBullet
      );
      const startsWithVerb = ACTION_VERB_RE.test(withoutBullet);

      if (hasObligation || startsWithVerb) {
        addAction(withoutBullet, isListLine ? "Action Bullet" : "Action Sentence");
      }

      // Collect highlights & prose sentences
      if (isListLine || /^>\s?/.test(trimmed)) {
        if (cleanLine.length >= 10 && highlights.length < 4) {
          highlights.push(cleanLine);
        }
      } else {
        cleanLine
          .split(/(?<=[.!?])\s+/)
          .map((s) => s.trim())
          .filter((s) => s.length >= 12)
          .forEach((s) => proseSentences.push(s));
      }
    });

    // Fallback: if no explicit action items found in a list-heavy note, suggest top list bullets
    if (actionItems.length === 0 && highlights.length > 0) {
      highlights.slice(0, 3).forEach((h) => addAction(h, "Suggested Follow-up"));
    }

    // Build concise summary
    const summaryParts = [];
    if (proseSentences.length > 0) {
      summaryParts.push(proseSentences.slice(0, 2).join(" "));
    } else if (headings.length > 0) {
      summaryParts.push(
        `Covers ${headings.slice(0, 3).join(", ")}${headings.length > 3 ? ", and more" : ""}.`
      );
    } else if (highlights.length > 0) {
      summaryParts.push(highlights.slice(0, 2).join("; ") + ".");
    } else {
      summaryParts.push(`"${note.title || "Untitled Note"}" currently has minimal text.`);
    }

    if (headings.length > 0 && proseSentences.length > 0) {
      summaryParts.push(`Key sections: ${headings.slice(0, 3).join(", ")}.`);
    }

    if (actionItems.length > 0) {
      summaryParts.push(
        `Identified ${actionItems.length} actionable item${actionItems.length === 1 ? "" : "s"} ready to convert into tasks.`
      );
    }

    const finalHighlights =
      highlights.length > 0
        ? highlights.slice(0, 4)
        : proseSentences.slice(0, 3);

    return {
      engine: "Local Smart Analyzer",
      summary: summaryParts.join(" "),
      highlights: finalHighlights,
      topics: extractTopics(note, proseSentences.concat(highlights)),
      actionItems,
    };
  }

  async function summarizeNoteWithLLM(note, aiSettings) {
    const provider = aiSettings.provider;
    const apiKey = (aiSettings.apiKey || "").trim();
    if (!apiKey || provider === "local") {
      return summarizeNoteLocal(note);
    }

    const today = Deskora.Store.toISODate(new Date());
    const prompt = [
      "Summarize the following Markdown note and extract concrete action items as tasks.",
      `Today's date is ${today}.`,
      "Return ONLY valid JSON with this exact shape:",
      '{"summary":"2-3 sentence summary","highlights":["point 1","point 2"],"topics":["tag1","tag2"],"actionItems":[{"title":"Concise task title","priority":"low|medium|high|urgent","dueDate":"YYYY-MM-DD"}]}',
      "",
      `Title: ${note.title || "Untitled"}`,
      `Folder: ${note.folder || "Personal"}`,
      "Content:",
      note.content || "",
    ].join("\n");

    let rawJsonText = "";
    let engineLabel = "Local Smart Analyzer";

    if (provider === "openai") {
      const model = (aiSettings.model || "").trim() || "gpt-4o-mini";
      engineLabel = `OpenAI (${model})`;
      const resp = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.2,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: "You extract concise summaries and actionable tasks in JSON." },
            { role: "user", content: prompt },
          ],
        }),
      });
      if (!resp.ok) throw new Error(`OpenAI API error (${resp.status})`);
      const data = await resp.json();
      rawJsonText = data.choices && data.choices[0] && data.choices[0].message ? data.choices[0].message.content : "";
    } else if (provider === "gemini") {
      const model = (aiSettings.model || "").trim() || "gemini-2.5-flash";
      engineLabel = `Gemini (${model})`;
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const resp = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json", temperature: 0.2 },
        }),
      });
      if (!resp.ok) throw new Error(`Gemini API error (${resp.status})`);
      const data = await resp.json();
      rawJsonText =
        data.candidates &&
        data.candidates[0] &&
        data.candidates[0].content &&
        data.candidates[0].content.parts &&
        data.candidates[0].content.parts[0]
          ? data.candidates[0].content.parts[0].text
          : "";
    }

    const cleaned = rawJsonText.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
    const parsed = JSON.parse(cleaned);
    const items = Array.isArray(parsed.actionItems)
      ? parsed.actionItems
          .filter((it) => it && it.title)
          .map((it) => ({
            title: String(it.title).trim(),
            priority: ["low", "medium", "high", "urgent"].includes(it.priority) ? it.priority : "medium",
            dueDate: /^\d{4}-\d{2}-\d{2}$/.test(it.dueDate || "") ? it.dueDate : today,
            selected: true,
            sourceType: "AI Extracted",
          }))
      : [];

    return {
      engine: engineLabel,
      summary: String(parsed.summary || "").trim() || summarizeNoteLocal(note).summary,
      highlights: Array.isArray(parsed.highlights) ? parsed.highlights.slice(0, 5) : [],
      topics: Array.isArray(parsed.topics) ? parsed.topics.slice(0, 5) : [],
      actionItems: items,
    };
  }

  function openSummarizerModal(note, ctx) {
    const { Store, Auth } = Deskora;
    const state = Store.getState();
    const user = Auth.getCurrentUser();
    const { escapeHtml, toISODate } = Store;

    if (!note) return;

    const editableNote = Store.canEditItem(user, note);
    const canWrite = Store.canWrite(user);
    const canShare = Store.canCreateShared(user);
    const aiSettings = Store.getAiSettings ? Store.getAiSettings() : { provider: "local", apiKey: "", model: "" };

    let currentResult = summarizeNoteLocal(note);
    let showSettings = false;
    let isLoading = false;
    let errorBanner = "";

    function renderModalContent(bodyEl) {
      const selectedCount = currentResult.actionItems.filter((a) => a.selected).length;

      bodyEl.innerHTML = `
        <div class="ai-modal-head">
          <div class="toolbar-group">
            <span class="badge badge-accent">✨ ${escapeHtml(currentResult.engine)}</span>
            <span class="text-muted" style="font-size:12px;">Source: <strong>${escapeHtml(note.title || "Untitled")}</strong></span>
          </div>
          <div class="toolbar-group">
            <button type="button" class="btn btn-xs" id="ai-toggle-settings">${showSettings ? "Hide Settings" : "AI Engine Settings"}</button>
            <button type="button" class="btn btn-xs" id="ai-rerun-btn" ${isLoading ? "disabled" : ""}>${isLoading ? "Analyzing..." : "Re-analyze"}</button>
          </div>
        </div>

        ${
          errorBanner
            ? `<div class="form-error" style="margin-top:10px;">${escapeHtml(errorBanner)}</div>`
            : ""
        }

        ${
          showSettings
            ? `<div class="ai-settings-box">
                <div class="form-row">
                  <div class="form-group" style="margin-bottom:8px;">
                    <label for="ai-provider">Summarizer Engine</label>
                    <select id="ai-provider">
                      <option value="local" ${aiSettings.provider === "local" ? "selected" : ""}>Built-in Smart Analyzer (Offline / No Key)</option>
                      <option value="openai" ${aiSettings.provider === "openai" ? "selected" : ""}>OpenAI API (BYOK)</option>
                      <option value="gemini" ${aiSettings.provider === "gemini" ? "selected" : ""}>Google Gemini API (BYOK)</option>
                    </select>
                  </div>
                  <div class="form-group" style="margin-bottom:8px;">
                    <label for="ai-model">Model (optional override)</label>
                    <input id="ai-model" type="text" value="${escapeHtml(aiSettings.model || "")}" placeholder="e.g. gpt-4o-mini or gemini-2.5-flash" />
                  </div>
                </div>
                <div class="form-group" style="margin-bottom:8px;">
                  <label for="ai-apikey">API Key (stored locally in browser)</label>
                  <input id="ai-apikey" type="password" value="${escapeHtml(aiSettings.apiKey || "")}" placeholder="Leave blank to use Built-in Smart Analyzer" />
                </div>
                <div style="display:flex; justify-content:flex-end; gap:8px;">
                  <button type="button" class="btn btn-xs btn-primary" id="ai-save-settings">Save &amp; Run</button>
                </div>
              </div>`
            : ""
        }

        <div class="ai-summary-card">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:8px; flex-wrap:wrap;">
            <strong style="font-size:13.5px;">Note Summary</strong>
            <div class="toolbar-group">
              <button type="button" class="btn btn-xs" id="ai-copy-summary">Copy Summary</button>
              ${
                editableNote
                  ? `<button type="button" class="btn btn-xs" id="ai-insert-summary">Insert into Note</button>`
                  : ""
              }
            </div>
          </div>
          <p class="ai-summary-text">${escapeHtml(currentResult.summary)}</p>
          ${
            currentResult.highlights.length > 0
              ? `<ul class="ai-highlights">
                  ${currentResult.highlights.map((h) => `<li>${escapeHtml(h)}</li>`).join("")}
                </ul>`
              : ""
          }
          ${
            currentResult.topics.length > 0
              ? `<div class="toolbar-group" style="margin-top:8px;">
                  <span class="text-muted" style="font-size:11.5px;">Topics:</span>
                  ${currentResult.topics.map((t) => `<span class="badge badge-subtle">#${escapeHtml(t)}</span>`).join("")}
                </div>`
              : ""
          }
        </div>

        <div class="ai-actions-section">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:8px; flex-wrap:wrap;">
            <div>
              <strong style="font-size:13.5px;">Extracted Action Items (${currentResult.actionItems.length})</strong>
              <span class="text-muted" style="font-size:12px; margin-left:6px;">Review, edit, or uncheck before creating tasks</span>
            </div>
            <button type="button" class="btn btn-xs" id="ai-add-item">+ Add Item</button>
          </div>

          ${
            currentResult.actionItems.length === 0
              ? `<div class="empty-state" style="padding:18px;">No action items were detected automatically. Click <strong>+ Add Item</strong> to create one manually.</div>`
              : `<div class="ai-action-list">
                  ${currentResult.actionItems
                    .map(
                      (item, idx) => `
                    <div class="ai-action-row" data-ai-idx="${idx}">
                      <input type="checkbox" class="task-check" data-ai-check="${idx}" ${item.selected ? "checked" : ""} />
                      <input type="text" class="ai-action-title" data-ai-title="${idx}" value="${escapeHtml(item.title)}" placeholder="Task title..." />
                      <select data-ai-priority="${idx}" style="width:105px; padding:5px 7px; font-size:12px;">
                        <option value="low" ${item.priority === "low" ? "selected" : ""}>Low</option>
                        <option value="medium" ${item.priority === "medium" ? "selected" : ""}>Medium</option>
                        <option value="high" ${item.priority === "high" ? "selected" : ""}>High</option>
                        <option value="urgent" ${item.priority === "urgent" ? "selected" : ""}>Urgent</option>
                      </select>
                      <input type="date" data-ai-due="${idx}" value="${escapeHtml(item.dueDate || toISODate(new Date()))}" style="width:136px; padding:5px 7px; font-size:12px;" />
                      <span class="badge badge-subtle" title="Detection source">${escapeHtml(item.sourceType || "Auto")}</span>
                      <button type="button" class="icon-btn text-danger" data-ai-remove="${idx}" title="Remove item" aria-label="Remove item">×</button>
                    </div>
                  `
                    )
                    .join("")}
                </div>`
          }
        </div>

        <div class="ai-modal-footer">
          <div class="toolbar-group">
            <label style="display:inline-flex; align-items:center; gap:6px; font-size:12.5px; cursor:pointer;">
              <input type="checkbox" id="ai-link-back" checked />
              <span>Link created tasks to this note</span>
            </label>
            ${
              canShare
                ? `<select id="ai-task-scope" style="width:130px; padding:4px 8px; font-size:12.5px;">
                    <option value="personal" ${note.scope === "personal" ? "selected" : ""}>Scope: Personal</option>
                    <option value="shared" ${note.scope === "shared" ? "selected" : ""}>Scope: Shared</option>
                  </select>`
                : ""
            }
          </div>
          <div class="toolbar-group">
            <button type="button" class="btn btn-sm" id="ai-cancel-btn">Close</button>
            ${
              canWrite
                ? `<button type="button" class="btn btn-sm btn-primary" id="ai-create-tasks-btn" ${selectedCount === 0 ? "disabled" : ""}>
                    Create ${selectedCount} Task${selectedCount === 1 ? "" : "s"}
                  </button>`
                : ""
            }
          </div>
        </div>
      `;

      bindModalEvents(bodyEl);
    }

    async function runAnalysis(bodyEl) {
      errorBanner = "";
      if (aiSettings.provider !== "local" && (aiSettings.apiKey || "").trim()) {
        isLoading = true;
        renderModalContent(bodyEl);
        try {
          currentResult = await summarizeNoteWithLLM(note, aiSettings);
        } catch (err) {
          errorBanner = `${err.message || "AI request failed"} — fell back to Built-in Smart Analyzer.`;
          currentResult = summarizeNoteLocal(note);
        } finally {
          isLoading = false;
          renderModalContent(bodyEl);
        }
      } else {
        currentResult = summarizeNoteLocal(note);
        renderModalContent(bodyEl);
      }
    }

    function syncSelectedButton(bodyEl) {
      const btn = bodyEl.querySelector("#ai-create-tasks-btn");
      if (!btn) return;
      const count = currentResult.actionItems.filter((a) => a.selected && a.title.trim()).length;
      btn.disabled = count === 0;
      btn.textContent = `Create ${count} Task${count === 1 ? "" : "s"}`;
    }

    function bindModalEvents(bodyEl) {
      bodyEl.querySelector("#ai-cancel-btn").onclick = Store.closeModal;

      bodyEl.querySelector("#ai-toggle-settings").onclick = () => {
        showSettings = !showSettings;
        renderModalContent(bodyEl);
      };

      const saveSettingsBtn = bodyEl.querySelector("#ai-save-settings");
      if (saveSettingsBtn) {
        saveSettingsBtn.onclick = () => {
          aiSettings.provider = bodyEl.querySelector("#ai-provider").value;
          aiSettings.model = bodyEl.querySelector("#ai-model").value.trim();
          aiSettings.apiKey = bodyEl.querySelector("#ai-apikey").value.trim();
          if (Store.saveAiSettings) Store.saveAiSettings(aiSettings);
          showSettings = false;
          runAnalysis(bodyEl);
        };
      }

      bodyEl.querySelector("#ai-rerun-btn").onclick = () => runAnalysis(bodyEl);

      bodyEl.querySelector("#ai-copy-summary").onclick = async () => {
        const text = [
          `Summary of "${note.title}":`,
          currentResult.summary,
          currentResult.highlights.length ? "\nKey Points:\n- " + currentResult.highlights.join("\n- ") : "",
        ]
          .filter(Boolean)
          .join("\n");
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(text);
          }
          Store.showToast("Summary copied to clipboard", "success");
        } catch (e) {
          Store.showToast("Copy failed in this browser context", "warning");
        }
      };

      const insertBtn = bodyEl.querySelector("#ai-insert-summary");
      if (insertBtn && editableNote) {
        insertBtn.onclick = async () => {
          const callout = `> **AI Summary:** ${currentResult.summary}\n\n`;
          if ((note.content || "").startsWith("> **AI Summary:**")) {
            note.content = note.content.replace(/^> \*\*AI Summary:\*\*.*\n+/m, callout);
          } else {
            note.content = callout + (note.content || "");
          }
          note.updatedAt = new Date().toISOString();
          try {
            if (Store.isBackendMode()) {
              await Store.api("PATCH", `/api/notes/${encodeURIComponent(note.id)}`, {
                content: note.content,
              });
              await Store.syncWorkspace();
            } else {
              const local = Store.ensureLocalFallback();
              const target = local.notes.find((n) => n.id === note.id);
              if (target) Object.assign(target, note);
              Store.saveLocalFallback(local);
              await Store.syncWorkspace();
            }
            Store.showToast("Inserted summary into note", "success");
            if (ctx && typeof ctx.rerender === "function") ctx.rerender();
          } catch (err) {
            Store.showToast(err.message, "danger");
          }
        };
      }

      bodyEl.querySelector("#ai-add-item").onclick = () => {
        currentResult.actionItems.push({
          title: "Follow up on " + (note.title || "note"),
          priority: "medium",
          dueDate: toISODate(new Date()),
          selected: true,
          sourceType: "Manual",
        });
        renderModalContent(bodyEl);
      };

      bodyEl.querySelectorAll("[data-ai-check]").forEach((cb) => {
        cb.onchange = () => {
          const idx = Number(cb.getAttribute("data-ai-check"));
          if (currentResult.actionItems[idx]) {
            currentResult.actionItems[idx].selected = cb.checked;
            syncSelectedButton(bodyEl);
          }
        };
      });

      bodyEl.querySelectorAll("[data-ai-title]").forEach((inp) => {
        inp.oninput = () => {
          const idx = Number(inp.getAttribute("data-ai-title"));
          if (currentResult.actionItems[idx]) {
            currentResult.actionItems[idx].title = inp.value;
            syncSelectedButton(bodyEl);
          }
        };
      });

      bodyEl.querySelectorAll("[data-ai-priority]").forEach((sel) => {
        sel.onchange = () => {
          const idx = Number(sel.getAttribute("data-ai-priority"));
          if (currentResult.actionItems[idx]) {
            currentResult.actionItems[idx].priority = sel.value;
          }
        };
      });

      bodyEl.querySelectorAll("[data-ai-due]").forEach((inp) => {
        inp.onchange = () => {
          const idx = Number(inp.getAttribute("data-ai-due"));
          if (currentResult.actionItems[idx]) {
            currentResult.actionItems[idx].dueDate = inp.value;
          }
        };
      });

      bodyEl.querySelectorAll("[data-ai-remove]").forEach((btn) => {
        btn.onclick = () => {
          const idx = Number(btn.getAttribute("data-ai-remove"));
          currentResult.actionItems.splice(idx, 1);
          renderModalContent(bodyEl);
        };
      });

      const createBtn = bodyEl.querySelector("#ai-create-tasks-btn");
      if (createBtn) {
        createBtn.onclick = async () => {
          const chosen = currentResult.actionItems.filter((a) => a.selected && a.title.trim());
          if (chosen.length === 0 || !canWrite) return;

          const linkBack = bodyEl.querySelector("#ai-link-back").checked;
          const scopeSel = bodyEl.querySelector("#ai-task-scope");
          const scope = canShare && scopeSel ? scopeSel.value : "personal";

          createBtn.disabled = true;
          createBtn.textContent = "Creating...";
          try {
            for (const item of chosen) {
              await Deskora.Tasks.create({
                title: item.title.trim(),
                description: `Extracted via AI from note "${note.title || "Untitled"}".`,
                status: "todo",
                priority: item.priority || "medium",
                dueDate: item.dueDate || toISODate(new Date()),
                tags: Array.from(new Set(["ai-extracted"].concat((note.tags || []).slice(0, 2)))),
                scope,
                assigneeId: user.id,
                linkedNoteIds: linkBack ? [note.id] : [],
                linkedFileIds: [],
              });
            }
            Store.closeModal();
            Store.showToast(
              `Created ${chosen.length} task${chosen.length === 1 ? "" : "s"} from "${note.title}"`,
              "success"
            );
            if (ctx && typeof ctx.rerender === "function") ctx.rerender();
          } catch (err) {
            Store.showToast(err.message, "danger");
            syncSelectedButton(bodyEl);
          }
        };
      }
    }

    Store.openModal(
      "AI Note Summarizer & Action Extractor",
      `<div id="ai-modal-root"></div>`,
      (bodyEl) => {
        if (aiSettings.provider !== "local" && (aiSettings.apiKey || "").trim()) {
          runAnalysis(bodyEl);
        } else {
          renderModalContent(bodyEl);
        }
      },
      { wide: true }
    );
  }

  Deskora.AI = {
    summarizeNoteLocal,
    summarizeNoteWithLLM,
    openSummarizerModal,
  };
})(window);
