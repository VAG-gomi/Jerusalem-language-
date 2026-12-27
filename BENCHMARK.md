# Benchmark hardening ledger (measured locally, 2026-12-27)

Command: node bench-programming.mjs
Same task, identical results required before any speed word.

Before hardening:
  loop 100k sum: Jerusalem 350.5ms, JS 1.0ms, identical result
Hardening applied: synchronous call-free expression fast path,
expression AST cache, summary trace mode, bounded JEPA context.
After hardening:
  loop 100k sum: Jerusalem 99.6ms, JS 0.8ms, identical (123x slower than JS)
  fib(20) recursion: Jerusalem 219.1ms, JS 0.6ms, identical 6765
  validate: 93,124 programs/sec

Honest reading: reference interpreter is correct and usable, not fast.
Next hardening per GRIM method: codegen Jerusalem loops/functions to native
JS (like GRIML codegen, identical-results fuzz), then Rust/WASM hot core.
No speed claim until those are measured against this reference.

Codegen hardening (v0.8, measured same run):
  loop 100k codegen 3.0ms vs interpreter 125.0ms = 41x faster, identical
  fib(20) codegen 3.5ms vs interpreter 223.4ms = 64x faster, identical
  200-program differential fuzz vs interpreter: 0 mismatches
