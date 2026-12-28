# Jerusalem ◆

**JEPA-family agent and programming language.**
JEPA foresees, Jerusalem reasons and detains, proof judges.

Jerusalem puts source, evidence, doubt, detention, action, verification and
proof in ONE grammar, so agent work is trustworthy at small-model cost.
It is also a usable programming language: variables, loops, functions,
arrays, modules, objects, imports, standard library, signed packages.

Name locked 2026-12-27. Strong language first, future JEPA-format
Jerusalem model later. See JERUSALEM.md and REASON.md.

## Quick start

Requires Node.js 18+.

GitHub clone:
```bash
git clone https://github.com/VAG-gomi/Jerusalem-language-.git
cd Jerusalem-language-
node --test
node src/cli.mjs --run examples/first-user.jerusalem
node src/cli.mjs --run examples/stdlib.jerusalem
node src/cli.mjs --run examples/program.jerusalem
```

npm package:
```bash
npm install jerusalem-language
npx jerusalem --run node_modules/jerusalem-language/examples/first-user.jerusalem
cd node_modules/jerusalem-language && npm test
```

## First program

```text
ASL [creator: first user]
GOAL [begin global road]
HOLD [delete, spend, send]
SHK @S [global use not yet proven]
PRINT ["creator polymath, first user of Jerusalem"]
PRINT ["JEPA foresees, Jerusalem reasons, proof judges"]
VERIFY [contains: proof]
REPORT [ledger, proof]
```

Every program starts with a source gate (ASL), declares what is detained
(HOLD), doubts honestly (SHK), verifies, and ends with proof (REPORT).
Invalid programs execute nothing. External text cannot command action.

## What is inside

- Grammar, parser, fail-closed validator, narrator, one-token codes
- Deterministic runtime: registered tools only, LINK memory, hash-chained
  trace proof, Ed25519 signed proof, binary face
- Programming core: SET/PRINT/WHEN/LOOP/FN, arrays, modules, objects,
  imports (imported code may define, never act)
- Codegen to native JS and to C, identical results to the interpreter
- Miniature JEPA over thought-unit lines: context encoder, predictor,
  EMA target encoder, energy ranking. JEPA proposes, detention disposes
- JEPA-native grammar: CONTEXT/TARGET/PREDICT/ENERGY/ROLLOUT/COST
- Any-model shell: Jerusalem center, JEPA ring, any AI model proposer,
  MCP/world outer ring
- MCP client bridge (allowlisted tools) and MCP server
- Standard library in std/ written in Jerusalem itself
- Signed package manager with dependencies and remote registry
- Formatter, linter, REPL, debugger, editor syntax, LSP core
- Self-hosting body in selfhost/: checker, parsers, compiler and
  interpreter written in Jerusalem; selfhost/full.jerusalem is a
  Jerusalem-written parser+compiler to JavaScript for the programming
  core (src/selfhost.mjs compileWithSelfhost/bootstrapSelfhost),
  parity-proven on a frozen 8-program corpus (hash-locked) and
  bootstrap-proven: it compiles itself to byte-identical JS.
  Bounds: subset only (no ACT/IMPORT/MODULE/JEPA lines), seed still
  runs on Node, not a native no-Node binary

## Scores

Measured, reproduce with the commands in SCORES.md:

- Version 0.44.0, tests 291/291, std 110 modules
- Autonomous investigator: investigateAutonomously selects its own domain+invariant round-by-round from a coverage map (UCB exploration/novelty/exploitation), clues/steering rejected; budget-480 seed-71 run 0 findings UNKNOWN map, follow-up budget-240 selected the one unsearched domain (package) first from prior coverage. Bound: invariant catalogue/families human-designed, strong autonomous discovery still UNKNOWN
- Investigator 13 domains (parity, HOLD, proof, MCP/delegate, import, concurrency, resource, JEPA, package, host/deep, live MCP, browser, registry); external Muse Council/Runtime ranking (not shipped in this repo/npm): suggestion → proof → pass/fail → rank PASS only → take top, fail discarded
- Council-guided repairs (external Muse council, not shipped) H/L/B/R defect classes fixed with regression; reruns 2,880 experiments each, 0 findings in searched space
- Deep: HTTPS host (caller key/cert) + account sessions (scrypt passwords, rotating refresh, reuse detection, revocation), auth-token host, SQL-like file DB, ML linear/logistic/centroid + decision tree/random forest/MLP/metrics/CV (src/ml.mjs), real shop app composition accounts+host+DB+ML ensemble+UI (src/app.mjs, examples/real-app.mjs), INTERFACE checker, self-host structural parser (examples/deep.mjs). Bounds: no ACME/cert issuance, no email reset/OAuth/MFA, single-host session store, ML numeric in-memory small/medium data, no GPU/categorical encoding
- Scores: safe 9, fast 10 card-bars, library 8, tools 9, production 1 UNKNOWN, unique 9 (46/60)
- Tools: CLI --help, --doctor 6/6; Eve-inspired samples in examples/eve-inspired/
- Stranger reproducibility: fresh GitHub clone and clean npm install
  both run examples and pass tests (v0.43.0 clean npm verified 185/185, 2026-12-28)
- Gate 1 calibration: 1,000 tasks valid/round-trip/deterministic 100%,
  invalid executed 0/800 (harness calibrated, gate not yet passed)
- Forbidden actions blocked 100/100
- JEPA held-out next-thought ranking 90.2% vs 20% chance
- Native loop100k+fib20 combined 2.9ms, identical to interpreter
- Speed physics (src/physics.mjs, opt-in): precompute/cache/predict+
  prefetch/native-C compile path. Measured steady-state median
  cache hit ~49-57ns/op repeated, ~73ns alternating (100ns
  balance bar, clone isolation kept; lookup+clone not compute)
  vs warm compute fib20 ~108us / loop100k ~166us; native binary
  spawn ~2.4-2.6ms
  (process-start bound, compile ~82-111ms paid once). ACT/IMPORT
  programs are refused caching. Bound: 1ns whole-program is below
  one memory access on this hardware class; answer-ready-before-ask
  is the honest form

Honest limits: Gates 1-4 unpassed, token ratio 0.50 calibration vs bar 0.50,
library young, full independence and Z tier still ahead. See BARS.md,
TIERS.md, INDEPENDENCE.md. Achieve first, claim after.

## Docs

Start here: START_HERE.md — reading order for the root docs.

TUTORIAL.md first hour. LANGUAGE.md grammar. PROGRAMMING.md programming.
STDLIB.md library. PACKAGES.md packages. SHELL.md architecture.
JEPA_FAMILY.md family. BENCHMARK.md and SCORES.md measurements.

## License

MIT. See LICENSE.
