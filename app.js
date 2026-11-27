const STORAGE_KEY = "brother_daily_dashboard_v1";
const THEME_KEY = "brother_dashboard_theme";
const MODULES_KEY = "brother_dashboard_active_modules";

// Helper: Prevents slow APIs from hanging on "Loading..."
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

// Modular Registry: Add new daily feed widgets here anytime
const FEED_MODULES = {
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
  },
  arxiv: {
    id: "arxiv",
    label: "🤖 Research Spark",
    description: "Random recent Machine Learning or EdTech paper from arXiv",
    accentClass: "purple",
    defaultEnabled: false,
    fallback: {
      text: "Attention Is All You Need — Proposes the Transformer architecture based solely on attention mechanisms.",
      meta: "arXiv • cs.CL"
    },
    async fetch() {
      const start = Math.floor(Math.random() * 40);
      const url = `https://export.arxiv.org/api/query?search_query=cat:cs.LG+AND+all:education&start=${start}&max_results=1`;
      const xmlText = await fetchWithTimeout(url).then(r => r.text());
      const doc = new DOMParser().parseFromString(xmlText, "text/xml");
      const entry = doc.querySelector("entry");
      if (!entry) throw new Error("No arXiv entry found");
      const title = entry.querySelector("title").textContent.replace(/\s+/g, " ").trim();
      const summary = entry.querySelector("summary").textContent.replace(/\s+/g, " ").trim();
      const shortSummary = summary.length > 180 ? summary.slice(0, 177) + "..." : summary;
      return { text: `${title} — ${shortSummary}`, meta: "arXiv (cs.LG)" };
    }
  }
};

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

function getActiveModules() {
  try {
    const raw = localStorage.getItem(MODULES_KEY);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter(id => Boolean(FEED_MODULES[id]));
      }
    }
  } catch {
    localStorage.removeItem(MODULES_KEY);
  }
  return Object.values(FEED_MODULES)
    .filter(m => m.defaultEnabled)
    .map(m => m.id);
}

function setActiveModules(ids) {
  localStorage.setItem(MODULES_KEY, JSON.stringify(ids));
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

function formatModuleText(modId, text) {
  if (modId === "bible") {
    return `“${text}”`;
  }
  return text.replace(
    /\[Answer:\s*(.+?)\]/,
    `<details style="margin-top:0.55rem;cursor:pointer;"><summary style="color:var(--primary);font-weight:600;user-select:none;">Reveal Answer</summary><span style="display:block;margin-top:0.3rem;color:var(--text);">$1</span></details>`
  );
}

function buildModuleCardHTML(mod, text, meta) {
  const formattedText = formatModuleText(mod.id, text);
  const metaHTML = meta ? `<cite class="quote-meta">— ${meta}</cite>` : "";

  return `
    <article id="feed-card-${mod.id}" class="card feed-card card-${mod.accentClass}">
      <div class="card-header">
        <span class="badge badge-${mod.accentClass}">${mod.label}</span>
      </div>
      <div class="quote-text">${formattedText}</div>
      ${metaHTML}
    </article>
  `;
}

// Fetch only enabled modules that aren't already cached for today
async function syncAndRenderModules(todayKey) {
  const activeIds = getActiveModules();
  const grid = document.getElementById("feeds-grid");
  if (!grid) return;

  if (activeIds.length === 0) {
    grid.innerHTML = "";
    grid.classList.add("empty-feeds");
    return;
  }

  grid.classList.remove("empty-feeds");
  const all = getAllData();
  const cachedFeeds = all[todayKey]?.feeds || {};

  const renderGrid = (feedsMap) => {
    const currentActive = getActiveModules();
    if (currentActive.length === 0) {
      grid.innerHTML = "";
      grid.classList.add("empty-feeds");
      return;
    }
    grid.classList.remove("empty-feeds");
    grid.innerHTML = currentActive.map(id => {
      const mod = FEED_MODULES[id];
      const item = feedsMap[id];
      return buildModuleCardHTML(
        mod,
        item ? item.text : "Loading...",
        item ? item.meta : ""
      );
    }).join("");
  };

  renderGrid(cachedFeeds);

  const missingIds = activeIds.filter(id => !cachedFeeds[id]);
  if (missingIds.length === 0) return;

  const updatedFeeds = { ...cachedFeeds };

  await Promise.allSettled(
    missingIds.map(async (id) => {
      const mod = FEED_MODULES[id];
      try {
        updatedFeeds[id] = await mod.fetch();
      } catch (err) {
        console.warn(`Fallback used for module "${id}":`, err);
        updatedFeeds[id] = mod.fallback;
      }
      saveDayData(todayKey, { feeds: updatedFeeds });
      renderGrid(updatedFeeds);
    })
  );
}

function renderModuleToggles(todayKey) {
  const container = document.getElementById("module-toggles");
  const activeIds = new Set(getActiveModules());

  container.innerHTML = Object.values(FEED_MODULES).map(mod => `
    <label class="module-toggle-item" for="toggle-${mod.id}">
      <div class="module-info">
        <span class="module-title">${mod.label}</span>
        <span class="module-desc">${mod.description}</span>
      </div>
      <span class="switch">
        <input type="checkbox" id="toggle-${mod.id}" data-module-id="${mod.id}" ${activeIds.has(mod.id) ? "checked" : ""}>
        <span class="slider"></span>
      </span>
    </label>
  `).join("");

  container.querySelectorAll("input[type='checkbox']").forEach(checkbox => {
    checkbox.addEventListener("change", (e) => {
      const id = e.target.dataset.moduleId;
      const current = new Set(getActiveModules());
      if (e.target.checked) {
        current.add(id);
      } else {
        current.delete(id);
      }
      setActiveModules([...current]);
      syncAndRenderModules(todayKey);
    });
  });
}

function loadTodayJournal(todayKey) {
  const entry = getAllData()[todayKey]?.journal;
  if (!entry) return;
  document.getElementById("goals").value = entry.goals || "";
  document.getElementById("resolutions").value = entry.resolutions || "";
  document.getElementById("accomplishments").value = entry.accomplishments || "";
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

  const savedFeedBlocks = Object.entries(f).map(([id, item]) => {
    const mod = FEED_MODULES[id];
    const title = mod ? mod.label : id.toUpperCase();
    const formatted = formatModuleText(id, item.text || "");
    const meta = item.meta ? `<div class="quote-meta">— ${item.meta}</div>` : "";
    return `
      <div class="archive-block">
        <h4>${title}</h4>
        <div>${formatted}</div>
        ${meta}
      </div>
    `;
  }).join("");

  display.innerHTML = `
    <div class="archive-block">
      <h4>🎯 Goals</h4>
      <p>${j.goals || "<em>No goals recorded</em>"}</p>
    </div>
    <div class="archive-block">
      <h4>🧭 Resolutions</h4>
      <p>${j.resolutions || "<em>No update recorded</em>"}</p>
    </div>
    <div class="archive-block">
      <h4>🏆 Accomplishments</h4>
      <p>${j.accomplishments || "<em>No accomplishments recorded</em>"}</p>
    </div>
    ${savedFeedBlocks ? `<hr class="archive-divider" />${savedFeedBlocks}` : ""}
  `;

  emptyState.classList.add("hidden");
  display.classList.remove("hidden");
}

document.addEventListener("DOMContentLoaded", () => {
  const todayKey = getTodayKey();
  const options = { weekday: "long", year: "numeric", month: "long", day: "numeric" };
  document.getElementById("current-date").textContent = new Date().toLocaleDateString(undefined, options);

  setGreeting();
  initTheme();
  renderModuleToggles(todayKey);
  syncAndRenderModules(todayKey);
  loadTodayJournal(todayKey);
  populateArchiveDropdown();

  // Customizer Drawer Toggle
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

  // Journal Save
  document.getElementById("journal-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const journal = {
      goals: document.getElementById("goals").value.trim(),
      resolutions: document.getElementById("resolutions").value.trim(),
      accomplishments: document.getElementById("accomplishments").value.trim(),
      updatedAt: new Date().toISOString()
    };
    saveDayData(todayKey, { journal });
    populateArchiveDropdown();

    const status = document.getElementById("save-status");
    status.textContent = "✓ Saved";
    status.classList.add("visible");
    setTimeout(() => status.classList.remove("visible"), 2500);
  });

  // Archive Dropdown
  document.getElementById("archive-select").addEventListener("change", (e) => {
    renderArchiveEntry(e.target.value);
  });

  // Export JSON Backup
  document.getElementById("export-btn").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(getAllData(), null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `daily-dashboard-backup-${todayKey}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });
});
