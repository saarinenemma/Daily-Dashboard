const STORAGE_KEY = "brother_daily_dashboard_v1";
const THEME_KEY = "brother_dashboard_theme";
const MODULES_KEY = "brother_dashboard_active_modules";
const TASKS_KEY = "brother_dashboard_recurring_tasks";
const CUSTOM_MODULES_KEY = "brother_dashboard_custom_modules";
const ONBOARDED_KEY = "brother_dashboard_onboarded_v1";

const DEFAULT_RECURRING_TASKS = [
  { id: "task_1", text: "Morning Scripture & Prayer" },
  { id: "task_2", text: "Review top 3 priorities" },
  { id: "task_3", text: "Screen-free playtime with the kids" }
];

let isEditingTasks = false;
let editingCustomId = null;
let sessionFeedsCache = {};
let sessionTaskStatus = {};
let sessionCustomValues = {};
let hasUnsavedChanges = false;
let savedStatusTimer = null;
let draggedModuleId = null;

function updateSaveIndicator() {
  const status = document.getElementById("save-status");
  const saveBtn = document.getElementById("save-today-btn");
  if (!status || !saveBtn) return;

  if (hasUnsavedChanges) {
    if (savedStatusTimer) clearTimeout(savedStatusTimer);
    status.textContent = "● Unsaved changes";
    status.classList.remove("saved");
    status.classList.add("visible", "unsaved");
    saveBtn.classList.add("has-unsaved");
  } else {
    status.classList.remove("unsaved");
    saveBtn.classList.remove("has-unsaved");
  }
}

function markUnsaved() {
  if (!hasUnsavedChanges) {
    hasUnsavedChanges = true;
    updateSaveIndicator();
  }
}

function markSaved(label = "✓ Saved") {
  hasUnsavedChanges = false;
  updateSaveIndicator();

  const status = document.getElementById("save-status");
  if (!status) return;
  status.textContent = label;
  status.classList.add("visible", "saved");
  if (savedStatusTimer) clearTimeout(savedStatusTimer);
  savedStatusTimer = setTimeout(() => {
    if (!hasUnsavedChanges) {
      status.classList.remove("visible", "saved");
    }
  }, 2800);
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 5000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response;
  } finally {
    clearTimeout(timer);
  }
}

// Safely extracts nested JSON values via dot notation (e.g. "data.quote" or "results.0.question")
function getByPath(obj, path) {
  if (!path) return "";
  return path.split(".").reduce((acc, key) => (acc && acc[key] !== undefined ? acc[key] : undefined), obj);
}

const BUILTIN_MODULES = {
  tasks: {
    id: "tasks",
    label: "✅ Daily Tasks",
    description: "Persistent recurring daily checklist with daily completion tracking",
    accentClass: "green",
    defaultEnabled: true,
    isInteractive: true
  },
  bible: {
    id: "bible",
    label: "📖 Daily Scripture",
    description: "Random verse from the World English Bible",
    accentClass: "gold",
    defaultEnabled: true,
    fallback: {
      text: "In the beginning was the Word, and the Word was with God, and the Word was God.",
      meta: "John 1:1"
    },
    async fetch() {
      const res = await fetchWithTimeout("https://bible-api.com/?random=verse").then(r => r.json());
      if (!res.text) throw new Error("Invalid Bible API response");
      return { text: res.text.trim(), meta: res.reference };
    }
  },
  fact: {
    id: "fact",
    label: "🧠 Fun Fact",
    description: "Random trivia & science/history facts",
    accentClass: "cyan",
    defaultEnabled: true,
    fallback: {
      text: "Honey never spoils; archaeologists have found edible 3,000-year-old honey in Egyptian tombs.",
      meta: ""
    },
    async fetch() {
      const res = await fetchWithTimeout("https://uselessfacts.jsph.pl/api/v2/facts/random?language=en").then(r => r.json());
      if (!res.text) throw new Error("Invalid Fact API response");
      return { text: res.text.trim(), meta: "" };
    }
  },
  joke: {
    id: "joke",
    label: "👨 Dad Joke",
    description: "Clean dad humor to share with the kids",
    accentClass: "amber",
    defaultEnabled: true,
    fallback: {
      text: "Why do programmers prefer dark mode? Because light attracts bugs.",
      meta: ""
    },
    async fetch() {
      const res = await fetchWithTimeout("https://icanhazdadjoke.com/", {
        headers: { Accept: "application/json" }
      }).then(r => r.json());
      if (!res.joke) throw new Error("Invalid Joke API response");
      return { text: res.joke.trim(), meta: "" };
    }
  },
  advice: {
    id: "advice",
    label: "🧭 Proverb / Maxim",
    description: "Short daily reflection or practical maxim",
    accentClass: "purple",
    defaultEnabled: false,
    fallback: {
      text: "Simplicity is about subtracting the obvious and adding the meaningful.",
      meta: ""
    },
    async fetch() {
      const res = await fetchWithTimeout("https://api.adviceslip.com/advice", { cache: "no-store" }).then(r => r.json());
      if (!res.slip?.advice) throw new Error("Invalid Advice API response");
      return { text: res.slip.advice.trim(), meta: "" };
    }
  },
  puzzle: {
    id: "puzzle",
    label: "🧩 Brainteaser",
    description: "Daily science, logic, or mythology trivia question",
    accentClass: "cyan",
    defaultEnabled: false,
    fallback: {
      text: "In chess, which piece can never change the color of the square it stands on? [Answer: The Bishop]",
      meta: "Logic & Games"
    },
    async fetch() {
      const res = await fetchWithTimeout("https://opentdb.com/api.php?amount=1&type=multiple&encode=url3986").then(r => r.json());
      const item = res.results?.[0];
      if (!item) throw new Error("Invalid Trivia API response");
      const q = decodeURIComponent(item.question);
      const a = decodeURIComponent(item.correct_answer);
      const cat = decodeURIComponent(item.category);
      return { text: `${q} [Answer: ${a}]`, meta: cat };
    }
  },
  history: {
    id: "history",
    label: "⏳ On This Day",
    description: "Notable historical or scientific milestone from today's date",
    accentClass: "gold",
    defaultEnabled: false,
    fallback: {
      text: "1969: The first permanent ARPANET link was established between UCLA and SRI.",
      meta: "Historical Archive"
    },
    async fetch() {
      const now = new Date();
      const mm = String(now.getMonth() + 1).padStart(2, "0");
      const dd = String(now.getDate()).padStart(2, "0");
      const res = await fetchWithTimeout(
        `https://en.wikipedia.org/api/rest_v1/feed/onthisday/selected/${mm}/${dd}`,
        { headers: { "Api-User-Agent": "DailyDashboardGift/1.0" } }
      ).then(r => r.json());
      const events = res.selected || [];
      if (!events.length) throw new Error("No Wikipedia events returned");
      const pick = events[Math.floor(Math.random() * events.length)];
      return { text: `${pick.year}: ${pick.text}`, meta: "Wikipedia Archive" };
    }
  }
};

function getCustomModules() {
  try {
    const raw = localStorage.getItem(CUSTOM_MODULES_KEY);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    localStorage.removeItem(CUSTOM_MODULES_KEY);
  }
  return [];
}

function saveCustomModules(list) {
  localStorage.setItem(CUSTOM_MODULES_KEY, JSON.stringify(list));
}

function getAllModulesMap() {
  const map = { ...BUILTIN_MODULES };
  getCustomModules().forEach(cm => {
    if (cm.type === "api") {
      map[cm.id] = {
        id: cm.id,
        label: `🔌 ${cm.title}`,
        rawTitle: cm.title,
        description: `Custom API (${cm.url})`,
        accentClass: cm.accentClass || "purple",
        isCustom: true,
        isCustomApi: true,
        isInteractive: false,
        customConfig: cm,
        async fetch() {
          const res = await fetchWithTimeout(cm.url, {
            headers: { Accept: "application/json" }
          }).then(r => r.json());

          const textVal = getByPath(res, cm.textPath);
          if (textVal === undefined || textVal === null || typeof textVal === "object") {
            const topKeys = Object.keys(res || {}).join(", ");
            return {
              text: `Path "${cm.textPath}" not found in JSON response. Available top-level keys: [${topKeys || "none"}]`,
              meta: "Check JSON Path"
            };
          }
          const metaVal = cm.metaPath ? getByPath(res, cm.metaPath) : "";
          return {
            text: String(textVal).trim(),
            meta: metaVal && typeof metaVal !== "object" ? String(metaVal).trim() : ""
          };
        }
      };
      return;
    }

    const typeLabel = cm.type === "checklist" ? "Checklist" : cm.type === "slider" ? "1–10 Slider" : "Textbox";
    map[cm.id] = {
      id: cm.id,
      label: `✨ ${cm.title}`,
      rawTitle: cm.title,
      description: `Custom ${typeLabel} module`,
      accentClass: cm.accentClass || "cyan",
      isCustom: true,
      isInteractive: true,
      customConfig: cm
    };
  });
  return map;
}

function getTodayKey() {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now - offset).toISOString().split("T")[0];
}

function getAllData() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
  } catch {
    return {};
  }
}

function saveDayData(dateKey, data) {
  const all = getAllData();
  all[dateKey] = { ...all[dateKey], ...data };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
}

function getRecurringTasks() {
  try {
    const raw = localStorage.getItem(TASKS_KEY);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    localStorage.removeItem(TASKS_KEY);
  }
  localStorage.setItem(TASKS_KEY, JSON.stringify(DEFAULT_RECURRING_TASKS));
  return DEFAULT_RECURRING_TASKS;
}

function saveRecurringTasks(tasks) {
  localStorage.setItem(TASKS_KEY, JSON.stringify(tasks));
}

function getTodayTaskStatus(todayKey) {
  if (Object.keys(sessionTaskStatus).length > 0) return sessionTaskStatus;
  const saved = getAllData()[todayKey]?.tasks || {};
  sessionTaskStatus = { ...saved };
  return sessionTaskStatus;
}

function toggleTaskCompletion(todayKey, taskId, isDone) {
  const currentMap = getTodayTaskStatus(todayKey);
  currentMap[taskId] = isDone;
  sessionTaskStatus = currentMap;
  markUnsaved();
}

function getTodayCustomValues(todayKey) {
  if (Object.keys(sessionCustomValues).length > 0) return sessionCustomValues;
  const saved = getAllData()[todayKey]?.customModules || {};
  sessionCustomValues = JSON.parse(JSON.stringify(saved));
  return sessionCustomValues;
}

function getActiveModules() {
  const allMap = getAllModulesMap();
  try {
    const raw = localStorage.getItem(MODULES_KEY);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter(id => Boolean(allMap[id]));
      }
    }
  } catch {
    localStorage.removeItem(MODULES_KEY);
  }
  return Object.values(BUILTIN_MODULES)
    .filter(m => m.defaultEnabled)
    .map(m => m.id);
}

function setActiveModules(ids) {
  localStorage.setItem(MODULES_KEY, JSON.stringify(ids));
}

function moveActiveModule(moduleId, direction, todayKey) {
  const list = getActiveModules();
  const index = list.indexOf(moduleId);
  if (index === -1) return;
  const targetIndex = index + direction;
  if (targetIndex < 0 || targetIndex >= list.length) return;

  const [moved] = list.splice(index, 1);
  list.splice(targetIndex, 0, moved);
  setActiveModules(list);
  syncAndRenderModules(todayKey);
}

function reorderActiveModulesByDrag(sourceId, targetId, todayKey) {
  if (!sourceId || !targetId || sourceId === targetId) return;
  const list = getActiveModules();
  const fromIdx = list.indexOf(sourceId);
  const toIdx = list.indexOf(targetId);
  if (fromIdx === -1 || toIdx === -1) return;

  const [moved] = list.splice(fromIdx, 1);
  list.splice(toIdx, 0, moved);
  setActiveModules(list);
  syncAndRenderModules(todayKey);
}

function setGreeting() {
  const hour = new Date().getHours();
  let greeting = "Good evening";
  if (hour < 12) greeting = "Good morning";
  else if (hour < 18) greeting = "Good afternoon";
  document.getElementById("greeting").textContent = greeting;
}

function initTheme() {
  const raw = localStorage.getItem(THEME_KEY);
  const saved = raw === "light" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", saved);

  const toggleBtn = document.getElementById("theme-toggle");
  if (!toggleBtn) return;

  toggleBtn.textContent = saved === "dark" ? "☀️" : "🌙";
  toggleBtn.addEventListener("click", () => {
    const current = document.documentElement.getAttribute("data-theme");
    const next = current === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem(THEME_KEY, next);
    toggleBtn.textContent = next === "dark" ? "☀️" : "🌙";
  });
}

function escapeHTML(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildReorderControlsHTML(modId, index, total) {
  return `
    <button type="button" class="reorder-btn move-mod-left" data-move-id="${escapeHTML(modId)}" ${index === 0 ? "disabled" : ""} title="Move earlier in feed" aria-label="Move module left">←</button>
    <button type="button" class="reorder-btn move-mod-right" data-move-id="${escapeHTML(modId)}" ${index === total - 1 ? "disabled" : ""} title="Move later in feed" aria-label="Move module right">→</button>
  `;
}

/* Built-in Daily Tasks Card */
function buildTasksCardHTML(todayKey, index, total) {
  const tasks = getRecurringTasks();
  const statusMap = getTodayTaskStatus(todayKey);
  const completedCount = tasks.filter(t => Boolean(statusMap[t.id])).length;

  const listHTML = tasks.length === 0
    ? `<p class="section-desc" style="margin-bottom:0.5rem;">No daily tasks yet. Click <strong>Edit</strong> to add recurring habits.</p>`
    : `<ul class="task-list">
        ${tasks.map(t => {
          const checked = Boolean(statusMap[t.id]);
          return `
            <li class="task-item ${checked ? "completed" : ""}">
              <label class="task-check-label">
                <input type="checkbox" class="task-checkbox" data-task-id="${escapeHTML(t.id)}" ${checked ? "checked" : ""}>
                <span class="task-text">${escapeHTML(t.text)}</span>
              </label>
              ${isEditingTasks ? `<button type="button" class="task-delete-btn" data-delete-task="${escapeHTML(t.id)}" title="Remove task">✕</button>` : ""}
            </li>
          `;
        }).join("")}
      </ul>`;

  const editorHTML = isEditingTasks
    ? `<form id="add-task-form" class="task-add-form">
        <input type="text" id="new-task-input" class="task-add-input" placeholder="Add recurring daily task..." required />
        <button type="submit" class="btn-mini" style="color:var(--primary);border-color:var(--primary);">+ Add</button>
      </form>`
    : "";

  return `
    <article id="feed-card-tasks" class="card feed-card card-green" draggable="true" data-feed-mod-id="tasks">
      <div>
        <div class="card-header-flex">
          <span class="badge badge-green">✅ Daily Tasks</span>
          <div class="card-controls-group">
            ${buildReorderControlsHTML("tasks", index, total)}
            <button type="button" id="toggle-task-edit-btn" class="btn-mini">
              ${isEditingTasks ? "Done" : "Edit"}
            </button>
          </div>
        </div>
        ${listHTML}
        ${editorHTML}
      </div>
      <div class="task-progress">${completedCount} / ${tasks.length} completed today</div>
    </article>
  `;
}

/* User-Created Interactive Custom Module Card (Checklist, Slider, or Textbox) */
function buildCustomCardHTML(mod, todayKey, index, total) {
  const cfg = mod.customConfig;
  const isEditing = editingCustomId === mod.id;
  const valuesMap = getTodayCustomValues(todayKey);
  const currentVal = valuesMap[mod.id];

  const headerHTML = `
    <div class="card-header-flex">
      ${isEditing
        ? `<input type="text" class="editable-title-input" data-edit-title-id="${escapeHTML(mod.id)}" value="${escapeHTML(cfg.title)}" />`
        : `<span class="badge badge-${mod.accentClass}">✨ ${escapeHTML(cfg.title)}</span>`
      }
      <div class="card-controls-group">
        ${buildReorderControlsHTML(mod.id, index, total)}
        <button type="button" class="btn-mini custom-edit-toggle" data-custom-edit-id="${escapeHTML(mod.id)}">
          ${isEditing ? "Done" : "Edit"}
        </button>
      </div>
    </div>
  `;

  let bodyHTML = "";
  let footerHTML = "";

  if (cfg.type === "slider") {
    const val = typeof currentVal?.value === "number" ? currentVal.value : 5;
    const minLabel = cfg.minLabel || "Low (1)";
    const maxLabel = cfg.maxLabel || "High (10)";
    bodyHTML = `
      <div class="custom-slider-wrap">
        <div class="custom-slider-readout">
          <span>Rating</span>
          <span class="custom-slider-value" id="slider-val-${escapeHTML(mod.id)}">${val} / 10</span>
        </div>
        <input type="range" min="1" max="10" value="${val}" class="custom-range" data-custom-slider="${escapeHTML(mod.id)}" />
        <div class="custom-slider-labels">
          <span>${escapeHTML(minLabel)}</span>
          <span>${escapeHTML(maxLabel)}</span>
        </div>
      </div>
    `;
  } else if (cfg.type === "checklist") {
    const items = cfg.items || [];
    const checkedMap = currentVal?.checked || {};
    const doneCount = items.filter(it => Boolean(checkedMap[it.id])).length;

    const listHTML = items.length === 0
      ? `<p class="section-desc">Click <strong>Edit</strong> to add checklist items.</p>`
      : `<ul class="task-list">
          ${items.map(it => {
            const isChecked = Boolean(checkedMap[it.id]);
            return `
              <li class="task-item ${isChecked ? "completed" : ""}">
                <label class="task-check-label">
                  <input type="checkbox" class="task-checkbox custom-check-input" data-custom-mod="${escapeHTML(mod.id)}" data-custom-item="${escapeHTML(it.id)}" ${isChecked ? "checked" : ""}>
                  <span class="task-text">${escapeHTML(it.text)}</span>
                </label>
                ${isEditing ? `<button type="button" class="task-delete-btn custom-del-item" data-custom-mod="${escapeHTML(mod.id)}" data-del-item="${escapeHTML(it.id)}" title="Remove item">✕</button>` : ""}
              </li>
            `;
          }).join("")}
        </ul>`;

    const addFormHTML = isEditing
      ? `<form class="task-add-form custom-add-item-form" data-custom-mod="${escapeHTML(mod.id)}">
          <input type="text" class="task-add-input" placeholder="Add checklist item..." required />
          <button type="submit" class="btn-mini" style="color:var(--primary);border-color:var(--primary);">+ Add</button>
        </form>`
      : "";

    bodyHTML = `${listHTML}${addFormHTML}`;
    footerHTML = `<div class="task-progress">${doneCount} / ${items.length} completed today</div>`;
  } else {
    const textVal = currentVal?.text || "";
    const placeholder = cfg.placeholder || "Write your daily note...";
    bodyHTML = `
      <textarea class="custom-card-textarea" data-custom-text="${escapeHTML(mod.id)}" placeholder="${escapeHTML(placeholder)}">${escapeHTML(textVal)}</textarea>
    `;
  }

  return `
    <article id="feed-card-${escapeHTML(mod.id)}" class="card feed-card card-${mod.accentClass}" draggable="true" data-feed-mod-id="${escapeHTML(mod.id)}">
      <div>
        ${headerHTML}
        ${bodyHTML}
      </div>
      ${footerHTML}
    </article>
  `;
}

function attachInteractiveListeners(todayKey) {
  document.querySelectorAll(".move-mod-left").forEach(btn => {
    btn.addEventListener("click", () => {
      moveActiveModule(btn.dataset.moveId, -1, todayKey);
    });
  });

  document.querySelectorAll(".move-mod-right").forEach(btn => {
    btn.addEventListener("click", () => {
      moveActiveModule(btn.dataset.moveId, 1, todayKey);
    });
  });

  document.querySelectorAll(".feed-card[data-feed-mod-id]").forEach(card => {
    card.addEventListener("dragstart", (e) => {
      if (["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(e.target.tagName)) {
        e.preventDefault();
        return;
      }
      draggedModuleId = card.dataset.feedModId;
      card.classList.add("dragging");
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", draggedModuleId);
      }
    });

    card.addEventListener("dragover", (e) => {
      e.preventDefault();
      if (draggedModuleId && card.dataset.feedModId !== draggedModuleId) {
        card.classList.add("drag-over");
      }
    });

    card.addEventListener("dragleave", () => {
      card.classList.remove("drag-over");
    });

    card.addEventListener("drop", (e) => {
      e.preventDefault();
      card.classList.remove("drag-over");
      const targetId = card.dataset.feedModId;
      if (draggedModuleId && targetId && draggedModuleId !== targetId) {
        reorderActiveModulesByDrag(draggedModuleId, targetId, todayKey);
      }
    });

    card.addEventListener("dragend", () => {
      draggedModuleId = null;
      document.querySelectorAll(".feed-card").forEach(c => c.classList.remove("dragging", "drag-over"));
    });
  });

  const editBtn = document.getElementById("toggle-task-edit-btn");
  if (editBtn) {
    editBtn.addEventListener("click", () => {
      isEditingTasks = !isEditingTasks;
      syncAndRenderModules(todayKey);
    });
  }

  document.querySelectorAll(".task-checkbox:not(.custom-check-input)").forEach(cb => {
    cb.addEventListener("change", (e) => {
      toggleTaskCompletion(todayKey, e.target.dataset.taskId, e.target.checked);
      syncAndRenderModules(todayKey);
    });
  });

  document.querySelectorAll(".task-delete-btn:not(.custom-del-item)").forEach(btn => {
    btn.addEventListener("click", (e) => {
      const updated = getRecurringTasks().filter(t => t.id !== e.target.dataset.deleteTask);
      saveRecurringTasks(updated);
      markUnsaved();
      syncAndRenderModules(todayKey);
    });
  });

  const addForm = document.getElementById("add-task-form");
  if (addForm) {
    addForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const input = document.getElementById("new-task-input");
      const text = input.value.trim();
      if (!text) return;
      saveRecurringTasks([...getRecurringTasks(), { id: `task_${Date.now()}`, text }]);
      markUnsaved();
      syncAndRenderModules(todayKey);
      const nextInput = document.getElementById("new-task-input");
      if (nextInput) nextInput.focus();
    });
  }

  document.querySelectorAll(".custom-edit-toggle").forEach(btn => {
    btn.addEventListener("click", (e) => {
      const modId = e.target.dataset.customEditId;
      if (editingCustomId === modId) {
        const titleInput = document.querySelector(`.editable-title-input[data-edit-title-id="${modId}"]`);
        if (titleInput && titleInput.value.trim()) {
          const list = getCustomModules().map(cm =>
            cm.id === modId ? { ...cm, title: titleInput.value.trim() } : cm
          );
          saveCustomModules(list);
          markUnsaved();
          renderModuleToggles(todayKey);
        }
        editingCustomId = null;
      } else {
        editingCustomId = modId;
      }
      syncAndRenderModules(todayKey);
    });
  });

  document.querySelectorAll(".custom-range").forEach(slider => {
    slider.addEventListener("input", (e) => {
      const modId = e.target.dataset.customSlider;
      const val = Number(e.target.value);
      const readout = document.getElementById(`slider-val-${modId}`);
      if (readout) readout.textContent = `${val} / 10`;
      const vals = getTodayCustomValues(todayKey);
      vals[modId] = { type: "slider", value: val };
      sessionCustomValues = vals;
      markUnsaved();
    });
  });

  document.querySelectorAll(".custom-card-textarea").forEach(area => {
    area.addEventListener("input", (e) => {
      const modId = e.target.dataset.customText;
      const vals = getTodayCustomValues(todayKey);
      vals[modId] = { type: "textbox", text: e.target.value };
      sessionCustomValues = vals;
      markUnsaved();
    });
  });

  document.querySelectorAll(".custom-check-input").forEach(cb => {
    cb.addEventListener("change", (e) => {
      const modId = e.target.dataset.customMod;
      const itemId = e.target.dataset.customItem;
      const vals = getTodayCustomValues(todayKey);
      const existing = vals[modId]?.checked || {};
      existing[itemId] = e.target.checked;
      vals[modId] = { type: "checklist", checked: existing };
      sessionCustomValues = vals;
      markUnsaved();
      syncAndRenderModules(todayKey);
    });
  });

  document.querySelectorAll(".custom-del-item").forEach(btn => {
    btn.addEventListener("click", (e) => {
      const modId = e.target.dataset.customMod;
      const itemId = e.target.dataset.delItem;
      const list = getCustomModules().map(cm => {
        if (cm.id !== modId) return cm;
        return { ...cm, items: (cm.items || []).filter(it => it.id !== itemId) };
      });
      saveCustomModules(list);
      markUnsaved();
      syncAndRenderModules(todayKey);
    });
  });

  document.querySelectorAll(".custom-add-item-form").forEach(form => {
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const modId = e.target.dataset.customMod;
      const input = e.target.querySelector("input");
      const text = input.value.trim();
      if (!text) return;
      const list = getCustomModules().map(cm => {
        if (cm.id !== modId) return cm;
        return {
          ...cm,
          items: [...(cm.items || []), { id: `ci_${Date.now()}`, text }]
        };
      });
      saveCustomModules(list);
      markUnsaved();
      syncAndRenderModules(todayKey);
    });
  });
}

function formatModuleText(modId, text) {
  if (modId === "bible") {
    return `“${escapeHTML(text)}”`;
  }
  const safe = escapeHTML(text);
  return safe.replace(
    /\[Answer:\s*(.+?)\]/,
    `<details style="margin-top:0.55rem;cursor:pointer;"><summary style="color:var(--primary);font-weight:600;user-select:none;">Reveal Answer</summary><span style="display:block;margin-top:0.3rem;color:var(--text);">$1</span></details>`
  );
}

function buildModuleCardHTML(mod, text, meta, todayKey, index, total) {
  if (mod.id === "tasks") {
    return buildTasksCardHTML(todayKey, index, total);
  }
  if (mod.isCustom && mod.isInteractive) {
    return buildCustomCardHTML(mod, todayKey, index, total);
  }
  const formattedText = formatModuleText(mod.id, text);
  const metaHTML = meta ? `<cite class="quote-meta">— ${escapeHTML(meta)}</cite>` : "";

  return `
    <article id="feed-card-${escapeHTML(mod.id)}" class="card feed-card card-${mod.accentClass}" draggable="true" data-feed-mod-id="${escapeHTML(mod.id)}">
      <div class="card-header">
        <span class="badge badge-${mod.accentClass}">${escapeHTML(mod.label)}</span>
        <div class="card-controls-group">
          ${buildReorderControlsHTML(mod.id, index, total)}
        </div>
      </div>
      <div class="quote-text">${formattedText}</div>
      ${metaHTML}
    </article>
  `;
}

async function syncAndRenderModules(todayKey) {
  const activeIds = getActiveModules();
  const allMap = getAllModulesMap();
  const grid = document.getElementById("feeds-grid");
  if (!grid) return;

  if (activeIds.length === 0) {
    grid.innerHTML = "";
    grid.classList.add("empty-feeds");
    return;
  }

  grid.classList.remove("empty-feeds");

  if (Object.keys(sessionFeedsCache).length === 0) {
    const savedToday = getAllData()[todayKey]?.feeds || {};
    sessionFeedsCache = { ...savedToday };
  }

  const renderGrid = () => {
    const currentActive = getActiveModules();
    const currentMap = getAllModulesMap();
    if (currentActive.length === 0) {
      grid.innerHTML = "";
      grid.classList.add("empty-feeds");
      return;
    }
    grid.classList.remove("empty-feeds");
    const total = currentActive.length;
    grid.innerHTML = currentActive.map((id, index) => {
      const mod = currentMap[id];
      const item = sessionFeedsCache[id];
      return buildModuleCardHTML(
        mod,
        item ? item.text : "Loading...",
        item ? item.meta : "",
        todayKey,
        index,
        total
      );
    }).join("");

    attachInteractiveListeners(todayKey);
  };

  renderGrid();

  const missingIds = activeIds.filter(id => allMap[id] && !allMap[id].isInteractive && !sessionFeedsCache[id]);
  if (missingIds.length === 0) return;

  await Promise.allSettled(
    missingIds.map(async (id) => {
      const mod = allMap[id];
      try {
        sessionFeedsCache[id] = await mod.fetch();
      } catch (err) {
        console.warn(`Fallback/error for module "${id}":`, err);
        sessionFeedsCache[id] = mod.fallback || {
          text: `Failed to fetch ${mod.customConfig?.url || "API"} (check URL or browser CORS policy).`,
          meta: "API Error"
        };
      }
      renderGrid();
    })
  );
}

function buildToggleCardHTML(mod, activeIds) {
  const isLong = mod.label.length > 26 || mod.description.length > 36;
  return `
    <div class="module-toggle-item" data-card-id="${escapeHTML(mod.id)}">
      <div class="module-info" role="button" tabindex="0" aria-expanded="false" title="Click to expand or collapse full details">
        <span class="module-title">${escapeHTML(mod.label)}</span>
        <span class="module-desc">${escapeHTML(mod.description)}</span>
        ${isLong ? `<span class="module-expand-hint">Show more ▾</span>` : ""}
      </div>
      <div class="module-actions-end">
        ${mod.isCustom ? `<button type="button" class="module-delete-btn" data-delete-custom-mod="${escapeHTML(mod.id)}" title="Delete custom module">🗑</button>` : ""}
        <label class="switch" aria-label="Toggle ${escapeHTML(mod.label)}">
          <input type="checkbox" id="toggle-${escapeHTML(mod.id)}" data-module-id="${escapeHTML(mod.id)}" ${activeIds.has(mod.id) ? "checked" : ""}>
          <span class="slider"></span>
        </label>
      </div>
    </div>
  `;
}

function renderModuleToggles(todayKey) {
  const builtinContainer = document.getElementById("builtin-module-toggles");
  const customContainer = document.getElementById("custom-module-toggles");
  const drawer = document.getElementById("module-drawer");
  if (!builtinContainer || !customContainer || !drawer) return;

  const activeIds = new Set(getActiveModules());
  const allModules = Object.values(getAllModulesMap());

  const builtinModules = allModules.filter(m => !m.isCustom);
  const customModules = allModules.filter(m => m.isCustom);

  builtinContainer.innerHTML = builtinModules.map(mod => buildToggleCardHTML(mod, activeIds)).join("");

  customContainer.innerHTML = customModules.length > 0
    ? customModules.map(mod => buildToggleCardHTML(mod, activeIds)).join("")
    : `<p class="empty-custom-msg">No custom modules yet. Use the form below to create a custom tracker, checklist, or JSON API feed.</p>`;

  drawer.querySelectorAll(".module-info").forEach(infoEl => {
    const toggleExpand = () => {
      const card = infoEl.closest(".module-toggle-item");
      const expanded = card.classList.toggle("expanded");
      infoEl.setAttribute("aria-expanded", String(expanded));
      const hint = infoEl.querySelector(".module-expand-hint");
      if (hint) {
        hint.textContent = expanded ? "Show less ▴" : "Show more ▾";
      }
    };

    infoEl.addEventListener("click", toggleExpand);
    infoEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        toggleExpand();
      }
    });
  });

  drawer.querySelectorAll("input[type='checkbox']").forEach(checkbox => {
    checkbox.addEventListener("change", (e) => {
      const id = e.target.dataset.moduleId;
      const current = getActiveModules();
      if (e.target.checked) {
        if (!current.includes(id)) current.push(id);
        setActiveModules(current);
      } else {
        setActiveModules(current.filter(item => item !== id));
      }
      markUnsaved();
      syncAndRenderModules(todayKey);
    });
  });

  drawer.querySelectorAll("[data-delete-custom-mod]").forEach(btn => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const delId = e.target.dataset.deleteCustomMod;
      saveCustomModules(getCustomModules().filter(cm => cm.id !== delId));
      setActiveModules(getActiveModules().filter(id => id !== delId));
      delete sessionFeedsCache[delId];
      markUnsaved();
      renderModuleToggles(todayKey);
      syncAndRenderModules(todayKey);
    });
  });
}

function initCustomModuleBuilder(todayKey) {
  const typeSelect = document.getElementById("custom-mod-type");
  const optLabel = document.getElementById("builder-options-label");
  const optInput = document.getElementById("custom-mod-options");
  const apiPathWrap = document.getElementById("builder-api-path-wrap");
  const apiPathInput = document.getElementById("custom-mod-api-path");
  const form = document.getElementById("create-module-form");

  const apiHelpBtn = document.getElementById("api-help-toggle");
  const apiHelpPanel = document.getElementById("api-examples-panel");
  if (apiHelpBtn && apiHelpPanel) {
    apiHelpBtn.addEventListener("click", () => {
      const isHidden = apiHelpPanel.classList.toggle("hidden");
      apiHelpBtn.setAttribute("aria-expanded", String(!isHidden));
    });
  }

  document.querySelectorAll(".fill-api-example").forEach(btn => {
    btn.addEventListener("click", () => {
      typeSelect.value = "api";
      typeSelect.dispatchEvent(new Event("change"));
      document.getElementById("custom-mod-title").value = btn.dataset.exTitle || "";
      optInput.value = btn.dataset.exUrl || "";
      apiPathInput.value = btn.dataset.exPath || "";
    });
  });

  typeSelect.addEventListener("change", () => {
    const val = typeSelect.value;
    apiPathWrap.classList.toggle("hidden", val !== "api");

    if (val === "api") {
      optLabel.textContent = "GET Endpoint URL";
      optInput.placeholder = "https://api.example.com/daily";
      optInput.required = true;
      apiPathInput.required = true;
    } else {
      optInput.required = false;
      apiPathInput.required = false;
      if (val === "checklist") {
        optLabel.textContent = "Starter Items (comma-separated)";
        optInput.placeholder = "e.g., Read 10 pages, Stretch, Water plants";
      } else if (val === "slider") {
        optLabel.textContent = "Low / High Labels (comma-separated)";
        optInput.placeholder = "e.g., Drained, Unstoppable";
      } else {
        optLabel.textContent = "Placeholder Text (Optional)";
        optInput.placeholder = "e.g., Write a quick thought...";
      }
    }
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const title = document.getElementById("custom-mod-title").value.trim();
    const type = typeSelect.value;
    const rawOpt = optInput.value.trim();
    if (!title) return;

    const accents = ["cyan", "purple", "gold", "amber"];
    const accentClass = accents[getCustomModules().length % accents.length];
    const id = `custom_${Date.now()}`;

    const newModule = { id, title, type, accentClass };

    if (type === "api") {
      const [textPath, metaPath] = apiPathInput.value.split("|").map(s => s.trim());
      newModule.url = rawOpt;
      newModule.textPath = textPath || "text";
      newModule.metaPath = metaPath || "";
    } else if (type === "checklist") {
      const parts = rawOpt ? rawOpt.split(",").map(s => s.trim()).filter(Boolean) : [];
      newModule.items = parts.map((text, idx) => ({ id: `ci_${Date.now()}_${idx}`, text }));
    } else if (type === "slider") {
      const [minL, maxL] = rawOpt.split(",").map(s => s.trim());
      newModule.minLabel = minL || "Low (1)";
      newModule.maxLabel = maxL || "High (10)";
    } else {
      newModule.placeholder = rawOpt || "Write your daily note...";
    }

    saveCustomModules([...getCustomModules(), newModule]);
    setActiveModules([...getActiveModules(), id]);
    markUnsaved();

    form.reset();
    typeSelect.dispatchEvent(new Event("change"));
    renderModuleToggles(todayKey);
    syncAndRenderModules(todayKey);
  });
}

function loadTodayJournal(todayKey) {
  const entry = getAllData()[todayKey]?.journal;
  document.getElementById("goals").value = entry?.goals || "";
  document.getElementById("resolutions").value = entry?.resolutions || "";
  document.getElementById("accomplishments").value = entry?.accomplishments || "";
}

function populateArchiveDropdown() {
  const select = document.getElementById("archive-select");
  const all = getAllData();
  const dates = Object.keys(all).sort().reverse();

  select.innerHTML = `<option value="">Browse saved dates (${dates.length})...</option>`;
  dates.forEach(date => {
    const opt = document.createElement("option");
    opt.value = date;
    opt.textContent = date;
    select.appendChild(opt);
  });
}

function renderArchiveEntry(dateKey) {
  const display = document.getElementById("archive-display");
  const emptyState = document.getElementById("archive-empty");

  if (!dateKey) {
    display.classList.add("hidden");
    emptyState.classList.remove("hidden");
    return;
  }

  const data = getAllData()[dateKey];
  if (!data) return;

  const j = data.journal || {};
  const f = data.feeds || {};
  const taskSnap = data.taskSnapshot || [];
  const customSnap = data.customSnapshots || [];
  const allMap = getAllModulesMap();

  const taskArchiveBlock = taskSnap.length > 0
    ? `<div class="archive-block">
        <h4>✅ Daily Tasks</h4>
        <div>${taskSnap.map(t => `${t.done ? "☑" : "☐"} ${escapeHTML(t.text)}`).join("\n")}</div>
      </div>`
    : "";

  const customArchiveBlocks = customSnap.map(cs => {
    let content = "";
    if (cs.type === "slider") {
      content = `${cs.value} / 10`;
    } else if (cs.type === "checklist") {
      content = cs.items.length > 0
        ? cs.items.map(it => `${it.done ? "☑" : "☐"} ${escapeHTML(it.text)}`).join("\n")
        : "<em>No items</em>";
    } else {
      content = cs.text ? escapeHTML(cs.text) : "<em>No note recorded</em>";
    }
    return `
      <div class="archive-block">
        <h4>✨ ${escapeHTML(cs.title)}</h4>
        <div>${content}</div>
      </div>
    `;
  }).join("");

  const savedFeedBlocks = Object.entries(f).map(([id, item]) => {
    const mod = allMap[id];
    const title = mod ? mod.label : (item.label || id.toUpperCase());
    const formatted = formatModuleText(id, item.text || "");
    const meta = item.meta ? `<div class="quote-meta">— ${escapeHTML(item.meta)}</div>` : "";
    return `
      <div class="archive-block">
        <h4>${escapeHTML(title)}</h4>
        <div>${formatted}</div>
        ${meta}
      </div>
    `;
  }).join("");

  display.innerHTML = `
    <div class="archive-block">
      <h4>🎯 Goals</h4>
      <p>${j.goals ? escapeHTML(j.goals) : "<em>No goals recorded</em>"}</p>
    </div>
    <div class="archive-block">
      <h4>🧭 Resolutions</h4>
      <p>${j.resolutions ? escapeHTML(j.resolutions) : "<em>No update recorded</em>"}</p>
    </div>
    <div class="archive-block">
      <h4>🏆 Accomplishments</h4>
      <p>${j.accomplishments ? escapeHTML(j.accomplishments) : "<em>No accomplishments recorded</em>"}</p>
    </div>
    ${taskArchiveBlock}
    ${customArchiveBlocks}
    ${savedFeedBlocks ? `<hr class="archive-divider" />${savedFeedBlocks}` : ""}
  `;

  emptyState.classList.add("hidden");
  display.classList.remove("hidden");
}

function dismissWelcomeBanner() {
  localStorage.setItem(ONBOARDED_KEY, "true");
  const banner = document.getElementById("welcome-banner");
  if (banner) banner.classList.add("hidden");
}

function initWelcomeBanner() {
  const banner = document.getElementById("welcome-banner");
  if (!banner) return;

  const alreadyOnboarded = localStorage.getItem(ONBOARDED_KEY) === "true";
  const hasExistingHistory = Object.keys(getAllData()).length > 0;

  if (!alreadyOnboarded && !hasExistingHistory) {
    banner.classList.remove("hidden");
  }

  document.getElementById("dismiss-welcome-btn")?.addEventListener("click", dismissWelcomeBanner);
  document.getElementById("welcome-got-it-btn")?.addEventListener("click", dismissWelcomeBanner);
  document.getElementById("welcome-restore-btn")?.addEventListener("click", () => {
    document.getElementById("import-file")?.click();
  });
}

function isPlainObject(val) {
  return Boolean(val) && typeof val === "object" && !Array.isArray(val);
}

function restoreFromBackupPayload(parsed, todayKey) {
  if (!isPlainObject(parsed)) {
    throw new Error("Backup file must contain a JSON object.");
  }

  let restoredEntries = null;
  if (isPlainObject(parsed.entries)) {
    restoredEntries = parsed.entries;
  } else {
    const dateKeys = Object.keys(parsed).filter(k => /^\d{4}-\d{2}-\d{2}$/.test(k));
    if (dateKeys.length > 0) {
      restoredEntries = {};
      dateKeys.forEach(k => {
        if (isPlainObject(parsed[k])) restoredEntries[k] = parsed[k];
      });
    }
  }

  if (!restoredEntries) {
    throw new Error("Unrecognized backup format: missing valid dashboard entries.");
  }

  const existingEntriesCount = Object.keys(getAllData()).length;
  const incomingEntriesCount = Object.keys(restoredEntries).length;
  if (existingEntriesCount > 0 || hasUnsavedChanges) {
    const confirmed = window.confirm(
      `Restore ${incomingEntriesCount} saved day(s) from this backup? This will replace your current browser dashboard data.`
    );
    if (!confirmed) return false;
  }

  localStorage.setItem(STORAGE_KEY, JSON.stringify(restoredEntries));

  if (Array.isArray(parsed.recurringTasks)) {
    saveRecurringTasks(parsed.recurringTasks);
  }
  if (Array.isArray(parsed.customModules)) {
    saveCustomModules(parsed.customModules);
  }
  if (Array.isArray(parsed.activeModules)) {
    setActiveModules(parsed.activeModules);
  }

  isEditingTasks = false;
  editingCustomId = null;
  sessionFeedsCache = {};
  sessionTaskStatus = {};
  sessionCustomValues = {};

  renderModuleToggles(todayKey);
  syncAndRenderModules(todayKey);
  loadTodayJournal(todayKey);
  populateArchiveDropdown();
  renderArchiveEntry("");

  dismissWelcomeBanner();
  markSaved(`✓ Restored (${incomingEntriesCount}d)`);
  return true;
}

document.addEventListener("DOMContentLoaded", () => {
  const todayKey = getTodayKey();
  const options = { weekday: "long", year: "numeric", month: "long", day: "numeric" };
  document.getElementById("current-date").textContent = new Date().toLocaleDateString(undefined, options);

  setGreeting();
  initTheme();
  initWelcomeBanner();
  initCustomModuleBuilder(todayKey);
  renderModuleToggles(todayKey);
  syncAndRenderModules(todayKey);
  loadTodayJournal(todayKey);
  populateArchiveDropdown();

  ["goals", "resolutions", "accomplishments"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener("input", markUnsaved);
  });

  window.addEventListener("beforeunload", (e) => {
    if (!hasUnsavedChanges) return;
    e.preventDefault();
    e.returnValue = "";
  });

  const drawer = document.getElementById("module-drawer");
  const customizeBtn = document.getElementById("customize-btn");
  const closeDrawerBtn = document.getElementById("close-drawer-btn");

  customizeBtn.addEventListener("click", () => {
    const isHidden = drawer.classList.toggle("hidden");
    customizeBtn.setAttribute("aria-expanded", String(!isHidden));
  });

  closeDrawerBtn.addEventListener("click", () => {
    drawer.classList.add("hidden");
    customizeBtn.setAttribute("aria-expanded", "false");
  });

  // Save Today's Entry (triggered from top-bar Save button)
  document.getElementById("journal-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const activeIds = getActiveModules();
    const allMap = getAllModulesMap();

    const journal = {
      goals: document.getElementById("goals").value.trim(),
      resolutions: document.getElementById("resolutions").value.trim(),
      accomplishments: document.getElementById("accomplishments").value.trim(),
      updatedAt: new Date().toISOString()
    };

    const activeFeedsToSave = {};
    activeIds.forEach(id => {
      const mod = allMap[id];
      if (mod && !mod.isInteractive && sessionFeedsCache[id]) {
        activeFeedsToSave[id] = {
          ...sessionFeedsCache[id],
          label: mod.label
        };
      }
    });

    let tasksToSave = {};
    let taskSnapshotToSave = [];
    if (activeIds.includes("tasks")) {
      const tasks = getRecurringTasks();
      const statusMap = getTodayTaskStatus(todayKey);
      tasksToSave = { ...statusMap };
      taskSnapshotToSave = tasks.map(t => ({
        id: t.id,
        text: t.text,
        done: Boolean(statusMap[t.id])
      }));
    }

    const customVals = getTodayCustomValues(todayKey);
    const customModulesToSave = {};
    const customSnapshotsToSave = [];

    getCustomModules().forEach(cm => {
      if (cm.type === "api" || !activeIds.includes(cm.id)) return;
      const valObj = customVals[cm.id] || {};
      customModulesToSave[cm.id] = valObj;

      if (cm.type === "slider") {
        customSnapshotsToSave.push({
          id: cm.id,
          title: cm.title,
          type: "slider",
          value: typeof valObj.value === "number" ? valObj.value : 5
        });
      } else if (cm.type === "checklist") {
        const checkedMap = valObj.checked || {};
        customSnapshotsToSave.push({
          id: cm.id,
          title: cm.title,
          type: "checklist",
          items: (cm.items || []).map(it => ({
            text: it.text,
            done: Boolean(checkedMap[it.id])
          }))
        });
      } else {
        customSnapshotsToSave.push({
          id: cm.id,
          title: cm.title,
          type: "textbox",
          text: (valObj.text || "").trim()
        });
      }
    });

    saveDayData(todayKey, {
      journal,
      feeds: activeFeedsToSave,
      tasks: tasksToSave,
      taskSnapshot: taskSnapshotToSave,
      customModules: customModulesToSave,
      customSnapshots: customSnapshotsToSave
    });

    populateArchiveDropdown();

    const archiveSelect = document.getElementById("archive-select");
    if (archiveSelect.value === todayKey) {
      renderArchiveEntry(todayKey);
    }

    markSaved();
  });

  document.getElementById("archive-select").addEventListener("change", (e) => {
    renderArchiveEntry(e.target.value);
  });

  document.getElementById("export-btn").addEventListener("click", () => {
    const exportPayload = {
      recurringTasks: getRecurringTasks(),
      customModules: getCustomModules(),
      activeModules: getActiveModules(),
      entries: getAllData()
    };
    const blob = new Blob([JSON.stringify(exportPayload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `daily-dashboard-backup-${todayKey}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  const importBtn = document.getElementById("import-btn");
  const importFile = document.getElementById("import-file");

  importBtn.addEventListener("click", () => {
    importFile.click();
  });

  importFile.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const rawText = await file.text();
      const parsed = JSON.parse(rawText);
      restoreFromBackupPayload(parsed, todayKey);
    } catch (err) {
      alert(`Could not restore backup: ${err.message}`);
    } finally {
      importFile.value = "";
    }
  });
});
