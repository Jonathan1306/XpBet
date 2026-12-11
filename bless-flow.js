const fs=require("fs"),vm=require("vm"),path=require("path");
const src=fs.readFileSync(path.join(__dirname,"game.js"),"utf8");
const cut1=src.indexOf("/* --- slot spin simulation with reels ---");
const core=src.slice(0,cut1);
const registry=new Map();
const mk=(tag)=>({
  tagName:tag, children:[], style:{setProperty(){}}, dataset:{},
  classList:{ _s:new Set(), add(...c){c.forEach(x=>this._s.add(x));}, remove(...c){c.forEach(x=>this._s.delete(x));}, toggle(c,f){ if(f===undefined){ if(this._s.has(c))this._s.delete(c);else this._s.add(c);} else if(f)this._s.add(c); else this._s.delete(c);}, contains(c){return this._s.has(c);} },
  set innerHTML(v){ this._html=v; this.children=[]; }, get innerHTML(){ return this._html||""; },
  appendChild(c){ this.children.push(c); return c; }, remove(){}, addEventListener(){},
  setAttribute(k,v){ this.dataset[k]=v; }, getAttribute(k){ return this.dataset[k]??null; },
  set textContent(v){ this._t=v; }, get textContent(){ return this._t||""; },
  querySelector(sel){ const m=sel.match(/\.([a-z-]+)/i)||sel.match(/\[data-([a-z]+)="([^"]+)"/i); return m?this.children.find(c=>(m[1]&&c.className&&c.className.includes(m[1]))||(m[2]&&c.dataset&&c.dataset[m[2]])):null; },
  querySelectorAll(){ return []; }, offsetHeight:0,
});
const body=mk("body");
const byId=(id)=>{ if(!registry.has(id))registry.set(id,mk("div")); return registry.get(id); };
const doc={ createElement:(t)=>mk(t), createElementNS:()=>mk("svg"), body, querySelector:(s)=>{ const m=s.match(/#([a-zA-Z-]+)/); return m?byId(m[1]):null; }, querySelectorAll:()=>[] };
const sandbox={ console,Math,JSON,Object,Array,Date,Number,String,parseInt,isNaN,
  localStorage:{getItem:()=>null,setItem(){}}, window:{addEventListener(){}},
  navigator:{vibrate:()=>true},
  setInterval,clearInterval,setTimeout,clearTimeout,
  showToast(){}, confetti(){}, renderAll(){}, flashSaved(){}, renderShop(){},
  $:(s)=>{ const m=s.match(/^#([a-zA-Z-]+)/); return m?byId(m[1]):null; },
  fmtDur:(ms)=>`${ms}ms`,
  audio:new Proxy({},{get:()=>()=>{}}),
  document:doc, module:{} };
vm.createContext(sandbox);
vm.runInContext(core+`
;const __E={};
__E.CONFIG=CONFIG;__E.freshState=freshState;__E.setState=(s)=>{state=s;};
__E.runBlessingRound=runBlessingRound;__E.pickBlessing=pickBlessing;__E.finishBlessRound=finishBlessRound;
__E.slots=slots;__E.blessPool=blessPool;__E.rollBlessChoices=rollBlessChoices;
module.exports=__E;`,sandbox);
const E=sandbox.module.exports;
let pass=0,fail=0;const A=(c,m)=>{ if(c)pass++; else {fail++;console.error("  FAIL:",m);} };
E.setState(E.freshState());
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
(async()=>{
  E.slots.auto=false;
  const p=E.runBlessingRound();
  await sleep(20);
  A(body.classList.contains("bless-open"),"manual: body.bless-open added");
  A(!byId("bless-modal").classList.contains("hidden"),"manual: #bless-modal visible");
  const cards=byId("bless-choices").children;
  A(cards.length===3,"manual: 3 gift cards rendered (got "+cards.length+")");
  const ids=cards.map(c=>c.dataset.bless);
  A(new Set(ids).size===3,"manual: 3 distinct card ids "+JSON.stringify(ids));
  A(!byId("bl-timer").classList.contains("show"),"manual: no timer bar shown");
  const chosen=ids[1];
  E.pickBlessing(chosen);
  const res=await p;
  A(res===chosen,"manual: resolves with the picked id ("+res+")");
  A(!body.classList.contains("bless-open"),"manual: body.bless-open removed after resolve");
  A(byId("bless-modal").classList.contains("hidden"),"manual: #bless-modal hidden after resolve");
  let threw=false; try{ E.pickBlessing(ids[0]); }catch(e){ threw=true; }
  A(!threw,"manual: post-resolve pick is a safe no-op");
  const p2=E.runBlessingRound(); await sleep(20);
  E.finishBlessRound(null);
  const res2=await p2;
  A(res2===null,"skip: resolves null on dismiss");
  E.CONFIG.ROGUE_PICK_TIMEOUT_MS=120;
  E.slots.auto=true;
  const t0=Date.now();
  const p3=E.runBlessingRound(); await sleep(20);
  A(byId("bl-timer").classList.contains("show"),"auto: timer bar shown");
  const res3=await p3;
  const dt=Date.now()-t0;
  A(res3===null,"auto: timeout resolves null");
  A(dt>=100 && dt<2000,"auto: resolved near the 120ms window (dt="+dt+")");
  E.slots.auto=true; E.CONFIG.ROGUE_PICK_TIMEOUT_MS=2000;
  const p4=E.runBlessingRound(); await sleep(20);
  const cards4=byId("bless-choices").children;
  const want=cards4[0].dataset.bless;
  E.pickBlessing(want);
  const res4=await p4;
  A(res4===want,"auto: an early tap still resolves with the pick");
  E.slots.auto=false; E.CONFIG.ROGUE_PICK_TIMEOUT_MS=10000;
  console.log(pass+" passed, "+fail+" failed");
  process.exit(fail?1:0);
})().catch(e=>{ console.error("THREW:",e); process.exit(2); });
