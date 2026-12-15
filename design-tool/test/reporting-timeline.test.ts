// R1 (docs/reporting-design.md): attempt_events -> the plain words on the
// per-student page. Pure, so no database here. Times are the district's
// (America/Los_Angeles); September instants are UTC-7.
import { describe, expect, test } from "bun:test";
import { ATTEMPT_EVENT_KINDS } from "../db/schema";
import { buildTimeline, durationLabel, speechPreflightText } from "../lib/reporting/timeline";

const at = (hhmmss: string) => `2026-09-07T${hhmmss}Z`;

describe("buildTimeline — focus pairing", () => {
  test("a return that names its cause says so on the departure's line", () => {
    const [line] = buildTimeline([
      { kind: "focus_loss", at: at("21:22:00") },
      { kind: "focus_regained", at: at("21:22:58"), detail: { away_seconds: 58, cause: "sleep" } },
    ]);
    expect(line!.text).toContain("(58 sec, Mac asleep)");
    const [locked] = buildTimeline([
      { kind: "focus_loss", at: at("21:22:00") },
      { kind: "focus_regained", at: at("21:22:04"), detail: { cause: "lock" } },
    ]);
    expect(locked!.text).toContain("(4 sec, screen locked)");
  });

  test("a return whose departure was lost still says how long, and why", () => {
    const [line] = buildTimeline([
      { kind: "focus_regained", at: at("21:23:00"), detail: { away_seconds: 58, cause: "lock" } },
    ]);
    expect(line!.text).toMatch(/^Back in the test .* \(away 58 sec, screen locked\)$/);
  });

  test("a lost return never borrows a later departure's, and later gaps stay right", () => {
    const lines = buildTimeline([
      { kind: "focus_loss", at: at("21:08:00") }, // its return was lost
      { kind: "focus_loss", at: at("21:11:00") },
      { kind: "focus_regained", at: at("21:11:20") },
      { kind: "focus_loss", at: at("21:21:00") },
      { kind: "focus_regained", at: at("21:21:05") },
    ]);
    expect(lines.map((l) => l.text)).toEqual([
      expect.stringContaining("return time not recorded"),
      expect.stringContaining("(20 sec)"),
      expect.stringContaining("(5 sec)"),
    ]);
  });

  test("a loss and the regain after it are one line with the gap", () => {
    const lines = buildTimeline([
      { kind: "focus_loss", at: at("21:14:00") },
      { kind: "focus_regained", at: at("21:15:00") },
    ]);
    expect(lines).toHaveLength(1);
    expect(lines[0]!.text).toBe("Left the test window 2:14 PM · back 2:15 PM (1 min)");
    expect(lines[0]!.kind).toBe("focus_loss");
  });

  test("a short gap is reported in seconds", () => {
    const lines = buildTimeline([
      { kind: "focus_loss", at: at("21:14:00") },
      { kind: "focus_regained", at: at("21:14:20") },
    ]);
    expect(lines[0]!.text).toContain("(20 sec)");
  });

  test("two losses pair with their own regains, in order", () => {
    const lines = buildTimeline([
      { kind: "focus_loss", at: at("21:10:00") },
      { kind: "focus_regained", at: at("21:11:00") },
      { kind: "focus_loss", at: at("21:20:00") },
      { kind: "focus_regained", at: at("21:23:00") },
    ]);
    expect(lines).toHaveLength(2);
    expect(lines[0]!.text).toBe("Left the test window 2:10 PM · back 2:11 PM (1 min)");
    expect(lines[1]!.text).toBe("Left the test window 2:20 PM · back 2:23 PM (3 min)");
  });

  test("an unpaired loss says the student did not come back", () => {
    const lines = buildTimeline([
      { kind: "focus_loss", at: at("21:14:00") },
      { kind: "lockdown_end", at: at("21:30:00") },
    ]);
    expect(lines[0]!.text).toBe(
      "Left the test window 2:14 PM · did not return before handing in",
    );
    expect(lines[1]!.text).toBe("Secure session ended 2:30 PM");
  });

  test("a regain with no loss before it still renders", () => {
    const lines = buildTimeline([{ kind: "focus_regained", at: at("21:15:00") }]);
    expect(lines[0]!.text).toBe("Back in the test 2:15 PM");
  });

  test("events are sorted before pairing, so input order does not matter", () => {
    const lines = buildTimeline([
      { kind: "focus_regained", at: at("21:15:00") },
      { kind: "lockdown_begin", at: at("21:00:00") },
      { kind: "focus_loss", at: at("21:14:00") },
    ]);
    expect(lines.map((l) => l.text)).toEqual([
      "Secure session started 2:00 PM",
      "Left the test window 2:14 PM · back 2:15 PM (1 min)",
    ]);
  });
});

describe("buildTimeline — one line per kind", () => {
  test("every kind the schema allows has words a teacher can read", () => {
    for (const kind of ATTEMPT_EVENT_KINDS) {
      const lines = buildTimeline([
        { kind, at: at("21:14:00"), detail: kind === "client_error" ? { kind: "x" } : null },
      ]);
      expect(lines).toHaveLength(1);
      // No raw snake_case kind leaks through as the whole sentence.
      expect(lines[0]!.text.startsWith(kind)).toBe(false);
      expect(lines[0]!.text.length).toBeGreaterThan(kind.length);
    }
  });

  test("the lockdown lifecycle, the exits and the quit", () => {
    const lines = buildTimeline([
      { kind: "lockdown_begin", at: at("21:00:00") },
      { kind: "lockdown_failed", at: at("21:01:00") },
      { kind: "lockdown_interrupted", at: at("21:02:00") },
      { kind: "emergency_exit", at: at("21:03:00") },
      { kind: "quit", at: at("21:04:00") },
      { kind: "lockdown_end", at: at("21:05:00") },
    ]);
    expect(lines.map((l) => l.text)).toEqual([
      "Secure session started 2:00 PM",
      "Lockdown failed 2:01 PM",
      "Lockdown interrupted 2:02 PM",
      "Secure session ended by the student 2:03 PM",
      "Quit the app 2:04 PM",
      "Secure session ended 2:05 PM",
    ]);
  });

  test("client_error names the error kind from its detail", () => {
    const lines = buildTimeline([
      {
        kind: "client_error",
        at: at("21:07:00"),
        detail: { kind: "drawing_upload_failed", message: "DRAWING UPLOAD FAILED: 500" },
      },
    ]);
    expect(lines[0]!.text).toBe("The app hit a problem: drawing_upload_failed 2:07 PM");
    // The message is NOT on the line — it can be long and is not a sentence.
    expect(lines[0]!.text).not.toContain("500");
  });

  test("client_error with no usable detail says 'unknown' rather than blank", () => {
    const lines = buildTimeline([{ kind: "client_error", at: at("21:07:00"), detail: null }]);
    expect(lines[0]!.text).toBe("The app hit a problem: unknown 2:07 PM");
  });

  test("deadline_extended names the new deadline from its detail", () => {
    const lines = buildTimeline([
      {
        kind: "deadline_extended",
        at: at("21:07:00"),
        detail: { ends_at: at("22:00:00"), by: "teacher-sub" },
      },
    ]);
    expect(lines[0]!.text).toBe("Time adjusted by teacher 2:07 PM · new deadline 3:00 PM");
    // The staff sub is an identifier, not a sentence — it stays on the row.
    expect(lines[0]!.text).not.toContain("teacher-sub");
  });

  // E-1 (2026-09-22): a deadline on another day carries its date.
  test("a next-day deadline carries its date", () => {
    const lines = buildTimeline([
      {
        kind: "deadline_extended",
        at: at("21:07:00"),
        detail: { ends_at: "2026-09-09T06:59:00Z" },
      },
    ]);
    expect(lines[0]!.text).toMatch(
      /^Time adjusted by teacher 2:07 PM · new deadline Sep 8.*11:59 PM$/,
    );
  });

  test("deadline_extended with no usable detail still reads as a sentence", () => {
    for (const detail of [null, {}, { ends_at: "not a date" }]) {
      const lines = buildTimeline([
        { kind: "deadline_extended", at: at("21:07:00"), detail },
      ]);
      expect(lines[0]!.text).toBe("Time adjusted by teacher 2:07 PM");
    }
  });

  // Remove time limit (2026-09-24): the same kind, `detail.no_limit`.
  test("deadline_extended with no_limit reads as the limit being removed", () => {
    const lines = buildTimeline([
      {
        kind: "deadline_extended",
        at: at("21:07:00"),
        detail: { no_limit: true, by: "teacher-sub" },
      },
    ]);
    expect(lines[0]!.text).toBe("Time limit removed by teacher 2:07 PM");
  });

  // Pass back (docs/pass-back-design.md): the same shape as deadline_extended
  // — the fact, then what the student was given — because a teacher reading
  // this months later needs to know the test was reopened AND until when.
  test("passed_back names the new deadline when the assessment is timed", () => {
    const lines = buildTimeline([
      {
        kind: "passed_back",
        at: at("21:07:00"),
        detail: {
          by: "teacher-sub",
          previously_submitted_at: at("20:00:00"),
          superseded_scores: 2,
          ends_at: at("22:00:00"),
        },
      },
    ]);
    expect(lines[0]!.text).toBe("Passed back by teacher 2:07 PM · new deadline 3:00 PM");
    expect(lines[0]!.text).not.toContain("teacher-sub");
  });

  test("passed_back on an untimed assessment (ends_at null) is the bare sentence", () => {
    for (const detail of [
      null,
      {},
      { ends_at: null, superseded_scores: 0 },
      { ends_at: "not a date" },
    ]) {
      const lines = buildTimeline([{ kind: "passed_back", at: at("21:07:00"), detail }]);
      expect(lines[0]!.text).toBe("Passed back by teacher 2:07 PM");
    }
  });

  test("an unknown kind falls back to the raw kind rather than vanishing", () => {
    const lines = buildTimeline([{ kind: "teleported", at: at("21:07:00") }]);
    expect(lines[0]!.text).toBe("teleported 2:07 PM");
  });
});

describe("buildTimeline — gradebook_sent", () => {
  test("names PowerSchool and carries the points", () => {
    const lines = buildTimeline([
      { kind: "gradebook_sent", at: at("21:07:00"), detail: { target: "powerschool", points: 17.5 } },
    ]);
    expect(lines[0]!.text).toBe("Sent to PowerSchool 2:07 PM · 17.5 points");
  });

  test("one point is singular; missing or odd points leave the bare sentence", () => {
    expect(
      buildTimeline([{ kind: "gradebook_sent", at: at("21:07:00"), detail: { target: "powerschool", points: 1 } }])[0]!
        .text,
    ).toBe("Sent to PowerSchool 2:07 PM · 1 point");
    for (const detail of [null, {}, { points: "12" }, { points: Number.NaN }]) {
      expect(buildTimeline([{ kind: "gradebook_sent", at: at("21:07:00"), detail }])[0]!.text).toBe(
        "Sent to PowerSchool 2:07 PM",
      );
    }
  });
});

describe("buildTimeline — score_changed", () => {
  test("says the old and new points out of the max", () => {
    const lines = buildTimeline([
      {
        kind: "score_changed",
        at: at("21:07:00"),
        detail: { response_id: "r", item_id: "i", from: 2, to: 3, max: 4 },
      },
    ]);
    expect(lines[0]!.text).toBe("Score changed by teacher 2:07 PM · 2 → 3 of 4");
  });

  test("no max drops the 'of'; missing or odd points leave the bare sentence", () => {
    expect(
      buildTimeline([{ kind: "score_changed", at: at("21:07:00"), detail: { from: 0, to: 1 } }])[0]!.text,
    ).toBe("Score changed by teacher 2:07 PM · 0 → 1");
    for (const detail of [null, {}, { from: 1 }, { from: "1", to: 2 }, { from: 1, to: Number.NaN }]) {
      expect(buildTimeline([{ kind: "score_changed", at: at("21:07:00"), detail }])[0]!.text).toBe(
        "Score changed by teacher 2:07 PM",
      );
    }
  });
});

// Instant feedback (docs/instant-feedback-design.md, D-5): what the student
// was shown at hand-in.
describe("buildTimeline — feedback_shown", () => {
  test("says the score shown and whether answers were", () => {
    const line = (detail: Record<string, unknown> | null) =>
      buildTimeline([{ kind: "feedback_shown", at: at("21:07:00"), detail }])[0]!.text;
    expect(line({ level: "answers", earned: 14, max_auto: 18, answers_shown: true })).toBe(
      "Saw instant feedback 2:07 PM · 14 of 18 (answers shown)",
    );
    expect(line({ level: "score", earned: 3, max_auto: 5, answers_shown: false })).toBe(
      "Saw instant feedback 2:07 PM · 3 of 5",
    );
    for (const detail of [null, {}, { earned: 1 }, { earned: "1", max_auto: 2 }]) {
      expect(line(detail)).toBe("Saw instant feedback 2:07 PM");
    }
  });
});

// Feedback release (docs/feedback-release-design.md, D-4 / D-12): which
// comment and whether it was saved or cleared — never the text (D-14).
describe("buildTimeline — feedback_edited", () => {
  test("names the scope and the action", () => {
    const line = (detail: Record<string, unknown> | null) =>
      buildTimeline([{ kind: "feedback_edited", at: at("21:07:00"), detail }])[0]!.text;
    expect(line({ scope: "question", response_id: "r", item_id: "i", action: "saved" })).toBe(
      "Feedback edited by teacher 2:07 PM",
    );
    expect(line({ scope: "question", response_id: "r", item_id: "i", action: "cleared" })).toBe(
      "Feedback cleared by teacher 2:07 PM",
    );
    expect(line({ scope: "overall", action: "saved" })).toBe(
      "Overall feedback edited by teacher 2:07 PM",
    );
    expect(line({ scope: "overall", action: "cleared" })).toBe(
      "Overall feedback cleared by teacher 2:07 PM",
    );
    for (const detail of [null, {}]) {
      expect(line(detail)).toBe("Feedback edited by teacher 2:07 PM");
    }
  });
});

describe("durationLabel", () => {
  test("under a minute is seconds; a minute and over rounds to minutes", () => {
    expect(durationLabel(0)).toBe("0 sec");
    expect(durationLabel(59_000)).toBe("59 sec");
    expect(durationLabel(60_000)).toBe("1 min");
    expect(durationLabel(150_000)).toBe("3 min");
  });
});

// Speech-to-text failure visibility (docs/speech-tools-design.md §Progress,
// 2026-10-01): the pre-flight's outcome in a teacher's words.
describe("buildTimeline — speech_preflight", () => {
  const line = (detail: Record<string, unknown> | null) =>
    buildTimeline([{ kind: "speech_preflight", at: at("21:14:00"), detail }])[0]!.text;

  test("ready", () => {
    expect(line({ outcome: "ready" })).toBe("Speech-to-text ready 2:14 PM");
  });

  test("denied names the permission when the step says which", () => {
    expect(line({ outcome: "denied", step: "microphone" })).toBe(
      "Speech-to-text unavailable — microphone permission denied 2:14 PM",
    );
    expect(line({ outcome: "denied", step: "recognition" })).toBe(
      "Speech-to-text unavailable — speech recognition permission denied 2:14 PM",
    );
    expect(speechPreflightText({ outcome: "denied" })).toBe(
      "Speech-to-text unavailable — permission denied",
    );
  });

  test("timed out, not supported, and the assets step", () => {
    expect(line({ outcome: "timed_out" })).toBe(
      "Speech-to-text unavailable — timed out while preparing 2:14 PM",
    );
    expect(line({ outcome: "unavailable", step: "transcriber" })).toBe(
      "Speech-to-text unavailable — not supported on this Mac 2:14 PM",
    );
    expect(speechPreflightText({ outcome: "unavailable" })).toBe(
      "Speech-to-text unavailable — not supported on this Mac",
    );
    expect(speechPreflightText({ outcome: "unavailable", step: "assets" })).toBe(
      "Speech-to-text unavailable — could not finish setting up on this Mac",
    );
  });

  test("a row without a readable outcome says unavailable, never a raw value", () => {
    expect(line(null)).toBe("Speech-to-text unavailable 2:14 PM");
    expect(speechPreflightText({ outcome: "nonsense" })).toBe("Speech-to-text unavailable");
  });
});
