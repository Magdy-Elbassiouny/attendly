# Attendance metric contract

Every number on the AttendX dashboards, reports, exports and insights follows these definitions.
They are computed in PostgreSQL (`dashboard_stats`, `super_admin_stats`, `report_summary`,
`attendance_insights`) from real records only — nothing is estimated or invented.
`tests/analytics.test.ts` checks them against a fixture with known answers.

## Time

- Timestamps are stored in UTC.
- Days, weeks and months are **university-timezone** calendar periods (`system_settings.timezone`,
  default `Africa/Cairo`). A lecture at 01:00 Cairo time counts on that Cairo day, even though it
  is the previous day in UTC. Report date filters use the same days.
- Weeks on the timetable start on Saturday.

## People and courses

| Metric | Definition |
| --- | --- |
| Registered students | Profiles with role `student`. |
| Active students | Registered students whose account is active (`is_active`). |
| Enrolled students | **Unique** students with at least one approved enrollment. A student in three courses counts once. |
| Enrollments | Approved (student, course) pairs. Shown separately from unique students. |
| Registered doctors | Profiles with role `doctor`. |
| Active doctors | Active doctors with a course assignment or a lecture in the last 30 days. |
| Total courses | All courses. |
| Attendance-enabled courses | Courses whose attendance switch is on (this also opens self-registration). |

## Lectures

| Metric | Definition |
| --- | --- |
| Scheduled lectures | Lectures in state `scheduled` (not started). |
| Total lectures | All lectures except `cancelled`. |
| Completed lectures | Lectures in state `closed`. |
| Active attendance sessions | Lectures that are `active`, not paused, and whose window hasn't closed. |
| Today's lectures | Non-cancelled lectures on today's university-timezone date. |

A weekly lecture with several group slots is one lecture per slot for counts, but students attend
**once per week** (see below).

## Attendance

| Metric | Definition |
| --- | --- |
| Eligible student-lecture combination | A student on a **closed** lecture's roster. The roster is the course's approved enrollments when the lecture started (plus students added manually). For weekly group lectures, one combination per student per week. |
| Present | Checked in within the late window, or marked Present manually. |
| Late | Checked in after the late window, or marked Late manually. |
| Absent | Written by the system when a lecture closes for each rostered student with no record; for a weekly lecture, once, when its last slot closes or is cancelled, for students who attended no slot. Absences are **never** inferred from missing rows. |
| Excused | Set by a lecturer's adjustment, with a reason. |
| Attendance percentage | `(Present + Late) / (Present + Late + Absent)`, over closed lectures, rounded to a whole percent. **Late counts as attended. Excused is left out of both the top and the bottom.** No percentage is shown when there are no eligible records. |
| Below threshold | A student whose attendance percentage is under `system_settings.low_attendance_threshold` (default 75%). |

Cancelled lectures never count. Running lectures aren't in rates until they close.

## Insights (rule-based)

The insights pages use the same records. A **confirmed breach** is a student whose percentage
over at least 3 completed lectures is below the threshold. An **at-risk indicator** is a rule
(close to the threshold, or absent from 2 of the last 3 lectures) — a prompt to check in with the
student, not a judgment. Neither is a prediction and neither triggers any action automatically.

## Access

- Students see only their own records.
- Doctors see only courses they are assigned to (row-level security on every query).
- Super admins see everything.
- Exports run the same queries on the server, respect the same access rules, neutralise
  spreadsheet formulas, write UTF-8 with BOM (correct Arabic in Excel), and cap rows per export.
