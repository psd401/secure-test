// items_assessment_position_unq (assessment_id, position) is not deferrable,
// so Postgres checks it per row in the order an UPDATE visits rows — storage
// order, not position order. A write that shifts several positions therefore
// goes in two passes: first move the rows clear of every live position by
// this offset, then write their final positions. Shared by the reorder route
// and item DELETE's position collapse so the two cannot drift apart.
export const POSITION_OFFSET = 1_000_000;
