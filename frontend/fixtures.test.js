import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const fixtureNames = ["week-10-2026", "week-10-injuries", "week-10-pregame", "week-10-loser"];
const fixtures = await Promise.all(fixtureNames.map(async (name) => [
  name, JSON.parse(await readFile(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8")),
]));
const currentNames = fixtures[0][1].update.team_names;

test("all tracker fixtures use consistent real team names", () => {
  assert.equal(currentNames.patrickfrith, "Pukalypso Pleasure Island");
  assert.equal(currentNames.chinodechat, "Trojan Condoms 4 Your Dak");
  assert.equal(currentNames.sammyteeg, "Nico’s in Paris (of troy)");
  for (const [name, fixture] of fixtures) {
    for (const username of Object.keys(fixture.update.projections)) {
      assert.equal(fixture.update.team_names[username], currentNames[username], `${name}: ${username}`);
    }
  }
});

test("the default preview includes LIVE states for both longest team names", () => {
  const fixture = fixtures[0][1];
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
