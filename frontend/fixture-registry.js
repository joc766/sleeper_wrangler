const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

export function createFixtureRegistry(modules) {
  return Object.fromEntries(
    Object.entries(modules)
      .filter(([, fixture]) => isObject(fixture) && isObject(fixture.update) && isObject(fixture.player_info))
      .map(([path, fixture]) => [path.split("/").pop().replace(/\.json$/, ""), fixture]),
  );
}

export function getFixture(fixtures, key, fallback = "week-10-2026") {
  return Object.hasOwn(fixtures, key) ? fixtures[key] : fixtures[fallback];
}
