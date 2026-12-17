import assert from "node:assert/strict";
import test from "node:test";
import { applyTrackerAvailability, trackerViewState } from "./tracker-availability.js";

test("playoffs force the chart for any requested view", () => {
  for (const request of [true, false]) {
    assert.deepEqual(trackerViewState(true, request), { showHistory: true, hideTabs: true });
  }
});

test("regular weeks allow both views", () => {
  assert.deepEqual(trackerViewState(false, false), { showHistory: false, hideTabs: false });
  assert.deepEqual(trackerViewState(false, true), { showHistory: true, hideTabs: false });
});

test("playoffs hide the whole tab area, and regular weeks restore it", () => {
  const elements = {
    main: { dataset: {} },
    tabs: { hidden: false },
    trackerToggle: { hidden: false },
    content: { setAttribute(name, value) { this[name] = value; } },
  };
  applyTrackerAvailability(elements, true);
  assert.equal(elements.tabs.hidden, true);
  assert.equal(elements.trackerToggle.hidden, true);
  assert.equal(elements.main.dataset.trackerDisabled, "true");
  assert.equal(elements.content["aria-label"], "Chart content");
  applyTrackerAvailability(elements, false);
  assert.equal(elements.tabs.hidden, false);
  assert.equal(elements.trackerToggle.hidden, false);
  assert.equal(elements.main.dataset.trackerDisabled, "false");
});
