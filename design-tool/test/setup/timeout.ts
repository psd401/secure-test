// Loaded before every test file (bunfig.toml [test] preload).
//
// Per-test limit. Bun's 5 s default failed DB-backed tests at random on CI's
// runner (5026 ms and 5009 ms on 2026-12-01; both passed on a re-run and
// locally), so the suite allows 15 s. A test that truly hangs still fails.
// Set here rather than as bunfig `timeout`, which Bun does not read.
import { setDefaultTimeout } from "bun:test";

setDefaultTimeout(15_000);
