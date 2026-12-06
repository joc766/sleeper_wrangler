import assert from "node:assert/strict";
import { test } from "node:test";
import { resetOuterPageScroll } from "./standalone-viewport.js";

test("resets a status-bar-sized outer scroll without moving the card scroller", () => {
  const html = { scrollTop: 47, scrollLeft: 0 };
  const body = { scrollTop: 0, scrollLeft: 0 };
  const cards = { scrollTop: 250, scrollLeft: 0 };
  const calls = [];
  resetOuterPageScroll({ scrollTo: (options) => calls.push(options) }, {
    scrollingElement: html, documentElement: html, body,
  });
  assert.deepEqual(calls, [{ left: 0, top: 0, behavior: "instant" }]);
  assert.equal(html.scrollTop, 0);
  assert.equal(body.scrollTop, 0);
  assert.equal(cards.scrollTop, 250);
});

test("also clears a body-based or horizontal outer scroll", () => {
  const html = { scrollTop: 0, scrollLeft: 12 };
  const body = { scrollTop: 47, scrollLeft: 5 };
  resetOuterPageScroll({ scrollTo() {} }, {
    scrollingElement: body, documentElement: html, body,
  });
  assert.deepEqual(html, { scrollTop: 0, scrollLeft: 0 });
  assert.deepEqual(body, { scrollTop: 0, scrollLeft: 0 });
});
