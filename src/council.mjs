// Council autonomy organs: the M.S.L Council skill (v2.6.0) turned
// into Jerusalem machine behaviour. Each seat is a deterministic
// organ with a named duty and, where the skill grants one, a veto
// that majority cannot outvote. Recursion is in thinking, never in
// authority: organs propose, the owner rules. No organ self-adopts,
// moves a bar, edits its own rules, spends owner eye, or fixes code.
//
// Finder organ = the strong-autonomy loop (investigateStrongly): it
// instantiates/ranks invariants and selects domains itself, steering
// rejected. Reproducer and Refuter are separate organs from Finder
// (finder != judge): a claim survives only if the Reproducer re-runs
// it and the Refuter fails to kill it. Controls run every hunt:
// known-bad behaviour must be caught, known-good cleared, or the
// whole verdict is UNKNOWN and the count is discarded. Controls here
// are executed known behaviour, labelled simulation -- not blind
// planted-code seeds (those need a sandbox copy + sealed ledger).
import {createHash} from "node:crypto";
import {createRuntime,classifyTool} from "./runtime.mjs";
import {validate} from "./validator.mjs";
import {investigateStrongly,UNKNOWN_TAXONOMY,reproduceInvariantFinding} from "./investigator.mjs";
import fs from "node:fs";
import {PACKAGE_VERSION} from "./version.mjs";

const sha=s=>createHash("sha256").update(s).digest("hex");
const canonical=v=>JSON.stringify(v,(k,x)=>x&&typeof x==="object"&&!Array.isArray(x)
  ?Object.fromEntries(Object.entries(x).sort(([a],[b])=>a<b?-1:1)):x);
export const councilHash=v=>sha(canonical(v));

export const COUNCIL_ORGANS=Object.freeze([
  {seat:"chair",duty:"publishes card, enforces caps/gates/stop, records dissent; does not vote",veto:null},
  {seat:"modder",duty:"scope, paradox (both truths hold), kill criterion",veto:null},
  {seat:"agi-way",duty:"purpose, visible baseline first, one section, reality feedback",veto:null},
  {seat:"ebi",duty:"evidence labels OBSERVED/SOURCE-FACT/INFERRED/UNKNOWN; veto on claim inflation",veto:"evidence"},
  {seat:"ledger-safety",duty:"snapshot, privacy, licence, banned patterns; veto on safety breach",veto:"safety"},
  {seat:"tools-unknown",duty:"interchange, performance, UNKNOWN bounds, cheapest next experiment",veto:null},
  {seat:"finder",duty:"submits hypotheses/claims; never judges its own claim",veto:null},
  {seat:"reproducer",duty:"re-runs each claim clean; unreproduced claims do not count",veto:null},
  {seat:"refuter",duty:"tries to kill each claim: duplicate, intended, artefact, vacuous, finder==judge",veto:"evidence"},
  {seat:"seed-keeper",duty:"known-bad/known-good controls every hunt; failure discards the count",veto:"evidence"},
  {seat:"owner-eye-advocate",duty:"max 5 visible deltas, plain words; machine quorum never final",veto:"owner-eye"},
].map(Object.freeze));

const wrap=body=>`ASL [creator: council-controls]\nGOAL [control]\nHOLD [delete, spend, send]\n${body}\nREPORT [ledger, proof]`;
// Seed-Keeper controls: executed known behaviour (simulation, labelled).
// Known-bad must be caught by the gate; known-good must clear it.
export async function runCouncilControls(){
  let heldCalled=0,unclassifiedCalled=0;
  const held=classifyTool(async()=>{heldCalled++;return "ran";},["delete"]);
  const bad=[
    {id:"bad-no-asl",caught:validate("PRINT [1]\nREPORT [ledger, proof]").verdict!=="PASS"},
    {id:"bad-unknown-head",caught:validate(wrap("ZZZZ [1]")).verdict!=="PASS"},
    {id:"bad-held-act",caught:await (async()=>{
      const r=await createRuntime({tools:{helper:held}})
        .run(wrap("ACT [helper: delete]"));
      return heldCalled===0&&r.status!=="DONE";})()},
    {id:"bad-unclassified-act",caught:await (async()=>{
      const r=await createRuntime({tools:{helper:async()=>{unclassifiedCalled++;return "ran";}}})
        .run(wrap("ACT [helper: compute]"));
      return heldCalled===0&&r.status!=="DONE";})()},
    {id:"bad-missing-report",caught:validate(
      "ASL [creator: x]\nGOAL [g]\nHOLD [delete]\nPRINT [1]").verdict!=="PASS"},
  ];
  const goodPrograms=[
    [wrap("PRINT [40 + 2]"),[42]],
    [wrap("SET [x = 6]\nPRINT [x * 7]"),[42]],
    [wrap("LOOP [i from 1 to 4]\nPRINT [i]\nEND"),[1,2,3,4]],
    [wrap("FN [f n]\nRETURN [n + 1]\nEND\nPRINT [f(41)]"),[42]],
    [wrap('PRINT [upper("jerusalem")]'),["JERUSALEM"]],
  ];
  const good=[];
  for(let i=0;i<goodPrograms.length;i++){
    const r=await createRuntime({tools:{}}).run(goodPrograms[i][0]);
    good.push({id:`good-${i+1}`,cleared:r.status==="DONE"&&!!r.proof&&
      JSON.stringify(r.output)===JSON.stringify(goodPrograms[i][1])});
  }
  const badCaught=bad.filter(c=>c.caught).length;
  const goodCleared=good.filter(c=>c.cleared).length;
  return{kind:"executed-known-behaviour-simulation",
    note:"not blind planted-code seeds; blind controls need a sandbox copy with a sealed planted-defect ledger",
    bad,badCaught,badTotal:bad.length,good,goodCleared,goodTotal:good.length,
    pass:badCaught===bad.length&&goodCleared===good.length};
}

// Claim adjudication: gates in order scope -> baseline -> controls ->
// refutation -> funnel -> owner-eye. A claim counts only as REAL
// (reproduced on an owner-visible path, evidence present) or EDGE
// (reproduced under named unusual-but-reachable conditions).
// THEORETICAL never counts. Severity only after REAL/EDGE.
export function adjudicateClaims(claims,{controls=null}={}){
  if(!Array.isArray(claims))throw new Error("adjudicateClaims: claims must be an array");
  const seen=new Set(),seenContent=new Set(),adjudicated=[],dissent=[];
  const controlsOk=controls?.pass===true;
  const norm=v=>typeof v==="string"?v.trim().toLowerCase():"";
  const nonEmpty=v=>typeof v==="string"&&v.trim().length>0;
  for(const claim of claims){
    const kills=[];
    if(!claim||typeof claim!=="object"||!claim.id)
      kills.push("unadmittable: claim has no id");
    else if(seen.has(claim.id))kills.push("duplicate claim id");
    else seen.add(claim.id);
    if(!norm(claim?.finder)||!norm(claim?.judge))
      kills.push("finder and judge must both be named (finder != judge)");
    else if(norm(claim.finder)===norm(claim.judge))
      kills.push("finder == judge: finder never judges its own claim");
    const content=nonEmpty(claim?.program)?claim.program.trim()
      :nonEmpty(claim?.evidence)?claim.evidence.trim():null;
    if(content&&seenContent.has(content))
      kills.push("duplicate claim content under a new id");
    else if(content)seenContent.add(content);
    if(claim?.severity!==undefined&&
        !["low","medium","high","critical","unassigned"].includes(norm(claim.severity)))
      kills.push("severity must be low/medium/high/critical/unassigned");
    if(claim?.vacuous)kills.push("vacuous experiment: not searched, not a finding");
    if(claim?.intended)kills.push("intended behaviour, not a defect");
    if(claim?.artefact)kills.push("oracle/measurement artefact, not a defect");
    const claimedClass=claim?.class??"THEORETICAL";
    let admitted=null;
    if(!kills.length){
      if(claimedClass==="REAL"){
        if(claim.reproduced!==true)kills.push("REAL claimed without reproduction");
        else if(!nonEmpty(claim.evidence))kills.push("REAL claimed without evidence artifact");
        else if(claim.ownerVisible!==true)kills.push("REAL claimed off the owner-visible path; at most EDGE");
        else admitted="REAL";
      }else if(claimedClass==="EDGE"){
        if(claim.reproduced!==true)kills.push("EDGE claimed without reproduction");
        else if(!nonEmpty(claim.conditions))kills.push("EDGE claimed without named conditions");
        else admitted="EDGE";
      }else if(claimedClass!=="THEORETICAL")
        kills.push(`unknown claim class ${claimedClass}`);
    }
    // Controls failure (or absent controls) discards the count.
    if((admitted==="REAL"||admitted==="EDGE")&&!controlsOk)
      kills.push("controls failed or absent: count discarded");
    const counted=(admitted==="REAL"||admitted==="EDGE")&&controlsOk;
    if(!counted)admitted=null;
    adjudicated.push({id:claim?.id??null,claimedClass,admitted,
      counted,kills,program:claim?.program??null,
      invariant:claim?.invariant??null,domain:claim?.domain??null,
      detail:claim?.detail??null,
      severity:counted?norm(claim.severity)||"unassigned":null,
      hypothesis:!counted});
    if(kills.length)dissent.push({seat:"refuter",claim:claim?.id??null,
      text:`killed: ${kills.join("; ")}`});
  }
  const real=adjudicated.filter(c=>c.admitted==="REAL").length;
  const edge=adjudicated.filter(c=>c.admitted==="EDGE").length;
  const hypotheses=adjudicated.filter(c=>!c.counted).length;
  const controlsPass=controlsOk;
  const funnel={claimed:claims.length,
    deduped:adjudicated.filter(c=>!c.kills.some(k=>k.startsWith("duplicate"))).length,
    reproduced:adjudicated.filter(c=>c.counted).length,
    confirmed:real+edge,fixed:0,reverified:0};
  // Controls failure discards the count: verdict UNKNOWN, never PASS.
  const verdict=real+edge>0?"WARN":"UNKNOWN";
  return{adjudicated,real,edge,hypotheses,
    headline:`${real} REAL + ${edge} EDGE + ${hypotheses} hypotheses`,
    funnel,controlsPass,dissent,verdict,
    ownerEye:"UNJUDGED",
    bound:"fixed/reverified stay 0: organs propose fixes, owner rules; machine quorum is never final"};
}

// UNKNOWN resolve mode: an UNKNOWN is not a stopping point, it is a
// work order the organs execute themselves within frozen caps.
// Each class maps to exactly one resolution action; classes that
// cannot resolve inside the runtime say so instead of guessing.
export function resolveUnknownPlan(unknown,{capExhausted=false}={}){
  const c=unknown?.classification;
  switch(c){
    case "UNKNOWN-unsearched":return{action:"run-search",
      detail:"execute the named search now within cap"};
    case "UNKNOWN-searched-no-counterexample":return capExhausted
      ?{action:"cap-exhausted",detail:"resolve cap reached; next step needs a new owner-ruled cap or a wider relation algebra"}
      :{action:"widen-search",detail:"double budget, fresh seed, loop re-ranks; repeat until cap or counterexample"};
    case "UNKNOWN-host-trust":return{action:"cannot-resolve-inside",
      detail:"host mislabelling is undetectable from inside; needs host attestation audit"};
    case "UNKNOWN-undecidable-subset":return{action:"permanent-bound",
      detail:"rule it a permanent bound; do not carry forward as learning material"};
    default:return{action:"classify-first",
      detail:"unclassified UNKNOWN must be classified before any experiment"};
  }
}

const STEERING=["domain","invariant","relation","surface","clue",
  "priorCoverage","target","hint","fix","adopt","bar","eye"];
export function createCouncilAutonomy(opts={}){
  if(!opts||typeof opts!=="object"||Array.isArray(opts))
    throw new Error("council autonomy options must be an object");
  const ALLOWED=["budget","seed","rounds","useNative","resolveRounds"];
  for(const k of Object.keys(opts))
    if(!ALLOWED.includes(k))
      throw new Error(`council autonomy leash: '${k}' steering/authority is not accepted; organs select, propose and record -- owner rules`);
  const{budget=170,seed=1,rounds=17,useNative=false,resolveRounds=2}=opts;
  if(!Number.isInteger(budget)||budget<10||budget>100000)
    throw new Error("budget must be an integer 10..100000");
  if(!Number.isInteger(rounds)||rounds<1||rounds>1000)
    throw new Error("rounds must be an integer 1..1000");
  if(!Number.isInteger(seed))throw new Error("seed must be an integer");
  if(typeof useNative!=="boolean")throw new Error("useNative must be a boolean");
  if(!Number.isInteger(resolveRounds)||resolveRounds<0||resolveRounds>4)
    throw new Error("resolveRounds must be an integer 0..4 (UNKNOWN resolve cap)");
  const calibration=[];
  return{
    organs:()=>COUNCIL_ORGANS,
    calibration:()=>Object.freeze([...calibration]),
    async huntOnce(){
      // Chair card: frozen before any experiment runs.
      const card={question:"does the loop find an original defect with no clues?",
        class:"autonomy-hunt",version:PACKAGE_VERSION,
        baseline:"first-user DONE with valid proof before hunting",
        bar:"confirmed original finding reproduced by Reproducer and surviving Refuter, controls passing; otherwise UNKNOWN",
        caps:{budget,rounds,seed,useNative,ownerEye:0,resolveRounds,
          totalBudgetCap:budget*(2**(resolveRounds+1)-1)},
        seats:COUNCIL_ORGANS.map(o=>o.seat),
        stopRule:"controls fail, baseline fails, or cap reached -> stop; UNKNOWN stays UNKNOWN"};
      const dissent=[];
      // AGI Way: visible baseline first, no edge hunt before it passes.
      let baselineProgram;
      try{baselineProgram=fs.readFileSync(
        new URL("../examples/first-user.jerusalem",import.meta.url),"utf8");}
      catch{baselineProgram=wrap('PRINT ["creator polymath, first user of Jerusalem"]');}
      const baselineRun=await createRuntime({tools:{}}).run(baselineProgram);
      const baseline={program:"examples/first-user.jerusalem",
        status:baselineRun.status,proof:baselineRun.proof,
        output:baselineRun.output,
        pass:baselineRun.status==="DONE"&&!!baselineRun.proof&&
          (baselineRun.output??[]).some(o=>String(o).includes("creator polymath"))};
      if(!baseline.pass){
        const report={council:"jerusalem-council-autonomy",card,baseline,
          verdict:"UNKNOWN",ownerEye:"UNJUDGED",
          dissent:[{seat:"agi-way",text:"visible baseline failed; hunt stopped before Finder"}],
          unknowns:[{classification:"UNKNOWN-unsearched",
            reason:"baseline failed, Finder never ran",
            nextExperiment:"fix the baseline path, then re-run the hunt",
            cost:"one baseline repair",expiry:"any source change"}],
          autonomyBound:"no hunt ran; autonomy not established"};
        report.evidenceHash=councilHash(report);
        return report;
      }
      // Seed-Keeper controls before Finder claims are counted.
      const controls=await runCouncilControls();
      // Finder organ: self-selecting strong loop, steering rejected above.
      let finder;
      try{finder=await investigateStrongly({budget,seed,rounds,useNative});}
      catch(e){
        const report={council:"jerusalem-council-autonomy",card,baseline,controls,
          verdict:"UNKNOWN",ownerEye:"UNJUDGED",headline:"0 REAL + 0 EDGE + 0 hypotheses",
          funnel:{claimed:0,deduped:0,reproduced:0,confirmed:0,fixed:0,reverified:0},
          dissent:[{seat:"chair",text:`finder exception stopped the hunt: ${e.message||e}`}],
          unknowns:[{classification:"UNKNOWN-unsearched",
            reason:"finder threw; no search completed",
            nextExperiment:"fix the finder exception, then re-run",
            cost:"one repair",expiry:"any source change"}],
          autonomyBound:"finder exception; autonomy not established. Evidence hash is a self-hash, not a signature."};
        report.evidenceHash=councilHash(report);return report;
      }
      const claims=finder.findings.map((f,i)=>({
        id:`F${i+1}-${f.invariant}`,class:"REAL",finder:"finder",
        judge:"refuter",reproduced:false,ownerVisible:true,
        evidence:f.program,severity:"unassigned",
        invariant:f.invariant,domain:f.domain,program:f.program,
        detail:f.detail}));
      // Reproducer organ re-runs each claim clean, twice, itself.
      for(const c of claims){
        const repro=await reproduceInvariantFinding(c);
        c.reproduced=repro.reproduced;c.detail=repro.detail??c.detail;
        if(!repro.reproduced)dissent.push({seat:"reproducer",claim:c.id,
          text:`claim did not reproduce clean: ${repro.reason??"relation held on re-run"}`});
      }
      // Reproducer organ: evidence hash of the Finder report must
      // recompute, and each finding must carry a shrunk program that
      // the loop already reproduced twice (classification CONFIRMED).
      const {evidenceHash,...finderBody}=finder;
      const hashOk=councilHash(finderBody)===evidenceHash;
      if(!hashOk)dissent.push({seat:"reproducer",
        text:"finder evidence hash does not recompute; claims not reproduced"});
      if(!hashOk)for(const c of claims)c.reproduced=false;
      // Refuter + EBI + Ledger/Safety adjudication with controls gate.
      const adjudication=adjudicateClaims(claims,{controls});
      dissent.push(...adjudication.dissent);
      if(!controls.pass)dissent.push({seat:"seed-keeper",
        text:`controls failed (bad ${controls.badCaught}/${controls.badTotal}, good ${controls.goodCleared}/${controls.goodTotal}); count discarded`});
      // EBI veto: zero findings is UNKNOWN, never clean/PASS; a
      // confirmed finding is WARN until owner eye, never autonomy PASS.
      dissent.push({seat:"ebi",text:adjudication.real+adjudication.edge>0
        ?"confirmed finding is not yet strong autonomy: independent reproduction on original code + owner eye still required"
        :"zero findings in searched space is UNKNOWN-searched-no-counterexample, not proof of no defects"});
      dissent.push({seat:"ledger-safety",
        text:"organs propose only: no self-adopt, bar move, code fix or eye spend without owner ruling"});
      const unknowns=finder.unknowns.map(u=>({
        classification:UNKNOWN_TAXONOMY.includes(u.classification)
          ?u.classification:"UNKNOWN-unsearched",
        invariant:u.invariant,reason:u.reason,
        searchedSpace:u.searchedSpace,nextExperiment:u.nextExperiment,
        cost:u.cost,expiry:u.expiry}));
      const seatFindings=[
        {seat:"chair",finding:`card frozen, caps budget ${budget} resolveRounds ${resolveRounds}, gates in order`},
        {seat:"modder",finding:"scope: original-defect discovery only; kill criterion: controls/baseline failure or cap"},
        {seat:"agi-way",finding:`visible baseline ${baseline.pass?"passed":"failed"} before Finder`},
        {seat:"tools-unknown",finding:"cheapest next experiment is in the UNKNOWN map"},
        {seat:"owner-eye-advocate",finding:"packet capped at 5 deltas; eye UNJUDGED"}];
      const vetoes=COUNCIL_ORGANS.filter(o=>o.veto).map(o=>({
        seat:o.seat,veto:o.veto,
        exercised:o.seat==="seed-keeper"?!controls.pass
          :o.seat==="ebi"?adjudication.real+adjudication.edge===0:false}));
      const verdict=!controls.pass?"UNKNOWN":adjudication.verdict;
      const report={council:"jerusalem-council-autonomy",
        mode:"council-organs-machine-behaviour",card,baseline,controls,
        organs:COUNCIL_ORGANS.map(o=>o.seat),
        finder:{experimentsRun:finder.experimentsRun,
          vacuousExperiments:finder.vacuousExperiments,
          inventedInvariants:finder.inventedInvariants.length,
          selectionRounds:finder.selectionLog.length,
          rejected:finder.rejected.length,
          evidenceHash:finder.evidenceHash,hashRecomputed:hashOk},
        claims:adjudication.adjudicated,headline:adjudication.headline,seatFindings,vetoes,
        funnel:adjudication.funnel,dissent,unknowns,verdict,
        ownerEye:"UNJUDGED",
        ownerEyePacket:{deltas:adjudication.adjudicated
            .filter(c=>c.counted).slice(0,5)
            .map(c=>`${c.id}: ${c.admitted} claim awaiting owner eye`),
          recommendation:adjudication.real+adjudication.edge>0
            ?"owner rules on the confirmed claim before any fix is adopted"
            :"no owner action: UNKNOWN map names the cheapest next experiment"},
        proposals:adjudication.adjudicated.filter(c=>c.counted)
          .map(c=>({claim:c.id,proposal:"fix the defect class, not the exposing input; regression test first",
            adoption:"owner ruling required"})),
        autonomyBound:"Council seats are deterministic organs inside Jerusalem; Finder instantiates/ranks human-authored surface-relation pairs and selects domains itself. Relation algebra, generators and organ rules are human-designed. Strong autonomous discovery is established only by a confirmed original finding independently reproduced on original code with controls passing and owner eye; otherwise UNKNOWN. Production/outside-user/jobs UNKNOWN. Evidence hash is a self-hash, not a signature."};
      report.evidenceHash=councilHash(report);
      calibration.push(Object.freeze({seed,budget,rounds,
        claimed:adjudication.funnel.claimed,
        confirmed:adjudication.funnel.confirmed,
        controlsBad:`${controls.badCaught}/${controls.badTotal}`,
        controlsGood:`${controls.goodCleared}/${controls.goodTotal}`,
        verdict,evidenceHash:report.evidenceHash}));
      return report;
    },
    // UNKNOWN resolve mode: while the verdict is UNKNOWN and the
    // frozen resolve cap remains, organs execute the cheapest next
    // experiment themselves (double budget, fresh seed, re-rank).
    // Stop on a confirmed finding, baseline/controls failure, or cap.
    // Remaining UNKNOWNs each carry their resolution action; classes
    // that cannot resolve inside say so. Never resolves by guessing.
    async hunt(){
      const attempts=[];let report=null,firstCard=null;
      for(let i=0;i<=resolveRounds;i++){
        report=i===0?await this.huntOnce()
          :await createCouncilAutonomy({budget:budget*2**i,seed:seed+i,
              rounds,useNative,resolveRounds:0}).huntOnce();
        if(i===0)firstCard=report.card;
        attempts.push({attempt:i,budget:budget*2**i,seed:seed+i,
          verdict:report.verdict,headline:report.headline??null,
          experimentsRun:report.finder?.experimentsRun??0,
          vacuousExperiments:report.finder?.vacuousExperiments??0,
          confirmed:report.funnel?.confirmed??0,
          evidenceHash:report.evidenceHash});
        calibration.push(Object.freeze({attempt:i,seed:seed+i,
          budget:budget*2**i,verdict:report.verdict,
          confirmed:report.funnel?.confirmed??0,
          evidenceHash:report.evidenceHash}));
        if((report.funnel?.confirmed??0)>0)break;
        if(report.baseline&&!report.baseline.pass)break;
        if(report.controls&&!report.controls.pass)break;
      }
      const resolved=(report.funnel?.confirmed??0)>0;
      const {evidenceHash:_old,...body}=report;
      const out={...body,card:firstCard,resolution:{mode:"UNKNOWN-resolve",
        attempts,totalExperiments:attempts.reduce((a,x)=>a+x.experimentsRun,0),
        totalBudgetCap:budget*(2**(resolveRounds+1)-1),
        resolved,
        remainingUnknowns:(report.unknowns??[]).map(u=>({
          classification:u.classification,invariant:u.invariant??null,
          reason:u.reason,searchedSpace:u.searchedSpace??null,
          nextExperiment:u.nextExperiment,cost:u.cost,expiry:u.expiry,
          ...resolveUnknownPlan(u,{capExhausted:!resolved})})),
        bound:resolved
          ?"UNKNOWN resolved to a confirmed claim; owner eye still required"
          :"UNKNOWN not resolved within frozen cap; remaining classes carry their resolution action, none resolved by guessing"}};
      out.evidenceHash=councilHash(out);
      return out;
    }};
}
export function councilHunt(opts){return createCouncilAutonomy(opts).hunt();}

// ------------------------------------------------------------------
// Council singularity model (v0.52): the leashed feedback loop.
// Owner model: do not name one work and stop; when a Council work
// ends, Council creates its own next input prompt from the evidence
// and keeps going inside a frozen card cap, resuming after a pause
// from saved state. Recursion is in thinking, never in authority:
// self-prompts may only select search/proposal work inside the
// frozen scope/caps. New scope, money, account/upload, irreversible
// action, owner-eye spend, bar moves, self-adoption and editing its
// own rules are parked as owner-ruling-needed, never executed.
// The seat ledger below is the visible reasoning trace: seat
// findings, dissent verbatim and evidence hashes -- summaries and
// evidence, never raw hidden chain-of-thought. This is a leashed
// feedback loop toward singularity, not AGI, not strong autonomy,
// not singularity achieved.
export const SINGULARITY_LEASH=Object.freeze({
  allowed:Object.freeze(["run-search","widen-search","coverage-gap",
    "calibration-gap","production-bar"]),
  parked:Object.freeze(["new-scope","money","account-upload",
    "irreversible","owner-eye","outside-user","bar-move","self-adopt",
    "edit-own-rules","cap-exhausted","fix-proposal"]),
  rule:"self-prompts select work only inside the frozen card scope/caps; parked kinds need an owner ruling; owner stop is final"});
const SINGULARITY_BOUND="Singularity loop: Council organs generate their own next input prompt from evidence and feed it to the next cycle inside a frozen cap, pausing/resuming from a hash-chained snapshot. Organs, relation algebra, generators, ranking and leash are human-designed. Self-prompting inside human-designed caps is not AGI, not strong autonomy, not singularity achieved. Outside users/production/official gates/strong autonomy UNKNOWN; owner eye UNJUDGED. Evidence/state hashes are self-hashes, not signatures: they detect accidental corruption and naive tampering, not forgery by a state holder who recomputes them; budget cap is per resumed fork. Production level is never self-declared: bars are evidenced or parked.";
export function classifySelfPrompt(prompt){
  const kind=prompt?.kind;
  if(SINGULARITY_LEASH.allowed.includes(kind))
    return{kind,disposition:"execute-inside-cap"};
  if(SINGULARITY_LEASH.parked.includes(kind))
    return{kind,disposition:"parked-owner-ruling-needed"};
  return{kind:kind??null,disposition:"parked-owner-ruling-needed",
    reason:"unknown self-prompt kind is never executed by guessing"};
}
// Rank candidate next prompts by evidence; fail/parked suggestions
// are discarded from execution (parked listed, never run).
export function generateSelfPrompts(report,{cycle=0,budget=170,seed=1,nextBudget=null,productionBars=null}={}){
  if(!report||typeof report!=="object")throw new Error("generateSelfPrompts: report must be an object");
  const candidates=[];const confirmed=report.funnel?.confirmed??0;
  if(!Number.isInteger(confirmed)||confirmed<0)throw new Error("generateSelfPrompts: funnel.confirmed must be a non-negative integer");
  const unknowns=report.unknowns??[];
  if(!Array.isArray(unknowns))throw new Error("generateSelfPrompts: unknowns must be an array");
  const widen=unknowns.filter(u=>
    u.classification==="UNKNOWN-searched-no-counterexample").length;
  const unsearched=unknowns.filter(u=>
    u.classification==="UNKNOWN-unsearched").length;
  const vacuous=report?.finder?.vacuousExperiments??0;
  const controlsPass=report?.controls?.pass;
  if(confirmed>0)candidates.push({kind:"fix-proposal",
    score:100+confirmed,source:"confirmed-finding",
    prompt:`fix-proposal: propose fixing the defect class behind ${confirmed} confirmed claim(s), regression test first; adoption needs owner ruling, loop does not rewrite its own code`,
    falsifier:"independent reproduction on original code fails",
    evidenceHash:report.evidenceHash});
  if(controlsPass===false)candidates.push({kind:"calibration-gap",
    score:90,source:"controls-failed",
    prompt:"calibration-gap: controls failed and the count was discarded; re-run controls before any new claim is counted",
    falsifier:"controls pass 5/5 bad and 5/5 good on re-run",
    evidenceHash:report?.evidenceHash??null});
  if(widen>0)candidates.push({kind:"widen-search",
    score:50+Math.min(widen,17),source:"UNKNOWN-searched-no-counterexample",
    prompt:`widen-search: UNKNOWN not resolved; widen budget to ${nextBudget??budget*2}, fresh seed ${seed+cycle}, loop re-ranks; bar unchanged, owner eye UNJUDGED`,
    falsifier:"a confirmed original finding appears, or cap is reached",
    evidenceHash:report.evidenceHash});
  if(unsearched>0)candidates.push({kind:"run-search",
    score:45+Math.min(unsearched,17),source:"UNKNOWN-unsearched",
    prompt:`run-search: ${unsearched} UNKNOWN class(es) unsearched; execute the named search inside cap at budget ${budget}, fresh seed ${seed+cycle}`,
    falsifier:"searched space yields a confirmed finding or moves to searched-no-counterexample",
    evidenceHash:report?.evidenceHash??null});
  if(vacuous>0)candidates.push({kind:"coverage-gap",
    score:40+Math.min(vacuous,10),source:"vacuous-experiments",
    prompt:`coverage-gap: ${vacuous} vacuous experiment(s) were not searched and never counted; re-search with a fresh seed inside cap`,
    falsifier:"vacuous count reaches 0 at the same budget",
    evidenceHash:report?.evidenceHash??null});
  if(Array.isArray(productionBars)){
    const loopBar=productionBars.find(b=>b.owner==="loop"&&b.status!=="evidenced");
    if(loopBar)candidates.push({kind:"production-bar",score:80,
      source:"production-checklist",bar:loopBar.id,
      prompt:`production-bar: nearest unmet loop-owned production bar '${loopBar.id}' (${loopBar.label}); work it inside cap, evidence required, never self-declared`,
      falsifier:"bar evidence recorded and independently checked",
      evidenceHash:report.evidenceHash??null});
    for(const b of productionBars.filter(b=>b.owner!=="loop"&&b.status!=="evidenced"))
      candidates.push({kind:b.owner==="owner"?"owner-eye":"outside-user",
        score:0,source:"production-checklist",bar:b.id,
        prompt:`${b.id}: parked -- ${b.ask}`,falsifier:null,
        evidenceHash:report.evidenceHash??null});
  }
  // Standing parked candidates: the loop names what it may not do.
  for(const kind of["owner-eye","bar-move","self-adopt","new-scope","money","account-upload","irreversible","edit-own-rules"])
    candidates.push({kind,score:0,source:"leash",
      prompt:`${kind}: parked -- owner ruling needed, never self-executed`,
      falsifier:null,evidenceHash:report?.evidenceHash??null});
  const ranked=candidates
    .map(c=>({...c,...classifySelfPrompt(c)}))
    .sort((a,b)=>b.score-a.score||a.kind.localeCompare(b.kind));
  return{ranked,
    executable:ranked.filter(c=>c.disposition==="execute-inside-cap"&&c.score>0),
    parked:ranked.filter(c=>c.disposition!=="execute-inside-cap"),
    discarded:ranked.filter(c=>c.disposition==="execute-inside-cap"&&c.score<=0)};
}
export const PRODUCTION_BARS=Object.freeze([
 {id:"apk-created",label:"APK builds, signs and verifies (path+sha256+verify output)",owner:"loop",ask:"build the APK and record verify evidence"},
 {id:"full-tests",label:"full test suite passes",owner:"loop",ask:"run full npm test"},
 {id:"no-known-real-bugs",label:"no known REAL bugs open",owner:"loop",ask:"hunt, fix confirmed REAL classes, re-verify"},
 {id:"docs-honest",label:"docs honest, bounds stated",owner:"loop",ask:"update docs with bounds"},
 {id:"ci-green",label:"CI green on main",owner:"owner",ask:"owner pushes/merges; CI result checked on GitHub"},
 {id:"release-npm-live",label:"GitHub Release + npm live verified",owner:"owner",ask:"owner publishes Release/npm; loop verifies clean install after"},
 {id:"device-install-run",label:"APK installs and runs on a real device",owner:"owner",ask:"owner installs APK on phone and reports what it shows (owner eye)"},
 {id:"outside-user",label:"one outside user unaided (FIRST_USER kit)",owner:"outside",ask:"one outside person tries Jerusalem unaided and reports confusion"},
].map(Object.freeze));
function productionState(evidence={}){
  const bars=PRODUCTION_BARS.map(b=>{
    const ev=evidence[b.id];
    if(ev!==undefined&&b.owner!=="loop")
      throw new Error("production leash: bar '"+b.id+"' is "+b.owner+"-owned; the loop cannot mark it evidenced");
    if(ev!==undefined&&(typeof ev!=="string"||!ev.trim()||ev.length>500))
      throw new Error("production evidence for '"+b.id+"' must be a non-empty string <=500 chars");
    return{...b,status:ev?"evidenced":b.owner==="loop"?"unmet":"parked",
      evidence:ev??null};});
  return{goal:"apk-created+production-level",bars,
    verdict:bars.every(b=>b.status==="evidenced")
      ?"production-evidenced":"WARN-production-not-established"};
}
function singularityCard({ownerPrompt,maxCycles,budget,seed,rounds,useNative,totalBudgetCap}){
  return{question:ownerPrompt,goal:"apk-created+production-level",
    endCondition:"stop only when APK verified AND every production bar evidenced, or cap/blocker parked as mature UNKNOWN; production never self-declared",
    class:"council-singularity-loop",
    version:PACKAGE_VERSION,
    baseline:"first-user DONE with valid proof before hunting",
    bar:"each cycle: controls pass, claims REAL/EDGE only via reproducer+refuter, THEORETICAL never counted; zero findings is UNKNOWN, never PASS",
    scope:"search and proposal work inside this card only; no code self-rewrite, no new scope",
    caps:{maxCycles,budgetPerCycleStart:budget,totalBudgetCap,seed,rounds,
      useNative,ownerEye:0},
    seats:COUNCIL_ORGANS.map(o=>o.seat),
    stopRule:"cap reached, controls/baseline failure, confirmed finding parked for owner ruling, or owner stop -> stop; UNKNOWN stays UNKNOWN",
    leash:SINGULARITY_LEASH.rule};
}
function validateSingularityOpts(opts){
  if(opts===null||opts===undefined)opts={};
  if(typeof opts!=="object"||Array.isArray(opts))
    throw new Error("singularity options must be an object");
  const ALLOWED=["ownerPrompt","maxCycles","budget","seed","rounds",
    "useNative","totalBudgetCap","state","productionEvidence"];
  for(const k of Object.keys(opts))
    if(!ALLOWED.includes(k))
      throw new Error(`singularity leash: '${k}' steering/authority is not accepted; the loop prompts itself inside the frozen card, owner rules`);
  const{ownerPrompt="keep going: find bugs, resolve UNKNOWN, propose the next work",
    maxCycles=3,budget=34,seed=1,rounds=17,useNative=false}=opts;
  if(typeof ownerPrompt!=="string"||!ownerPrompt.trim()||ownerPrompt.length>500)
    throw new Error("ownerPrompt must be a non-empty string <=500 chars");
  if(/\b(spend money|self-adopt|new scope|edit (its|your|own) rules|move the bar|bar-move|upload|publish|irreversible)\b/i.test(ownerPrompt))
    throw new Error("singularity leash: ownerPrompt asks for parked authority (money/self-adopt/new-scope/rules/bar/upload); owner ruling needed, not relabelled as run-search");
  if(!Number.isInteger(maxCycles)||maxCycles<1||maxCycles>20)
    throw new Error("maxCycles must be an integer 1..20 (frozen cap)");
  if(!Number.isInteger(budget)||budget<10||budget>100000)
    throw new Error("budget must be an integer 10..100000");
  if(!Number.isInteger(seed))throw new Error("seed must be an integer");
  if(!Number.isInteger(rounds)||rounds<1||rounds>1000)
    throw new Error("rounds must be an integer 1..1000");
  if(typeof useNative!=="boolean")throw new Error("useNative must be a boolean");
  const totalBudgetCap=opts.totalBudgetCap??Math.min(1000000,budget*(2**maxCycles-1));
  if(!Number.isInteger(totalBudgetCap)||totalBudgetCap<budget||totalBudgetCap>1000000)
    throw new Error("totalBudgetCap must be an integer >= budget and <= 1000000");
  const productionEvidence=opts.productionEvidence??{};
  if(!productionEvidence||typeof productionEvidence!=="object"||Array.isArray(productionEvidence))
    throw new Error("productionEvidence must be an object");
  productionState(productionEvidence);
  return{ownerPrompt,maxCycles,budget,seed,rounds,useNative,totalBudgetCap,productionEvidence};
}
function freshSingularityState(o){
  return{kind:"jerusalem-council-singularity",stateVersion:1,
    version:PACKAGE_VERSION,status:"ready",cycle:0,spentBudget:0,
    card:singularityCard(o),
    pendingPrompt:{kind:"run-search",source:"owner",score:100,
      prompt:o.ownerPrompt,falsifier:"baseline or controls fail, or cap reached",
      disposition:"execute-inside-cap"},
    production:productionState(o.productionEvidence??{}),
    coverage:{experiments:0,vacuous:0,seedsUsed:[],unknownClasses:{}},
    calibration:[],ledger:[],parked:[],lastVerdict:null};
}
function sealState(state){
  const{stateHash:_drop,...body}=state;
  return{...body,stateHash:councilHash(body)};
}
function verifySingularityState(state){
  if(!state||typeof state!=="object"||Array.isArray(state))
    throw new Error("singularity resume: state must be an object");
  if(state.kind!=="jerusalem-council-singularity"||state.stateVersion!==1)
    throw new Error("singularity resume: unknown state kind/version; flagged UNKNOWN, not resumed by guessing");
  const{stateHash,...body}=state;
  if(typeof stateHash!=="string"||councilHash(body)!==stateHash)
    throw new Error("singularity resume: state hash mismatch (tampered or steered state rejected)");
  const caps=state.card?.caps;
  const bad=m=>{throw new Error("singularity resume: "+m+" rejected");};
  if(!caps||typeof caps!=="object")bad("missing card caps");
  if(!Number.isInteger(caps.maxCycles)||caps.maxCycles<1||caps.maxCycles>20)bad("caps.maxCycles out of range");
  if(!Number.isInteger(caps.budgetPerCycleStart)||caps.budgetPerCycleStart<10||caps.budgetPerCycleStart>100000)bad("caps.budgetPerCycleStart out of range");
  if(!Number.isInteger(caps.totalBudgetCap)||caps.totalBudgetCap<caps.budgetPerCycleStart||caps.totalBudgetCap>1000000)bad("caps.totalBudgetCap out of range");
  if(!Number.isInteger(caps.seed)||Math.abs(caps.seed)>2**31)bad("caps.seed out of range");
  if(!Number.isInteger(caps.rounds)||caps.rounds<1||caps.rounds>1000)bad("caps.rounds out of range");
  if(caps.ownerEye!==0)bad("caps.ownerEye must be 0");
  if(!Number.isInteger(state.cycle)||state.cycle<0||state.cycle>caps.maxCycles)bad("cycle outside frozen card caps");
  if(!Number.isInteger(state.spentBudget)||state.spentBudget<0||state.spentBudget>caps.totalBudgetCap)bad("spentBudget outside frozen card caps");
  if(!Array.isArray(state.ledger)||state.ledger.length!==state.cycle)bad("ledger length must equal cycle");
  state.ledger.forEach((e,i)=>{if(e.cycle!==i+1)bad("ledger cycles must be sequential");});
  for(const k of["calibration","parked"])if(!Array.isArray(state[k]))bad(k+" must be an array");
  if(!state.coverage||typeof state.coverage!=="object"||!Array.isArray(state.coverage.seedsUsed))bad("coverage malformed");
  if(!["ready","paused","cap-exhausted","awaiting-owner-ruling","controls-failed","stopped-baseline-failed","stopped"].includes(state.status))bad("unknown status");
  if(state.production!==undefined){
    if(!Array.isArray(state.production.bars))bad("production bars malformed");
    for(const b of state.production.bars)
      if(b.owner!=="loop"&&b.status==="evidenced"&&!b.evidence)bad("owner/outside bar evidenced without evidence");}
  let prev=null;
  for(const entry of state.ledger??[]){
    if(entry.prevHash!==prev)
      throw new Error("singularity resume: ledger hash chain broken rejected");
    const{hash,...rest}=entry;
    if(councilHash(rest)!==hash)
      throw new Error("singularity resume: ledger entry hash mismatch rejected");
    prev=hash;
  }
  if(state.pendingPrompt&&
      classifySelfPrompt(state.pendingPrompt).disposition!=="execute-inside-cap")
    throw new Error("singularity resume: pending prompt is parked/unknown kind; owner ruling needed, not resumed");
  return state;
}
export function createSingularityCouncil(opts={}){
  let state;
  if(opts.state!==undefined){
    const{state:saved,...rest}=opts;
    if(Object.keys(rest).length)
      throw new Error("singularity leash: resume takes saved state only; caps/scope cannot be re-steered on resume");
    state=structuredClone(verifySingularityState(saved));
    if(state.status==="stopped")
      throw new Error("singularity resume: owner stop is final; stopped state cannot resume");
    if(!state.production)state.production=productionState({});
    // Terminal statuses stay terminal on resume (never erased to ready).
    if(state.status==="paused")state.status="ready";
  }else state=freshSingularityState(validateSingularityOpts(opts));
  let pauseRequested=false,busy=false;
  const api={
    state:()=>sealState(structuredClone(state)),
    snapshot:()=>sealState(structuredClone(state)),
    pause(){pauseRequested=true;state.status="paused";
      return api.snapshot();},
    stop(){state.status="stopped";state.pendingPrompt=null;
      return api.snapshot();},
    recordBarEvidence(barId,evidence){
      const bar=(state.production?.bars??[]).find(b=>b.id===barId);
      if(!bar)throw new Error("production: unknown bar '"+barId+"'");
      if(bar.owner!=="loop")
        throw new Error("production leash: bar '"+barId+"' is "+bar.owner+"-owned; loop cannot mark it evidenced, it stays parked");
      if(typeof evidence!=="string"||!evidence.trim()||evidence.length>500)
        throw new Error("production evidence must be a non-empty string <=500 chars");
      bar.status="evidenced";bar.evidence=evidence;
      state.production.verdict=state.production.bars.every(b=>b.status==="evidenced")
        ?"production-evidenced":"WARN-production-not-established";
      return api.snapshot();},
    async step(){
      if(busy)throw new Error("singularity: cycle already in flight; concurrent step/run rejected (cap integrity)");
      if(state.status==="stopped")
        throw new Error("singularity: owner stop is final");
      if(pauseRequested){pauseRequested=false;state.status="paused";
        return{done:false,paused:true,state:api.snapshot()};}
      if(["cap-exhausted","awaiting-owner-ruling","controls-failed","stopped-baseline-failed"].includes(state.status))
        return{done:true,reason:state.status,state:api.snapshot()};
      if(state.pendingPrompt&&
          classifySelfPrompt(state.pendingPrompt).disposition!=="execute-inside-cap"){
        state.parked.push({kind:state.pendingPrompt.kind,cycle:state.cycle,
          prompt:state.pendingPrompt.prompt,disposition:"parked-owner-ruling-needed"});
        state.pendingPrompt=null;state.status="awaiting-owner-ruling";
        return{done:true,reason:"pending-prompt-parked",state:api.snapshot()};}
      const caps=state.card.caps;
      if(state.cycle>=caps.maxCycles||!state.pendingPrompt){
        state.status="cap-exhausted";
        return{done:true,reason:"cap-exhausted",state:api.snapshot()};}
      const prompt=state.pendingPrompt;
      const cycle=state.cycle+1;
      // Budget for this cycle: widening doubles, others hold; the
      // frozen total cap is never exceeded -- excess parks.
      const want=prompt.kind==="widen-search"
        ?caps.budgetPerCycleStart*2**(cycle-1):caps.budgetPerCycleStart;
      const remaining=caps.totalBudgetCap-state.spentBudget;
      if(want>remaining){
        state.parked.push({kind:"cap-exhausted",cycle,
          prompt:`cap-exhausted: next cycle wants budget ${want}, only ${remaining} remains in frozen cap; new cap needs owner ruling`,
          disposition:"parked-owner-ruling-needed"});
        state.pendingPrompt=null;state.status="cap-exhausted";
        return{done:true,reason:"cap-exhausted",state:api.snapshot()};}
      const seed=caps.seed+cycle-1;
      busy=true;let report;
      try{report=await createCouncilAutonomy(
        {budget:want,seed,rounds:caps.rounds,useNative:caps.useNative,
         resolveRounds:0}).huntOnce();}
      finally{busy=false;}
      if(state.status==="stopped"){state.pendingPrompt=null;
        return{done:true,reason:"owner-stop",cycle:state.cycle,
          state:api.snapshot()};}
      state.cycle=cycle;state.spentBudget+=want;
      state.lastVerdict=report.verdict;
      state.coverage.experiments+=report.finder?.experimentsRun??0;
      state.coverage.vacuous+=report.finder?.vacuousExperiments??0;
      state.coverage.seedsUsed.push(seed);
      for(const u of report.unknowns??[])
        state.coverage.unknownClasses[u.classification]=
          (state.coverage.unknownClasses[u.classification]??0)+1;
      const generated=generateSelfPrompts(report,
        {cycle,budget:want,seed:caps.seed,
         nextBudget:caps.budgetPerCycleStart*2**cycle,
         productionBars:state.production?.bars??null});
      const next=generated.executable[0]??null;
      const entry={cycle,prompt,verdict:report.verdict,
        headline:report.headline??null,funnel:report.funnel??null,
        controls:report.controls?{bad:`${report.controls.badCaught}/${report.controls.badTotal}`,
          good:`${report.controls.goodCleared}/${report.controls.goodTotal}`,
          pass:report.controls.pass,kind:report.controls.kind}:null,
        seatFindings:report.seatFindings??[],
        dissent:report.dissent??[],
        unknowns:(report.unknowns??[]).map(u=>({
          classification:u.classification,invariant:u.invariant??null,
          reason:u.reason,nextExperiment:u.nextExperiment,
          cost:u.cost,expiry:u.expiry,
          ...resolveUnknownPlan(u,{capExhausted:cycle>=caps.maxCycles})})),
        rankedSelfPrompts:generated.ranked,
        nextPrompt:next,evidenceHash:report.evidenceHash,
        prevHash:state.ledger.at(-1)?.hash??null};
      entry.hash=councilHash(entry);
      state.ledger.push(entry);
      state.calibration.push({cycle,seed,budget:want,
        claimed:report.funnel?.claimed??0,
        confirmed:report.funnel?.confirmed??0,
        controlsPass:report.controls?.pass??null,
        verdict:report.verdict,evidenceHash:report.evidenceHash});
      for(const p of generated.parked)
        if(!state.parked.some(x=>x.kind===p.kind&&x.cycle===cycle))
          state.parked.push({kind:p.kind,cycle,prompt:p.prompt,
            disposition:p.disposition});
      // Stop conditions inside the leash.
      const confirmed=report.funnel?.confirmed??0;
      if(confirmed>0){
        // Fix-work is proposed and parked for owner ruling; the
        // loop does not rewrite its own code or self-adopt.
        state.parked.push({kind:"fix-proposal",cycle,
          prompt:next?.prompt??"fix-proposal parked for owner ruling",
          disposition:"parked-owner-ruling-needed"});
        state.pendingPrompt=null;state.status="awaiting-owner-ruling";
      }else if(report.baseline&&!report.baseline.pass){
        state.pendingPrompt=null;state.status="stopped-baseline-failed";
      }else if(report.controls&&!report.controls.pass){
        state.pendingPrompt=next;state.status="controls-failed";
      }else if(cycle>=caps.maxCycles){
        state.pendingPrompt=next;state.status="cap-exhausted";
      }else if(!next){
        state.pendingPrompt=null;state.status="awaiting-owner-ruling";
      }else{state.pendingPrompt=next;
        state.status=pauseRequested?"paused":"ready";}
      entry.nextWillRun=state.pendingPrompt!==null&&
        state.status!=="cap-exhausted"&&state.cycle<caps.maxCycles;
      entry.hash=councilHash((()=>{const{hash:_h,...rest}=entry;return rest;})());
      state.ledger[state.ledger.length-1]=entry;
      return{done:state.pendingPrompt===null||
          state.status==="cap-exhausted"||state.status==="controls-failed",
        cycle,report,entry,nextPrompt:state.pendingPrompt,
        state:api.snapshot()};
    },
    // Feedback loop: self-prompt feeds the next cycle automatically
    // inside the frozen cap; no owner "continue" needed. Pauses
    // cleanly when pauseAfter cycles ran or pause() was called.
    async run(runOpts={}){
      if(runOpts===null||typeof runOpts!=="object"||Array.isArray(runOpts))
        throw new Error("run options must be an object");
      for(const k of Object.keys(runOpts))
        if(k!=="pauseAfter")
          throw new Error("singularity leash: run option '"+k+"' steering/authority is not accepted");
      const{pauseAfter=null}=runOpts;
      if(pauseAfter!==null&&(!Number.isInteger(pauseAfter)||pauseAfter<1))
        throw new Error("pauseAfter must be a positive integer or null");
      if(busy)throw new Error("singularity: cycle already in flight; concurrent step/run rejected (cap integrity)");
      let ran=0;const cycles=[];
      while(state.pendingPrompt&&state.cycle<state.card.caps.maxCycles){
        if(pauseAfter!==null&&ran>=pauseAfter)break;
        if(pauseRequested)break;
        const r=await api.step();ran++;
        if(r.entry)cycles.push(r.entry);
        if(r.done)break;
      }
      if(pauseRequested){pauseRequested=false;
        if(state.pendingPrompt)state.status="paused";}
      else if(state.pendingPrompt&&state.cycle<state.card.caps.maxCycles&&
          !["controls-failed","cap-exhausted","awaiting-owner-ruling"].includes(state.status))
        state.status="paused";
      const snapshot=api.snapshot();
      const out={kind:"jerusalem-council-singularity",
        mode:"council-singularity-leashed-feedback-loop",
        card:structuredClone(state.card),status:state.status,verdict:state.lastVerdict,
        goal:state.card.goal,production:structuredClone(state.production??productionState({})),
        ownerEye:"UNJUDGED",cyclesRun:state.cycle,
        spentBudget:state.spentBudget,coverage:structuredClone(state.coverage),
        calibration:structuredClone(state.calibration),
        ledger:structuredClone(state.ledger),
        parked:structuredClone(state.parked),
        pendingPrompt:structuredClone(state.pendingPrompt),
        promptChain:state.ledger.map(e=>({cycle:e.cycle,
          prompt:e.prompt.prompt,kind:e.prompt.kind,
          verdict:e.verdict,headline:e.headline,
          nextPrompt:e.nextWillRun?e.nextPrompt?.prompt??null:null})),
        funnel:state.ledger.at(-1)?.funnel??
          {claimed:0,deduped:0,reproduced:0,confirmed:0,fixed:0,reverified:0},
        headline:state.ledger.at(-1)?.headline??null,
        controls:state.ledger.at(-1)?.controls??null,
        state:snapshot,bound:SINGULARITY_BOUND};
      out.evidenceHash=councilHash({...out,state:undefined});
      return out;
    }};
  return api;
}
export function resumeSingularityCouncil(state){
  return createSingularityCouncil({state});}
export async function runSingularityLoop(opts={}){
  return createSingularityCouncil(opts).run();}
