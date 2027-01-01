// Zero-dependency FIPS 203 ML-KEM-1024 (k=4, eta1=2, eta2=2, du=11, dv=5) in pure ES module JS.
// Uses Keccak-f[1600] (SHA3-256, SHA3-512, SHAKE128, SHAKE256) with WebCrypto CSPRNG.

const Q = 3329;
const N = 256;
const K = 4;
const DU = 11;
const DV = 5;
const ETA = 2;
export const ML_KEM_1024_EK_BYTES = 1568;
export const ML_KEM_1024_DK_BYTES = 3168;
export const ML_KEM_1024_CT_BYTES = 1568;

// Keccak-f[1600] round constants & rotation offsets
const KECCAK_RC = [
  0x00000001n, 0x00008082n, 0x800000000000808an, 0x8000000080008000n,
  0x0000808bn, 0x80000001n, 0x8000000080008081n, 0x8000000000008009n,
  0x0000008an, 0x00000088n, 0x80008009n, 0x8000000an,
  0x8000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
  0x8000000000008002n, 0x8000000000000080n, 0x0000800an, 0x800000008000000an,
  0x8000000080008081n, 0x8000000000008080n, 0x80000001n, 0x8000000080008008n,
];
const KECCAK_RHO = [
  0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14,
];
const KECCAK_PI = [
  0, 10, 20, 5, 15, 16, 1, 11, 21, 6, 7, 17, 2, 12, 22, 23, 8, 18, 3, 13, 14, 24, 9, 19, 4,
];
const MASK64 = 0xffffffffffffffffn;

function rotl64(x, n) {
  return n === 0 ? x : ((x << BigInt(n)) | (x >> BigInt(64 - n))) & MASK64;
}

function keccakF1600(state) {
  const c = new Array(5);
  const d = new Array(5);
  const b = new Array(25);
  for (let round = 0; round < 24; round++) {
    for (let x = 0; x < 5; x++) {
      c[x] = state[x] ^ state[x + 5] ^ state[x + 10] ^ state[x + 15] ^ state[x + 20];
    }
    for (let x = 0; x < 5; x++) {
      d[x] = c[(x + 4) % 5] ^ rotl64(c[(x + 1) % 5], 1);
    }
    for (let i = 0; i < 25; i++) {
      state[i] ^= d[i % 5];
    }
    for (let i = 0; i < 25; i++) {
      b[KECCAK_PI[i]] = rotl64(state[i], KECCAK_RHO[i]);
    }
    for (let y = 0; y < 25; y += 5) {
      for (let x = 0; x < 5; x++) {
        const b0 = b[y + x];
        const b1 = b[y + ((x + 1) % 5)];
        const b2 = b[y + ((x + 2) % 5)];
        state[y + x] = b0 ^ ((~b1 & MASK64) & b2);
      }
    }
    state[0] ^= KECCAK_RC[round];
  }
}

function sponge(rateBytes, domainSep, input, outLen) {
  const state = new Array(25).fill(0n);
  const buf = new Uint8Array(200);
  let pos = 0;
  for (let i = 0; i < input.length; i++) {
    buf[pos++] = input[i];
    if (pos === rateBytes) {
      for (let w = 0; w < rateBytes / 8; w++) {
        let v = 0n;
        for (let k = 0; k < 8; k++) v |= BigInt(buf[w * 8 + k]) << BigInt(k * 8);
        state[w] ^= v;
      }
      keccakF1600(state);
      pos = 0;
    }
  }
  buf.fill(0, pos);
  buf[pos] = domainSep;
  buf[rateBytes - 1] |= 0x80;
  for (let w = 0; w < rateBytes / 8; w++) {
    let v = 0n;
    for (let k = 0; k < 8; k++) v |= BigInt(buf[w * 8 + k]) << BigInt(k * 8);
    state[w] ^= v;
  }
  keccakF1600(state);

  const out = new Uint8Array(outLen);
  let outPos = 0;
  while (outPos < outLen) {
    const take = Math.min(rateBytes, outLen - outPos);
    for (let i = 0; i < take; i++) {
      const w = i >> 3;
      const shift = (i & 7) * 8;
      out[outPos + i] = Number((state[w] >> BigInt(shift)) & 0xffn);
    }
    outPos += take;
    if (outPos < outLen) keccakF1600(state);
  }
  return out;
}

class Shake128Xof {
  constructor(seed) {
    this.rate = 168;
    this.state = new Array(25).fill(0n);
    const buf = new Uint8Array(this.rate);
    buf.set(seed.subarray(0, Math.min(seed.length, this.rate)));
    buf[seed.length] = 0x1f;
    buf[this.rate - 1] |= 0x80;
    for (let w = 0; w < this.rate / 8; w++) {
      let v = 0n;
      for (let k = 0; k < 8; k++) v |= BigInt(buf[w * 8 + k]) << BigInt(k * 8);
      this.state[w] ^= v;
    }
    keccakF1600(this.state);
    this.pos = 0;
    this.block = new Uint8Array(this.rate);
    this._extractBlock();
  }
  _extractBlock() {
    for (let i = 0; i < this.rate; i++) {
      const w = i >> 3;
      const shift = (i & 7) * 8;
      this.block[i] = Number((this.state[w] >> BigInt(shift)) & 0xffn);
    }
    this.pos = 0;
  }
  nextBytes(n) {
    const out = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      if (this.pos >= this.rate) {
        keccakF1600(this.state);
        this._extractBlock();
      }
      out[i] = this.block[this.pos++];
    }
    return out;
  }
}

const sha3_256 = (m) => sponge(136, 0x06, m, 32);
const sha3_512 = (m) => sponge(72, 0x06, m, 64);
const shake256 = (m, len) => sponge(136, 0x1f, m, len);

function concat(...arrays) {
  const len = arrays.reduce((a, b) => a + b.length, 0);
  const out = new Uint8Array(len);
  let off = 0;
  for (const a of arrays) {
    out.set(a, off);
    off += a.length;
  }
  return out;
}

// Precompute FIPS 203 NTT zetas: 17^(BitRev_7(k)) mod 3329
const ZETAS = new Int32Array(128);
const GAMMAS = new Int32Array(128);
{
  const bitrev7 = (x) => {
    let r = 0;
    for (let i = 0; i < 7; i++) r = (r << 1) | ((x >> i) & 1);
    return r;
  };
  const powMod = (base, exp) => {
    let res = 1;
    let b = base % Q;
    let e = exp;
    while (e > 0) {
      if (e & 1) res = (res * b) % Q;
      b = (b * b) % Q;
      e >>= 1;
    }
    return res;
  };
  for (let i = 0; i < 128; i++) {
    ZETAS[i] = powMod(17, bitrev7(i));
    GAMMAS[i] = powMod(17, 2 * bitrev7(i) + 1);
  }
}

function modQ(x) {
  const r = x % Q;
  return r < 0 ? r + Q : r;
}

function ntt(f) {
  const a = new Int32Array(f);
  let i = 1;
  for (let len = 128; len >= 2; len >>= 1) {
    for (let start = 0; start < 256; start += 2 * len) {
      const zeta = ZETAS[i++];
      for (let j = start; j < start + len; j++) {
        const t = (zeta * a[j + len]) % Q;
        a[j + len] = modQ(a[j] - t);
        a[j] = modQ(a[j] + t);
      }
    }
  }
  return a;
}

function invNtt(f) {
  const a = new Int32Array(f);
  let i = 127;
  for (let len = 2; len <= 128; len <<= 1) {
    for (let start = 0; start < 256; start += 2 * len) {
      const zeta = ZETAS[i--];
      for (let j = start; j < start + len; j++) {
        const t = a[j];
        a[j] = (t + a[j + len]) % Q;
        a[j + len] = (zeta * modQ(a[j + len] - t)) % Q;
      }
    }
  }
  // 128^-1 mod 3329 = 3303
  for (let j = 0; j < 256; j++) a[j] = (a[j] * 3303) % Q;
  return a;
}

function multiplyNtts(f, g) {
  const h = new Int32Array(N);
  for (let i = 0; i < 128; i++) {
    const a0 = f[2 * i];
    const a1 = f[2 * i + 1];
    const b0 = g[2 * i];
    const b1 = g[2 * i + 1];
    const gamma = GAMMAS[i];
    h[2 * i] = (a0 * b0 + ((a1 * b1) % Q) * gamma) % Q;
    h[2 * i + 1] = (a0 * b1 + a1 * b0) % Q;
  }
  return h;
}

function addPoly(a, b) {
  const out = new Int32Array(N);
  for (let i = 0; i < N; i++) out[i] = (a[i] + b[i]) % Q;
  return out;
}

function subPoly(a, b) {
  const out = new Int32Array(N);
  for (let i = 0; i < N; i++) out[i] = modQ(a[i] - b[i]);
  return out;
}

function sampleNtt(rho, i, j) {
  const xof = new Shake128Xof(concat(rho, Uint8Array.of(j, i)));
  const a = new Int32Array(N);
  let idx = 0;
  while (idx < N) {
    const b = xof.nextBytes(3);
    const d1 = b[0] + 256 * (b[1] & 0x0f);
    const d2 = (b[1] >> 4) + 16 * b[2];
    if (d1 < Q) a[idx++] = d1;
    if (d2 < Q && idx < N) a[idx++] = d2;
  }
  return a;
}

function samplePolyCbd2(sigma, nonce) {
  const bytes = shake256(concat(sigma, Uint8Array.of(nonce)), 64 * ETA);
  const f = new Int32Array(N);
  for (let i = 0; i < N; i++) {
    const bitBase = 4 * i;
    let x = 0;
    let y = 0;
    for (let j = 0; j < 2; j++) {
      const bx = bitBase + j;
      const by = bitBase + 2 + j;
      x += (bytes[bx >> 3] >> (bx & 7)) & 1;
      y += (bytes[by >> 3] >> (by & 7)) & 1;
    }
    f[i] = modQ(x - y);
  }
  return f;
}

function byteEncode(d, f) {
  const totalBits = N * d;
  const out = new Uint8Array(totalBits >> 3);
  let bitPos = 0;
  for (let i = 0; i < N; i++) {
    let a = f[i];
    for (let j = 0; j < d; j++) {
      if (a & 1) out[bitPos >> 3] |= 1 << (bitPos & 7);
      a >>= 1;
      bitPos++;
    }
  }
  return out;
}

function byteDecode(d, bytes, offset = 0) {
  const m = d === 12 ? Q : 1 << d;
  const f = new Int32Array(N);
  let bitPos = 0;
  for (let i = 0; i < N; i++) {
    let v = 0;
    for (let j = 0; j < d; j++) {
      const byteIdx = offset + (bitPos >> 3);
      const bit = (bytes[byteIdx] >> (bitPos & 7)) & 1;
      v |= bit << j;
      bitPos++;
    }
    f[i] = d === 12 ? v % Q : v % m;
  }
  return f;
}

function byteDecode12Strict(bytes, offset = 0) {
  const f = new Int32Array(N);
  let bitPos = 0;
  for (let i = 0; i < N; i++) {
    let v = 0;
    for (let j = 0; j < 12; j++) {
      const byteIdx = offset + (bitPos >> 3);
      const bit = (bytes[byteIdx] >> (bitPos & 7)) & 1;
      v |= bit << j;
      bitPos++;
    }
    if (v >= Q) return null;
    f[i] = v;
  }
  return f;
}

function compress(d, x) {
  const pow2d = 1 << d;
  return Math.floor((x * pow2d + (Q >> 1)) / Q) & (pow2d - 1);
}

function decompress(d, y) {
  const pow2d = 1 << d;
  return Math.floor((y * Q + (pow2d >> 1)) / pow2d);
}

function compressPoly(d, p) {
  const out = new Int32Array(N);
  for (let i = 0; i < N; i++) out[i] = compress(d, p[i]);
  return out;
}

function decompressPoly(d, p) {
  const out = new Int32Array(N);
  for (let i = 0; i < N; i++) out[i] = decompress(d, p[i]);
  return out;
}

function kpkeKeygen(d) {
  const g = sha3_512(concat(d, Uint8Array.of(K)));
  const rho = g.subarray(0, 32);
  const sigma = g.subarray(32, 64);
  let nonce = 0;
  const A = Array.from({ length: K }, (_, i) =>
    Array.from({ length: K }, (_, j) => sampleNtt(rho, i, j))
  );
  const s = Array.from({ length: K }, () => ntt(samplePolyCbd2(sigma, nonce++)));
  const e = Array.from({ length: K }, () => ntt(samplePolyCbd2(sigma, nonce++)));
  const t = Array.from({ length: K }, (_, i) => {
    let acc = e[i];
    for (let j = 0; j < K; j++) acc = addPoly(acc, multiplyNtts(A[i][j], s[j]));
    return acc;
  });
  const ekPke = concat(...t.map((p) => byteEncode(12, p)), rho);
  const dkPke = concat(...s.map((p) => byteEncode(12, p)));
  return { ekPke, dkPke };
}

function kpkeEncrypt(ekPke, m, r) {
  const tHat = Array.from({ length: K }, (_, i) => {
    const poly = byteDecode12Strict(ekPke, i * 384);
    if (poly === null) throw new Error('Invalid ML-KEM-1024 encapsulation key coefficient');
    return poly;
  });
  const rho = ekPke.subarray(K * 384, K * 384 + 32);
  let nonce = 0;
  const A = Array.from({ length: K }, (_, i) =>
    Array.from({ length: K }, (_, j) => sampleNtt(rho, i, j))
  );
  const y = Array.from({ length: K }, () => ntt(samplePolyCbd2(r, nonce++)));
  const e1 = Array.from({ length: K }, () => samplePolyCbd2(r, nonce++));
  const e2 = samplePolyCbd2(r, nonce++);
  const u = Array.from({ length: K }, (_, i) => {
    let acc = new Int32Array(N);
    for (let j = 0; j < K; j++) acc = addPoly(acc, multiplyNtts(A[j][i], y[j]));
    return addPoly(invNtt(acc), e1[i]);
  });
  let vAcc = new Int32Array(N);
  for (let i = 0; i < K; i++) vAcc = addPoly(vAcc, multiplyNtts(tHat[i], y[i]));
  const mu = decompressPoly(1, byteDecode(1, m));
  const v = addPoly(addPoly(invNtt(vAcc), e2), mu);
  const c1 = concat(...u.map((p) => byteEncode(DU, compressPoly(DU, p))));
  const c2 = byteEncode(DV, compressPoly(DV, v));
  return concat(c1, c2);
}

function kpkeDecrypt(dkPke, c) {
  const c1PartLen = 32 * DU;
  const u = Array.from({ length: K }, (_, i) =>
    decompressPoly(DU, byteDecode(DU, c, i * c1PartLen))
  );
  const v = decompressPoly(DV, byteDecode(DV, c, K * c1PartLen));
  const sHat = Array.from({ length: K }, (_, i) => {
    const poly = byteDecode12Strict(dkPke, i * 384);
    if (poly === null) throw new Error('Invalid ML-KEM-1024 decapsulation key coefficient');
    return poly;
  });
  let acc = new Int32Array(N);
  for (let i = 0; i < K; i++) acc = addPoly(acc, multiplyNtts(sHat[i], ntt(u[i])));
  const w = subPoly(v, invNtt(acc));
  return byteEncode(1, compressPoly(1, w));
}

export function isValidMlKem1024Ek(ek) {
  if (!(ek instanceof Uint8Array) || ek.length !== ML_KEM_1024_EK_BYTES) return false;
  for (let i = 0; i < K; i++) {
    if (byteDecode12Strict(ek, i * 384) === null) return false;
  }
  return true;
}

export function mlKem1024KeygenFromSeeds(d, z) {
  if (!(d instanceof Uint8Array) || d.length !== 32) throw new Error('Invalid d seed');
  if (!(z instanceof Uint8Array) || z.length !== 32) throw new Error('Invalid z seed');
  const { ekPke, dkPke } = kpkeKeygen(d);
  const hEk = sha3_256(ekPke);
  const dk = concat(dkPke, ekPke, hEk, z);
  return { publicKey: ekPke, secretKey: dk };
}

export function mlKem1024Keygen() {
  const d = new Uint8Array(32);
  const z = new Uint8Array(32);
  crypto.getRandomValues(d);
  crypto.getRandomValues(z);
  try {
    return mlKem1024KeygenFromSeeds(d, z);
  } finally {
    d.fill(0);
    z.fill(0);
  }
}

export function mlKem1024EncapsulateWithSeed(ek, m) {
  if (!isValidMlKem1024Ek(ek)) {
    throw new Error('Invalid ML-KEM-1024 encapsulation key');
  }
  if (!(m instanceof Uint8Array) || m.length !== 32) {
    throw new Error('Invalid ML-KEM-1024 randomness');
  }
  const kr = sha3_512(concat(m, sha3_256(ek)));
  const k = kr.subarray(0, 32);
  const r = kr.subarray(32, 64);
  const c = kpkeEncrypt(ek, m, r);
  return { cipherText: c, sharedSecret: new Uint8Array(k) };
}

export function mlKem1024Encapsulate(ek) {
  const m = new Uint8Array(32);
  crypto.getRandomValues(m);
  try {
    return mlKem1024EncapsulateWithSeed(ek, m);
  } finally {
    m.fill(0);
  }
}

export function mlKem1024Decapsulate(ct, dk) {
  if (!(ct instanceof Uint8Array) || ct.length !== ML_KEM_1024_CT_BYTES) {
    throw new Error('Invalid ML-KEM-1024 ciphertext');
  }
  if (!(dk instanceof Uint8Array) || dk.length !== ML_KEM_1024_DK_BYTES) {
    throw new Error('Invalid ML-KEM-1024 decapsulation key');
  }
  const dkPke = dk.subarray(0, 1536);
  const ekPke = dk.subarray(1536, 3104);
  const h = dk.subarray(3104, 3136);
  const z = dk.subarray(3136, 3168);

  // FIPS 203 Section 7.3 decapsulation input validation:
  // 1) All 12-bit deserialized coefficients in dkPke and ekPke must be strictly < Q (3329).
  for (let i = 0; i < K; i++) {
    if (byteDecode12Strict(dkPke, i * 384) === null) {
      throw new Error('Invalid ML-KEM-1024 decapsulation key: non-canonical dkPke');
    }
  }
  if (!isValidMlKem1024Ek(ekPke)) {
    throw new Error('Invalid ML-KEM-1024 decapsulation key: non-canonical ekPke');
  }
  // 2) Embedded public key hash h must match H(ekPke) = SHA3-256(ekPke) in constant time.
  const expectedH = sha3_256(ekPke);
  let hDiff = 0;
  for (let i = 0; i < 32; i++) hDiff |= h[i] ^ expectedH[i];
  expectedH.fill(0);
  if (hDiff !== 0) {
    throw new Error('Invalid ML-KEM-1024 decapsulation key: embedded hash mismatch');
  }

  const mPrime = kpkeDecrypt(dkPke, ct);
  const krPrime = sha3_512(concat(mPrime, h));
  const kPrime = krPrime.subarray(0, 32);
  const rPrime = krPrime.subarray(32, 64);
  const kBar = shake256(concat(z, ct), 32);
  const cPrime = kpkeEncrypt(ekPke, mPrime, rPrime);

  let diff = 0;
  for (let i = 0; i < ct.length; i++) diff |= ct[i] ^ cPrime[i];
  const mask = ((diff | -diff) >>> 31) - 1; // 0xffffffff if equal, 0 if unequal
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    out[i] = (kPrime[i] & mask) | (kBar[i] & ~mask);
  }
  mPrime.fill(0);
  krPrime.fill(0);
  kBar.fill(0);
  return out;
}
