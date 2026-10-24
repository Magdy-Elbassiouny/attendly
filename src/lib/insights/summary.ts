import "server-only";
import { createHash } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import type { Insights } from "@/features/insights/insights-view";

export const SUMMARY_MODEL = "claude-opus-5-5";
export const aiConfigured = () => !!process.env.ANTHROPIC_API_KEY;

/**
 * The only data that ever leaves for the model: counts and rates per course code and week.
 * No names, university IDs, emails, user IDs or lecture titles.
 */
export function aggregateForModel(data: Insights) {
  return {
    threshold_percent: data.threshold,
    overall_rate_percent: data.totals.rate,
    counted_records: data.totals.eligible,
    student_course_pairs: data.totals.students,
    below_minimum: data.totals.breach,
    needs_attention: data.totals.at_risk,
    cannot_reach_minimum: data.totals.cannot_reach,
    too_early_to_judge: data.totals.insufficient,
    courses: data.courses.map((c) => ({
      code: c.code,
      closed_lectures: c.lectures,
      rate_percent: c.rate,
      late_share_percent: c.late_share,
      below_minimum: c.breaches,
      needs_attention: c.at_risk,
    })),
    weekly_rate_percent: data.weekly.map((w) => ({ week_start: w.week, rate: w.rate })),
    high_absence_lectures: data.lectures.length,
  };
}

export const hashAggregate = (aggregate: unknown) => createHash("sha256").update(JSON.stringify(aggregate)).digest("hex");

const SYSTEM = `You write short attendance summaries for university staff using only the JSON statistics provided.
Rules:
- Use only numbers present in the data; never invent figures, causes or student details.
- "below_minimum" is a fact (rate under the threshold); "needs_attention" is a rule-based prompt, not a prediction. Do not forecast or speculate about individuals.
- Mention the most important 3-5 points: overall rate vs threshold, courses that need attention, the weekly trend if clear, and how many students cannot reach the minimum.
- End with one practical, non-punitive suggestion (e.g. contacting students who need attention).
- Plain text, 4-6 short sentences, no headings, no markdown, no lists.`;

/** Writes a summary of de-identified aggregates. Throws on timeout, refusal or API errors. */
export async function writeSummary(aggregate: unknown, locale: "en" | "ar") {
  const client = new Anthropic({ timeout: 13_000, maxRetries: 0 }); // the browser waits 15s
  const message = await client.messages.create({
    model: SUMMARY_MODEL,
    max_tokens: 1500,
    thinking: { type: "adaptive" },
    output_config: { effort: "low" },
    system: SYSTEM,
    messages: [
      {
        role: "user",
        content: `Language: ${locale === "ar" ? "Egyptian Arabic, clear and professional" : "English"}.\n\nStatistics:\n${JSON.stringify(aggregate)}`,
      },
    ],
  });
  if (message.stop_reason === "refusal") throw new Error("AI_REFUSED");
  const text = message.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
  if (!text) throw new Error("AI_EMPTY");
  return text;
}
