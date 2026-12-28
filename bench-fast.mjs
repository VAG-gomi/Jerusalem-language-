import {runAuto,warmFast} from "./src/index.mjs";
const loop='ASL [creator: program]\nGOAL [compute]\nHOLD [delete, spend, send]\nSET [t = 0]\nLOOP [i from 1 to 100000]\nSET [t = t + i]\nEND\nPRINT [t]\nREPORT [ledger, proof]';
warmFast([loop]);
for(let i=0;i<3;i++){let s=performance.now();let r=await runAuto(loop);console.log('jerusalem warm loop100k',r.output,(performance.now()-s).toFixed(2),'ms')}
let s=performance.now();let t=0;for(let i=1;i<=100000;i++)t+=i;console.log('js loop100k',t,(performance.now()-s).toFixed(2),'ms');
