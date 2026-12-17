import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { createFixtureRegistry, getFixture } from "./fixture-registry.js";

const fixtureFiles = (await readdir(new URL("./fixtures/", import.meta.url))).filter((name) => name.endsWith(".json"));
const modules = Object.fromEntries(await Promise.all(fixtureFiles.map(async (name) => [
  `./fixtures/${name}`, JSON.parse(await readFile(new URL(`./fixtures/${name}`, import.meta.url), "utf8")),
])));
const registry = createFixtureRegistry(modules);
const fixtures = Object.entries(registry);
const currentNames = registry["week-10-2026"].update.team_names;

test("discovers tracker fixtures and excludes supporting JSON", () => {
  assert.ok(registry["week-10-2026"]);
  assert.ok(registry["week-10-injuries"]);
  assert.equal(Object.hasOwn(registry, "loser-counts"), false);
  const example = { update: {}, player_info: {} };
  assert.deepEqual(createFixtureRegistry({
    "./fixtures/new-example.json": example,
    "./fixtures/support.json": [],
    "./fixtures/null.json": null,
    "./fixtures/incomplete.json": { update: {} },
    "./fixtures/invalid.json": { update: [], player_info: {} },
  }), { "new-example": example });
});

test("selects requested fixtures or falls back to the default", () => {
  assert.equal(getFixture(registry, "week-10-injuries"), registry["week-10-injuries"]);
  for (const key of [null, "", "missing", "loser-counts", "../secret", "toString", "__proto__"]) {
    assert.equal(getFixture(registry, key), registry["week-10-2026"]);
  }
});

test("all tracker fixtures use consistent real team names", () => {
  assert.equal(currentNames.patrickfrith, "Pukalypso Pleasure Island");
  assert.equal(currentNames.chinodechat, "Trojan Condoms 4 Your Dak");
  assert.equal(currentNames.sammyteeg, "Nico’s in Paris (of troy)");
  for (const [name, fixture] of fixtures) {
    if (fixture.update.is_playoff === true) continue;
    for (const username of Object.keys(fixture.update.projections)) {
      assert.equal(fixture.update.team_names[username], currentNames[username], `${name}: ${username}`);
    }
  }
});

test("playoff preview is status-only, without a saved simulation", () => {
  const update = registry.playoffs.update;
  assert.equal(update.is_playoff, true);
  assert.equal(update.week, 15);
  assert.equal(update.projections, undefined);
  assert.equal(update.created_at, undefined);
});

test("the default preview includes LIVE states for both longest team names", () => {
  const fixture = registry["week-10-2026"];
  for (const username of ["patrickfrith", "chinodechat"]) {
    const players = Object.keys(fixture.update.active_starters[username]);
    assert.ok(players.length > 0, username);
    for (const playerID of players) {
      const info = fixture.player_info[playerID];
      assert.ok(info, `Missing player info: ${playerID}`);
      const completion = fixture.update.game_completion[info.team];
      assert.ok(completion > 0 && completion < 1, `Player must have a game in progress: ${playerID}`);
    }
  }
  // Covers the footer showing LIVE even when there's no Yet to play text.
  assert.equal(fixture.update.yet_to_play.patrickfrith, 0);
});

test("pregame and decided-loser fixtures still have no LIVE players", () => {
  for (const [name, fixture] of fixtures.filter(([name]) => /pregame|loser/.test(name))) {
    assert.ok(Object.values(fixture.update.active_starters).every((players) =>
      Object.keys(players).length === 0), name);
  }
});
