// Mainnet Chain 4134 remains null until signed production genesis and bytecode review.
// Expected {chainId, genesisHash, genesisMs, codeHash, rpcOrigin, wsUrl, daoContract, daoAddressHex}.
export const NETWORK = null;
export const UNIT = 10n ** 18n;
// Multi-horizon FIP-101 / FIP-116 vesting terms (nominal 365-day years in ms):
// - Role 0 (Grexie Development Treasury): 10 years (sole 10-year exception)
// - Roles 1..=4 (Fortitude Grants DAO pools): 20 years
export const TERM_10Y = 315360000000n;
export const TERM_20Y = 630720000000n;
export const TERM = TERM_20Y;
export const TOTAL_SUPPLY = 100000000n * UNIT;
export const NETWORK_REWARDS_CAP = 60000000n * UNIT;
export const DAO_TOTAL_CAP = 30000000n * UNIT;
export const GREXIE_CAP = 10000000n * UNIT;
export const TOTAL_VESTING_CAP = 40000000n * UNIT;
// Minimum non-final release floor (FIP-101: 10^12 base units = 0.000001 FORT).
export const MIN_RELEASE_DUST = 1_000_000_000_000n;
// KoalaBear field prime p = 2^31 - 2^24 + 1 (every canonical spend_pk u32 LE lane must be < p).
export const KOALABEAR_PRIME = 0x7f000001;

// Role 0 canonical FIP-118 ML-KEM-1024 forts3: recipient pinned from specs/FIP-101-treasuries.json
// (recipientHash is SHA-256 of the 1,601-byte spend_pk(32) || kem_alg(1) || viewing_ek(1568) payload).
const GREXIE_RECIPIENT = 'forts3:Ak0iUkU-1U…trp_juuufuF';
export const GREXIE_DISPLAY_ID = 'fort10ukha7h8v58fdj3fp4dyjglaqd9v5zq6ncxswyj8rraf8cvks6xs8lpw5d';
export const GREXIE_RECIPIENT_HASH = 'a20e805cca23d3b7b696e1491b3f2b53ff7ac47afb31b3d15b05f2ed1d8454ba';
export const GREXIE_MAINNET_AUTHORITY_TAG = '46ce390a28846455b902784411ac03421d4f4844d28bd131540b963b99056d41';
export const GREXIE_MARANAIA_AUTHORITY_TAG = '39a81709cb75a268b8fd282e9135b814657c1a797672483130e9ef31e8595e7a';

// Exact FIP-4 selectors for FortitudeGrantsDAO (FIP-116)
export const SEL_GRANT_AUTHORITY = 'c38292e6'; // grantAuthority() -> tag32
export const SEL_BOOTSTRAP_MODE = 'c47bb263'; // bootstrapMode() -> bool
export const SEL_EFFECTIVE_VOTING_POWER = '22c8724f'; // effectiveVotingPower(tag32) -> uint128
export const SEL_TAG_BY_DISPLAY_ADDR = '3e653716'; // tagByDisplayAddr(bytes32) -> tag32

export const MAINNET_DAO_CONTRACT = 'fort1sngsy2vfvywy290mjtsdcps6nmatn96hjk8rasw3lj8gfw75vngsxdwlcg';
export const MAINNET_DAO_ADDRESS_HEX = '84d1022989611c4515fb92e0dc061a9efab99757958e3ec1d1fc8e84bbd464d1';

export const MARANAIA_DAO_CONTRACT = 'fort1y58r73t770q4scmjg5mr68p0gdes5qm9xvm8nwxk8cdfu7a6w4eq7a4f3h';
export const MARANAIA_DAO_ADDRESS_HEX = '250e3f457ef3c158637245363d1c2f43730a0365333679b8d63e1a9e7bba7572';

// Deterministic FIP-101 / FIP-116 Mainnet (Chain 4134) 5-contract roster:
// Role 0: Grexie Development Treasury (10M, 10y, direct shielded forts3: payout)
// Roles 1..=4: Fortitude Grants DAO ring-fenced pools (30M total, 20y, atomic DAO fundPool feed)
export const funds = Object.freeze([
  Object.freeze({
    role: 0,
    key: 'grexie_treasury',
    name: 'Grexie Development Treasury',
    group: 'Grexie · 10-Year Exception',
    horizonYears: 10,
    term: TERM_10Y,
    cap: 10000000n * UNIT,
    kind: 'shielded',
    to: 'fort1ws36qfsnf78605j2g70kwqxrsy7868j9tkzm094l449f8yacvfeszalr78',
    recipient: GREXIE_RECIPIENT,
    displayId: GREXIE_DISPLAY_ID,
    recipientHash: GREXIE_RECIPIENT_HASH,
    note: 'Direct shielded payout to Grexie fixed treasury wallet (1M genesis, 900k/yr).',
  }),
  Object.freeze({
    role: 1,
    key: 'ecosystem_grants',
    name: 'Ecosystem Development',
    group: 'Grants DAO Pool 1 · 20-Year',
    horizonYears: 20,
    term: TERM_20Y,
    cap: 15000000n * UNIT,
    kind: 'dao',
    poolId: 1,
    daoContract: MAINNET_DAO_CONTRACT,
    daoAddressHex: MAINNET_DAO_ADDRESS_HEX,
    to: 'fort137tlhw0lxxzszpd5m9ct4waxd5xg542k89h45elq2wjdtacdnfds2a7te6',
    recipient: 'FortitudeGrantsDAO · Pool 1',
    note: 'Core tooling, SDKs, Forlica/ZK libraries, wallets, and open-source infrastructure (1.5M genesis, 675k/yr). Auto-claimed by Grants DAO whenever a proposal is processed.',
  }),
  Object.freeze({
    role: 2,
    key: 'community_adoption',
    name: 'Community Adoption',
    group: 'Grants DAO Pool 2 · 20-Year',
    horizonYears: 20,
    term: TERM_20Y,
    cap: 6000000n * UNIT,
    kind: 'dao',
    poolId: 2,
    daoContract: MAINNET_DAO_CONTRACT,
    daoAddressHex: MAINNET_DAO_ADDRESS_HEX,
    to: 'fort1gtm5mafsy52xtyfvcny5rvp0k89xkcrcae6qdn79vksdvktgwy8q8gzusd',
    recipient: 'FortitudeGrantsDAO · Pool 2',
    note: 'Developer education, documentation, regional communities, and adoption grants (600k genesis, 270k/yr). Auto-claimed by Grants DAO whenever a proposal is processed.',
  }),
  Object.freeze({
    role: 3,
    key: 'security_research',
    name: 'Security, Audits & Research',
    group: 'Grants DAO Pool 3 · 20-Year',
    horizonYears: 20,
    term: TERM_20Y,
    cap: 7000000n * UNIT,
    kind: 'dao',
    poolId: 3,
    daoContract: MAINNET_DAO_CONTRACT,
    daoAddressHex: MAINNET_DAO_ADDRESS_HEX,
    to: 'fort1ld4qq80kaw3swpajwh3rm3evs0pgkqt4gpnaa62zep88sq6htalqtrqvtc',
    recipient: 'FortitudeGrantsDAO · Pool 3',
    note: 'Independent PQ/STARK audits, formal verification, research, and bug bounties (700k genesis, 315k/yr). Auto-claimed by Grants DAO whenever a proposal is processed.',
  }),
  Object.freeze({
    role: 4,
    key: 'sponsored_transactions',
    name: 'Sponsored Transaction Pool',
    group: 'Grants DAO Pool 4 · 20-Year · FIP-103',
    horizonYears: 20,
    term: TERM_20Y,
    cap: 2000000n * UNIT,
    kind: 'dao',
    poolId: 4,
    nonExtractable: true,
    daoContract: MAINNET_DAO_CONTRACT,
    daoAddressHex: MAINNET_DAO_ADDRESS_HEX,
    to: 'fort15yesn88vdnf46tszddvdr3f0naxp8c9dshag03ndt60j2x397jyqltuxp6',
    recipient: 'FortitudeGrantsDAO · Pool 4 (Non-Extractable)',
    note: 'DAO-approved smart contract fee sponsorship registry allocated strictly from already-vested funds (200k genesis, 90k/yr). Auto-claimed by Grants DAO whenever a proposal is processed.',
  }),
]);

// Live Maranaia Testnet (Chain 4314) deterministic FIP-101 / FIP-116 5-contract roster.
export const maranaiaFunds = Object.freeze([
  Object.freeze({
    ...funds[0],
    to: 'fort16hq2jdgx8yuxwe73ru0wsan0p3k2g6vfmv025rpp8cafdrpvddjqq2m5vx',
  }),
  Object.freeze({
    ...funds[1],
    daoContract: MARANAIA_DAO_CONTRACT,
    daoAddressHex: MARANAIA_DAO_ADDRESS_HEX,
    to: 'fort139vp02lu2tqs500pp4z4u370rkf009u8ep07nnez785r0hjzpzwqjuggce',
  }),
  Object.freeze({
    ...funds[2],
    daoContract: MARANAIA_DAO_CONTRACT,
    daoAddressHex: MARANAIA_DAO_ADDRESS_HEX,
    to: 'fort1f6k6u80mzafr5fkpyvx4faav0vq6nvmhkuq93cygswhw4wg9wt5sm7l6cl',
  }),
  Object.freeze({
    ...funds[3],
    daoContract: MARANAIA_DAO_CONTRACT,
    daoAddressHex: MARANAIA_DAO_ADDRESS_HEX,
    to: 'fort1z9y57ydhdjf4gh3gpk4eac0uq0a2rh7r9dmhhzjxr02r6gjwk8gqngqw78',
  }),
  Object.freeze({
    ...funds[4],
    daoContract: MARANAIA_DAO_CONTRACT,
    daoAddressHex: MARANAIA_DAO_ADDRESS_HEX,
    to: 'fort194f9z8dhxhse8qywg355cxfztdcnxqqr5lu9dpdl9nudffn4t9ns7zhdg8',
  }),
]);

export const MARANAIA_NETWORK = Object.freeze({
  chainId: 4314,
  genesisHash: 'd3ea96d20030ba39d0af8a32b6e37ed7feca0c63b565992120583c6669002aad',
  genesisMs: 1798484400000,
  codeHash: '3b60f02bfa05ec47bdd5193f661ef2431fe4b35be8d2466c845ac73b13e3c7ab',
  rpcOrigin: 'https://rpc.testnet-maranaia.fortitude.grexie.com',
  wsUrl: 'wss://rpc.testnet-maranaia.fortitude.grexie.com/ws',
  daoContract: MARANAIA_DAO_CONTRACT,
  daoAddressHex: MARANAIA_DAO_ADDRESS_HEX,
  // On-demand / tx-driven BFT testnets may remain idle for >5m between blocks; still reject future skew.
  maxBlockAgeMs: null,
});

export const NETWORKS = Object.freeze({
  maranaia: Object.freeze({
    id: 'maranaia',
    chainId: 4314,
    label: 'Maranaia Testnet',
    kicker: 'Maranaia Testnet (Chain 4314 · Live)',
    pin: MARANAIA_NETWORK,
    funds: maranaiaFunds,
    daoContract: MARANAIA_DAO_CONTRACT,
    explorerOrigin: 'https://fortscan.grexie.com',
    explorerPathPrefix: '/testnet-maranaia',
  }),
  mainnet: Object.freeze({
    id: 'mainnet',
    chainId: 4134,
    label: 'Mainnet Preview',
    kicker: 'Mainnet Schedule (Chain 4134 · Pre-Genesis)',
    pin: NETWORK,
    funds,
    daoContract: MAINNET_DAO_CONTRACT,
    explorerOrigin: 'https://fortscan.grexie.com',
    explorerPathPrefix: '/mainnet',
  }),
});

export function vested(cap, ms, term = TERM_10Y) {
  if (ms < 0n) return 0n;
  const initial = cap / 10n;
  const clamped = ms > term ? term : ms;
  return initial + (cap - initial) * clamped / term;
}
export function totalVestedAt(ms, roster = funds) {
  return roster.reduce((sum, f) => sum + vested(f.cap, ms, f.term), 0n);
}
export function isReleasable(due, released, cap) {
  return due > 0n && (due >= MIN_RELEASE_DUST || (released + due) >= cap);
}
export function isCanonicalKoalaSpendPk(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length !== 32) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, 32);
  for (let i = 0; i < 8; i++) {
    if (view.getUint32(i * 4, true) >= KOALABEAR_PRIME) return false;
  }
  return true;
}
export const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
export const digest = async bytes => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
export function requireValid(ok) {
  if (!ok) throw new Error('Unable to verify the network or treasury data.');
}
export function unhex(value, length) {
  requireValid(typeof value === 'string');
  const clean = value.startsWith('0x') || value.startsWith('0X') ? value.slice(2) : value;
  requireValid(clean.length === length * 2 && /^[a-f0-9]+$/i.test(clean));
  return Uint8Array.from(clean.toLowerCase().match(/../g), s => parseInt(s, 16));
}
function asHex(val, size) {
  if (typeof val === 'string') {
    const clean = val.startsWith('0x') || val.startsWith('0X') ? val.slice(2) : val;
    requireValid(clean.length === size * 2 && /^[a-f0-9]+$/i.test(clean));
    return clean.toLowerCase();
  }
  requireValid(Array.isArray(val) && val.length === size &&
    val.every(b => Number.isInteger(b) && b >= 0 && b < 256));
  return hex(val);
}
const amount = value => BigInt('0x' + hex(unhex(value, 16).reverse()));
const key = name => hex(new TextEncoder().encode('fip101:v1:' + name));

export function createRpc(origin = 'https://rpc.mainnet.fortitude.grexie.com') {
  const base = origin.replace(/\/+$/, '');
  return async (path, body) => {
    for (let attempt = 0; attempt < 4; attempt++) {
      const response = await fetch(base + '/' + path, {
        credentials: 'omit', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000),
        ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {})
      });
      if (response.ok) return response.json();
      if (attempt < 3 && (response.status === 429 || response.status === 502 || response.status === 503)) {
        const retryAfter = Number(response.headers.get('retry-after'));
        const baseDelay = Number.isFinite(retryAfter) && retryAfter > 0
          ? Math.min(retryAfter * 1000, 3000)
          : 400 * (attempt + 1);
        const jitter = Math.floor(Math.random() * 250);
        await new Promise(r => setTimeout(r, baseDelay + jitter));
        continue;
      }
      throw new Error('Public RPC unavailable.');
    }
    throw new Error('Public RPC unavailable.');
  };
}
const defaultRpc = createRpc('https://rpc.mainnet.fortitude.grexie.com');

function status(s, pin) {
  const expectedChain = pin.chainId ?? 4134;
  requireValid(s.chain_id === expectedChain && s.shielded_only === true &&
    s.genesis_hash === pin.genesisHash && Number.isSafeInteger(s.height) &&
    s.height > 0 && s.finalized_height === s.height);
  unhex(s.state_root, 32);
}

class HeadAdvancedError extends Error {
  constructor() { super('Chain head advanced during snapshot hydration.'); }
}

async function snapshotOnce(pin, fetcher, roster) {
  const expectedChain = pin.chainId ?? 4134;
  const head = await fetcher('status');
  status(head, pin);
  const same = s => requireValid(s.height === head.height && s.state_root === head.state_root);
  const block = await fetcher('block-header/' + head.height);
  const time = block.timestamp_ms;
  requireValid(block.chain_id === expectedChain && block.height === head.height &&
    asHex(block.state_root, 32) === head.state_root && Number.isSafeInteger(time) &&
    time >= pin.genesisMs);
  const maxAge = pin.maxBlockAgeMs === undefined ? 300000 : pin.maxBlockAgeMs;
  if (time - Date.now() > 300000 || (maxAge !== null && Date.now() - time > maxAge)) {
    throw new Error('Device clock differs from finalized block time by more than 5 minutes. Check your system clock.');
  }
  const elapsed = BigInt(time - pin.genesisMs);
  // Hydrate each vesting contract sequentially (<= 4 concurrent RPC calls at a time)
  // so public RPC per-client concurrency and burst limits are never tripped on page load.
  const rows = [];
  for (let i = 0; i < roster.length; i++) {
    const fund = roster[i];
    const to = fund.to;
    const role = fund.role ?? i;
    const term = fund.term ?? (role === 0 ? TERM_10Y : TERM_20Y);
    const [acct, conf, paid, call] = await Promise.all([
      fetcher('account/' + to),
      fetcher('storage/' + to + '/' + key('config')),
      fetcher('storage/' + to + '/' + key('released')),
      fetcher('call', { to, data_hex: '30792662' })
    ]);
    // If a new block finalized mid-loop, confirm with /status before retrying (tampered responses still fail closed).
    for (const res of [conf, paid, call]) {
      if (Number.isSafeInteger(res?.height) && res.height > head.height) {
        const latest = await fetcher('status');
        status(latest, pin);
        if (latest.height > head.height) throw new HeadAdvancedError();
      }
      same(res);
    }
    requireValid(asHex(acct.code_hash, 32) === pin.codeHash);
    if (fund.kind === 'dao') {
      // DAO pool feed config: role(1) || genesis_ms(8 LE) || dao_contract(32) || pool_id(1)
      const cfg = unhex(conf.value_hex, 42);
      const expectedDaoHex = (fund.daoAddressHex || pin.daoAddressHex || '').toLowerCase();
      unhex(expectedDaoHex, 32);
      requireValid(cfg[0] === role &&
        new DataView(cfg.buffer).getBigUint64(1, true) === BigInt(pin.genesisMs) &&
        hex(cfg.subarray(9, 41)) === expectedDaoHex &&
        cfg[41] === fund.poolId);
    } else {
      // Direct shielded payout config: role(1) || genesis_ms(8 LE) || spend_pk(32) || kem_alg(1) || viewing_ek(1568)
      const cfg = unhex(conf.value_hex, 1610);
      requireValid(cfg[0] === role &&
        new DataView(cfg.buffer).getBigUint64(1, true) === BigInt(pin.genesisMs) &&
        isCanonicalKoalaSpendPk(cfg.subarray(9, 41)) &&
        cfg[41] === 2 &&
        await digest(cfg.slice(9)) === fund.recipientHash);
    }
    const due = amount(call.output_hex), released = amount(paid.value_hex);
    requireValid(due + released === vested(fund.cap, elapsed, term));
    rows.push({ due, released });
  }
  const end = await fetcher('status');
  status(end, pin);
  if (end.height > head.height) throw new HeadAdvancedError();
  same(end);
  return { height: head.height, stateRoot: head.state_root, time, elapsed, rows };
}

export async function snapshot(pin = NETWORK, read, roster = funds) {
  requireValid(pin && Number.isSafeInteger(pin.genesisMs) && pin.genesisMs > 0);
  unhex(pin.genesisHash, 32);
  unhex(pin.codeHash, 32);
  const fetcher = read || (pin.rpcOrigin ? createRpc(pin.rpcOrigin) : defaultRpc);
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await snapshotOnce(pin, fetcher, roster);
    } catch (err) {
      if (err instanceof HeadAdvancedError && attempt < 2) continue;
      throw err;
    }
  }
  throw new Error('Unable to verify the network or treasury data.');
}

/**
 * Lightweight verified header advance for empty WebSocket heartbeat blocks whose `stateRoot`
 * matches the already-verified snapshot (`txCount === 0` and unchanged `stateRoot`):
 * fetches only `GET /block-header/<height>` (1 permit) and recomputes exact vested `due`
 * from the verified `released` counters without re-issuing 20+ contract reads.
 */
export async function advanceIdleHead(prevHead, ev, pin = NETWORK, read, roster = funds) {
  requireValid(prevHead && ev && pin && prevHead.stateRoot === ev.stateRoot && ev.txCount === 0);
  const expectedChain = pin.chainId ?? 4134;
  // Require strict finality parity — never advance UI state on unfinalized heights (DOCS-010).
  requireValid(
    Number.isSafeInteger(ev.height) &&
    Number.isSafeInteger(ev.finalizedHeight) &&
    ev.finalizedHeight === ev.height
  );
  const targetHeight = ev.finalizedHeight;
  requireValid(targetHeight > prevHead.height);
  const fetcher = read || (pin.rpcOrigin ? createRpc(pin.rpcOrigin) : defaultRpc);
  // Cross-check GET /status (pinned genesis_hash + finalized_height >= targetHeight) before advancing (WALLET-010).
  const [s, block] = await Promise.all([
    fetcher('status'),
    fetcher('block-header/' + targetHeight),
  ]);
  status(s, pin);
  requireValid(s.finalized_height >= targetHeight);
  const time = block.timestamp_ms;
  requireValid(block.chain_id === expectedChain && block.height === targetHeight &&
    asHex(block.state_root, 32) === prevHead.stateRoot && Number.isSafeInteger(time) &&
    time >= pin.genesisMs && time >= prevHead.time);
  const maxAge = pin.maxBlockAgeMs === undefined ? 300000 : pin.maxBlockAgeMs;
  if (time - Date.now() > 300000 || (maxAge !== null && Date.now() - time > maxAge)) {
    throw new Error('Device clock differs from finalized block time by more than 5 minutes. Check your system clock.');
  }
  const elapsed = BigInt(time - pin.genesisMs);
  const rows = prevHead.rows.map((row, i) => {
    const fund = roster[i];
    const term = fund.term ?? ((fund.role ?? i) === 0 ? TERM_10Y : TERM_20Y);
    const total = vested(fund.cap, elapsed, term);
    requireValid(total >= row.released);
    return { due: total - row.released, released: row.released };
  });
  return { height: targetHeight, stateRoot: prevHead.stateRoot, time, elapsed, rows };
}

export async function receipt(hash, pin = NETWORK, read) {
  unhex(hash, 32);
  requireValid(pin);
  const fetcher = read || (pin.rpcOrigin ? createRpc(pin.rpcOrigin) : defaultRpc);
  const tx = await fetcher('receipt/' + hash);
  const s = await fetcher('status');
  status(s, pin);
  requireValid(asHex(tx.tx_hash, 32) === hash && Number.isSafeInteger(tx.block_height) &&
    tx.block_height > 0 && tx.block_height <= s.finalized_height);
  if (tx.success === false) return { failed: true };
  requireValid(tx.success === true);
  return { released: amount(asHex(tx.output, 16)), height: tx.block_height };
}

const BECH32_CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const BECH32M_CONST = 0x2bc830a3;
const BECH32_GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];

function bech32Polymod(values) {
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) {
      if ((top >>> i) & 1) chk ^= BECH32_GEN[i];
    }
  }
  return chk >>> 0;
}

function bech32HrpExpand(hrp) {
  const out = [];
  for (let i = 0; i < hrp.length; i++) out.push(hrp.charCodeAt(i) >>> 5);
  out.push(0);
  for (let i = 0; i < hrp.length; i++) out.push(hrp.charCodeAt(i) & 31);
  return out;
}

export function decodeFort1Hex(address) {
  if (typeof address !== 'string') return null;
  const trimmed = address.trim();
  // Reject mixed-case Bech32m strings per BIP-350.
  if (trimmed !== trimmed.toLowerCase() && trimmed !== trimmed.toUpperCase()) return null;
  const lower = trimmed.toLowerCase();
  const sep = lower.lastIndexOf('1');
  if (sep < 1 || lower.slice(0, sep) !== 'fort' || sep + 7 > lower.length) return null;
  const data = [];
  for (let i = sep + 1; i < lower.length; i++) {
    const v = BECH32_CHARSET.indexOf(lower[i]);
    if (v < 0) return null;
    data.push(v);
  }
  // Full Bech32m checksum verification (DOCS-010).
  if (bech32Polymod([...bech32HrpExpand('fort'), ...data]) !== BECH32M_CONST) return null;
  const payload = data.slice(0, -6);
  let acc = 0, bits = 0;
  const out = [];
  for (const v of payload) {
    acc = (acc << 5) | v;
    bits += 5;
    while (bits >= 8) {
      bits -= 8;
      out.push((acc >> bits) & 0xff);
    }
  }
  if (bits >= 5 || ((acc << (8 - bits)) & 0xff) !== 0 || out.length !== 32) return null;
  return hex(out);
}

/**
 * Inspects FortitudeGrantsDAO on-chain authority and connected account voting power so the UI
 * reveals `Release to DAO` strictly to the DAO grant authority or active DAO voters.
 * When `expectedHead` is supplied, every RPC response carrying `height`/`state_root` MUST match
 * the verified `expectedHead` (DOCS-010).
 */
export async function fetchDaoAccess(pin, session, read, expectedHead = null) {
  if (!pin?.daoContract || !session) return null;
  const fetcher = read || (pin.rpcOrigin ? createRpc(pin.rpcOrigin) : defaultRpc);
  const dao = pin.daoContract;
  const checkHead = res => {
    if (!expectedHead) return;
    // Fail closed unconditionally when expectedHead is provided: omitting height or state_root MUST reject (DOCS-010).
    requireValid(
      Boolean(res) &&
      res.height === expectedHead.height &&
      asHex(res.state_root, 32) === expectedHead.stateRoot
    );
  };
  const [authCall, bootCall] = await Promise.all([
    fetcher('call', { to: dao, data_hex: SEL_GRANT_AUTHORITY }),
    fetcher('call', { to: dao, data_hex: SEL_BOOTSTRAP_MODE }),
  ]);
  checkHead(authCall);
  checkHead(bootCall);
  if (authCall.height !== undefined && bootCall.height !== undefined) {
    requireValid(authCall.height === bootCall.height && asHex(authCall.state_root, 32) === asHex(bootCall.state_root, 32));
  }
  const grantAuthority = asHex(authCall.output_hex, 32);
  const bootstrapMode = unhex(bootCall.output_hex, 1)[0] !== 0;

  let callerTag = session.contractTags?.[dao] || null;
  if (callerTag) {
    callerTag = asHex(callerTag, 32);
  } else if (session.account) {
    const addrHex = decodeFort1Hex(session.account);
    if (addrHex) {
      try {
        const tagCall = await fetcher('call', { to: dao, data_hex: SEL_TAG_BY_DISPLAY_ADDR + addrHex });
        checkHead(tagCall);
        const resolved = asHex(tagCall.output_hex, 32);
        if (!/^0+$/.test(resolved)) callerTag = resolved;
      } catch {}
    }
  }

  const isGrantAuthority = Boolean(callerTag && callerTag === grantAuthority);
  let votingPower = 0n;
  if (callerTag && !isGrantAuthority) {
    try {
      const vpCall = await fetcher('call', { to: dao, data_hex: SEL_EFFECTIVE_VOTING_POWER + callerTag });
      checkHead(vpCall);
      votingPower = amount(vpCall.output_hex);
    } catch {}
  }

  return {
    daoContract: dao,
    grantAuthority,
    bootstrapMode,
    callerTag,
    isGrantAuthority,
    votingPower,
    isDaoAuthorized: isGrantAuthority || votingPower > 0n,
  };
}

/**
 * Returns true if the signed-in Honeypot session matches the pinned Grexie Development Treasury
 * recipient (`fort-fip101-grexie-treasury`).
 */
export function isGrexieTreasurySession(session) {
  if (!session) return false;
  const sessHash = typeof session.shieldedRecipientHash === 'string'
    ? session.shieldedRecipientHash.trim().toLowerCase()
    : '';
  if (sessHash) {
    return sessHash === GREXIE_RECIPIENT_HASH.toLowerCase();
  }
  const sessDisplay = typeof session.shieldedDisplayId === 'string'
    ? session.shieldedDisplayId.trim().toLowerCase()
    : '';
  if (sessDisplay) {
    return sessDisplay === GREXIE_DISPLAY_ID.toLowerCase();
  }
  const sessAccount = typeof session.account === 'string'
    ? session.account.trim().toLowerCase()
    : '';
  if (sessAccount && sessAccount === GREXIE_DISPLAY_ID.toLowerCase()) {
    return true;
  }
  const tags = session.contractTags && typeof session.contractTags === 'object' ? session.contractTags : null;
  if (tags) {
    const mTag = typeof tags[MARANAIA_DAO_CONTRACT] === 'string' ? tags[MARANAIA_DAO_CONTRACT].trim().toLowerCase() : '';
    const pTag = typeof tags[MAINNET_DAO_CONTRACT] === 'string' ? tags[MAINNET_DAO_CONTRACT].trim().toLowerCase() : '';
    if (mTag === GREXIE_MARANAIA_AUTHORITY_TAG || pTag === GREXIE_MAINNET_AUTHORITY_TAG) {
      return true;
    }
  }
  return false;
}

/**
 * Determines whether the currently signed-in Honeypot session is authorized to see and trigger
 * a vesting contract row:
 * - Role 0 (`Withdraw`): Grexie Development Treasury (`fort-fip101-grexie-treasury`) only.
 * - Roles 1–4 (`Release to DAO`): Grexie Development Treasury OR on-chain Grants DAO
 *   `grantAuthority` / active DAO voters (`effectiveVotingPower > 0`).
 */
export function canTriggerFund(fund, session, daoAccess) {
  if (!fund || !session) return false;
  if (fund.kind === 'dao') {
    return Boolean(
      isGrexieTreasurySession(session) ||
      (daoAccess && daoAccess.daoContract === fund.daoContract && daoAccess.isDaoAuthorized)
    );
  }
  return isGrexieTreasurySession(session);
}

/**
 * Subscribe to real-time Fortitude WebSocket BlockEvent notifications (`wss://<rpc>/ws`).
 * Uses jittered exponential backoff and visibility/online recovery; zero REST polling loops.
 */
export function subscribeHead(pin, { onHead, onStatus } = {}) {
  if (!pin?.wsUrl || typeof WebSocket === 'undefined') {
    onStatus?.('offline');
    return () => {};
  }
  const expectedChain = pin.chainId ?? 4134;
  let closed = false;
  let ws = null;
  let reconnectTimer = null;
  let backoffMs = 1000;
  let lastHeight = 0;
  let lastStateRoot = '';

  const setStatus = s => { if (!closed) onStatus?.(s); };
  const clearReconnect = () => {
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };
  const scheduleReconnect = () => {
    if (closed) return;
    clearReconnect();
    setStatus('reconnecting');
    const delay = Math.round(backoffMs * (0.8 + Math.random() * 0.4));
    backoffMs = Math.min(backoffMs * 2, 30000);
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (!closed && (typeof document === 'undefined' || document.visibilityState !== 'hidden')) {
        connect();
      }
    }, delay);
  };
  const connect = () => {
    if (closed) return;
    clearReconnect();
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
    setStatus(lastHeight > 0 ? 'reconnecting' : 'connecting');
    let socket;
    try { socket = new WebSocket(pin.wsUrl); } catch { scheduleReconnect(); return; }
    ws = socket;
    socket.onopen = () => {
      if (closed || ws !== socket) { socket.close(); return; }
      backoffMs = 1000;
      setStatus('live');
    };
    socket.onmessage = msg => {
      if (closed || ws !== socket || typeof msg.data !== 'string') return;
      let ev;
      try { ev = JSON.parse(msg.data); } catch { return; }
      if (!ev || ev.chain_id !== expectedChain ||
        !Number.isSafeInteger(ev.height) || ev.height <= 0 ||
        !Number.isSafeInteger(ev.finalized_height) ||
        ev.finalized_height !== ev.height ||
        typeof ev.state_root !== 'string') return;
      backoffMs = 1000;
      setStatus('live');
      const h = ev.finalized_height;
      if (h > lastHeight || (h === lastHeight && ev.state_root !== lastStateRoot)) {
        lastHeight = h;
        lastStateRoot = ev.state_root;
        onHead?.({
          event: typeof ev.event === 'string' ? ev.event : 'head',
          chainId: ev.chain_id,
          height: ev.height,
          finalizedHeight: ev.finalized_height,
          stateRoot: ev.state_root,
          txCount: typeof ev.tx_count === 'number' && Number.isFinite(ev.tx_count) ? ev.tx_count : 0,
        });
      }
    };
    socket.onerror = () => {};
    socket.onclose = () => {
      if (ws === socket) ws = null;
      if (!closed) scheduleReconnect();
    };
  };
  const onResume = () => {
    if (closed || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) return;
    if (!ws || ws.readyState === WebSocket.CLOSED) {
      backoffMs = 1000;
      connect();
    }
  };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onResume);
  if (typeof window !== 'undefined') window.addEventListener('online', onResume);
  connect();
  return () => {
    closed = true;
    clearReconnect();
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onResume);
    if (typeof window !== 'undefined') window.removeEventListener('online', onResume);
    if (ws) {
      try { ws.onclose = null; ws.onerror = null; ws.onmessage = null; ws.close(); } catch {}
      ws = null;
    }
  };
}
