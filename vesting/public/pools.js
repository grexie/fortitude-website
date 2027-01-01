// Pure-JS zero-dependency FIP-4 v0.9.4 tag40 codec, Google Sheets TSV/CSV importer/exporter,
// Honeypot tag40 deep-link request generator, and live RPC helpers for GrexieVestingPool
// (Advisory 500K / 4y & Investor 1M / 180d).
import {
  UNIT,
  MIN_RELEASE_DUST,
  GREXIE_POOLS_MAINNET,
  GREXIE_POOLS_MARANAIA,
  MAINNET_LIQUIDITY_POOL,
  MARANAIA_LIQUIDITY_POOL,
  MAINNET_DAO_CONTRACT,
  MARANAIA_DAO_CONTRACT,
  MAINNET_AUTHORITY_REGISTRY_PROXY,
  MARANAIA_AUTHORITY_REGISTRY_PROXY,
  MAINNET_BUG_BOUNTY_PROXY,
  MARANAIA_BUG_BOUNTY_PROXY,
  hex,
  unhex,
  requireValid,
  decodeFort1Hex,
  encodeFort1FromHex,
  sha3_256,
  TAG40_ZERO_STR,
  tag40Checksum,
  deriveTag40,
  verifyTag40,
  verifyTag40NonZero,
  encodeTag40Base36,
  decodeTag40Base36Unchecked,
  decodeTag40Base36,
  formatTag40,
} from './chain.js';

export {
  sha3_256,
  TAG40_ZERO_STR,
  tag40Checksum,
  deriveTag40,
  verifyTag40,
  verifyTag40NonZero,
  encodeTag40Base36,
  decodeTag40Base36Unchecked,
  decodeTag40Base36,
  formatTag40,
};

const utf8Enc = new TextEncoder();
const utf8Dec = new TextDecoder();

// Exact FIP-4 v0.9.4 tag40 selectors from contracts/GrexieVestingPool.abi.json
export const SEL_POOL_INFO = '7d02e6c7';          // poolInfo() -> 193B
export const SEL_LIST_GRANTS = '7b132084';        // listGrants(u64,u64) -> bytes
export const SEL_TRANSFER_ADMIN = '25e34ebb';     // transferAdmin(tag40)
export const SEL_ACCEPT_ADMIN = 'e162ada1';       // acceptAdmin()
export const SEL_ADD_BY_ADDRESS = 'cb36a1c2';     // addByAddress(address,uint128,string) -> u64
export const SEL_ADD_BY_TAG = '589076ad';         // addByTag(tag40,uint128,string) -> u64
export const SEL_ADD_BATCH = 'd113cae2';          // addBeneficiariesBatch(bytes) -> u64
export const SEL_REMOVE_BENEFICIARY = '1fb4a634'; // removeBeneficiary(u64) -> uint128
export const SEL_BIND_WALLET = '0a72d787';        // bindBeneficiaryWallet(address,bytes,bytes)
export const SEL_CLAIM_VESTED = 'e4530fe0';       // claimVested(u64,uint128,bytes) -> uint128
export const SEL_BIND_AND_CLAIM = '66fd7de5';     // bindAndClaimVested(u64,bytes,bytes,uint128,bytes) -> uint128
export const SEL_BOUND_TAG_OF = '527b66f8';       // boundTagOf(address) -> tag40 (40B)

export const SEALED_ENVELOPE_BYTES = 1813;
export const MAX_BATCH_ROWS = 50;
export const MAX_LABEL_BYTES = 64;
export const HONEYPOT_ORIGIN = 'https://honeypot.grexie.com';

const KNOWN_TAG40_CONTEXTS = [
  { chainId: 4314, address: MARANAIA_LIQUIDITY_POOL, label: 'Genesis Liquidity Pool (Maranaia 4314)' },
  { chainId: 4134, address: MAINNET_LIQUIDITY_POOL, label: 'Genesis Liquidity Pool (Mainnet 4134)' },
  { chainId: 4314, address: GREXIE_POOLS_MARANAIA[0].address, label: 'Grexie Advisory Pool (Maranaia 4314)' },
  { chainId: 4314, address: GREXIE_POOLS_MARANAIA[1].address, label: 'Grexie Investor Pool (Maranaia 4314)' },
  { chainId: 4134, address: GREXIE_POOLS_MAINNET[0].address, label: 'Grexie Advisory Pool (Mainnet 4134)' },
  { chainId: 4134, address: GREXIE_POOLS_MAINNET[1].address, label: 'Grexie Investor Pool (Mainnet 4134)' },
  { chainId: 4314, address: MARANAIA_DAO_CONTRACT, label: 'Fortitude Grants DAO (Maranaia 4314)' },
  { chainId: 4134, address: MAINNET_DAO_CONTRACT, label: 'Fortitude Grants DAO (Mainnet 4134)' },
  { chainId: 4314, address: MARANAIA_AUTHORITY_REGISTRY_PROXY, label: 'Grexie Authority Registry (Maranaia 4314)' },
  { chainId: 4134, address: MAINNET_AUTHORITY_REGISTRY_PROXY, label: 'Grexie Authority Registry (Mainnet 4134)' },
  { chainId: 4314, address: MARANAIA_BUG_BOUNTY_PROXY, label: 'Fortitude Bug Bounty Proxy (Maranaia 4314)' },
  { chainId: 4134, address: MAINNET_BUG_BOUNTY_PROXY, label: 'Fortitude Bug Bounty Proxy (Mainnet 4134)' },
];

function describeTag40Target(chainId, poolAddr) {
  const normAddr = typeof poolAddr === 'string' ? poolAddr.trim().toLowerCase() : '';
  const hit = KNOWN_TAG40_CONTEXTS.find(c => c.chainId === Number(chainId) && c.address === normAddr);
  if (hit) return hit.label;
  return `${normAddr || 'this pool'} (Chain ${chainId})`;
}

// ============================================================================
// Binary & FIP-4 Encoding / Decoding
// ============================================================================
export function concatBytes(...chunks) {
  let len = 0;
  for (const c of chunks) len += c.length;
  const out = new Uint8Array(len);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

export function u16le(n) {
  const v = Number(n);
  requireValid(Number.isInteger(v) && v >= 0 && v <= 0xffff);
  return new Uint8Array([v & 0xff, (v >>> 8) & 0xff]);
}

export function u64le(n) {
  let v = BigInt(n);
  requireValid(v >= 0n && v < (1n << 64n));
  const out = new Uint8Array(8);
  for (let i = 0; i < 8; i++) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}

export function u128le(n) {
  let v = BigInt(n);
  requireValid(v >= 0n && v < (1n << 128n));
  const out = new Uint8Array(16);
  for (let i = 0; i < 16; i++) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}

function readU32(bytes, off) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset + off, 4);
  return dv.getUint32(0, true);
}

function readU64(bytes, off) {
  let v = 0n;
  for (let i = 7; i >= 0; i--) v = (v << 8n) | BigInt(bytes[off + i]);
  return v;
}

function readU128(bytes, off) {
  let v = 0n;
  for (let i = 15; i >= 0; i--) v = (v << 8n) | BigInt(bytes[off + i]);
  return v;
}

export function encodeFip4Bytes(raw) {
  const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  return concatBytes(u16le(bytes.length), bytes);
}

export function encodeFip4String(str) {
  return encodeFip4Bytes(utf8Enc.encode(String(str ?? '')));
}

export function decodePoolInfo(outputHex, poolAddr = null) {
  // (u64 chainId, bytes32 genesisHash, tag40 admin, tag40 pendingAdmin,
  //  uint128 poolCap, u64 cliffMs, u64 termMs, bool revocable,
  //  uint128 totalAllocated, uint128 totalClaimed, u64 grantCount)
  // = 8 + 32 + 40 + 40 + 16 + 8 + 8 + 1 + 16 + 16 + 8 = 193 bytes
  const b = unhex(outputHex, 193);
  let p = 0;
  const chainId = Number(readU64(b, p)); p += 8;
  const genesisHash = hex(b.subarray(p, p + 32)); p += 32;
  const adminBytes = b.subarray(p, p + 40); p += 40;
  const pendingAdminBytes = b.subarray(p, p + 40); p += 40;
  const poolCap = readU128(b, p); p += 16;
  const cliffMs = readU64(b, p); p += 8;
  const termMs = readU64(b, p); p += 8;
  const revocable = b[p] !== 0; p += 1;
  const totalAllocated = readU128(b, p); p += 16;
  const totalClaimed = readU128(b, p); p += 16;
  const grantCount = Number(readU64(b, p)); p += 8;
  requireValid(p === 193);

  if (poolAddr) {
    requireValid(verifyTag40(adminBytes, chainId, poolAddr));
    requireValid(verifyTag40(pendingAdminBytes, chainId, poolAddr));
  }

  const adminTag40Hex = hex(adminBytes);
  const adminRaw = hex(adminBytes.subarray(0, 32));
  const adminTag40 = encodeTag40Base36(adminBytes);
  const pendingAdminTag40Hex = hex(pendingAdminBytes);
  const pendingAdminRaw = hex(pendingAdminBytes.subarray(0, 32));
  const pendingAdminTag40 = encodeTag40Base36(pendingAdminBytes);

  return {
    chainId,
    genesisHash,
    admin: adminTag40,
    adminTag40,
    adminTag40Hex,
    adminRaw,
    pendingAdmin: pendingAdminTag40,
    pendingAdminTag40,
    pendingAdminTag40Hex,
    pendingAdminRaw,
    poolCap,
    cliffMs,
    termMs,
    revocable,
    totalAllocated,
    totalClaimed,
    unallocated: poolCap > totalAllocated ? poolCap - totalAllocated : 0n,
    grantCount,
  };
}

export function encodeListGrants(offset, limit = 50) {
  return hex(concatBytes(unhex(SEL_LIST_GRANTS, 4), u64le(offset), u64le(limit)));
}

export function decodeListGrants(outputHex, chainId = null, poolAddr = null) {
  const clean = typeof outputHex === 'string' && (outputHex.startsWith('0x') || outputHex.startsWith('0X'))
    ? outputHex.slice(2)
    : outputHex;
  requireValid(typeof clean === 'string' && clean.length >= 28 && clean.length % 2 === 0 && /^[a-f0-9]+$/i.test(clean));
  const raw = Uint8Array.from(clean.toLowerCase().match(/../g), s => parseInt(s, 16));
  const len = raw[0] | (raw[1] << 8);
  requireValid(raw.length === 2 + len && len >= 12);
  const data = raw.subarray(2);
  const total = Number(readU64(data, 0));
  const count = readU32(data, 8);
  let pos = 12;
  const grants = [];
  for (let i = 0; i < count; i++) {
    requireValid(pos + 139 <= data.length);
    const id = Number(readU64(data, pos)); pos += 8;
    const idKind = data[pos]; pos += 1;
    const beneficiaryRaw = data.subarray(pos, pos + 32);
    const beneficiaryId = hex(beneficiaryRaw); pos += 32;
    const allocation = readU128(data, pos); pos += 16;
    const claimed = readU128(data, pos); pos += 16;
    const vestedNow = readU128(data, pos); pos += 16;
    const claimableNow = readU128(data, pos); pos += 16;
    const startMs = Number(readU64(data, pos)); pos += 8;
    const removedAtMs = Number(readU64(data, pos)); pos += 8;
    const frozenVested = readU128(data, pos); pos += 16;
    const removed = data[pos] !== 0; pos += 1;
    const labelLen = data[pos]; pos += 1;
    requireValid(pos + labelLen <= data.length);
    const label = utf8Dec.decode(data.subarray(pos, pos + labelLen));
    pos += labelLen;

    let beneficiaryTag40 = null;
    let beneficiaryDisplay = beneficiaryId;
    if (idKind === 1 && chainId != null && poolAddr) {
      beneficiaryTag40 = formatTag40(beneficiaryRaw, chainId, poolAddr);
      beneficiaryDisplay = beneficiaryTag40;
    } else if (idKind === 0) {
      beneficiaryDisplay = encodeFort1FromHex(beneficiaryId);
    }

    grants.push({
      id,
      idKind,
      beneficiaryId,
      beneficiaryTag40,
      beneficiaryDisplay,
      allocation,
      claimed,
      vestedNow,
      claimableNow,
      startMs,
      removedAtMs,
      frozenVested,
      removed,
      label,
    });
  }
  requireValid(pos === data.length);
  return { total, grants };
}

export function computeGrantVested(grant, cliffMs, termMs, nowMs) {
  if (grant.removed) return grant.frozenVested;
  const start = BigInt(grant.startMs);
  const now = BigInt(nowMs);
  if (now <= start) return 0n;
  const elapsed = now - start;
  const cliff = BigInt(cliffMs);
  const term = BigInt(termMs);
  if (cliff > 0n && elapsed < cliff) return 0n;
  if (elapsed >= term) return grant.allocation;
  return (grant.allocation * elapsed) / term;
}

function resolveVerifiedTag40Bytes(tag40Input, chainId = null, poolAddr = null) {
  let bytes;
  if (tag40Input instanceof Uint8Array) {
    requireValid(tag40Input.length === 40);
    bytes = tag40Input;
  } else if (typeof tag40Input === 'string') {
    const trimmed = tag40Input.trim();
    if (trimmed.startsWith('ft1') || trimmed.startsWith('FT1')) {
      bytes = decodeTag40Base36Unchecked(trimmed);
    } else {
      bytes = unhex(trimmed, 40);
    }
  } else {
    requireValid(false);
  }
  let nonzeroRaw = 0;
  for (let i = 0; i < 32; i++) nonzeroRaw |= bytes[i];
  requireValid(nonzeroRaw !== 0);
  if (chainId != null && poolAddr) {
    requireValid(verifyTag40NonZero(bytes, chainId, poolAddr));
  }
  return bytes;
}

export function encodeTransferAdmin(newAdminTag40, chainId = null, poolAddr = null) {
  const tagBytes = resolveVerifiedTag40Bytes(newAdminTag40, chainId, poolAddr);
  return concatBytes(unhex(SEL_TRANSFER_ADMIN, 4), tagBytes);
}

export function encodeAddByAddress(beneficiaryAddr, allocationWei, label = '') {
  const addrHex = typeof beneficiaryAddr === 'string' && /^fort1/i.test(beneficiaryAddr.trim())
    ? decodeFort1Hex(beneficiaryAddr)
    : beneficiaryAddr;
  const addrBytes = addrHex instanceof Uint8Array ? addrHex : unhex(addrHex, 32);
  let nonzero = 0;
  for (let i = 0; i < 32; i++) nonzero |= addrBytes[i];
  requireValid(nonzero !== 0);
  const lblBytes = utf8Enc.encode(String(label ?? '').trim());
  requireValid(lblBytes.length <= MAX_LABEL_BYTES);
  requireValid(BigInt(allocationWei) >= MIN_RELEASE_DUST);
  return concatBytes(
    unhex(SEL_ADD_BY_ADDRESS, 4),
    addrBytes,
    u128le(allocationWei),
    u16le(lblBytes.length),
    lblBytes
  );
}

export function encodeAddByTag(beneficiaryTag40, allocationWei, label = '', chainId = null, poolAddr = null) {
  const tagBytes = resolveVerifiedTag40Bytes(beneficiaryTag40, chainId, poolAddr);
  const lblBytes = utf8Enc.encode(String(label ?? '').trim());
  requireValid(lblBytes.length <= MAX_LABEL_BYTES);
  requireValid(BigInt(allocationWei) >= MIN_RELEASE_DUST);
  return concatBytes(
    unhex(SEL_ADD_BY_TAG, 4),
    tagBytes,
    u128le(allocationWei),
    u16le(lblBytes.length),
    lblBytes
  );
}

export function encodeAddBeneficiary(idKind, beneficiaryIdOrTag40, allocationWei, label = '', chainId = null, poolAddr = null) {
  requireValid(idKind === 0 || idKind === 1);
  if (idKind === 0) return encodeAddByAddress(beneficiaryIdOrTag40, allocationWei, label);
  return encodeAddByTag(beneficiaryIdOrTag40, allocationWei, label, chainId, poolAddr);
}

export function encodeAddBeneficiariesBatch(rows, chainId = null, poolAddr = null) {
  requireValid(Array.isArray(rows) && rows.length > 0 && rows.length <= MAX_BATCH_ROWS);
  const parts = [];
  for (const r of rows) {
    requireValid(r.idKind === 0 || r.idKind === 1);
    const lblBytes = utf8Enc.encode(String(r.label ?? '').trim());
    requireValid(lblBytes.length <= MAX_LABEL_BYTES);
    requireValid(BigInt(r.allocation) >= MIN_RELEASE_DUST);
    if (r.idKind === 0) {
      const addrBytes = r.beneficiaryId instanceof Uint8Array
        ? r.beneficiaryId
        : unhex(r.beneficiaryId, 32);
      parts.push(
        new Uint8Array([0]),
        addrBytes,
        u128le(r.allocation),
        new Uint8Array([lblBytes.length]),
        lblBytes
      );
    } else {
      const tagBytes = resolveVerifiedTag40Bytes(
        r.tag40Bytes ?? r.tag40 ?? r.tag40Hex,
        chainId,
        poolAddr
      );
      parts.push(
        new Uint8Array([1]),
        tagBytes,
        u128le(r.allocation),
        new Uint8Array([lblBytes.length]),
        lblBytes
      );
    }
  }
  const packed = concatBytes(...parts);
  return concatBytes(unhex(SEL_ADD_BATCH, 4), encodeFip4Bytes(packed));
}

export function encodeRemoveBeneficiary(grantId) {
  return concatBytes(unhex(SEL_REMOVE_BENEFICIARY, 4), u64le(grantId));
}

/**
 * Builds canonical `fort_signMessage` UTF-8 string matching `GrexieVestingPool.for::_verifyAndBind`:
 * `"fort:pool:bind:v1:" + hex(sha3_256("fort:pool:bind:v1:" || u64le(chainId) || genesisHash || poolAddr || bytes32(callerTag) || beneficiaryAddr))`.
 * Honeypot prepends `"fort:msg:v1:"` before ML-DSA-65 signing, matching the contract verbatim.
 */
export function buildPoolBindMessage(chainId, genesisHashHex, poolAddrHex, callerTag, beneficiaryAddrHex) {
  let callerRawBytes;
  if (callerTag instanceof Uint8Array) {
    requireValid(callerTag.length === 32 || callerTag.length === 40);
    callerRawBytes = callerTag.subarray(0, 32);
  } else if (typeof callerTag === 'string') {
    const t = callerTag.trim();
    if (t.startsWith('ft1') || t.startsWith('FT1')) {
      callerRawBytes = decodeTag40Base36Unchecked(t).subarray(0, 32);
    } else {
      const clean = t.replace(/^0x/i, '');
      callerRawBytes = clean.length === 80 ? unhex(clean, 40).subarray(0, 32) : unhex(clean, 32);
    }
  } else {
    requireValid(false);
  }
  const pre = concatBytes(
    utf8Enc.encode('fort:pool:bind:v1:'),
    u64le(chainId),
    unhex(genesisHashHex, 32),
    unhex(poolAddrHex, 32),
    callerRawBytes,
    unhex(beneficiaryAddrHex, 32)
  );
  return 'fort:pool:bind:v1:' + hex(sha3_256(pre));
}

export function encodeClaimVested(grantId, amountWei, memo = 'fip101:pool:claim') {
  const prefix = concatBytes(
    unhex(SEL_CLAIM_VESTED, 4),
    u64le(grantId),
    u128le(amountWei),
    u16le(SEALED_ENVELOPE_BYTES)
  );
  const byteOffset = prefix.length; // 4 + 8 + 16 + 2 = 30
  const data = concatBytes(prefix, new Uint8Array(SEALED_ENVELOPE_BYTES));
  return {
    data,
    payoutSlots: [
      {
        byte_offset: byteOffset,
        encoding: 'fip115_sealed',
        amount_base_units: BigInt(amountWei).toString(),
        memo,
      },
    ],
  };
}

export function encodeBindAndClaimVested(grantId, pkHex, sigHex, amountWei, memo = 'fip101:pool:claim') {
  const pk = unhex(pkHex, 1952);
  const sig = unhex(sigHex, 3309);
  const prefix = concatBytes(
    unhex(SEL_BIND_AND_CLAIM, 4),
    u64le(grantId),
    encodeFip4Bytes(pk),
    encodeFip4Bytes(sig),
    u128le(amountWei),
    u16le(SEALED_ENVELOPE_BYTES)
  );
  const byteOffset = prefix.length;
  const data = concatBytes(prefix, new Uint8Array(SEALED_ENVELOPE_BYTES));
  return {
    data,
    payoutSlots: [
      {
        byte_offset: byteOffset,
        encoding: 'fip115_sealed',
        amount_base_units: BigInt(amountWei).toString(),
        memo,
      },
    ],
  };
}

// ============================================================================
// 1-Click Honeypot tag40 Deep-Link Request Generator
// ============================================================================
/**
 * Generates `https://honeypot.grexie.com/?action=request-tag40&contract=<poolAddr>&chain=<chainId>&label=<PoolName>[&webhook=...&state=...]`
 * so Grexie Treasury can send advisors/investors a 1-click link to collect their pool-bound `ft1...` `tag40`.
 */
export function buildTag40RequestLink({ contract, chainId, label, webhook = '', state = '' }) {
  if (typeof contract !== 'string' || !decodeFort1Hex(contract)) {
    return { error: 'Invalid pool contract address.' };
  }
  const cid = Number(chainId);
  if (!Number.isSafeInteger(cid) || cid <= 0) {
    return { error: 'Invalid chain ID.' };
  }
  const cleanLabel = String(label ?? '').trim();
  if (!cleanLabel) {
    return { error: 'Pool label is required.' };
  }

  const url = new URL(HONEYPOT_ORIGIN + '/');
  url.searchParams.set('action', 'request-tag40');
  url.searchParams.set('contract', contract.trim().toLowerCase());
  url.searchParams.set('chain', String(cid));
  url.searchParams.set('label', cleanLabel);

  const cleanWebhook = String(webhook ?? '').trim();
  if (cleanWebhook) {
    let parsed;
    try {
      parsed = new URL(cleanWebhook);
    } catch {
      return { error: 'Webhook must be a valid https:// URL.' };
    }
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      return { error: 'Webhook must use https:// with no embedded credentials.' };
    }
    url.searchParams.set('webhook', parsed.toString());
  }

  const cleanState = String(state ?? '').trim();
  if (cleanState) {
    if (cleanState.length > 256) {
      return { error: 'Reference / state must be 256 characters or fewer.' };
    }
    url.searchParams.set('state', cleanState);
  }

  return { url: url.toString() };
}

// ============================================================================
// Beneficiary Identifier & Amount Parsing (Single Form + Google Sheets TSV/CSV)
// ============================================================================
export function parseBeneficiaryIdentifier(raw, chainId, poolAddr) {
  const s = String(raw ?? '').trim();
  if (!s) return { error: 'Missing ft1… tag40 or fort1… address.' };

  if (s.startsWith('ft1') || s.startsWith('FT1') || /^ft1/i.test(s)) {
    let bytes;
    try {
      bytes = decodeTag40Base36Unchecked(s);
    } catch (err) {
      return { error: err?.message || 'Invalid ft1… Base36 tag40 encoding.' };
    }
    let nonzeroRaw = 0;
    for (let i = 0; i < 32; i++) nonzeroRaw |= bytes[i];
    if (nonzeroRaw === 0) {
      return { error: 'Zero tag40 sentinel is not allowed as a beneficiary.' };
    }
    if (chainId == null || !poolAddr) {
      return { error: 'Pool context missing for tag40 checksum verification.' };
    }
    if (!verifyTag40NonZero(bytes, chainId, poolAddr)) {
      const other = KNOWN_TAG40_CONTEXTS.find(c => verifyTag40NonZero(bytes, c.chainId, c.address));
      if (other) {
        return {
          error: `Wrong pool or chain: this ft1… tag40 belongs to ${other.label}, not ${describeTag40Target(chainId, poolAddr)}.`,
        };
      }
      return {
        error: `Invalid tag40 checksum for ${describeTag40Target(chainId, poolAddr)} (wrong pool, wrong chain, or typo).`,
      };
    }
    const canonical = encodeTag40Base36(bytes);
    return {
      idKind: 1,
      beneficiaryId: hex(bytes.subarray(0, 32)),
      tag40Bytes: bytes,
      tag40Hex: hex(bytes),
      tag40: canonical,
      display: canonical,
    };
  }

  const fortHex = decodeFort1Hex(s);
  if (fortHex) {
    if (/^0+$/.test(fortHex)) return { error: 'fort1 address cannot be all zeros.' };
    return {
      idKind: 0,
      beneficiaryId: fortHex,
      tag40Bytes: null,
      tag40Hex: null,
      tag40: null,
      display: s.toLowerCase(),
    };
  }

  const cleanHex = s.startsWith('0x') || s.startsWith('0X') ? s.slice(2) : s;
  if (/^[a-f0-9]{64}$/i.test(cleanHex)) {
    return {
      error: 'Unchecksummed 64-hex tag32 is rejected in v0.9.4. Paste a pool-bound 65-char ft1… Base36 tag40 (or fort1… address).',
    };
  }

  return { error: 'Expected 65-char ft1… Base36 tag40 (bound to this pool) or valid fort1… Bech32m wallet address.' };
}

export function parseFortAmount(raw) {
  const s = String(raw ?? '').trim().replaceAll(',', '').replace(/\s*FORT$/i, '');
  if (!/^\d+(?:\.\d{1,18})?$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  return BigInt(whole) * UNIT + BigInt(frac.padEnd(18, '0'));
}

export function parsePoolShareOrAmount(raw, poolCapWei) {
  const s = String(raw ?? '').trim();
  if (!s) return { error: 'Missing FORT amount or % share.' };
  if (s.endsWith('%')) {
    const pctStr = s.slice(0, -1).trim().replaceAll(',', '');
    if (!/^\d+(?:\.\d{1,6})?$/.test(pctStr)) {
      return { error: 'Invalid percentage "' + s + '".' };
    }
    const [whole, frac = ''] = pctStr.split('.');
    const scaled = BigInt(whole) * 1_000_000n + BigInt(frac.padEnd(6, '0')); // 100% = 100_000_000
    if (scaled <= 0n || scaled > 100_000_000n) {
      return { error: 'Percentage must be between 0% and 100%.' };
    }
    const wei = (BigInt(poolCapWei) * scaled) / 100_000_000n;
    if (wei < MIN_RELEASE_DUST) return { error: 'Amount is below minimum floor (0.000001 FORT).' };
    return { allocation: wei };
  }
  const wei = parseFortAmount(s);
  if (wei === null || wei < MIN_RELEASE_DUST) {
    return { error: 'Invalid FORT amount "' + s + '" (min 0.000001 FORT).' };
  }
  if (wei > BigInt(poolCapWei)) {
    return { error: 'Amount exceeds pool cap.' };
  }
  return { allocation: wei };
}

function splitDelimitedLine(line, delimiter) {
  const cols = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      cols.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

/**
 * Parses Google Sheets TSV or CSV paste into validated `addBeneficiariesBatch` rows.
 * Accepts lines of: `ft1_tag40_or_fort1 <TAB|,> amount_or_% [<TAB|,> optional_label]`.
 * Strictly verifies every `ft1...` `tag40` against `(chainId, poolAddr)` BEFORE signing.
 */
export function parseSpreadsheetRows(text, poolCapWei, chainId, poolAddr) {
  const lines = String(text ?? '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l.length > 0 && !l.startsWith('#'));
  const rows = [];
  const errors = [];
  let totalAllocation = 0n;
  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    const delim = line.includes('\t') ? '\t' : ',';
    const cols = splitDelimitedLine(line, delim);
    if (
      idx === 0 &&
      cols.length >= 2 &&
      /^(tag|tag40|tag32|ft1|wallet|address|beneficiary|advisor|investor)/i.test(cols[0]) &&
      /^(amount|fort|share|allocation|pct|percent)/i.test(cols[1])
    ) {
      continue;
    }
    if (cols.length < 2) {
      errors.push({ line: idx + 1, message: 'Expected at least 2 columns: ft1… tag40 (or fort1…) and amount/share.' });
      continue;
    }
    const idRes = parseBeneficiaryIdentifier(cols[0], chainId, poolAddr);
    if (idRes.error) {
      errors.push({ line: idx + 1, message: idRes.error });
      continue;
    }
    const amtRes = parsePoolShareOrAmount(cols[1], poolCapWei);
    if (amtRes.error) {
      errors.push({ line: idx + 1, message: amtRes.error });
      continue;
    }
    const label = (cols[2] ?? '').trim();
    if (utf8Enc.encode(label).length > MAX_LABEL_BYTES) {
      errors.push({ line: idx + 1, message: 'Label exceeds 64 UTF-8 bytes.' });
      continue;
    }
    rows.push({
      line: idx + 1,
      idKind: idRes.idKind,
      beneficiaryId: idRes.beneficiaryId,
      tag40Bytes: idRes.tag40Bytes,
      tag40Hex: idRes.tag40Hex,
      tag40: idRes.tag40,
      display: idRes.display,
      allocation: amtRes.allocation,
      label,
    });
    totalAllocation += amtRes.allocation;
  }
  return { rows, errors, totalAllocation };
}

function formatFortPlain(wei) {
  const frac = (wei % UNIT).toString().padStart(18, '0').replace(/0+$/, '');
  return (wei / UNIT).toString() + (frac ? '.' + frac : '');
}

function csvCell(val) {
  const s = String(val ?? '');
  return /[",\r\n]/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;
}

export function formatGrantsExport(grants, poolInfo, poolName, format = 'tsv', chainId = null, poolAddr = null) {
  const sep = format === 'csv' ? ',' : '\t';
  const esc = format === 'csv' ? csvCell : v => String(v ?? '').replace(/[\t\r\n]+/g, ' ');
  const resolvedChain = chainId ?? poolInfo?.chainId;
  const headers = [
    'Grant ID',
    'Pool',
    'ID Type',
    'Beneficiary ID',
    'Label',
    'Allocation (FORT)',
    'Pool Share (%)',
    'Added (UTC)',
    'Vested (FORT)',
    'Claimed (FORT)',
    'Claimable (FORT)',
    'Status',
    'Removed (UTC)',
  ];
  const lines = [headers.map(esc).join(sep)];
  for (const g of grants) {
    const pct = poolInfo.poolCap > 0n
      ? (Number((g.allocation * 1000000n) / poolInfo.poolCap) / 10000).toFixed(4).replace(/\.?0+$/, '') + '%'
      : '0%';
    let formattedId;
    if (g.idKind === 1) {
      formattedId = g.beneficiaryTag40
        || (resolvedChain != null && poolAddr ? formatTag40(g.beneficiaryId, resolvedChain, poolAddr) : g.beneficiaryId);
    } else {
      formattedId = encodeFort1FromHex(g.beneficiaryId);
    }
    lines.push([
      g.id,
      poolName,
      g.idKind === 1 ? 'tag40' : 'fort1',
      formattedId,
      g.label,
      formatFortPlain(g.allocation),
      pct,
      g.startMs ? new Date(g.startMs).toISOString() : '',
      formatFortPlain(g.vestedNow),
      formatFortPlain(g.claimed),
      formatFortPlain(g.claimableNow),
      g.removed ? 'Removed (Vested Protected)' : (g.claimed >= g.allocation ? 'Fully Claimed' : 'Active'),
      g.removedAtMs ? new Date(g.removedAtMs).toISOString() : '',
    ].map(esc).join(sep));
  }
  return lines.join('\n');
}

// ============================================================================
// Verified Live RPC Hydration for Advisory & Investor Pools
// ============================================================================
export async function fetchGrexiePoolSnapshot(pin, poolSpec, fetcher, expectedHead = null) {
  if (!pin || !poolSpec?.address) return null;
  const checkHead = res => {
    if (!expectedHead || !res) return;
    if (res.height !== undefined) {
      requireValid(res.height === expectedHead.height);
    }
    if (res.state_root !== undefined) {
      const sr = typeof res.state_root === 'string'
        ? res.state_root.replace(/^0x/i, '').toLowerCase()
        : hex(res.state_root);
      requireValid(sr === expectedHead.stateRoot);
    }
  };
  const infoRes = await fetcher('call', { to: poolSpec.address, data_hex: SEL_POOL_INFO });
  checkHead(infoRes);
  const info = decodePoolInfo(infoRes.output_hex, poolSpec.address);
  requireValid(info.chainId === pin.chainId);
  requireValid(info.poolCap === poolSpec.cap);
  requireValid(info.revocable === poolSpec.revocable);

  // Fetch all grants via paginated listGrants(offset, 50) calls (1 RPC per 50 grants).
  const grants = [];
  for (let offset = 0; offset < info.grantCount; offset += MAX_BATCH_ROWS) {
    const pageRes = await fetcher('call', {
      to: poolSpec.address,
      data_hex: encodeListGrants(offset, MAX_BATCH_ROWS),
    });
    checkHead(pageRes);
    const page = decodeListGrants(pageRes.output_hex, pin.chainId, poolSpec.address);
    requireValid(page.total === info.grantCount);
    grants.push(...page.grants);
    if (page.grants.length < MAX_BATCH_ROWS) break;
  }
  return { spec: poolSpec, info, grants };
}

export async function fetchBoundTag(poolAddr, beneficiaryAddrHex, fetcher, expectedHead = null, chainId = null) {
  const res = await fetcher('call', {
    to: poolAddr,
    data_hex: SEL_BOUND_TAG_OF + beneficiaryAddrHex,
  });
  if (expectedHead && res?.height !== undefined) {
    requireValid(res.height === expectedHead.height);
  }
  const bytes = unhex(res.output_hex, 40);
  let nonzeroRaw = 0;
  for (let i = 0; i < 32; i++) nonzeroRaw |= bytes[i];
  if (nonzeroRaw === 0) {
    // Reject malformed zero ([0; 32] || nonzero checksum)
    let nonzeroCk = 0;
    for (let i = 32; i < 40; i++) nonzeroCk |= bytes[i];
    requireValid(nonzeroCk === 0);
    return null;
  }
  if (chainId != null) {
    requireValid(verifyTag40NonZero(bytes, chainId, poolAddr));
  }
  return {
    raw: hex(bytes.subarray(0, 32)),
    tag40Hex: hex(bytes),
    tag40: encodeTag40Base36(bytes),
  };
}
