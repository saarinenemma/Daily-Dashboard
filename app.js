const STORAGE_KEY = "brother_daily_dashboard_v1";
const THEME_KEY = "brother_dashboard_theme";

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

function setGreeting() {
  const hour = new Date().getHours();
  let greeting = "Good evening";
  if (hour < 12) greeting = "Good morning";
  else if (hour < 18) greeting = "Good afternoon";
  document.getElementById("greeting").textContent = greeting;
}

function initTheme() {
  const saved = localStorage.getItem(THEME_KEY) || "dark";
  document.documentElement.setAttribute("data-theme", saved);
  const toggleBtn = document.getElementById("theme-toggle");
  toggleBtn.textContent = saved === "dark" ? "☀️" : "🌙";

  toggleBtn.addEventListener("click", () => {
    const current = document.documentElement.getAttribute("data-theme");
    const next = current === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem(THEME_KEY, next);
    toggleBtn.textContent = next === "dark" ? "☀️" : "🌙";
  });
}

async function fetchDailyFeeds(todayKey) {
  const all = getAllData();
  const existing = all[todayKey]?.feeds;

  if (existing && existing.bible && existing.fact && existing.joke) {
    renderFeeds(existing);
    return;
  }

  const feeds = {
    bible: { text: "In the beginning was the Word, and the Word was with God, and the Word was God.", ref: "John 1:1" },
    fact: "Honey never spoils; archaeologists have found edible 3,000-year-old honey in Egyptian tombs.",
    joke: "Why do programmers prefer dark mode? Because light attracts bugs."
  };

  try {
    const [bibleRes, factRes, jokeRes] = await Promise.allSettled([
      fetch("https://bible-api.com/?random=verse").then(r => r.json()),
      fetch("https://uselessfacts.jsph.pl/api/v2/facts/random?language=en").then(r => r.json()),
      fetch("https://icanhazdadjoke.com/", { headers: { Accept: "application/json" } }).then(r => r.json())
    ]);

    if (bibleRes.status === "fulfilled" && bibleRes.value.text) {
      feeds.bible = {
        text: bibleRes.value.text.trim(),
        ref: bibleRes.value.reference
      };
    }
    if (factRes.status === "fulfilled" && factRes.value.text) {
      feeds.fact = factRes.value.text.trim();
    }
    if (jokeRes.status === "fulfilled" && jokeRes.value.joke) {
      feeds.joke = jokeRes.value.joke.trim();
    }
  } catch (err) {
    console.warn("API fetch fallback used:", err);
  }

  saveDayData(todayKey, { feeds });
  renderFeeds(feeds);
}

function renderFeeds(feeds) {
  document.getElementById("bible-text").textContent = `“${feeds.bible.text}”`;
  document.getElementById("bible-ref").textContent = `— ${feeds.bible.ref}`;
  document.getElementById("fact-text").textContent = feeds.fact;
  document.getElementById("joke-text").textContent = feeds.joke;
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
    <hr class="archive-divider" />
    <div class="archive-block">
      <h4>📖 Daily Scripture</h4>
      <p>“${f.bible?.text || ""}” — <strong>${f.bible?.ref || ""}</strong></p>
    </div>
    <div class="archive-block">
      <h4>🧠 Fun Fact & 👨 Dad Joke</h4>
      <p><strong>Fact:</strong> ${f.fact || ""}\n\n<strong>Joke:</strong> ${f.joke || ""}</p>
    </div>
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
  fetchDailyFeeds(todayKey);
  loadTodayJournal(todayKey);
  populateArchiveDropdown();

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

  document.getElementById("archive-select").addEventListener("change", (e) => {
    renderArchiveEntry(e.target.value);
  });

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
