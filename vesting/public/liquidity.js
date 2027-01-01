// Pure-JS zero-dependency FIP-119 Genesis Liquidity Pool (FortitudeLiquidityPool) ABI codec,
// strict 4-field public disclosure & commit-pinned GitHub rationale validator, offline SHA3-256
// pre-sign verifier, and verified live RPC hydration helpers.
//
// Zero hardcoded trading venue names; zero third-origin network fetches (100% CSP 'self' compliant).
import {
  UNIT,
  LIQUIDITY_POOL_CAP,
  MAINNET_LIQUIDITY_POOL,
  MARANAIA_LIQUIDITY_POOL,
  GREXIE_POOLS_MAINNET,
  GREXIE_POOLS_MARANAIA,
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
  verifyTag40,
  verifyTag40NonZero,
  encodeTag40Base36,
  decodeTag40Base36Unchecked,
  formatTag40,
} from './chain.js';
import {
  concatBytes,
  u16le,
  u64le,
  u128le,
  encodeFip4Bytes,
  encodeFip4String,
  parseFortAmount,
  SEALED_ENVELOPE_BYTES,
} from './pools.js';

const utf8Enc = new TextEncoder();
const utf8Dec = new TextDecoder();

// Exact FIP-4 selectors from contracts/FortitudeLiquidityPool.abi.json (IFortitudeLiquidityPool = 0x6f8e3f01)
export const SEL_LP_POOL_INFO = '7d02e6c7';               // poolInfo() -> 184B
export const SEL_LP_AVAILABLE_FORT = 'c44e2b2b';          // availableFort() -> uint128 (16B)
export const SEL_LP_LIST_ISSUANCES = 'e2362df8';          // listIssuances(u64,u64) -> bytes
export const SEL_LP_GET_ISSUANCE = '27b973af';            // getIssuance(u64) -> 107B
export const SEL_LP_GET_ISSUANCE_DISCLOSURE = '24e05630'; // getIssuanceDisclosure(u64) -> (string,string,string,string,bytes32)
export const SEL_LP_ISSUE_AND_WITHDRAW = '8b241973';      // issueAndWithdraw(u8,string,string,string,string,bytes32,uint128,bytes) -> u64
export const SEL_LP_ISSUE_TO_RECIPIENT = '6979ddc2';      // issueToRecipient(u8,string,u8,bytes32,string,string,string,bytes32,uint128) -> u64
export const SEL_LP_CANCEL_UNCLAIMED = '58cbdae1';        // cancelUnclaimedIssuance(u64) -> uint128
export const SEL_LP_CLAIM_ISSUANCE = '534ac463';          // claimIssuance(u64,uint128,bytes) -> uint128
export const SEL_LP_BIND_AND_CLAIM = '22559b08';          // bindAndClaimIssuance(u64,bytes,bytes,uint128,bytes) -> uint128
export const SEL_LP_RETURN_FORT = '1dc7b8a2';             // returnFort(u64) -> uint128
export const SEL_LP_BOUND_TAG_OF = '527b66f8';            // boundTagOf(address) -> tag40 (40B)

export const IFORTITUDE_LIQUIDITY_POOL_ID = '0x6f8e3f01';
export const MAX_ISSUANCES_PER_PAGE = 25;
export const MAX_VENUE_BYTES = 64;
export const MAX_RECIPIENT_NAME_BYTES = 128;
export const MAX_REASON_BYTES = 512;
export const MIN_RATIONALE_URL_BYTES = 70;
export const MAX_RATIONALE_URL_BYTES = 512;

export const DEST_ADDRESS = 0;
export const DEST_TAG = 1;
export const DEST_DIRECT_ISSUER = 2;

export const LIQUIDITY_KINDS = Object.freeze({
  1: 'Market-Maker Loan',
  2: 'CEX Liquidity',
  3: 'DEX Liquidity',
  4: 'Bridge / Other Liquidity',
});

export const DEST_KIND_LABELS = Object.freeze({
  [DEST_ADDRESS]: 'Recipient Address (fort1)',
  [DEST_TAG]: 'Recipient Tag (tag40)',
  [DEST_DIRECT_ISSUER]: 'Direct Issuer Withdrawal',
});

const KNOWN_LP_TAG40_CONTEXTS = [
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

function readU16(bytes, off) {
  return bytes[off] | (bytes[off + 1] << 8);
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

function isIdentByte(c) {
  return (
    (c >= 48 && c <= 57) ||
    (c >= 65 && c <= 90) ||
    (c >= 97 && c <= 122) ||
    c === 45 ||
    c === 46 ||
    c === 95
  );
}

function isDotSegment(bytes, start, len) {
  if (len === 1 && bytes[start] === 46) return true;
  if (len === 2 && bytes[start] === 46 && bytes[start + 1] === 46) return true;
  return false;
}

// ============================================================================
// Strict FIP-119 4-Field Public Disclosure & GitHub Rationale Validators
// Matches FortitudeLiquidityPool.for::_validateDisclosure & _validateGithubBlobUrl byte-for-byte.
// ============================================================================
export function validateGithubBlobUrl(url) {
  if (typeof url !== 'string') {
    return { ok: false, error: 'Rationale URL must be a string.' };
  }
  const u = utf8Enc.encode(url);
  const len = u.length;
  if (len < MIN_RATIONALE_URL_BYTES || len > MAX_RATIONALE_URL_BYTES) {
    return {
      ok: false,
      error: 'Rationale URL must match https://github.com/<owner>/<repo>/blob/<40-lower-hex>/<path> (70–512 bytes).',
    };
  }
  for (let i = 0; i < len; i++) {
    const c = u[i];
    if (c < 33 || c > 126 || c === 63 || c === 35 || c === 92) {
      return {
        ok: false,
        error: 'Rationale URL must contain printable non-whitespace ASCII only (no spaces, ?, #, or \\).',
      };
    }
  }
  const prefix = 'https://github.com/';
  if (!url.startsWith(prefix)) {
    return { ok: false, error: 'Rationale URL must start with https://github.com/.' };
  }

  // Parse <owner>
  const ownerStart = 19;
  let slash1 = ownerStart;
  while (slash1 < len && u[slash1] !== 47) {
    if (!isIdentByte(u[slash1])) {
      return { ok: false, error: 'Invalid character in GitHub repository owner.' };
    }
    slash1++;
  }
  if (slash1 >= len) {
    return { ok: false, error: 'Rationale URL is missing /<repo>/blob/<40-lower-hex>/<path>.' };
  }
  const ownerLen = slash1 - ownerStart;
  if (ownerLen < 1 || ownerLen > 39 || isDotSegment(u, ownerStart, ownerLen)) {
    return { ok: false, error: 'Invalid GitHub owner segment (1–39 chars, non-dot).' };
  }

  // Parse <repo>
  const repoStart = slash1 + 1;
  let slash2 = repoStart;
  while (slash2 < len && u[slash2] !== 47) {
    if (!isIdentByte(u[slash2])) {
      return { ok: false, error: 'Invalid character in GitHub repository name.' };
    }
    slash2++;
  }
  if (slash2 >= len) {
    return { ok: false, error: 'Rationale URL is missing /blob/<40-lower-hex>/<path>.' };
  }
  const repoLen = slash2 - repoStart;
  if (repoLen < 1 || repoLen > 100 || isDotSegment(u, repoStart, repoLen)) {
    return { ok: false, error: 'Invalid GitHub repository segment (1–100 chars, non-dot).' };
  }

  // Exact "/blob/" + 40 lowercase hex + "/" + at least 1 path char
  if (slash2 + 47 >= len) {
    return { ok: false, error: 'Rationale URL must include /blob/<40-lower-hex>/<path>.' };
  }
  if (
    u[slash2] !== 47 ||
    u[slash2 + 1] !== 98 ||
    u[slash2 + 2] !== 108 ||
    u[slash2 + 3] !== 111 ||
    u[slash2 + 4] !== 98 ||
    u[slash2 + 5] !== 47
  ) {
    return { ok: false, error: 'Rationale URL must use a GitHub /blob/<commit>/ path (mutable refs or /tree/ are rejected).' };
  }

  const shaStart = slash2 + 6;
  for (let k = 0; k < 40; k++) {
    const h = u[shaStart + k];
    if (!((h >= 48 && h <= 57) || (h >= 97 && h <= 102))) {
      return {
        ok: false,
        error: 'Rationale URL must pin an exact 40-character lowercase hexadecimal Git commit SHA (branch names like main are rejected).',
      };
    }
  }
  if (u[shaStart + 40] !== 47) {
    return { ok: false, error: 'Rationale URL commit SHA must be exactly 40 lowercase hex characters followed by /<path>.' };
  }

  // Validate <path>: non-empty, no trailing slash, no empty `//`, no `.` or `..` segments
  const pathStart = shaStart + 41;
  if (pathStart >= len || u[len - 1] === 47) {
    return { ok: false, error: 'Rationale URL path must be non-empty with no trailing slash.' };
  }
  let segStart = pathStart;
  for (let j = pathStart; j <= len; j++) {
    if (j === len || u[j] === 47) {
      const segLen = j - segStart;
      if (segLen < 1 || isDotSegment(u, segStart, segLen)) {
        return { ok: false, error: 'Rationale URL path must not contain empty // or dot (. / ..) segments.' };
      }
      segStart = j + 1;
    }
  }

  return {
    ok: true,
    owner: url.slice(ownerStart, slash1),
    repo: url.slice(repoStart, slash2),
    commitSha: url.slice(shaStart, shaStart + 40),
    path: url.slice(pathStart),
  };
}

export function normalizeRationaleHashHex(raw) {
  if (typeof raw !== 'string') return null;
  const clean = raw.trim().replace(/^0x/i, '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(clean) || /^0+$/.test(clean)) return null;
  return clean;
}

export function computeRationaleHashHex(docInput) {
  const bytes = docInput instanceof Uint8Array ? docInput : utf8Enc.encode(String(docInput ?? ''));
  return hex(sha3_256(bytes));
}

export function verifyRationaleDocumentHash(docInput, expectedHashHex) {
  const expected = normalizeRationaleHashHex(expectedHashHex);
  if (!expected) {
    return { ok: false, expected: null, actual: null, error: 'Expected rationaleHash must be a non-zero 64-hex SHA3-256 digest.' };
  }
  const actual = computeRationaleHashHex(docInput);
  if (actual !== expected) {
    return {
      ok: false,
      expected,
      actual,
      error: `SHA3-256 mismatch: document hashes to 0x${actual}, expected 0x${expected}.`,
    };
  }
  return { ok: true, expected, actual };
}

export function validateLiquidityDisclosure({
  kind,
  venue = '',
  recipientName = '',
  reason = '',
  rationaleUrl = '',
  rationaleHash = '',
  amountWei,
  availableFortWei = null,
}) {
  const k = Number(kind);
  if (!Number.isInteger(k) || k < 1 || k > 4) {
    return { ok: false, field: 'kind', error: 'Select a valid liquidity kind (1–4).' };
  }

  // Optional venue: 0..=64 UTF-8 bytes, no ASCII control chars (< 0x20 or 0x7f)
  const venueStr = String(venue ?? '');
  const vb = utf8Enc.encode(venueStr);
  if (vb.length > MAX_VENUE_BYTES) {
    return { ok: false, field: 'venue', error: `Venue / desk label must be ${MAX_VENUE_BYTES} UTF-8 bytes or fewer.` };
  }
  for (let i = 0; i < vb.length; i++) {
    if (vb[i] < 32 || vb[i] === 127) {
      return { ok: false, field: 'venue', error: 'Venue / desk label cannot contain control characters.' };
    }
  }

  // Field 1: recipientName (1..=128 bytes, non-empty, non-whitespace-only, no control chars)
  const nameStr = String(recipientName ?? '');
  const nb = utf8Enc.encode(nameStr);
  if (nb.length < 1 || nb.length > MAX_RECIPIENT_NAME_BYTES) {
    return { ok: false, field: 'recipientName', error: `Recipient name is required (1–${MAX_RECIPIENT_NAME_BYTES} UTF-8 bytes).` };
  }
  let nameNonWs = false;
  for (let i = 0; i < nb.length; i++) {
    if (nb[i] < 32 || nb[i] === 127) {
      return { ok: false, field: 'recipientName', error: 'Recipient name cannot contain control characters or line breaks.' };
    }
    if (nb[i] !== 32) nameNonWs = true;
  }
  if (!nameNonWs) {
    return { ok: false, field: 'recipientName', error: 'Recipient name cannot be blank whitespace.' };
  }

  // Field 2: reason (1..=512 bytes, non-empty, non-whitespace-only, printable + \t/\n/\r)
  const reasonStr = String(reason ?? '');
  const rsb = utf8Enc.encode(reasonStr);
  if (rsb.length < 1 || rsb.length > MAX_REASON_BYTES) {
    return { ok: false, field: 'reason', error: `Liquidity purpose / reason is required (1–${MAX_REASON_BYTES} UTF-8 bytes).` };
  }
  let reasonNonWs = false;
  for (let i = 0; i < rsb.length; i++) {
    const c = rsb[i];
    if (!((c >= 32 && c !== 127) || c === 9 || c === 10 || c === 13)) {
      return { ok: false, field: 'reason', error: 'Reason cannot contain ASCII control characters.' };
    }
    if (c !== 32 && c !== 9 && c !== 10 && c !== 13) reasonNonWs = true;
  }
  if (!reasonNonWs) {
    return { ok: false, field: 'reason', error: 'Reason cannot be blank whitespace.' };
  }

  // Field 3a: commit-pinned GitHub rationaleUrl
  const urlStr = String(rationaleUrl ?? '').trim();
  const urlRes = validateGithubBlobUrl(urlStr);
  if (!urlRes.ok) {
    return { ok: false, field: 'rationaleUrl', error: urlRes.error };
  }

  // Field 3b: non-zero SHA3-256 rationaleHash
  const hashHex = normalizeRationaleHashHex(rationaleHash);
  if (!hashHex) {
    return { ok: false, field: 'rationaleHash', error: 'Rationale SHA3-256 hash must be a non-zero 64-character hex digest.' };
  }

  // Field 4: amount > 0 && <= availableFort
  let amt;
  try {
    amt = typeof amountWei === 'bigint' ? amountWei : parseFortAmount(amountWei);
  } catch {
    amt = null;
  }
  if (amt === null || amt <= 0n) {
    return { ok: false, field: 'amount', error: 'Enter a strictly positive FORT amount.' };
  }
  if (availableFortWei !== null && availableFortWei !== undefined && amt > BigInt(availableFortWei)) {
    return { ok: false, field: 'amount', error: 'Amount exceeds currently available Liquidity Pool FORT.' };
  }
  if (amt > LIQUIDITY_POOL_CAP && (availableFortWei === null || availableFortWei === undefined)) {
    return { ok: false, field: 'amount', error: 'Amount exceeds 500,000 FORT pool cap.' };
  }

  return {
    ok: true,
    kind: k,
    venue: venueStr,
    recipientName: nameStr,
    reason: reasonStr,
    rationaleUrl: urlStr,
    rationaleHashHex: hashHex,
    amountWei: amt,
    github: urlRes,
  };
}

export function parseLiquidityRecipient(raw, chainId, poolAddr) {
  const s = String(raw ?? '').trim();
  if (!s) return { error: 'Enter recipient ft1… Liquidity Pool tag40 or fort1… wallet address.' };

  if (s.startsWith('ft1') || s.startsWith('FT1') || /^ft1/i.test(s)) {
    let bytes;
    try {
      bytes = decodeTag40Base36Unchecked(s);
    } catch (err) {
      return { error: err?.message || 'Invalid ft1… Base36 tag40 encoding.' };
    }
    let nonzero = 0;
    for (let i = 0; i < 32; i++) nonzero |= bytes[i];
    if (nonzero === 0) return { error: 'Zero tag40 sentinel is not allowed as a recipient.' };
    if (chainId == null || !poolAddr) return { error: 'Liquidity Pool context missing for tag40 checksum verification.' };
    if (!verifyTag40NonZero(bytes, chainId, poolAddr)) {
      const other = KNOWN_LP_TAG40_CONTEXTS.find(c => verifyTag40NonZero(bytes, c.chainId, c.address));
      if (other) {
        return {
          error: `Wrong pool or chain: this ft1… tag40 belongs to ${other.label}, not the Genesis Liquidity Pool on Chain ${chainId}.`,
        };
      }
      return { error: `Invalid tag40 checksum for Genesis Liquidity Pool on Chain ${chainId}.` };
    }
    const canonical = encodeTag40Base36(bytes);
    return {
      destKind: DEST_TAG,
      destIdHex: hex(bytes.subarray(0, 32)),
      tag40: canonical,
      display: canonical,
    };
  }

  const fortHex = decodeFort1Hex(s);
  if (fortHex) {
    if (/^0+$/.test(fortHex)) return { error: 'fort1 address cannot be all zeros.' };
    return {
      destKind: DEST_ADDRESS,
      destIdHex: fortHex,
      tag40: null,
      display: s.toLowerCase(),
    };
  }

  const cleanHex = s.startsWith('0x') || s.startsWith('0X') ? s.slice(2) : s;
  if (/^[a-f0-9]{64}$/i.test(cleanHex)) {
    return {
      error: 'Unchecksummed 64-hex tag32 is rejected. Paste a Liquidity Pool-bound 65-char ft1… tag40 or valid fort1… address.',
    };
  }
  return { error: 'Expected 65-char ft1… tag40 (bound to Genesis Liquidity Pool) or valid fort1… Bech32m address.' };
}

// ============================================================================
// FIP-4 ABI Decoders & Encoders (FortitudeLiquidityPool)
// ============================================================================
export function decodeAvailableFort(outputHex) {
  const b = unhex(outputHex, 16);
  return readU128(b, 0);
}

export function decodeLiquidityPoolInfo(outputHex, poolAddr = null) {
  // (u64 chainId, bytes32 genesisHash, tag40 issuer, uint128 poolCap, uint128 availableFort,
  //  uint128 totalDisbursed, uint128 totalReserved, uint128 totalReturnedFort,
  //  uint128 totalCancelled, u64 issuanceCount)
  // = 8 + 32 + 40 + 6*16 + 8 = 184 bytes
  const b = unhex(outputHex, 184);
  let p = 0;
  const chainId = Number(readU64(b, p)); p += 8;
  const genesisHash = hex(b.subarray(p, p + 32)); p += 32;
  const issuerBytes = b.subarray(p, p + 40); p += 40;
  const poolCap = readU128(b, p); p += 16;
  const availableFort = readU128(b, p); p += 16;
  const totalDisbursed = readU128(b, p); p += 16;
  const totalReserved = readU128(b, p); p += 16;
  const totalReturnedFort = readU128(b, p); p += 16;
  const totalCancelled = readU128(b, p); p += 16;
  const issuanceCount = Number(readU64(b, p)); p += 8;
  requireValid(p === 184);

  if (poolAddr) {
    requireValid(verifyTag40(issuerBytes, chainId, poolAddr));
  }

  const issuerRaw = hex(issuerBytes.subarray(0, 32));
  const issuerTag40 = encodeTag40Base36(issuerBytes);
  const netDeployed = totalDisbursed > totalReturnedFort ? totalDisbursed - totalReturnedFort : 0n;

  return {
    chainId,
    genesisHash,
    issuer: issuerTag40,
    issuerTag40,
    issuerTag40Hex: hex(issuerBytes),
    issuerRaw,
    poolCap,
    availableFort,
    totalDisbursed,
    totalReserved,
    totalReturnedFort,
    totalCancelled,
    netDeployed,
    issuanceCount,
  };
}

function formatDestDisplay(destKind, destIdHex, chainId, poolAddr) {
  if (destKind === DEST_ADDRESS) {
    try { return encodeFort1FromHex(destIdHex); } catch { return destIdHex; }
  }
  if ((destKind === DEST_TAG || destKind === DEST_DIRECT_ISSUER) && chainId != null && poolAddr) {
    return formatTag40(destIdHex, chainId, poolAddr);
  }
  return destIdHex;
}

export function deriveIssuanceStatus(item) {
  if (item.destKind === DEST_DIRECT_ISSUER) {
    if (item.returnedFort >= item.claimed && item.claimed > 0n) return 'Fully Returned';
    if (item.returnedFort > 0n) return 'Disbursed (Partial Return)';
    return 'Direct Disbursed';
  }
  if (item.cancelled) {
    if (item.claimed === 0n) return 'Cancelled';
    if (item.returnedFort >= item.claimed) return 'Cancelled (Claimed Returned)';
    return 'Partially Claimed · Remainder Cancelled';
  }
  if (item.claimed === 0n) return 'Reserved (Unclaimed)';
  if (item.claimed < item.amount) return 'Partially Claimed';
  if (item.returnedFort >= item.claimed) return 'Fully Returned';
  if (item.returnedFort > 0n) return 'Claimed (Partial Return)';
  return 'Fully Claimed';
}

export function decodeIssuance(outputHex, id = 0, chainId = null, poolAddr = null) {
  // (u8 kind, u8 destKind, bytes32 destId, uint128 amount, uint128 claimed,
  //  uint128 returnedFort, uint128 cancelledAmt, u64 issuedAtMs, bool cancelled) = 107 bytes
  const b = unhex(outputHex, 107);
  let p = 0;
  const kind = b[p++];
  const destKind = b[p++];
  const destId = hex(b.subarray(p, p + 32)); p += 32;
  const amount = readU128(b, p); p += 16;
  const claimed = readU128(b, p); p += 16;
  const returnedFort = readU128(b, p); p += 16;
  const cancelledAmt = readU128(b, p); p += 16;
  const issuedAtMs = Number(readU64(b, p)); p += 8;
  const cancelled = b[p++] !== 0;
  requireValid(p === 107);
  const unclaimed = cancelled || amount <= claimed ? 0n : amount - claimed;
  const item = {
    id,
    kind,
    kindLabel: LIQUIDITY_KINDS[kind] || `Kind #${kind}`,
    destKind,
    destKindLabel: DEST_KIND_LABELS[destKind] || `Dest #${destKind}`,
    destId,
    destDisplay: formatDestDisplay(destKind, destId, chainId, poolAddr),
    amount,
    claimed,
    unclaimed,
    returnedFort,
    cancelledAmt,
    issuedAtMs,
    cancelled,
  };
  item.status = deriveIssuanceStatus(item);
  return item;
}

export function decodeIssuanceDisclosure(outputHex) {
  // (string venue, string recipientName, string reason, string rationaleUrl, bytes32 rationaleHash)
  const clean = typeof outputHex === 'string' && (outputHex.startsWith('0x') || outputHex.startsWith('0X'))
    ? outputHex.slice(2)
    : outputHex;
  requireValid(typeof clean === 'string' && clean.length >= 80 && clean.length % 2 === 0 && /^[a-f0-9]+$/i.test(clean));
  const b = Uint8Array.from(clean.toLowerCase().match(/../g), s => parseInt(s, 16));
  let p = 0;
  const readStr = () => {
    requireValid(p + 2 <= b.length);
    const len = readU16(b, p); p += 2;
    requireValid(p + len <= b.length);
    const str = utf8Dec.decode(b.subarray(p, p + len));
    p += len;
    return str;
  };
  const venue = readStr();
  const recipientName = readStr();
  const reason = readStr();
  const rationaleUrl = readStr();
  requireValid(p + 32 === b.length);
  const rationaleHash = hex(b.subarray(p, p + 32));
  return { venue, recipientName, reason, rationaleUrl, rationaleHash };
}

export function encodeListIssuances(offset, limit = MAX_ISSUANCES_PER_PAGE) {
  return hex(concatBytes(unhex(SEL_LP_LIST_ISSUANCES, 4), u64le(offset), u64le(limit)));
}

export function decodeListIssuances(outputHex, chainId = null, poolAddr = null) {
  const clean = typeof outputHex === 'string' && (outputHex.startsWith('0x') || outputHex.startsWith('0X'))
    ? outputHex.slice(2)
    : outputHex;
  requireValid(typeof clean === 'string' && clean.length >= 28 && clean.length % 2 === 0 && /^[a-f0-9]+$/i.test(clean));
  const raw = Uint8Array.from(clean.toLowerCase().match(/../g), s => parseInt(s, 16));
  const len = readU16(raw, 0);
  requireValid(raw.length === 2 + len && len >= 12);
  const data = raw.subarray(2);
  const total = Number(readU64(data, 0));
  const count = readU32(data, 8);
  let pos = 12;
  const issuances = [];
  for (let i = 0; i < count; i++) {
    // Fixed per-record header: 8+1+1+32+16+16+16+16+8+1+32 = 147 bytes + length prefixes
    requireValid(pos + 149 <= data.length);
    const id = Number(readU64(data, pos)); pos += 8;
    const kind = data[pos++];
    const destKind = data[pos++];
    const destId = hex(data.subarray(pos, pos + 32)); pos += 32;
    const amount = readU128(data, pos); pos += 16;
    const claimed = readU128(data, pos); pos += 16;
    const returnedFort = readU128(data, pos); pos += 16;
    const cancelledAmt = readU128(data, pos); pos += 16;
    const issuedAtMs = Number(readU64(data, pos)); pos += 8;
    const cancelled = data[pos++] !== 0;
    const rationaleHash = hex(data.subarray(pos, pos + 32)); pos += 32;

    const vl = data[pos++];
    requireValid(pos + vl + 1 <= data.length);
    const venue = utf8Dec.decode(data.subarray(pos, pos + vl)); pos += vl;

    const nl = data[pos++];
    requireValid(pos + nl + 2 <= data.length);
    const recipientName = utf8Dec.decode(data.subarray(pos, pos + nl)); pos += nl;

    const ul = readU16(data, pos); pos += 2;
    requireValid(pos + ul <= data.length);
    const rationaleUrl = utf8Dec.decode(data.subarray(pos, pos + ul)); pos += ul;

    const unclaimed = cancelled || amount <= claimed ? 0n : amount - claimed;
    const item = {
      id,
      kind,
      kindLabel: LIQUIDITY_KINDS[kind] || `Kind #${kind}`,
      destKind,
      destKindLabel: DEST_KIND_LABELS[destKind] || `Dest #${destKind}`,
      destId,
      destDisplay: formatDestDisplay(destKind, destId, chainId, poolAddr),
      amount,
      claimed,
      unclaimed,
      returnedFort,
      cancelledAmt,
      issuedAtMs,
      cancelled,
      rationaleHash,
      venue,
      recipientName,
      reason: '',
      rationaleUrl,
    };
    item.status = deriveIssuanceStatus(item);
    issuances.push(item);
  }
  requireValid(pos === data.length);
  return { total, issuances };
}

export function encodeIssueAndWithdraw({
  kind,
  venue = '',
  recipientName,
  reason,
  rationaleUrl,
  rationaleHash,
  amountWei,
  memo = 'fip119:liquidity:withdraw',
}) {
  const checked = validateLiquidityDisclosure({
    kind,
    venue,
    recipientName,
    reason,
    rationaleUrl,
    rationaleHash,
    amountWei,
  });
  requireValid(checked.ok);
  const prefix = concatBytes(
    unhex(SEL_LP_ISSUE_AND_WITHDRAW, 4),
    new Uint8Array([checked.kind]),
    encodeFip4String(checked.venue),
    encodeFip4String(checked.recipientName),
    encodeFip4String(checked.reason),
    encodeFip4String(checked.rationaleUrl),
    unhex(checked.rationaleHashHex, 32),
    u128le(checked.amountWei),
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
        amount_base_units: checked.amountWei.toString(),
        memo,
      },
    ],
  };
}

export function encodeIssueToRecipient({
  kind,
  venue = '',
  destKind,
  destId,
  recipientName,
  reason,
  rationaleUrl,
  rationaleHash,
  amountWei,
}) {
  requireValid(destKind === DEST_ADDRESS || destKind === DEST_TAG);
  const destBytes = destId instanceof Uint8Array ? destId : unhex(destId, 32);
  let nonzero = 0;
  for (let i = 0; i < 32; i++) nonzero |= destBytes[i];
  requireValid(nonzero !== 0);
  const checked = validateLiquidityDisclosure({
    kind,
    venue,
    recipientName,
    reason,
    rationaleUrl,
    rationaleHash,
    amountWei,
  });
  requireValid(checked.ok);
  return concatBytes(
    unhex(SEL_LP_ISSUE_TO_RECIPIENT, 4),
    new Uint8Array([checked.kind]),
    encodeFip4String(checked.venue),
    new Uint8Array([destKind]),
    destBytes,
    encodeFip4String(checked.recipientName),
    encodeFip4String(checked.reason),
    encodeFip4String(checked.rationaleUrl),
    unhex(checked.rationaleHashHex, 32),
    u128le(checked.amountWei)
  );
}

export function encodeCancelUnclaimedIssuance(id) {
  requireValid(Number.isSafeInteger(Number(id)) && Number(id) >= 1);
  return concatBytes(unhex(SEL_LP_CANCEL_UNCLAIMED, 4), u64le(id));
}

export function encodeClaimIssuance(id, amountWei, memo = 'fip119:liquidity:claim') {
  requireValid(Number.isSafeInteger(Number(id)) && Number(id) >= 1 && BigInt(amountWei) > 0n);
  const prefix = concatBytes(
    unhex(SEL_LP_CLAIM_ISSUANCE, 4),
    u64le(id),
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

export function encodeBindAndClaimIssuance(id, pkHex, sigHex, amountWei, memo = 'fip119:liquidity:claim') {
  requireValid(Number.isSafeInteger(Number(id)) && Number(id) >= 1 && BigInt(amountWei) > 0n);
  const pk = unhex(pkHex, 1952);
  const sig = unhex(sigHex, 3309);
  const prefix = concatBytes(
    unhex(SEL_LP_BIND_AND_CLAIM, 4),
    u64le(id),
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

export function encodeReturnFort(issuanceId) {
  requireValid(Number.isSafeInteger(Number(issuanceId)) && Number(issuanceId) >= 1);
  return concatBytes(unhex(SEL_LP_RETURN_FORT, 4), u64le(issuanceId));
}

/**
 * Builds canonical `fort_signMessage` UTF-8 string matching `FortitudeLiquidityPool.for::_verifyAndBind`:
 * `"fort:flp:bind:v1:" + hex(sha3_256("fort:flp:bind:v1:" || u64le(chainId) || genesisHash || poolAddr || bytes32(callerTag) || recipientAddr))`.
 * Honeypot prepends `"fort:msg:v1:"` before ML-DSA-65 signing, matching the contract verbatim.
 */
export function buildLiquidityBindMessage(chainId, genesisHashHex, poolAddrHex, callerTag, recipientAddrHex) {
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
    utf8Enc.encode('fort:flp:bind:v1:'),
    u64le(chainId),
    unhex(genesisHashHex, 32),
    unhex(poolAddrHex, 32),
    callerRawBytes,
    unhex(recipientAddrHex, 32)
  );
  return 'fort:flp:bind:v1:' + hex(sha3_256(pre));
}

// ============================================================================
// Verified Live RPC Hydration for FortitudeLiquidityPool (FIP-119)
// ============================================================================
export async function fetchLiquidityPoolSnapshot(pin, poolSpec, fetcher, expectedHead = null) {
  if (!pin || !poolSpec?.address) return null;
  const checkHead = res => {
    if (!expectedHead || !res) return;
    if (res.height !== undefined) requireValid(res.height === expectedHead.height);
    if (res.state_root !== undefined) {
      const sr = typeof res.state_root === 'string'
        ? res.state_root.replace(/^0x/i, '').toLowerCase()
        : hex(res.state_root);
      requireValid(sr === expectedHead.stateRoot);
    }
  };
  const infoRes = await fetcher('call', { to: poolSpec.address, data_hex: SEL_LP_POOL_INFO });
  checkHead(infoRes);
  const info = decodeLiquidityPoolInfo(infoRes.output_hex, poolSpec.address);
  requireValid(info.chainId === pin.chainId);
  requireValid(info.poolCap === poolSpec.cap);

  const issuances = [];
  for (let offset = 0; offset < info.issuanceCount; offset += MAX_ISSUANCES_PER_PAGE) {
    const pageRes = await fetcher('call', {
      to: poolSpec.address,
      data_hex: encodeListIssuances(offset, MAX_ISSUANCES_PER_PAGE),
    });
    checkHead(pageRes);
    const page = decodeListIssuances(pageRes.output_hex, pin.chainId, poolSpec.address);
    requireValid(page.total === info.issuanceCount);
    issuances.push(...page.issuances);
    if (page.issuances.length < MAX_ISSUANCES_PER_PAGE) break;
  }

  // Hydrate full 4-field disclosure `reason` text in small bounded batches (<= 4 concurrent)
  for (let i = 0; i < issuances.length; i += 4) {
    const batch = issuances.slice(i, i + 4);
    const disclosures = await Promise.all(
      batch.map(item =>
        Promise.resolve()
          .then(() =>
            fetcher('call', {
              to: poolSpec.address,
              data_hex: hex(concatBytes(unhex(SEL_LP_GET_ISSUANCE_DISCLOSURE, 4), u64le(item.id))),
            })
          )
          .then(res => {
            checkHead(res);
            return decodeIssuanceDisclosure(res.output_hex);
          })
          .catch(() => null)
      )
    );
    for (let j = 0; j < batch.length; j++) {
      if (disclosures[j]) {
        batch[j].reason = disclosures[j].reason;
      }
    }
  }

  return { spec: poolSpec, info, issuances };
}

export async function fetchLiquidityBoundTag(poolAddr, recipientAddrHex, fetcher, expectedHead = null, chainId = null) {
  const res = await fetcher('call', {
    to: poolAddr,
    data_hex: SEL_LP_BOUND_TAG_OF + recipientAddrHex,
  });
  if (expectedHead && res?.height !== undefined) {
    requireValid(res.height === expectedHead.height);
  }
  const bytes = unhex(res.output_hex, 40);
  let nonzeroRaw = 0;
  for (let i = 0; i < 32; i++) nonzeroRaw |= bytes[i];
  if (nonzeroRaw === 0) {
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
