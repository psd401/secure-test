// Walks one or more text strings and returns the set of asset UUIDs they
// reference via `![alt](asset:<uuid>)` markdown-flavored syntax. The
// caller uses the resulting set to do a single owner-scoped DB lookup
// before passing the resolved metadata to renderItemContent.

// The part of an image ref after its alt text.
const REF_TAIL_RE =
  /\]\(asset:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\)/gi;

export interface AssetImage {
  /** Where `![` starts, and the index just past the closing `)`. */
  start: number;
  end: number;
  alt: string;
  /** As written; callers lower-case it. */
  id: string;
}

/**
 * Every `![alt](asset:<uuid>)` in `text`, in order. The alt text runs from the
 * first `![` with no `]` before the ref's own. Found from the fixed-shape tail
 * backwards, so each character is looked at a bounded number of times: a
 * student's own essay can reach this through a source-backed stimulus.
 */
export function findAssetImages(text: string): AssetImage[] {
  const out: AssetImage[] = [];
  let from = 0;
  for (const tail of text.matchAll(REF_TAIL_RE)) {
    const close = tail.index;
    const before = text.slice(from, close);
    const alt = before.slice(before.lastIndexOf("]") + 1);
    const open = alt.indexOf("![");
    from = close + tail[0].length;
    if (open === -1) continue;
    out.push({ start: close - alt.length + open, end: from, alt: alt.slice(open + 2), id: tail[1]! });
  }
  return out;
}

const ASSET_TARGET_RE = /\]\(asset:/gi;

/**
 * Every `![alt](asset:…)` in `text` replaced by `replace(alt)`, whatever
 * follows `asset:` up to the closing `)`. With `links`, `[text](asset:…)` too.
 * Reads as /!\[([^\]]*)\]\(asset:[^)]*\)/gi would, but from the `](asset:`
 * backwards like findAssetImages: that pattern looked ahead from every `![`,
 * so its time grew with the square of the text's length.
 */
export function replaceAssetMarkdown(
  text: string,
  replace: (alt: string) => string,
  { links = false }: { links?: boolean } = {},
): string {
  let out = "";
  let done = 0; // copied to `out` so far
  let from = 0; // where the next match may start
  for (const target of text.matchAll(ASSET_TARGET_RE)) {
    const close = target.index;
    if (close < from) continue; // inside the match before it
    const before = text.slice(from, close);
    const alt = before.slice(before.lastIndexOf("]") + 1);
    const altStart = close - alt.length;
    const open = alt.indexOf(links ? "[" : "![");
    from = close + 1;
    if (open === -1) continue;
    const end = text.indexOf(")", close + target[0].length);
    if (end === -1) break;
    const bang = links && open > 0 && alt[open - 1] === "!" ? 1 : 0;
    out += text.slice(done, altStart + open - bang) + replace(alt.slice(open + (links ? 1 : 2)));
    done = from = end + 1;
  }
  return out + text.slice(done);
}

export function extractAssetRefs(text: string): string[] {
  if (typeof text !== "string" || text.length === 0) return [];
  return findAssetImages(text).map((image) => image.id.toLowerCase());
}

export function extractAssetRefsFromMany(texts: readonly string[]): string[] {
  const set = new Set<string>();
  for (const t of texts) {
    for (const id of extractAssetRefs(t)) set.add(id);
  }
  return [...set];
}

const UUID_ONLY_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// A single `asset:<uuid>` occurrence (non-global) — for pickers that parse
// the uuid back out of the markdown ImagePicker inserts. The strict
// per-group shape, NOT a loose [0-9a-f-]{36} run; every asset-ref pattern
// in the app lives in this file.
export const ASSET_REF_ONE_RE =
  /asset:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;

/**
 * CBA page flow: picture or link markdown pointing at an asset
 * (`![alt](asset:<uuid>)`, `[text](asset:<uuid>)`) removed from a text that
 * carries no assets — the test-level instructions — and then any
 * `asset:<uuid>` token left over (an alt text containing "]", a bare ref).
 * The second pass uses the same strict shape the instructions refusal tests
 * (ASSET_REF_ONE_RE), so an imported value always passes a later settings
 * save. Import uses it so a hand-built or older file still imports.
 */
export function stripAssetImages(text: string): string {
  // Repeated to a fixpoint: removing one token can join its neighbours into
  // a new one ("asset:asset:<uuid><uuid>"). Each pass shortens the text, so
  // the loop ends.
  let current = text;
  for (;;) {
    const next = replaceAssetMarkdown(current, () => "", { links: true })
      .replace(new RegExp(ASSET_REF_ONE_RE.source, "gi"), "");
    if (next === current) return next;
    current = next;
  }
}

// Asset ids referenced from items.config (slice 49 hotspot image, slice 50
// drawing reference) — the single source for which config fields carry
// asset refs, shared by export bundling and preview resolution. Non-uuid
// values are DROPPED here: the wire schema is permissive (min(1) string),
// so an imported or forged ref that isn't uuid-shaped must never reach an
// inArray(...) against the uuid assets.id column — Postgres rejects the
// cast (22P02) and the whole preview/export 500s.
export function assetIdsFromItemConfig(
  config:
    | { image_asset_id?: string | null; prompt_asset_id?: string | null }
    | null
    | undefined,
): string[] {
  const out: string[] = [];
  for (const id of [config?.image_asset_id, config?.prompt_asset_id]) {
    if (typeof id === "string" && UUID_ONLY_RE.test(id)) {
      out.push(id.toLowerCase());
    }
  }
  return out;
}
