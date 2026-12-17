// Keep all navigation paths (clicks, keys and swipes) on the chart in playoffs.
export function trackerViewState(isPlayoff, requestedHistory = false) {
  return {
    showHistory: isPlayoff || requestedHistory,
    hideTabs: isPlayoff,
  };
}

export function applyTrackerAvailability({ main, tabs, trackerToggle, content }, isPlayoff) {
  main.dataset.trackerDisabled = String(isPlayoff);
  tabs.hidden = isPlayoff;
  trackerToggle.hidden = isPlayoff;
  content.setAttribute("aria-label", isPlayoff ? "Chart content" : "Tracker and chart content");
}
