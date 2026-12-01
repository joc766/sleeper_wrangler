const searchParams = new URLSearchParams(location.search);
export const fixtureParam = searchParams.get("fixture");
export const mockMode = import.meta.env.DEV &&
  (searchParams.get("mock") === "1" || fixtureParam !== null);

export async function loadLossRecords(options) {
  if (import.meta.env.DEV && mockMode) {
    const { default: records } = await import("./fixtures/loser-counts.json");
    return records;
  }
  const response = await fetch("/loserCounts", options);
  if (!response.ok) throw new Error("Could not fetch loss history");
  const records = (await response.json()) ?? [];
  if (!Array.isArray(records)) throw new Error("Invalid loss history");
  return records;
}
