// Set only after the signed production genesis and component have been reviewed.
// Expected {genesisHash, genesisMs, codeHash}. No runtime network overrides.
export const NETWORK = null;
export const UNIT = 10n ** 18n;
export const TERM = 315360000000n;
// Minimum non-final release floor (FIP-101: 10^12 base units = 0.000001 FORT).
export const MIN_RELEASE_DUST = 1_000_000_000_000n;
// KoalaBear field prime p = 2^31 - 2^24 + 1 (every canonical spend_pk u32 LE lane must be < p).
export const KOALABEAR_PRIME = 0x7f000001;
// Canonical KoalaBear forts2: treasury recipients pinned from specs/FIP-101-treasuries.json
// (each recipientHash is SHA-256 of the 1,216-byte spend_pk || viewing_ek payload).
export const funds = Object.freeze([
  Object.freeze({name:'Grexie Development', cap:10000000n * UNIT,
    to:'fort1ws36qfsnf78605j2g70kwqxrsy7868j9tkzm094l449f8yacvfeszalr78',
    recipient:'forts2:fhRzV7Obo1…qtBr96UAfU', recipientHash:'c70fff1de6fea1e04db6cef0024f05f593e3d1556fbf6f3679a921d16c182f8e'}),
  Object.freeze({name:'Ecosystem Development', cap:15000000n * UNIT,
    to:'fort137tlhw0lxxzszpd5m9ct4waxd5xg542k89h45elq2wjdtacdnfds2a7te6',
    recipient:'forts2:BcCzKPVsP3…X6uB9Tdx1I', recipientHash:'d83979834332efb8a01495db9f063be0032b75377b291c6175af8e7b8e90fee3'}),
  Object.freeze({name:'Community Adoption', cap:10000000n * UNIT,
    to:'fort1gtm5mafsy52xtyfvcny5rvp0k89xkcrcae6qdn79vksdvktgwy8q8gzusd',
    recipient:'forts2:dEUuRgXUIz…0DJnW4RKH8', recipientHash:'34f11051ba6ec5a214ffbb6e53b5a1b3db937a1c41c23382fedd35cb1427f664'}),
  Object.freeze({name:'Security & Research', cap:5000000n * UNIT,
    to:'fort1ld4qq80kaw3swpajwh3rm3evs0pgkqt4gpnaa62zep88sq6htalqtrqvtc',
    recipient:'forts2:4n_IJyR6QH…7wbS_mapMU', recipientHash:'5d8e488dd50eca46048a2aca3229f14e728c764abb9cc55db528c4c60cd39335'}),
]);

export function vested(cap, ms) {
  if (ms < 0n) return 0n;
  const initial = cap / 10n;
  return initial + (cap - initial) * (ms > TERM ? TERM : ms) / TERM;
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
  requireValid(clean.length === length*2 && /^[a-f0-9]+$/i.test(clean));
  return Uint8Array.from(clean.toLowerCase().match(/../g), s => parseInt(s,16));
}
function asHex(val, size) {
  if (typeof val === 'string') {
    const clean = val.startsWith('0x') || val.startsWith('0X') ? val.slice(2) : val;
    requireValid(clean.length === size*2 && /^[a-f0-9]+$/i.test(clean));
    return clean.toLowerCase();
  }
  requireValid(Array.isArray(val) && val.length === size &&
    val.every(b => Number.isInteger(b) && b >= 0 && b < 256));
  return hex(val);
}
const amount = value => BigInt('0x'+hex(unhex(value,16).reverse()));
const key = name => hex(new TextEncoder().encode('fip101:v1:'+name));
const rpc = async (path, body) => {
  const response = await fetch('https://rpc.mainnet.fortitude.grexie.com/'+path, {
    credentials:'omit', cache:'no-store', redirect:'error', signal:AbortSignal.timeout(8000),
    ...(body ? {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)} : {})
  });
  if (!response.ok) throw new Error('Public RPC unavailable.');
  return response.json();
};
function status(s, pin) {
  requireValid(s.chain_id === 4134 && s.shielded_only === true &&
    s.genesis_hash === pin.genesisHash && Number.isSafeInteger(s.height) &&
    s.height > 0 && s.finalized_height === s.height);
  unhex(s.state_root,32);
}
export async function snapshot(pin = NETWORK, read = rpc, roster = funds) {
  requireValid(pin && Number.isSafeInteger(pin.genesisMs) && pin.genesisMs > 0);
  unhex(pin.genesisHash,32);
  unhex(pin.codeHash,32);
  const head = await read('status');
  status(head,pin);
  const same = s => requireValid(s.height === head.height && s.state_root === head.state_root);
  const block = await read('block-header/'+head.height);
  const time = block.timestamp_ms;
  requireValid(block.chain_id === 4134 && block.height === head.height &&
    asHex(block.state_root,32) === head.state_root && Number.isSafeInteger(time) &&
    time >= pin.genesisMs);
  if (Math.abs(Date.now()-time) > 300000) {
    throw new Error('Device clock differs from finalized block time by more than 5 minutes. Check your system clock.');
  }
  const elapsed = BigInt(time-pin.genesisMs);
  const rows = await Promise.all(roster.map(async (fund, i) => {
    const to = fund.to;
    const [acct, conf, paid, call] = await Promise.all([
      read('account/'+to), read('storage/'+to+'/'+key('config')),
      read('storage/'+to+'/'+key('released')), read('call',{to,data_hex:'30792662'})
    ]);
    [conf,paid,call].forEach(same);
    const cfg = unhex(conf.value_hex,1225);
    requireValid(asHex(acct.code_hash,32) === pin.codeHash && cfg[0] === i &&
      new DataView(cfg.buffer).getBigUint64(1,true) === BigInt(pin.genesisMs) &&
      isCanonicalKoalaSpendPk(cfg.subarray(9, 41)) &&
      await digest(cfg.slice(9)) === fund.recipientHash);
    const due = amount(call.output_hex), released = amount(paid.value_hex);
    requireValid(due + released === vested(fund.cap,elapsed));
    return {due,released};
  }));
  const end = await read('status');
  status(end,pin);
  same(end);
  return {height:head.height, time, elapsed, rows};
}
export async function receipt(hash, pin = NETWORK, read = rpc) {
  unhex(hash,32);
  requireValid(pin);
  const tx = await read('receipt/'+hash);
  const s = await read('status');
  status(s,pin);
  requireValid(asHex(tx.tx_hash,32) === hash && Number.isSafeInteger(tx.block_height) &&
    tx.block_height > 0 && tx.block_height <= s.finalized_height);
  if (tx.success === false) return {failed:true};
  requireValid(tx.success === true);
  return {released:amount(asHex(tx.output,16)), height:tx.block_height};
}
