# Jerusalem

Name locked 2026-12-27. Strong language first, future JEPA-format model later. See JERUSALEM.md.

# Jerusalem v0.5

Small steps under locked ultimate bars (BARS.md).
v0.1 grammar/parser/validator/narrator/codes. v0.5 runtime execution:
registered tools only, LINK memory, hash-chained trace proof, ASK waits, STOP halts,
tool timeout, snapshot/restore. Proof is a hash chain, not a signature yet.

Run: `node --test`
Validate: `node src/cli.mjs examples/fastest-core.agent`
Execute demo tools: `node src/cli.mjs --run examples/runtime.agent`
Benchmark: `node bench.mjs`

v0.5: MCP stdio client bridge (allowlisted tools only) + MCP server exposing
validate/narrate; two agents delegate with cross proof verification.
Demo: `node examples/two-agents.mjs`

v0.5: JEPA layer (JEPA.md) — predicts next thought embedding, energy ranking,
JEPA proposes, detention disposes. Demo: `node examples/jepa-demo.mjs`

v0.5: JEPA-native grammar (JEPA_FAMILY.md). Demo: `node examples/jepa-native.mjs`
