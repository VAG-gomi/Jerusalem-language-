# Jerusalem native runtime — v0.47.0

Own executable, no Node. `native/jerusalem.c` is a C interpreter
for Jerusalem mirroring the JS reference runtime
(`src/runtime.mjs`) observable semantics:

- ASL source gate, fail-closed validator, HOLD detention at the
  capability boundary (name synonyms + canonical capabilities;
  unclassified/unknown tools detained)
- Programming core: SET/WHEN/ELSE/LOOP/FN (lexical closures)/
  RETURN/PRINT, lists, records, modules, interfaces,
  declaration-only imports with containment + std fallback
- All 35 builtins, REMEMBER/LINK memory, VERIFY forms, ASK/STOP
- Hash-chained SHA-256 trace proof, same chain formula as JS:
  **proof values match the JS runtime for the same program**
  (parity-tested: shipped tutorials/cookbook/examples + semantics
  corpus, exact stdout + exit code)

## Build and run

```bash
# runtime executable (runs .jerusalem files)
jerusalem --build-runtime -o jerusalem-native
./jerusalem-native examples/first-user.jerusalem
./jerusalem-native --check examples/first-user.jerusalem
./jerusalem-native program.jerusalem --import-dir lib --files-dir data

# standalone program binary (program + imports embedded;
# runs with no Node, no program file, no std/ tree)
jerusalem --native-full examples/stdlib.jerusalem -o stdlib-app
./stdlib-app

# or plain C, no Jerusalem tooling at all
cc -O2 -std=c11 -o jerusalem-native native/jerusalem.c -lm
sh native/build.sh
```

Library API: `buildNativeRuntime(out)`,
`buildNativeProgram(text, out, {importDir})`,
`compileNativeRuntimeSource(text)` from `jerusalem-language/native`.
Overwrite refused without `force`; symlink/directory targets
refused; unique O_EXCL tmp + rename.

`--native` (v0.46) remains the C integer-subset codegen route;
`--native-full` is the full-semantics runtime route.

## Measured (shared-CPU cell, medians; `node bench-native.mjs`)

- Binary ~121KB; compile ~2.8s once (build time only)
- Startup first-user: native ~2.4ms vs JS CLI ~99ms
- Interpreter loop100k: native spawn ~410ms vs JS interpreter
  ~1371ms in-process; fib20: native ~186ms vs JS ~707ms
- JS fast codegen route remains far faster for pure compute
  (no proof-per-line); native is the independence route

## Honest bounds

- A C compiler is needed at build time only; the binary needs
  only libc/libm.
- Arena allocation: memory grows with total allocations, freed
  at exit; no GC; total capped at 512MiB — allocation bombs
  FAIL closed instead of OOM-killing the process.
- ACT tools in native are the built-in classified demo tools
  (echo/add/upper/count) plus file tools when `--files-dir` is
  given (readfile/writefile/listfiles, containment + symlink
  law). Host-registered JS tools, delegates and JEPA verbs
  (PREDICT/ROLLOUT/ENERGY) fail closed in native.
- Call depth capped at 600; step cap default 1,000,000
  (`--max-steps`).
- Strings are UTF-8 storage with UTF-16 code-unit semantics
  (tlen/substr/indexof/charat/codeat/comparison); upper/lower
  fold ASCII + Latin-1 only; slicing inside a surrogate pair
  stops before it.
- `fromjson` error text differs from JS SyntaxError text
  (status/reason class same). PRINT of a function value shows
  `[Function (anonymous)]` / `[Function: name]`, never source.
- Outside users, third-party packages, production trust and
  strong autonomy remain UNKNOWN. Native runtime is
  independence from Node, not yet an ecosystem of users.
