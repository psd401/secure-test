// Bounds on the work one piece of text can ask of KaTeX on the server.
//
// Ordinary math is linear in its length. Text that DEFINES macros is not: one
// expansion can emit a whole macro body, and KaTeX's own `maxExpand` counts
// expansions, not what they emit. So only text with a definition command gets
// a tighter `maxExpand`; everything else keeps KaTeX's default.

/** KaTeX's own default for `maxExpand`. */
const DEFAULT_MAX_EXPAND = 1000;

/** The most symbols self-defined macros may emit across one whole text. */
const DEFINED_SYMBOL_BUDGET = 20_000;

const DEFINES_MACRO_RE =
  /\\(?:def|gdef|edef|xdef|let|futurelet|newcommand|renewcommand|providecommand)(?![a-zA-Z@])/;
// `\edef` / `\xdef` expand while defining, and a macro with parameters can
// copy its argument; either can grow the text at every step, which no
// expansion count bounds.
const EXPANDING_DEFINITION_RE = /\\[ex]def(?![a-zA-Z@])/;

/** Does this TeX define its own macros? */
export function definesMacro(tex: string): boolean {
  return DEFINES_MACRO_RE.test(tex);
}

/**
 * The `maxExpand` to hand KaTeX for `tex`, one math run of a text that is
 * `textLength` characters long. An expansion of a macro without parameters
 * emits at most as many symbols as the run has characters, so sharing the
 * budget over the whole text's length bounds the text, however many runs it
 * is split into.
 *
 * 0 means no macro may be used: KaTeX reports the run as an error in its
 * usual way.
 */
export function maxExpandFor(tex: string, textLength: number = tex.length): number {
  if (!definesMacro(tex)) return DEFAULT_MAX_EXPAND;
  if (EXPANDING_DEFINITION_RE.test(tex) || tex.replace(/\\#/g, "").includes("#")) return 0;
  const length = Math.max(1, textLength, tex.length);
  return Math.min(DEFAULT_MAX_EXPAND, Math.max(1, Math.floor(DEFINED_SYMBOL_BUDGET / length)));
}
