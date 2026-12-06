import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createLiveConnection } from "./live-connection.js";

const originalEventSource = globalThis.EventSource;
class FakeEventSource {
  static CLOSED = 2;
  static instances = [];
  readyState = 0;
  closed = false;

  constructor(url) {
    assert.equal(url, "/events");
    FakeEventSource.instances.push(this);
  }

  close() {
    this.closed = true;
    this.readyState = FakeEventSource.CLOSED;
  }
}

beforeEach(() => {
  globalThis.EventSource = FakeEventSource;
  FakeEventSource.instances = [];
  mock.timers.enable({ apis: ["setTimeout"] });
});

afterEach(() => {
  mock.timers.reset();
  if (originalEventSource === undefined) delete globalThis.EventSource;
  else globalThis.EventSource = originalEventSource;
});

function setup() {
  const states = [];
  const messages = [];
  const connection = createLiveConnection({
    onStateChange: (state) => states.push(state),
    onMessage: (event) => messages.push(event),
  });
  connection.connect();
  return { connection, states, messages, source: FakeEventSource.instances.at(-1) };
}

test("an unopened connection times out after ten seconds", () => {
  const { states, source } = setup();
  mock.timers.tick(9999);
  assert.deepEqual(states, ["connecting"]);
  mock.timers.tick(1);
  assert.equal(states.at(-1), "unavailable");
  assert.equal(source.closed, true);
});

test("opening the feed cancels the connection timeout while waiting for results", () => {
  const { states, source } = setup();
  source.onopen();
  mock.timers.tick(30000);
  assert.deepEqual(states, ["connecting", "connected"]);
  assert.equal(source.closed, false);
});

test("automatic retry errors do not keep extending the initial deadline", () => {
  const { states, source } = setup();
  mock.timers.tick(6000);
  source.onerror();
  mock.timers.tick(4000);
  assert.equal(states.at(-1), "unavailable");
  assert.equal(source.closed, true);
});

test("manual reconnect replaces the source and ignores events from the old attempt", () => {
  const { connection, states, messages, source } = setup();
  mock.timers.tick(10000);
  connection.connect();
  const replacement = FakeEventSource.instances.at(-1);
  source.onopen();
  source.onmessage({ data: "stale" });
  assert.equal(states.at(-1), "connecting");
  assert.deepEqual(messages, []);
  replacement.onopen();
  replacement.onmessage({ data: "fresh" });
  mock.timers.tick(10000);
  assert.equal(states.at(-1), "connected");
  assert.deepEqual(messages, [{ data: "fresh" }]);
});

test("a closed connection immediately offers a manual retry", () => {
  const { states, source } = setup();
  source.readyState = FakeEventSource.CLOSED;
  source.onerror();
  assert.equal(states.at(-1), "unavailable");
  assert.equal(source.closed, true);
});

test("a dropped connection gets a fresh deadline and can recover", () => {
  const { states, source } = setup();
  source.onopen();
  mock.timers.tick(30000);
  source.onerror();
  mock.timers.tick(9000);
  assert.equal(states.at(-1), "reconnecting");
  source.onopen();
  mock.timers.tick(30000);
  assert.equal(states.at(-1), "connected");
  assert.equal(source.closed, false);
});
