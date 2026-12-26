import {NETWORK, UNIT, TERM, MIN_RELEASE_DUST, funds, vested, isReleasable, snapshot, receipt} from './chain.js';
import {pair} from './wallet.js';

const byId = id => document.getElementById(id);
const text = (id,str) => { byId(id).textContent = str; };
const announce = str => text('notice',str);
const slider = byId('at'), dialog = byId('confirm');
let head, session, reviewed, pending, busy = false;
const amount = (n,full=false) => {
  const fraction = (n%UNIT).toString().padStart(18,'0').slice(0,full?18:2).replace(/0+$/,'');
  if (!full && n>0n && n<UNIT/100n) return '<0.01';
  return (n/UNIT).toLocaleString('en-US')+(fraction?'.'+fraction:'');
};
function element(tag, parent, str) {
  const item = document.createElement(tag);
  if (str !== undefined) item.textContent = str;
  parent.append(item);
  return item;
}
const rows = funds.map((fund,i) => {
  const row = element('article',byId('rows'));
  const title = element('div',row);
  element('strong',title,fund.name);
  const more = element('details',title);
  element('summary',more,'Contract details');
  element('p',more,NETWORK?'Vesting contract':'Proposed contract');
  element('code',more,fund.to);
  element('p',more,'Fixed treasury wallet');
  element('code',more,fund.recipient);
  const link = element('a',element('p',more),'Full recipient manifest ↗');
  link.href = 'https://fortitude.grexie.com/specs/FIP-101-treasuries.json';
  const values = ['Allocation','Vested','Released'].map(label => {
    const cell = element('div',row);
    const name = element('span',cell,label);
    return {name,value:element('strong',cell)};
  });
  const button = element('button',row,'Withdraw');
  button.setAttribute('aria-label','Withdraw to '+fund.name);
  button.onclick = () => {
    if (!session || busy || !head || pending) return;
    reviewed = {index:i,paid:head.rows[i].released,session};
    text('dialogTitle',fund.name);
    text('detail','Available at block '+head.height+': '+amount(head.rows[i].due,true)+' FORT. Compare the code '+session.code+' in Honeypot before approving.');
    text('destination','Chain 4134, release(), zero attached FORT, gas limit 2,000,000, '+fund.to+' -> '+fund.recipient);
    dialog.showModal();
  };
  return {button,values};
});
function draw() {
  const ms = head ? head.elapsed : BigInt(slider.value)*TERM/1000n;
  const fraction = Number(ms>TERM ? TERM : ms)/Number(TERM);
  const x = fraction*480, y = 116-108*fraction;
  byId('marker').setAttribute('cx',x);
  byId('marker').setAttribute('cy',y);
  byId('guide').setAttribute('d','M'+x+' '+y+'V128');
  if (head) slider.value = Math.round(fraction*1000);
  const when = ms === 0n ? 'At genesis' : 'Year '+(10*fraction).toFixed(2).replace(/\.?0+$/,'');
  slider.setAttribute('aria-valuetext',when);
  text('percent',Number((10+90*fraction).toFixed(2))+'%');
  text('display',head?'TOTAL VESTED':'SCHEDULE PREVIEW');
  text('explain',head ? 'Block '+head.height+' ('+new Date(head.time).toUTCString()+')' :
    ms === 0n ? '10% available at genesis' : when+' (projected vesting)');
  let total = 0n;
  rows.forEach(({button,values},i)=>{
    const cap = funds[i].cap, cumulative = vested(cap,ms), live = head?.rows[i];
    total += cumulative;
    values[1].name.textContent = live?'Available':'Vested';
    [cap,live?.due ?? cumulative,live?.released].forEach((n,j)=>{
      values[j].value.textContent = n === undefined?'-':amount(n);
      values[j].value.title = n === undefined?'Awaiting verified data':amount(n,true)+' FORT';
    });
    const dustBlocked = !!live && live.due < MIN_RELEASE_DUST && (live.released + live.due) < cap;
    button.disabled = busy || !live?.due || dustBlocked || !session || !!pending;
  });
  text('total',amount(total));
  text('locked',amount(40000000n*UNIT-total));
  text('connect',session?'Disconnect':'Connect Honeypot');
  byId('connect').disabled = busy || (!head && !session);
  text('refresh',NETWORK ? (pending?'Check receipt':'Refresh') : 'Reset preview');
  byId('refresh').disabled = busy;
  slider.disabled = !!NETWORK;
  byId('network').classList.toggle('live',!!head);
  if (NETWORK) text('network',head?'Finalized block '+head.height:'No verified data');
}
async function checkReceipt() {
  const {hash,index,paid} = pending;
  let tx;
  try { tx = await receipt(hash); } catch {
    announce('Submitted ('+hash+'). Receipt unconfirmed; check again before another withdrawal.');
    return;
  }
  if (tx.failed) {
    pending = null;
    announce('The contract call failed ('+hash+')');
    return;
  }
  if (!head || head.height < tx.height || head.rows[index].released < paid+tx.released) {
    announce('Waiting for matching treasury state ('+hash+')');
    return;
  }
  pending = null;
  announce('Receipt at block '+tx.height+': '+amount(tx.released,true)+' FORT released ('+hash+')');
}
async function run(action) {
  if (busy) return;
  busy = true;
  draw();
  try { await action(); }
  catch {
    head = null;
    announce(pending?'Awaiting verification ('+pending.hash+')':'Could not verify the public network or wallet. Check Honeypot activity before retrying.');
  } finally { busy = false; draw(); }
}
async function refresh() {
  if (!NETWORK) { slider.value=0; return; }
  head = await snapshot();
  if (pending) await checkReceipt();
  else announce(session ? 'Honeypot connected. Compare '+session.code+' in both windows.' :
    'Connect Honeypot to request a withdrawal. Available amounts are shown in FORT.');
}
byId('refresh').onclick = () => run(refresh);
slider.oninput = draw;
byId('connect').onclick = () => run(async()=>{
  if (session) {
    const old = session;
    session = null;
    announce('Disconnected.');
    await old.disconnect();
    return;
  }
  const tab = window.open('about:blank','_blank');
  if (!tab) { announce('Allow pop-ups to open Honeypot.'); return; }
  tab.opener = null;
  announce('Approve the connection in Honeypot, then return here.');
  let opened = false;
  try {
    session = await pair(url=>{ tab.location.replace(url); opened=true; });
    await refresh();
  } finally { if (!opened) tab.close(); }
});
byId('cancel').onclick = () => dialog.close();
byId('sign').onclick = () => {
  if (!dialog.open || !reviewed || reviewed.session!==session) return;
  const {index,paid} = reviewed;
  dialog.close();
  reviewed = null;
  run(async()=>{
    head = await snapshot();
    const row = head.rows[index];
    if (row.released!==paid || !isReleasable(row.due, row.released, funds[index].cap)) {
      announce('Treasury balance changed or is below the minimum release dust floor. Review the latest amounts.');
      return;
    }
    announce('Review the contract call in Honeypot. Compare '+session.code+' before confirming.');
    const hash = await session.release(index);
    pending = {hash,index,paid};
    announce('Submitted ('+hash+'). Waiting for a finalized receipt.');
    await refresh();
  });
};
draw();
if (NETWORK) {
  run(refresh);
  setInterval(()=>{ if (!document.hidden && !dialog.open && (pending || !head || Date.now()-head.time>30000)) run(refresh); },15000);
}
