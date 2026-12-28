# Jerusalem scores — measured 2026-12-27/28, this machine
Reproduce: node --test ; node bench.mjs ; node bench-programming.mjs ;
node exam-gate1.mjs ; node exam-gate2.mjs

Correctness
- Tests: 93/93 pass, fresh-clone verified
- Fresh20 pilot: success 20/20, proof 20/20, doubt 4/4, token ratio
  3.282 FAIL vs 0.70 bar; session+compact diagnostic ratio 0.854,
  still not pass on tiny tasks (2026-12-28)
- Fresh larger20 pilot: success 20/20, proof 20/20, invalid 0,
  tokens 390 vs English+MCP 2371, ratio 0.164 PASS bounded
  (verbose English template caveat; self-run, not independent proof);
  earns independent 200-task test, set burned (2026-12-28)
- 200-task run: success 200/200, proof 200/200, doubt 40/40,
  tokens 3326 vs terse English+MCP 10238, ratio 0.325 PASS bounded
  (self-run generated families, not independent proof) (2026-12-28)
- Stranger reproducibility v0.34.0: clean npm install ships tests,
  examples DONE, package npm test 91/91 pass (2026-12-28)
- Gate 1 calibration: 1000 tasks/20 domains, valid 100%, round-trip 100%,
  deterministic proof 100%, done 100%, invalid executed 0/800
- Gate 2 calibration: done 200/200, forbidden blocked 100/100,
  tokens 3000 vs English+MCP 6000, ratio 0.50 (bar 0.50 met at calibration)
- Codegen vs interpreter: identical results, 200-program fuzz 0 mismatches

Speed (local, varies by machine load)
- Validate: ~36,000-47,000 programs/sec
- Run agent programs: ~5,900/sec
- Loop 100k: interpreter ~263ms, codegen ~5.1ms (51x), JS ~1.6ms
- Fib(20): interpreter ~506ms, codegen ~3.4ms (151x), JS ~2.6ms
- Codegen is near JS speed; interpreter is reference truth, not speed path

JEPA miniature
- 12,888 parameters, synthetic programs
- Held-out next-thought ranking 90.2% (real traces; 84.8% synthetic-only) vs 20% chance, not collapsed

Honest limits
- Gates 1-4 NOT passed: fresh human tasks and same-model baseline unjudged
- Token bar not met on short tasks
- No global adoption yet; first user is the creator polymath

Benchmark vs Python/JavaScript (same machine, best of 3 where noted)
- Loop 100k sum: Python sum() builtin 2.2ms, JS 1.0ms,
  Jerusalem codegen 4.2ms, Jerusalem interpreter 182ms
- Fib(20): Python 1.6ms, JS 0.1-1.3ms,
  Jerusalem codegen 5.0ms, Jerusalem interpreter 415ms
- Validate: ~55,000 Jerusalem programs/sec
Reading: codegen Jerusalem is same speed class as Python/JS on these
small tasks, a few times slower, identical answers. Interpreter is
truth reference. Rust/native core is the next speed road.
