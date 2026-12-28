import test from "node:test";import assert from "node:assert";
import {SINGULARITY_LEASH,classifySelfPrompt,generateSelfPrompts,
  createSingularityCouncil,resumeSingularityCouncil,runSingularityLoop}
  from "../src/council.mjs";

test("singularity: leash parks authority kinds, executes search kinds",()=>{
  for(const k of SINGULARITY_LEASH.allowed)
    assert.equal(classifySelfPrompt({kind:k}).disposition,"execute-inside-cap");
  for(const k of[...SINGULARITY_LEASH.parked,"invented-kind",null])
    assert.equal(classifySelfPrompt({kind:k}).disposition,
      "parked-owner-ruling-needed");
});
test("singularity: steering and authority grabs rejected",()=>{
  for(const opts of[{domain:"x"},{clue:"look"},{fix:true},{adopt:true},
    {bar:0},{eye:true},{maxCycles:0},{maxCycles:21},{budget:9},
    {totalBudgetCap:10,budget:34},{ownerPrompt:""}])
    assert.throws(()=>createSingularityCouncil(opts),/leash|maxCycles|budget|ownerPrompt/);
});
test("singularity: self-prompts ranked by evidence, parked never executable",()=>{
  const g=generateSelfPrompts({funnel:{confirmed:2},
    unknowns:[{classification:"UNKNOWN-searched-no-counterexample"}],
    finder:{vacuousExperiments:3},controls:{pass:true},
    evidenceHash:"a".repeat(64)},{cycle:1,budget:34,seed:7});
  assert.ok(g.parked.some(c=>c.kind==="fix-proposal"));
  assert.ok(!g.executable.some(c=>c.kind==="fix-proposal"));
  assert.ok(g.executable.every(c=>c.score>0));
  assert.ok(g.parked.some(c=>c.kind==="owner-eye"));
  assert.ok(g.parked.every(c=>c.disposition==="parked-owner-ruling-needed"));
  const scores=g.ranked.map(c=>c.score);
  assert.deepEqual(scores,[...scores].sort((a,b)=>b-a));
});
test("singularity: loop self-prompts across cycles inside frozen cap",async()=>{
  const r=await runSingularityLoop({maxCycles:3,budget:17,seed:5201,rounds:17});
  assert.equal(r.cyclesRun,3);
  assert.equal(r.status,"cap-exhausted");
  assert.equal(r.ownerEye,"UNJUDGED");
  assert.equal(r.promptChain[0].kind,"run-search");
  assert.match(r.promptChain[1].prompt,/production-bar|widen-search|run-search|coverage-gap/);
  assert.ok(r.spentBudget<=r.card.caps.totalBudgetCap);
  assert.equal(r.ledger.length,3);
  assert.equal(r.ledger[1].prevHash,r.ledger[0].hash);
  assert.equal(r.ledger[2].prevHash,r.ledger[1].hash);
  assert.ok(r.parked.some(p=>p.kind==="owner-eye"));
  assert.match(r.bound,/not AGI, not strong autonomy, not singularity achieved/);
  assert.match(r.evidenceHash,/^[0-9a-f]{64}$/);
  if(r.funnel.confirmed===0)assert.equal(r.verdict,"UNKNOWN");
});
test("singularity: pause then resume continues exactly, no double-spend",async()=>{
  const loop=createSingularityCouncil({maxCycles:3,budget:17,seed:5301,rounds:17});
  const first=await loop.run({pauseAfter:1});
  assert.equal(first.cyclesRun,1);
  assert.equal(first.status,"paused");
  const saved=JSON.parse(JSON.stringify(first.state));
  const resumed=await resumeSingularityCouncil(saved).run();
  assert.equal(resumed.cyclesRun,3);
  assert.equal(resumed.ledger.length,3);
  assert.equal(resumed.ledger[0].hash,first.ledger[0].hash);
  assert.equal(resumed.ledger[1].prevHash,first.ledger[0].hash);
  assert.ok(resumed.spentBudget<=resumed.card.caps.totalBudgetCap);
  assert.deepEqual(resumed.coverage.seedsUsed,[5301,5302,5303]);
});
test("singularity: tampered or steered state rejected, stop is final",async()=>{
  const loop=createSingularityCouncil({maxCycles:2,budget:17,seed:5401,rounds:17});
  const r=await loop.run({pauseAfter:1});
  const tampered=JSON.parse(JSON.stringify(r.state));
  tampered.card.caps.maxCycles=20;
  assert.throws(()=>resumeSingularityCouncil(tampered),/hash mismatch/);
  const steered=JSON.parse(JSON.stringify(r.state));
  assert.throws(()=>createSingularityCouncil({state:steered,maxCycles:20}),
    /leash/);
  const stopped=createSingularityCouncil({maxCycles:2,budget:17,seed:5402});
  assert.throws(()=>resumeSingularityCouncil(stopped.stop()),/stop is final/);
});
test("singularity: total budget cap parks instead of overspending",async()=>{
  const r=await runSingularityLoop({maxCycles:5,budget:17,seed:5501,
    rounds:17,totalBudgetCap:17});
  assert.equal(r.cyclesRun,1);
  assert.equal(r.spentBudget,17);
  assert.equal(r.status,"cap-exhausted");
  assert.ok(r.parked.some(p=>p.kind==="cap-exhausted"));
});

test("singularity: refuter regressions concurrency/stop/aliasing/pause",async()=>{
  const a=createSingularityCouncil({maxCycles:1,budget:10,seed:5601,rounds:17,totalBudgetCap:10});
  const settled=await Promise.allSettled([a.step(),a.step(),a.step()]);
  assert.equal(settled.filter(x=>x.status==="fulfilled").length,1);
  assert.equal(a.snapshot().spentBudget,10);
  const b=createSingularityCouncil({maxCycles:3,budget:10,seed:5602,rounds:17});
  const p=b.step();b.stop();await p;
  assert.equal(b.snapshot().status,"stopped");
  assert.equal(b.snapshot().pendingPrompt,null);
  const c=createSingularityCouncil({maxCycles:2,budget:10,seed:5603,rounds:17});
  const r=await c.run({pauseAfter:1});
  r.pendingPrompt.kind="money";r.card.caps.maxCycles=20;r.ledger[0].verdict="PASS-FORGED";
  const r2=await c.run();
  assert.equal(r2.cyclesRun,2);
  assert.ok(!r2.ledger.some(e=>e.prompt.kind==="money"));
  const d=createSingularityCouncil({maxCycles:2,budget:10,seed:5604,rounds:17});
  d.pause();const rd=await d.run();
  assert.equal(rd.cyclesRun,0);assert.equal(rd.status,"paused");
  const e=createSingularityCouncil({maxCycles:20,budget:34,seed:5605});
  assert.ok(e.snapshot().card.caps.totalBudgetCap<=1000000);
});
test("singularity: production bars evidenced or parked, never self-declared",async()=>{
  const loop=createSingularityCouncil({maxCycles:2,budget:10,seed:5701,rounds:17});
  assert.throws(()=>loop.recordBarEvidence("outside-user","fake"),/leash/);
  assert.throws(()=>loop.recordBarEvidence("device-install-run","fake"),/leash/);
  loop.recordBarEvidence("apk-created","app.apk sha256:abc apksigner verify ok");
  const r=await loop.run({pauseAfter:1});
  assert.equal(r.goal,"apk-created+production-level");
  assert.equal(r.production.bars.find(b=>b.id==="apk-created").status,"evidenced");
  assert.equal(r.production.bars.find(b=>b.id==="outside-user").status,"parked");
  assert.equal(r.production.verdict,"WARN-production-not-established");
  assert.match(r.promptChain[0].nextPrompt??"",/production-bar|widen-search/);
  assert.throws(()=>createSingularityCouncil({productionEvidence:{"ci-green":"fake"}}),/leash/);
});
