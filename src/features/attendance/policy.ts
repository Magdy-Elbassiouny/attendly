import type { Status } from "@/types/domain";
/** Closed sessions only; late counts as attended, excused is excluded. */
export function attendancePercentage(statuses: Status[]) {
  const eligible = statuses.filter((s) => s !== "excused");
  return eligible.length
    ? Math.round(
        (100 * eligible.filter((s) => s === "present" || s === "late").length) / eligible.length,
      )
    : null;
}
export function classifyAttendance(
  start: Date,
  now: Date,
  lateMinutes: number,
): "present" | "late" {
  return now.getTime() > start.getTime() + lateMinutes * 60000 ? "late" : "present";
}
