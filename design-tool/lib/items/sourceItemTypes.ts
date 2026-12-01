/**
 * The question types whose answer can stand in for a source: an E12 set
 * source (another test's answer) and a CBA page-flow answer-source tab (this
 * test's answer). Client-safe (no database import), so the editor's preview
 * bundle and the server routes read the same set.
 */
export const SOURCE_ITEM_TYPES: ReadonlySet<string> = new Set(["essay", "short_text"]);
