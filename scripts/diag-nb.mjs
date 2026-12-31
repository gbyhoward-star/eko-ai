// 診斷（TEST-ONLY，虛構北辰）：r3 線上當機重現用的真實引擎回應；事件與回填為引擎試算，不是線上個案
import fs from 'node:fs'; import zlib from 'node:zlib';
const A='https://eko-rules-test.maggie-28f.workers.dev/v1/generate', [r1,r2]=JSON.parse(fs.readFileSync('scripts/nb-reqs.json')), cl=(o)=>JSON.parse(JSON.stringify(o));
const go=async(r,p)=>{const x=cl(r); x.prev=p?{report:p.report,ledger:p.ledger,assessment:p.assessment}:null; const q=await fetch(A,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(x)}); const j=await q.json(); const m=(j.assessment||{}).main||{}, d=(m.result||{}).decision||{}, b=j.bridgeNow||{}; console.log(JSON.stringify({http:q.status,err:j.error,decision:d,ent:b.enterprise&&b.enterprise.outcome,skipped:b.skipped,actions:((j.report||{}).actions||{}),sw:((j.report||{}).sw||{}).notes,dyn:(j.diff||{}).dyn}).slice(0,3500)); return j;};
const out=[]; let p=null;
console.log('--1 沒選創新成果'); p=await go(r1,null); out.push(p);
console.log('--2 補填創新成果'); p=await go(r2,p); out.push(p);
const e=cl(r2); e.intake.signals=Object.assign({},e.intake.signals,{revenue:{on:true,text:'[EVT-CASE-SUB] 兩家主要客戶以書面通知改採訂閱／服務化採購（虛構）',source:'doc',criteria:['multi'],key:true,ip:false,sca:false}});
console.log('--3 訂閱制事件'); p=await go(e,p); out.push(p);
const f=cl(e); f.intake.goals.lastRound='not_met'; console.log('--4 回填未達標'); out.push(await go(f,p));
const z=zlib.gzipSync(JSON.stringify(out),{level:9}).toString('base64'); console.log('B64LEN '+z.length); for(let i=0;i<z.length;i+=4000) console.log('B64:'+z.slice(i,i+4000));
