(function(){
'use strict';
const $=s=>document.querySelector(s);
const $$=s=>Array.from(document.querySelectorAll(s));

/* ---------- constants & market definition ---------- */
const TICK_MS=700;
// every timeframe: its label, bar length in seconds and where its candles come from
// (iv/rg: Yahoo interval and range; from: built from another timeframe's candles; cal: calendar buckets in months)
const TF={
  '1m':{lbl:'1 minute',sec:60,iv:'1m',rg:'5d'},
  '2m':{lbl:'2 minutes',sec:120,iv:'2m',rg:'1mo'},
  '3m':{lbl:'3 minutes',sec:180,from:'1m'},
  '5m':{lbl:'5 minutes',sec:300,iv:'5m',rg:'1mo'},
  '10m':{lbl:'10 minutes',sec:600,from:'5m'},
  '15m':{lbl:'15 minutes',sec:900,iv:'15m',rg:'1mo'},
  '20m':{lbl:'20 minutes',sec:1200,from:'5m'},
  '30m':{lbl:'30 minutes',sec:1800,iv:'30m',rg:'1mo'},
  '1h':{lbl:'1 hour',sec:3600,iv:'60m',rg:'3mo'},
  '2h':{lbl:'2 hours',sec:7200,from:'1h'},
  '3h':{lbl:'3 hours',sec:10800,from:'1h'},
  '4h':{lbl:'4 hours',sec:14400,from:'1h'},
  '1D':{lbl:'1 day',sec:86400,iv:'1d',rg:'1y'},
  '1W':{lbl:'1 week',sec:604800,ofs:345600,iv:'1wk',rg:'5y'},
  '1Mo':{lbl:'1 month',sec:2592000,cal:1,iv:'1mo',rg:'5y'},
  '3Mo':{lbl:'3 months',sec:7776000,cal:3,iv:'3mo',rg:'5y'},
  '6Mo':{lbl:'6 months',sec:15552000,cal:6,from:'1Mo'},
  '12Mo':{lbl:'12 months',sec:31536000,cal:12,from:'1Mo'},
};
const TFS=Object.fromEntries(Object.entries(TF).map(([k,v])=>[k,v.sec]));
// calendar bucket of a time (months grouped in n), and where the bucket after t ends
function calKey(t,n){const dt=new Date(t*1000);return Math.floor((dt.getUTCFullYear()*12+dt.getUTCMonth())/n)}
function bucketEnd(d,t){
  if(d.cal){const dt=new Date(t*1000),nm=(Math.floor((dt.getUTCFullYear()*12+dt.getUTCMonth())/d.cal)+1)*d.cal;return Date.UTC(Math.floor(nm/12),nm%12,1)/1000}
  const o=d.ofs||0;return (Math.floor((t-o)/d.sec)+1)*d.sec+o;
}
// a higher timeframe made from the candles of a lower one
function derive(src,d){
  const out=[];let last=null,lk=null;
  for(const c of src){
    const k=d.cal?calKey(c.time,d.cal):Math.floor(c.time/d.sec);
    if(last&&k===lk){last.high=Math.max(last.high,c.high);last.low=Math.min(last.low,c.low);last.close=c.close;last.volume+=c.volume||0}
    else{lk=k;last={time:d.cal?c.time:k*d.sec,open:c.open,high:c.high,low:c.low,close:c.close,volume:c.volume||0};out.push(last)}
  }
  return out;
}
const TF_BARS={'1m':600,'5m':500,'15m':500,'1h':500,'1D':400};
const TF_SPEED={'1m':4,'5m':4,'15m':4,'1h':2,'1D':1};
const YEAR=31536000;
const SIGT=Math.sqrt(TICK_MS/1000*4/YEAR);
const MODE=localStorage.getItem('tradepulse.mode')==='fx'?'fx':'in';
const CFG={
 in:{name:'India',cur:'₹',loc:'en-IN',bal:1000000,lev:[1,5],fee:20,spr:2,src:'NSE via Yahoo Finance (can lag ~15 min)',
  syms:[['RELIANCE','Reliance Industries','RELIANCE.NS'],['TCS','Tata Consultancy','TCS.NS'],['HDFCBANK','HDFC Bank','HDFCBANK.NS'],['INFY','Infosys','INFY.NS'],['ICICIBANK','ICICI Bank','ICICIBANK.NS'],['SBIN','State Bank of India','SBIN.NS'],['BHARTIARTL','Bharti Airtel','BHARTIARTL.NS'],['ITC','ITC Ltd','ITC.NS'],['LT','Larsen & Toubro','LT.NS'],['NIFTYBEES','Nifty 50 ETF','NIFTYBEES.NS']]},
 fx:{name:'Forex',cur:'$',loc:'en-US',bal:10000,lev:[30,50,10,1],fee:0,spr:1.5,src:'spot FX via Yahoo Finance',
  syms:[['EURUSD','Euro / US Dollar','EURUSD=X'],['GBPUSD','Pound / US Dollar','GBPUSD=X'],['AUDUSD','Aussie / US Dollar','AUDUSD=X'],['NZDUSD','Kiwi / US Dollar','NZDUSD=X'],['USDJPY','US Dollar / Yen','USDJPY=X'],['USDCAD','US Dollar / CAD','USDCAD=X'],['USDCHF','US Dollar / CHF','USDCHF=X'],['EURJPY','Euro / Yen','EURJPY=X'],['GBPJPY','Pound / Yen','GBPJPY=X'],['USDINR','US Dollar / Rupee','USDINR=X']]}
};
const POLL_MS=5000;
// qc: symbol quoting "quote currency per USD", used to convert P&L of non-USD-quoted pairs into the USD account
const mkSym=(s,n,y)=>{const fx=MODE==='fx';return {s,n,y,step:fx?1000:1,dq:fx?10000:10,qc:fx&&s.slice(3)!=='USD'?'USD'+s.slice(3):null}};
let SYMS=CFG[MODE].syms.map(a=>mkSym(a[0],a[1],a[2]));

/* ---------- helpers ---------- */
const FD={};const nf=d=>FD[d]||(FD[d]=new Intl.NumberFormat(CFG[MODE].loc,{minimumFractionDigits:d,maximumFractionDigits:d}));
const f2=nf(2),CUR=CFG[MODE].cur;
const money=n=>(n<0?'-':'')+CUR+f2.format(Math.abs(n));
const smoney=n=>(n>=0?'+':'-')+CUR+f2.format(Math.abs(n));
const spct=n=>(n>=0?'+':'')+n.toFixed(2)+'%';
const px2=n=>nf(MODE==='fx'?(n>=50?3:5):2).format(n);
const CHART_COLOUR_KEYS=['up','dn','borUp','borDn','wickUp','wickDn','bg','gridC','txtC','sbC','scaleC','xhC','wmC','lgBgC'];
const themeIsDark=()=>{const a=document.documentElement.dataset.theme;return a?a==='dark':matchMedia('(prefers-color-scheme: dark)').matches};
const chartThemeKey=()=>themeIsDark()?'dark':'light';
const PR=()=>{const pv=ui&&ui.chart&&ui.chart.prec;if(pv!=null&&pv!=='default'&&pv!=='')return +pv;return MODE==='fx'?(M[ui.sym]&&M[ui.sym].price>=50?3:5):2},MM=()=>Math.pow(10,-PR());
const decs=step=>step>=1?0:Math.round(-Math.log10(step));
const fq=(sym,q)=>{const d=decs(M[sym].info.step);return new Intl.NumberFormat('en-US',{minimumFractionDigits:0,maximumFractionDigits:d}).format(q)};
const cls=n=>n>=0?'up':'down';
const tstr=ts=>new Date(ts).toLocaleString([], {month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'});
function gauss(){let u=0;while(!u)u=Math.random();const v=Math.random();return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v)}
const css=v=>getComputedStyle(document.documentElement).getPropertyValue(v).trim();
function toast(msg,kind){
  let nl='all';try{nl=chartPref().notif||'all'}catch(e){}
  if(nl==='none'||(nl==='errors'&&kind!=='err'))return;
  const box=$('#toasts'),d=document.createElement('div');
  d.className='toast '+(kind||'');d.textContent=msg;box.appendChild(d);
  while(box.children.length>4)box.firstChild.remove();
  setTimeout(()=>d.remove(),3800);
}

/* ---------- state & persistence ---------- */
const KEY='tradepulse.v2.'+MODE;
const defaults=()=>({cash:CFG[MODE].bal,start:CFG[MODE].bal,lev:CFG[MODE].lev[0],fee:CFG[MODE].fee,spr:CFG[MODE].spr,pos:{},orders:[],hist:[],eq:[],nextId:1,realized:0,alerts:[]});
let S=defaults();
let saved={};
// indicator settings: defaults and the saved copy (a null colour follows the theme)
const IND_KEYS=['vol','ema20','ema50','ema200','bb','rsi','macd','pivot'];
const IND_DEF={ema20:{n:20,c:'#ff9800',w:1},ema50:{n:50,c:'#f23645',w:1},ema200:{n:200,c:'#9c27b0',w:1},bb:{n:20,k:2,c:null,w:1},rsi:{n:14,c:null,w:1},macd:{f:12,s:26,g:9,c:null,sc:null,w:1},pivot:{t:'trad',pc:'#ff9800',rc:'#f23645',sc:'#089981',wP:1,w1:1,w2:1,w3:1,w4:1,w5:1,hist:true,back:15,lb:true,vP:true,v1:true,v2:true,v3:true,v4:true,v5:true}};
function indLoad(saved){const o={};for(const k in IND_DEF){o[k]=Object.assign({},IND_DEF[k],(saved&&saved[k])||{});o[k].vis=Object.assign({'1m':true,'5m':true,'15m':true,'1h':true,'1D':true},((saved&&saved[k])||{}).vis||{})}return o}
let ui={sym:SYMS[0].s,tf:'5m',type:'candle',inds:{vol:true,ema20:true,ema50:true,ema200:true,bb:false,rsi:false,macd:false},ind:indLoad(null),theme:null,tab:'positions',bookMode:'open',side:'watch'};
try{
  const raw=localStorage.getItem(KEY);
  if(raw){const o=JSON.parse(raw);S=Object.assign(defaults(),o.S||{});saved=o.prices||{};
    ui=Object.assign(ui,o.ui||{});ui.inds=Object.assign({vol:true,ema20:true,ema50:true,ema200:true,bb:false,rsi:false,macd:false},(o.ui||{}).inds||{});delete ui.inds.sma;delete ui.inds.ema;ui.ind=indLoad(ui.ind)}
}catch(e){}
if(Array.isArray(ui.custom))for(const c of ui.custom){if(c&&/^[A-Z0-9-]{1,20}$/.test(c.s)&&c.y&&!SYMS.some(x=>x.s===c.s))SYMS.push(mkSym(c.s,c.n||c.s,c.y))}
if(!SYMS.some(x=>x.s===ui.sym))ui.sym=SYMS[0].s;
if(!TFS[ui.tf])ui.tf='5m';
// watchlists: each list is a named selection of symbols; SYMS holds every symbol, so positions and orders work for all of them
if(!Array.isArray(ui.lists)||!ui.lists.length)ui.lists=[{id:'default',name:'Default',syms:CFG[MODE].syms.map(a=>a[0]).concat((ui.custom||[]).map(c=>c&&c.s).filter(Boolean))}];
if(!ui.lists.some(l=>l.id===ui.activeList))ui.activeList=ui.lists[0].id;
if(!ui.sort||!ui.sort.k)ui.sort={k:'manual',d:1};
// chart colours saved while the dark theme was on were stored as fixed values: drop those so the chart follows the theme again
if(ui.chart){const dark={bg:'#131722',gridC:'#1e222d',up:'#26a69a',dn:'#ef5350'};for(const k in dark)if(typeof ui.chart[k]==='string'&&ui.chart[k].toLowerCase()===dark[k])ui.chart[k]=null}
// chart colours are kept per theme now: colours saved before that were shared, so they move to the light theme
ui.chartTheme=ui.chartTheme&&typeof ui.chartTheme==='object'?ui.chartTheme:{light:{},dark:{}};
ui.chartTheme.light=ui.chartTheme.light||{};ui.chartTheme.dark=ui.chartTheme.dark||{};
if(ui.chart&&!ui.chartColoursMoved){for(const k of CHART_COLOUR_KEYS){if(ui.chart[k]!=null&&!(k in ui.chartTheme.light))ui.chartTheme.light[k]=ui.chart[k];delete ui.chart[k]}ui.chartColoursMoved=true}
ui.bookMode='collapsed'; // the account panel always starts collapsed on page load / refresh
function save(){
  try{
    const prices={};const today=Math.floor(Date.now()/86400000);
    for(const k in M)prices[k]={p:M[k].price,base:M[k].base,prev:M[k].prev,day:today};
    localStorage.setItem(KEY,JSON.stringify({S,prices,ui}));
  }catch(e){}
}

/* ---------- live market data (via the Cloudflare Worker -> Yahoo Finance) ---------- */
const M={};
const OFF=-new Date().getTimezoneOffset()*60; // chart axis in the browser's local time
function setBA(m){const h=S.spr/2e4;m.bid=m.price*(1-h);m.ask=m.price*(1+h)}
// Where the price API lives: the Cloudflare Worker (see worker/README.md).
const API_BASE='https://tradepulse-api.mr-developer354.workers.dev';
async function api(path){
  let r;
  try{r=await fetch(API_BASE+path,{cache:'no-store',signal:AbortSignal.timeout(20000)})}
  catch(e){throw new Error(e.name==='TimeoutError'?'server did not answer in 20s':'cannot reach the price server (check your connection and reload)')}
  if(!r.ok){let m='HTTP '+r.status;try{const j=await r.json();if(j.error)m=j.error}catch(e){}throw new Error(m)}
  return r.json();
}
function banner(msg){
  let b=document.getElementById('feedBanner');
  if(!msg){if(b)b.hidden=true;return}
  if(!b){b=document.createElement('div');b.id='feedBanner';b.setAttribute('role','alert');document.body.prepend(b)}
  b.hidden=false;
  b.innerHTML='<b>Live prices are not loading.</b> '+msg.replace(/</g,'&lt;')+' <span>Retrying automatically. To see the raw response open <a href="'+API_BASE+'/api/quotes?symbols=TCS.NS,EURUSD=X" target="_blank">/api/quotes</a>.</span>';
}
function setStatus(t,bad,tip){const el=document.querySelector('.brand small');if(el){el.textContent=t;el.style.color=bad?'var(--down)':'';el.title=tip||t}}
function feed(){const m=M[ui.sym],st=m&&m.open===false?'market closed':'live';setStatus(CFG[MODE].name+' · '+st,false,CFG[MODE].name+' · '+st+' · '+CFG[MODE].src)} // short label, full source details in the tooltip
function ensure(m,tf){
  if(m.candles[tf])return m.candles[tf];
  const d=TF[tf];
  if(d.from){ // made from the lower timeframe's candles, which load first
    const src=ensure(m,d.from);
    if(src.length){m.candles[tf]=derive(src,d);return m.candles[tf]}
    return [];
  }
  const shown=()=>m.info.s===ui.sym&&(tf===ui.tf||TF[ui.tf].from===tf);
  if(!m.loading[tf]){
    m.loading[tf]=1;
    api('/api/history?symbol='+encodeURIComponent(m.info.y)+'&interval='+d.iv+'&range='+d.rg).then(r=>{
      m.candles[tf]=r.candles.map(c=>Object.assign(c,{time:c.time+OFF}));
      if(shown())rebuild();
    }).catch(e=>{m.loading[tf]=0;setStatus('Chart history failed: '+e.message+' · retrying',true);setTimeout(()=>{if(shown())rebuild()},5000)});
  }
  return [];
}
function pushTick(m,now){
  const p=m.price,t=now+OFF;
  for(const tf in m.candles){
    const arr=m.candles[tf],sec=TFS[tf],l=arr[arr.length-1];if(!l)continue;
    const d=TF[tf],same=d.cal?calKey(t,d.cal)===calKey(l.time,d.cal):t<l.time+sec;
    if(same){if(p>l.high)l.high=p;if(p<l.low)l.low=p;l.close=p}
    else if(d.cal){delete m.candles[tf];if(m.info.s===ui.sym&&tf===ui.tf)setTimeout(rebuild,0)} // month-long bars reload from the server
    else arr.push({time:l.time+sec*Math.floor((t-l.time)/sec),open:l.close,high:Math.max(l.close,p),low:Math.min(l.close,p),close:p,volume:0});
  }
}
async function pollQuotes(first){
  const d={};for(let i=0;i<SYMS.length;i+=20)Object.assign(d,await api('/api/quotes?symbols='+SYMS.slice(i,i+20).map(x=>x.y).join(',')));
  let changed=false;const pending={};
  for(const info of SYMS){
    const q=d[info.y];if(!q||!(q.price>0))continue;
    let m=M[info.s];
    if(!m){m=M[info.s]={info,price:q.price,prev:q.prev||q.price,candles:{},loading:{},dir:0,qt:q.time,open:q.open,dv:q.vol||0};setBA(m);continue}
    m.prev=q.prev||m.prev;m.open=q.open;
    if(q.vol>0){ // live volume: add the growth in day volume to the current candle of every loaded timeframe
      if(m.dv>0&&q.vol>m.dv)pending[info.s]=q.vol-m.dv;
      m.dv=q.vol;
    }
    if(q.time>m.qt||q.price!==m.price){m.dir=q.price>m.price?1:q.price<m.price?-1:0;m.price=q.price;m.qt=Math.max(q.time,m.qt);setBA(m);pushTick(m,q.time);changed=true}
  }
  for(const sym in pending){ // after any new bar was opened by pushTick
    for(const tf in M[sym].candles){const a=M[sym].candles[tf],l=a[a.length-1];if(l)l.volume+=pending[sym]}
    changed=true;
  }
  if(first){SYMS=SYMS.filter(i=>M[i.s]);if(!SYMS.length)throw new Error('no quotes returned')}
  else if(changed){for(const i of SYMS)processOrders(i.s);checkAlerts();chartTick()}
  banner(null);feed();
}

/* ---------- account maths ---------- */
const uf=sym=>{const q=M[sym].info.qc,c=q&&M[q];return c?1/c.price:1};
const equity=()=>{let e=S.cash;for(const k in S.pos)e+=S.pos[k].qty*M[k].price*uf(k);return e};
const marginUsed=()=>{let u=0;for(const k in S.pos)u+=Math.abs(S.pos[k].qty)*M[k].price*uf(k)/S.lev;return u};
const unreal=()=>{let u=0;for(const k in S.pos){const p=S.pos[k];u+=(M[k].price-p.avg)*p.qty*uf(k)}return u};
function marginCheck(sym,d,px){
  const used=marginUsed(),eq=equity(),old=S.pos[sym]?S.pos[sym].qty:0,mark=M[sym].price,f=uf(sym);
  const nu=used-Math.abs(old)*mark*f/S.lev+Math.abs(old+d)*px*f/S.lev;
  return {ok:nu<=eq+1e-6,need:nu-used,avail:Math.max(0,eq-used)};
}
function maxQty(sym,sgn,px){
  const avail=Math.max(0,equity()-marginUsed()),old=S.pos[sym]?S.pos[sym].qty:0,st=M[sym].info.step;
  let q=avail*S.lev/(px*uf(sym));if(old!==0&&Math.sign(old)!==sgn)q+=2*Math.abs(old);
  return Math.floor(q/st+1e-9)*st;
}

/* ---------- order engine ---------- */
let dirty={orders:true,hist:true,lines:true,alerts:true};
function removeOrder(o){const i=S.orders.indexOf(o);if(i>=0)S.orders.splice(i,1);dirty.orders=true;dirty.lines=true}
function cancelOrder(o,why,silent){removeOrder(o);if(!silent)toast((why||'Order cancelled')+' · '+o.sym,'');}
function placeOrder(o){
  const ord=Object.assign({id:S.nextId++,ts:Date.now(),status:'open'},o);
  const m=M[ord.sym];
  if(ord.type==='market'){return execute(ord,ord.side==='buy'?m.ask:m.bid)}
  S.orders.push(ord);dirty.orders=true;dirty.lines=true;
  toast(({limit:'Limit',stop:'Stop',trail:'Trailing stop'}[ord.type])+' '+ord.side+' order placed · '+ord.sym,'ok');
  processOrders(ord.sym);
  save();return true;
}
function execute(ord,px){
  const sym=ord.sym,old=S.pos[sym]?S.pos[sym].qty:0,pos=S.pos[sym],sgn=ord.side==='buy'?1:-1;
  let q=ord.qty;
  if(ord.reduceOnly){
    if(old===0||Math.sign(old)===sgn){cancelOrder(ord,'No position to reduce — order removed');return false}
    q=Math.min(q,Math.abs(old));
  }else{
    if(!marginCheck(sym,sgn*q,px).ok){cancelOrder(ord,'Rejected: not enough buying power',true);toast('Order rejected: not enough buying power · '+sym,'err');return false}
  }
  const d=sgn*q,fee=0; // no commission is charged
  const closing=old!==0&&Math.sign(old)!==sgn;
  let real=0,entryShare=0;
  if(closing){const cq=Math.min(q,Math.abs(old));real=(px-pos.avg)*cq*Math.sign(old)*uf(sym);entryShare=(pos.fee||0)*cq/Math.abs(old)}
  const nq=Math.round((old+d)*1e6)/1e6;
  if(nq===0)delete S.pos[sym];
  else{
    let avg,pfee;
    if(old===0){avg=px;pfee=fee}
    else if(Math.sign(old)===sgn){avg=(pos.avg*Math.abs(old)+px*q)/(Math.abs(old)+q);pfee=(pos.fee||0)+fee}
    else if(Math.sign(nq)===Math.sign(old)){avg=pos.avg;pfee=(pos.fee||0)-entryShare}
    else{avg=px;pfee=fee*Math.abs(nq)/q}
    S.pos[sym]={qty:nq,avg,fee:pfee};
  }
  // a closed trade's P&L carries the commission of both its entry and its exit
  const net=closing?real-fee-entryShare:0;
  S.cash-=d*px*uf(sym)+fee;S.realized+=(closing?real:0)-fee;
  S.hist.unshift({id:ord.id,ts:Date.now(),sym,side:ord.side,qty:q,px,type:ord.tag||ord.type,real:closing?net:null,gross:closing?real:null,comm:closing?fee+entryShare:fee,fee});
  if(S.hist.length>1000)S.hist.length=1000;
  removeOrder(ord);
  if(ord.oco)S.orders.filter(x=>x.oco===ord.oco).forEach(x=>cancelOrder(x,'',true));
  if(nq===0||Math.sign(nq)!==Math.sign(old))S.orders.filter(x=>x.sym===sym&&x.reduceOnly).forEach(x=>cancelOrder(x,'',true));
  if(ord.bracket&&!ord.reduceOnly&&nq!==0){
    const ex=ord.side==='buy'?'sell':'buy',oco='o'+ord.id;
    if(ord.sl)S.orders.push({id:S.nextId++,ts:Date.now(),status:'open',sym,side:ex,type:'stop',qty:q,stop:ord.sl,reduceOnly:true,oco,tag:'Stop loss'});
    if(ord.tp)S.orders.push({id:S.nextId++,ts:Date.now(),status:'open',sym,side:ex,type:'limit',qty:q,limit:ord.tp,reduceOnly:true,oco,tag:'Take profit'});
  }
  dirty.orders=dirty.hist=dirty.lines=true;
  const msg=(ord.side==='buy'?'Bought ':'Sold ')+fq(sym,q)+' '+sym+' at '+px2(px)+(closing?' · '+smoney(net):'');
  toast(msg,closing?(net>=0?'ok':'err'):'ok');
  save();return true;
}
function processOrders(sym){
  const m=M[sym];
  for(const o of S.orders.slice()){
    if(o.sym!==sym||!S.orders.includes(o))continue;
    let px=null;
    if(o.type==='limit'){
      if(o.side==='buy'&&m.ask<=o.limit)px=Math.min(o.limit,m.ask);
      else if(o.side==='sell'&&m.bid>=o.limit)px=Math.max(o.limit,m.bid);
    }else if(o.type==='stop'){
      if(o.side==='buy'&&m.ask>=o.stop)px=m.ask;
      else if(o.side==='sell'&&m.bid<=o.stop)px=m.bid;
    }else if(o.type==='trail'){
      const pct=o.trailMode==='pct';
      if(o.side==='sell'){
        if(m.bid>o.ext)o.ext=m.bid;
        const st=pct?o.ext*(1-o.trailVal/100):o.ext-o.trailVal;
        if(st>o.stop)o.stop=st;
        if(m.bid<=o.stop)px=m.bid;
      }else{
        if(m.ask<o.ext)o.ext=m.ask;
        const st=pct?o.ext*(1+o.trailVal/100):o.ext+o.trailVal;
        if(st<o.stop)o.stop=st;
        if(m.ask>=o.stop)px=m.ask;
      }
    }
    if(px!==null)execute(o,px);
  }
}
/* ---------- price alerts ---------- */
let alertArm=false;
function addAlert(sym,price){
  const m=M[sym];
  if(!(price>0)){toast('Enter an alert price','err');return false}
  if(Math.abs(price/m.price-1)<1e-6){toast('Choose a price different from the current price','err');return false}
  const dir=price>m.price?'above':'below';
  S.alerts.push({id:S.nextId++,sym,price,dir,ts:Date.now(),fired:null});
  dirty.alerts=dirty.lines=true;
  toast('Alert set: '+sym+(dir==='above'?' rises to ':' falls to ')+px2(price),'ok');
  save();return true;
}
function beep(){
  try{
    const C=window.AudioContext||window.webkitAudioContext;if(!C)return;
    const ctx=beep.ctx||(beep.ctx=new C()),o=ctx.createOscillator(),g=ctx.createGain();
    o.frequency.value=880;g.gain.value=.05;o.connect(g);g.connect(ctx.destination);o.start();o.stop(ctx.currentTime+.18);
  }catch(e){}
}
function checkAlerts(){
  for(const a of S.alerts){
    if(a.fired)continue;
    const p=M[a.sym].price;
    if((a.dir==='above'&&p>=a.price)||(a.dir==='below'&&p<=a.price)){
      a.fired=Date.now();dirty.alerts=dirty.lines=true;
      toast('Alert: '+a.sym+(a.dir==='above'?' rose to ':' fell to ')+px2(a.price),'ok');
      beep();save();
    }
  }
}
function setArm(on){
  alertArm=on;updateHint();
}
function updateHint(){
  const h=$('#chartHint');let t='';
  if(alertArm)t='Click the chart to place a price alert (Esc to cancel)';
  else if(DRW.tool!=='cursor')t=DR_TOOLS[DRW.tool];
  else if(T.type==='limit'||T.type==='stop')t='Click the chart to set the order price';
  h.textContent=t;h.hidden=!t;
}
function closePosition(sym){
  const p=S.pos[sym];if(!p)return;
  placeOrder({sym,side:p.qty>0?'sell':'buy',type:'market',qty:Math.abs(p.qty),reduceOnly:true,tag:'Close'});
}

/* ---------- chart ---------- */
const SR={},SUB={rsi:null,macd:null};let chart=null,eqChart=null,eqSeries=null,priceLines=[],posLine=null,trailLines=[],syncing=false;
const cur=()=>ensure(M[ui.sym],ui.tf);
function ema(a,n){const k=2/(n+1),o=[];let e=null;for(let i=0;i<a.length;i++){e=e===null?a[i].close:a[i].close*k+e*(1-k);if(i>=n-1)o.push({time:a[i].time,value:e})}return o}
function bb(a,n,mu){const u=[],m=[],l=[];for(let i=n-1;i<a.length;i++){let s=0;for(let j=i-n+1;j<=i;j++)s+=a[j].close;const mean=s/n;let v=0;for(let j=i-n+1;j<=i;j++)v+=(a[j].close-mean)**2;const sd=Math.sqrt(v/n),t=a[i].time;u.push({time:t,value:mean+mu*sd});m.push({time:t,value:mean});l.push({time:t,value:mean-mu*sd})}return {u,m,l}}
function emaVals(v,n){const k=2/(n+1),o=new Array(v.length);let e=null;for(let i=0;i<v.length;i++){e=e===null?v[i]:v[i]*k+e*(1-k);o[i]=e}return o}
function rsiSeries(a,n){
  const o=a.map(b=>({time:b.time}));
  if(a.length<=n)return o;
  let g=0,l=0;
  for(let i=1;i<=n;i++){const d=a[i].close-a[i-1].close;if(d>=0)g+=d;else l-=d}
  g/=n;l/=n;
  o[n]={time:a[n].time,value:l===0?100:100-100/(1+g/l)};
  for(let i=n+1;i<a.length;i++){
    const d=a[i].close-a[i-1].close;
    g=(g*(n-1)+Math.max(d,0))/n;l=(l*(n-1)+Math.max(-d,0))/n;
    o[i]={time:a[i].time,value:l===0?100:100-100/(1+g/l)};
  }
  return o;
}
function macdSeries(a){
  const MC=ui.ind.macd,c=a.map(b=>b.close),e12=emaVals(c,MC.f),e26=emaVals(c,MC.s),m=c.map((_,i)=>e12[i]-e26[i]),s=emaVals(m,MC.g);
  const L0=MC.s-1,S0=MC.s+MC.g-2;
  const upC=css('--up')+'99',dnC=css('--down')+'99',line=[],sig=[],hist=[];
  for(let i=0;i<a.length;i++){
    const t=a[i].time;
    line.push(i>=L0?{time:t,value:m[i]}:{time:t});
    sig.push(i>=S0?{time:t,value:s[i]}:{time:t});
    if(i>=S0){const h=m[i]-s[i];hist.push({time:t,value:h,color:h>=0?upC:dnC})}else hist.push({time:t});
  }
  return {line,sig,hist};
}
const volPt=b=>({time:b.time,value:b.volume,color:(b.close>=b.open?(chartPref().up||css('--up')):(chartPref().dn||css('--down')))+'66'});
const mainPt=b=>ui.type==='line'?{time:b.time,value:b.close}:b;
const MON_S=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
// chart times are shifted by OFF so the browser's local wall time shows on the axis; undo that before converting zones
function tzFormatter(full){
  return (t,type)=>{
    if(t&&typeof t==='object')return t.day+' '+MON_S[t.month-1]+(full?' '+t.year:'');
    const z=chartPref().tz;const zone=!z||z==='local'?Intl.DateTimeFormat().resolvedOptions().timeZone:z;
    const p={};const h12=!!chartPref().h12;new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'short',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:h12}).formatToParts(new Date((t-OFF)*1000)).forEach(x=>p[x.type]=x.value);
    const hm=p.hour+':'+p.minute+(h12&&p.dayPeriod?' '+p.dayPeriod:'');
    if(full)return p.day+' '+p.month+' '+p.year+' '+hm;
    return type>=3?hm:p.day+' '+p.month;
  };
}
function gridOn(){const C=chartPref(),m=C.grid===false?'none':C.gridMode||'both';return {v:m==='both'||m==='vert',h:m==='both'||m==='horz'}}
const scaleSide=()=>chartPref().scaleSide==='left'?'left':'right';
const lineC=()=>chartPref().scaleC||css('--line');
function chartOpts(){
  const C=chartPref(),side=scaleSide(),xh=C.xhC||'#758696',mg={top:(+C.mTop||0)/100,bottom:(+C.mBot||0)/100};
  const mode={log:1,percent:2}[C.scaleMode]||0;
  const ps={minimumWidth:50,scaleMargins:mg,mode,invertScale:!!C.invert,borderColor:lineC()};
  return {
    layout:{background:{type:'solid',color:chartPref().bg||css('--panel')},textColor:chartPref().txtC||css('--muted'),fontSize:+chartPref().txtSz||12,fontFamily:'-apple-system,BlinkMacSystemFont,"Trebuchet MS",Roboto,sans-serif'},
    grid:{vertLines:{color:(gridOn().v)?(chartPref().gridC||css('--grid')):'rgba(0,0,0,0)'},horzLines:{color:(gridOn().h)?(chartPref().gridC||css('--grid')):'rgba(0,0,0,0)'}},
    rightPriceScale:Object.assign({visible:side==='right'},ps),
    leftPriceScale:Object.assign({visible:side==='left'},ps),
    timeScale:{borderColor:lineC(),timeVisible:true,secondsVisible:false,rightOffset:+C.mRight||0,tickMarkFormatter:tzFormatter(false)},
    localization:{timeFormatter:tzFormatter(true)},
    crosshair:{mode:C.magnet?1:0,vertLine:{color:xh,labelBackgroundColor:xh},horzLine:{color:xh,labelBackgroundColor:xh}}
  };
}
function initChart(){
  if(!window.LightweightCharts){$('#chart').innerHTML='<div class="nolib">The charting library could not be loaded. Check your connection and reload.</div>';return}
  const el=$('#chart');
  chart=LightweightCharts.createChart(el,Object.assign({width:el.clientWidth,height:el.clientHeight},chartOpts()));
  new ResizeObserver(()=>{const w=el.clientWidth,h=el.clientHeight;if(w&&h){chart.applyOptions({width:w,height:h});renderOverlay()}}).observe(el);
  bindFuture(el.closest('.cplot')||el);
  chart.timeScale().subscribeVisibleLogicalRangeChange(growFuture);
  chart.subscribeCrosshairMove(p=>{if(!SR.main)return;showLegend(p.time?p.seriesData.get(SR.main):null)});
  chart.timeScale().subscribeVisibleLogicalRangeChange(r=>propagate(chart,r));
  chart.timeScale().subscribeVisibleLogicalRangeChange(()=>renderOverlay());
  // the zoom level (bar spacing) the user sets is kept for every symbol
  chart.timeScale().subscribeVisibleLogicalRangeChange(()=>{if(viewLock)return;const bs=chart.timeScale().options().barSpacing;if(bs>0)ui.zoom=bs});
  chart.subscribeClick(p=>{
    if(!p.point||!SR.main)return;
    const pr=SR.main.coordinateToPrice(p.point.y);if(pr==null)return;
    if(alertArm){addAlert(ui.sym,pr);setArm(false);renderAll(true);return}
    if(T.type==='market'||T.type==='trail')return;
    setSide('ticket',true); // the clicked price lands in the order ticket, so show it
    $(T.type==='limit'?'#limitPx':'#stopPx').value=pr.toFixed(PR());updateTicket();
  });
}
// buy/sell buttons on the chart and the position box, from the Trading settings
function applyChartChrome(){
  const C=chartPref();
  document.body.classList.toggle('no-pos',C.tPos===false);
  const qt=document.querySelector('.qtrade');if(qt)qt.hidden=C.btn===false;
  navbar(C);
  renderSessions();
}
// the three EMAs, from their settings
function emaSpecs(){return ['ema20','ema50','ema200'].map(k=>({k,n:ui.ind[k].n,name:'EMA '+ui.ind[k].n,c:ui.ind[k].c,w:ui.ind[k].w}))}
const indC=(k,f,def)=>ui.ind[k][f]||def;
function indName(k){const c=ui.ind[k];return k==='vol'?'Volume':k==='pivot'?'Pivot Points Standard':k==='bb'?'BB '+c.n+' '+c.k:k==='rsi'?'RSI '+c.n:k==='macd'?'MACD '+c.f+' '+c.s+' '+c.g:'EMA '+c.n}
function labelInds(){$$('#indBox input').forEach(i=>{const s=i.closest('label').querySelector('.iname');if(s)s.textContent=indName(i.dataset.i)})}
let viewLock=false; // true while the app itself sets the visible range
let pivDay=null; // the day the pivot lines were last built for
const LIVE={};
// values for the status line's indicator row at the hovered bar (or the last bar)
function indHtml(arr,t){
  if(!chartPref().lgInd||!arr.length)return '';
  const tt=t==null?arr[arr.length-1].time:t,I=ui.inds,out=[];
  const at=s=>{const p=s.find(x=>x.time===tt);return p?p.value:null};
  const add=(name,v)=>{if(v!=null)out.push('<span>'+name+'<b>'+px2(v)+'</b></span>')};
  for(const e of emaSpecs())if(indOn(e.k))add(e.name,at(ema(arr,e.n)));
  if(indOn('bb')){const B=ui.ind.bb,b=bb(arr,B.n,B.k);add('BB '+B.n+' up',at(b.u));add('BB '+B.n+' mid',at(b.m));add('BB '+B.n+' low',at(b.l))}
  return out.join('');
}
// time left until the current bar closes, shown under the last price on the price scale
function countdownText(){
  const nowS=Date.now()/1000+OFF,rem=Math.max(0,Math.ceil(bucketEnd(TF[ui.tf],nowS)-nowS));
  const h=Math.floor(rem/3600),m=Math.floor(rem%3600/60),s=rem%60,p2=n=>(n<10?'0':'')+n;
  return (h?h+':':'')+p2(m)+':'+p2(s);
}
function updateAxCount(){
  const el=$('#axCount');
  const arr=cur(),l=arr[arr.length-1];
  if(!chart||!SR.main||!l||!chartPref().countdown){el.hidden=true;return}
  const y=SR.main.priceToCoordinate(l.close);
  if(y==null||!isFinite(y)){el.hidden=true;return}
  const dr=$('#dsvg').getBoundingClientRect(),cr=$('.cplot').getBoundingClientRect();
  const W=dr.width;let aw=60;try{aw=chart.priceScale(scaleSide()).width()||60}catch(_){}
  const C=chartPref(),up=l.close>=l.open;
  const priceTxt=l.close.toFixed(PR()),timeTxt=countdownText();
  el.innerHTML='<div class="axp">'+priceTxt+'</div><div class="axt">'+timeTxt+'</div>';
  el.style.background=up?(C.up||css('--up')):(C.dn||css('--down'));
  // one box, the same width as the price label: its text plus padding, on the scale's edge
  const cx=updateAxCount.cx||(updateAxCount.cx=document.createElement('canvas').getContext('2d'));
  cx.font='12px '+getComputedStyle(el).fontFamily;
  const tw=Math.ceil(Math.max(cx.measureText(priceTxt).width,cx.measureText(timeTxt).width))+12;
  el.style.width=tw+'px';
  el.style.left=(dr.left-cr.left+(scaleSide()==='left'?3:W-aw+3))+'px';
  el.style.top=(dr.top-cr.top+y-9)+'px';
  el.hidden=false;
}
// price lines the settings can add: previous day close, day high / low, average close, bid / ask
// Pivot Points Standard: the levels of one day, from the day before it
const PIV_KEYS=['P','R1','S1','R2','S2','R3','S3','R4','S4','R5','S5'];
// TradingView's Pivot Points Standard formulas. H, L, C, O: the previous bar's high, low, close and open;
// Oc: the open of the current bar. Each type returns only the levels it draws.
function pivotFrom(H,Lo,C,O,Oc,t){
  const P=(H+Lo+C)/3,R=H-Lo;
  if(t==='fib')return {P,R1:P+.382*R,R2:P+.618*R,R3:P+R,S1:P-.382*R,S2:P-.618*R,S3:P-R};
  if(t==='woodie'){const W=(H+Lo+2*Oc)/4;return {P:W,R1:2*W-Lo,S1:2*W-H,R2:W+R,S2:W-R,R3:H+2*(W-Lo),S3:Lo-2*(H-W),R4:H+2*(W-Lo)+R,S4:Lo-2*(H-W)-R}}
  if(t==='classic')return {P,R1:2*P-Lo,S1:2*P-H,R2:P+R,S2:P-R,R3:P+2*R,S3:P-2*R,R4:P+3*R,S4:P-3*R};
  if(t==='dm'){const X=C===O?H+Lo+2*C:C>O?2*H+Lo+C:2*Lo+H+C;return {P:X/4,R1:X/2-Lo,S1:X/2-H}}
  if(t==='cam'){const k=1.1*R,R5=(H/Lo)*C;return {P,R1:C+k/12,S1:C-k/12,R2:C+k/6,S2:C-k/6,R3:C+k/4,S3:C-k/4,R4:C+k/2,S4:C-k/2,R5,S5:C-(R5-C)}}
  return {P,R1:2*P-Lo,S1:2*P-H,R2:P+R,S2:P-R,R3:2*P+(H-2*Lo),S3:2*P-(2*H-Lo),R4:3*P+(H-3*Lo),S4:3*P-(3*H-Lo),R5:4*P+(H-4*Lo),S5:4*P-(4*H-Lo)};
}
const pivNum=key=>key==='P'?0:+key.slice(1);
function pivotShown(S,key){const n=pivNum(key);return n===0?S.vP!==false:S['v'+n]!==false}
// each level has its own line width
function pivWidth(S,key){const n=pivNum(key);return n===0?S.wP:S['w'+n]}
// one value per bar for each level: the bars of each day carry that day's pivots (from the day before)
function pivotSeries(arr,S){
  const day=t=>Math.floor(t/86400),days=[];
  for(const b of arr){const d=day(b.time),g=days[days.length-1];if(!g||g.d!==d)days.push({d,bars:[b]});else g.bars.push(b)}
  const out={};for(const k of PIV_KEYS)out[k]=[];
  const from=Math.max(1,S.hist===false?days.length-1:days.length-(+S.back||15));
  for(let i=from;i<days.length;i++){
    const pr=days[i-1].bars,H=Math.max(...pr.map(b=>b.high)),Lo=Math.min(...pr.map(b=>b.low));
    const lv=pivotFrom(H,Lo,pr[pr.length-1].close,pr[0].open,days[i].bars[0].open,S.t);
    for(const b of days[i].bars)for(const k of Object.keys(lv))out[k].push({time:b.time,value:lv[k]});
  }
  return out;
}
// an indicator is drawn when it is switched on and the current timeframe is ticked in its Visibility tab
function indOn(k){return !!ui.inds[k]&&((ui.ind[k]||{}).vis||{})[ui.tf]!==false}
function liveLevels(){
  const C=chartPref(),arr=cur(),out=[],L=arr[arr.length-1];
  if(!L)return out;
  const day=t=>Math.floor(t/86400),today=day(L.time);
  const add=(key,price,color,style,title,w)=>{if(price>0&&isFinite(price))out.push({key,price,color,style,title,w})};
  if(C.prevDay){let pc=null;for(let i=arr.length-1;i>=0;i--){if(day(arr[i].time)<today){pc=arr[i].close;break}}if(pc!=null)add('prev',pc,css('--muted'),2,'Prev close')}
  if(C.dayHL){let hi=-Infinity,lo=Infinity;for(let i=arr.length-1;i>=0&&day(arr[i].time)===today;i--){hi=Math.max(hi,arr[i].high);lo=Math.min(lo,arr[i].low)}add('dhi',hi,css('--up'),2,'Day high');add('dlo',lo,css('--down'),2,'Day low')}
  if(C.avgC){let s=0;for(const b of arr)s+=b.close;add('avg',s/arr.length,css('--c3'),2,'Avg close')}
  if(C.bidAsk&&M[ui.sym]){add('bid',M[ui.sym].bid,css('--down'),3,'Bid');add('ask',M[ui.sym].ask,css('--up'),3,'Ask')}
  return out;
}
// keep the live price lines on the latest values (called on every render)
function updateLiveLines(){
  if(!SR.main)return;
  for(const lv of liveLevels()){const l=LIVE[lv.key];if(l)l.applyOptions({price:lv.price})}
}
// chart navigation buttons (zoom, scroll, reset), shown from the Scales and lines settings
function navbar(C){
  const host=$('#chart').parentElement;if(!host)return;
  if(getComputedStyle(host).position==='static')host.style.position='relative';
  let nb=$('#navbar');
  if(!nb){
    nb=document.createElement('div');nb.id='navbar';nb.setAttribute('role','toolbar');nb.setAttribute('aria-label','Chart navigation');
    const mk=(id,label,glyph,fn)=>{const b=document.createElement('button');b.type='button';b.id=id;b.title=label;b.setAttribute('aria-label',label);b.textContent=glyph;b.addEventListener('click',()=>{if(chart)fn(chart.timeScale())});nb.appendChild(b)};
    mk('navOut','Zoom out','−',t=>t.applyOptions({barSpacing:Math.max(0.5,t.options().barSpacing/1.25)}));
    mk('navIn','Zoom in','+',t=>t.applyOptions({barSpacing:Math.min(60,t.options().barSpacing*1.25)}));
    mk('navBack','Scroll back','‹',t=>t.scrollToPosition(t.scrollPosition()-5,false));
    mk('navFwd','Scroll forward','›',t=>t.scrollToPosition(t.scrollPosition()+5,false));
    mk('navReset','Reset view','↺',t=>t.resetTimeScale());
    host.appendChild(nb);
  }
  nb.hidden=!C.navOn;
  nb.dataset.pos=C.navPos||'center';nb.dataset.size=C.navSize||'medium';
  const show={navOut:C.navZoom,navIn:C.navZoom,navBack:C.navScroll,navFwd:C.navScroll,navReset:C.navReset};
  for(const id in show)nb.querySelector('#'+id).hidden=!show[id];
}
// symbol watermark: a faint text layer above the chart canvas
function wmark(C){
  const host=$('#chart').parentElement;if(!host)return;
  if(getComputedStyle(host).position==='static')host.style.position='relative';
  let w=$('#wmark');
  if(!w){w=document.createElement('div');w.id='wmark';w.setAttribute('aria-hidden','true');host.appendChild(w)}
  w.textContent=ui.sym||'';w.style.color=C.wmC||'#b2b5be';w.hidden=!C.wmOn;
}
// empty time points after the last bar, so the time scale labels and grids the space to the right of the latest candle.
// They are hidden while the user drags the chart and come back when the drag ends.
let FUT_N=40,FUT_GROW=false;
let FUT_SHOWN=true;
function mainPts(arr){
  const C=chartPref(),clr='rgba(0,0,0,0)',upB=C.up||css('--up'),dnB=C.dn||css('--down');
  const bodyUp=C.bodyOn===false?clr:upB,bodyDn=C.bodyOn===false?clr:dnB;
  const borUp=C.borOn===false?clr:(C.borUp||upB),borDn=C.borOn===false?clr:(C.borDn||dnB);
  const wkUp=C.wickOn===false?clr:(C.wickUp||upB),wkDn=C.wickOn===false?clr:(C.wickDn||dnB);
  return ui.type==='candle'&&C.prev?arr.map((b,i)=>{const pc=i?arr[i-1].close:b.open,u=b.close>=pc;return {time:b.time,open:b.open,high:b.high,low:b.low,close:b.close,color:u?bodyUp:bodyDn,borderColor:u?borUp:borDn,wickColor:u?wkUp:wkDn}}):arr.map(mainPt);
}
function setFuture(on){
  if(!chart||!SR.main)return;
  const arr=cur(),r=chart.timeScale().getVisibleLogicalRange();
  SR.main.setData(on?mainPts(arr).concat(futurePts(arr)):mainPts(arr));
  FUT_SHOWN=on;
  if(r)chart.timeScale().setVisibleLogicalRange(r);
}
// the time scale keeps extending to the right: when the view reaches the end of the empty points, more are added
function growFuture(r){
  if(!r||!SR.main||FUT_GROW)return;
  const arr=cur();if(arr.length<2)return;
  const need=Math.ceil(r.to-(arr.length-1))+60;
  if(need<=FUT_N-40)return;
  FUT_GROW=true;
  try{
    FUT_N=Math.min(Math.max(FUT_N*2,need+100),200000);
    if(FUT_SHOWN)setFuture(true);
  }finally{FUT_GROW=false}
}
function bindFuture(el){
  let down=null,moved=false;
  el.addEventListener('pointerdown',e=>{if(e.button===0||e.pointerType==='touch'){down={x:e.clientX,y:e.clientY};moved=false}});
  el.addEventListener('pointermove',e=>{
    if(!down||moved)return;
    if(Math.hypot(e.clientX-down.x,e.clientY-down.y)>4){moved=true;if(FUT_SHOWN)setFuture(false)}
  });
  const end=()=>{down=null;if(!FUT_SHOWN)setFuture(true)};
  window.addEventListener('pointerup',end);
  window.addEventListener('pointercancel',end);
}
// trading hours: NSE 9:15 to 15:30 IST, Monday to Friday; forex trades every weekday.
// chart times are local wall-clock values (unix + OFF), so the session test works on UTC instants.
function inSession(unix,step){
  const wd=new Date(unix*1000).getUTCDay();
  if(wd===0||wd===6)return false;
  if(step>=86400||MODE!=='in')return true;
  const ist=new Date((unix+19800)*1000),m=ist.getUTCHours()*60+ist.getUTCMinutes();
  return m+step/60>555&&m<930;
}
// the rest of the last bar's trading day, so pivot lines run across the whole session
function dayPts(arr){
  if(arr.length<2)return [];
  const d=[];for(let i=Math.max(1,arr.length-50);i<arr.length;i++)d.push(arr[i].time-arr[i-1].time);
  d.sort((x,y)=>x-y);
  const step=d[d.length>>1]||60,last=arr[arr.length-1].time,day=Math.floor(last/86400),out=[];
  for(let t=last+step;Math.floor(t/86400)===day&&out.length<2000;t+=step)if(inSession(t-OFF,step))out.push(t);
  return out;
}
function extendLine(pts,times){
  if(!pts.length||!times.length)return pts;
  const v=pts[pts.length-1].value;
  return pts.concat(times.map(t=>({time:t,value:v})));
}
function futurePts(arr){
  if(arr.length<2)return [];
  const d=[];for(let i=Math.max(1,arr.length-50);i<arr.length;i++)d.push(arr[i].time-arr[i-1].time);
  d.sort((x,y)=>x-y);
  const step=d[d.length>>1]||60;
  let t=arr[arr.length-1].time;const out=[];
  for(let guard=0;out.length<FUT_N&&guard<FUT_N*2000;guard++){
    t+=step;
    if(inSession(t-OFF,step))out.push({time:t});
  }
  return out;
}
function rebuild(){
  if(!chart)return;
  for(const k in SR){if(SR[k]){chart.removeSeries(SR[k]);SR[k]=null}}
  for(const k in LIVE)delete LIVE[k];
  priceLines=[];posLine=null;trailLines=[];
  const arr=cur(),C=chartPref(),clr='rgba(0,0,0,0)',upB=C.up||css('--up'),dnB=C.dn||css('--down');
  const bodyUp=C.bodyOn===false?clr:upB,bodyDn=C.bodyOn===false?clr:dnB;
  const borUp=C.borOn===false?clr:(C.borUp||upB),borDn=C.borOn===false?clr:(C.borDn||dnB);
  const wkUp=C.wickOn===false?clr:(C.wickUp||upB),wkDn=C.wickOn===false?clr:(C.wickDn||dnB);
  const lm=chartPref().lastMode;const pf={priceFormat:{type:'price',precision:PR(),minMove:MM()},priceLineVisible:lm==='valueLine'||lm==='line',lastValueVisible:(lm==='valueLine'||lm==='value')&&!chartPref().countdown,priceScaleId:scaleSide()};
  chart.applyOptions(chartOpts());
  chart.priceScale(scaleSide()).applyOptions({scaleMargins:{top:.08,bottom:ui.inds.vol?.24:.08}});
  if(ui.inds.vol&&chartPref().vol){
    SR.volS=chart.addHistogramSeries({priceFormat:{type:'volume'},priceScaleId:'vol',lastValueVisible:false,priceLineVisible:false});
    chart.priceScale('vol').applyOptions({scaleMargins:{top:.8,bottom:0}});
    SR.volS.setData(arr.map(volPt));
  }
  const lo={priceLineVisible:false,lastValueVisible:false,crosshairMarkerVisible:false,lineWidth:1,priceScaleId:scaleSide()};
  if(indOn('bb')){
    const B=ui.ind.bb,b=bb(arr,B.n,B.k),bc=indC('bb','c',css('--c3'));
    SR.bbU=chart.addLineSeries(Object.assign({},lo,{color:bc,lineWidth:B.w}));SR.bbU.setData(b.u);
    SR.bbM=chart.addLineSeries(Object.assign({},lo,{color:bc,lineWidth:B.w,lineStyle:2}));SR.bbM.setData(b.m);
    SR.bbL=chart.addLineSeries(Object.assign({},lo,{color:bc,lineWidth:B.w}));SR.bbL.setData(b.l);
  }
  if(indOn('pivot')){
    const S=ui.ind.pivot,PV=pivotSeries(arr,S);
    for(const k of PIV_KEYS){
      if(!pivotShown(S,k)||!PV[k].length)continue;
      const col=k==='P'?S.pc:k[0]==='R'?S.rc:S.sc;
      SR['pv_'+k]=chart.addLineSeries({color:col,lineWidth:pivWidth(S,k),priceLineVisible:false,lastValueVisible:S.lb!==false,crosshairMarkerVisible:false,title:S.lb!==false?k:'',priceScaleId:scaleSide()});
      SR['pv_'+k].setData(extendLine(PV[k],dayPts(arr)));
    }
    pivDay=arr.length?Math.floor(arr[arr.length-1].time/86400):null;
  }
  if(ui.type==='candle')SR.main=chart.addCandlestickSeries(Object.assign({upColor:bodyUp,downColor:bodyDn,borderUpColor:borUp,borderDownColor:borDn,wickUpColor:wkUp,wickDownColor:wkDn},pf));
  else if(ui.type==='bar')SR.main=chart.addBarSeries(Object.assign({upColor:bodyUp,downColor:bodyDn},pf));
  else SR.main=chart.addAreaSeries(Object.assign({lineColor:css('--accent'),topColor:css('--accent-a'),bottomColor:'rgba(0,0,0,0)',lineWidth:2},pf));
  SR.main.setData(mainPts(arr).concat(futurePts(arr)));
  FUT_SHOWN=true;
  const lg=$('#legend');if(lg){lg.style.display=C.legend===false?'none':'';lg.style.background=C.lgBg?(C.lgBgC||css('--panel')):''}
  wmark(C);
  applyChartChrome();
  for(const e of emaSpecs())if(indOn(e.k)){SR[e.k]=chart.addLineSeries(Object.assign({},lo,{color:e.c,lineWidth:e.w}));SR[e.k].setData(ema(arr,e.n))}
  const n=arr.length,rng={from:Math.max(0,n-120),to:n+8};
  viewLock=true;
  try{chart.timeScale().setVisibleLogicalRange(rng);if(ui.zoom>0)chart.timeScale().applyOptions({barSpacing:ui.zoom})}finally{viewLock=false}
  rebuildSubs(arr,chart.timeScale().getVisibleLogicalRange()||rng);
  dirty.lines=true;syncLines();showLegend(null);
}
/* RSI and MACD sub-charts (separate synced charts, one per indicator) */
const setRsiLbl=p=>{$('#rsiLbl').textContent=indName('rsi')+(p&&p.value!==undefined?'  '+p.value.toFixed(1):'')};
const setMacdLbl=(m,s)=>{$('#macdLbl').textContent=indName('macd')+(m&&m.value!==undefined?'  '+m.value.toFixed(PR()+1)+' / '+(s&&s.value!==undefined?s.value.toFixed(PR()+1):'–'):'')};
function destroySubs(){
  ['rsi','macd'].forEach(k=>{const s=SUB[k];if(s){s.ro.disconnect();s.chart.remove();SUB[k]=null}});
}
function propagate(src,r){
  if(syncing||!r)return;
  syncing=true;
  try{
    const all=[chart];['rsi','macd'].forEach(k=>{if(SUB[k])all.push(SUB[k].chart)});
    all.forEach(c=>{if(c!==src)c.timeScale().setVisibleLogicalRange(r)});
  }finally{syncing=false}
}
function rebuildSubs(arr,range){
  destroySubs();
  const want=['rsi','macd'].filter(k=>indOn(k));
  $('#subs').hidden=!want.length;
  $('#rsiBox').hidden=!indOn('rsi');$('#macdBox').hidden=!indOn('macd');
  chart.applyOptions({timeScale:{visible:!want.length}});
  want.forEach((k,idx)=>{
    const el=$('#'+k+'Box .plot'),o=chartOpts();
    o.timeScale.visible=idx===want.length-1;
    const c=LightweightCharts.createChart(el,Object.assign({width:el.clientWidth||300,height:el.clientHeight||104},o));
    const pf={priceFormat:{type:'price',precision:PR(),minMove:MM()},priceLineVisible:false};
    const s={chart:c};
    if(k==='rsi'){
      s.line=c.addLineSeries(Object.assign({color:indC('rsi','c',css('--accent')),lineWidth:ui.ind.rsi.w,lastValueVisible:true,autoscaleInfoProvider:()=>({priceRange:{minValue:0,maxValue:100}})},pf));
      [70,30].forEach(v=>s.line.createPriceLine({price:v,color:css('--muted'),lineWidth:1,lineStyle:2,axisLabelVisible:false,title:''}));
      s.line.setData(rsiSeries(arr,ui.ind.rsi.n));
    }else{
      const md=macdSeries(arr);
      s.hist=c.addHistogramSeries({priceFormat:{type:'price',precision:PR(),minMove:MM()},priceLineVisible:false,lastValueVisible:false});
      s.line=c.addLineSeries(Object.assign({color:indC('macd','c',css('--accent')),lineWidth:ui.ind.macd.w,lastValueVisible:false},pf));
      s.sig=c.addLineSeries(Object.assign({color:indC('macd','sc',css('--c1')),lineWidth:ui.ind.macd.w,lastValueVisible:false},pf));
      s.hist.setData(md.hist);s.line.setData(md.line);s.sig.setData(md.sig);
    }
    s.ro=new ResizeObserver(()=>{const w=el.clientWidth,h=el.clientHeight;if(w&&h)c.applyOptions({width:w,height:h})});
    s.ro.observe(el);
    c.timeScale().subscribeVisibleLogicalRangeChange(r=>propagate(c,r));
    c.timeScale().setVisibleLogicalRange(range);
    SUB[k]=s;
  });
  if(SUB.rsi){const r=rsiSeries(arr,ui.ind.rsi.n);setRsiLbl(r[r.length-1])}
  if(SUB.macd){const md=macdSeries(arr);setMacdLbl(md.line[md.line.length-1],md.sig[md.sig.length-1])}
}
function chartTick(){
  if(!chart||!SR.main)return;
  const arr=cur(),l=arr[arr.length-1];
  if(!l)return;
  // with empty future points after the last bar, update() would reject the live bar as older, so the candles are set again
  if(FUT_SHOWN)setFuture(true);
  else SR.main.update(mainPt(l));
  if(indOn('pivot')){const d=Math.floor(l.time/86400);if(d!==pivDay)rebuild()} // new day: the pivots move
  if(SR.volS)SR.volS.update(volPt(l));
  const last=a=>a[a.length-1];
  for(const e of emaSpecs())if(SR[e.k])SR[e.k].update(last(ema(arr,e.n)));
  if(SR.bbU){const B=ui.ind.bb,b=bb(arr,B.n,B.k);SR.bbU.update(last(b.u));SR.bbM.update(last(b.m));SR.bbL.update(last(b.l))}
  if(SUB.rsi){const r=last(rsiSeries(arr,ui.ind.rsi.n));SUB.rsi.line.update(r);setRsiLbl(r)}
  if(SUB.macd){const md=macdSeries(arr),ml=last(md.line),sg=last(md.sig);SUB.macd.line.update(ml);SUB.macd.sig.update(sg);SUB.macd.hist.update(last(md.hist));setMacdLbl(ml,sg)}
}
const SYMB=()=>'<b class="lsym">'+ui.sym+'</b>';
// "(+change, +pct%)" for the day: live price vs the previous day's close (not affected by crosshair hover)
function dayHtml(){
  const m=M[ui.sym];if(!m||!(m.prev>0))return '';
  const d=m.price-m.prev,p=(m.price/m.prev-1)*100;
  return '<span class="'+cls(d)+'">('+(d>=0?'+':'-')+px2(Math.abs(d))+', '+spct(p)+')</span>';
}
const fvol=v=>v>=1e9?(v/1e9).toFixed(2)+'B':v>=1e6?(v/1e6).toFixed(2)+'M':v>=1e3?(v/1e3).toFixed(1)+'K':String(Math.round(v));
function volHtml(arr,time){
  if(MODE==='fx')return ''; // spot FX has no real volume
  let i=arr.length-1;
  if(time!==undefined){let lo=0,hi=arr.length-1;i=-1;while(lo<=hi){const mid=(lo+hi)>>1;if(arr[mid].time===time){i=mid;break}if(arr[mid].time<time)lo=mid+1;else hi=mid-1}}
  const v=i>=0?arr[i].volume:0;
  return '<span>Vol<b>'+(v>0?fvol(v):'–')+'</b></span>';
}
function showLegend(d){
  const arr=cur(),l=arr[arr.length-1],box=$('#legend');
  if(!l){box.innerHTML=SYMB()+'<span>Loading…</span>';return}
  let o,h,lo,c,t;
  if(d&&d.open!==undefined){o=d.open;h=d.high;lo=d.low;c=d.close;t=d.time}
  else if(d&&d.value!==undefined){c=d.value;t=d.time}
  else{o=l.open;h=l.high;lo=l.low;c=l.close}
  const C=chartPref(),day=C.lgDay===false?'':dayHtml(),vol=C.lgVol===false?'':volHtml(arr,t);
  const si=SYMS.find(i=>i.s===ui.sym),title=C.lgTitle==='hidden'?'':C.lgTitle==='name'&&si?'<b class="lsym">'+si.n+'</b>':SYMB();
  if(ui.type==='line'||o===undefined){box.innerHTML=title+(C.lgOhlc===false?'':'<span>Close<b>'+px2(c)+'</b></span>')+vol+day+indHtml(arr,t);return}
  const cp=o>0?(c/o-1)*100:0; // candle % change (close vs open)
  const ohlc=C.lgOhlc===false?'':'<span>O<b>'+px2(o)+'</b></span><span>H<b>'+px2(h)+'</b></span><span>L<b>'+px2(lo)+'</b></span><span>C<b>'+px2(c)+'</b></span>';
  box.innerHTML=title+ohlc+vol+(C.lgChg===false?'':'<b class="'+cls(cp)+'" style="margin:0">'+spct(cp)+'</b>')+day+indHtml(arr,t);
}
function syncLines(){
  if(!SR.main||!dirty.lines)return;
  dirty.lines=false;
  priceLines.forEach(l=>{try{SR.main.removePriceLine(l)}catch(e){}});priceLines=[];posLine=null;trailLines=[];
  for(const k in LIVE)delete LIVE[k];
  const p=S.pos[ui.sym];
  if(p&&chartPref().tPos){posLine=SR.main.createPriceLine({price:p.avg,color:p.qty>0?css('--accent'):css('--down'),lineWidth:1,lineStyle:0,axisLabelVisible:true,title:''});priceLines.push(posLine);updatePosLine()}
  for(const k in LINE_BY_OID)delete LINE_BY_OID[k];
  if(chartPref().tOrd)S.orders.filter(o=>o.sym===ui.sym).forEach(o=>{
    // stop-loss lines are orange and take-profit lines green, both solid; the other order lines stay dotted
    const sl=o.reduceOnly&&o.tag==='Stop loss',tp=o.reduceOnly&&o.tag==='Take profit';
    const line=SR.main.createPriceLine({price:o.type==='limit'?o.limit:o.stop,color:sl?css('--c1'):tp?css('--up'):o.reduceOnly?css('--c1'):(o.side==='buy'?css('--accent'):css('--down')),lineWidth:1,lineStyle:sl||tp||!o.reduceOnly?0:1,axisLabelVisible:true,title:''});
    priceLines.push(line);LINE_BY_OID[o.id]=line;
    if(o.type==='trail')trailLines.push({o,line});
  });
  liveLevels().forEach(lv=>{const l=SR.main.createPriceLine({price:lv.price,color:lv.color,lineWidth:lv.w||1,lineStyle:lv.style,axisLabelVisible:true,title:lv.title});priceLines.push(l);LIVE[lv.key]=l});
  if(chartPref().tAlert)S.alerts.filter(a=>a.sym===ui.sym&&!a.fired).forEach(a=>{
    priceLines.push(SR.main.createPriceLine({price:a.price,color:css('--c2'),lineWidth:1,lineStyle:3,axisLabelVisible:true,title:'Alert'}));
  });
}
function updatePosLine(){
  trailLines.forEach(t=>{try{t.line.applyOptions({price:t.o.stop})}catch(e){}});
  const p=S.pos[ui.sym];if(!p||!posLine)return;
  const pl=(M[ui.sym].price-p.avg)*p.qty*uf(ui.sym);
  posLine.applyOptions({title:'',color:p.qty>0?css('--accent'):css('--down')});
}

/* equity chart */
function initEq(){
  if(eqChart||!window.LightweightCharts)return;
  const el=$('#eqChart');if(!el.clientWidth)return;
  eqChart=LightweightCharts.createChart(el,Object.assign({width:el.clientWidth,height:el.clientHeight},chartOpts()));
  eqSeries=eqChart.addAreaSeries({lineColor:css('--accent'),topColor:css('--accent-a'),bottomColor:'rgba(0,0,0,0)',lineWidth:2,priceFormat:{type:'price',precision:2,minMove:.01/*EQ*/}});
  eqSeries.setData(S.eq.map(e=>({time:e.t,value:e.v})));
  eqChart.timeScale().fitContent();
  new ResizeObserver(()=>{const w=el.clientWidth,h=el.clientHeight;if(w&&h)eqChart.applyOptions({width:w,height:h})}).observe(el);
}

/* ---------- watchlist ---------- */
const wiEls={};
const activeList=()=>ui.lists.find(l=>l.id===ui.activeList)||ui.lists[0];
// rows shown in the watchlist: the list's saved (manual) order, or a display sort chosen from the column headers
const listSyms=()=>{
  const L=activeList();
  const a=L.syms.map(s=>SYMS.find(i=>i.s===s)).filter(Boolean);
  const k=ui.sort&&ui.sort.k,d=ui.sort?ui.sort.d:1;
  if(k&&k!=='manual'){
    const val=i=>{const m=M[i.s];if(!m)return 0;return k==='sym'?i.s:k==='last'?m.price:(m.price/m.prev-1)};
    a.sort((x,y)=>{const A=val(x),B=val(y);return (typeof A==='string'?A.localeCompare(B):A-B)*d});
  }
  return a;
};
function buildWatch(){
  const box=$('#wl');box.innerHTML='';
  listSyms().forEach(i=>{
    const b=document.createElement('button');b.type='button';b.className='wi';b.dataset.sym=i.s;
    b.title=i.n;b.setAttribute('aria-label',i.s+' '+i.n);
    b.innerHTML='<span class="wgrip" title="Drag to reorder" aria-hidden="true">⋮</span><span class="l"><b>'+i.s+'</b></span><span class="r"><span class="px"></span><span class="chg"></span><span class="wdel" role="button" tabindex="0" title="Remove from this list" aria-label="Remove '+i.s+' from this list"><svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></span></span>';
    b.addEventListener('click',()=>{if(dragMoved){dragMoved=false;return}setSymbol(i.s)});
    b.querySelector('.wdel').addEventListener('click',e=>{e.stopPropagation();e.preventDefault();removeFromList(i.s)});
    const g=b.querySelector('.wgrip');
    g.addEventListener('click',e=>e.stopPropagation());
    g.addEventListener('pointerdown',e=>{if(ui.sort.k!=='manual')return;e.preventDefault();e.stopPropagation();startDrag(b)});
    box.appendChild(b);wiEls[i.s]={b,px:b.querySelector('.px'),chg:b.querySelector('.chg')};
  });
  box.classList.toggle('sorted',ui.sort.k!=='manual');
  renderSortHead();
}
// drag a row by its grip: tracked on the whole page, so it keeps working while the row moves in the list
let dragRow=null,dragMoved=false;
function startDrag(b){
  dragRow=b;dragMoved=false;b.classList.add('drag');
  addEventListener('pointermove',onDragMove);addEventListener('pointerup',endDrag);addEventListener('pointercancel',endDrag);
}
function onDragMove(e){if(dragRow)moveDragRow(e.clientY)}
function endDrag(){
  if(!dragRow)return;
  dragRow.classList.remove('drag');dragRow=null;
  removeEventListener('pointermove',onDragMove);removeEventListener('pointerup',endDrag);removeEventListener('pointercancel',endDrag);
  if(dragMoved)saveManualOrder();
}
// move the dragged row to the position under the pointer
function moveDragRow(y){
  const box=$('#wl');
  const rows=[...box.querySelectorAll('.wi')].filter(r=>r!==dragRow);
  const before=rows.find(r=>{const bx=r.getBoundingClientRect();return y<bx.top+bx.height/2})||null;
  if(before!==dragRow.nextSibling){box.insertBefore(dragRow,before);dragMoved=true}
}
// the saved order follows the rows as they are now on screen (symbols not shown stay where they were, at the end)
function saveManualOrder(){
  const L=activeList();
  const shown=[...$('#wl').querySelectorAll('.wi')].map(r=>r.dataset.sym);
  L.syms=shown.concat(L.syms.filter(s=>!shown.includes(s)));
  save();
}
// column headers: click to sort (ascending, descending, then back to manual order)
function sortBy(k){
  const cur=ui.sort||{k:'manual',d:1},first=k==='sym'?1:-1;
  if(cur.k!==k)ui.sort={k,d:first};
  else if(cur.d===first)ui.sort={k,d:-first};
  else ui.sort={k:'manual',d:1};
  buildWatch();renderWatch();save();
}
function renderSortHead(){
  const k=ui.sort?ui.sort.k:'manual',d=ui.sort?ui.sort.d:1;
  $('#wlReset').disabled=k==='manual';
  document.querySelectorAll('#wlHead button[data-k]').forEach(b=>{
    const on=b.dataset.k===k;
    b.setAttribute('aria-sort',on?(d>0?'ascending':'descending'):'none');
    b.dataset.arrow=on?(d>0?'▲':'▼'):'';
  });
}
/* ---------- watchlists: lists, import / export ---------- */
// Text format, one symbol per line, as TradingView writes it: NSE:RELIANCE-EQ (India) or FX:EURUSD (forex).
// Blank lines and lines starting with # are ignored.
function parseListLine(line){
  const m=/^(?:([A-Za-z]+):)?([A-Za-z0-9-]{1,20}?)(?:-EQ)?$/i.exec(line);
  if(!m)return null;
  const ex=(m[1]||'').toUpperCase(),base=m[2].toUpperCase();
  if(MODE==='fx')return /^[A-Z]{6}$/.test(base)&&(!ex||ex==='FX')?{s:base,y:base+'=X'}:null;
  if(ex&&ex!=='NSE')return null;
  return {s:base,y:base+'.NS'};
}
// redraw the list, its name and the menu after any change to the lists
function refreshWatch(){
  buildWatch();renderWatch();renderListMenu();save();renderWM();
}
function renderListMenu(){
  const L=activeList();
  $('#wlNameTxt').textContent=L.name;
  const box=$('#wlLists');box.innerHTML='';
  for(const l of ui.lists){
    const b=document.createElement('button');b.type='button';b.setAttribute('role','menuitemradio');
    const on=l.id===L.id;b.setAttribute('aria-checked',String(on));b.className='wlitem'+(on?' on':'');
    const tk=document.createElement('span');tk.className='tick';tk.textContent=on?'✓':'';
    const nm=document.createElement('span');nm.textContent=l.name+' ('+l.syms.length+')';
    b.append(tk,nm);
    b.onclick=()=>{closeListMenu();switchList(l.id)};
    box.appendChild(b);
  }
}
function switchList(id){
  if(!ui.lists.some(l=>l.id===id))return;
  ui.activeList=id;
  const fresh=listSyms().some(i=>!M[i.s]);
  refreshWatch();
  if(fresh)pollQuotes(false).then(()=>renderWatch()).catch(()=>{});
}
function closeListMenu(){$('#wlPop').hidden=true;$('#wlName').setAttribute('aria-expanded','false')}
function createList(){
  const name=(prompt('Name for the new list','New list')||'').trim();
  if(!name)return;
  const id='l'+Date.now().toString(36);
  ui.lists.push({id,name,syms:[]});
  switchList(id);
  toast('Created list "'+name+'"','ok');
}
function renameList(){
  const L=activeList();
  const name=(prompt('Rename list',L.name)||'').trim();
  if(!name||name===L.name)return;
  L.name=name;
  refreshWatch();
  toast('Renamed to "'+name+'"','ok');
}
function clearList(){
  const L=activeList(),n=L.syms.length;
  if(!n){toast('"'+L.name+'" is already empty','');return}
  if(!confirm('Remove all '+n+' symbols from "'+L.name+'"? They stay available in other lists and the chart keeps working.'))return;
  L.syms=[];
  refreshWatch();
  toast('Cleared "'+L.name+'"','ok');
}
function removeFromList(s){
  const L=activeList();
  L.syms=L.syms.filter(x=>x!==s);
  refreshWatch();
  toast('Removed '+s+' from "'+L.name+'"','');
}
function deleteList(){
  const L=activeList();
  if(ui.lists.length<=1){toast('You need at least one list','err');return}
  if(!confirm('Delete the list "'+L.name+'"? Its symbols stay in the app, only the list is removed.'))return;
  ui.lists=ui.lists.filter(l=>l.id!==L.id);
  ui.activeList=ui.lists[0].id;
  refreshWatch();
  toast('Deleted "'+L.name+'"','ok');
}
async function importList(text){
  const L=activeList(),inList=new Set(L.syms),have=new Set(SYMS.map(i=>i.s));
  const cand=[],known=[];let bad=0;
  for(const raw of text.split(/\r?\n/)){
    const line=raw.trim();if(!line||line.startsWith('#'))continue;
    const p=parseListLine(line);
    if(!p){bad++;continue}
    if(inList.has(p.s)||known.some(x=>x.s===p.s)||cand.some(x=>x.s===p.s))continue;
    if(have.has(p.s))known.push(p);else cand.push(p);
  }
  if(!cand.length&&!known.length){toast(bad?'No valid symbols in that file':'Nothing new to add','err');return}
  const q={};
  for(let i=0;i<cand.length;i+=20)Object.assign(q,await api('/api/quotes?symbols='+cand.slice(i,i+20).map(p=>p.y).join(',')));
  const ok=cand.filter(p=>q[p.y]&&q[p.y].price>0),nf=cand.filter(p=>!ok.includes(p));
  if(!ok.length&&!known.length){toast('None of the symbols in that file were found','err');return}
  ok.forEach(p=>{ui.custom=(ui.custom||[]).concat([{s:p.s,y:p.y,n:p.s}]);SYMS.push(mkSym(p.s,p.s,p.y))});
  known.concat(ok).forEach(p=>L.syms.push(p.s));
  if(ok.length)await pollQuotes(false); // creates the market data for the new symbols
  refreshWatch();
  const added=known.length+ok.length;
  let msg='Added '+added+' symbol'+(added===1?'':'s')+' to "'+L.name+'"';
  if(nf.length)msg+=' · not found: '+nf.map(p=>p.s).join(', ');
  if(bad)msg+=' · skipped '+bad+' invalid line'+(bad===1?'':'s');
  toast(msg,nf.length||bad?'':'ok');
}
function exportList(){
  const lines=listSyms().map(i=>MODE==='fx'?'FX:'+i.s:'NSE:'+i.s+'-EQ');
  if(!lines.length){toast('This list is empty','err');return}
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([lines.join('\n')+'\n'],{type:'text/plain'}));
  a.download=activeList().name.replace(/[^\w-]+/g,'_')+'.txt';
  document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  toast('Exported '+lines.length+' symbol'+(lines.length===1?'':'s'),'ok');
}
// one place that sets the quantity everywhere (Trade panel, chart box, popover)
// size the chart quantity box to its value (works in every browser)
function fitQty(){const el=$('#qQty');if(el)el.style.width='calc('+Math.max(3,String(el.value||'0').length)+'ch + 20px)'} // room for padding and border
// last quantity typed or chosen for each symbol, kept in the saved state
function rememberQty(v){ui.qtys=ui.qtys||{};ui.qtys[ui.sym]=v;save()}
function setQty(v){
  const i=M[ui.sym].info,n=Math.max(0,Number(Number(v).toFixed(decs(i.step))));
  for(const id of ['#qty','#qQty','#qPopIn']){const el=$(id);if(el)el.value=n}
  rememberQty(n);fitQty();updateTicket();
}
function renderQuick(){
  const m=M[ui.sym];if(!m)return;
  const pi=$('#qPopIn');if(pi&&document.activeElement!==pi)pi.value=$('#qty').value;
  const s=$('#qSellPx'),b=$('#qBuyPx');
  if(s)s.textContent=m.bid?px2(m.bid):'–';if(b)b.textContent=m.ask?px2(m.ask):'–';
  const tb=$('#tdBid'),ta=$('#tdAsk');if(tb)tb.textContent=m.bid?px2(m.bid):'–';if(ta)ta.textContent=m.ask?px2(m.ask):'–';
  const qq=$('#qQty');if(qq&&document.activeElement!==qq)qq.value=$('#qty').value; // keep in step with the Trade panel
  fitQty();
}
// instant market order: same checks as the Trade panel, and the panel's side and type are left as they were
function instantOrder(side){
  const keep={side:T.side,type:T.type,bracket:T.bracket};
  Object.assign(T,{side,type:'market',bracket:false});
  try{submitOrder()}finally{Object.assign(T,keep)}
}
function renderWatch(){
  renderQuick();
  for(const i of listSyms()){
    const m=M[i.s],e=wiEls[i.s],ch=(m.price/m.prev-1)*100;
    e.b.classList.toggle('live',!!S.pos[i.s]); // open position: marked in the watchlist
    e.px.textContent=px2(m.price);
    e.chg.textContent=spct(ch);e.chg.className='chg '+cls(ch);
    if(m.dir){e.px.className='px '+(m.dir>0?'u':'d');setTimeout(()=>{e.px.className='px'},200)}
    e.b.setAttribute('aria-current',i.s===ui.sym?'true':'false');
  }
  fitWatchColumns();
}
// Last and Chg% columns take the width of their widest content (values and header label)
const wlMeasure=document.createElement('canvas').getContext('2d');
function fitWatchColumns(){
  const rows=listSyms().map(i=>wiEls[i.s]).filter(Boolean);
  const fontOf=el=>{const s=getComputedStyle(el);return (s.fontWeight||'400')+' '+s.fontSize+' '+s.fontFamily};
  const widest=(els,texts)=>{let w=0;for(const el of els){wlMeasure.font=fontOf(el);for(const t of texts(el))w=Math.max(w,wlMeasure.measureText(t).width)}return Math.ceil(w)+6};
  const head=$('#wlHead');
  let pw=widest(rows.map(r=>r.px),el=>[el.textContent]);
  let cw=widest(rows.map(r=>r.chg),el=>[el.textContent]);
  // header: the label and its sort arrow are the minimum width; values can make the column wider
  if(head){pw=Math.max(pw,widest([head.querySelector('.wlc-last button')],()=>['Last \u25BC']));cw=Math.max(cw,widest([head.querySelector('.wlc-chg button')],()=>['Chg% \u25BC']))}
  const root=document.documentElement.style;
  root.setProperty('--pxW',Math.max(pw,30)+'px');root.setProperty('--chgW',Math.max(cw,30)+'px');
}

/* ---------- ticket ---------- */
const T={side:'buy',type:'market',bracket:false};
function readTicket(){
  return {qty:parseFloat($('#qty').value),limit:parseFloat($('#limitPx').value),stop:parseFloat($('#stopPx').value),sl:$('#slChk').checked?parseFloat($('#slPx').value):NaN,tp:$('#tpChk').checked?parseFloat($('#tpPx').value):NaN,trail:parseFloat($('#trailVal').value),unit:$('#trailUnit').value};
}
function validate(){
  const t=readTicket(),m=M[ui.sym],side=T.side,sgn=side==='buy'?1:-1,step=m.info.step;
  const start=sgn>0?m.ask:m.bid;
  const dist=T.type==='trail'&&t.trail>0?(t.unit==='pct'?start*t.trail/100:t.trail):0;
  const ref=T.type==='market'?start:T.type==='limit'?t.limit:T.type==='stop'?t.stop:(sgn>0?start+dist:start-dist);
  const bad=msg=>({ok:false,msg,ref,t,sgn});
  if(m.open===false)return bad(MODE==='in'?'NSE is closed (9:15 to 15:30 IST, Mon to Fri). Orders reopen with the market.':'The forex market is closed (weekend).');
  if(!(t.qty>0))return {ok:false,msg:'',ref,t,sgn};
  if(Math.abs(t.qty/step-Math.round(t.qty/step))>1e-6)return bad('Quantity must be a multiple of '+step+'.');
  if(T.type==='trail'){
    const pos=S.pos[ui.sym]?S.pos[ui.sym].qty:0;
    if(side==='sell'&&pos<=0)return bad('A trailing stop protects an open position. Open a long position first.');
    if(side==='buy'&&pos>=0)return bad('A trailing stop protects an open position. Open a short position first.');
    if(t.qty>Math.abs(pos)+1e-9)return bad('Quantity is larger than your position ('+fq(ui.sym,Math.abs(pos))+').');
    if(!(t.trail>0))return bad('Enter how far the stop should trail.');
    if(t.unit==='pct'&&t.trail>=50)return bad('Trail percentage must be below 50.');
    if(t.unit==='abs'&&t.trail>=start)return bad('Trail amount must be smaller than the price.');
    return {ok:true,ref,t,sgn};
  }
  if(T.type==='limit'&&!(t.limit>0))return bad('Enter a limit price.');
  if(T.type==='stop'){
    if(!(t.stop>0))return bad('Enter a stop price.');
    if(side==='buy'&&t.stop<=m.ask)return bad('A buy stop must be above the ask ('+px2(m.ask)+').');
    if(side==='sell'&&t.stop>=m.bid)return bad('A sell stop must be below the bid ('+px2(m.bid)+').');
  }
  if(T.bracket){
    const slOk=!isNaN(t.sl),tpOk=!isNaN(t.tp);
    if(!slOk&&!tpOk)return bad('Enter a stop loss or take profit price, or turn off the bracket.');
    if(slOk&&(sgn>0?t.sl>=ref:t.sl<=ref))return bad('Stop loss must be '+(sgn>0?'below':'above')+' the entry price.');
    if(tpOk&&(sgn>0?t.tp<=ref:t.tp>=ref))return bad('Take profit must be '+(sgn>0?'above':'below')+' the entry price.');
  }
  const chk=marginCheck(ui.sym,sgn*t.qty,ref);
  if(!chk.ok)return bad('Not enough buying power: needs '+money(chk.need)+' more margin, '+money(chk.avail)+' available.');
  return {ok:true,ref,t,sgn,chk};
}
function updateTicket(){
  const m=M[ui.sym],v=validate(),t=v.t;
  $('#tdTitle').textContent=(T.side==='buy'?'Buy ':'Sell ')+ui.sym;
  const q=t.qty>0?t.qty:0,ref=v.ref>0?v.ref:0;
  $('#sPx').textContent=ref?px2(ref):'–';
  $('#sVal').textContent=money(q*ref*uf(ui.sym));
  $('#sMar').textContent=T.type==='trail'?'–':money(q*ref*uf(ui.sym)/S.lev);
  $('#sAvl').textContent=money(Math.max(0,equity()-marginUsed())*S.lev);
  const old=S.pos[ui.sym]?S.pos[ui.sym].qty:0,nq=Math.round((old+v.sgn*q)*1e6)/1e6;
  $('#sAft').textContent=nq===0?'Flat':(nq>0?'Long ':'Short ')+fq(ui.sym,Math.abs(nq));
  $('#tmsg').textContent=v.msg||'';
  const sub=$('#submit');sub.disabled=!v.ok;
  sub.className='submit '+T.side;
  const pre={market:'',limit:'Limit ',stop:'Stop ',trail:'Trailing '}[T.type];
  sub.textContent=pre+(T.side==='buy'?'Buy ':'Sell ')+(q?fq(ui.sym,q)+' ':'')+ui.sym;
}
function applySide(s){
  T.side=s;$('#tdlg').classList.toggle('buy',s==='buy');$('#tdlg').classList.toggle('sell',s==='sell');$('#sBuy').setAttribute('aria-pressed',s==='buy');$('#sSell').setAttribute('aria-pressed',s==='sell');updateTicket();
}
function syncBracket(){T.bracket=$('#slChk').checked||$('#tpChk').checked;$('#slRow').classList.toggle('off',!$('#slChk').checked);$('#slPx').disabled=!$('#slChk').checked;$('#tpRow').classList.toggle('off',!$('#tpChk').checked);$('#tpPx').disabled=!$('#tpChk').checked}
function applyType(t){
  T.type=t;$('#limRow').classList.toggle('off',t!=='limit');$('#limitPx').disabled=t==='market';$('#stpRow').classList.toggle('off',t!=='stop');$('#stopPx').disabled=t==='market';$('#trlRow').classList.toggle('off',t!=='trail');$('#trailVal').disabled=t!=='trail';$('#trailUnit').disabled=t!=='trail';$('#slChk').disabled=$('#tpChk').disabled=t==='trail';
  $('#mktChk').checked=t==='market';$('#trgChk').checked=t==='stop';$('#tslChk').checked=t==='trail';$('#mktNote').hidden=t!=='market';
  if(t==='trail'){$('#slChk').checked=false;$('#tpChk').checked=false;if(!$('#trailVal').value)$('#trailVal').value='2'}
  syncBracket();
  updateHint();
  const m=M[ui.sym];
  if(t==='limit'&&!$('#limitPx').value)$('#limitPx').value=m.price.toFixed(PR());
  if(t==='stop'&&!$('#stopPx').value)$('#stopPx').value=(m.price*(T.side==='buy'?1.01:.99)).toFixed(PR());
  updateTicket();
}
function submitOrder(){
  const v=validate();
  if(!v.ok){if(v.msg)toast(v.msg,'err');return}
  const t=v.t,m=M[ui.sym];
  const order=T.type==='trail'
    ?{sym:ui.sym,side:T.side,type:'trail',qty:t.qty,trailMode:t.unit,trailVal:t.trail,ext:T.side==='sell'?m.bid:m.ask,stop:v.ref,reduceOnly:true,tag:'Trailing stop'}
    :{sym:ui.sym,side:T.side,type:T.type,qty:t.qty,limit:T.type==='limit'?t.limit:undefined,stop:T.type==='stop'?t.stop:undefined,
      bracket:T.bracket,sl:T.bracket&&!isNaN(t.sl)?t.sl:undefined,tp:T.bracket&&!isNaN(t.tp)?t.tp:undefined};
  const ok=placeOrder(order);
  if(ok!==false){renderAll(true)}
}
function setSymbol(sym){
  const changed=sym!==ui.sym;ui.sym=sym;DRW.sel=null;
  const m=M[sym],info=m.info;
  $('#tSym').textContent=sym;
  const q=$('#qty');q.step=info.step;$('#alSym').textContent=sym;$('#alPx').value=(m.price*1.01).toFixed(PR());
  const storedQty=ui.qtys&&ui.qtys[sym];
  if(storedQty!=null)q.value=storedQty;else if(changed)q.value=info.dq; // last quantity used for this symbol
  $('#qtyLbl').textContent='Qty (Lot: '+fq(sym,info.step)+')';$('#tickLbl').textContent='Price (Tick: '+MM().toFixed(PR())+')';
  if(changed){$('#limitPx').value='';$('#stopPx').value='';$('#slPx').value='';$('#tpPx').value='';
    if(T.type!=='market')applyType(T.type);if(T.bracket)seedBracket()}
  rebuild();renderAll(true);save();
}
function seedBracket(){
  const m=M[ui.sym],b=T.side==='buy';
  $('#slPx').value=(m.price*(b?.98:1.02)).toFixed(PR());
  $('#tpPx').value=(m.price*(b?1.04:.96)).toFixed(PR());
}

/* ---------- rendering ---------- */
function renderHeader(){
  const eq=equity(),u=unreal(),ret=(eq/S.start-1)*100;
  $('#hEq').textContent=money(eq);
  $('#hBp').textContent=money(Math.max(0,eq-marginUsed())*S.lev);
  const hu=$('#hUp');hu.textContent=smoney(u);hu.className=cls(u);
  const hr=$('#hRet');hr.textContent=spct(ret);hr.className=cls(ret);
  const m=M[ui.sym],ch=(m.price/m.prev-1)*100;
}
const posRows={};
function renderPositions(){
  const body=$('#posBody');
  for(const k in posRows)if(!S.pos[k]){posRows[k].tr.remove();delete posRows[k]}
  for(const sym in S.pos){
    let r=posRows[sym];
    if(!r){
      const tr=document.createElement('tr');tr.dataset.sym=sym;
      tr.innerHTML='<td><button class="lnk" data-act="sel"><b>'+sym+'</b></button><span class="tag"></span></td><td class="r" data-k="qty"></td><td class="r" data-k="avg"></td><td class="r" data-k="last"></td><td class="r" data-k="mv"></td><td class="r" data-k="pl"></td><td class="r"><button class="sm" data-act="close">Close</button></td>';
      body.appendChild(tr);
      r=posRows[sym]={tr,tag:tr.querySelector('.tag'),c:{}};
      ['qty','avg','last','mv','pl'].forEach(k=>r.c[k]=tr.querySelector('[data-k="'+k+'"]'));
    }
    const p=S.pos[sym],m=M[sym],pl=(m.price-p.avg)*p.qty*uf(sym),plp=(m.price/p.avg-1)*100*Math.sign(p.qty);
    r.tag.textContent=p.qty>0?'Long':'Short';r.tag.className='tag '+(p.qty>0?'long':'short');
    r.c.qty.textContent=fq(sym,Math.abs(p.qty));r.c.avg.textContent=px2(p.avg);r.c.last.textContent=px2(m.price);
    r.c.mv.textContent=money(p.qty*m.price*uf(sym));
    r.c.pl.textContent=smoney(pl)+' ('+spct(plp)+')';r.c.pl.className='r '+cls(pl);
  }
  const n=Object.keys(S.pos).length;
  $('#posEmpty').hidden=n>0;$('#nPos').textContent=n;
  $('#closeAll').hidden=!(n&&ui.tab==='positions');
}
function trailCells(){S.orders.forEach(o=>{if(o.type!=='trail')return;const el=document.querySelector('[data-trail="'+o.id+'"]');if(el)el.textContent=px2(o.stop)})}
function renderOrders(){
  trailCells();
  if(!dirty.orders)return;dirty.orders=false;
  $('#ordBody').innerHTML=S.orders.map(o=>{
    const trig=o.type==='limit'?o.limit:o.stop;
    return '<tr data-id="'+o.id+'"><td>'+tstr(o.ts)+'</td><td><b>'+o.sym+'</b></td><td><span class="tag '+o.side+'">'+o.side+'</span></td><td>'+(o.tag||o.type)+'</td><td class="r">'+fq(o.sym,o.qty)+'</td><td class="r"'+(o.type==='trail'?' data-trail="'+o.id+'"':'')+'>'+px2(trig)+'</td><td>'+(o.type==='trail'?'Trails '+(o.trailMode==='pct'?o.trailVal+'%':'$'+o.trailVal):o.reduceOnly?'Exit order':o.bracket?'With bracket':'')+'</td><td class="r"><button class="sm" data-act="cancel">Cancel</button></td></tr>';
  }).join('');
  $('#ordEmpty').hidden=S.orders.length>0;$('#nOrd').textContent=S.orders.length;
  $('#cancelAll').hidden=!(S.orders.length&&ui.tab==='orders');
}
const figCell=v=>v==null?'–':'<span class="'+cls(v)+'">'+smoney(v)+'</span>';
function renderHist(){
  if(!dirty.hist)return;dirty.hist=false;
  $('#hisBody').innerHTML=S.hist.slice(0,200).map(h=>
    '<tr><td>'+tstr(h.ts)+'</td><td><b>'+h.sym+'</b></td><td><span class="tag '+h.side+'">'+h.side+'</span></td><td>'+h.type+'</td><td class="r">'+fq(h.sym,h.qty)+'</td><td class="r">'+px2(h.px)+'</td><td class="r">'+figCell(h.real)+'</td></tr>').join('');
  $('#hisEmpty').hidden=S.hist.length>0;
}
function renderPerf(){
  if(ui.tab!=='perf')return;
  initEq();
  const closed=S.hist.filter(h=>h.real!=null),wins=closed.filter(h=>h.real>0),loss=closed.filter(h=>h.real<0);
  const gp=wins.reduce((a,h)=>a+h.real,0),gl=-loss.reduce((a,h)=>a+h.real,0);
  let peak=-Infinity,dd=0;for(const e of S.eq){if(e.v>peak)peak=e.v;dd=Math.max(dd,(peak-e.v)/peak)}
  const eq=equity(),net=eq-S.start;
  const items=[
    ['Net P&L',smoney(net),cls(net)],['Return',spct(net/S.start*100),cls(net)],
    ['Realised P&L',smoney(S.realized),cls(S.realized)],['Open P&L',smoney(unreal()),cls(unreal())],
    ['Closed trades',closed.length,''],['Win rate',closed.length?(wins.length/closed.length*100).toFixed(0)+'%':'–',''],
    ['Profit factor',gl?(gp/gl).toFixed(2):(gp?'∞':'–'),''],['Max drawdown',(dd*100).toFixed(2)+'%',''],
    ['Average win',wins.length?smoney(gp/wins.length):'–','up'],['Average loss',loss.length?smoney(-gl/loss.length):'–','down'],
    ['Best trade',closed.length?smoney(Math.max(...closed.map(h=>h.real))):'–',''],['Worst trade',closed.length?smoney(Math.min(...closed.map(h=>h.real))):'–','']
  ];
  $('#pstats').innerHTML=items.map(i=>'<div><span>'+i[0]+'</span><b class="'+i[2]+'">'+i[1]+'</b></div>').join('');
}
function renderAlerts(){
  if(dirty.alerts){
    dirty.alerts=false;
    $('#alBody').innerHTML=S.alerts.slice().reverse().map(a=>'<tr data-id="'+a.id+'"><td>'+tstr(a.ts)+'</td><td><button class="lnk" data-act="sel"><b>'+a.sym+'</b></button></td><td>'+(a.dir==='above'?'Price rises to':'Price falls to')+'</td><td class="r">'+px2(a.price)+'</td><td class="r" data-dist="'+a.id+'"></td><td>'+(a.fired?'Triggered '+tstr(a.fired):'Active')+'</td><td class="r"><button class="sm" data-act="del">Remove</button></td></tr>').join('');
    $('#nAl').textContent=S.alerts.filter(a=>!a.fired).length;
    $('#alEmpty').hidden=S.alerts.length>0;
    $('#clrAl').hidden=!(ui.tab==='alerts'&&S.alerts.some(a=>a.fired));
  }
  if(ui.tab==='alerts')S.alerts.forEach(a=>{
    if(a.fired)return;
    const el=document.querySelector('[data-dist="'+a.id+'"]');
    if(el)el.textContent=spct((a.price/M[a.sym].price-1)*100);
  });
}
/* simulated order book (depth ladder) */
const OBN=6;let obRows=null;
const tickSize=p=>Math.pow(10,Math.floor(Math.log10(p))-4);
function buildBook(){
  const box=$('#ob');box.innerHTML='';obRows={a:[],b:[]};
  const mk=(side,i)=>{const r=document.createElement('div');r.className='obr '+side;r.dataset.side=side;r.innerHTML='<i></i><span class="p"></span><span class="s"></span>';box.appendChild(r);return {r,bar:r.querySelector('i'),p:r.querySelector('.p'),s:r.querySelector('.s')}};
  for(let i=OBN-1;i>=0;i--)obRows.a[i]=mk('a',i);
  const mid=document.createElement('div');mid.className='obm';mid.innerHTML='<b></b><span></span>';box.appendChild(mid);
  obRows.mid={b:mid.querySelector('b'),s:mid.querySelector('span')};
  for(let i=0;i<OBN;i++)obRows.b[i]=mk('b',i);
  const im=document.createElement('div');im.className='obimb';im.innerHTML='<div class="bar"><i></i></div><span></span>';box.appendChild(im);
  obRows.imb={bar:im.querySelector('i'),t:im.querySelector('span')};
}
function stepBook(m){
  if(!m.book){
    const base=m.info.vol/50000;m.book={base,b:[],a:[]};
    for(let i=0;i<OBN;i++){m.book.b.push(base*(.5+i*.15)*(.6+Math.random()*.8));m.book.a.push(base*(.5+i*.15)*(.6+Math.random()*.8))}
  }
  const bk=m.book;
  for(let i=0;i<OBN;i++){
    const t=bk.base*(.5+i*.15);
    ['b','a'].forEach(s=>{bk[s][i]=Math.max(t*.2,Math.min(t*2.2,bk[s][i]*(.82+Math.random()*.36)+t*.02))});
  }
  return bk;
}
function renderBook(){
  if(!obRows)return;
  const m=M[ui.sym],bk=stepBook(m),tk=tickSize(m.price),gap=Math.max(1,Math.round(m.price*3e-5/tk)),d=decs(m.info.step);
  const fs=v=>d===0?Math.round(v).toLocaleString('en-US'):v.toFixed(d);
  let ca=0,cb=0;const asks=[],bids=[];
  for(let i=0;i<OBN;i++){ca+=bk.a[i];cb+=bk.b[i];asks.push(ca);bids.push(cb)}
  const mx=Math.max(ca,cb);
  for(let i=0;i<OBN;i++){
    const ar=obRows.a[i],br=obRows.b[i],ap=m.ask+i*gap*tk,bp=m.bid-i*gap*tk;
    ar.p.textContent=px2(ap);ar.s.textContent=fs(bk.a[i]);ar.bar.style.width=(asks[i]/mx*100).toFixed(1)+'%';ar.r.dataset.px=ap;
    br.p.textContent=px2(bp);br.s.textContent=fs(bk.b[i]);br.bar.style.width=(bids[i]/mx*100).toFixed(1)+'%';br.r.dataset.px=bp;
  }
  obRows.mid.b.textContent=px2(m.price);obRows.mid.s.textContent='Spread '+px2(m.ask-m.bid);
  const share=cb/(ca+cb)*100;
  obRows.imb.bar.style.width=share.toFixed(0)+'%';
  obRows.imb.t.textContent='Bids '+share.toFixed(0)+'% · Asks '+(100-share).toFixed(0)+'%';
}
function renderMini(){
  const p=S.pos[ui.sym],box=$('#minipos');
  box.hidden=!p;if(!p)return;
  const m=M[ui.sym],pl=(m.price-p.avg)*p.qty*uf(ui.sym);
  $('#mpName').innerHTML='<span class="tag '+(p.qty>0?'long':'short')+'" style="margin:0">'+(p.qty>0?'Long':'Short')+'</span> '+fq(ui.sym,Math.abs(p.qty))+' @ '+px2(p.avg);
  const e=$('#mpPl');e.textContent='Open P&L '+smoney(pl);e.className=cls(pl);
}
let renderCount=0;
// trades saved with commission: replay the history oldest first and recalculate every closed trade's P&L without it, once
function migratePnL(){
  if(S.pnlV===2)return;
  const rate=sym=>{const q=M[sym]&&M[sym].info.qc;if(!q)return 1;return M[q]&&M[q].price>0?1/M[q].price:0};
  for(const h of S.hist)if(!(rate(h.sym)>0))return; // rates not loaded yet: try again on the next refresh
  const P={};let realized=0,fees=0;
  for(const h of S.hist.slice().reverse()){
    fees+=h.fee||0;
    const sgn=h.side==='buy'?1:-1,p=P[h.sym]||(P[h.sym]={qty:0,avg:0}),old=p.qty,nq=Math.round((old+sgn*h.qty)*1e6)/1e6;
    const closing=old!==0&&Math.sign(old)!==sgn;
    h.comm=0;h.fee=0;
    if(closing){const cq=Math.min(h.qty,Math.abs(old)),r=(h.px-p.avg)*cq*Math.sign(old)*rate(h.sym);h.real=r;h.gross=r;realized+=r}
    else{h.real=null;h.gross=null}
    if(old===0||Math.sign(old)===sgn)p.avg=(p.avg*Math.abs(old)+h.px*h.qty)/(Math.abs(old)+h.qty);
    else if(nq!==0&&Math.sign(nq)!==Math.sign(old))p.avg=h.px;
    p.qty=nq;
  }
  S.realized=realized;S.cash+=fees; // the commission that was taken from cash comes back
  for(const k in S.pos)S.pos[k].fee=0;
  S.pnlV=2;dirty.hist=true;save();
}
function renderAll(force){
  migratePnL();
  renderCount++;
  renderAcct();
  renderHeader();renderWatch();renderPositions();renderOrders();renderAlerts();renderHist();renderMini();renderBook();renderBookSum();updateTicket();
  syncLines();updatePosLine();showLegendIfIdle();renderOverlay();
  if(force||renderCount%3===0)renderPerf();
}
let hovering=false;
function showLegendIfIdle(){if(!hovering)showLegend(null)}

/* ---------- main loop ---------- */
let mkt=0,lastEq=0;
function tick(){
  const now=Math.floor(Date.now()/1000);
  if(now>lastEq&&now-lastEq>=2){
    lastEq=now;const v=equity();S.eq.push({t:now,v});
    if(S.eq.length>4000)S.eq=S.eq.filter((e,i)=>i%2===0);
    if(eqSeries)try{eqSeries.update({time:now,value:v})}catch(e){}
  }
  renderAll();
}

/* ---------- watchlist panel width: drag the edge between chart and watchlist ---------- */
const SIDE_MIN=240,SIDE_DEF=312;
const sideMax=()=>Math.max(SIDE_MIN,Math.min(560,innerWidth-420));
function setSideW(w,persist){
  w=Math.round(Math.min(sideMax(),Math.max(SIDE_MIN,w)));
  document.documentElement.style.setProperty('--sideW',w+'px');
  ui.sideW=w;if(persist)save();
}
function initSideResize(){
  const sw=$('#swz'),side=$('.side');if(!sw||!side)return;
  setSideW(ui.sideW>0?ui.sideW:SIDE_DEF,false);
  let sx=0,w0=0;
  sw.addEventListener('pointerdown',e=>{sx=e.clientX;w0=side.offsetWidth;sw.setPointerCapture(e.pointerId);sw.classList.add('drag');document.body.classList.add('resizing-x');e.preventDefault()});
  sw.addEventListener('pointermove',e=>{if(sw.hasPointerCapture(e.pointerId))setSideW(w0-(e.clientX-sx),false)});
  const end=()=>{if(!sw.classList.contains('drag'))return;sw.classList.remove('drag');document.body.classList.remove('resizing-x');save()};
  sw.addEventListener('pointerup',end);sw.addEventListener('pointercancel',end);
  sw.addEventListener('dblclick',()=>setSideW(SIDE_DEF,true));
  sw.addEventListener('keydown',e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){setSideW(side.offsetWidth+(e.key==='ArrowLeft'?16:-16),true);e.preventDefault()}});
  addEventListener('resize',()=>setSideW(ui.sideW||SIDE_DEF,false));
}

/* ---------- bottom panel: open / collapse / maximize + drag-resize ---------- */
const BOOK_DEF=272,BOOK_MIN=90,BOOK_BAR=42;
function bookMax(){
  const g=$('.grid'),wide=matchMedia('(min-width:1100px)').matches;
  return Math.max(BOOK_MIN,wide?g.clientHeight-300:Math.round(innerHeight*.8));
}
function bookFull(){ // maximized: leave only a sliver of the chart header visible
  const g=$('.grid'),wide=matchMedia('(min-width:1100px)').matches;
  return Math.max(BOOK_MIN,wide?g.clientHeight-120:Math.round(innerHeight*.9));
}
function bookMode(){return ui.bookMode==='collapsed'||ui.bookMode==='max'?ui.bookMode:'open'}
function markBookBtns(){
  const mode=bookMode(),book=$('.book');
  if(book)book.dataset.mode=mode;
  const t=$('#bkToggle'),x=$('#bkMax'),col=mode==='collapsed';
  if(t){const l=col?'Open panel':'Collapse panel';t.setAttribute('aria-label',l);t.title=l}
  if(x){const l=mode==='max'?'Restore panel size':'Maximize panel';x.setAttribute('aria-label',l);x.title=l;x.setAttribute('aria-pressed',mode==='max')}
}
function applyBook(){
  if(!$('.book'))return;
  const mode=bookMode();let h;
  if(mode==='collapsed')h=BOOK_BAR;
  else if(mode==='max')h=bookFull();
  else h=Math.round(Math.min(bookMax(),Math.max(BOOK_MIN,ui.bookH>0?ui.bookH:BOOK_DEF)));
  document.documentElement.style.setProperty('--bookH',h+'px');
  markBookBtns();
  if(mode==='collapsed')renderBookSum();
}
function setBookMode(m){ui.bookMode=m;applyBook();save()}
function setBookH(h,persist){
  h=Math.round(Math.min(bookMax(),Math.max(BOOK_MIN,h)));
  document.documentElement.style.setProperty('--bookH',h+'px');
  ui.bookH=h;if(persist)save();
}
// the order ticket is a popup now; the sidebar always shows Markets
function openTicket(){const d=$('#tdlg');if(d&&!d.open)d.showModal()}
function setSide(w,persist){
  if(w==='ticket'&&persist)openTicket();
  w='watch';
  ui.side=w;
  const a=$('#pane-watch');if(a)a.hidden=false;
  $$('.stabs .st').forEach(x=>x.setAttribute('aria-selected',x.dataset.side===w));
  if(persist)save();
}
function selectTab(t){
  ui.tab=t;
  $$('.tabs button.t').forEach(x=>x.setAttribute('aria-selected',x.dataset.tab===t));
  ['positions','orders','alerts','history','perf'].forEach(x=>$('#tab-'+x).hidden=x!==t);
  dirty.orders=dirty.hist=dirty.alerts=true;renderAll(true);
}
let bsKey='';
function renderBookSum(){ // one-line summary shown while the panel is collapsed
  if(bookMode()!=='collapsed')return;
  const syms=Object.keys(S.pos),u=unreal(),net=equity()-S.start;
  const closed=S.hist.filter(h=>h.real!=null),wins=closed.filter(h=>h.real>0).length;
  $('#bsPos').textContent=syms.length;
  const key=syms.map(k=>k+(S.pos[k].qty>0?'L':'S')).join();
  if(key!==bsKey){
    bsKey=key;
    $('#bsPosList').innerHTML=syms.slice(0,3).map(k=>'<span class="tag '+(S.pos[k].qty>0?'long':'short')+'">'+k+'</span>').join('')+(syms.length>3?'<span class="mut">+'+(syms.length-3)+'</span>':'');
  }
  $('#bsOrd').textContent=S.orders.length;
  $('#bsAl').textContent=S.alerts.filter(a=>!a.fired).length;
  const bu=$('#bsUp');bu.textContent=smoney(u);bu.className=cls(u);
  const bn=$('#bsNet');bn.textContent=smoney(net);bn.className=cls(net);
  const br=$('#bsRet');br.textContent='('+spct(net/S.start*100)+')';br.className='sub2 '+cls(net);
  $('#bsWin').textContent=closed.length?Math.round(wins/closed.length*100)+'% · '+closed.length+(closed.length===1?' trade':' trades'):'–';
}
function initResize(){
  const rz=$('#rz'),book=$('.book');
  if(!rz||!book)return; // index.html out of date: skip instead of breaking the app
  applyBook();
  // open / collapse / maximize buttons, and the summary bar (click an item to open that tab)
  const tg=$('#bkToggle'),mx=$('#bkMax');
  if(tg)tg.addEventListener('click',()=>setBookMode(bookMode()==='collapsed'?'open':'collapsed'));
  if(mx)mx.addEventListener('click',()=>setBookMode(bookMode()==='max'?'open':'max'));
  const bsum=$('#bsum');
  if(bsum)bsum.addEventListener('click',e=>{const b=e.target.closest('button[data-tab]');if(!b)return;selectTab(b.dataset.tab);setBookMode('open')});
  const toOpen=()=>{if(bookMode()!=='open'){ui.bookMode='open';markBookBtns()}};
  let sy=0,sh=0;
  rz.addEventListener('pointerdown',e=>{
    if(e.button>0)return;
    sy=e.clientY;sh=book.offsetHeight;toOpen();rz.setPointerCapture(e.pointerId);
    rz.classList.add('drag');document.body.classList.add('resizing');e.preventDefault();
  });
  rz.addEventListener('pointermove',e=>{if(rz.hasPointerCapture(e.pointerId))setBookH(sh+(sy-e.clientY),false)});
  const end=e=>{if(!rz.classList.contains('drag'))return;rz.classList.remove('drag');document.body.classList.remove('resizing');save()};
  rz.addEventListener('pointerup',end);rz.addEventListener('pointercancel',end);
  rz.addEventListener('dblclick',()=>{toOpen();setBookH(BOOK_DEF,true)});
  rz.addEventListener('keydown',e=>{
    const step=e.shiftKey?80:24;
    if(e.key==='ArrowUp'){toOpen();setBookH(book.offsetHeight+step,true);e.preventDefault()}
    else if(e.key==='ArrowDown'){toOpen();setBookH(book.offsetHeight-step,true);e.preventDefault()}
  });
  addEventListener('resize',applyBook);
}

/* ---------- icons for chart type + indicators ---------- */
const svg16=b=>'<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">'+b+'</svg>';
const IC={
  candle:svg16('<path d="M5 2v2.5M5 11.5V14M11 2.5v2M11 12v1.5"/><rect x="3.4" y="4.5" width="3.2" height="7" rx=".7"/><rect x="9.4" y="4.5" width="3.2" height="7.5" rx=".7"/>'),
  bar:svg16('<path d="M5 2.5v11M5 9H3M5 5h2M11 2.5v11M11 11H9M11 7h2"/>'),
  line:svg16('<path d="M2 11.5 5.5 7l3 2.5L14 3.5"/>'),
  vol:svg16('<g fill="currentColor" stroke="none" opacity=".8"><rect x="2.5" y="8" width="3" height="5.5" rx=".6"/><rect x="6.5" y="3.5" width="3" height="10" rx=".6"/><rect x="10.5" y="6.5" width="3" height="7" rx=".6"/></g>'),
  ema20:svg16('<path stroke="var(--c2)" stroke-width="1.8" d="M2 12c3-.5 3.5-5 6-5.5S12 6 14 3.5"/>'),
  ema50:svg16('<path stroke="var(--c2)" stroke-width="1.8" d="M2 12c3-.5 3.5-5 6-5.5S12 6 14 3.5"/>'),
  ema200:svg16('<path stroke="var(--c2)" stroke-width="1.8" d="M2 12c3-.5 3.5-5 6-5.5S12 6 14 3.5"/>'),
  bb:svg16('<path stroke="var(--c3)" stroke-width="1.6" d="M2 5c3-2.5 5 1 12-1M2 13c3-2.5 5 1 12-1"/><path stroke="var(--c3)" stroke-width="1.2" stroke-dasharray="1.6 1.6" d="M2 9c3-2.5 5 1 12-1"/>'),
  rsi:svg16('<path stroke-width="1" opacity=".5" stroke-dasharray="1.5 1.5" d="M2 4.5h12M2 11.5h12"/><path d="M2 10.5 5 6l3 5 3-6 3 4"/>'),
  macd:svg16('<g fill="currentColor" stroke="none" opacity=".55"><rect x="3" y="9" width="1.8" height="4"/><rect x="6" y="10" width="1.8" height="3"/><rect x="9" y="11" width="1.8" height="2"/></g><path d="M2 8.5c3 0 3-5 6-5s3 5 6 5"/>'),
  pivot:svg16('<path stroke="var(--c1)" stroke-width="1.4" d="M2 4h12M2 8h12M2 12h12"/>'),
  fx:svg16('<text x="8" y="12" text-anchor="middle" font-family="Georgia,serif" font-style="italic" font-size="12" fill="currentColor" stroke="none">fx</text>'),
  sliders:svg16('<path d="M2 4.5h12M2 8h12M2 11.5h12"/><circle cx="10" cy="4.5" r="1.6" fill="var(--panel2)"/><circle cx="5.5" cy="8" r="1.6" fill="var(--panel2)"/><circle cx="9" cy="11.5" r="1.6" fill="var(--panel2)"/>')
};
const TYPE_NAMES={candle:'Candles',bar:'Bars',line:'Line'};
function fillIcons(){$$('[data-ic]').forEach(e=>{e.innerHTML=IC[e.dataset.ic]||''})}

/* ---------- drawing tools, chart settings and trading on the chart ---------- */
const DRAW_KEY='tradepulse.draw.v1.'+MODE; // drawings are kept per symbol in this browser, apart from the account
const DR_TOOLS={trend:'Trend line: drag from start to end (Esc to cancel)',ray:'Ray: drag to set the direction (Esc to cancel)',ext:'Extended line: drag to set the slope (Esc to cancel)',hline:'Horizontal line: click a price (Esc to cancel)',vline:'Vertical line: click a time (Esc to cancel)',cross:'Cross line: click where it crosses (Esc to cancel)',rect:'Rectangle: drag across the area (Esc to cancel)',ellipse:'Ellipse: drag across the area (Esc to cancel)',brush:'Brush: drag to draw freehand (Esc to cancel)',fib:'Fib retracement: drag from the start to the end of the move (Esc to cancel)',measure:'Measure: drag to read the change (Esc to cancel)',text:'Text note: click where it goes (Esc to cancel)'};
const DCOL={trend:'var(--accent)',ray:'var(--accent)',ext:'var(--accent)',hline:'var(--c1)',vline:'var(--c1)',cross:'var(--c1)',rect:'var(--accent)',ellipse:'var(--accent)',brush:'var(--accent)',fib:'var(--c2)',measure:'var(--ink)',text:'var(--ink)'};
const FIB_LV=[0,.236,.382,.5,.618,.786,1];
let DR={};
try{DR=JSON.parse(localStorage.getItem(DRAW_KEY)||'{}')||{}}catch(e){DR={}}
const DRW={tool:'cursor',sel:null,pending:null,drag:null};
const PILLS={},LINE_BY_OID={};let TDRAG=null,PLACE=null;
const DRAWS=()=>DR[ui.sym]||(DR[ui.sym]=[]);
const newId=()=>'d'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const chartPref=()=>Object.assign({up:null,dn:null,borUp:null,borDn:null,wickUp:null,wickDn:null,bg:null,gridC:null,prev:false,bodyOn:true,borOn:true,wickOn:true,legend:true,grid:true,magnet:false,vol:true,last:true,prec:'default',tz:'local',tPos:true,tOrd:true,tAlert:true,lgTitle:'ticker',lgOhlc:true,lgChg:true,lgVol:true,lgDay:true,lastMode:'valueLine',h12:false,gridMode:'both',txtC:null,txtSz:12,mTop:10,mBot:8,mRight:10,btn:true,lgInd:false,lgBg:false,countdown:false,scaleSide:'right',scaleMode:'normal',invert:false,prevDay:false,dayHL:false,avgC:false,bidAsk:false,wmOn:false,notif:'all',pnl:'money',navOn:false,navZoom:true,navScroll:true,navReset:true,sbOn:false,sbC:null,navPos:'center',navSize:'medium'},ui.chart||{},(ui.chartTheme&&ui.chartTheme[chartThemeKey()])||{});
const barsNow=()=>{const m=M[ui.sym];return (m&&m.candles[ui.tf])||[]};
const escH=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const psW=()=>{try{const w=chart.priceScale('right').width();return w>0?w:78}catch(e){return 78}};
const ordById=id=>S.orders.find(o=>o.id===id);
const canDragOrd=o=>o.type==='limit'||o.type==='stop'||o.type==='trail';
function saveDraw(){try{localStorage.setItem(DRAW_KEY,JSON.stringify(DR))}catch(e){}}

/* coordinates: drawings are stored in time + price, so they stay put when the view moves or the timeframe changes */
function tToX(t){
  const a=barsNow(),n=a.length;if(!n||!chart)return null;
  const sec=TFS[ui.tf];let lo=0,hi=n-1,i=-1;
  while(lo<=hi){const m=(lo+hi)>>1;if(a[m].time<=t){i=m;lo=m+1}else hi=m-1}
  const lg=i<0?(t-a[0].time)/sec:i+(t-a[i].time)/sec;
  return chart.timeScale().logicalToCoordinate(lg);
}
function xToT(x){
  const a=barsNow(),n=a.length;if(!n||!chart)return null;
  const lg=chart.timeScale().coordinateToLogical(x);if(lg==null)return null;
  const sec=TFS[ui.tf];
  if(lg<=0)return a[0].time+lg*sec;
  if(lg>=n-1)return a[n-1].time+(lg-(n-1))*sec;
  const i=Math.floor(lg);return a[i].time+(lg-i)*sec;
}
const pToY=p=>SR.main?SR.main.priceToCoordinate(p):null;
const yToP=y=>SR.main?SR.main.coordinateToPrice(y):null;
const ptXY=pt=>{const x=tToX(pt.t),y=pToY(pt.p);return x==null||y==null?null:{x,y}};

/* ---------- drawings ---------- */
const TOOL_MODE={cursor:'none',trend:'drag',ray:'drag',ext:'drag',rect:'drag',ellipse:'drag',fib:'drag',measure:'drag',hline:'click',vline:'click',cross:'click',text:'text',brush:'brush'};
const GNAME={lines:'Trend lines',shapes:'Shapes'};
const GLAST={lines:'trend',shapes:'rect'};
const TGROUPS={
  lines:[['trend','Trend line'],['ray','Ray'],['ext','Extended line'],['hline','Horizontal line'],['vline','Vertical line'],['cross','Cross line']],
  shapes:[['rect','Rectangle'],['ellipse','Ellipse'],['brush','Brush']]
};
const dpref=()=>Object.assign({lock:false,hide:false,magnet:false},ui.dprefs||{});
function togglePref(k){ui.dprefs=Object.assign({},dpref(),{[k]:!dpref()[k]});save();updateToolbarState();renderDraw()}
function zoomChart(f){
  if(!chart)return;const ts=chart.timeScale(),r=ts.getVisibleLogicalRange();if(!r)return;
  const c=(r.from+r.to)/2,w=(r.to-r.from)*f/2;ts.setVisibleLogicalRange({from:c-w,to:c+w});
}
function snapPt(t,pr){
  if(!dpref().magnet)return {t,p:pr};
  const a=barsNow();if(!a.length)return {t,p:pr};
  let lo=0,hi=a.length-1;
  while(lo<hi){const m=(lo+hi)>>1;if(a[m].time<t)lo=m+1;else hi=m}
  const bar=a[lo];let best=pr,bd=Infinity;
  for(const v of [bar.open,bar.high,bar.low,bar.close]){const dd=Math.abs(v-pr);if(dd<bd){bd=dd;best=v}}
  if(Math.abs(best-pr)/pr>0.01)return {t,p:pr};
  return {t:bar.time,p:best};
}
function anchor(x,y){const t=xToT(x),pr=yToP(y);if(t==null||pr==null)return null;return snapPt(t,pr)}
function setTool(t){
  DRW.tool=t;
  if(TGROUPS.lines.some(x=>x[0]===t))GLAST.lines=t;
  if(TGROUPS.shapes.some(x=>x[0]===t))GLAST.shapes=t;
  const s=$('#dsvg');if(s)s.classList.toggle('draw',t!=='cursor');
  updateToolbarState();updateHint();
}
const svgW=()=>$('#dsvg').getBoundingClientRect().width;
const svgH=()=>$('#dsvg').getBoundingClientRect().height;
function shapeOf(d){
  const sel=DRW.sel===d.id,col=DCOL[d.type]||'var(--ink)',sw=sel?2:1.4;
  const W=svgW(),H=svgH(),id=' data-id="'+d.id+'"';
  const hd=(pt,h)=>'<circle'+id+' data-h="'+h+'" cx="'+pt.x+'" cy="'+pt.y+'" r="4.5" style="fill:var(--panel);stroke:'+col+';stroke-width:1.6"/>';
  if(d.type==='brush'){
    const P=(d.pts||[]).map(ptXY).filter(Boolean);if(P.length<2)return '';
    const path='M'+P.map(p=>p.x+' '+p.y).join(' L');
    return '<path'+id+' data-h="m" class="hit" d="'+path+'"/>'
      +'<path class="vis" d="'+path+'" style="fill:none;stroke:'+col+';stroke-width:'+sw+';stroke-linejoin:round;stroke-linecap:round"/>';
  }
  const A=ptXY(d.a);if(!A)return '';
  if(d.type==='hline'){
    const y=A.y;
    return '<line class="vis" x1="0" x2="'+W+'" y1="'+y+'" y2="'+y+'" style="stroke:'+col+';stroke-width:'+(sel?2:1.2)+'"/>'
      +'<line class="hit"'+id+' data-h="m" x1="0" x2="'+W+'" y1="'+y+'" y2="'+y+'"/>'
      +'<text class="vis" x="6" y="'+(y-5)+'" style="fill:'+col+'">'+px2(d.a.p)+'</text>';
  }
  if(d.type==='vline'){
    const x=A.x;
    return '<line class="vis" x1="'+x+'" x2="'+x+'" y1="0" y2="'+H+'" style="stroke:'+col+';stroke-width:'+(sel?2:1.2)+'"/>'
      +'<line class="hit"'+id+' data-h="m" x1="'+x+'" x2="'+x+'" y1="0" y2="'+H+'"/>'
      +(sel?hd(A,'a'):'');
  }
  if(d.type==='cross'){
    return '<line class="vis" x1="0" x2="'+W+'" y1="'+A.y+'" y2="'+A.y+'" style="stroke:'+col+';stroke-width:1.2"/>'
      +'<line class="vis" x1="'+A.x+'" x2="'+A.x+'" y1="0" y2="'+H+'" style="stroke:'+col+';stroke-width:1.2"/>'
      +'<line class="hit"'+id+' data-h="m" x1="0" x2="'+W+'" y1="'+A.y+'" y2="'+A.y+'"/>'
      +'<line class="hit"'+id+' data-h="m" x1="'+A.x+'" x2="'+A.x+'" y1="0" y2="'+H+'"/>'
      +(sel?hd(A,'a'):'');
  }
  if(d.type==='text')return '<text'+id+' data-h="m" x="'+A.x+'" y="'+A.y+'" style="fill:'+col+';font-size:12px;font-weight:500;stroke:var(--panel);stroke-width:3px;paint-order:stroke;stroke-linejoin:round">'+escH(d.text||'')+'</text>';
  const B=d.b?ptXY(d.b):null;
  if(!B)return '';
  const hs=sel?hd(A,'a')+hd(B,'b'):'';
  const dx=B.x-A.x,dy=B.y-A.y,L=Math.hypot(dx,dy)||1,K=Math.max(W,H)*4,ux=dx/L*K,uy=dy/L*K;
  if(d.type==='trend')return '<line class="vis" x1="'+A.x+'" y1="'+A.y+'" x2="'+B.x+'" y2="'+B.y+'" style="stroke:'+col+';stroke-width:'+sw+'"/>'
    +'<line class="hit"'+id+' data-h="m" x1="'+A.x+'" y1="'+A.y+'" x2="'+B.x+'" y2="'+B.y+'"/>'+hs;
  if(d.type==='ray'||d.type==='ext'){
    const x1=d.type==='ext'?A.x-ux:A.x,y1=d.type==='ext'?A.y-uy:A.y,x2=A.x+ux,y2=A.y+uy;
    return '<line class="vis" x1="'+x1+'" y1="'+y1+'" x2="'+x2+'" y2="'+y2+'" style="stroke:'+col+';stroke-width:'+sw+'"/>'
      +'<line class="hit"'+id+' data-h="m" x1="'+x1+'" y1="'+y1+'" x2="'+x2+'" y2="'+y2+'"/>'+hs;
  }
  if(d.type==='rect'){
    const x=Math.min(A.x,B.x),y=Math.min(A.y,B.y);
    return '<rect'+id+' data-h="m" x="'+x+'" y="'+y+'" width="'+Math.abs(dx)+'" height="'+Math.abs(dy)+'" style="fill:var(--accent-a);stroke:'+col+';stroke-width:'+sw+'"/>'+hs;
  }
  if(d.type==='ellipse'){
    return '<ellipse'+id+' data-h="m" cx="'+(A.x+B.x)/2+'" cy="'+(A.y+B.y)/2+'" rx="'+Math.abs(dx)/2+'" ry="'+Math.abs(dy)/2+'" style="fill:var(--accent-a);stroke:'+col+';stroke-width:'+sw+'"/>'+hs;
  }
  if(d.type==='measure'){
    const pa=d.a.p,pb=d.b.p,diff=pb-pa,pct=pa?diff/pa*100:0,bars=Math.round((d.b.t-d.a.t)/TFS[ui.tf]);
    const lbl=(diff>=0?'+':'')+px2(diff)+' ('+(pct>=0?'+':'')+pct.toFixed(2)+'%) · '+bars+' bars';
    const mx=(A.x+B.x)/2,my=(A.y+B.y)/2;
    return '<line class="vis" x1="'+A.x+'" y1="'+A.y+'" x2="'+B.x+'" y2="'+B.y+'" style="stroke:'+col+';stroke-width:'+sw+';stroke-dasharray:4 3"/>'
      +'<line class="hit"'+id+' data-h="m" x1="'+A.x+'" y1="'+A.y+'" x2="'+B.x+'" y2="'+B.y+'"/>'
      +'<text class="vis" x="'+mx+'" y="'+(my-6)+'" style="fill:'+col+'">'+escH(lbl)+'</text>'+hs;
  }
  if(d.type==='fib'){
    const lo=Math.min(A.x,B.x);
    let s='<line class="vis" x1="'+A.x+'" y1="'+A.y+'" x2="'+B.x+'" y2="'+B.y+'" style="stroke:'+col+';stroke-width:1;stroke-dasharray:4 3"/>'
      +'<line class="hit"'+id+' data-h="m" x1="'+A.x+'" y1="'+A.y+'" x2="'+B.x+'" y2="'+B.y+'"/>';
    for(const l of FIB_LV){
      const p=d.b.p+(d.a.p-d.b.p)*l,y=pToY(p);if(y==null)continue;
      s+='<line class="vis" x1="'+lo+'" x2="'+W+'" y1="'+y+'" y2="'+y+'" style="stroke:'+col+';stroke-width:1;opacity:'+(l===0||l===1?1:.6)+'"/>'
        +'<text class="vis" x="'+(lo+4)+'" y="'+(y-3)+'" style="fill:'+col+'">'+(l*100).toFixed(1)+'%  '+px2(p)+'</text>';
    }
    return s+hs;
  }
  return '';
}
function renderDraw(){
  const svg=$('#dsvg');if(!svg||!SR.main)return;
  if(dpref().hide){svg.innerHTML='';return}
  const list=DRAWS().concat(DRW.pending?[DRW.pending]:[]);
  let out='';for(const d of list)out+=shapeOf(d);
  svg.innerHTML=out;
}
function deleteSel(){
  if(DRW.sel==null)return;
  DR[ui.sym]=DRAWS().filter(d=>d.id!==DRW.sel);
  DRW.sel=null;saveDraw();renderDraw();
}
function clearDraws(){
  const n=DRAWS().length;if(!n)return;
  if(!confirm('Remove all '+n+' drawings on '+ui.sym+'?'))return;
  DR[ui.sym]=[];DRW.sel=null;saveDraw();renderDraw();
}
function drawDown(e){
  if(e.button)return;
  const svg=$('#dsvg'),r=svg.getBoundingClientRect(),p={x:e.clientX-r.left,y:e.clientY-r.top};
  if(DRW.tool!=='cursor'){
    e.preventDefault();
    const mode=TOOL_MODE[DRW.tool];
    if(mode==='text'){
      const t=xToT(p.x),pr=yToP(p.y);if(t==null||pr==null)return;
      const s=window.prompt('Text for this note','');
      if(s&&s.trim()){const d={id:newId(),type:'text',text:s.trim().slice(0,80),a:{t,p:pr},b:{t,p:pr}};DRAWS().push(d);DRW.sel=d.id;saveDraw()}
      setTool('cursor');renderDraw();return;
    }
    const a=anchor(p.x,p.y);if(!a)return;
    if(mode==='click'){
      const d={id:newId(),type:DRW.tool,a,b:{...a}};
      DRAWS().push(d);DRW.sel=d.id;saveDraw();setTool('cursor');renderDraw();return;
    }
    if(mode==='brush'){
      DRW.pending={id:newId(),type:'brush',pts:[a]};
      DRW.drag={create:true,brush:true,sx:p.x,sy:p.y,moved:false};
    }else{
      DRW.pending={id:newId(),type:DRW.tool,a,b:{...a}};
      DRW.drag={mode:'b',create:true,sx:p.x,sy:p.y,moved:false};
    }
    try{svg.setPointerCapture(e.pointerId)}catch(_){}
    renderDraw();return;
  }
  const el=e.target.closest('[data-id]');
  if(!el){if(DRW.sel!=null){DRW.sel=null;renderDraw()}return}
  const d=DRAWS().find(x=>x.id===el.dataset.id);if(!d)return;
  e.preventDefault();
  DRW.sel=d.id;
  if(dpref().lock){renderDraw();return} // locked drawings can be selected but not moved
  DRW.drag={mode:el.dataset.h||'m',id:d.id,sx:p.x,sy:p.y,a0:d.a?{...d.a}:null,b0:d.b?{...d.b}:null,pts0:d.pts?JSON.parse(JSON.stringify(d.pts)):null};
  try{svg.setPointerCapture(e.pointerId)}catch(_){}
  renderDraw();
}
function drawMove(e){
  const g=DRW.drag;if(!g)return;
  const r=$('#dsvg').getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top;
  if(Math.hypot(x-g.sx,y-g.sy)>4)g.moved=true;
  if(g.create&&g.brush){
    const d=DRW.pending,t=xToT(x),pr=yToP(y);if(!d||t==null||pr==null)return;
    const last=ptXY(d.pts[d.pts.length-1]);
    if(!last||Math.hypot(x-last.x,y-last.y)>3)d.pts.push({t,p:pr});
    renderDraw();return;
  }
  const d=g.create?DRW.pending:DRAWS().find(z=>z.id===g.id);if(!d)return;
  if(g.mode==='m'){
    const dx=x-g.sx,dy=y-g.sy;
    const mv=p0=>{const X=tToX(p0.t),Y=pToY(p0.p);if(X==null||Y==null)return null;const t=xToT(X+dx),pr=yToP(Y+dy);return t==null||pr==null?null:{t,p:pr}};
    if(d.pts){const n=(g.pts0||[]).map(mv);if(n.length&&n.every(Boolean))d.pts=n}
    else if(g.a0){const a=mv(g.a0);if(a){d.a=a;d.b=g.b0?(mv(g.b0)||d.b):d.b}}
  }else{
    const an=anchor(x,y);if(!an)return;
    d[g.mode]=an;
  }
  renderDraw();
}
function drawUp(e){
  const g=DRW.drag;if(!g)return;DRW.drag=null;
  try{$('#dsvg').releasePointerCapture(e.pointerId)}catch(_){}
  if(g.create){
    const d=DRW.pending;DRW.pending=null;
    if(d&&g.moved&&(!g.brush||d.pts.length>1)){DRAWS().push(d);DRW.sel=d.id;saveDraw()}
    setTool('cursor');renderDraw();return;
  }
  saveDraw();renderDraw();
}

/* ---------- trading on the chart: order labels you can drag, and chips you drag onto the chart ---------- */
function ordLabel(o){
  if(o.tag)return o.tag;
  return (o.type==='limit'?'Limit':o.type==='stop'?'Stop':'Trailing stop')+(o.type==='trail'?'':' '+(o.side==='buy'?'buy':'sell'));
}
function setPillText(el,o,price,edge){
  const pre=edge==='top'?'▲ ':edge==='bot'?'▼ ':'';
  const full=ordLabel(o),short={'Stop loss':'SL','Take profit':'TP','Trailing stop':'TS'}[full]||full;
  // expected result if this exit fills at its price (the price itself is on the price scale)
  const pos=S.pos[o.sym],exp=o.reduceOnly&&pos&&price>0?(price-pos.avg)*pos.qty*uf(o.sym):null;
  el.querySelector('.tq').textContent=pre+fq(o.sym,o.qty);
  el.querySelector('.tx').textContent=' · '+short+(exp!=null?' · '+smoney(exp):'');
  // colour by type: stop loss red, take profit blue, other orders by side
  const kind=o.tag==='Stop loss'?'sl':o.tag==='Take profit'?'tp':(o.side==='buy'?'buy':'sell');
  el.classList.toggle('buy',kind==='buy');el.classList.toggle('sell',kind==='sell'||kind==='sl');el.classList.toggle('tp',kind==='tp');
  el.classList.toggle('sl',kind==='sl'); // stop loss: outlined, with the quantity filled
  el.classList.toggle('ord',!o.reduceOnly); // entry orders: same outlined design, blue for long and red for short
  el.classList.toggle('nodrag',!canDragOrd(o));
  el.title=full+' · '+(canDragOrd(o)?'Drag up or down to change the price':'Moves automatically');
}
function pillEl(o){
  let el=PILLS[o.id];
  if(!el){
    el=document.createElement('div');el.className='tpill';el.dataset.oid=o.id;
    el.innerHTML='<span class="tq"></span><span class="tx"></span><button type="button" class="tx-x" title="Cancel order" aria-label="Cancel order">×</button>';
    el.addEventListener('pointerdown',pillDown);el.addEventListener('pointermove',pillMove);
    el.addEventListener('pointerup',pillUp);el.addEventListener('pointercancel',pillCancel);
    el.querySelector('.tx-x').addEventListener('click',()=>cancelFromPill(o.id));
    $('#tlayer').appendChild(el);PILLS[o.id]=el;
  }
  return el;
}
function renderTrade(){
  const box=$('#tlayer');if(!box||!SR.main)return;
  const H=$('#dsvg').getBoundingClientRect().height,want={};
  for(const o of S.orders){
    if(o.sym!==ui.sym)continue;
    const price=o.type==='limit'?o.limit:o.stop;
    if(!(price>0))continue;
    const el=pillEl(o);want[o.id]=1;
    el.style.left='12px';el.style.right='auto'; // order labels sit on the chart's left edge, 12px in
    if(TDRAG&&TDRAG.oid===o.id)continue; // while dragging, the pointer decides where it sits
    let y=pToY(price),edge='';
    if(y==null)continue;
    if(y<10){y=10;edge='top'}else if(y>H-10){y=H-10;edge='bot'}
    el.style.top=y+'px';
    setPillText(el,o,price,edge);
  }
  for(const id in PILLS)if(!want[id]){PILLS[id].remove();delete PILLS[id]}
}
function restingError(o,px){
  const m=M[o.sym];
  if(o.type==='trail'&&((o.side==='sell'&&px<o.stop)||(o.side==='buy'&&px>o.stop)))return 'A trailing stop can only move toward the price';
  if(o.type==='limit'){
    if(o.side==='buy'&&px>=m.ask)return 'A buy limit must sit below the ask ('+px2(m.ask)+')';
    if(o.side==='sell'&&px<=m.bid)return 'A sell limit must sit above the bid ('+px2(m.bid)+')';
  }else if(o.type==='stop'||o.type==='trail'){
    if(o.side==='buy'&&px<=m.ask)return 'A buy stop must sit above the ask ('+px2(m.ask)+')';
    if(o.side==='sell'&&px>=m.bid)return 'A sell stop must sit below the bid ('+px2(m.bid)+')';
  }
  return '';
}
function pillDown(e){
  if(e.button||e.target.closest('.tx-x'))return;
  const el=e.currentTarget,o=ordById(+el.dataset.oid);
  if(!o||!canDragOrd(o))return;
  e.preventDefault();
  try{el.setPointerCapture(e.pointerId)}catch(_){}
  TDRAG={oid:o.id,pid:e.pointerId,el,px0:o.type==='limit'?o.limit:o.stop,price:null};
  el.classList.add('drag');
}
function pillMove(e){
  const g=TDRAG;if(!g||g.pid!==e.pointerId)return;
  const o=ordById(g.oid);if(!o)return;
  const r=$('#dsvg').getBoundingClientRect(),y=Math.min(Math.max(e.clientY-r.top,8),r.height-8);
  const p=yToP(y);if(p==null)return;
  const px=Number(p.toFixed(PR()));
  g.price=px;g.el.style.top=y+'px';
  setPillText(g.el,o,px,'');
  const bad=restingError(o,px);
  g.el.classList.toggle('bad',!!bad);
  if(bad)g.el.title=bad;
  const ln=LINE_BY_OID[o.id];if(ln)try{ln.applyOptions({price:px})}catch(_){}
}
function restorePill(){dirty.lines=true;renderAll(true)}
function pillUp(e){
  const g=TDRAG;if(!g||g.pid!==e.pointerId)return;
  TDRAG=null;g.el.classList.remove('drag','bad');
  try{g.el.releasePointerCapture(e.pointerId)}catch(_){}
  const o=ordById(g.oid);if(!o)return;
  if(g.price==null||g.price===g.px0){restorePill();return}
  const err=restingError(o,g.price);
  if(err){toast(err,'err');restorePill();return}
  if(o.type==='limit')o.limit=g.price;else o.stop=g.price;
  dirty.orders=true;dirty.lines=true;
  processOrders(o.sym);
  save();renderAll(true);
  toast('Order moved to '+px2(g.price)+' · '+ordLabel(o),'ok');
}
function pillCancel(e){
  const g=TDRAG;if(!g||g.pid!==e.pointerId)return;
  TDRAG=null;g.el.classList.remove('drag','bad');restorePill();
}
function cancelFromPill(id){
  const o=ordById(id);if(!o)return;
  cancelOrder(o,'Order cancelled');
  if(o.oco)S.orders.filter(x=>x.oco===o.oco).forEach(x=>cancelOrder(x,'',true));
  save();renderAll(true);
}
function placeKind(side,px){
  const m=M[ui.sym];
  if(side==='buy')return px<m.ask?'limit':px>m.ask?'stop':null;
  return px>m.bid?'limit':px<m.bid?'stop':null;
}
function dropOrder(side,px,qOverride){
  const sym=ui.sym,m=M[sym];
  if(m.open===false){toast(MODE==='in'?'NSE is closed (9:15 to 15:30 IST, Mon to Fri). Orders reopen with the market.':'The forex market is closed (weekend).','err');return}
  const kind=placeKind(side,px);
  if(!kind){toast('Drop the order above or below the current price','err');return}
  const q=qOverride!=null?qOverride:parseFloat($('#qty').value),st=m.info.step;
  if(!(q>0)){toast('Set a quantity in the Trade panel first','err');return}
  if(Math.abs(q/st-Math.round(q/st))>1e-6){toast('Quantity must be a multiple of '+st+'.','err');return}
  if(!marginCheck(sym,(side==='buy'?1:-1)*q,px).ok){toast('Not enough buying power for this order','err');return}
  placeOrder({sym,side,type:kind,qty:q,limit:kind==='limit'?px:undefined,stop:kind==='stop'?px:undefined});
  renderAll(true);
}
function startPlace(side,e){
  if(e.button)return;
  e.preventDefault();
  PLACE={side,pid:e.pointerId,price:null};
  document.body.classList.add('placing');
  window.addEventListener('pointermove',placeMove);
  window.addEventListener('pointerup',placeUp);
  window.addEventListener('pointercancel',placeCancel);
}
function placeMove(e){
  if(!PLACE)return;
  const r=$('#dsvg').getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top,g=$('#ghost');
  const p=x>=0&&x<=r.width&&y>=0&&y<=r.height?yToP(y):null;
  PLACE.price=p==null?null:Number(p.toFixed(PR()));
  if(PLACE.price==null){g.hidden=true;return}
  const kind=placeKind(PLACE.side,PLACE.price);
  g.hidden=false;g.className='ghost '+PLACE.side;g.style.top=y+'px';g.style.right=psW()+'px';
  g.querySelector('.tq').textContent=fq(ui.sym,parseFloat($('#qty').value)||0);
  g.querySelector('.tx').textContent=kind?(kind==='limit'?'Limit':'Stop')+' '+PLACE.side+' @ '+px2(PLACE.price):'Drop away from the price';
}
function cleanupPlace(){
  PLACE=null;document.body.classList.remove('placing');
  window.removeEventListener('pointermove',placeMove);window.removeEventListener('pointerup',placeUp);window.removeEventListener('pointercancel',placeCancel);
  const g=$('#ghost');if(g)g.hidden=true;
}
function placeUp(e){
  if(!PLACE)return;
  const P=PLACE;cleanupPlace();
  if(P.price!=null)dropOrder(P.side,P.price);
}
function placeCancel(){if(PLACE)cleanupPlace()}

/* ---------- drag TP / SL / trailing stop from the position bar onto the chart ---------- */
const PROT_NAME={tp:'Take profit',sl:'Stop loss',trail:'Trailing stop'};
let PROT=null;
function startProtect(kind,e){
  if(e.button||!S.pos[ui.sym])return;
  e.preventDefault();
  PROT={kind,pid:e.pointerId,price:null};
  document.body.classList.add('placing');
  window.addEventListener('pointermove',protMove);
  window.addEventListener('pointerup',protUp);
  window.addEventListener('pointercancel',protCancel);
}
function protMove(e){
  if(!PROT)return;
  const r=$('#dsvg').getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top,g=$('#ghost');
  const p=x>=0&&x<=r.width&&y>=0&&y<=r.height?yToP(y):null;
  PROT.price=p==null?null:rpx(p);
  if(PROT.price==null){g.hidden=true;return}
  g.hidden=false;g.className='ghost';g.style.setProperty('--c',css(PROT.kind==='tp'?'--up':'--down'));
  g.style.top=y+'px';g.style.right=psW()+'px';
  g.querySelector('.tq').textContent='';
  g.querySelector('.tx').textContent=PROT_NAME[PROT.kind]+' @ '+px2(PROT.price);
}
function cleanupProtect(){
  PROT=null;document.body.classList.remove('placing');
  if(document.activeElement&&document.activeElement.closest('#posbar'))document.activeElement.blur(); // hide the buttons again
  window.removeEventListener('pointermove',protMove);window.removeEventListener('pointerup',protUp);window.removeEventListener('pointercancel',protCancel);
  const g=$('#ghost');if(g)g.hidden=true;
}
function protUp(){
  if(!PROT)return;
  const P=PROT;cleanupProtect();
  if(P.price!=null)addProtect(P.kind,P.price);
  renderAll(true);
}
function protCancel(){if(PROT)cleanupProtect()}
function renderOverlay(){renderDraw();renderTrade();renderPosBar();updateLiveLines();renderSessions();updateAxCount()}
// session breaks: a dashed line at the first bar of each new day (not on the daily timeframe)
function renderSessions(){
  const host=$('#chart').parentElement;if(!host||!chart)return;
  let L=$('#sbLayer');
  if(!L){L=document.createElement('div');L.id='sbLayer';L.setAttribute('aria-hidden','true');host.appendChild(L)}
  const C=chartPref(),on=!!C.sbOn&&TFS[ui.tf]<86400&&!!SR.main;
  L.hidden=!on;L.innerHTML='';
  if(!on)return;
  const arr=cur(),ts2=chart.timeScale(),w=host.clientWidth;let pd=null;
  for(const b of arr){
    const d=Math.floor(b.time/86400),start=pd!==null&&d!==pd;pd=d;
    if(!start)continue;
    const x=ts2.timeToCoordinate(b.time);
    if(x==null||x<0||x>w)continue;
    const line=document.createElement('div');line.className='sbl';line.style.left=x+'px';
    if(C.sbC)line.style.borderLeftColor=C.sbC;
    L.appendChild(line);
  }
}

/* ---------- chart settings (TradingView-style options) ---------- */
function showChartTab(t){
  document.querySelectorAll('#cdlg .cdlg-nav button').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.tab===t)));
  document.querySelectorAll('#cdlg [data-pane]').forEach(s=>s.hidden=s.dataset.pane!==t);
}
// colours remember the theme's value at open: saving one unchanged keeps following the theme (light or dark)
const CHART_COLOURS={cBodyUp:'up',cBodyDn:'dn',cBorUp:'borUp',cBorDn:'borDn',cWickUp:'wickUp',cWickDn:'wickDn',cBg:'bg',cGridC:'gridC',cTxtC:'txtC',cScaleC:'scaleC',cXhC:'xhC',cWmC:'wmC',cLgBgC:'lgBgC',cSbC:'sbC'};
const CHART_CHECKS={cPrev:'prev',cBodyOn:'bodyOn',cBorOn:'borOn',cWickOn:'wickOn',cLegend:'legend',cLgOhlc:'lgOhlc',cLgChg:'lgChg',cLgVol:'lgVol',cLgDay:'lgDay',cVolBars:'vol',cMagnet:'magnet',cBtn:'btn',cTPos:'tPos',cTOrd:'tOrd',cTAlert:'tAlert',cLgInd:'lgInd',cLgBg:'lgBg',cCountdown:'countdown',cPrevDay:'prevDay',cDayHL:'dayHL',cAvgC:'avgC',cBidAsk:'bidAsk',cWmOn:'wmOn',cInvert:'invert',cNavOn:'navOn',cNavZoom:'navZoom',cNavScroll:'navScroll',cNavReset:'navReset'};
const CHART_SELECTS={cPrec:'prec',cTz:'tz',cLgTitle:'lgTitle',cLastMode:'lastMode',cGridMode:'gridMode',cTxtSz:'txtSz',cScaleSide:'scaleSide',cScaleMode:'scaleMode',cNotif:'notif',cPnl:'pnl',cNavPos:'navPos',cNavSize:'navSize'};
const SB_CHECKS={cSbOn:'sbOn'};
const CHART_NUMBERS={cMTop:'mTop',cMBot:'mBot',cMRight:'mRight'};
function showChartTab(t){
  document.querySelectorAll('#cdlg .cdlg-nav button').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.tab===t)));
  document.querySelectorAll('#cdlg [data-pane]').forEach(s=>s.hidden=s.dataset.pane!==t);
}
// colours remember the theme's value at open: saving one unchanged keeps following the theme (light or dark)
function fillChartSettings(){
  const p=chartPref();
  const theme={cBodyUp:css('--up'),cBodyDn:css('--down'),cBorUp:css('--up'),cBorDn:css('--down'),cWickUp:css('--up'),cWickDn:css('--down'),cBg:css('--panel'),cGridC:css('--grid'),cTxtC:css('--muted'),cSbC:css('--line'),cScaleC:css('--line'),cXhC:'#758696',cWmC:'#b2b5be',cLgBgC:css('--panel')};
  const shown={cBodyUp:p.up||theme.cBodyUp,cBodyDn:p.dn||theme.cBodyDn,cBorUp:p.borUp||p.up||theme.cBorUp,cBorDn:p.borDn||p.dn||theme.cBorDn,cWickUp:p.wickUp||p.up||theme.cWickUp,cWickDn:p.wickDn||p.dn||theme.cWickDn,cBg:p.bg||theme.cBg,cGridC:p.gridC||theme.cGridC,cTxtC:p.txtC||theme.cTxtC,cSbC:p.sbC||theme.cSbC,cScaleC:p.scaleC||theme.cScaleC,cXhC:p.xhC||theme.cXhC,cWmC:p.wmC||theme.cWmC,cLgBgC:p.lgBgC||theme.cLgBgC};
  for(const id in theme){$('#'+id).value=shown[id];$('#'+id).dataset.def=theme[id]}
  for(const id in CHART_CHECKS)$('#'+id).checked=!!p[CHART_CHECKS[id]];
  for(const id in SB_CHECKS)$('#'+id).checked=!!p[SB_CHECKS[id]];
  for(const id in CHART_SELECTS)$('#'+id).value=String(p[CHART_SELECTS[id]]);
  for(const id in CHART_NUMBERS)$('#'+id).value=p[CHART_NUMBERS[id]];
  $('#cH12').value=p.h12?'12':'24';
  $('#cInstant').checked=!!ui.instant;
  showChartTab('sym');
}
function saveChartSettings(){
  const pick=id=>{const el=$('#'+id);return el.value.toLowerCase()===String(el.dataset.def).toLowerCase()?null:el.value};
  const c={};
  for(const id in CHART_COLOURS)c[CHART_COLOURS[id]]=pick(id);
  for(const id in CHART_CHECKS)c[CHART_CHECKS[id]]=$('#'+id).checked;
  for(const id in SB_CHECKS)c[SB_CHECKS[id]]=$('#'+id).checked;
  for(const id in CHART_SELECTS)c[CHART_SELECTS[id]]=$('#'+id).value;
  for(const id in CHART_NUMBERS){const v=parseInt($('#'+id).value,10);c[CHART_NUMBERS[id]]=isNaN(v)?CHART_NUMBER_DEF[id]:Math.max(0,Math.min(50,v))}
  c.txtSz=+c.txtSz;c.h12=$('#cH12').value==='12';c.grid=c.gridMode!=='none';
  if(!!ui.instant!==$('#cInstant').checked)$('#instBtn').click(); // same switch as the header button
  const colours={};
  for(const k of CHART_COLOUR_KEYS){colours[k]=c[k];delete c[k]}
  ui.chart=c;
  ui.chartTheme=ui.chartTheme||{light:{},dark:{}};
  ui.chartTheme[chartThemeKey()]=colours;
  dirty.lines=true;save();rebuild();applyChartChrome();$('#cdlg').close();toast('Chart settings saved for the '+chartThemeKey()+' theme','ok');
}
const CHART_NUMBER_DEF={cMTop:10,cMBot:8,cMRight:10};
function resetChartSettings(){ui.chart={};ui.chartTheme={light:{},dark:{}};save();rebuild();fillChartSettings()}

/* ---------- protection on an open position: target, stop loss, trailing stop ---------- */
const TAGS={tp:'Take profit',sl:'Stop loss',trail:'Trailing stop'};
const rpx=v=>Number(v.toFixed(PR()));
function addProtect(kind,atPx){
  const sym=ui.sym,p=S.pos[sym];if(!p){toast('No open position to protect','err');return}
  const m=M[sym],long=p.qty>0,side=long?'sell':'buy',q=Math.abs(p.qty),tag=TAGS[kind];
  if(S.orders.some(o=>o.sym===sym&&o.reduceOnly&&o.tag===tag)){toast(tag+' already set · drag it on the chart to move it','err');return}
  const ref=long?m.bid:m.ask;
  const o={sym,side,qty:q,reduceOnly:true,tag};
  if(kind==='trail'){
    const dragged=atPx!=null; // dropped on the chart: its distance from the price is the trail
    const abs=dragged||$('#trailUnit').value==='abs';
    const v=dragged?(rpx(Math.abs(atPx-ref))||1):abs?(parseFloat($('#trailVal').value)||1):Math.min(49,Math.max(.1,parseFloat($('#trailVal').value)||1));
    if(abs&&v>=ref){toast('Trail amount must be smaller than the price','err');return}
    const st=abs?(long?ref-v:ref+v):(long?ref*(1-v/100):ref*(1+v/100));
    Object.assign(o,{type:'trail',trailMode:abs?'abs':'pct',trailVal:v,ext:ref,stop:rpx(st)});
  }else{
    const at=atPx!=null?atPx:(kind==='tp'?(long?m.price*1.02:m.price*.98):(long?m.price*.98:m.price*1.02));
    o.type=kind==='tp'?'limit':'stop';
    if(kind==='tp')o.limit=rpx(at);else o.stop=rpx(at);
    const err=restingError(o,kind==='tp'?o.limit:o.stop);
    if(err){toast(err,'err');return}
    // a target and a stop loss on the same position cancel each other when one fills
    const sib=S.orders.find(x=>x.sym===sym&&x.reduceOnly&&x.tag===(kind==='tp'?'Stop loss':'Take profit'));
    if(sib){const id='o'+S.nextId;sib.oco=id;o.oco=id}
  }
  placeOrder(o);
  renderAll(true);
}
function plText(p,pl){
  const pct=p.avg>0?(M[ui.sym].price/p.avg-1)*100*(p.qty>0?1:-1):0,m=chartPref().pnl||'money';
  if(m==='percent')return spct(pct);
  if(m==='both')return smoney(pl)+' ('+spct(pct)+')';
  return smoney(pl);
}
function renderPosBar(){
  const bar=$('#posbar');if(!bar)return;
  const p=S.pos[ui.sym];if(!p){bar.hidden=true;return}
  const pl=(M[ui.sym].price-p.avg)*p.qty*uf(ui.sym);
  // quantity filled in the side's colour, then the P&L in an outlined pill; the direction is in the tooltip
  $('#pbText').innerHTML='<span class="tq">'+fq(ui.sym,Math.abs(p.qty))+'</span><span class="tx">'+plText(p,pl)+'</span>';
  $('#pbText').title=(p.qty>0?'Long':'Short')+' position';
  // hide TP / SL / TS once that protection is already on the chart
  for(const [id,k] of [['pbTp','tp'],['pbSl','sl'],['pbTr','trail']])
    $('#'+id).classList.toggle('done',S.orders.some(o=>o.sym===ui.sym&&o.reduceOnly&&o.tag===TAGS[k]));
  // sit the bar on the position's average-price line; hide it if that price is off the chart
  bar.style.setProperty('--c',p.qty>0?css('--accent'):css('--down')); // long is blue, short is red
  bar.hidden=false;
  const y=pToY(p.avg),H=bar.parentElement.clientHeight;
  if(y==null||y<0||y>H){bar.hidden=true;return}
  bar.style.top=Math.max(0,Math.min(y-bar.offsetHeight/2,H-bar.offsetHeight))+'px';
}

/* ---------- right-click menu on the chart ---------- */
function openCtx(e){
  e.preventDefault();
  const r=$('#dsvg').getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top;
  const raw=yToP(y);if(raw==null)return;
  const p=rpx(raw),pos=S.pos[ui.sym],box=$('#ctxmenu');
  const items=[['buy','Buy at '+px2(p)],['sell','Sell at '+px2(p)],['alert','Alert at '+px2(p)]];
  if(pos){items.push(['tp','Take profit at '+px2(p)],['sl','Stop loss at '+px2(p)])}
  items.push(['reset','Reset chart view'],['chart','Chart settings…']);
  box.innerHTML=items.map(([a,l])=>'<button type="button" data-act="'+a+'">'+escH(l)+'</button>').join('');
  box.dataset.px=p;
  box.style.left=Math.max(0,Math.min(x,r.width-190))+'px';
  box.style.top=Math.max(0,Math.min(y,r.height-items.length*30-12))+'px';
  box.hidden=false;
}
function bindTrade(){
  $('#pbTp').onclick=()=>addProtect('tp');
  $('#pbSl').onclick=()=>addProtect('sl');
  $('#pbTr').onclick=()=>addProtect('trail');
  [['pbTp','tp'],['pbSl','sl'],['pbTr','trail']].forEach(([id,k])=>$('#'+id).addEventListener('pointerdown',e=>startProtect(k,e)));
  $('#posbar').addEventListener('click',e=>{const b=e.target.closest('button');if(b)b.blur()});
  $('#pbClose').onclick=()=>{closePosition(ui.sym);renderAll(true)};
  // header switch: show or hide the instant SELL / BUY row on the chart (remembered)
  // normal mode: SELL / BUY on the chart open the order ticket; instant mode: quantity box and one-click orders
  const ib=$('#instBtn'),qrow=document.querySelector('.qtrade'),qwrap=qrow.querySelector('.qqwrap');
  const applyInstant=()=>{const on=!!ui.instant;qrow.classList.toggle('simple',!on);qwrap.hidden=!on;ib.classList.toggle('on',on);ib.setAttribute('aria-pressed',String(on));ib.title='Instant trading: '+(on?'on':'off');
    $('#qSell').title=on?'Sell now at market (quantity from the Trade panel)':'Sell: open the order ticket';$('#qBuy').title=on?'Buy now at market (quantity from the Trade panel)':'Buy: open the order ticket'};
  ib.addEventListener('click',()=>{ui.instant=!ui.instant;save();applyInstant()});
  applyInstant();
  // the order ticket moves into the popup dialog (its controls keep their ids)
  $('#tdBody').appendChild($('#pane-ticket'));$('#pane-ticket').hidden=false;
  $('#qSell').onclick=()=>{if(ui.instant)instantOrder('sell');else{openTicket();$('#sSell').click()}};
  $('#qQty').addEventListener('input',e=>{$('#qty').value=e.target.value});
  $('#qty').addEventListener('input',e=>{for(const id of ['#qQty','#qPopIn']){const el=$(id);if(el)el.value=e.target.value};rememberQty(e.target.value)});
  // chart quantity box: opens the keypad popover; typing syncs the other boxes without rounding
  const qp=$('#qPop');
  const showQp=()=>{qp.hidden=false};
  $('#qQty').addEventListener('focus',showQp);$('#qQty').addEventListener('click',showQp);
  $('#qQty').addEventListener('input',e=>{$('#qty').value=e.target.value;$('#qPopIn').value=e.target.value;rememberQty(e.target.value);fitQty();updateTicket()});
  $('#qPopIn').addEventListener('input',e=>{$('#qty').value=e.target.value;$('#qQty').value=e.target.value;rememberQty(e.target.value);updateTicket()});
  qp.querySelectorAll('[data-qset]').forEach(b=>b.addEventListener('click',()=>setQty(+b.dataset.qset)));
  qp.querySelectorAll('[data-qstep]').forEach(b=>b.addEventListener('click',()=>{
    const i=M[ui.sym].info,st=i.step*(i.step<1?10:1);setQty((parseFloat($('#qty').value)||0)+(+b.dataset.qstep)*st)}));
  $('#qpReset').addEventListener('click',()=>setQty(M[ui.sym].info.dq));
  document.addEventListener('pointerdown',e=>{if(!qp.contains(e.target)&&!e.target.closest('#qQty'))qp.hidden=true});
  document.addEventListener('keydown',e=>{if(e.key==='Escape')qp.hidden=true});
  $('#qBuy').onclick=()=>{if(ui.instant)instantOrder('buy');else{openTicket();$('#sBuy').click()}};
  const cm=$('#ctxmenu');
  $('.cwrap').addEventListener('contextmenu',openCtx);
  cm.addEventListener('click',e=>{
    const b=e.target.closest('button[data-act]');if(!b)return;
    const px=+cm.dataset.px,a=b.dataset.act;cm.hidden=true;
    if(a==='buy'||a==='sell')dropOrder(a,px);
    else if(a==='alert'){addAlert(ui.sym,px)}
    else if(a==='tp'||a==='sl')addProtect(a,px);
    else if(a==='reset')rebuild();
    else if(a==='chart'){fillChartSettings();$('#cdlg').showModal();return}
    renderAll(true);
  });
  document.addEventListener('pointerdown',e=>{if(!cm.contains(e.target))cm.hidden=true});
  document.addEventListener('keydown',e=>{if(e.key==='Escape')cm.hidden=true});
  bindAxPlus();
  bindBrand();
  bindPages();
  $('#mTrade').onclick=()=>openTicket();
}

/* ---------- "+" on the price axis: follows the pointer, opens actions at that price ---------- */
let AX_PX=null;
function axHide(){$('#axPlus').hidden=true;AX_PX=null}
function axMove(e){
  const plus=$('#axPlus'),menu=$('#axMenu');
  if(e.target.closest('#axPlus,#axMenu,.dtools,.qtrade,.posbar'))return;
  if(!menu.hidden)return;
  const cp=$('.cplot'),dr=$('#dsvg').getBoundingClientRect(),cr=cp.getBoundingClientRect();
  const y=e.clientY-dr.top,W=dr.width,H=dr.height;
  if(!SR.main||y<0||y>H||e.clientX<dr.left||e.clientX>dr.right){axHide();return}
  const raw=yToP(y);if(raw==null||!isFinite(raw)){axHide();return}
  AX_PX=rpx(raw);
  // on the chart's right edge (left edge when the scale is on the left), at the pointer's height
  let aw=60;try{aw=chart.priceScale(scaleSide()).width()||60}catch(_){}
  const x=scaleSide()==='left'?aw+14:W-aw-14;
  plus.style.left=(dr.left-cr.left+x)+'px';
  plus.style.top=(dr.top-cr.top+y)+'px';
  plus.hidden=false;
}
function axOpen(){
  const plus=$('#axPlus'),box=$('#axMenu');
  if(AX_PX==null)return;
  const p=AX_PX,m=M[ui.sym],sym=ui.sym,pos=S.pos[sym];
  const orderItem=side=>{const k=m?placeKind(side,p):null;const lbl=(side==='buy'?'Buy':'Sell')+' 1 '+sym+' @ '+px2(p)+(k?' '+k:'');return k?['o_'+side,lbl]:['',lbl+' (at market)',true]};
  const b=orderItem('buy'),s=orderItem('sell');
  const items=[
    ['alert','Create alert for '+px2(p),'',false],
    [b[0],b[1],'',!!b[2]],
    [s[0],s[1],'',!!s[2]],
    null,
    ['ticket','Create new order…','Shift+T',false],
    ['settings','Trading settings…','',false],
    ['hline','Draw horizontal line at '+px2(p),'Alt+H',false]
  ];
  if(pos){items.splice(4,0,['tp','Take profit at '+px2(p),'',false],['sl','Stop loss at '+px2(p),'',false])}
  box.innerHTML=items.map(it=>{
    if(!it)return '<div class="sep" role="separator"></div>';
    const [a,l,hk,dis]=it;
    return '<button type="button" role="menuitem" data-act="'+a+'"'+(dis||!a?' disabled':'')+'><span>'+escH(l)+'</span>'+(hk?'<span class="hk">'+hk+'</span>':'')+'</button>';
  }).join('');
  box.dataset.px=p;
  box.hidden=false;plus.setAttribute('aria-expanded','true');
  // the menu's right edge sits on the "+" and its top starts just above it
  const pr=plus.getBoundingClientRect(),cr=$('.cplot').getBoundingClientRect();
  box.style.left=Math.max(4,pr.right-cr.left-box.offsetWidth)+'px';
  box.style.top=Math.max(4,Math.min(pr.top-cr.top-8,cr.height-box.offsetHeight-4))+'px';
}
function axClose(){$('#axMenu').hidden=true;$('#axPlus').setAttribute('aria-expanded','false')}
function addHLine(px){
  const arr=cur(),t=arr.length?arr[arr.length-1].time:Math.floor(Date.now()/1000);
  const d={id:newId(),type:'hline',a:{t,p:px},b:{t,p:px}};
  DRAWS().push(d);DRW.sel=d.id;saveDraw();renderDraw();
}
/* ---------- pages: chart view, watchlist manager, settings ---------- */
let PAGE='chart',pgArmed=false,pgArmT=null;
function showPage(p){
  PAGE=p;
  $('.grid').hidden=p!=='chart';
  $('#page-watch').hidden=p!=='watch';
  $('#page-settings').hidden=p!=='settings';
  $('#page-account').hidden=p!=='account';
  if(p==='account')renderAcct();
  if(p==='watch')renderWM();
  if(p==='settings')fillPg();
  if(p==='chart')renderAll(true);
  document.querySelectorAll('.mnav [data-page]').forEach(b=>b.setAttribute('aria-current',String(b.dataset.page===p)));
  window.scrollTo(0,0);
}
function renderAcct(){
  if(PAGE!=='account')return;
  const eq=equity(),u=unreal(),ret=(eq/S.start-1)*100,bp=Math.max(0,eq-marginUsed())*S.lev;
  const realized=S.realized;
  const card=(l,v,c)=>'<div class="acc-card"><span>'+l+'</span><b'+(c?' class="'+c+'"':'')+'>'+v+'</b></div>';
  $('#accCards').innerHTML=[card('Equity',money(eq)),card('Cash',money(S.cash)),card('Buying power',money(bp)),card('Open P&amp;L',smoney(u),cls(u)),card('Realized P&amp;L',smoney(realized),cls(realized)),card('Total return',spct(ret),cls(ret)),card('Starting balance',money(S.start)),card('Leverage',S.lev+'×'),card('Spread',S.spr+' bp')].join('');
  const syms=Object.keys(S.pos);
  $('#accPos').innerHTML=syms.length?'<table class="acc-t"><thead><tr><th>Symbol</th><th class="r">Qty</th><th class="r">Avg</th><th class="r">Last</th><th class="r">P&amp;L</th><th></th></tr></thead><tbody>'+syms.map(k=>{const p=S.pos[k],pl=(M[k].price-p.avg)*p.qty*uf(k);return '<tr><td><b>'+k+'</b></td><td class="r">'+fq(k,p.qty)+'</td><td class="r">'+px2(p.avg)+'</td><td class="r">'+px2(M[k].price)+'</td><td class="r '+cls(pl)+'">'+smoney(pl)+'</td><td class="r"><button type="button" class="btn sm" data-close="'+k+'">Close</button></td></tr>'}).join('')+'</tbody></table>':'<p class="mut">No open positions.</p>';
  const open=S.orders.filter(o=>o.status==='open');
  $('#accOrd').innerHTML=open.length?'<ul class="wm-syms">'+open.map(o=>'<li><span class="wm-sym">'+escH(o.sym)+'</span><span class="mut">'+escH(o.side)+' '+escH(o.type)+' '+fq(o.sym,o.qty)+'</span><span class="wm-px">@ '+px2(o.limit??o.stop??M[o.sym].price)+'</span><button type="button" class="btn sm" data-cancel="'+o.id+'">Cancel</button></li>').join('')+'</ul>':'<p class="mut">No open orders.</p>';
  const recent=S.hist.slice(0,10);
  $('#accHist').innerHTML=recent.length?'<table class="acc-t"><thead><tr><th>Time</th><th>Symbol</th><th>Side</th><th class="r">Qty</th><th class="r">Price</th><th class="r">P&amp;L</th></tr></thead><tbody>'+recent.map(h=>'<tr><td>'+tstr(h.ts)+'</td><td><b>'+escH(h.sym)+'</b></td><td>'+escH(h.side)+'</td><td class="r">'+fq(h.sym,h.qty)+'</td><td class="r">'+px2(h.px)+'</td><td class="r">'+figCell(h.real)+'</td></tr>').join('')+'</tbody></table>':'<p class="mut">No trades yet.</p>';
}
function renderWM(){
  if(PAGE!=='watch')return;
  const L=activeList();
  $('#wmCards').innerHTML=ui.lists.map(l=>'<button type="button" class="wm-card" data-id="'+escH(l.id)+'" aria-current="'+(l.id===L.id)+'"><b>'+escH(l.name)+'</b><small>'+l.syms.length+'</small></button>').join('');
  $('#wmName').textContent=L.name;
  $('#wmCount').textContent=L.syms.length+' symbol'+(L.syms.length===1?'':'s')+' in this list. A symbol can be in more than one list.';
  $('#wmRows').innerHTML=L.syms.length?L.syms.map(s=>'<li><span class="wm-sym">'+escH(s)+'</span><span class="wm-px">'+(M[s]?px2(M[s].price):'–')+'</span><button type="button" class="btn sm" data-rm="'+escH(s)+'">Remove</button></li>').join(''):'<li class="empty">No symbols yet. Add one above or import a list.</li>';
  $('#wmSymOpts').innerHTML=Object.keys(M).sort().map(s=>'<option value="'+escH(s)+'">').join('');
}
function fillPg(){
  $('#pgBal').value=S.start;
  $('#pgLev').innerHTML=CFG[MODE].lev.map(l=>'<option value="'+l+'">'+(l===1?'1× (no leverage)':l+'×')+'</option>').join('');
  $('#pgLev').value=String(S.lev);$('#pgSpr').value=S.spr;
  pgArmed=false;$('#pgRst').textContent='Reset account';$('#pgRst').classList.remove('arm');
}
function bindPages(){
  document.addEventListener('click',e=>{const b=e.target.closest('[data-page]');if(b)showPage(b.dataset.page)});
  $('#wmCards').addEventListener('click',e=>{const b=e.target.closest('.wm-card');if(b)switchList(b.dataset.id)});
  $('#wmNew').onclick=()=>createList();
  $('#wmRen').onclick=()=>renameList();
  $('#wmImp').onclick=()=>$('#wlImport').click();
  $('#wmExp').onclick=()=>exportList();
  $('#wmClr').onclick=()=>clearList();
  $('#wmDel').onclick=()=>deleteList();
  $('#wmAdd').addEventListener('submit',e=>{
    e.preventDefault();
    const s=$('#wmAddIn').value.trim().toUpperCase();if(!s)return;
    if(!M[s]){toast('Unknown symbol: '+s,'err');return}
    const L=activeList();
    if(L.syms.includes(s)){toast(s+' is already in "'+L.name+'"','');return}
    L.syms.push(s);$('#wmAddIn').value='';
    refreshWatch();toast('Added '+s+' to "'+L.name+'"','ok');
  });
  $('#wmRows').addEventListener('click',e=>{const b=e.target.closest('button[data-rm]');if(b)removeFromList(b.dataset.rm)});
  $('#page-account').addEventListener('click',e=>{
    const c=e.target.closest('button[data-close]'),x=e.target.closest('button[data-cancel]');
    if(c){closePosition(c.dataset.close);renderAll(true)}
    else if(x){const o=S.orders.find(z=>z.id===+x.dataset.cancel);if(o){cancelOrder(o,'Order cancelled');renderAll(true)}}
  });
  $('#pgSave').onclick=()=>{
    const bal=Math.max(1000,parseFloat($('#pgBal').value)||CFG[MODE].bal);
    S.lev=parseInt($('#pgLev').value)||1;S.fee=0;S.spr=Math.min(50,Math.max(0,parseFloat($('#pgSpr').value)||0));
    for(const k in M)setBA(M[k]);save();renderAll(true);toast('Settings saved','ok');
  };
  $('#pgRst').onclick=()=>{
    const b=$('#pgRst');
    if(!pgArmed){pgArmed=true;b.textContent='Click again to erase everything';b.classList.add('arm');clearTimeout(pgArmT);pgArmT=setTimeout(()=>{pgArmed=false;b.textContent='Reset account';b.classList.remove('arm')},4000);return}
    const bal=Math.max(1000,parseFloat($('#pgBal').value)||CFG[MODE].bal),keepAl=S.alerts;
    S=defaults();S.alerts=keepAl;S.cash=S.start=bal;S.lev=parseInt($('#pgLev').value)||1;S.fee=0;S.spr=Math.min(50,Math.max(0,parseFloat($('#pgSpr').value)||0));
    S.eq=[{t:Math.floor(Date.now()/1000),v:bal}];
    for(const k in M)setBA(M[k]);
    if(eqChart){eqChart.remove();eqChart=null;eqSeries=null}
    dirty.orders=dirty.hist=dirty.lines=true;
    save();toast('Account reset to '+money(bal),'ok');rebuild();fillPg();renderAll(true);
  };
  $('#pgChart').onclick=()=>{fillChartSettings();showChartTab('sym');$('#cdlg').showModal()};
  $('#pgTrade').onclick=()=>{fillChartSettings();showChartTab('trading');$('#cdlg').showModal()};
  $('#pgTheme').onclick=()=>window.toggleTheme();
}

/* ---------- logo menu: pages ---------- */
const BRAND_ITEMS=[
  ['g','Pages'],
  ['chart','Chart view'],
  ['watch','Watchlist manager'],
  ['account','Account manager'],
  ['settings','Settings'],
  ['g','Quick'],
  ['theme','Switch colour theme']
];
const BRAND_CLICK={theme:()=>window.toggleTheme()};
function brandClose(){const m=$('#brandMenu');m.hidden=true;$('#brandBtn').setAttribute('aria-expanded','false')}
function brandOpen(){
  const m=$('#brandMenu'),btn=$('#brandBtn');
  m.innerHTML=BRAND_ITEMS.map(([a,l])=>a==='g'?'<div class="grp" role="presentation">'+escH(l)+'</div>':'<button type="button" role="menuitem" data-act="'+a+'"><span>'+escH(l)+'</span></button>').join('');
  m.hidden=false;btn.setAttribute('aria-expanded','true');
  const r=btn.getBoundingClientRect();
  m.style.left=Math.max(4,r.left)+'px';
  m.style.top=(r.bottom+6)+'px';
}
function bindBrand(){
  $('#brandBtn').addEventListener('click',()=>{if(!$('#brandMenu').hidden)brandClose();else brandOpen()});
  $('#brandMenu').addEventListener('click',e=>{
    const b=e.target.closest('button[data-act]');if(!b)return;
    const a=b.dataset.act;brandClose();
    if(a==='chart'||a==='watch'||a==='account'||a==='settings'){showPage(a);return}
    const fn=BRAND_CLICK[a];if(fn)fn();
  });
  document.addEventListener('pointerdown',e=>{if(!$('#brandMenu').contains(e.target)&&!e.target.closest('#brandBtn'))brandClose()});
  document.addEventListener('keydown',e=>{if(e.key==='Escape')brandClose()});
  window.addEventListener('resize',brandClose);
}
function bindAxPlus(){
  const cw=$('.cplot');
  cw.addEventListener('pointermove',axMove);
  cw.addEventListener('pointerleave',()=>{if($('#axMenu').hidden)axHide()});
  $('#axPlus').addEventListener('click',()=>{if(!$('#axMenu').hidden)axClose();else axOpen()});
  $('#axMenu').addEventListener('click',e=>{
    const b=e.target.closest('button[data-act]');if(!b||b.disabled)return;
    const px=+$('#axMenu').dataset.px,a=b.dataset.act;axClose();axHide();
    if(a==='alert')addAlert(ui.sym,px);
    else if(a==='o_buy')dropOrder('buy',px,1);
    else if(a==='o_sell')dropOrder('sell',px,1);
    else if(a==='tp'||a==='sl')addProtect(a,px);
    else if(a==='ticket')openTicket();
    else if(a==='settings'){fillChartSettings();showChartTab('trading');$('#cdlg').showModal();return}
    else if(a==='hline')addHLine(px);
    renderAll(true);
  });
  document.addEventListener('pointerdown',e=>{if(!$('#axMenu').contains(e.target)&&!e.target.closest('#axPlus'))axClose()});
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape')axClose();
    if(/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName))return;
    if(e.shiftKey&&!e.altKey&&!e.ctrlKey&&(e.key==='T'||e.key==='t')){e.preventDefault();openTicket()}
    else if(e.altKey&&!e.ctrlKey&&!e.shiftKey&&(e.key==='h'||e.key==='H')&&M[ui.sym]){e.preventDefault();addHLine(rpx(M[ui.sym].price))}
  });
}

/* ---------- drawing toolbar (TradingView-style groups with flyouts) ---------- */
const ICO={
  cursor:'<path d="M4 2.5 12 8l-3.6.9 2.1 4.1-1.6.8-2.1-4.1L4 12.2z"/>',
  trend:'<path d="M3 12.5 13 3.5"/><circle cx="3" cy="12.5" r="1.3"/><circle cx="13" cy="3.5" r="1.3"/>',
  ray:'<path d="M3 12 13 4"/><path d="M9.5 3.6 13 4l-.4 3.5"/><circle cx="3" cy="12" r="1.2"/>',
  ext:'<path d="M1.5 11 14.5 5"/><circle cx="5.5" cy="9.1" r="1.2"/><circle cx="10.5" cy="6.9" r="1.2"/>',
  hline:'<path d="M2 8h12"/><circle cx="8" cy="8" r="1.5"/>',
  vline:'<path d="M8 2v12"/><circle cx="8" cy="8" r="1.5"/>',
  cross:'<path d="M2 8h12M8 2v12"/>',
  fib:'<path d="M2.5 3.5h11M2.5 7h11M2.5 10.5h11M2.5 13.5h11" opacity=".55"/><path d="M3 13.5 13 2.5"/>',
  rect:'<rect x="3" y="4.5" width="10" height="7" rx="1"/>',
  ellipse:'<ellipse cx="8" cy="8" rx="5.5" ry="3.8"/>',
  brush:'<path d="M2.5 12c2-5 3.5 2 5.5-2s2.5-1 5.5-4"/>',
  text:'<path d="M3.5 4V3h9v1M8 3v10M6 13h4"/>',
  measure:'<path d="M3 13 13 3"/><path d="M5 11l1.5 1.5M7.5 8.5 9 10M10 6l1.5 1.5"/>',
  zin:'<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 14 14M7 5v4M5 7h4"/>',
  zout:'<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 14 14M5 7h4"/>',
  magnet:'<path d="M4 3v5a4 4 0 0 0 8 0V3M4 3h2.5v5a1.5 1.5 0 0 0 3 0V3H12"/>',
  lock:'<rect x="3.5" y="7" width="9" height="6.5" rx="1"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/>',
  hide:'<path d="M1.5 8s2.3-4 6.5-4 6.5 4 6.5 4-2.3 4-6.5 4-6.5-4-6.5-4z"/><circle cx="8" cy="8" r="2"/>',
  del:'<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5"/>',
  clr:'<path d="M4 4l8 8M12 4l-8 8"/>',
  gear:'<circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v1.7M8 12.5v1.7M1.8 8h1.7M12.5 8h1.7M3.6 3.6l1.2 1.2M11.2 11.2l1.2 1.2M12.4 3.6l-1.2 1.2M4.8 11.2l-1.2 1.2"/>',
  up:'<path d="M8 13V3M4.5 6.5 8 3l3.5 3.5"/>',
  down:'<path d="M8 3v10M4.5 9.5 8 13l3.5-3.5"/>'
};
const svgI=p=>'<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">'+p+'</svg>';
const ICON_TITLE={cursor:'Cursor',trend:'Trend line',ray:'Ray',ext:'Extended line',hline:'Horizontal line',vline:'Vertical line',cross:'Cross line',fib:'Fib retracement',rect:'Rectangle',ellipse:'Ellipse',brush:'Brush',text:'Text note',measure:'Measure: drag to read price and bars',zin:'Zoom in',zout:'Zoom out',magnet:'Magnet: snap drawings to OHLC',lock:'Lock drawings',hide:'Hide drawings',del:'Delete selected drawing (Delete key)',clr:'Remove all drawings on this symbol',gear:'Chart settings'};
function buildToolbar(){
  const dt=$('#dtools');if(!dt)return;
  const T=id=>'<button type="button" class="dt" data-tool="'+id+'" aria-pressed="false" title="'+ICON_TITLE[id]+'" aria-label="'+ICON_TITLE[id]+'">'+svgI(ICO[id])+'</button>';
  const G=g=>'<button type="button" class="dt dgrp" data-group="'+g+'" aria-haspopup="true" aria-pressed="false" title="'+GNAME[g]+'" aria-label="'+GNAME[g]+'"><span class="gi"></span><i class="tri"></i></button>';
  const B=(id,attr,title)=>'<button type="button" class="dt" '+attr+' title="'+(title||ICON_TITLE[id])+'" aria-label="'+(title||ICON_TITLE[id])+'">'+svgI(ICO[id])+'</button>';
  dt.innerHTML=[
    T('cursor'),'<i class="dsep"></i>',
    G('lines'),T('fib'),G('shapes'),T('text'),T('measure'),
    '<i class="dsep"></i>',
    B('zin','data-zoom="in"'),B('zout','data-zoom="out"'),
    B('magnet','data-pref="magnet"'),B('lock','data-pref="lock"'),B('hide','data-pref="hide"'),
    '<i class="dsep"></i>',
    '<button type="button" class="dt pbuy" data-place="buy" title="Drag onto the chart to place a buy limit or stop at that price" aria-label="Buy: drag onto the chart">'+svgI(ICO.up)+'</button>',
    '<button type="button" class="dt psell" data-place="sell" title="Drag onto the chart to place a sell limit or stop at that price" aria-label="Sell: drag onto the chart">'+svgI(ICO.down)+'</button>',
    '<i class="dsep"></i>',
    B('del','data-act="del"'),B('clr','data-act="clr"'),B('gear','id="cSet"')
  ].join('');
}
function updateToolbarState(){
  const dt=$('#dtools');if(!dt)return;
  dt.querySelectorAll('[data-tool]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tool===DRW.tool)));
  dt.querySelectorAll('[data-group]').forEach(b=>{
    const g=b.dataset.group,cur=GLAST[g];
    b.querySelector('.gi').innerHTML=svgI(ICO[cur]);
    b.setAttribute('aria-pressed',String(TGROUPS[g].some(x=>x[0]===DRW.tool)));
  });
  dt.querySelectorAll('[data-pref]').forEach(b=>b.setAttribute('aria-pressed',String(!!dpref()[b.dataset.pref])));
}
function closeFly(){const f=$('#tflyout');if(f)f.hidden=true}
function openFlyout(g,btn){
  const fl=$('#tflyout'),dt=$('#dtools');
  if(!fl.hidden&&fl.dataset.g===g){closeFly();return}
  fl.innerHTML=TGROUPS[g].map(([id,name])=>'<button type="button" data-ftool="'+id+'">'+svgI(ICO[id])+'<span>'+name+'</span></button>').join('');
  fl.dataset.g=g;
  fl.style.top=(dt.offsetTop+btn.offsetTop)+'px';
  fl.hidden=false;
}
function bindDraw(){
  buildToolbar();
  const svg=$('#dsvg');
  svg.addEventListener('pointerdown',drawDown);svg.addEventListener('pointermove',drawMove);
  svg.addEventListener('pointerup',drawUp);svg.addEventListener('pointercancel',drawUp);
  const dt=$('#dtools');
  dt.addEventListener('click',e=>{
    const t=e.target.closest('button');if(!t)return;
    if(t.dataset.tool){setTool(t.dataset.tool);closeFly();return}
    if(t.dataset.group){setTool(GLAST[t.dataset.group]);openFlyout(t.dataset.group,t);return}
    if(t.dataset.zoom){zoomChart(t.dataset.zoom==='in'?.8:1.25);return}
    if(t.dataset.pref){togglePref(t.dataset.pref);return}
    if(t.dataset.act==='del'){deleteSel();return}
    if(t.dataset.act==='clr'){clearDraws();return}
  });
  dt.querySelectorAll('[data-place]').forEach(b=>b.addEventListener('pointerdown',e=>startPlace(b.dataset.place,e)));
  const fl=$('#tflyout');
  fl.addEventListener('click',e=>{
    const b=e.target.closest('[data-ftool]');if(!b)return;
    const id=b.dataset.ftool;GLAST[fl.dataset.g]=id;setTool(id);closeFly();
  });
  document.addEventListener('pointerdown',e=>{if(!fl.contains(e.target)&&!e.target.closest('[data-group]'))closeFly()});
  $('#cSet').onclick=()=>{fillChartSettings();$('#cdlg').showModal()};
  $('#cSave').onclick=saveChartSettings;$('#cReset').onclick=resetChartSettings;
  $('#cCancel').onclick=()=>$('#cdlg').close();
  applyChartChrome();
  document.querySelectorAll('#cdlg .cdlg-nav button').forEach(b=>b.onclick=()=>showChartTab(b.dataset.tab));
  $('#cdlg .cdlg-x').onclick=()=>$('#cdlg').close();
  document.addEventListener('keydown',e=>{
    if(/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName))return;
    if((e.key==='Delete'||e.key==='Backspace')&&DRW.sel!=null){e.preventDefault();deleteSel()}
    else if(e.key==='Escape'){
      closeFly();
      if(DRW.tool!=='cursor')setTool('cursor');
      else if(DRW.sel!=null){DRW.sel=null;renderDraw()}
    }
  });
  setTool('cursor');
}

/* ---------- events ---------- */
// fields of each indicator's settings dialog: [key, label, type, min, max]
// [key, label, type, tab, min, max, options, joinsPreviousRow]
const IND_FIELDS={
  ema:[['n','Period','num','in',1,500],['c','Colour','color','st'],['w','Line width','w','st',null,null,null,true]],
  bb:[['n','Length','num','in',2,200],['k','Std dev','num','in',0.5,5],['c','Colour','color','st'],['w','Line width','w','st',null,null,null,true]],
  rsi:[['n','Length','num','in',2,200],['c','Colour','color','st'],['w','Line width','w','st',null,null,null,true]],
  macd:[['f','Fast length','num','in',2,200],['s','Slow length','num','in',2,200],['g','Signal length','num','in',1,200],['c','MACD colour','color','st'],['w','Line width','w','st',null,null,null,true],['sc','Signal colour','color','st']],
  pivot:[['t','Type','sel','in',null,null,[['trad','Traditional'],['fib','Fibonacci'],['woodie','Woodie'],['classic','Classic'],['dm','DM'],['cam','Camarilla']]],['hist','Show historical pivots','chk','in'],['back','Number of pivots back','num','in',1,60],
    ['pc','P','color','st'],['vP','Show P','chk','st',null,null,null,true],['wP','P width','w','st',null,null,null,true],
    ['v1','S1 / R1','chk','st'],['w1','S1 / R1 width','w','st',null,null,null,true],
    ['v2','S2 / R2','chk','st'],['w2','S2 / R2 width','w','st',null,null,null,true],
    ['v3','S3 / R3','chk','st'],['w3','S3 / R3 width','w','st',null,null,null,true],['v4','S4 / R4','chk','st'],['w4','S4 / R4 width','w','st',null,null,null,true],['v5','S5 / R5','chk','st'],['w5','S5 / R5 width','w','st',null,null,null,true],
    ['rc','Resistance colour (R1 to R3)','color','st'],['sc','Support colour (S1 to S3)','color','st'],['lb','Labels','chk','st']]
};
// the theme colour an unset setting falls back to (EMA colours are always set, so none here)
function indThemeDef(k,f){
  if(k==='bb')return css('--c3');
  if(k==='rsi')return css('--accent');
  if(k==='macd')return f==='sc'?css('--c1'):css('--accent');
  return null;
}
// timeframe menu, grouped as TradingView groups it; favourites (stars) are saved with the layout
const TF_GROUPS=[['MINUTES',['1m','2m','3m','5m','10m','15m','20m','30m']],['HOURS',['1h','2h','3h','4h']],['DAYS',['1D','1W','1Mo','3Mo','6Mo','12Mo']]];
const STAR_SVG='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 17l-5.2 2.7 1-5.9-4.3-4.1 5.9-.8z"/></svg>';
const CHEV_SVG='<svg viewBox="0 0 10 6" aria-hidden="true"><path d="M1 5l4-4 4 4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function bindTf(){
  const btn=$('#tfBtn'),pan=$('#tfPanel'),collapsed={};
  const favs=()=>ui.favTf||(ui.favTf=[]);
  const short=k=>k.replace('Mo','M');
  const close=()=>{pan.hidden=true;btn.setAttribute('aria-expanded','false')};
  const paint=()=>{
    btn.textContent=short(ui.tf);
    btn.title='Timeframe: '+TF[ui.tf].lbl;btn.setAttribute('aria-label','Timeframe: '+TF[ui.tf].lbl);
    pan.textContent='';
    for(const [name,keys] of TF_GROUPS){
      const h=document.createElement('button');h.type='button';h.className='tfhead';
      h.innerHTML='<span>'+name+'</span><span class="tfchev'+(collapsed[name]?' closed':'')+'">'+CHEV_SVG+'</span>';
      h.onclick=()=>{collapsed[name]=!collapsed[name];paint()};
      pan.appendChild(h);
      if(collapsed[name])continue;
      for(const k of keys){
        const row=document.createElement('div');row.className='tfrow'+(k===ui.tf?' sel':'');
        const b=document.createElement('button');b.type='button';b.className='tfopt';b.setAttribute('role','menuitemradio');b.setAttribute('aria-checked',String(k===ui.tf));b.textContent=TF[k].lbl;
        b.onclick=()=>{ui.tf=k;close();rebuild();save()};
        const st=document.createElement('button');st.type='button';st.className='tfstar'+(favs().includes(k)?' on':'');st.setAttribute('aria-label','Favourite: '+TF[k].lbl);st.innerHTML=STAR_SVG;
        st.onclick=e=>{e.stopPropagation();const f=favs(),i=f.indexOf(k);i>=0?f.splice(i,1):f.push(k);save();paint()};
        row.append(b,st);pan.appendChild(row);
      }
    }
  };
  const open=()=>{paint();const r=btn.getBoundingClientRect();pan.style.left=r.left+'px';pan.style.top=(r.bottom+4)+'px';pan.hidden=false;btn.setAttribute('aria-expanded','true')};
  btn.setAttribute('aria-haspopup','menu');btn.setAttribute('aria-expanded','false');
  btn.onclick=e=>{e.stopPropagation();pan.hidden?open():close()};
  // a click that repaints the menu detaches its target, so only clicks still on the page count as outside
  document.addEventListener('click',e=>{if(!pan.hidden&&e.target.isConnected&&!pan.contains(e.target))close()});
  document.addEventListener('keydown',e=>{if(e.key==='Escape')close()});
  paint();
}
function bind(){
  $$('#modeSeg button').forEach(b=>{b.setAttribute('aria-pressed',b.dataset.m===MODE);b.onclick=()=>{if(b.dataset.m===MODE)return;save();localStorage.setItem('tradepulse.mode',b.dataset.m);location.reload()}});
  // timeframe, chart type, indicators (dropdowns)
  bindTf();
  // chart type + indicators: icon-only dropdowns that show just the selected things
  fillIcons();
  const typeDD=$('#typeDD'),indDD=$('#indDD');
  const showType=()=>{
    const n=TYPE_NAMES[ui.type]||'Candles';
    $('#typeIc').innerHTML=IC[ui.type]||IC.candle;
    $('#typeSum').title='Chart type: '+n;$('#typeSum').setAttribute('aria-label','Chart type: '+n);
    $$('#typeBox .opt').forEach(o=>o.setAttribute('aria-checked',o.dataset.t===ui.type));
  };
  showType();
  $('#typeBox').addEventListener('click',e=>{const o=e.target.closest('.opt');if(!o)return;ui.type=o.dataset.t;showType();typeDD.open=false;rebuild();save()});
  const showInds=()=>{
    const on=IND_KEYS.filter(k=>ui.inds[k]);
    $('#indIcons').innerHTML='<span class="ic">'+IC.fx+'</span>';
    const t=on.length?'Indicators: '+on.map(k=>indName(k)).join(', '):'Indicators: none selected';
    $('#indSum').title=t;$('#indSum').setAttribute('aria-label',t);
  };
  $$('#indBox input').forEach(c=>{c.checked=!!ui.inds[c.dataset.i]});showInds();labelInds();
  $('#indBox').addEventListener('change',e=>{const c=e.target.closest('input');if(!c)return;ui.inds[c.dataset.i]=c.checked;showInds();rebuild();save()});
  // double-click an indicator in the menu to edit its settings (the first click of the pair toggles it, the second restores it)
  // indicator settings: Inputs, Style and Visibility tabs, edited as a draft until Ok
  let IDK=null;
  const TF_KEYS=['1m','5m','15m','1h','1D'];
  const TF_LABEL={'1m':'1 minute','5m':'5 minutes','15m':'15 minutes','1h':'1 hour','1D':'1 day'};
  const fieldsOf=k=>IND_FIELDS[k.startsWith('ema')?'ema':k]||[];
  const selectIdTab=t=>{document.querySelectorAll('#idTabs button').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.tab===t)));for(const p of ['in','st','vis'])$('#idPane-'+p).hidden=p!==t};
  // colour palette for the indicator settings (greys, bright colours, then tints and shades of each)
  const PAL_GREY=['#FFFFFF','#D9D9D9','#BFBFBF','#A6A6A6','#8C8C8C','#737373','#595959','#404040','#262626','#000000'];
  const PAL_BASE=['#F23645','#FF9800','#FFEB3B','#8BC34A','#089981','#009688','#00BCD4','#2962FF','#673AB7','#E91E63'];
  const mixHex=(hex,t,toward)=>{const n=parseInt(hex.slice(1),16),c=[n>>16&255,n>>8&255,n&255],m=toward==='w'?255:0;return '#'+c.map(v=>Math.round(v+(m-v)*t).toString(16).padStart(2,'0')).join('').toUpperCase()};
  const PAL_ROWS=[PAL_GREY,PAL_BASE,...[0.8,0.6,0.4,0.2].map(t=>PAL_BASE.map(h=>mixHex(h,t,'w'))),...[0.25,0.5,0.75].map(t=>PAL_BASE.map(h=>mixHex(h,t,'b')))];
  let palFor=null;
  const closePal=()=>{$('#palette').hidden=true;palFor=null};
  const openPal=(btn,inp)=>{
    const pal=$('#palette'),dr=$('#idlg').getBoundingClientRect(),br=btn.getBoundingClientRect();
    palFor={btn,inp};pal.hidden=false;
    pal.style.left=(br.left-dr.left)+'px';pal.style.top=(br.bottom-dr.top+4)+'px';
  };
  const swatchBtn=(inp,label)=>{
    const b=document.createElement('button');b.type='button';b.className='swbtn';b.title=label;b.setAttribute('aria-label',label);
    b.style.background=inp.value;
    b.addEventListener('click',e=>{e.stopPropagation();palFor&&palFor.btn===b?closePal():openPal(b,inp)});
    return b;
  };
  const fillIndDlg=(k,cfg)=>{
    IDK=k;$('#idlgTitle').textContent=indName(k);
    const panes={in:$('#idPane-in'),st:$('#idPane-st'),vis:$('#idPane-vis')};
    for(const t in panes)panes[t].innerHTML='';
    // controls marked to join the row above share it; each row keeps its label on the left
    const FF=fieldsOf(k);let prev=null;
    for(const [f,label,type,tab,min,max,opts,join] of FF){
      let inp;
      if(type==='num'){inp=document.createElement('input');inp.type='number';inp.className='num';inp.min=min;inp.max=max;inp.step=f==='k'?'0.5':'1';inp.value=cfg[f]}
      else if(type==='color'){inp=document.createElement('input');inp.type='hidden';inp.value=cfg[f]||indThemeDef(k,f)||IND_DEF[k][f]}
      else if(type==='chk'){inp=document.createElement('input');inp.type='checkbox';inp.checked=!!cfg[f]}
      else if(type==='sel'){inp=document.createElement('select');for(const [v,t] of opts){const o=document.createElement('option');o.value=v;o.textContent=t;inp.appendChild(o)}inp.value=cfg[f]}
      else{inp=document.createElement('select');inp.className='wsel';for(const w of [1,2,3,4]){const o=document.createElement('option');o.value=w;o.textContent=w;inp.appendChild(o)}inp.value=cfg[f]}
      inp.id='idf_'+f;
      let ctrl=inp;
      if(type==='color'){ctrl=document.createElement('span');ctrl.className='swwrap';ctrl.append(inp,swatchBtn(inp,label))}
      if(join&&prev&&prev.tab===tab){prev.ctrls.appendChild(ctrl);continue}
      const row=document.createElement('div');row.className='crow2';
      const sp=document.createElement('span');sp.textContent=label;
      const ctrls=document.createElement('div');ctrls.className='ctrls';ctrls.appendChild(ctrl);
      row.append(sp,ctrls);panes[tab].appendChild(row);
      prev={tab,ctrls};
    }
    for(const tf of TF_KEYS){
      const row=document.createElement('div');row.className='crow2';
      const sp=document.createElement('span');sp.textContent='Show on '+TF_LABEL[tf];
      const inp=document.createElement('input');inp.type='checkbox';inp.checked=(cfg.vis||{})[tf]!==false;inp.id='idv_'+tf;
      row.append(sp,inp);panes.vis.appendChild(row);
    }
    selectIdTab('in');
  };
  const openIndDlg=k=>{
    if(!fieldsOf(k).length){toast(indName(k)+' has no settings','');return}
    fillIndDlg(k,ui.ind[k]);$('#idlg').showModal();
  };
  const saveIndDlg=()=>{
    const k=IDK,next=Object.assign({},ui.ind[k]);
    for(const [f,label,type,tab,min,max] of fieldsOf(k)){
      const el=$('#idf_'+f);
      if(type==='num'){const v=parseFloat(el.value);if(!(v>=min&&v<=max)){toast(label+' must be between '+min+' and '+max,'err');selectIdTab(tab);el.focus();return}next[f]=v}
      else if(type==='color'){const def=indThemeDef(k,f);next[f]=def&&el.value.toLowerCase()===def.toLowerCase()?null:el.value}
      else if(type==='chk')next[f]=el.checked;
      else if(type==='sel')next[f]=el.value;
      else next[f]=+el.value;
    }
    if(k==='macd'&&next.f>=next.s){toast('Fast length must be shorter than slow length','err');selectIdTab('in');return}
    next.vis={};for(const tf of TF_KEYS)next.vis[tf]=$('#idv_'+tf).checked;
    ui.ind[k]=next;save();labelInds();showInds();rebuild();
    $('#idlg').close();toast(indName(k)+' updated','ok');
  };
  $('#idTabs').addEventListener('click',e=>{const b=e.target.closest('button[data-tab]');if(b)selectIdTab(b.dataset.tab)});
  const pal=document.createElement('div');pal.id='palette';pal.hidden=true;
  for(const row of PAL_ROWS)for(const col of row){const b=document.createElement('button');b.type='button';b.className='pal';b.dataset.c=col;b.style.background=col;b.title=col;b.setAttribute('aria-label',col);pal.appendChild(b)}
  $('#idlg').appendChild(pal);
  pal.addEventListener('click',e=>{const b=e.target.closest('button.pal');if(!b||!palFor)return;palFor.inp.value=b.dataset.c;palFor.btn.style.background=b.dataset.c;closePal()});
  $('#idlg').addEventListener('click',e=>{if(!e.target.closest('#palette,.swbtn'))closePal()});
  $('#idOk').onclick=saveIndDlg;
  $('#idDef').onclick=()=>fillIndDlg(IDK,indLoad(null)[IDK]);
  $('#idX').onclick=$('#idCancel').onclick=()=>$('#idlg').close();
  $('#idX').onclick=$('#idCancel').onclick=()=>$('#idlg').close();
  // double-click an indicator line on the chart, or on the RSI / MACD panes, to edit it
  const mainItems=()=>{const arr=cur(),it=[];if(indOn('pivot')){const PV=pivotSeries(arr,ui.ind.pivot);for(const k of PIV_KEYS)if(SR['pv_'+k])it.push({k:'pivot',series:SR['pv_'+k],data:PV[k]})}if(SR.main)for(const e of emaSpecs())if(SR[e.k])it.push({k:e.k,series:SR[e.k],data:ema(arr,e.n)});if(SR.bbU){const B=ui.ind.bb,b=bb(arr,B.n,B.k);it.push({k:'bb',series:SR.bbU,data:b.u},{k:'bb',series:SR.bbM,data:b.m},{k:'bb',series:SR.bbL,data:b.l})}return it};
  const rsiItems=()=>SUB.rsi?[{k:'rsi',series:SUB.rsi.line,data:rsiSeries(cur(),ui.ind.rsi.n)}]:[];
  const macdItems=()=>{if(!SUB.macd)return[];const md=macdSeries(cur());return [{k:'macd',series:SUB.macd.line,data:md.line},{k:'macd',series:SUB.macd.sig,data:md.sig}]};
  // the indicator whose line passes within 7px of the pointer at that bar, if any
  const hitTest=(host,co,items,ev)=>{
    const r=host.getBoundingClientRect(),x=ev.clientX-r.left,y=ev.clientY-r.top;
    const t=co.timeScale().coordinateToTime(x);
    if(t==null)return null;
    let best=null,gap=7;
    for(const it of items){
      let v=it.price;
      if(v==null){const p=it.data.find(d=>d.time===t);if(!p||p.value==null)continue;v=p.value}
      const yy=it.series.priceToCoordinate(v);
      if(yy==null)continue;
      const d=Math.abs(yy-y);if(d<gap){gap=d;best=it.k}
    }
    return best;
  };
  const onPlotDbl=(host,co,items)=>host.addEventListener('dblclick',e=>{
    const c=co();if(!c)return;
    const k=hitTest(host,c,items(),e);
    if(k){e.preventDefault();openIndDlg(k)}
  });
  onPlotDbl($('#chart'),()=>chart,mainItems);
  onPlotDbl($('#rsiBox .plot'),()=>SUB.rsi&&SUB.rsi.chart,rsiItems);
  onPlotDbl($('#macdBox .plot'),()=>SUB.macd&&SUB.macd.chart,macdItems);
  document.addEventListener('click',e=>{[typeDD,indDD].forEach(d=>{if(d.open&&!d.contains(e.target))d.open=false})});
  typeDD.addEventListener('toggle',()=>{if(typeDD.open)indDD.open=false});
  indDD.addEventListener('toggle',()=>{if(indDD.open)typeDD.open=false});
  $('#chart').addEventListener('mouseenter',()=>hovering=true);
  $('#chart').addEventListener('mouseleave',()=>{hovering=false;showLegend(null)});
  // ticket
  $('#sBuy').onclick=()=>{applySide('buy');if(T.bracket)seedBracket();if(T.type==='stop')$('#stopPx').value=(M[ui.sym].price*1.01).toFixed(PR());updateTicket()};
  $('#sSell').onclick=()=>{applySide('sell');if(T.bracket)seedBracket();if(T.type==='stop')$('#stopPx').value=(M[ui.sym].price*.99).toFixed(PR());updateTicket()};
  ['qty','limitPx','stopPx','slPx','tpPx'].forEach(id=>$('#'+id).addEventListener('input',updateTicket));
  $('#qchips').addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;
    const m=M[ui.sym],sgn=T.side==='buy'?1:-1,ref=sgn>0?m.ask:m.bid,st=m.info.step;
    const mx=maxQty(ui.sym,sgn,ref),q=Math.floor(mx*b.dataset.p/100/st+1e-9)*st;
    $('#qty').value=Number(q.toFixed(decs(st)));updateTicket();
  });
  $('#slChk').onchange=$('#tpChk').onchange=()=>{syncBracket();if(T.bracket)seedBracket();updateTicket()};
  $('#mktChk').onchange=e=>applyType(e.target.checked?'market':'limit');
  $('#trgChk').onchange=e=>applyType(e.target.checked?'stop':'limit');
  $('#tslChk').onchange=e=>applyType(e.target.checked?'trail':'limit');
  $('#tdCancel').onclick=()=>$('#tdlg').close();
  $('#submit').onclick=submitOrder;
  $('#mpClose').onclick=()=>{closePosition(ui.sym);renderAll(true)};
  // tabs
  $('.tabs').addEventListener('click',e=>{
    const b=e.target.closest('button.t');if(!b)return;
    selectTab(b.dataset.tab);
  });
  $('#posBody').addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;const sym=b.closest('tr').dataset.sym;
    if(b.dataset.act==='sel')setSymbol(sym);else if(b.dataset.act==='close'){closePosition(sym);renderAll(true)}
  });
  $('#ordBody').addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;const id=+b.closest('tr').dataset.id;
    const o=S.orders.find(x=>x.id===id);if(o){cancelOrder(o,'Order cancelled');if(o.oco)S.orders.filter(x=>x.oco===o.oco).forEach(x=>cancelOrder(x,'',true));save();renderAll(true)}
  });
  $('#closeAll').onclick=()=>{Object.keys(S.pos).forEach(closePosition);renderAll(true)};
  $('#cancelAll').onclick=()=>{S.orders.slice().forEach(o=>cancelOrder(o,'',true));toast('All orders cancelled','');save();renderAll(true)};
  initSideResize();
  document.querySelectorAll('#wlHead button[data-k]').forEach(b=>b.addEventListener('click',()=>sortBy(b.dataset.k)));
  $('#wlReset').onclick=()=>{ui.sort={k:'manual',d:1};buildWatch();renderWatch();save()};
  // watchlist: list menu (switch, create, rename, import, export, clear)
  $('#wlName').onclick=e=>{e.stopPropagation();renderListMenu();const p=$('#wlPop');p.hidden=!p.hidden;$('#wlName').setAttribute('aria-expanded',String(!p.hidden))};
  document.addEventListener('click',e=>{if(!e.target.closest('.wlmenu'))closeListMenu()});
  $('#wlNew').onclick=()=>{closeListMenu();createList()};
  $('#wlRename').onclick=()=>{closeListMenu();renameList()};
  $('#wlClear').onclick=()=>{closeListMenu();clearList()};
  $('#wlDelete').onclick=()=>{closeListMenu();deleteList()};
  $('#wlImport').onclick=()=>{closeListMenu();$('#wlFile').click()};
  $('#wlExport').onclick=()=>{closeListMenu();exportList()};
  $('#wlFile').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;try{await importList(await f.text())}catch(err){toast('Import failed: '+err.message,'err')}};
  // alerts, order book, trailing stop
  bindDraw();
  bindTrade();
  document.addEventListener('keydown',e=>{if(e.key==='Escape'){if(alertArm)setArm(false);$('#indDD').open=false;$('#typeDD').open=false}});
  $('#alAdd').onclick=()=>{if(addAlert(ui.sym,parseFloat($('#alPx').value)))renderAll(true)};
  $('#alBody').addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;const id=+b.closest('tr').dataset.id;
    if(b.dataset.act==='sel'){const a=S.alerts.find(x=>x.id===id);if(a)setSymbol(a.sym)}
    else{S.alerts=S.alerts.filter(x=>x.id!==id);dirty.alerts=dirty.lines=true;save();renderAll(true)}
  });
  $('#clrAl').onclick=()=>{S.alerts=S.alerts.filter(a=>!a.fired);dirty.alerts=dirty.lines=true;save();renderAll(true)};
  $('#trailVal').addEventListener('input',updateTicket);
  $('#trailUnit').onchange=updateTicket;
  $('#ob').addEventListener('click',e=>{
    const r=e.target.closest('.obr');if(!r||!r.dataset.px)return;
    applySide(r.dataset.side==='a'?'buy':'sell');
    applyType('limit');
    $('#limitPx').value=parseFloat(r.dataset.px).toFixed(PR());updateTicket();
  });
  // theme
  // the colour theme is switched from the Settings page and the logo menu
  window.toggleTheme=()=>{ui.theme=themeIsDark()?'light':'dark';document.documentElement.dataset.theme=ui.theme;retheme();save()};
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change',()=>{if(!ui.theme)retheme()});
  addEventListener('pagehide',save);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)save()});
}
function retheme(){
  rebuild();
  if(eqChart){eqChart.applyOptions(chartOpts());eqSeries.applyOptions({lineColor:css('--accent'),topColor:css('--accent-a')})}
}

/* ---------- boot ---------- */
if(ui.theme)document.documentElement.dataset.theme=ui.theme;
(async function boot(){
  let tries=0;
  for(;;){
    try{await pollQuotes(true);break}
    catch(e){banner(e.message);setStatus('Live feed unavailable · retrying…',true);await new Promise(r=>setTimeout(r,Math.min(15000,3000*(++tries))))}
  }
  if(!SYMS.some(x=>x.s===ui.sym))ui.sym=SYMS[0].s;
  if(!S.eq.length)S.eq.push({t:Math.floor(Date.now()/1000),v:equity()});
  else{const last=S.eq[S.eq.length-1];if(last.t>=Math.floor(Date.now()/1000))S.eq=[{t:Math.floor(Date.now()/1000),v:equity()}]}
  buildWatch();renderListMenu();
  $('.obwrap').hidden=true; // no real depth data from the feed, so no order book
  initChart();
  bind();
  setSide(ui.side);
  initResize();
  setSymbol(ui.sym);
  applyType(T.type); // default order type: sets the Market tab and Market price box
  $$('.tabs button.t').forEach(x=>x.setAttribute('aria-selected',x.dataset.tab===ui.tab));
  ['positions','orders','alerts','history','perf'].forEach(t=>$('#tab-'+t).hidden=t!==ui.tab);
  dirty.orders=dirty.hist=true;
  renderAll(true);
  setInterval(tick,TICK_MS);
  setInterval(save,8000);setInterval(()=>{if(chartPref().countdown)showLegendIfIdle();updateAxCount()},1000);
  setInterval(()=>pollQuotes().catch(e=>{banner(e.message);setStatus('Feed error · retrying',true)}),POLL_MS);
})();
})();
