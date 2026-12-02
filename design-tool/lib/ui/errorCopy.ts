/**
 * UX pass 1 (docs/ux-pass-1-proposal.md §2.3): one place that turns the
 * codes our routes put in `?error=` into a sentence a teacher can act on.
 * The raw code stays available so IT has something exact to search for.
 *
 * Slice 2 covers the sign-in codes (app/api/auth/callback/route.ts and
 * proxy.ts). Later slices add the API codes as their screens are reworked.
 */

import { PRODUCT_NAME } from "@/lib/brand";

export interface ErrorCopy {
  /** The sentence shown to the teacher. */
  message: string;
  /** Show the raw code under the sentence (true when the fix is IT's, not the teacher's). */
  showCode: boolean;
}

/** Codes where the teacher's own action fixes it: try again. */
const AUTH_RETRY = new Set([
  "missing_code_or_state",
  "missing_pkce_cookie",
  "invalid_pkce_cookie",
  "state_mismatch",
  "nonce_mismatch",
]);

/** Codes where nothing the teacher does will help: hand the code to IT. */
const AUTH_TELL_IT = new Set([
  "server_misconfigured",
  "token_exchange_failed",
  "id_token_invalid",
  "id_token_no_sub",
]);

export function authErrorCopy(code: string): ErrorCopy {
  // token_exchange_failed carries the upstream message after a colon.
  const base = code.split(":")[0] ?? code;
  switch (base) {
    case "access_denied":
      return { message: "You cancelled the Google sign-in.", showCode: false };
    case "account_not_allowed":
      return {
        message:
          "That Google account is not a PSD staff account. Use your psd401.net account.",
        showCode: false,
      };
    case "student_account":
      return {
        message:
          "That is a student account. Sign out, then sign in with your psd401.net staff account.",
        showCode: false,
      };
    default:
      if (AUTH_RETRY.has(base)) {
        return {
          message: "That sign-in link expired. Try again.",
          showCode: false,
        };
      }
      if (AUTH_TELL_IT.has(base)) {
        return {
          message: "Sign-in isn't working right now. Tell IT this code:",
          showCode: true,
        };
      }
      return {
        message: "Sign-in didn't complete. Try again, or tell IT this code:",
        showCode: true,
      };
  }
}

/** app/dashboard/import (assessment file) — the codes its server action puts in `?error=`. */
export function importErrorCopy(code: string): ErrorCopy {
  const base = code.split(":")[0] ?? code;
  switch (base) {
    case "no_file_selected":
      return { message: "Choose a file first.", showCode: false };
    case "file_too_large":
      return { message: "That file is over 50 MB.", showCode: false };
    case "read_failed":
      return {
        message: "The file couldn't be read. Try again.",
        showCode: false,
      };
    case "invalid_json":
      return {
        message: `That isn't a ${PRODUCT_NAME} assessment file (.json).`,
        showCode: false,
      };
    case "schema_invalid":
      return {
        message: `That file isn't in the ${PRODUCT_NAME} assessment format.`,
        showCode: true,
      };
    case "asset_content_type_not_allowed":
    case "asset_base64_invalid":
    case "asset_storage_put_failed":
    case "asset_db_insert_failed":
      return {
        message: "An image inside the file couldn't be imported.",
        showCode: true,
      };
    default:
      return {
        message: "The import didn't finish. Try again, or tell IT this code:",
        showCode: true,
      };
  }
}

/** app/api/uploads/image and app/api/assets — the codes their JSON bodies carry. */
export function uploadErrorCopy(code: string): ErrorCopy {
  switch (code) {
    case "missing_file":
    case "empty_file":
      return { message: "Choose an image first.", showCode: false };
    case "file_too_large":
      return { message: "That image is over 5 MB.", showCode: false };
    case "unsupported_content_type":
      return { message: "Use a PNG, JPG, GIF, WebP or SVG.", showCode: false };
    default:
      return {
        message: "The upload didn't finish. Try again, or tell IT this code:",
        showCode: true,
      };
  }
}

/**
 * Thrown by the editor's fetch helper: the route's JSON `error` code plus
 * the HTTP status, so copy can be chosen by code rather than by status text.
 */
export class ApiError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    public readonly detail?: string,
  ) {
    super(`${status} ${code}`);
    this.name = "ApiError";
  }
}

/** app/api/assessments/[id]/items — the codes a question save/delete can come back with. */
export function itemErrorCopy(code: string): ErrorCopy {
  switch (code) {
    case "invalid_body":
      return {
        message:
          "This question isn't complete yet — check its text, choices and answer.",
        showCode: false,
      };
    case "assessment_published_editing_locked":
      return {
        message: "This assessment is published. Unpublish to edit.",
        showCode: false,
      };
    case "instructions_no_pictures":
      return {
        message:
          "\"Before you begin\" can't show pictures. Remove the image and save again.",
        showCode: false,
      };
    case "has_responses":
      return {
        message:
          "Students have already answered this question, so it can't be deleted.",
        showCode: false,
      };
    case "type_change_has_responses":
      return {
        message:
          "Students have already answered this question, so its type can't change. Add a new question instead.",
        showCode: false,
      };
    case "type_change_not_supported":
      return {
        message: "A question's type can't change. Add a new question instead.",
        showCode: false,
      };
    // F-5 / F-9 (CBA hand-run): deleting a question set that is a competency
    // option (item-set DELETE, 409). A live assignment can be switched away;
    // a withdrawn one is the student's record and keeps the option.
    case "option_assigned":
      return {
        message: "A student is assigned this option. Switch their assignment first.",
        showCode: false,
      };
    case "option_in_record":
      return {
        message: "A student's record uses this option, so it can't be removed.",
        showCode: false,
      };
    case "not_found":
    case "forbidden":
      return {
        message: "This assessment isn't available any more. Reload the page.",
        showCode: false,
      };
    case "network":
      return {
        message:
          "Couldn't reach the server. Check your connection and try again.",
        showCode: false,
      };
    default:
      return {
        message: "That didn't save. Try again, or tell IT this code:",
        showCode: true,
      };
  }
}

/** app/api/test-sessions — the codes a Start / Close session can come back with. */
export function sessionErrorCopy(code: string): ErrorCopy {
  switch (code) {
    case "not_published":
      return {
        message: "Publish the assessment before starting a session.",
        showCode: false,
      };
    case "invalid_body":
      return {
        message: "Check the session's length and who it's for, then try again.",
        showCode: false,
      };
    case "scope_conflict":
      return {
        message: "Choose either one section or picked students, not both.",
        showCode: false,
      };
    case "section_not_taught":
      return {
        message:
          "That section isn't on your class list any more. Pick another.",
        showCode: false,
      };
    case "students_not_taught":
      return {
        message:
          "One of those students isn't in your sections any more. Check the list.",
        showCode: false,
      };
    case "sitting_already_open":
      return {
        message: "A session for this class is already open. Use that one, or close it first.",
        showCode: false,
      };
    case "code_unavailable":
      return {
        message: "Couldn't get a free session code. Try again.",
        showCode: false,
      };
    case "not_found":
      return {
        message: "That session isn't available any more. Refresh the list.",
        showCode: false,
      };
    case "network":
      return {
        message:
          "Couldn't reach the server. Check your connection and try again.",
        showCode: false,
      };
    default:
      return {
        message: "That didn't work. Try again, or tell IT this code:",
        showCode: true,
      };
  }
}

/** DELETE /api/attempts/[attemptId] — the teacher's "Delete attempt". */
export function attemptDeleteErrorCopy(code: string): ErrorCopy {
  switch (code) {
    case "session_open":
      return {
        message:
          "The student may still be working. End the test session first, then delete.",
        showCode: false,
      };
    case "forbidden":
      return {
        message: "Only the assessment's owner can delete an attempt.",
        showCode: false,
      };
    case "not_found":
      return {
        message: "That attempt is already gone. Refresh the page.",
        showCode: false,
      };
    case "network":
      return {
        message:
          "Couldn't reach the server. Check your connection and try again.",
        showCode: false,
      };
    default:
      return {
        message: "That didn't work. Try again, or tell IT this code:",
        showCode: true,
      };
  }
}

/**
 * POST /api/attempts/[attemptId]/hand-in — the teacher's "Hand in" (time
 * limit / unfinished attempts, docs/time-limit-and-unfinished-attempts-design.md).
 * Copy taken from the design note's "Confirm dialog copy" section.
 */
export function attemptHandInErrorCopy(code: string): ErrorCopy {
  switch (code) {
    case "session_open":
      return { message: "Close the test session first.", showCode: false };
    case "already_submitted":
      return { message: "Already handed in.", showCode: false };
    // Working-time clock (D3/D4): the page offered "+N minutes" but the
    // test's clock is no longer working time (changed in Settings since).
    case "add_minutes_needs_working_time":
      return { message: "This test's clock changed. Reload the page and try again.", showCode: false };
    case "forbidden":
      return {
        message: "Only the assessment's owner can hand in an attempt.",
        showCode: false,
      };
    case "not_found":
      return {
        message: "That attempt is already gone. Refresh the page.",
        showCode: false,
      };
    case "network":
      return {
        message:
          "Couldn't reach the server. Check your connection and try again.",
        showCode: false,
      };
    default:
      return {
        message: "That didn't work. Try again, or tell IT this code:",
        showCode: true,
      };
  }
}

/**
 * POST /api/attempts/[attemptId]/extend and
 * POST /api/test-sessions/[sessionId]/extend — the teacher's "Adjust time".
 * Unlike the other copy functions here, an unrecognized code falls straight
 * through as its own message rather than a generic "tell IT" sentence: the
 * route's codes are all short and self-explanatory (see the two routes'
 * doc comments), and extending is low-stakes enough that showing the code
 * itself is more useful than a canned line.
 */
export function extendErrorCopy(code: string): ErrorCopy {
  switch (code) {
    case "ends_at_past":
      return { message: "Pick a time in the future.", showCode: false };
    case "not_in_progress":
      return { message: "Already handed in.", showCode: false };
    case "not_found":
    case "forbidden":
      return { message: "Not yours to adjust.", showCode: false };
    case "network":
      return {
        message:
          "Couldn't reach the server. Check your connection and try again.",
        showCode: false,
      };
    default:
      return { message: code, showCode: false };
  }
}

/** POST /api/attempts/[attemptId]/let-back-in — rejoin approval (D2). */
export function letBackInErrorCopy(code: string): ErrorCopy {
  switch (code) {
    case "not_in_progress":
      return { message: "Already handed in.", showCode: false };
    case "not_working_time":
      return { message: "This test's clock doesn't pause, so no approval is needed.", showCode: false };
    case "not_found":
    case "forbidden":
      return { message: "Not yours to let back in.", showCode: false };
    case "network":
      return {
        message: "Couldn't reach the server. Check your connection and try again.",
        showCode: false,
      };
    default:
      return { message: code, showCode: false };
  }
}

/**
 * POST /api/attempts/[attemptId]/pass-back — the teacher's "Pass back"
 * (docs/pass-back-design.md).
 */
export function passBackErrorCopy(code: string): ErrorCopy {
  switch (code) {
    case "not_submitted":
      return { message: "Not handed in yet.", showCode: false };
    // Working-time clock (D3/D4): the page offered "+N minutes" but the
    // test's clock is no longer working time (changed in Settings since).
    case "add_minutes_needs_working_time":
      return { message: "This test's clock changed. Reload the page and try again.", showCode: false };
    case "ends_at_required":
    case "ends_at_past":
      return { message: "Pick a time in the future.", showCode: false };
    case "not_found":
    case "forbidden":
      return { message: "Not yours to pass back.", showCode: false };
    case "network":
      return {
        message:
          "Couldn't reach the server. Check your connection and try again.",
        showCode: false,
      };
    default:
      return {
        message: "That didn't work. Try again, or tell IT this code:",
        showCode: true,
      };
  }
}

/** app/api/students/[id]/accommodations and the overrides routes. */
export function accommodationErrorCopy(code: string): ErrorCopy {
  switch (code) {
    case "already_exists":
      return {
        message:
          "This student already has that support for that subject. Edit the existing row instead.",
        showCode: false,
      };
    case "tide_row_not_deletable":
      return {
        message:
          "Settings that came from TIDE can't be removed here — set the value to Off instead.",
        showCode: false,
      };
    case "invalid_body":
      return {
        message: "Pick a subject, a tool and a value.",
        showCode: false,
      };
    case "not_found":
    case "forbidden":
    case "invalid_id":
      return {
        message: "That record isn't available any more. Reload the page.",
        showCode: false,
      };
    case "network":
      return {
        message:
          "Couldn't reach the server. Check your connection and try again.",
        showCode: false,
      };
    default:
      return {
        message: "That didn't save. Try again, or tell IT this code:",
        showCode: true,
      };
  }
}

/**
 * POST/DELETE /api/assessments/[id]/grants — the Share dialog's Co-teach mode
 * (docs/access-model-design.md, D-4 (b)). `validateGrantRequest`
 * (lib/api/grants.ts) is the one place that decides these codes; this is the
 * one place that turns them into a sentence.
 */
export function coTeachErrorCopy(code: string): ErrorCopy {
  switch (code) {
    case "already_granted":
      return { message: "Already a co-teacher.", showCode: false };
    case "invalid_email":
    case "grantee_not_staff":
      return { message: "Enter a psd401.net staff address.", showCode: false };
    case "self_grant":
      return { message: "That's you.", showCode: false };
    case "level_not_allowed":
      return { message: "That level isn't available here.", showCode: false };
    // Competency D-12: a scorer's access needs an end date in the future.
    case "ends_at_required":
      return { message: "Pick a scoring end date that hasn't passed.", showCode: false };
    case "not_found":
    case "invalid_id":
      return {
        message: "That assessment isn't available. Reload the page.",
        showCode: false,
      };
    case "network":
      return {
        message:
          "Couldn't reach the server. Check your connection and try again.",
        showCode: false,
      };
    default:
      return {
        message: "That didn't work. Try again, or tell IT this code:",
        showCode: true,
      };
  }
}

/** app/api/accommodations/import — the TIDE xlsx upload. */
export function tideImportErrorCopy(code: string): ErrorCopy {
  switch (code) {
    case "missing_file":
      return { message: "Choose the TIDE export first.", showCode: false };
    case "file_too_large":
      return { message: "That file is too large to import.", showCode: false };
    // SEC-08: the workbook is small on disk but would unpack past the server's
    // ceiling, or names more rows than any Student Settings export.
    case "xlsx_too_large":
    case "too_many_rows":
      return {
        message:
          "That workbook is too large to import. Export Student Settings from TIDE for one year group and try again.",
        showCode: true,
      };
    case "unsupported_mime":
    case "expected_multipart":
    case "form_parse_failed":
      return {
        message:
          "That isn't an Excel (.xlsx) file. Export Student Settings from TIDE and try again.",
        showCode: false,
      };
    case "import_failed":
      return {
        message:
          "The file was read but couldn't be imported — it may not be the Student Settings export.",
        showCode: true,
      };
    case "network":
      return {
        message:
          "Couldn't reach the server. Check your connection and try again.",
        showCode: false,
      };
    default:
      return {
        message: "The import didn't finish. Try again, or tell IT this code:",
        showCode: true,
      };
  }
}
