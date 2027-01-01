import {
  NETWORKS,
  UNIT,
  TERM_10Y,
  TERM_20Y,
  TOTAL_VESTING_CAP,
  MIN_RELEASE_DUST,
  createRpc,
  decodeFort1Hex,
  encodeFort1FromHex,
  formatTag40,
  resolveSessionTag40,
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
import {
  MAX_BATCH_ROWS,
  computeGrantVested,
  parseBeneficiaryIdentifier,
  parseFortAmount,
  parsePoolShareOrAmount,
  parseSpreadsheetRows,
  buildTag40RequestLink,
  encodeAddByAddress,
  encodeAddByTag,
  encodeAddBeneficiariesBatch,
  encodeRemoveBeneficiary,
  encodeClaimVested,
  encodeBindAndClaimVested,
  buildPoolBindMessage,
  formatGrantsExport,
  fetchGrexiePoolSnapshot,
  fetchBoundTag,
} from './pools.js';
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
let poolSnapshots = {};
let previewMs = null;
let reviewed = null;
let pending = null;
let busy = false;
let wsStatus = 'connecting';
let unsubscribeWs = null;
let refreshQueued = false;
let queuedForeground = null;
let rows = [];

// Advisory & Investor Pool Manager UI state (preserved across live WebSocket ticks)
let activeAdminPoolKey = 'advisory';
let rosterSearch = '';
let rosterFilter = 'all';
let rosterPageSize = 25;
let rosterPage = 1;
let adminUiMountedFor = null; // `${activeNetKey}:${activeAdminPoolKey}:${isAdmin}`
let adminSingleIdEl = null;
let adminSingleFortEl = null;
let adminSinglePctEl = null;
let adminSingleLabelEl = null;
let adminSingleSubmitBtn = null;
let adminSingleHintEl = null;
let adminBatchTextEl = null;
let adminBatchPreviewEl = null;
let adminBatchSubmitBtn = null;
let adminRosterMountEl = null;
let tag40LinkOptionsOpen = false;
const tag40LinkPrefs = {
  advisory: { webhook: '', state: '' },
  investor: { webhook: '', state: '' },
};

const currentNet = () => NETWORKS[activeNetKey];

const amount = (n, full = false) => {
  const fraction = (n % UNIT).toString().padStart(18, '0').slice(0, full ? 18 : 2).replace(/0+$/, '');
  if (!full && n > 0n && n < UNIT / 100n) return '<0.01';
  return (n / UNIT).toLocaleString('en-US') + (fraction ? '.' + fraction : '');
};

const pctOfCap = (val, cap) => {
  if (!cap || cap <= 0n) return '0%';
  const bps100 = Number((val * 1000000n) / cap) / 10000;
  return bps100.toFixed(2).replace(/\.?0+$/, '') + '%';
};

const shortHex = h => (typeof h === 'string' && h.length > 16 ? h.slice(0, 10) + '…' + h.slice(-6) : String(h || ''));
const shortId = s => (typeof s === 'string' && s.length > 20 ? s.slice(0, 11) + '…' + s.slice(-8) : String(s || ''));
const fmtUtcDate = ms => (ms > 0 ? new Date(ms).toISOString().slice(0, 10) : '—');

async function copyText(str, btn, doneLabel = 'Copied') {
  try {
    await navigator.clipboard.writeText(str);
    if (btn) {
      const prev = btn.textContent;
      btn.textContent = doneLabel;
      setTimeout(() => { btn.textContent = prev; }, 1400);
    }
  } catch {
    announce('Clipboard unavailable; select and copy manually.');
  }
}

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
      reviewed = { kind: 'vesting_release', index: i, paid: head.rows[i].released, session, netKey: activeNetKey };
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

function isPoolAdmin(poolKey) {
  if (!session) return false;
  if (isGrexieTreasurySession(session)) return true;
  const net = currentNet();
  const snap = poolSnapshots[poolKey];
  const spec = net.grexiePools?.find(p => p.key === poolKey);
  if (!spec) return false;
  const resolved = resolveSessionTag40(session, spec.address, net.chainId);
  if (!resolved) return false;
  if (snap?.info?.adminTag40 && resolved.tag40 === snap.info.adminTag40) return true;
  if (snap?.info?.adminRaw && resolved.rawHex === snap.info.adminRaw) return true;
  return Boolean(spec.adminTag40 && resolved.tag40 === spec.adminTag40);
}

function isAnyPoolAdmin() {
  return isPoolAdmin('advisory') || isPoolAdmin('investor');
}

function collectMyPoolGrants() {
  if (!session) return [];
  const net = currentNet();
  const accountHex = session.account ? decodeFort1Hex(session.account) : null;
  const out = [];
  for (const spec of net.grexiePools || []) {
    const snap = poolSnapshots[spec.key];
    if (!snap) continue;
    const resolved = resolveSessionTag40(session, spec.address, net.chainId);
    const myTagRaw = resolved?.rawHex || null;
    const myTag40 = resolved?.tag40 || null;
    for (const g of snap.grants) {
      const matchTag = g.idKind === 1 && myTagRaw && g.beneficiaryId === myTagRaw;
      const matchFort1 = g.idKind === 0 && accountHex && g.beneficiaryId === accountHex;
      if (matchTag || matchFort1) {
        out.push({ spec, info: snap.info, grant: g, myTagRaw, myTag40, accountHex });
      }
    }
  }
  return out;
}

function renderPoolSummaryCards() {
  const grid = byId('poolSummaryGrid');
  if (!grid) return;
  grid.replaceChildren();
  const net = currentNet();
  const liveMode = !!net.pin;
  for (const spec of net.grexiePools || []) {
    const snap = poolSnapshots[spec.key];
    const info = snap?.info;
    const card = element('div', grid, undefined, 'pool-card');
    const headRow = element('div', card, undefined, 'pool-card-head');
    element('h3', headRow, spec.name);
    element('span', headRow, spec.badge, 'horizon-badge ' + (spec.revocable ? 'grexie' : 'dao'));
    element('p', card, spec.policyNote);

    const metrics = element('div', card, undefined, 'pool-metrics');
    const items = [
      ['Pool Cap', amount(spec.cap) + ' FORT'],
      ['Allocated', info ? amount(info.totalAllocated) + ' (' + pctOfCap(info.totalAllocated, info.poolCap) + ')' : '—'],
      ['Unallocated', info ? amount(info.unallocated) + ' FORT' : '—'],
      ['Claimed / Grants', info ? amount(info.totalClaimed) + ' · ' + info.grantCount : '—'],
    ];
    for (const [lbl, val] of items) {
      const cell = element('div', metrics);
      element('span', cell, lbl);
      element('strong', cell, val);
    }

    const foot = element('div', card, undefined, 'pool-meta-foot');
    const addrCode = element('code', foot, spec.address, 'ph-no-capture');
    addrCode.setAttribute('data-pii', 'true');
    if (liveMode) {
      const link = element('a', foot, 'Fortscan ↗');
      link.href = net.explorerOrigin + (net.explorerPathPrefix || '') + '/address/' + spec.address;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }
  }
}

function renderWalletIdentityBar() {
  const bar = byId('walletIdentityBar');
  if (!bar) return;
  if (!session) {
    bar.hidden = true;
    bar.replaceChildren();
    return;
  }
  bar.hidden = false;
  bar.replaceChildren();
  const net = currentNet();
  const items = element('div', bar, undefined, 'wallet-id-items');
  const addChip = (label, fullValue, displayValue) => {
    const item = element('span', items, undefined, 'wallet-id-item');
    element('span', item, label + ':');
    const code = element('code', item, displayValue || shortId(fullValue));
    code.title = fullValue;
    const btn = element('button', item, 'Copy', 'btn-sm btn-secondary');
    btn.type = 'button';
    btn.onclick = () => void copyText(fullValue, btn);
  };
  if (session.account) addChip('Wallet', session.account, shortId(session.account));
  for (const spec of net.grexiePools || []) {
    const resolved = resolveSessionTag40(session, spec.address, net.chainId);
    if (resolved) {
      addChip(spec.shortName + ' tag40', resolved.tag40, shortId(resolved.tag40));
    } else if (typeof session.getTag40 === 'function') {
      const item = element('span', items, undefined, 'wallet-id-item');
      element('span', item, spec.shortName + ' tag40:');
      const reqBtn = element('button', item, 'Fetch from Honeypot', 'btn-sm btn-secondary');
      reqBtn.type = 'button';
      reqBtn.disabled = busy;
      reqBtn.onclick = () => void run(async () => {
        if (!session) return;
        announce('Approve ' + spec.shortName + ' tag40 lookup in Honeypot (Code ' + session.code + ')…');
        const ft1 = await session.getTag40(spec.address);
        announce('Verified ' + spec.shortName + ' tag40 (' + shortId(ft1) + ') on Chain ' + net.chainId + '.');
        await refresh({ preserveHead: true });
      }, { preserveHead: true });
    }
  }
}

function renderMyPoolGrants() {
  const panel = byId('myPoolGrants');
  if (!panel) return;
  const mine = collectMyPoolGrants();
  if (!session || mine.length === 0) {
    panel.hidden = true;
    panel.replaceChildren();
    return;
  }
  panel.hidden = false;
  panel.replaceChildren();
  const hdr = element('div', panel, undefined, 'panel-header');
  const totalMyAlloc = mine.reduce((s, e) => s + e.grant.allocation, 0n);
  const totalMyClaimable = mine.reduce((s, e) => s + e.grant.claimableNow, 0n);
  element('h3', hdr, 'Your Advisory & Investor Allocations (' + mine.length + ' tranche' + (mine.length === 1 ? '' : 's') + ')');
  element('span', hdr, 'Total allocated: ' + amount(totalMyAlloc) + ' FORT · Available now: ' + amount(totalMyClaimable) + ' FORT · Each increase vests independently from its start date', 'pool-subhead');

  const nowMs = head?.time ?? Date.now();
  for (const entry of mine) {
    const { spec, info, grant } = entry;
    const card = element('div', panel, undefined, 'my-grant-card');
    const col1 = element('div', card);
    const titleRow = element('div', col1, undefined, 'row-title');
    element('strong', titleRow, spec.shortName + ' #' + grant.id + (grant.label ? ' · ' + grant.label : ''));
    const statusText = grant.removed
      ? 'Removed · Vested Protected'
      : (info.cliffMs > 0n && BigInt(nowMs) < BigInt(grant.startMs) + info.cliffMs
          ? 'Cliff until ' + fmtUtcDate(grant.startMs + Number(info.cliffMs))
          : (grant.claimed >= grant.allocation ? 'Fully Claimed' : 'Vesting Active'));
    element('span', titleRow, statusText, 'status-pill ' + (grant.removed ? 'removed' : 'active'));
    element('span', col1, 'Added ' + fmtUtcDate(grant.startMs) + ' · Share ' + pctOfCap(grant.allocation, info.poolCap) + ' of ' + amount(info.poolCap) + ' FORT');

    const col2 = element('div', card);
    element('span', col2, 'Allocation');
    element('strong', col2, amount(grant.allocation) + ' FORT');

    const col3 = element('div', card);
    element('span', col3, 'Vested / Claimed');
    element('strong', col3, amount(grant.vestedNow) + ' / ' + amount(grant.claimed));

    const col4 = element('div', card);
    element('span', col4, 'Available to Withdraw');
    element('strong', col4, amount(grant.claimableNow) + ' FORT');

    const canClaim =
      grant.claimableNow > 0n &&
      (grant.claimableNow >= MIN_RELEASE_DUST || grant.claimed + grant.claimableNow >= (grant.removed ? grant.frozenVested : grant.allocation));
    const btn = element('button', card, 'Withdraw to Wallet');
    btn.type = 'button';
    btn.disabled = busy || !!pending || !canClaim || !currentNet().pin;
    btn.onclick = () => {
      const pin = currentNet().pin;
      if (!pin || !session || busy || pending || !canClaim) return;
      reviewed = {
        kind: 'pool_claim',
        poolKey: spec.key,
        poolSpec: spec,
        poolInfo: info,
        grant,
        amountWei: grant.claimableNow,
        session,
        netKey: activeNetKey,
      };
      text('dialogTitle', 'Withdraw from ' + spec.name);
      text('detail', 'Withdrawing ' + amount(grant.claimableNow, true) + ' FORT from Grant #' + grant.id +
        (grant.label ? ' (' + grant.label + ')' : '') + '. Compare code ' + session.code + ' in Honeypot before approving.');
      text('destination', 'Chain ' + pin.chainId + ', ' + (grant.idKind === 0 ? 'bind/claimVested()' : 'claimVested()') +
        ', confidential ML-KEM-1024 payout slot -> your connected Honeypot shielded wallet.');
      text('dialogNote', grant.idKind === 0
        ? 'If this is your first withdrawal from this pool using your fort1 address, Honeypot will request one ML-DSA-65 message signature to bind your wallet tag before sealing the confidential payout.'
        : 'Honeypot will seal a fresh one-time ML-KEM-1024 shielded output note directly to your wallet; no recipient address or note contents are exposed on-chain.');
      dialog.showModal();
    };
  }
}

function updateBatchPreview(spec, info) {
  if (!adminBatchTextEl || !adminBatchPreviewEl || !adminBatchSubmitBtn) return;
  const raw = adminBatchTextEl.value;
  if (!raw.trim()) {
    adminBatchPreviewEl.replaceChildren();
    adminBatchSubmitBtn.textContent = 'Import Batch';
    adminBatchSubmitBtn.disabled = true;
    return;
  }
  const net = currentNet();
  const parsed = parseSpreadsheetRows(raw, spec.cap, net.chainId, spec.address);
  adminBatchPreviewEl.replaceChildren();
  const unalloc = info ? info.unallocated : spec.cap;
  const overCap = parsed.totalAllocation > unalloc;
  const tooMany = parsed.rows.length > MAX_BATCH_ROWS;

  const summary = element('div', adminBatchPreviewEl);
  summary.textContent = parsed.rows.length + ' valid row(s) · Total: ' +
    amount(parsed.totalAllocation, false) + ' FORT (' + pctOfCap(parsed.totalAllocation, spec.cap) + ')' +
    ' · Remaining pool: ' + amount(unalloc) + ' FORT';
  if (overCap) {
    element('div', adminBatchPreviewEl, 'Error: Batch total exceeds remaining unallocated pool balance.', 'batch-errors');
  }
  if (tooMany) {
    element('div', adminBatchPreviewEl, 'Error: Maximum ' + MAX_BATCH_ROWS + ' rows per transaction (split into chunks of 50).', 'batch-errors');
  }
  for (const err of parsed.errors.slice(0, 6)) {
    element('div', adminBatchPreviewEl, 'Line ' + err.line + ': ' + err.message, 'batch-errors');
  }
  if (parsed.errors.length > 6) {
    element('div', adminBatchPreviewEl, '…and ' + (parsed.errors.length - 6) + ' more line error(s).', 'batch-errors');
  }

  adminBatchSubmitBtn.textContent = 'Add ' + parsed.rows.length + (spec.key === 'advisory' ? ' Advisor(s)' : ' Investor(s)') + ' (1 Tx)';
  adminBatchSubmitBtn.disabled =
    busy || !!pending || !net.pin || !info || parsed.rows.length === 0 || parsed.errors.length > 0 || overCap || tooMany;
}

function updateSingleFormState(spec, info) {
  if (!adminSingleIdEl || !adminSingleFortEl || !adminSingleSubmitBtn || !adminSingleHintEl) return;
  const net = currentNet();
  const idRes = parseBeneficiaryIdentifier(adminSingleIdEl.value, net.chainId, spec.address);
  const amtWei = parseFortAmount(adminSingleFortEl.value);
  const unalloc = info ? info.unallocated : spec.cap;
  let err = '';
  if (adminSingleIdEl.value.trim() && idRes.error) err = idRes.error;
  else if (adminSingleFortEl.value.trim() && (!amtWei || amtWei < MIN_RELEASE_DUST)) err = 'Enter a valid FORT amount (>= 0.000001).';
  else if (amtWei && amtWei > unalloc) err = 'Exceeds remaining unallocated pool (' + amount(unalloc) + ' FORT).';
  adminSingleHintEl.textContent = err || (
    idRes.idKind === 1
      ? 'Verified ' + spec.shortName + ' tag40 on Chain ' + net.chainId + ' (instant Day-1 claim)'
      : (idRes.idKind === 0
          ? 'Verified fort1 wallet address (auto-binds on first claim)'
          : 'Paste 65-char ft1… Base36 tag40 (bound to this pool) or fort1… wallet address')
  );
  adminSingleHintEl.className = err ? 'batch-errors' : 'field-hint';
  adminSingleSubmitBtn.disabled = busy || !!pending || !net.pin || !info || Boolean(idRes.error) || !amtWei || amtWei < MIN_RELEASE_DUST || amtWei > unalloc;
}

function grantDisplayId(g, chainId, poolAddr) {
  if (g.idKind === 1) {
    return g.beneficiaryTag40 || formatTag40(g.beneficiaryId, chainId, poolAddr);
  }
  return encodeFort1FromHex(g.beneficiaryId);
}

function renderAdminRosterTable() {
  if (!adminRosterMountEl) return;
  adminRosterMountEl.replaceChildren();
  const net = currentNet();
  const spec = net.grexiePools?.find(p => p.key === activeAdminPoolKey);
  const snap = poolSnapshots[activeAdminPoolKey];
  if (!spec || !snap) {
    element('p', adminRosterMountEl, 'Loading on-chain pool roster…', 'field-hint');
    return;
  }
  const { info, grants } = snap;
  const q = rosterSearch.trim().toLowerCase();
  const filtered = grants.filter(g => {
    if (rosterFilter === 'active' && g.removed) return false;
    if (rosterFilter === 'removed' && !g.removed) return false;
    if (!q) return true;
    const disp = grantDisplayId(g, net.chainId, spec.address).toLowerCase();
    return (
      String(g.id) === q ||
      disp.includes(q) ||
      g.beneficiaryId.includes(q) ||
      g.label.toLowerCase().includes(q)
    );
  });

  const controls = element('div', adminRosterMountEl, undefined, 'roster-controls');
  const left = element('div', controls, undefined, 'roster-controls-left');
  const searchInput = element('input', left);
  searchInput.type = 'search';
  searchInput.placeholder = 'Filter by ft1… tag40, fort1…, label, or #ID…';
  searchInput.value = rosterSearch;
  searchInput.oninput = () => {
    rosterSearch = searchInput.value;
    rosterPage = 1;
    renderAdminRosterTableOnly(tableHost, pagerHost, spec, info, grants);
  };

  const statusSel = element('select', left);
  for (const [val, lbl] of [['all', 'All statuses'], ['active', 'Active'], ['removed', 'Removed']]) {
    const opt = element('option', statusSel, lbl);
    opt.value = val;
    if (val === rosterFilter) opt.selected = true;
  }
  statusSel.onchange = () => {
    rosterFilter = statusSel.value;
    rosterPage = 1;
    renderAdminRosterTableOnly(tableHost, pagerHost, spec, info, grants);
  };

  const pageSizeSel = element('select', left);
  for (const [val, lbl] of [[25, '25 / page'], [50, '50 / page'], [0, 'View All (' + grants.length + ')']]) {
    const opt = element('option', pageSizeSel, lbl);
    opt.value = String(val);
    if (val === rosterPageSize) opt.selected = true;
  }
  pageSizeSel.onchange = () => {
    rosterPageSize = Number(pageSizeSel.value);
    rosterPage = 1;
    renderAdminRosterTableOnly(tableHost, pagerHost, spec, info, grants);
  };

  const right = element('div', controls, undefined, 'roster-controls-right');
  const copyTsvBtn = element('button', right, 'Copy TSV (Google Sheets)', 'btn-sm btn-secondary');
  copyTsvBtn.type = 'button';
  copyTsvBtn.disabled = filtered.length === 0;
  copyTsvBtn.onclick = () => void copyText(formatGrantsExport(filtered, info, spec.name, 'tsv', net.chainId, spec.address), copyTsvBtn, 'Copied TSV');

  const dlCsvBtn = element('button', right, 'Download CSV', 'btn-sm btn-secondary');
  dlCsvBtn.type = 'button';
  dlCsvBtn.disabled = filtered.length === 0;
  dlCsvBtn.onclick = () => {
    const csv = formatGrantsExport(filtered, info, spec.name, 'csv', net.chainId, spec.address);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'fortitude-' + spec.key + '-pool-chain-' + net.chainId + '.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const tableHost = element('div', adminRosterMountEl);
  const pagerHost = element('div', adminRosterMountEl);
  renderAdminRosterTableOnly(tableHost, pagerHost, spec, info, grants);
}

function renderAdminRosterTableOnly(tableHost, pagerHost, spec, info, grants) {
  tableHost.replaceChildren();
  pagerHost.replaceChildren();
  const net = currentNet();
  const q = rosterSearch.trim().toLowerCase();
  const filtered = grants.filter(g => {
    if (rosterFilter === 'active' && g.removed) return false;
    if (rosterFilter === 'removed' && !g.removed) return false;
    if (!q) return true;
    const disp = grantDisplayId(g, net.chainId, spec.address).toLowerCase();
    return String(g.id) === q || disp.includes(q) || g.beneficiaryId.includes(q) || g.label.toLowerCase().includes(q);
  });

  if (filtered.length === 0) {
    element('p', tableHost, grants.length === 0 ? 'No allocations added to ' + spec.name + ' yet.' : 'No grants match your current filter.', 'field-hint');
    return;
  }

  const pageCount = rosterPageSize > 0 ? Math.max(1, Math.ceil(filtered.length / rosterPageSize)) : 1;
  if (rosterPage > pageCount) rosterPage = pageCount;
  const startIdx = rosterPageSize > 0 ? (rosterPage - 1) * rosterPageSize : 0;
  const slice = rosterPageSize > 0 ? filtered.slice(startIdx, startIdx + rosterPageSize) : filtered;

  const wrap = element('div', tableHost, undefined, 'roster-table-wrap');
  const table = element('table', wrap, undefined, 'roster-table');
  const thead = element('thead', table);
  const htr = element('tr', thead);
  for (const h of ['#', 'Type', 'Beneficiary ID', 'Label', 'Allocation', 'Added', 'Vested', 'Claimed', 'Claimable', 'Status', 'Action']) {
    element('th', htr, h);
  }
  const tbody = element('tbody', table);
  for (const g of slice) {
    const tr = element('tr', tbody);
    const fullBenId = grantDisplayId(g, net.chainId, spec.address);
    element('td', tr, String(g.id));
    element('td', tr, g.idKind === 1 ? 'tag40' : 'fort1');
    const idTd = element('td', tr);
    const idCode = element('code', idTd, shortId(fullBenId));
    idCode.title = fullBenId;
    const cp = element('button', idTd, 'Copy', 'plain btn-sm');
    cp.type = 'button';
    cp.onclick = () => void copyText(fullBenId, cp, '✓');

    element('td', tr, g.label || '—');
    element('td', tr, amount(g.allocation) + ' (' + pctOfCap(g.allocation, info.poolCap) + ')');
    element('td', tr, fmtUtcDate(g.startMs));
    element('td', tr, amount(g.vestedNow));
    element('td', tr, amount(g.claimed));
    element('td', tr, amount(g.claimableNow));

    const stTd = element('td', tr);
    if (g.removed) {
      element('span', stTd, 'Removed · Vested Kept', 'status-pill removed');
    } else if (g.claimed >= g.allocation) {
      element('span', stTd, 'Fully Claimed', 'status-pill active');
    } else {
      element('span', stTd, 'Active', 'status-pill active');
    }

    const actTd = element('td', tr);
    const actWrap = element('div', actTd, undefined, 'roster-controls-right');
    if (g.idKind === 1 || g.idKind === 0) {
      const incBtn = element('button', actWrap, '+ Increase', 'btn-sm btn-secondary');
      incBtn.type = 'button';
      incBtn.title = 'Add an additional tranche for this beneficiary starting at the current block timestamp';
      incBtn.disabled = busy || !!pending || !currentNet().pin || info.unallocated < MIN_RELEASE_DUST;
      incBtn.onclick = () => {
        if (!adminSingleIdEl) return;
        adminSingleIdEl.value = fullBenId;
        if (adminSingleLabelEl) {
          const base = (g.label || '').replace(/\s*\(Round \d+\)|\s*\(\+\)$/i, '').trim();
          const countForBen = grants.filter(x => x.idKind === g.idKind && x.beneficiaryId === g.beneficiaryId).length;
          adminSingleLabelEl.value = (base ? base + ' (Round ' + countForBen + ')' : 'Round ' + countForBen).slice(0, 64);
        }
        if (adminSingleFortEl) {
          adminSingleFortEl.value = '';
          adminSingleFortEl.focus();
        }
        if (adminSinglePctEl) adminSinglePctEl.value = '';
        updateSingleFormState(spec, poolSnapshots[spec.key]?.info);
        adminSingleIdEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      };
    }
    if (!spec.revocable) {
      element('span', actWrap, 'Irrevocable', 'status-pill locked');
    } else if (g.removed) {
      element('span', actWrap, 'Frozen @ ' + amount(g.frozenVested), 'field-hint');
    } else {
      const remBtn = element('button', actWrap, 'Remove', 'btn-sm btn-danger');
      remBtn.type = 'button';
      remBtn.disabled = busy || !!pending || !currentNet().pin;
      remBtn.onclick = () => {
        const pin = currentNet().pin;
        if (!pin || !session || busy || pending) return;
        const unvested = g.allocation > g.vestedNow ? g.allocation - g.vestedNow : 0n;
        reviewed = {
          kind: 'pool_remove',
          poolKey: spec.key,
          poolSpec: spec,
          grant: g,
          session,
          netKey: activeNetKey,
        };
        text('dialogTitle', 'Remove Advisor Grant #' + g.id);
        text('detail', 'Already vested (' + amount(g.vestedNow, true) + ' FORT) remains permanently withdrawable by this advisor. Strictly unvested (' +
          amount(unvested, true) + ' FORT) returns to the Advisory Pool for reallocation. Compare code ' + session.code + ' in Honeypot.');
        text('destination', 'Chain ' + pin.chainId + ', removeBeneficiary(' + g.id + ') on ' + spec.address);
        text('dialogNote', 'This action stops future accrual permanently; it can never reduce or claw back already-vested FORT.');
        dialog.showModal();
      };
    }
  }

  const pager = element('div', pagerHost, undefined, 'roster-pager');
  element('span', pager, 'Showing ' + (startIdx + 1) + '–' + (startIdx + slice.length) + ' of ' + filtered.length + ' grant(s)');
  if (pageCount > 1) {
    const btns = element('div', pager, undefined, 'roster-controls-right');
    const prev = element('button', btns, 'Prev', 'btn-sm btn-secondary');
    prev.type = 'button';
    prev.disabled = rosterPage <= 1;
    prev.onclick = () => { rosterPage--; renderAdminRosterTableOnly(tableHost, pagerHost, spec, info, grants); };
    element('span', btns, 'Page ' + rosterPage + ' / ' + pageCount);
    const next = element('button', btns, 'Next', 'btn-sm btn-secondary');
    next.type = 'button';
    next.disabled = rosterPage >= pageCount;
    next.onclick = () => { rosterPage++; renderAdminRosterTableOnly(tableHost, pagerHost, spec, info, grants); };
  }
}

function renderAdminPoolManager(forceRebuild = false) {
  const panel = byId('adminPoolManager');
  if (!panel) return;
  const isAdmin = isAnyPoolAdmin();
  const net = currentNet();
  if (!session || !net.pin || !isAdmin) {
    panel.hidden = true;
    if (adminUiMountedFor !== null) {
      panel.replaceChildren();
      adminUiMountedFor = null;
    }
    return;
  }
  panel.hidden = false;
  const mountKey = activeNetKey + ':' + activeAdminPoolKey + ':' + isAdmin;
  const spec = net.grexiePools.find(p => p.key === activeAdminPoolKey) || net.grexiePools[0];
  const snap = poolSnapshots[spec.key];
  const info = snap?.info;

  if (forceRebuild || adminUiMountedFor !== mountKey) {
    adminUiMountedFor = mountKey;
    panel.replaceChildren();

    const hdr = element('div', panel, undefined, 'panel-header');
    element('h3', hdr, 'Grexie Treasury Pool Manager');
    const tabs = element('div', hdr, undefined, 'pool-tabs');
    for (const p of net.grexiePools) {
      const tb = element('button', tabs, p.shortName + ' (' + amount(p.cap) + ')', 'pool-tab' + (p.key === activeAdminPoolKey ? ' active' : ''));
      tb.type = 'button';
      tb.onclick = () => {
        if (activeAdminPoolKey === p.key) return;
        activeAdminPoolKey = p.key;
        rosterPage = 1;
        renderAdminPoolManager(true);
      };
    }

    // 1-Click Honeypot tag40 Deep-Link Request Generator Bar + Compact Options Panel
    const prefs = tag40LinkPrefs[spec.key] || (tag40LinkPrefs[spec.key] = { webhook: '', state: '' });
    const reqBar = element('div', panel, undefined, 'tag40-request-bar');
    const reqHead = element('div', reqBar, undefined, 'tag40-request-head');
    const reqInfo = element('div', reqHead);
    element('strong', reqInfo, 'Collect ' + spec.shortName + ' tag40 from ' + (spec.key === 'advisory' ? 'advisors' : 'investors'));
    element('span', reqInfo, 'Send a 1-click Honeypot deep link bound to ' + spec.shortName + ' on Chain ' + net.chainId + ' so beneficiaries return their exact ft1… tag40.', 'field-hint');

    const reqActions = element('div', reqHead, undefined, 'tag40-request-actions');
    const copyLinkBtn = element('button', reqActions, 'Copy Tag40 Request Link', 'btn-sm');
    copyLinkBtn.type = 'button';
    const optsToggleBtn = element('button', reqActions, tag40LinkOptionsOpen ? 'Hide Options ▴' : 'Webhook / Reference ▾', 'btn-sm btn-secondary');
    optsToggleBtn.type = 'button';
    optsToggleBtn.setAttribute('aria-expanded', String(tag40LinkOptionsOpen));

    const optsPanel = element('div', reqBar, undefined, 'tag40-options-panel');
    optsPanel.hidden = !tag40LinkOptionsOpen;

    const optsGrid = element('div', optsPanel, undefined, 'field-row');
    const gWh = element('div', optsGrid, undefined, 'field-group');
    element('label', gWh, 'Optional Webhook URL (https://…)');
    const whInput = element('input', gWh);
    whInput.type = 'url';
    whInput.placeholder = 'https://hooks.example.com/tag40';
    whInput.value = prefs.webhook;

    const gSt = element('div', optsGrid, undefined, 'field-group');
    element('label', gSt, 'Optional Reference / User Data (state)');
    const stInput = element('input', gSt);
    stInput.maxLength = 256;
    stInput.placeholder = spec.key === 'advisory' ? 'advisor-alice-2027' : 'investor-tranche-a';
    stInput.value = prefs.state;

    const linkPreviewRow = element('div', optsPanel, undefined, 'tag40-preview-row');
    const linkPreviewCode = element('code', linkPreviewRow, '', 'tag40-preview-url');
    const openLinkAnchor = element('a', linkPreviewRow, 'Open in Honeypot ↗', 'btn-sm btn-secondary tag40-open-link');
    openLinkAnchor.target = '_blank';
    openLinkAnchor.rel = 'noopener noreferrer';
    const linkErrEl = element('div', optsPanel, '', 'batch-errors');
    linkErrEl.hidden = true;

    const syncTag40Link = () => {
      const built = buildTag40RequestLink({
        contract: spec.address,
        chainId: net.chainId,
        label: spec.name,
        webhook: prefs.webhook,
        state: prefs.state,
      });
      if (built.error) {
        linkErrEl.textContent = built.error;
        linkErrEl.hidden = false;
        linkPreviewCode.textContent = '';
        openLinkAnchor.hidden = true;
        copyLinkBtn.disabled = true;
        return null;
      }
      linkErrEl.textContent = '';
      linkErrEl.hidden = true;
      linkPreviewCode.textContent = built.url;
      openLinkAnchor.href = built.url;
      openLinkAnchor.hidden = false;
      copyLinkBtn.disabled = false;
      return built.url;
    };

    whInput.oninput = () => { prefs.webhook = whInput.value; syncTag40Link(); };
    stInput.oninput = () => { prefs.state = stInput.value; syncTag40Link(); };
    optsToggleBtn.onclick = () => {
      tag40LinkOptionsOpen = !tag40LinkOptionsOpen;
      optsPanel.hidden = !tag40LinkOptionsOpen;
      optsToggleBtn.textContent = tag40LinkOptionsOpen ? 'Hide Options ▴' : 'Webhook / Reference ▾';
      optsToggleBtn.setAttribute('aria-expanded', String(tag40LinkOptionsOpen));
    };
    copyLinkBtn.onclick = () => {
      const url = syncTag40Link();
      if (url) void copyText(url, copyLinkBtn, 'Copied Link ✓');
    };
    syncTag40Link();

    const formsGrid = element('div', panel, undefined, 'admin-forms-grid');

    // Box 1: Single Add / Increase (ft1... tag40 or fort1...)
    const singleBox = element('div', formsGrid, undefined, 'admin-form-box');
    element('h4', singleBox, 'Add or Increase ' + (spec.key === 'advisory' ? 'Advisor' : 'Investor'));

    const gId = element('div', singleBox, undefined, 'field-group');
    element('label', gId, 'Beneficiary tag40 (ft1… Base36) or fort1… address');
    adminSingleIdEl = element('input', gId);
    adminSingleIdEl.placeholder = 'ft1… (65-char tag40) or fort1…';
    adminSingleHintEl = element('div', gId, 'Paste 65-char ft1… Base36 tag40 (bound to this pool) or fort1… wallet address', 'field-hint');

    const amtRow = element('div', singleBox, undefined, 'field-row');
    const gFort = element('div', amtRow, undefined, 'field-group');
    element('label', gFort, 'Allocation (FORT)');
    adminSingleFortEl = element('input', gFort);
    adminSingleFortEl.placeholder = spec.key === 'advisory' ? '25000' : '100000';

    const gPct = element('div', amtRow, undefined, 'field-group');
    element('label', gPct, 'Share (% of ' + amount(spec.cap) + ')');
    adminSinglePctEl = element('input', gPct);
    adminSinglePctEl.placeholder = '5%';

    const gLbl = element('div', singleBox, undefined, 'field-group');
    element('label', gLbl, 'Public Label (optional, <= 64 bytes)');
    adminSingleLabelEl = element('input', gLbl);
    adminSingleLabelEl.maxLength = 64;
    adminSingleLabelEl.placeholder = spec.key === 'advisory' ? 'Advisor Name / Cohort' : 'Investor / Tranche';

    adminSingleSubmitBtn = element('button', singleBox, 'Add ' + (spec.key === 'advisory' ? 'Advisor' : 'Investor'));
    adminSingleSubmitBtn.type = 'button';

    adminSingleIdEl.oninput = () => updateSingleFormState(spec, poolSnapshots[spec.key]?.info);
    adminSingleFortEl.oninput = () => {
      const wei = parseFortAmount(adminSingleFortEl.value);
      adminSinglePctEl.value = wei && wei > 0n ? pctOfCap(wei, spec.cap) : '';
      updateSingleFormState(spec, poolSnapshots[spec.key]?.info);
    };
    adminSinglePctEl.oninput = () => {
      const raw = adminSinglePctEl.value.trim();
      const res = parsePoolShareOrAmount(raw.endsWith('%') ? raw : raw + '%', spec.cap);
      if (res.allocation) {
        const frac = (res.allocation % UNIT).toString().padStart(18, '0').replace(/0+$/, '');
        adminSingleFortEl.value = (res.allocation / UNIT).toString() + (frac ? '.' + frac : '');
      }
      updateSingleFormState(spec, poolSnapshots[spec.key]?.info);
    };

    adminSingleSubmitBtn.onclick = () => {
      const pin = currentNet().pin;
      const curInfo = poolSnapshots[spec.key]?.info;
      if (!pin || !session || !curInfo || busy || pending) return;
      const idRes = parseBeneficiaryIdentifier(adminSingleIdEl.value, pin.chainId, spec.address);
      const amtWei = parseFortAmount(adminSingleFortEl.value);
      if (idRes.error || !amtWei || amtWei < MIN_RELEASE_DUST || amtWei > curInfo.unallocated) {
        updateSingleFormState(spec, curInfo);
        return;
      }
      const label = adminSingleLabelEl.value.trim();
      reviewed = {
        kind: 'pool_add_single',
        poolKey: spec.key,
        poolSpec: spec,
        idKind: idRes.idKind,
        beneficiaryId: idRes.beneficiaryId,
        tag40Bytes: idRes.tag40Bytes,
        tag40: idRes.tag40,
        display: idRes.display,
        allocationWei: amtWei,
        label,
        session,
        netKey: activeNetKey,
      };
      text('dialogTitle', 'Add to ' + spec.name);
      text('detail', 'Allocating ' + amount(amtWei, true) + ' FORT (' + pctOfCap(amtWei, spec.cap) + ') to ' +
        (idRes.idKind === 1 ? 'tag40 ' : 'wallet ') + shortId(idRes.display) +
        (label ? ' · ' + label : '') + '. Compare code ' + session.code + ' in Honeypot.');
      text('destination', 'Chain ' + pin.chainId + ', ' + (idRes.idKind === 1 ? 'addByTag(tag40,…)' : 'addByAddress(address,…)') + ' on ' + spec.address);
      text('dialogNote', spec.revocable
        ? 'Vesting starts immediately at block timestamp (4-year linear). Grexie may remove unvested FORT later; vested FORT can never be removed.'
        : 'WARNING: Investor Pool grants are STRICTLY IRREVOCABLE once confirmed on-chain (180-day linear vesting; cannot be removed or modified).');
      dialog.showModal();
    };

    // Box 2: Batch Import from Google Sheets / TSV / CSV
    const batchBox = element('div', formsGrid, undefined, 'admin-form-box');
    element('h4', batchBox, 'Batch Import from Google Sheets (TSV / CSV)');
    const gBatch = element('div', batchBox, undefined, 'field-group');
    element('label', gBatch, 'Paste columns: ft1_tag40_or_fort1 <TAB or ,> FORT_or_% [<TAB or ,> label]');
    adminBatchTextEl = element('textarea', gBatch);
    adminBatchTextEl.placeholder = 'tag40\tamount\tlabel\nft1...\t5%\tAlice\nfort1...\t25000\tBob';
    element('div', gBatch, 'Copy rows straight from Google Sheets (up to 50 per transaction). Strictly verifies every ft1… tag40 against this pool and chain before signing.', 'field-hint');
    adminBatchPreviewEl = element('div', batchBox, undefined, 'batch-preview');
    adminBatchSubmitBtn = element('button', batchBox, 'Import Batch');
    adminBatchSubmitBtn.type = 'button';
    adminBatchSubmitBtn.disabled = true;

    adminBatchTextEl.oninput = () => updateBatchPreview(spec, poolSnapshots[spec.key]?.info);
    adminBatchSubmitBtn.onclick = () => {
      const pin = currentNet().pin;
      const curInfo = poolSnapshots[spec.key]?.info;
      if (!pin || !session || !curInfo || busy || pending) return;
      const parsed = parseSpreadsheetRows(adminBatchTextEl.value, spec.cap, pin.chainId, spec.address);
      if (parsed.rows.length === 0 || parsed.errors.length > 0 || parsed.rows.length > MAX_BATCH_ROWS || parsed.totalAllocation > curInfo.unallocated) {
        updateBatchPreview(spec, curInfo);
        return;
      }
      reviewed = {
        kind: 'pool_add_batch',
        poolKey: spec.key,
        poolSpec: spec,
        rows: parsed.rows,
        totalAllocation: parsed.totalAllocation,
        session,
        netKey: activeNetKey,
      };
      text('dialogTitle', 'Batch Import to ' + spec.name);
      text('detail', 'Atomically allocating ' + amount(parsed.totalAllocation, true) + ' FORT (' + pctOfCap(parsed.totalAllocation, spec.cap) + ') across ' +
        parsed.rows.length + ' verified beneficiary row(s) in 1 transaction. Compare code ' + session.code + ' in Honeypot.');
      text('destination', 'Chain ' + pin.chainId + ', addBeneficiariesBatch(' + parsed.rows.length + ' rows) on ' + spec.address);
      text('dialogNote', spec.revocable
        ? 'All rows share this block timestamp as their 4-year start date. Unvested shares may be removed later while vested FORT remains permanently protected.'
        : 'WARNING: All ' + parsed.rows.length + ' Investor Pool allocations are STRICTLY IRREVOCABLE once confirmed on-chain.');
      dialog.showModal();
    };

    // Roster Mount
    const rosterTitle = element('div', panel, undefined, 'panel-header');
    element('h3', rosterTitle, spec.name + ' Roster');
    adminRosterMountEl = element('div', panel);
  }

  updateSingleFormState(spec, info);
  updateBatchPreview(spec, info);
  renderAdminRosterTable();
}

function drawPools() {
  renderPoolSummaryCards();
  renderWalletIdentityBar();
  renderMyPoolGrants();
  renderAdminPoolManager(false);
}

// Piecewise-linear 20-year combined scheduled vesting coordinate mapping (38.5M) inside 560x220 viewBox:
// Plot bounds: x in [44, 548] for t in [0, 20y]; y in [16, 204] for vested in [38.5M, 0]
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
      ? '10% available at genesis (850K Grexie Dev + 3M Grants DAO; 1.5M in Advisory & Investor pools)'
      : when + ' · Grexie Dev ' + amount(vested(net.funds[0].cap, ms, TERM_10Y)) + ' / DAO ' +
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

  drawPools();
}

async function checkReceipt(force = false) {
  const { hash, kind, index, paid, afterHeight, prevStateRoot, label } = pending;
  if (!force && head && (head.height <= afterHeight || head.stateRoot === prevStateRoot)) {
    announce('Submitted (' + hash + '). Waiting for finalized receipt over WebSocket.');
    return;
  }
  const pin = currentNet().pin;
  if (kind === 'pool_tx') {
    const fetcher = createRpc(pin.rpcOrigin);
    let tx;
    try { tx = await fetcher('receipt/' + hash); } catch {
      announce('Submitted (' + hash + '). Receipt unconfirmed; waiting for the next finalized block.');
      return;
    }
    if (tx.success === false) {
      pending = null;
      announce((label || 'Pool transaction') + ' reverted (' + hash + ').');
      return;
    }
    if (tx.success === true) {
      pending = null;
      if (adminSingleIdEl) adminSingleIdEl.value = '';
      if (adminSingleFortEl) adminSingleFortEl.value = '';
      if (adminSinglePctEl) adminSinglePctEl.value = '';
      if (adminSingleLabelEl) adminSingleLabelEl.value = '';
      if (adminBatchTextEl && label?.includes('Batch')) adminBatchTextEl.value = '';
      announce('Finalized at block ' + tx.block_height + ': ' + (label || 'Pool transaction') + ' succeeded (' + hash + ').');
    }
    return;
  }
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
      announce('Honeypot disconnected. Reconnect to authorize further actions.');
    } else {
      announce(pending
        ? 'Awaiting verification (' + pending.hash + ').'
        : (preserveHead && head
          ? (msg || ('Reconnecting to Chain ' + currentNet().chainId + ' (showing last verified block ' + head.height + ').'))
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
    poolSnapshots = {};
    previewMs = null;
    slider.value = 0;
    announce('Interactive preview of the FIP-100 / FIP-101 / FIP-116 Mainnet (Chain 4134) vesting schedule: 8.5M Grexie Dev (10y) + 500K Advisory Pool (4y) + 1M Investor Pool (180d) + 30M Fortitude Grants DAO across 4 ring-fenced pools (20y). Switch to Maranaia Testnet (4314) for live on-chain balances.');
    return;
  }
  const expectedEpoch = networkEpoch;
  const expectedKey = activeNetKey;
  const activeSession = session;
  const fetcher = createRpc(net.pin.rpcOrigin);
  const nextHead = await snapshot(net.pin, fetcher, net.funds);
  if (networkEpoch !== expectedEpoch || activeNetKey !== expectedKey) return;

  const [nextDaoAccess, advSnap, invSnap] = await Promise.all([
    activeSession
      ? fetchDaoAccess(net.pin, activeSession, fetcher, nextHead).catch(() => null)
      : Promise.resolve(null),
    net.grexiePools?.[0]
      ? fetchGrexiePoolSnapshot(net.pin, net.grexiePools[0], fetcher, nextHead).catch(() => null)
      : Promise.resolve(null),
    net.grexiePools?.[1]
      ? fetchGrexiePoolSnapshot(net.pin, net.grexiePools[1], fetcher, nextHead).catch(() => null)
      : Promise.resolve(null),
  ]);
  if (networkEpoch !== expectedEpoch || activeNetKey !== expectedKey) return;
  head = nextHead;
  const nextPools = {};
  if (advSnap) nextPools.advisory = advSnap;
  if (invSnap) nextPools.investor = invSnap;
  poolSnapshots = nextPools;
  if (session === activeSession) daoAccess = nextDaoAccess;

  if (pending) {
    await checkReceipt(forceReceipt);
  } else if (session) {
    const isGrexie = isGrexieTreasurySession(session);
    const allowedCount = net.funds.filter(f => canTriggerFund(f, session, daoAccess)).length;
    const myGrantsCount = collectMyPoolGrants().length;
    const who = isGrexie
      ? 'Grexie Development Treasury'
      : ((session.shieldedDisplayId || session.account || '').slice(0, 14) + '…');
    if (isGrexie || isAnyPoolAdmin()) {
      announce('Honeypot connected as ' + who + ' on Chain ' + net.pin.chainId + ' (Code ' + session.code + '). Treasury releases and Advisory/Investor Pool management are enabled below.');
    } else if (myGrantsCount > 0) {
      announce('Honeypot connected as ' + who + ' on Chain ' + net.pin.chainId + ' (Code ' + session.code + '). Found ' + myGrantsCount + ' active Advisory/Investor allocation(s) ready below.');
    } else if (allowedCount > 0) {
      announce('Honeypot connected as ' + who + ' on Chain ' + net.pin.chainId + ' (Code ' + session.code + '). Authorized DAO actions are shown below.');
    } else {
      announce('Honeypot connected as ' + who + ' on Chain ' + net.pin.chainId + ' (Code ' + session.code + '). Share your wallet address or pool ft1… tag40 below with Grexie Treasury to receive an Advisory or Investor allocation.');
    }
  } else {
    announce('Verified all 5 immutable vesting contracts and both Grexie Advisory/Investor pools on Chain ' + net.pin.chainId + ' via initial REST hydration + live WebSocket updates.');
  }
}

function advanceIdlePools(nowMs) {
  for (const key of Object.keys(poolSnapshots)) {
    const snap = poolSnapshots[key];
    if (!snap) continue;
    const { info, grants } = snap;
    snap.grants = grants.map(g => {
      const vestedNow = computeGrantVested(g, info.cliffMs, info.termMs, nowMs);
      const claimableNow = vestedNow > g.claimed ? vestedNow - g.claimed : 0n;
      return { ...g, vestedNow, claimableNow };
    });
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
        if (head && ev.txCount === 0 && ev.stateRoot === head.stateRoot && activeNet.pin) {
          void run(async () => {
            const next = await advanceIdleHead(head, ev, activeNet.pin, undefined, activeNet.funds);
            if (networkEpoch === scopeEpoch && activeNetKey === scopeKey) {
              head = next;
              advanceIdlePools(next.time);
            }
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
  poolSnapshots = {};
  adminUiMountedFor = null;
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
    adminUiMountedFor = null;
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
          adminUiMountedFor = null;
          draw();
          announce('Honeypot disconnected.');
        },
      }
    );
    if (networkEpoch !== myEpoch || activeNetKey !== myNetKey) {
      await nextSession.disconnect().catch(() => {});
      return;
    }
    session = nextSession;
    adminUiMountedFor = null;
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
  const action = reviewed;
  const myEpoch = networkEpoch;
  const net = currentNet();
  dialog.close();
  reviewed = null;

  if (action.kind === 'vesting_release') {
    const { index, paid, session: expectedSession, netKey } = action;
    if (!canTriggerFund(net.funds[index], session, daoAccess)) return;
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
      pending = { kind: 'vesting_release', hash, index, paid, afterHeight: head.height, prevStateRoot: head.stateRoot };
      announce('Submitted (' + hash + '). Waiting for finalized receipt over WebSocket.');
    }, { preserveHead: true, background: false });
    return;
  }

  void run(async () => {
    const { session: expectedSession, netKey, poolSpec } = action;
    if (networkEpoch !== myEpoch || session !== expectedSession || activeNetKey !== netKey) return;
    const pin = net.pin;
    let hash;
    let label = poolSpec.name;

    if (action.kind === 'pool_add_single') {
      label = 'Add beneficiary to ' + poolSpec.shortName;
      const data = action.idKind === 1
        ? encodeAddByTag(action.tag40Bytes, action.allocationWei, action.label, pin.chainId, poolSpec.address)
        : encodeAddByAddress(action.beneficiaryId, action.allocationWei, action.label);
      announce('Approve adding beneficiary in Honeypot (Code ' + session.code + ')…');
      hash = await session.callContract({ to: poolSpec.address, data, gasLimit: 3_000_000 });
    } else if (action.kind === 'pool_add_batch') {
      label = 'Batch import (' + action.rows.length + ' rows) to ' + poolSpec.shortName;
      const data = encodeAddBeneficiariesBatch(action.rows, pin.chainId, poolSpec.address);
      announce('Approve batch import (' + action.rows.length + ' rows) in Honeypot (Code ' + session.code + ')…');
      hash = await session.callContract({ to: poolSpec.address, data, gasLimit: 8_000_000 });
    } else if (action.kind === 'pool_remove') {
      label = 'Remove Grant #' + action.grant.id + ' from ' + poolSpec.shortName;
      const data = encodeRemoveBeneficiary(action.grant.id);
      announce('Approve advisor removal in Honeypot (Code ' + session.code + ')…');
      hash = await session.callContract({ to: poolSpec.address, data, gasLimit: 3_000_000 });
    } else if (action.kind === 'pool_claim') {
      label = 'Withdraw ' + amount(action.amountWei) + ' FORT from ' + poolSpec.shortName;
      const memo = 'fip101:' + poolSpec.key + ':claim:' + action.grant.id;
      let resolvedTag = resolveSessionTag40(session, poolSpec.address, pin.chainId);
      if (!resolvedTag && typeof session.getTag40 === 'function') {
        try {
          await session.getTag40(poolSpec.address);
          resolvedTag = resolveSessionTag40(session, poolSpec.address, pin.chainId);
        } catch {}
      }
      const myTagRaw = resolvedTag?.rawHex || null;
      let needsBind = false;
      if (action.grant.idKind === 0) {
        const fetcher = createRpc(pin.rpcOrigin);
        const bound = await fetchBoundTag(poolSpec.address, action.grant.beneficiaryId, fetcher, head, pin.chainId);
        needsBind = !bound || bound.raw !== myTagRaw;
      }
      if (needsBind) {
        if (!session.publicKeyHex || !myTagRaw) {
          throw new Error('Reconnect Honeypot so your wallet public key and pool tag40 are available for first-time binding.');
        }
        const bindMsg = buildPoolBindMessage(
          pin.chainId,
          action.poolInfo.genesisHash,
          poolSpec.addressHex,
          myTagRaw,
          action.grant.beneficiaryId
        );
        announce('Step 1/2: Sign the one-time wallet binding message in Honeypot (Code ' + session.code + ')…');
        const sigHex = await session.signMessage(bindMsg);
        const { data, payoutSlots } = encodeBindAndClaimVested(
          action.grant.id,
          session.publicKeyHex,
          sigHex,
          action.amountWei,
          memo
        );
        announce('Step 2/2: Approve confidential withdrawal in Honeypot (Code ' + session.code + ')…');
        hash = await session.callContract({ to: poolSpec.address, data, gasLimit: 6_000_000, payoutSlots });
      } else {
        const { data, payoutSlots } = encodeClaimVested(action.grant.id, action.amountWei, memo);
        announce('Approve confidential withdrawal in Honeypot (Code ' + session.code + ')…');
        hash = await session.callContract({ to: poolSpec.address, data, gasLimit: 4_000_000, payoutSlots });
      }
    } else {
      return;
    }

    if (networkEpoch !== myEpoch || session !== expectedSession || activeNetKey !== netKey) return;
    pending = { kind: 'pool_tx', hash, label, afterHeight: head.height, prevStateRoot: head.stateRoot };
    announce('Submitted (' + hash + '). Waiting for finalized receipt over WebSocket.');
  }, { preserveHead: true, background: false });
};

buildRows();
draw();
attachStream();
void run(() => refresh({ preserveHead: false }));
