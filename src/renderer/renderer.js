const API_BASE = "http://localhost:5600/api";
const appEl = document.getElementById("app");
const statusEl = document.getElementById("status");
const activityListEl = document.getElementById("activityList");
const settingsPanelEl = document.getElementById("settingsPanel");
const settingsButtonEl = document.getElementById("settingsButton");
const hideButtonEl = document.getElementById("hideButton");
const opacityInputEl = document.getElementById("opacityInput");
const pinnedInputEl = document.getElementById("pinnedInput");
const groupModeButtons = [...document.querySelectorAll("[data-group-mode]")];
const graphModeButtons = [...document.querySelectorAll("[data-graph-mode]")];
const CATEGORY_COLORS = {
  Games: "#ef4444",
  Browser: "#3b82f6",
  Communication: "#a855f7",
  Development: "#22c55e",
  System: "#94a3b8",
  Other: "#f59e0b",
};
const FALLBACK_COLORS = ["#14b8a6", "#eab308", "#ec4899", "#06b6d4"];

let settings = {
  opacity: 0.78,
  pinned: true,
  pollSeconds: 30,
  groupMode: "application",
  graphMode: "bars",
};
let pollTimer;
let latestItems = [];

function todayRange() {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  return {
    start: start.toISOString(),
    end: new Date().toISOString(),
  };
}

function formatDuration(seconds) {
  const totalSeconds = Math.max(0, Math.round(seconds));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const remainingSeconds = totalSeconds % 60;
  if (hours > 0) return `${hours}h ${minutes}m ${remainingSeconds}s`;
  if (minutes > 0) return `${minutes}m ${remainingSeconds}s`;
  return `${remainingSeconds}s`;
}

async function getJson(path, params = {}) {
  const url = new URL(path.replace(/^\/+/, ""), `${API_BASE}/`);
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null) url.searchParams.set(key, value);
  });

  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
  return response.json();
}

function pickBuckets(buckets) {
  const entries = Object.entries(buckets || {});
  const windowBucket = entries.find(([, bucket]) => bucket.type === "currentwindow")
    || entries.find(([id]) => id.includes("aw-watcher-window"));
  const afkBucket = entries.find(([, bucket]) => bucket.type === "afkstatus")
    || entries.find(([id]) => id.includes("aw-watcher-afk"));

  return {
    windowBucketId: windowBucket?.[0],
    afkBucketId: afkBucket?.[0],
  };
}

function eventStartMs(event) {
  return new Date(event.timestamp).getTime();
}

function eventEndMs(event, nextEvent, rangeEndMs) {
  const startMs = eventStartMs(event);
  const durationMs = Math.max(0, Number(event.duration || 0) * 1000);
  if (durationMs > 0) return startMs + durationMs;
  if (nextEvent) return eventStartMs(nextEvent);
  return rangeEndMs;
}

function toSegments(events, rangeStartMs, rangeEndMs) {
  const sortedEvents = [...events]
    .filter((event) => event.timestamp)
    .sort((a, b) => eventStartMs(a) - eventStartMs(b));

  return sortedEvents.map((event, index) => {
    const startMs = Math.max(eventStartMs(event), rangeStartMs);
    const endMs = Math.min(eventEndMs(event, sortedEvents[index + 1], rangeEndMs), rangeEndMs);
    return { event, startMs, endMs: Math.max(startMs, endMs) };
  }).filter((segment) => segment.endMs > segment.startMs);
}

function subtractAfkMs(startMs, endMs, afkSegments) {
  let activeMs = endMs - startMs;

  for (const afk of afkSegments) {
    const overlapStart = Math.max(startMs, afk.startMs);
    const overlapEnd = Math.min(endMs, afk.endMs);
    if (overlapEnd > overlapStart) activeMs -= overlapEnd - overlapStart;
  }

  return Math.max(0, activeMs);
}

function categorizeApp(appName, eventData = {}) {
  if (eventData.category) return String(eventData.category);

  const name = appName.toLowerCase();
  if (/(valorant|roblox|zenless|shipping|steam|epic|riot|game)/.test(name)) return "Games";
  if (/(opera|chrome|firefox|edge|brave|browser)/.test(name)) return "Browser";
  if (/(discord|slack|teams|zoom|signal|telegram)/.test(name)) return "Communication";
  if (/(terminal|code|visual studio|powershell|cmd|devenv|cursor)/.test(name)) return "Development";
  if (/(explorer|settings|systemsettings|taskmgr)/.test(name)) return "System";
  return "Other";
}

function summarizeEvents(windowEvents, afkEvents, rangeStart, rangeEnd) {
  const rangeStartMs = new Date(rangeStart).getTime();
  const rangeEndMs = new Date(rangeEnd).getTime();
  const windowSegments = toSegments(windowEvents, rangeStartMs, rangeEndMs);
  const afkSegments = toSegments(
    afkEvents.filter((event) => event.data?.status === "afk"),
    rangeStartMs,
    rangeEndMs,
  );
  const grouped = new Map();

  for (const { event, startMs, endMs } of windowSegments) {
    const appName = event.data?.app || event.data?.title || "Unknown";
    const category = categorizeApp(appName, event.data || {});
    const itemName = settings.groupMode === "category" ? category : appName;
    const seconds = subtractAfkMs(startMs, endMs, afkSegments) / 1000;
    if (seconds <= 0) continue;

    const item = grouped.get(itemName) || { name: itemName, category, seconds: 0 };
    item.seconds += seconds;
    grouped.set(itemName, item);
  }

  return [...grouped.values()].sort((a, b) => b.seconds - a.seconds);
}

function renderActivity(items) {
  latestItems = items;

  if (items.length === 0) {
    activityListEl.innerHTML = `<p class="empty">No window activity found for today.</p>`;
    return;
  }

  if (settings.graphMode === "sunburst") {
    renderSunburst(items);
    return;
  }

  const maxSeconds = Math.max(...items.map((item) => item.seconds));
  activityListEl.innerHTML = items.slice(0, 12).map((item) => {
    const width = Math.max(2, Math.round((item.seconds / maxSeconds) * 100));
    return `
      <article class="activity">
        <div class="activity-row">
          <span class="activity-name" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</span>
          <span class="activity-time">${formatDuration(item.seconds)}</span>
        </div>
        <div class="bar"><span style="width:${width}%"></span></div>
      </article>
    `;
  }).join("");
}

function renderSunburst(items) {
  const total = items.reduce((sum, item) => sum + item.seconds, 0);
  let angle = 0;
  const paths = items.slice(0, 12).map((item, index) => {
    const sweep = total > 0 ? Math.min((item.seconds / total) * 360, 359.99) : 0;
    const start = angle;
    const end = angle + sweep;
    angle = end;
    const color = colorForItem(item, index);
    const tooltip = `${item.category}: ${item.name} - ${formatDuration(item.seconds)}`;
    return `<path d="${describeArc(100, 100, 44, 88, start, end)}" fill="${color}" data-tooltip="${escapeHtml(tooltip)}">
      <title>${escapeHtml(item.name)} ${formatDuration(item.seconds)}</title>
    </path>`;
  }).join("");

  activityListEl.innerHTML = `
    <div class="sunburst">
      <svg viewBox="0 0 200 200" role="img" aria-label="Activity sunburst">
        ${paths}
        <circle cx="100" cy="100" r="39" fill="rgba(18, 20, 22, 0.72)"></circle>
      </svg>
      <div id="sliceTooltip" class="slice-tooltip" hidden></div>
    </div>
  `;
  bindSunburstHover();
}

function colorForItem(item, index) {
  if (settings.groupMode === "category") {
    return CATEGORY_COLORS[item.name] || CATEGORY_COLORS.Other;
  }

  return CATEGORY_COLORS[item.category] || FALLBACK_COLORS[index % FALLBACK_COLORS.length];
}

function describeArc(cx, cy, innerRadius, outerRadius, startAngle, endAngle) {
  const startOuter = polarToCartesian(cx, cy, outerRadius, endAngle);
  const endOuter = polarToCartesian(cx, cy, outerRadius, startAngle);
  const startInner = polarToCartesian(cx, cy, innerRadius, startAngle);
  const endInner = polarToCartesian(cx, cy, innerRadius, endAngle);
  const largeArcFlag = endAngle - startAngle <= 180 ? "0" : "1";

  return [
    `M ${startOuter.x} ${startOuter.y}`,
    `A ${outerRadius} ${outerRadius} 0 ${largeArcFlag} 0 ${endOuter.x} ${endOuter.y}`,
    `L ${startInner.x} ${startInner.y}`,
    `A ${innerRadius} ${innerRadius} 0 ${largeArcFlag} 1 ${endInner.x} ${endInner.y}`,
    "Z",
  ].join(" ");
}

function polarToCartesian(cx, cy, radius, angleInDegrees) {
  const angleInRadians = (angleInDegrees - 90) * Math.PI / 180;
  return {
    x: cx + radius * Math.cos(angleInRadians),
    y: cy + radius * Math.sin(angleInRadians),
  };
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
  }[char]));
}

async function refreshActivity() {
  try {
    statusEl.textContent = "Updating";
    const buckets = await getJson("/0/buckets/");
    const { windowBucketId, afkBucketId } = pickBuckets(buckets);

    if (!windowBucketId) {
      renderActivity([]);
      statusEl.textContent = "No window bucket found";
      return;
    }

    const range = todayRange();
    const [windowEvents, afkEvents] = await Promise.all([
      getJson(`/0/buckets/${encodeURIComponent(windowBucketId)}/events`, range),
      afkBucketId
        ? getJson(`/0/buckets/${encodeURIComponent(afkBucketId)}/events`, range)
        : Promise.resolve([]),
    ]);

    renderActivity(summarizeEvents(windowEvents, afkEvents, range.start, range.end));
    statusEl.textContent = `Updated ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
  } catch (error) {
    statusEl.textContent = `Offline: ${error.message}`;
  }
}

function applySettings(nextSettings) {
  settings = { ...settings, ...nextSettings };
  const panelOpacity = Math.min(1, Math.max(0.35, Number(settings.opacity) || 0.78));
  appEl.style.background = `rgba(18, 20, 22, ${panelOpacity})`;
  appEl.style.setProperty("--panel-opacity", String(panelOpacity));
  opacityInputEl.value = String(Math.round(settings.opacity * 100));
  pinnedInputEl.checked = Boolean(settings.pinned);
  groupModeButtons.forEach((button) => button.classList.toggle("active", button.dataset.groupMode === settings.groupMode));
  graphModeButtons.forEach((button) => button.classList.toggle("active", button.dataset.graphMode === settings.graphMode));
  renderActivity(latestItems);

  clearInterval(pollTimer);
  pollTimer = setInterval(refreshActivity, Math.max(5, settings.pollSeconds) * 1000);
}

settingsButtonEl.addEventListener("click", () => {
  settingsPanelEl.hidden = !settingsPanelEl.hidden;
});

hideButtonEl.addEventListener("click", () => {
  window.dailyRecord.hideWindow();
});

opacityInputEl.addEventListener("input", async () => {
  const opacity = Number(opacityInputEl.value) / 100;
  applySettings({ opacity });
  settings = await window.dailyRecord.setSettings({ opacity });
  applySettings(settings);
});

pinnedInputEl.addEventListener("change", async () => {
  settings = await window.dailyRecord.setSettings({ pinned: pinnedInputEl.checked });
  applySettings(settings);
});

groupModeButtons.forEach((button) => {
  button.addEventListener("click", async () => {
    settings = await window.dailyRecord.setSettings({ groupMode: button.dataset.groupMode });
    applySettings(settings);
    refreshActivity();
  });
});

graphModeButtons.forEach((button) => {
  button.addEventListener("click", async () => {
    settings = await window.dailyRecord.setSettings({ graphMode: button.dataset.graphMode });
    applySettings(settings);
  });
});

function bindSunburstHover() {
  const tooltip = document.getElementById("sliceTooltip");
  if (!tooltip) return;

  activityListEl.querySelectorAll("[data-tooltip]").forEach((slice) => {
    slice.addEventListener("mouseenter", () => {
      tooltip.textContent = slice.dataset.tooltip;
      tooltip.hidden = false;
    });
    slice.addEventListener("mousemove", (event) => {
      tooltip.style.left = `${event.clientX + 10}px`;
      tooltip.style.top = `${event.clientY + 10}px`;
    });
    slice.addEventListener("mouseleave", () => {
      tooltip.hidden = true;
    });
  });
}

window.dailyRecord.onSettingsChanged(applySettings);

window.dailyRecord.getSettings().then((savedSettings) => {
  applySettings(savedSettings);
  refreshActivity();
});
