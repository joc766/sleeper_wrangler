import assert from "node:assert/strict";
import { test } from "node:test";
import { headerOffsets, remapHeaderScroll } from "./header-layout.js";

const landscape = { header: 77, tabs: 32 };
const portrait = { header: 124, tabs: 32 };

test("rotation keeps an expanded header expanded", () => {
  assert.equal(remapHeaderScroll(0, landscape, portrait), 0);
});

test("rotation preserves the tab collapse stage", () => {
  assert.equal(remapHeaderScroll(16, landscape, portrait), 16);
  assert.equal(remapHeaderScroll(20, { header: 89, tabs: 40 }, landscape), 16);
});

test("rotation preserves a partially collapsed title", () => {
  const midpoint = landscape.tabs + (landscape.header - landscape.tabs) / 2;
  assert.equal(remapHeaderScroll(midpoint, landscape, portrait), 78);
});

test("a collapsed header stays collapsed after safe-area changes", () => {
  assert.equal(remapHeaderScroll(77, landscape, portrait), 124);
  assert.equal(remapHeaderScroll(124, portrait, landscape), 77);
});

test("rotation preserves the data's distance from the collapsed header", () => {
  assert.equal(remapHeaderScroll(277, landscape, portrait), 324);
  assert.equal(remapHeaderScroll(324, portrait, landscape), 277);
});

test("native top elasticity does not shift the header on rotation", () => {
  assert.equal(remapHeaderScroll(-25, landscape, portrait), 0);
});

test("standalone header pieces both fully collapse after rotation", () => {
  const top = remapHeaderScroll(177, landscape, portrait);
  assert.deepEqual(headerOffsets(top, portrait), { header: 124, title: 92 });
  const back = remapHeaderScroll(top, portrait, landscape);
  assert.deepEqual(headerOffsets(back, landscape), { header: 77, title: 45 });
});

test("the title stays pinned only while the tabs are disappearing", () => {
  assert.deepEqual(headerOffsets(16, landscape), { header: 16, title: 0 });
  assert.deepEqual(headerOffsets(60, landscape), { header: 60, title: 28 });
});

test("native overscroll never pulls either header piece beyond its limits", () => {
  assert.deepEqual(headerOffsets(-20, portrait), { header: 0, title: 0 });
  assert.deepEqual(headerOffsets(1000, portrait), { header: 124, title: 92 });
});

test("a hidden tab area maps scroll positions without dividing by zero", () => {
  const chartOnly = { header: 45, tabs: 0 };
  assert.equal(remapHeaderScroll(0, chartOnly, landscape), 0);
  assert.equal(remapHeaderScroll(16, landscape, chartOnly), 0);
  assert.ok(Number.isFinite(remapHeaderScroll(20, chartOnly, landscape)));
});
