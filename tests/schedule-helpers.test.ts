import { it, expect } from "vitest";
import { addDays, addMonths, isDay, monthGrid, startOfWeek, zoned } from "@/lib/schedule";

it("reads instants in the university timezone, across Egypt's DST change", () => {
  expect(zoned("2026-10-26T07:00:00Z", "Africa/Cairo")).toEqual({ date: "2026-10-26", time: "10:00", weekday: 1 });
  expect(zoned("2026-11-02T08:00:00Z", "Africa/Cairo")).toEqual({ date: "2026-11-02", time: "10:00", weekday: 1 });
  // 23:30 UTC is already the next day in Cairo.
  expect(zoned("2026-11-02T23:30:00Z", "Africa/Cairo").date).toBe("2026-11-03");
});
it("does calendar arithmetic on plain dates", () => {
  expect(addDays("2026-10-31", 1)).toBe("2026-11-01");
  expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  expect(addMonths("2026-12-15", 1)).toBe("2027-01-01");
  expect(startOfWeek("2026-10-28")).toBe("2026-10-24"); // Wednesday -> Saturday
  expect(startOfWeek("2026-10-24")).toBe("2026-10-24");
  const grid = monthGrid("2026-11-10");
  expect(grid).toHaveLength(42);
  expect(grid[0]).toBe("2026-10-31");
  expect(grid.includes("2026-11-30")).toBe(true);
  expect(isDay("2026-02-28")).toBe(true);
  expect(isDay("2026-02-30")).toBe(false);
  expect(isDay("2026-1-5")).toBe(false);
});
