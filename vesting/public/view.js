import {
  NETWORKS,
  UNIT,
  TERM_10Y,
  TERM_20Y,
  TOTAL_VESTING_CAP,
  MIN_RELEASE_DUST,
  vested,
  totalVestedAt,
  isReleasable,
  isGrexieTreasurySession,
  canTriggerFund,
  fetchDaoAccess,
  snapshot,
  advanceIdleHead,
  receipt,
  subscribeHead,
} from './chain.js';
import {pair} from './wallet.js';

const byId = id => document.getElementById(id);
const text = (id, str) => { byId(id).textContent = str; };
const announce = str => text('notice', str);
const slider = byId('at'), dialog = byId('confirm'), backToLiveBtn = byId('backToLive');
const netMenu = byId('netMenu'), netTrigger = byId('netTrigger'), netPopover = byId('netPopover');
const netTriggerName = byId('netTriggerName'), netTriggerChain = byId('netTriggerChain'), netTriggerDot = byId('netTriggerDot');

function setNetMenuOpen(open) {
  if (!netPopover || !netTrigger) return;
  netPopover.hidden = !open;
  netTrigger.setAttribute('aria-expanded', String(open));
}

let activeNetKey = 'maranaia';
let desiredNetKey = 'maranaia';
let selectionGen = 0;
let networkEpoch = 0;
let pairAbort = null;
let head = null;
let session = null;
let daoAccess = null;
let previewMs = null;
let reviewed = null;
let pending = null;
let busy = false;
let wsStatus = 'connecting';
let unsubscribeWs = null;
let refreshQueued = false;
let queuedForeground = null;
let rows = [];

const currentNet = () => NETWORKS[activeNetKey];

const amount = (n, full = false) => {
  const fraction = (n % UNIT).toString().padStart(18, '0').slice(0, full ? 18 : 2).replace(/0+$/, '');
  if (!full && n > 0n && n < UNIT / 100n) return '<0.01';
  return (n / UNIT).toLocaleString('en-US') + (fraction ? '.' + fraction : '');
};

function element(tag, parent, str, cls) {
  const item = document.createElement(tag);
  if (cls) item.className = cls;
  if (str !== undefined) item.textContent = str;
  parent.append(item);
  return item;
}

function buildRows() {
  const container = byId('rows');
  container.replaceChildren();
  const net = currentNet();
  const liveMode = !!net.pin;
  rows = net.funds.map((fund, i) => {
    const row = element('article', container);
    const title = element('div', row);
    const headRow = element('div', title, undefined, 'row-title');
    element('strong', headRow, fund.name);
    element('span', headRow, fund.horizonYears + 'y', 'horizon-badge ' + (fund.kind === 'dao' ? 'dao' : 'grexie'));
    element('div', title, fund.group, 'row-sub');

    const more = element('details', title);
    element('summary', more, 'Contract details');
    element('p', more, fund.note);
    element('p', more, liveMode ? 'Immutable vesting contract' : 'Deterministic vesting contract');
    const addrLine = element('p', more, undefined, 'ph-no-capture');
    addrLine.setAttribute('data-pii', 'true');
    const addrCode = element('code', addrLine, fund.to, 'ph-no-capture');
    addrCode.setAttribute('data-pii', 'true');
    if (liveMode) {
      const expLink = element('a', element('p', more), 'View on Fortscan ↗');
      expLink.href = net.explorerOrigin + (net.explorerPathPrefix || '') + '/address/' + fund.to;
      expLink.target = '_blank';
      expLink.rel = 'noopener noreferrer';
    }
    element('p', more, fund.kind === 'dao' ? 'Fixed Grants DAO destination' : 'Fixed shielded treasury wallet');
    const recipientEl = element('code', more, fund.kind === 'dao' ? fund.recipient + ' (' + fund.daoContract + ')' : fund.recipient, 'ph-no-capture');
    recipientEl.setAttribute('data-pii', 'true');
    const specLink = element('a', element('p', more),
      fund.kind === 'dao' ? 'Fortitude Grants Portal (FIP-116) ↗' : 'Full recipient manifest (FIP-101) ↗');
    specLink.href = fund.kind === 'dao'
      ? 'https://grants.fortitude.grexie.com/'
      : 'https://fortitude.grexie.com/specs/FIP-101-treasuries.json';

    const values = ['Allocation', 'Vested', 'Released'].map(label => {
      const cell = element('div', row);
      const name = element('span', cell, label);
      return { name, value: element('strong', cell) };
    });

    const button = element('button', row, fund.kind === 'dao' ? 'Release to DAO' : 'Withdraw');
    button.hidden = true;
    button.setAttribute('aria-label', (fund.kind === 'dao' ? 'Release to DAO for ' : 'Withdraw to ') + fund.name);
    button.onclick = () => {
      const activePin = currentNet().pin;
      if (!activePin || !session || busy || !head || pending) return;
      if (!canTriggerFund(fund, session, daoAccess)) return;
      reviewed = { index: i, paid: head.rows[i].released, session, netKey: activeNetKey };
      text('dialogTitle', fund.name);
      text('detail', 'Available at block ' + head.height + ': ' + amount(head.rows[i].due, true) +
        ' FORT. Compare the code ' + session.code + ' in Honeypot before approving.');
      text('destination', 'Chain ' + activePin.chainId + ', release(), zero attached FORT, gas limit 2,000,000, ' +
        fund.to + ' -> ' + (fund.kind === 'dao' ? fund.recipient + ' (' + fund.daoContract + ')' : fund.recipient));
      text('dialogNote', fund.kind === 'dao'
        ? 'The connected wallet pays only the network fee; 100% of vested funds route exclusively to the immutable Fortitude Grants DAO pool.'
        : 'The connected wallet pays only the network fee; 100% of vested funds route exclusively to the immutable Grexie Development Treasury shielded wallet.');
      dialog.showModal();
    };
    return { row, button, values };
  });
}

// Piecewise-linear 20-year combined vesting coordinate mapping inside proportional 560x220 viewBox:
// Plot bounds: x in [44, 548] for t in [0, 20y]; y in [16, 204] for vested in [40M, 0]
function pointForElapsed(ms, roster) {
  const clamped = ms < 0n ? 0n : (ms > TERM_20Y ? TERM_20Y : ms);
  const xFrac = Number(clamped) / Number(TERM_20Y);
  const v = totalVestedAt(clamped, roster);
  const yFrac = Number(v) / Number(TOTAL_VESTING_CAP);
  return { x: 44 + xFrac * 504, y: 204 - 188 * yFrac, xFrac, yFrac, total: v };
}

function liveSliderStep(h) {
  if (!h) return 0;
  const clamped = h.elapsed < 0n ? 0n : (h.elapsed > TERM_20Y ? TERM_20Y : h.elapsed);
  return Math.round(Number(clamped) / Number(TERM_20Y) * 1000);
}

function draw() {
  const net = currentNet();
  const pin = net.pin;
  const isPreviewingLive = Boolean(head && previewMs !== null);
  const ms = previewMs !== null
    ? previewMs
    : (head ? head.elapsed : BigInt(slider.value) * TERM_20Y / 1000n);
  const pt = pointForElapsed(ms, net.funds);

  byId('marker').setAttribute('cx', pt.x.toFixed(2));
  byId('marker').setAttribute('cy', pt.y.toFixed(2));
  byId('guide').setAttribute('d', 'M' + pt.x.toFixed(2) + ' ' + pt.y.toFixed(2) + 'V204');
  if (head && previewMs === null) slider.value = Math.round(pt.xFrac * 1000);
  if (backToLiveBtn) backToLiveBtn.hidden = !isPreviewingLive;

  const yearsNum = 20 * pt.xFrac;
  const when = ms === 0n ? 'At genesis' : 'Year ' + yearsNum.toFixed(2).replace(/\.?0+$/, '');
  slider.setAttribute('aria-valuetext', when);

  const pct = Number((pt.yFrac * 100).toFixed(2));
  text('percent', pct + '%');
  text('kicker', net.kicker);
  text('display', head ? (isPreviewingLive ? 'PROJECTED SCHEDULE' : 'TOTAL VESTED') : 'SCHEDULE PREVIEW');
  text('explain', head && !isPreviewingLive
    ? 'Block ' + head.height.toLocaleString('en-US') + ' (' + new Date(head.time).toUTCString() + ')'
    : (ms === 0n
      ? '10% available at genesis (1M Grexie + 3M Grants DAO)'
      : when + ' · Grexie ' + amount(vested(net.funds[0].cap, ms, TERM_10Y)) + ' / DAO ' +
        amount(pt.total - vested(net.funds[0].cap, ms, TERM_10Y)) + ' FORT'));

  let total = 0n;
  let totalReleased = 0n;
  let anyAction = false;
  rows.forEach(({ row, button, values }, i) => {
    const fund = net.funds[i];
    const cumulative = vested(fund.cap, ms, fund.term);
    const live = head?.rows[i];
    total += cumulative;
    if (live) totalReleased += live.released;
    values[1].name.textContent = live ? (isPreviewingLive ? 'Projected vested' : 'Releasable') : 'Vested';
    const col2 = live && !isPreviewingLive ? live.due : cumulative;
    [fund.cap, col2, live?.released].forEach((n, j) => {
      values[j].value.textContent = n === undefined ? '—' : amount(n);
      values[j].value.title = n === undefined ? 'Awaiting verified live state' : amount(n, true) + ' FORT';
    });
    const dustBlocked = !!live && live.due < MIN_RELEASE_DUST && (live.released + live.due) < fund.cap;
    const allowed = Boolean(pin && session && canTriggerFund(fund, session, daoAccess));
    if (allowed) anyAction = true;
    button.hidden = !allowed;
    row.classList.toggle('has-action', allowed);
    button.disabled = !allowed || busy || !pin || !live?.due || dustBlocked || !!pending;
    button.title = '';
  });
  byId('rows').classList.toggle('has-actions', anyAction);

  text('total', amount(total));
  text('locked', amount(TOTAL_VESTING_CAP - total));
  text('releasedTotal', head ? amount(totalReleased) : '—');
  text('connect', session ? 'Disconnect' : 'Connect Honeypot');
  byId('connect').disabled = busy || (!head && !session) || !pin;
  text('refresh', pin ? (pending ? 'Check receipt' : 'Refresh') : 'Reset preview');
  byId('refresh').disabled = busy;
  slider.disabled = false;

  const badge = byId('network');
  badge.classList.toggle('live', !!head && wsStatus === 'live');
  badge.classList.toggle('reconnecting', !!pin && (!head || wsStatus !== 'live'));
  if (!pin) {
    text('network', 'Awaiting Mainnet 4134 genesis');
  } else if (head) {
    const streamLabel = wsStatus === 'live' ? 'Live WS' : wsStatus === 'reconnecting' ? 'Reconnecting WS' : 'Syncing';
    text('network', streamLabel + ' · Block ' + head.height.toLocaleString('en-US'));
  } else {
    text('network', 'Hydrating Chain ' + pin.chainId + '…');
  }

  if (netTriggerName) netTriggerName.textContent = activeNetKey === 'maranaia' ? 'Maranaia' : 'Mainnet';
  if (netTriggerChain) netTriggerChain.textContent = String(net.chainId);
  if (netTriggerDot) {
    netTriggerDot.hidden = !pin;
    netTriggerDot.className = 'net-dot ' + (wsStatus === 'live' ? 'live' : (wsStatus === 'connecting' || wsStatus === 'reconnecting' ? 'connecting' : 'offline'));
    netTriggerDot.title = wsStatus === 'live'
      ? 'Live WebSocket stream connected'
      : wsStatus === 'reconnecting'
        ? 'Reconnecting WebSocket stream...'
        : 'Connecting...';
  }

  for (const btn of document.querySelectorAll('[data-net]')) {
    const selected = btn.getAttribute('data-net') === activeNetKey;
    btn.classList.toggle('active', selected);
    btn.setAttribute('aria-checked', String(selected));
  }
}

async function checkReceipt(force = false) {
  const { hash, index, paid, afterHeight, prevStateRoot } = pending;
  // Avoid premature GET /receipt/<hash> 404s before a block with state changes finalizes after submission.
  if (!force && head && (head.height <= afterHeight || head.stateRoot === prevStateRoot)) {
    announce('Submitted (' + hash + '). Waiting for finalized receipt over WebSocket.');
    return;
  }
  const pin = currentNet().pin;
  let tx;
  try { tx = await receipt(hash, pin); } catch (err) {
    console.error('[vesting:receipt] poll failed', {
      code: err && err.code,
      status: err && err.status,
      reason: err && err.message ? err.message : 'unconfirmed',
    });
    announce('Submitted (' + hash + '). Receipt unconfirmed; waiting for the next finalized block.');
    return;
  }
  if (tx.failed) {
    pending = null;
    announce('The contract call failed (' + hash + ').');
    return;
  }
  if (!head || head.height < tx.height || head.rows[index].released < paid + tx.released) {
    announce('Waiting for matching treasury state (' + hash + ')…');
    return;
  }
  pending = null;
  announce('Finalized at block ' + tx.height + ': ' + amount(tx.released, true) + ' FORT released (' + hash + ').');
}

async function run(action, { preserveHead = false, background = false } = {}) {
  if (busy) {
    if (background) {
      refreshQueued = true;
    } else {
      // Never discard foreground user actions (connect, sign release, manual refresh) during a WS tick (DOCS-010).
      queuedForeground = { action, preserveHead };
    }
    return;
  }
  busy = true;
  draw();
  try {
    await action();
  } catch (err) {
    console.error('[vesting:ui] action failed', {
      chainId: currentNet().chainId,
      code: err && err.code,
      status: err && err.status,
      reason: err && typeof err.message === 'string' ? err.message : 'unexpected_error',
    });
    if (!preserveHead) head = null;
    const msg = err && typeof err.message === 'string' ? err.message : '';
    if (msg === 'Honeypot disconnected.') {
      announce('Honeypot disconnected. Reconnect to authorize further releases.');
    } else {
      announce(pending
        ? 'Awaiting verification (' + pending.hash + ').'
        : (preserveHead && head
          ? 'Reconnecting to Chain ' + currentNet().chainId + ' (showing last verified block ' + head.height + ').'
          : 'Could not verify the public network or wallet. Check Honeypot activity before retrying.'));
    }
  } finally {
    busy = false;
    draw();
    if (queuedForeground) {
      const next = queuedForeground;
      queuedForeground = null;
      void run(next.action, { preserveHead: next.preserveHead, background: false });
    } else if (refreshQueued) {
      refreshQueued = false;
      void run(() => refresh({ preserveHead: true }), { preserveHead: true, background: true });
    }
  }
}

async function refresh({ preserveHead = false, forceReceipt = false } = {}) {
  const net = currentNet();
  if (!net.pin) {
    previewMs = null;
    slider.value = 0;
    announce('Interactive preview of the FIP-100 / FIP-101 / FIP-116 Mainnet (Chain 4134) vesting schedule: 10M Grexie (10-year) + 30M Fortitude Grants DAO across 4 ring-fenced pools (20-year). Switch to Maranaia Testnet (4314) for live on-chain balances.');
    return;
  }
  const expectedEpoch = networkEpoch;
  const expectedKey = activeNetKey;
  const activeSession = session;
  const nextHead = await snapshot(net.pin, undefined, net.funds);
  if (networkEpoch !== expectedEpoch || activeNetKey !== expectedKey) return;
  const nextDaoAccess = activeSession
    ? await fetchDaoAccess(net.pin, activeSession, undefined, nextHead).catch((err) => {
        console.error('[vesting:dao] access query failed', {
          chainId: net.chainId,
          status: err && err.status,
          reason: err && err.message ? err.message : 'access_query_failed',
        });
        return null;
      })
    : null;
  if (networkEpoch !== expectedEpoch || activeNetKey !== expectedKey) return;
  head = nextHead;
  if (session === activeSession) daoAccess = nextDaoAccess;
  if (pending) {
    await checkReceipt(forceReceipt);
  } else if (session) {
    const isGrexie = isGrexieTreasurySession(session);
    const allowedCount = net.funds.filter(f => canTriggerFund(f, session, daoAccess)).length;
    const who = isGrexie
      ? 'Grexie Development Treasury'
      : ((session.shieldedDisplayId || session.account || '').slice(0, 14) + '…');
    announce(allowedCount > 0
      ? 'Honeypot connected as ' + who + ' on Chain ' + net.pin.chainId + ' (Code ' + session.code + '). Authorized treasury actions are shown below.'
      : 'Honeypot connected as ' + who + ' on Chain ' + net.pin.chainId + ' (Code ' + session.code + '). Switch to the Grexie Development Treasury or a Grants DAO steward account in Honeypot to trigger releases.');
  } else {
    announce('Verified all 5 immutable vesting contracts on Chain ' + net.pin.chainId + ' via initial REST hydration + live WebSocket updates. Connect an authorized Honeypot account to withdraw or release vested FORT.');
  }
}

function attachStream() {
  if (unsubscribeWs) {
    unsubscribeWs();
    unsubscribeWs = null;
  }
  const net = currentNet();
  if (!net.pin) {
    wsStatus = 'offline';
    draw();
    return;
  }
  const scopeEpoch = networkEpoch;
  const scopeKey = activeNetKey;
  let debounceTimer = null;
  const stop = subscribeHead(net.pin, {
    onStatus: s => {
      if (networkEpoch !== scopeEpoch || activeNetKey !== scopeKey) return;
      wsStatus = s;
      draw();
    },
    onHead: ev => {
      if (networkEpoch !== scopeEpoch || activeNetKey !== scopeKey) return;
      if (ev.finalizedHeight !== ev.height) return;
      const nextHeight = ev.finalizedHeight;
      if (head && nextHeight <= head.height && ev.stateRoot === head.stateRoot) return;
      if (debounceTimer !== null) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        if (networkEpoch !== scopeEpoch || activeNetKey !== scopeKey) return;
        const activeNet = currentNet();
        // On empty heartbeat blocks with unchanged stateRoot, advance using 1 verified
        // GET /block-header/<h> call instead of re-reading all 5 contracts (or triggering 404 receipt checks).
        if (head && ev.txCount === 0 && ev.stateRoot === head.stateRoot && activeNet.pin) {
          void run(async () => {
            const next = await advanceIdleHead(head, ev, activeNet.pin, undefined, activeNet.funds);
            if (networkEpoch === scopeEpoch && activeNetKey === scopeKey) head = next;
          }, { preserveHead: true, background: true });
          return;
        }
        void run(() => refresh({ preserveHead: true }), { preserveHead: true, background: true });
      }, 250);
    },
  });
  unsubscribeWs = () => {
    if (debounceTimer !== null) clearTimeout(debounceTimer);
    stop();
  };
}

async function selectNetwork(key) {
  if (!NETWORKS[key]) return;
  if (key === activeNetKey && key === desiredNetKey) return;
  desiredNetKey = key;
  const myGen = ++selectionGen;
  const myEpoch = ++networkEpoch;
  if (dialog.open) dialog.close();
  if (pairAbort) {
    pairAbort.abort(new Error('Network switched.'));
    pairAbort = null;
  }
  queuedForeground = null;
  refreshQueued = false;
  if (session) {
    const old = session;
    session = null;
    daoAccess = null;
    await old.disconnect();
    if (selectionGen !== myGen || networkEpoch !== myEpoch) return;
  }
  if (selectionGen !== myGen || networkEpoch !== myEpoch) return;
  activeNetKey = key;
  head = null;
  daoAccess = null;
  previewMs = null;
  pending = null;
  reviewed = null;
  wsStatus = currentNet().pin ? 'connecting' : 'offline';
  buildRows();
  draw();
  attachStream();
  await run(() => refresh({ preserveHead: false }));
}

if (netTrigger) {
  netTrigger.onclick = e => {
    e.stopPropagation();
    setNetMenuOpen(netPopover.hidden);
  };
}
document.addEventListener('mousedown', e => {
  if (netMenu && !netMenu.contains(e.target)) setNetMenuOpen(false);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') setNetMenuOpen(false);
});

for (const btn of document.querySelectorAll('[data-net]')) {
  btn.onclick = () => {
    setNetMenuOpen(false);
    void selectNetwork(btn.getAttribute('data-net'));
  };
}

byId('refresh').onclick = () => {
  previewMs = null;
  void run(() => refresh({ preserveHead: false, forceReceipt: true }));
};
if (backToLiveBtn) {
  backToLiveBtn.onclick = () => {
    previewMs = null;
    draw();
  };
}
slider.oninput = () => {
  const val = Number(slider.value);
  if (head && val === liveSliderStep(head)) {
    previewMs = null;
  } else {
    previewMs = BigInt(val) * TERM_20Y / 1000n;
  }
  draw();
};

byId('connect').onclick = () => run(async () => {
  const myEpoch = networkEpoch;
  const myNetKey = activeNetKey;
  const net = currentNet();
  if (!net.pin) return;
  if (session) {
    const old = session;
    session = null;
    daoAccess = null;
    announce('Disconnected.');
    await old.disconnect();
    return;
  }
  const tab = window.open('about:blank', '_blank');
  if (!tab) { announce('Allow pop-ups to open Honeypot.'); return; }
  tab.opener = null;
  announce('Approve the connection in Honeypot, then return here.');
  let opened = false;
  const ctrl = new AbortController();
  pairAbort = ctrl;
  try {
    const nextSession = await pair(
      url => { tab.location.replace(url); opened = true; },
      net.pin,
      net.funds,
      {
        signal: ctrl.signal,
        onDisconnect: () => {
          if (networkEpoch !== myEpoch || activeNetKey !== myNetKey) return;
          session = null;
          daoAccess = null;
          draw();
          announce('Honeypot disconnected.');
        },
      }
    );
    if (networkEpoch !== myEpoch || activeNetKey !== myNetKey) {
      await nextSession.disconnect().catch((err) => {
        console.warn('[vesting:wallet] stale session disconnect failed', {
          reason: err && err.message ? err.message : 'disconnect_failed',
        });
      });
      return;
    }
    session = nextSession;
    draw();
    await refresh({ preserveHead: true });
  } finally {
    if (pairAbort === ctrl) pairAbort = null;
    if (!opened) tab.close();
  }
}, { preserveHead: true });

byId('cancel').onclick = () => dialog.close();
byId('sign').onclick = () => {
  if (!dialog.open || !reviewed || reviewed.session !== session || reviewed.netKey !== activeNetKey) return;
  const { index, paid, session: expectedSession, netKey } = reviewed;
  const myEpoch = networkEpoch;
  const net = currentNet();
  if (!canTriggerFund(net.funds[index], session, daoAccess)) {
    dialog.close();
    reviewed = null;
    return;
  }
  dialog.close();
  reviewed = null;
  void run(async () => {
    if (networkEpoch !== myEpoch || session !== expectedSession || activeNetKey !== netKey) return;
    const latestHead = await snapshot(net.pin, undefined, net.funds);
    if (networkEpoch !== myEpoch || session !== expectedSession || activeNetKey !== netKey) return;
    head = latestHead;
    const row = head.rows[index];
    if (row.released !== paid || !isReleasable(row.due, row.released, net.funds[index].cap)) {
      announce('Treasury balance changed or is below the minimum release dust floor. Review the latest amounts.');
      return;
    }
    announce('Review the contract call in Honeypot. Compare ' + session.code + ' before confirming.');
    const hash = await session.release(index);
    if (networkEpoch !== myEpoch || session !== expectedSession || activeNetKey !== netKey) return;
    pending = { hash, index, paid, afterHeight: head.height, prevStateRoot: head.stateRoot };
    announce('Submitted (' + hash + '). Waiting for finalized receipt over WebSocket.');
  }, { preserveHead: true, background: false });
};

buildRows();
draw();
attachStream();
void run(() => refresh({ preserveHead: false }));
