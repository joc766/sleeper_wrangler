import Chart, { Tooltip } from "chart.js/auto";
import { color, toFont } from "chart.js/helpers";
import { loadLossRecords, mockMode } from "./loss-records.js";

Tooltip.positioners.segmentEdge = function (items) {
  const segment = items[0]?.element;
  if (!segment) return false;
  const { x, y } = segment.getCenterPoint();
  const halfHeight = segment.height / 2;
  // Leave room for the three-line tooltip and its caret before choosing below.
  const fitsBelow = this.chart.height - (y + halfHeight) >= 76;
  return {
    x,
    y: fitsBelow ? y + halfHeight : y - halfHeight,
    yAlign: fitsBelow ? "top" : "bottom",
  };
};

const notice = document.getElementById("chart-notice");
const results = document.getElementById("chart-results");
const users = document.getElementById("chart-users");
const legend = document.getElementById("chart-seasons");
const canvas = document.getElementById("losses-chart");
let chart;
let historyEntries = [];
let teamNames = {};
let loading = false;
let successfulWeekKey = null;
let currentWeekKey = null;
let historyViewActive = false;
let trackerScrollTop = 0;
let chartScrollTop = 0;
const seasonColors = Array.from({ length: 6 }, (_, index) => `--chart-bar-${index + 1}`);

function chartTheme() {
  const styles = getComputedStyle(document.documentElement);
  return {
    text: styles.getPropertyValue("--text-strong").trim(),
    muted: styles.getPropertyValue("--text-muted").trim(),
    grid: styles.getPropertyValue("--divider").trim(),
    bars: seasonColors.map((token) => styles.getPropertyValue(token).trim()),
  };
}

function refreshChartTheme() {
  if (!chart) return;
  const theme = chartTheme();
  chart.options.color = theme.text;
  chart.options.scales.x.ticks.color = theme.muted;
  chart.options.scales.x.grid.color = theme.grid;
  chart.options.scales.y.ticks.color = theme.text;
  chart.data.datasets.forEach((dataset, index) => {
    dataset.backgroundColor = glassBarFill(theme.bars[index % theme.bars.length]);
  });
  // Chart.js 4.4 keeps shared bar colors in "none" mode. Normal updates refresh
  // those colors; animation is already disabled in the chart configuration.
  chart.update();
}

function glassBarFill(base) {
  const rim = color(base).mix(color("#fff"), 0.62).hexString();
  const highlight = color(base).mix(color("#fff"), 0.83).hexString();
  const shadow = color(base).mix(color("#111827"), 0.82).hexString();
  return ({ chart, dataIndex }) => {
    if (!chart.chartArea || dataIndex === undefined) return base;
    const center = chart.scales.y.getPixelForValue(dataIndex);
    const halfHeight = barThickness({ chart }) / 2;
    const gradient = chart.ctx.createLinearGradient(
      0, center - halfHeight, 0, center + halfHeight,
    );
    gradient.addColorStop(0, rim);
    gradient.addColorStop(0.12, highlight);
    gradient.addColorStop(0.55, base);
    gradient.addColorStop(1, shadow);
    return gradient;
  };
}

let themeRefreshFrame;
function scheduleChartThemeRefresh() {
  cancelAnimationFrame(themeRefreshFrame);
  themeRefreshFrame = requestAnimationFrame(refreshChartTheme);
}

document.addEventListener("theme-change", scheduleChartThemeRefresh);
window.addEventListener("pageshow", scheduleChartThemeRefresh);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) scheduleChartThemeRefresh();
});
document.fonts.ready.then(() => chart?.update());

function displayName(username) {
  return Object.hasOwn(teamNames, username) ? teamNames[username]?.trim() || username : username;
}

function renderLegend(seasons) {
  const items = seasons.map((season, index) => {
    const item = document.createElement("li");
    const swatch = document.createElement("span");
    swatch.className = "chart-season-swatch";
    swatch.setAttribute("aria-hidden", "true");
    swatch.style.setProperty("--season-color", `var(${seasonColors[index % seasonColors.length]})`);
    item.append(swatch, season);
    return item;
  });
  legend.replaceChildren(...items);
}

function lossCount(count) {
  return `${count} ${count === 1 ? "loss" : "losses"}`;
}

function weekList(weeks) {
  return `${weeks.length === 1 ? "Week" : "Weeks"} ${weeks.join(", ")}`;
}

function renderLossSummary(entries, names) {
  const rows = entries.map(([username, player], index) => {
    const row = document.createElement("li");
    const name = names[index] === username ? username : `${names[index]} (@${username})`;
    const seasons = Array.from(player.weeks, ([season, weeks]) =>
      `${season}: ${lossCount(weeks.length)} (${weekList(weeks)})`);
    row.textContent = `${name}: ${lossCount(player.total)} total. ${seasons.join("; ")}.`;
    return row;
  });
  users.replaceChildren(...rows);
}

function isCompactChart(chart) {
  return chart.width < 440;
}

function barThickness({ chart }) {
  return isCompactChart(chart) ? 24 : 26;
}

function truncateLabel(ctx, label, maxWidth) {
  if (ctx.measureText(label).width <= maxWidth) return label;
  let prefix = "";
  for (const character of label) {
    if (ctx.measureText(`${prefix}${character}…`).width > maxWidth) break;
    prefix += character;
  }
  return `${prefix}…`;
}

function fitTeamLabel(value) {
  const label = this.getLabelForValue(value);
  const maxWidth = Math.min(this.chart.width * 0.32, 160);
  const ctx = this.ctx;
  ctx.save();
  ctx.font = toFont(this.options.ticks.font, this.chart.options.font).string;
  let fitted = label;
  if (ctx.measureText(label).width > maxWidth) {
    const [firstWord, ...remaining] = label.split(/\s+/);
    let line = firstWord;
    while (remaining.length && ctx.measureText(`${line} ${remaining[0]}`).width <= maxWidth) {
      line += ` ${remaining.shift()}`;
    }
    const lines = remaining.length ? [line, remaining.join(" ")] : [line];
    fitted = lines.map((text) => truncateLabel(ctx, text, maxWidth));
  }
  ctx.restore();
  return fitted;
}

function barLabels(totals) {
  const font = "600 12px ui-monospace, Menlo, monospace";
  const gap = 6;
  return {
    id: "bar-labels",
    beforeLayout(chart) {
      const { ctx, options } = chart;
      ctx.save();
      ctx.font = font;
      options.layout.padding.right = Math.ceil(ctx.measureText(String(totals[0])).width) + gap + 2;
      options.layout.padding.top = isCompactChart(chart) ? 8 : 0;
      ctx.restore();
    },
    afterDatasetsDraw(chart) {
      const { ctx, scales: { x, y }, options, data } = chart;
      ctx.save();
      ctx.font = font;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillStyle = options.color;
      totals.forEach((total, index) => {
        ctx.fillText(String(total), x.getPixelForValue(total) + gap, y.getPixelForValue(index));
      });
      if (isCompactChart(chart)) {
        const labelOffset = barThickness({ chart }) / 2 + 1;
        ctx.font = toFont({ size: 11, weight: 600 }, options.font).string;
        ctx.textBaseline = "bottom";
        data.labels.forEach((label, index) => {
          const top = y.getPixelForValue(index) - labelOffset;
          ctx.fillText(truncateLabel(ctx, label, x.width), x.left, top);
        });
      }
      ctx.restore();
    },
  };
}

async function loadCounts(force = false) {
  if (!currentWeekKey) {
    notice.hidden = false;
    notice.textContent = "Waiting for the current week status…";
    return;
  }
  if (
    loading ||
    (!force && currentWeekKey && successfulWeekKey === currentWeekKey)
  )
    return;
  const requestedWeekKey = currentWeekKey;
  loading = true;
  try {
    const records = await loadLossRecords();

    const counts = new Map();
    const seasons = new Set();
    for (const record of records) {
      if (
        !record ||
        typeof record.Username !== "string" ||
        !record.Username.trim()
      ) {
        throw new Error("Invalid manager name");
      }
      const season = String(record.Season ?? "");
      if (!/^\d{4}$/.test(season)) throw new Error("Invalid season");
      if (!Number.isInteger(record.Week) || record.Week < 1) throw new Error("Invalid week");
      seasons.add(season);
      const player = counts.get(record.Username) ?? {
        total: 0,
        weeks: new Map(),
      };
      player.total += 1;
      const weeks = player.weeks.get(season) ?? [];
      weeks.push(record.Week);
      player.weeks.set(season, weeks);
      counts.set(record.Username, player);
    }
    const entries = [...counts].sort(
      ([nameA, a], [nameB, b]) =>
        b.total - a.total || nameA.localeCompare(nameB),
    );
    if (!entries.length) {
      notice.textContent = "No loser records available yet.";
      notice.hidden = false;
      if (!chart) results.hidden = true;
      successfulWeekKey = requestedWeekKey;
      return;
    }

    const orderedSeasons = [...seasons].sort();
    const latestSeason = orderedSeasons.at(-1);
    const latestWeek = Math.max(
      ...records
        .filter((record) => String(record.Season) === latestSeason)
        .map((record) => record.Week),
    );
    for (const [, player] of entries) {
      const playerSeasons = [...player.weeks.keys()].sort();
      player.lastSeason = playerSeasons.at(-1);
      player.weeks = new Map(playerSeasons.map((season) => [season, player.weeks.get(season)]));
      for (const weeks of player.weeks.values()) weeks.sort((a, b) => a - b);
    }
    const theme = chartTheme();
    const fontFamily = getComputedStyle(document.body).fontFamily;
    const names = entries.map(([username]) => displayName(username));
    const totals = entries.map(([, player]) => player.total);
    document.getElementById("chart-week").textContent = `Through Week ${latestWeek} · ${latestSeason}`;
    canvas.parentElement.style.setProperty("--chart-rows", entries.length);
    renderLegend(orderedSeasons);
    renderLossSummary(entries, names);
    chart?.destroy();
    results.hidden = false;
    chart = new Chart(canvas, {
      type: "bar",
      data: {
        labels: names,
        datasets: orderedSeasons.map((season, index) => ({
          label: season,
          data: entries.map(([, player]) => player.weeks.get(season)?.length ?? null),
          backgroundColor: glassBarFill(theme.bars[index % theme.bars.length]),
          barThickness,
          borderRadius: ({ dataIndex }) =>
            entries[dataIndex]?.[1].lastSeason === season ? { topRight: 4, bottomRight: 4 } : 0,
          inflateAmount: 0,
        })),
      },
      plugins: [barLabels(totals)],
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        color: theme.text,
        font: { family: fontFamily },
        animation: false,
        layout: { padding: { right: 0 } },
        scales: {
          x: {
            stacked: true,
            beginAtZero: true,
            // Adjacent fills share a device-pixel boundary instead of antialiasing separately.
            alignToPixels: true,
            max: totals[0],
            ticks: { precision: 0, maxTicksLimit: 6, color: theme.muted },
            grid: { color: theme.grid, drawTicks: false },
            border: { display: false },
          },
          y: {
            stacked: true,
            grid: { display: false },
            border: { display: false },
            ticks: {
              display: ({ chart }) => !isCompactChart(chart),
              color: theme.text,
              autoSkip: false,
              padding: 8,
              font: { size: 12, weight: 600 },
              callback: fitTeamLabel,
            },
          },
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            position: "segmentEdge",
            titleFont: { family: fontFamily, weight: 600 },
            bodyFont: { family: fontFamily },
            callbacks: {
              title: ([context]) =>
                `${context.chart.data.labels[context.dataIndex]} — ${context.dataset.label}`,
              labelColor: ({ datasetIndex }) => {
                const { bars } = chartTheme();
                const swatch = bars[datasetIndex % bars.length];
                return { backgroundColor: swatch, borderColor: swatch };
              },
              label: (context) => lossCount(context.parsed.x),
              afterLabel: (context) =>
                weekList(entries[context.dataIndex][1].weeks.get(context.dataset.label)),
            },
          },
        },
      },
    });
    historyEntries = entries;
    successfulWeekKey = requestedWeekKey;
    notice.hidden = true;
  } catch {
    if (!chart) results.hidden = true;
    notice.hidden = false;
    notice.textContent = chart
      ? "Could not refresh loser counts. Showing the last loaded chart."
      : "Could not load loser counts. Open the Chart tab to try again.";
  } finally {
    loading = false;
    if (
      historyViewActive &&
      currentWeekKey &&
      requestedWeekKey !== currentWeekKey &&
      successfulWeekKey !== currentWeekKey
    ) {
      loadCounts();
    }
  }
}

function calculatedWeekKey(update) {
  if (
    !/^\d{4}$/.test(String(update.season)) ||
    !Number.isInteger(update.week) ||
    update.week < 1
  ) {
    return null;
  }
  return JSON.stringify([
    String(update.season),
    update.week + (update.is_complete ? 1 : 0),
  ]);
}

function handleProjectionUpdate(update) {
  currentWeekKey = calculatedWeekKey(update);
  if (!mockMode) teamNames = update.team_names ?? {};
  if (chart) {
    const names = historyEntries.map(([username]) => displayName(username));
    if (names.some((name, index) => name !== chart.data.labels[index])) {
      chart.data.labels = names;
      renderLossSummary(historyEntries, names);
      chart.update();
    }
  }
  if (historyViewActive) loadCounts();
}

document.addEventListener("projection-update", (event) =>
  handleProjectionUpdate(event.detail),
);
if (window.latestProjectionUpdate)
  handleProjectionUpdate(window.latestProjectionUpdate);

const projectionsToggle = document.getElementById("projections-toggle");
const historyToggle = document.getElementById("history-toggle");

function switchView(showHistory) {
  const wasHistoryActive = historyViewActive;
  const content = document.querySelector(".view-content");
  if (showHistory !== wasHistoryActive) {
    if (wasHistoryActive) chartScrollTop = content.scrollTop;
    else trackerScrollTop = content.scrollTop;
  }
  historyViewActive = showHistory;
  const projectionsView = document.getElementById("projections-view");
  const historyView = document.getElementById("history-view");
  projectionsView.hidden = showHistory;
  historyView.hidden = !showHistory;
  if (showHistory !== wasHistoryActive) {
    content.scrollTop = showHistory ? chartScrollTop : trackerScrollTop;
  }
  projectionsToggle.setAttribute("aria-pressed", String(!showHistory));
  historyToggle.setAttribute("aria-pressed", String(showHistory));
  projectionsToggle.setAttribute("aria-selected", String(!showHistory));
  historyToggle.setAttribute("aria-selected", String(showHistory));
  projectionsToggle.tabIndex = showHistory ? -1 : 0;
  historyToggle.tabIndex = showHistory ? 0 : -1;
  if (showHistory !== wasHistoryActive && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const enteringView = showHistory ? historyView : projectionsView;
    const direction = showHistory ? 1 : -1;
    enteringView.animate(
      [
        { opacity: 0.75, transform: `translateX(${direction * 28}px)` },
        { opacity: 1, transform: "translateX(0)" },
      ],
      { duration: 220, easing: "ease-out" },
    );
  }
  if (showHistory) {
    chart?.resize();
    scheduleChartThemeRefresh();
    loadCounts(!successfulWeekKey);
  }
}

projectionsToggle.addEventListener("click", () => switchView(false));
historyToggle.addEventListener("click", () => switchView(true));

document.addEventListener("keydown", (event) => {
  if (document.querySelector("dialog[open]")) return;
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
  const target = event.target;
  if (
    target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  ) return;

  event.preventDefault();
  const toggle = event.key === "ArrowRight" ? historyToggle : projectionsToggle;
  if (document.activeElement === projectionsToggle || document.activeElement === historyToggle) {
    document.activeElement.blur();
  }
  toggle.click();
});

const views = document.querySelector("main");
let touchStart;

views.addEventListener(
  "touchstart",
  (event) => {
    if (event.touches.length !== 1) {
      touchStart = null;
      return;
    }
    touchStart = { x: event.touches[0].clientX, y: event.touches[0].clientY };
  },
  { passive: true },
);

views.addEventListener(
  "touchend",
  (event) => {
    if (!touchStart || event.changedTouches.length !== 1) return;
    const deltaX = event.changedTouches[0].clientX - touchStart.x;
    const deltaY = event.changedTouches[0].clientY - touchStart.y;
    touchStart = null;

    // Ignore taps, vertical scrolling, and swipes outside narrow/mobile layouts.
    if (
      window.matchMedia("(min-width: 48rem)").matches ||
      Math.abs(deltaX) < 60 ||
      Math.abs(deltaX) < Math.abs(deltaY) * 1.25
    )
      return;
    switchView(deltaX < 0);
  },
  { passive: true },
);

views.addEventListener(
  "touchcancel",
  () => {
    touchStart = null;
  },
  { passive: true },
);
