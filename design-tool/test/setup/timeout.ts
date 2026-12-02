// Loaded before every test file (bunfig.toml [test] preload).
//
// Per-test limit. Bun's 5 s default failed DB-backed tests at random on CI's
// slower runner (they pass on a re-run and locally), so the suite allows
// 15 s. A test that truly hangs still fails. Set here rather than as a
// bunfig `timeout`, which Bun does not read.
import { setDefaultTimeout } from "bun:test";

setDefaultTimeout(15_000);
