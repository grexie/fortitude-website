import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createHash, randomBytes, createCipheriv, createDecipheriv, hkdfSync} from 'node:crypto';
import {
  NETWORK,
  NETWORKS,
  MARANAIA_NETWORK,
  MAINNET_DAO_CONTRACT,
  MAINNET_DAO_ADDRESS_HEX,
  MARANAIA_DAO_CONTRACT,
  MARANAIA_DAO_ADDRESS_HEX,
  MAINNET_LIQUIDITY_POOL,
  MAINNET_LIQUIDITY_POOL_HEX,
  MAINNET_LIQUIDITY_ISSUER_TAG40,
  MAINNET_LIQUIDITY_ISSUER_RAW,
  MARANAIA_LIQUIDITY_POOL,
  MARANAIA_LIQUIDITY_POOL_HEX,
  MARANAIA_LIQUIDITY_ISSUER_TAG40,
  MARANAIA_LIQUIDITY_ISSUER_RAW,
  LIQUIDITY_POOL,
  MAINNET_ADVISORY_POOL,
  MAINNET_ADVISORY_ADMIN_TAG40,
  MAINNET_INVESTOR_POOL,
  MAINNET_INVESTOR_ADMIN_TAG40,
  MARANAIA_ADVISORY_POOL,
  MARANAIA_ADVISORY_ADMIN_TAG40,
  MARANAIA_INVESTOR_POOL,
  MARANAIA_INVESTOR_ADMIN_TAG40,
  GREXIE_MARANAIA_AUTHORITY_TAG,
  GREXIE_MARANAIA_AUTHORITY_TAG40,
  GREXIE_MAINNET_AUTHORITY_TAG,
  GREXIE_MAINNET_AUTHORITY_TAG40,
  GREXIE_DEV_CAP,
  GREXIE_DEV_INITIAL_FORT,
  LIQUIDITY_POOL_CAP,
  ADVISORY_POOL_CAP,
  INVESTOR_POOL_CAP,
  TOTAL_VESTING_CAP,
  TOTAL_CUSTODY_POOLS_CAP,
  TOTAL_GENESIS_CAP,
  TOTAL_GENESIS_FLOAT,
  funds,
  maranaiaFunds,
  UNIT,
  TERM_10Y,
  TERM_20Y,
  TERM,
  MIN_RELEASE_DUST,
  KOALABEAR_PRIME,
  isReleasable,
  isCanonicalKoalaSpendPk,
  decodeFort1Hex,
  encodeFort1FromHex,
  deriveTag40,
  verifyTag40,
  verifyTag40NonZero,
  encodeTag40Base36,
  decodeTag40Base36,
  decodeTag40Base36Unchecked,
  formatTag40,
  TAG40_ZERO_STR,
  isGrexieTreasurySession,
  canTriggerFund,
  fetchDaoAccess,
  SEL_GRANT_AUTHORITY,
  SEL_BOOTSTRAP_MODE,
  SEL_EFFECTIVE_VOTING_POWER,
  SEL_TAG_BY_DISPLAY_ADDR,
  snapshot,
  advanceIdleHead,
  receipt,
  vested,
  totalVestedAt,
} from '../public/chain.js';
import {pair} from '../public/wallet.js';
import {
  mlKem1024Keygen,
  mlKem1024Encapsulate,
  mlKem1024Decapsulate,
} from '../public/mlkem1024.js';

const manifest = JSON.parse(readFileSync(new URL('../../public/specs/FIP-101-treasuries.json', import.meta.url)));
const grexieManifest = manifest.pools?.grexie_treasury ?? manifest.grexie_treasury;
const pin = {
  chainId: 4134,
  genesisHash: '12'.repeat(32),
  genesisMs: Date.now() - Number(TERM_10Y / 2n),
  codeHash: '34'.repeat(32),
  daoAddressHex: MAINNET_DAO_ADDRESS_HEX,
};
const head = {
  chain_id: 4134,
  genesis_hash: pin.genesisHash,
  shielded_only: true,
  finalized_height: 123,
  height: 123,
  state_root: 'ab'.repeat(32),
};

function amount(n) {
  return Buffer.from(n.toString(16).padStart(32, '0'), 'hex').reverse().toString('hex');
}

function makeRead(activePin = pin, roster = funds, elapsedMs = TERM_10Y / 2n) {
  const h = {
    ...head,
    chain_id: activePin.chainId ?? 4134,
    genesis_hash: activePin.genesisHash,
  };
  return (path, body) => {
    const [kind, who, k] = path.split('/');
    const index = roster.findIndex(f => f.to === (body?.to || who));
    if (kind === 'status') return { ...h };
    if (kind === 'block-header') {
      return { ...h, state_root: Array(32).fill(171), timestamp_ms: activePin.genesisMs + Number(elapsedMs) };
    }
    if (kind === 'receipt') {
      return { tx_hash: Array(32).fill(123), block_height: 122, success: true, output: [1, ...Array(15).fill(0)] };
    }
    assert.ok(index >= 0, 'unknown contract ' + (body?.to || who));
    const fund = roster[index];
    if (kind === 'account') return { code_hash: Buffer.from(activePin.codeHash, 'hex').toJSON().data };
    if (kind === 'call') {
      assert.equal(body.data_hex, '30792662');
      const v = vested(fund.cap, elapsedMs, fund.term, fund.initial);
      return { ...h, output_hex: amount(v - 1n) };
    }
    assert.equal(kind, 'storage');
    const key = Buffer.from(k, 'hex').toString();
    if (key === 'fip101:v1:released') return { ...h, value_hex: amount(1n) };
    assert.equal(key, 'fip101:v1:config');
    if (fund.kind === 'dao') {
      const cfg = Buffer.alloc(42);
      cfg[0] = fund.role;
      cfg.writeBigUInt64LE(BigInt(activePin.genesisMs), 1);
      Buffer.from(fund.daoAddressHex, 'hex').copy(cfg, 9, 0, 32);
      cfg[41] = fund.poolId;
      return { ...h, value_hex: cfg.toString('hex') };
    }
    const raw = Buffer.from(grexieManifest.address.slice(7), 'base64url'); // kem_alg(1) || spend_pk(32) || viewing_ek(1568) || cksum(4)
    const cfg = Buffer.alloc(1610);
    cfg[0] = fund.role;
    cfg.writeBigUInt64LE(BigInt(activePin.genesisMs), 1);
    raw.copy(cfg, 9, 1, 33); // spend_pk(32)
    cfg[41] = raw[0]; // kem_alg(1) = 0x02
    raw.copy(cfg, 42, 33, 33 + 1568); // viewing_ek(1568)
    return { ...h, value_hex: cfg.toString('hex') };
  };
}

const read = makeRead();

test('mainnet preview stays offline and follows the exact v0.9.5 10y Grexie (8M/350K) + 20y DAO (30M/3M) + 2M custody pools formula', async () => {
  assert.equal(NETWORK, null);
  assert.equal(TERM, TERM_20Y);
  assert.equal(funds.length, 5);
  assert.equal(maranaiaFunds.length, 5);
  await assert.rejects(snapshot());

  // Exact v0.9.5 multi-horizon caps matching crates/fort-state/src/vesting.rs:
  // 5 vesting contracts = 38M (8M Grexie Dev + 30M DAO);
  // 3 Block-0 custody pools = 2M (500K FIP-119 Liquidity + 500K Advisory + 1M Investor);
  // Total genesis allocation = 40M; Total genesis float = 3.85M (3M DAO + 350K Dev + 500K Liquidity).
  assert.equal(GREXIE_DEV_CAP, 8_000_000n * UNIT);
  assert.equal(GREXIE_DEV_INITIAL_FORT, 350_000n * UNIT);
  assert.equal(LIQUIDITY_POOL_CAP, 500_000n * UNIT);
  assert.equal(ADVISORY_POOL_CAP, 500_000n * UNIT);
  assert.equal(INVESTOR_POOL_CAP, 1_000_000n * UNIT);
  assert.equal(TOTAL_VESTING_CAP, 38_000_000n * UNIT);
  assert.equal(TOTAL_CUSTODY_POOLS_CAP, 2_000_000n * UNIT);
  assert.equal(TOTAL_GENESIS_CAP, 40_000_000n * UNIT);
  assert.equal(TOTAL_GENESIS_FLOAT, 3_850_000n * UNIT);
  assert.equal(TOTAL_VESTING_CAP + TOTAL_CUSTODY_POOLS_CAP, TOTAL_GENESIS_CAP);
  assert.equal(totalVestedAt(0n) + LIQUIDITY_POOL_CAP, TOTAL_GENESIS_FLOAT);

  // Exact Role 0 Grexie Development Treasury milestones (NOT cap/10!):
  // T=0: 350,000 FORT; Year 5: 4,175,000 FORT; Year 10: 8,000,000 FORT
  assert.equal(vested(GREXIE_DEV_CAP, -1n, TERM_10Y, GREXIE_DEV_INITIAL_FORT), 0n);
  assert.equal(vested(GREXIE_DEV_CAP, 0n, TERM_10Y), 350_000n * UNIT);
  assert.equal(vested(GREXIE_DEV_CAP, TERM_10Y / 2n, TERM_10Y), 4_175_000n * UNIT);
  assert.equal(vested(GREXIE_DEV_CAP, TERM_10Y, TERM_10Y), 8_000_000n * UNIT);
  assert.equal(vested(GREXIE_DEV_CAP, TERM_20Y, TERM_10Y), 8_000_000n * UNIT);

  // Combined 5-contract scheduled vesting milestones (38M total; +500K Liquidity = 3.85M genesis float):
  // Genesis: 350K Grexie Dev + 3M DAO = 3.35M (+ 500K Liquidity = 3.85M float)
  // Year 5:  4.175M Grexie Dev + 9.75M DAO = 13.925M
  // Year 10: 8M Grexie Dev + 16.5M DAO = 24.5M
  // Year 15: 8M Grexie Dev + 23.25M DAO = 31.25M
  // Year 20: 8M Grexie Dev + 30M DAO = 38M
  assert.equal(totalVestedAt(-1n), 0n);
  assert.equal(totalVestedAt(0n), 3_350_000n * UNIT);
  assert.ok(totalVestedAt(1n) > totalVestedAt(0n));
  assert.equal(totalVestedAt(TERM_10Y / 2n), 13_925_000n * UNIT);
  assert.equal(totalVestedAt(TERM_10Y), 24_500_000n * UNIT);
  assert.equal(totalVestedAt(TERM_20Y * 3n / 4n), 31_250_000n * UNIT);
  assert.equal(totalVestedAt(TERM_20Y), 38_000_000n * UNIT);
  assert.equal(totalVestedAt(TERM_20Y + 1n), 38_000_000n * UNIT);

  // Per-role caps: 8M Grexie Dev + 15M Eco + 6M Comm + 7M Sec + 2M Sponsored = 38M (+ 500K Liquidity + 500K Advisory + 1M Investor = 40M)
  assert.deepEqual(
    funds.map(f => f.cap),
    [8_000_000n, 15_000_000n, 6_000_000n, 7_000_000n, 2_000_000n].map(x => x * UNIT)
  );
  assert.equal(funds[0].cap, BigInt(grexieManifest.allocation_fort) * UNIT);
  assert.equal(funds[0].initial, BigInt(grexieManifest.initial_release_fort) * UNIT);
  assert.equal(NETWORKS.maranaia.explorerPathPrefix, '/testnet-maranaia');
  assert.equal(NETWORKS.mainnet.explorerPathPrefix, '/mainnet');
});

test('KoalaBear spend_pk lane validation and MIN_RELEASE_DUST floor', async () => {
  const validPk = new Uint8Array(32);
  const validView = new DataView(validPk.buffer);
  for (let i = 0; i < 8; i++) validView.setUint32(i * 4, KOALABEAR_PRIME - 1, true);
  assert.equal(isCanonicalKoalaSpendPk(validPk), true);
  for (let lane = 0; lane < 8; lane++) {
    const bad = validPk.slice();
    new DataView(bad.buffer).setUint32(lane * 4, KOALABEAR_PRIME, true);
    assert.equal(isCanonicalKoalaSpendPk(bad), false, `lane ${lane} == prime must fail`);
  }
  assert.equal(isCanonicalKoalaSpendPk(new Uint8Array(31)), false);

  const verified = await snapshot(pin, read);
  assert.equal(verified.rows.length, 5);
  // At Year 5 (TERM_10Y / 2): Grexie Dev (8M, 350K init) = 4.175M, Pool 1 (15M/20y) = 4.875M,
  // Pool 2 (6M/20y) = 1.95M, Pool 3 (7M/20y) = 2.275M, Pool 4 (2M/20y) = 0.65M
  assert.equal(verified.rows[0].due, 4_175_000n * UNIT - 1n);
  assert.equal(verified.rows[1].due, 4_875_000n * UNIT - 1n);
  assert.equal(verified.rows[2].due, 1_950_000n * UNIT - 1n);
  assert.equal(verified.rows[3].due, 2_275_000n * UNIT - 1n);
  assert.equal(verified.rows[4].due, 650_000n * UNIT - 1n);

  const cap = 10_000_000n * UNIT;
  assert.equal(MIN_RELEASE_DUST, 1_000_000_000_000n);
  assert.equal(isReleasable(0n, 0n, cap), false);
  assert.equal(isReleasable(MIN_RELEASE_DUST - 1n, 0n, cap), false);
  assert.equal(isReleasable(MIN_RELEASE_DUST, 0n, cap), true);
  assert.equal(isReleasable(1n, cap - 1n, cap), true);
});

test('verify all five contracts (1610B FIP-118 Grexie shielded + 42B DAO feeds) at one final head', async () => {
  const data = await snapshot(pin, read, funds);
  assert.equal(data.rows.length, 5);

  // Also verify live Maranaia 4314 pin + roster shape & WebSocket idle heartbeat advance with /status cross-check (WALLET-010)
  const mPin = { ...MARANAIA_NETWORK, genesisMs: Date.now() - 60_000 };
  const mData = await snapshot(mPin, makeRead(mPin, maranaiaFunds, 60_000n), maranaiaFunds);
  assert.equal(mData.rows.length, 5);
  let headerCalls = 0;
  let statusCalls = 0;
  const advanced = await advanceIdleHead(
    mData,
    { height: mData.height + 1, finalizedHeight: mData.height + 1, stateRoot: mData.stateRoot, txCount: 0 },
    mPin,
    (p) => {
      if (p === 'status') {
        statusCalls++;
        return {
          chain_id: 4314,
          genesis_hash: mPin.genesisHash,
          shielded_only: true,
          height: mData.height + 1,
          finalized_height: mData.height + 1,
          state_root: mData.stateRoot,
        };
      }
      headerCalls++;
      assert.equal(p, 'block-header/' + (mData.height + 1));
      return { chain_id: 4314, height: mData.height + 1, state_root: Array(32).fill(171), timestamp_ms: mPin.genesisMs + 120_000 };
    },
    maranaiaFunds
  );
  assert.equal(statusCalls, 1);
  assert.equal(headerCalls, 1);
  assert.equal(advanced.height, mData.height + 1);
  assert.ok(advanced.rows[0].due > mData.rows[0].due);
  assert.equal(advanced.rows[0].released, mData.rows[0].released);

  // WALLET-010: advanceIdleHead() must refuse to advance UI head when WS finalizedHeight exceeds /status.finalized_height
  await assert.rejects(
    advanceIdleHead(
      mData,
      { height: mData.height + 1, finalizedHeight: mData.height + 1, stateRoot: mData.stateRoot, txCount: 0 },
      mPin,
      (p) => {
        if (p === 'status') {
          return {
            chain_id: 4314,
            genesis_hash: mPin.genesisHash,
            shielded_only: true,
            height: mData.height,
            finalized_height: mData.height,
            state_root: mData.stateRoot,
          };
        }
        return { chain_id: 4314, height: mData.height + 1, state_root: Array(32).fill(171), timestamp_ms: mPin.genesisMs + 120_000 };
      },
      maranaiaFunds
    )
  );

  // DOCS-010: advanceIdleHead must reject unfinalized height mismatch and timestamp regression
  await assert.rejects(
    advanceIdleHead(
      mData,
      { height: mData.height + 2, finalizedHeight: mData.height + 1, stateRoot: mData.stateRoot, txCount: 0 },
      mPin,
      () => { throw new Error('must reject before fetching'); },
      maranaiaFunds
    )
  );
  await assert.rejects(
    advanceIdleHead(
      mData,
      { height: mData.height + 1, finalizedHeight: mData.height + 1, stateRoot: mData.stateRoot, txCount: 0 },
      mPin,
      (p) => {
        if (p === 'status') {
          return {
            chain_id: 4314,
            genesis_hash: mPin.genesisHash,
            shielded_only: true,
            height: mData.height + 1,
            finalized_height: mData.height + 1,
            state_root: mData.stateRoot,
          };
        }
        return { chain_id: 4314, height: mData.height + 1, state_root: Array(32).fill(171), timestamp_ms: mData.time - 1 };
      },
      maranaiaFunds
    )
  );

  // Tamper checks (fail-closed)
  for (const [path, change] of [
    ['status', s => s.chain_id = 4080],
    ['status', s => s.genesis_hash = '00'.repeat(32)],
    ['status', s => s.finalized_height--],
    ['block-header', s => s.timestamp_ms -= 310000],
    ['account', s => s.code_hash[2] ^= 1],
    ['storage', s => s.value_hex = 'ef' + s.value_hex.slice(2)],
    ['storage', s => {
      // Corrupt DAO pool_id byte (42-byte config)
      const buf = Buffer.from(s.value_hex, 'hex');
      if (buf.length === 42) { buf[41] = 9; s.value_hex = buf.toString('hex'); }
    }],
    ['storage', s => {
      // Non-canonical KoalaBear spend_pk lane (0x7f000001) on Role 0 must reject
      const buf = Buffer.from(s.value_hex, 'hex');
      if (buf.length === 1610) { buf.writeUInt32LE(KOALABEAR_PRIME, 9); s.value_hex = buf.toString('hex'); }
    }],
    ['storage', s => {
      // Wrong kem_alg byte (0x01 ML-KEM-768 instead of 0x02 ML-KEM-1024) on Role 0 must reject
      const buf = Buffer.from(s.value_hex, 'hex');
      if (buf.length === 1610) { buf[41] = 1; s.value_hex = buf.toString('hex'); }
    }],
    ['call', s => s.height++],
    ['call', s => s.output_hex = amount(0n)],
    ['call', s => s.state_root = '99'.repeat(32)]
  ]) {
    await assert.rejects(snapshot(pin, (p, b) => {
      const v = read(p, b);
      if (p.startsWith(path)) change(v);
      return v;
    }, funds));
  }
});

test('receipt requires the submitted hash and a finalized outcome', async () => {
  const hash = '7b'.repeat(32);
  assert.deepEqual(await receipt(hash, pin, read), { height: 122, released: 1n });
  await assert.rejects(receipt('00'.repeat(32), pin, read));
  await assert.rejects(receipt(hash, pin, p => ({ ...read(p), block_height: 124 })));
  assert.deepEqual(await receipt(hash, pin, p => ({ ...read(p), success: false })), { failed: true });
});

const hash = b => createHash('sha256').update(b).digest('hex');
const relayAuth = key => Buffer.from(hkdfSync('sha256', key, Buffer.alloc(32), 'honeypot:wc:relay-auth:v1', 32)).toString('hex');
async function settleHybrid(proposal, pairingTopic) {
  assert.equal(proposal.proposerMlKemAlg, 'ml-kem-1024');
  assert.equal(proposal.e2eKeySep, 'hkdf-v4');
  const peer = await crypto.subtle.generateKey('X25519', false, ['deriveBits']);
  const responderPublicKey = Buffer.from(await crypto.subtle.exportKey('raw', peer.publicKey)).toString('hex');
  const pub = await crypto.subtle.importKey('raw', Buffer.from(proposal.proposerPublicKey, 'hex'), 'X25519', false, []);
  const xShared = Buffer.from(await crypto.subtle.deriveBits({ name: 'X25519', public: pub }, peer.privateKey, 256));
  const ekBytes = Buffer.from(proposal.proposerMlKemEk, 'hex');
  assert.equal(ekBytes.length, 1568);
  const enc = mlKem1024Encapsulate(ekBytes);
  const mlKemCiphertext = Buffer.from(enc.cipherText).toString('hex');
  const ikm = Buffer.concat([xShared, Buffer.from(enc.sharedSecret)]);
  const salt = createHash('sha256')
    .update([
      'honeypot:wc:e2e:pq-v4-salt:v1',
      pairingTopic.trim().toLowerCase(),
      proposal.id.trim(),
      proposal.proposerPublicKey.trim().toLowerCase(),
      proposal.proposerMlKemEk.trim().toLowerCase(),
      responderPublicKey.trim().toLowerCase(),
      mlKemCiphertext.trim().toLowerCase(),
    ].join('\n'))
    .digest();
  const sessionAes = Buffer.from(hkdfSync('sha256', ikm, salt, 'honeypot:wc:e2e:pq-v4:enc', 32));
  const sessionTopic = Buffer.from(hkdfSync('sha256', ikm, salt, 'honeypot:wc:e2e:pq-v4:topic', 32)).toString('hex');
  const sessionAuth = Buffer.from(hkdfSync('sha256', ikm, salt, 'honeypot:wc:e2e:pq-v4:auth', 32)).toString('hex');
  assert.notEqual(sessionAes.toString('hex'), sessionTopic);
  assert.notEqual(sessionAes.toString('hex'), sessionAuth);
  assert.notEqual(sessionTopic, sessionAuth);
  assert.notEqual(sessionTopic, hash(sessionAes), 'topic must not be raw SHA-256(encKey)');
  assert.notEqual(sessionAuth, relayAuth(sessionAes), 'auth must not derive directly from encKey');
  return { sessionTopic, sessionAuth, sessionAes, responderPublicKey, mlKemCiphertext };
}
function unpack(key, row) {
  const b = Buffer.from(row.ciphertext, 'base64url');
  assert.equal(b[0], 1);
  const d = createDecipheriv('aes-256-gcm', key, b.subarray(1, 13));
  d.setAAD(Buffer.from(row.topic + ':' + row.sender));
  d.setAuthTag(b.subarray(-16));
  return JSON.parse(Buffer.concat([d.update(b.subarray(13, -16)), d.final()]));
}
function pack(key, topic, obj, sk = '1', msgId) {
  const sender = 'wallet';
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(topic + ':' + sender));
  return {
    ...(msgId ? { id: msgId } : {}),
    sender,
    sk,
    ciphertext: Buffer.concat([Buffer.of(1), iv, c.update(JSON.stringify({ ...obj, ts: Date.now() })), c.final(), c.getAuthTag()]).toString('base64url')
  };
}

test('Honeypot encrypted relay, wrong network rejection, all 5 explicit calls and disconnect', async t => {
  const old = global.fetch;
  global.location = { origin: 'https://vesting.fortitude.grexie.com' };
  t.after(() => { global.fetch = old; delete global.location; });
  let sent, key, sessionTopic, sessionAuth, sessionAes, proposal, uri, reply, attempt = 0, requests = 0;
  const wallet = 'https://honeypot.grexie.com';
  const launch = link => {
    const url = new URL(link);
    assert.equal(url.origin, wallet);
    assert.equal(url.search, '');
    uri = new URLSearchParams(url.hash.slice(1)).get('wc');
    key = Buffer.from(new URLSearchParams(uri.split('?')[1]).get('symKey'), 'hex');
    assert.equal(hash(key), sent.topic);
    assert.ok(uri.startsWith('wc:' + sent.topic + '@2?'));
    proposal = unpack(key, sent);
    assert.deepEqual(proposal.requiredChains, ['fortitude:4134']);
    assert.deepEqual(proposal.methods, ['fort_signTransaction', 'fort_signMessage', 'fort_getTag40']);
  };
  global.fetch = async (url, opts) => {
    assert.ok(url.startsWith(wallet + '/api/wc/'));
    assert.equal(opts.credentials, 'omit');
    assert.equal(opts.redirect, 'error');
    const row = JSON.parse(opts.body);
    if (url.endsWith('/publish')) {
      sent = row;
      assert.match(row.auth, /^[0-9a-f]{64}$/);
      if (sessionTopic && row.topic === sessionTopic) {
        assert.equal(row.auth, sessionAuth);
        const body = unpack(sessionAes, row);
        if (body.type === 'wc_session_request') {
          assert.equal(body.method, 'fort_signTransaction');
          assert.equal(body.chainId, 'fortitude:4134');
          assert.deepEqual(body.params, [{
            to: funds[requests].to, data: [33, 173, 3, 9], value: '0', gas_limit: 2000000,
            chain_id: 4134, genesis_hash: pin.genesisHash, rpc_url: 'https://rpc.mainnet.fortitude.grexie.com'
          }]);
          requests++;
          reply = pack(sessionAes, row.topic, { type: 'wc_session_response', id: body.id, result: 'cd'.repeat(32) });
        } else assert.equal(body.type, 'wc_session_delete');
      }
    } else if (url.endsWith('/poll')) {
      if (row.topic === hash(key)) {
        assert.equal(row.auth, relayAuth(key));
        const settled = await settleHybrid(proposal, row.topic);
        sessionTopic = settled.sessionTopic;
        sessionAuth = settled.sessionAuth;
        sessionAes = settled.sessionAes;
        const chain = attempt++ ? 'fortitude:4134' : 'fortitude:4080';
        reply = pack(key, row.topic, {
          type: 'wc_session_settle', proposalId: proposal.id,
          responderPublicKey: settled.responderPublicKey,
          mlKemCiphertext: settled.mlKemCiphertext,
          e2eKeySep: 'hkdf-v4',
          accounts: [chain + ':' + funds[0].to], chains: [chain], walletMeta: { url: wallet }
        });
      } else {
        assert.equal(row.topic, sessionTopic);
        assert.equal(row.auth, sessionAuth);
      }
      return Response.json({ messages: [sent, { sender: 'attacker', sk: '999999999999999#bad', ciphertext: 'invalid' }, reply] });
    } else {
      assert.match(row.auth, /^[0-9a-f]{64}$/);
      assert.deepEqual(row.sks, ['1']);
    }
    return Response.json({});
  };
  await assert.rejects(pair(launch));
  assert.equal(attempt, 0);
  await assert.rejects(pair(launch, pin));
  const wc = await pair(launch, pin);
  assert.equal(wc.account, funds[0].to);
  assert.equal(wc.code.replace('-', ''), hash('safety:' + sessionTopic).slice(0, 8).toUpperCase());
  await assert.rejects(wc.release(5));
  for (let i = 0; i < 5; i++) assert.equal(await wc.release(i), 'cd'.repeat(32));
  await wc.disconnect();
  await assert.rejects(wc.release(0));
  assert.equal(requests, 5);
});

test('wallet session persists afterSk cursor and ignores replayed unacknowledged messages', async t => {
  const old = global.fetch;
  global.location = { origin: 'https://vesting.fortitude.grexie.com' };
  t.after(() => { global.fetch = old; delete global.location; });
  let sent, key, sessionTopic, sessionAes, proposal, seq = 0;
  const pollCursors = [];
  const seenReplies = [];
  const wallet = 'https://honeypot.grexie.com';
  const launch = link => {
    const uri = new URLSearchParams(new URL(link).hash.slice(1)).get('wc');
    key = Buffer.from(new URLSearchParams(uri.split('?')[1]).get('symKey'), 'hex');
    proposal = unpack(key, sent);
  };
  global.fetch = async (url, opts) => {
    const row = JSON.parse(opts.body);
    if (url.endsWith('/publish')) {
      sent = row;
      if (sessionTopic && row.topic === sessionTopic) {
        const body = unpack(sessionAes, row);
        if (body.type === 'wc_session_request') {
          seq++;
          const sk = String(100 + seq);
          const msg = pack(sessionAes, row.topic, { type: 'wc_session_response', id: body.id, result: (seq === 1 ? 'aa' : 'bb').repeat(32) }, sk, 'msg-' + seq);
          seenReplies.push(msg);
        }
      }
    } else if (url.endsWith('/poll')) {
      if (row.topic === hash(key)) {
        const settled = await settleHybrid(proposal, row.topic);
        sessionTopic = settled.sessionTopic;
        sessionAes = settled.sessionAes;
        return Response.json({
          messages: [pack(key, row.topic, {
            type: 'wc_session_settle', proposalId: proposal.id,
            responderPublicKey: settled.responderPublicKey,
            mlKemCiphertext: settled.mlKemCiphertext,
            e2eKeySep: 'hkdf-v4',
            accounts: ['fortitude:4134:' + funds[0].to], chains: ['fortitude:4134'], walletMeta: { url: wallet }
          }, '10', 'settle-1')]
        });
      }
      pollCursors.push(row.afterSk ?? null);
      return Response.json({ messages: [...seenReplies] });
    }
    return Response.json({});
  };
  const wc = await pair(launch, pin);
  assert.equal(await wc.release(0), 'aa'.repeat(32));
  assert.equal(await wc.release(1), 'bb'.repeat(32));
  assert.deepEqual(pollCursors, [null, '101']);
  await wc.disconnect();
});

test('mutated outer row.id replays are dropped and out-of-order row.sk cannot rewind afterSk', async t => {
  const old = global.fetch;
  global.location = { origin: 'https://vesting.fortitude.grexie.com' };
  t.after(() => { global.fetch = old; delete global.location; });
  let sent, key, sessionTopic, sessionAes, proposal, stage = 0, stage1Resp, stage2Resp, validResp;
  const pollCursors = [];
  const ackedSks = [];
  const wallet = 'https://honeypot.grexie.com';
  const launch = link => {
    const uri = new URLSearchParams(new URL(link).hash.slice(1)).get('wc');
    key = Buffer.from(new URLSearchParams(uri.split('?')[1]).get('symKey'), 'hex');
    proposal = unpack(key, sent);
  };
  global.fetch = async (url, opts) => {
    const row = JSON.parse(opts.body);
    if (url.endsWith('/publish')) {
      sent = row;
      if (sessionTopic && row.topic === sessionTopic) {
        const body = unpack(sessionAes, row);
        if (body.type === 'wc_session_request') {
          stage++;
          if (stage === 1) {
            stage1Resp = pack(sessionAes, row.topic, { type: 'wc_session_response', id: body.id, error: { message: 'rejected' } }, '200', 'outer-err-1');
          } else if (stage === 2) {
            stage2Resp = pack(sessionAes, row.topic, { type: 'wc_session_response', id: body.id, result: 'ee'.repeat(32) }, '180', 'outer-resp-2');
            validResp = stage2Resp;
          } else {
            validResp = pack(sessionAes, row.topic, { type: 'wc_session_response', id: body.id, result: 'ff'.repeat(32) }, '250', 'outer-resp-3');
          }
        }
      }
    } else if (url.endsWith('/poll')) {
      if (row.topic === hash(key)) {
        const settled = await settleHybrid(proposal, row.topic);
        sessionTopic = settled.sessionTopic;
        sessionAes = settled.sessionAes;
        return Response.json({
          messages: [pack(key, row.topic, {
            type: 'wc_session_settle', proposalId: proposal.id,
            responderPublicKey: settled.responderPublicKey,
            mlKemCiphertext: settled.mlKemCiphertext,
            e2eKeySep: 'hkdf-v4',
            accounts: ['fortitude:4134:' + funds[0].to], chains: ['fortitude:4134'], walletMeta: { url: wallet }
          }, '10', 'settle-1')]
        });
      }
      pollCursors.push(row.afterSk ?? null);
      if (stage === 1) return Response.json({ messages: [stage1Resp] });
      if (stage === 2) {
        const mutatedReplay = { ...stage1Resp, id: 'mutated-outer-id-999', sk: '150' };
        return Response.json({ messages: [mutatedReplay, validResp] });
      }
      const mutatedRespReplay = { ...stage2Resp, id: 'mutated-resp-id-999', sk: '120' };
      return Response.json({ messages: [mutatedRespReplay, validResp] });
    } else if (url.endsWith('/ack')) {
      ackedSks.push(...row.sks);
    }
    return Response.json({});
  };
  const wc = await pair(launch, pin);
  await assert.rejects(wc.release(0), /Honeypot declined/);
  assert.equal(await wc.release(0), 'ee'.repeat(32));
  assert.equal(await wc.release(1), 'ff'.repeat(32));
  assert.deepEqual(pollCursors, [null, '200', '200']);
  assert.ok(!ackedSks.includes('150') && !ackedSks.includes('120'), 'mutated-row.id replays must never be re-acked');
  await wc.disconnect();
});

test('peer wc_session_delete immediately deactivates session and triggers onDisconnect (DOCS-010)', async t => {
  const old = global.fetch;
  global.location = { origin: 'https://vesting.fortitude.grexie.com' };
  t.after(() => { global.fetch = old; delete global.location; });
  let sent, key, sessionTopic, sessionAes, proposal, deleteMsg, fetchCountAfterDelete = 0, deleted = false, onDisconnectCalls = 0;
  const wallet = 'https://honeypot.grexie.com';
  const launch = link => {
    const uri = new URLSearchParams(new URL(link).hash.slice(1)).get('wc');
    key = Buffer.from(new URLSearchParams(uri.split('?')[1]).get('symKey'), 'hex');
    proposal = unpack(key, sent);
  };
  global.fetch = async (url, opts) => {
    if (deleted) fetchCountAfterDelete++;
    const row = JSON.parse(opts.body);
    if (url.endsWith('/publish')) {
      sent = row;
      if (sessionTopic && row.topic === sessionTopic) {
        const body = unpack(sessionAes, row);
        if (body.type === 'wc_session_request') {
          deleteMsg = pack(sessionAes, row.topic, { type: 'wc_session_delete', reason: 'peer' }, '300', 'del-1');
        }
      }
    } else if (url.endsWith('/poll')) {
      if (row.topic === hash(key)) {
        const settled = await settleHybrid(proposal, row.topic);
        sessionTopic = settled.sessionTopic;
        sessionAes = settled.sessionAes;
        return Response.json({
          messages: [pack(key, row.topic, {
            type: 'wc_session_settle', proposalId: proposal.id,
            responderPublicKey: settled.responderPublicKey,
            mlKemCiphertext: settled.mlKemCiphertext,
            e2eKeySep: 'hkdf-v4',
            accounts: ['fortitude:4134:' + funds[0].to], chains: ['fortitude:4134'], walletMeta: { url: wallet }
          }, '10', 'settle-1')]
        });
      }
      return Response.json({ messages: [deleteMsg] });
    }
    return Response.json({});
  };
  const wc = await pair(launch, pin, funds, { onDisconnect: () => { onDisconnectCalls++; } });
  await assert.rejects(wc.release(0), /Honeypot disconnected/);
  assert.equal(onDisconnectCalls, 1);
  deleted = true;
  await assert.rejects(wc.release(0), /Unable to verify/);
  assert.equal(fetchCountAfterDelete, 0, 'inactive session must fail locally without network calls');
});

test('decodeFort1Hex enforces full Bech32m checksum and rejects mixed case (DOCS-010)', () => {
  assert.equal(decodeFort1Hex(MAINNET_DAO_CONTRACT), MAINNET_DAO_ADDRESS_HEX);
  assert.equal(decodeFort1Hex(MARANAIA_DAO_CONTRACT), MARANAIA_DAO_ADDRESS_HEX);
  assert.equal(decodeFort1Hex(MARANAIA_DAO_CONTRACT.toUpperCase()), MARANAIA_DAO_ADDRESS_HEX);
  // Single-character mutation must fail Bech32m checksum
  const mutated = MARANAIA_DAO_CONTRACT.slice(0, -1) + (MARANAIA_DAO_CONTRACT.endsWith('h') ? 'q' : 'h');
  assert.equal(decodeFort1Hex(mutated), null);
  // Mixed case must fail BIP-350
  assert.equal(decodeFort1Hex('Fort1' + MARANAIA_DAO_CONTRACT.slice(5)), null);
});

test('Withdraw and Release to DAO are visible to Grexie Development, and Release to DAO also to DAO authority/voters', async () => {
  const dao = MARANAIA_NETWORK.daoContract;
  const authRaw = 'c9db4d5605168a31b777b023695c733bfd76782e1139e1392c65073beccbb60d';
  const voterRaw = '11'.repeat(32);
  const randomRaw = '22'.repeat(32);
  const authTag40Hex = Buffer.from(deriveTag40(authRaw, 4314, dao)).toString('hex');
  const voterTag40Hex = Buffer.from(deriveTag40(voterRaw, 4314, dao)).toString('hex');
  const randomTag40Hex = Buffer.from(deriveTag40(randomRaw, 4314, dao)).toString('hex');
  const voterFt1 = formatTag40(voterRaw, 4314, dao);

  assert.equal(SEL_EFFECTIVE_VOTING_POWER, 'ee3cc61a');

  const mockDaoRead = (path, body) => {
    assert.equal(path, 'call');
    assert.equal(body.to, dao);
    if (body.data_hex === SEL_GRANT_AUTHORITY) return { output_hex: authTag40Hex };
    if (body.data_hex === SEL_BOOTSTRAP_MODE) return { output_hex: '01' };
    if (body.data_hex === SEL_EFFECTIVE_VOTING_POWER + voterTag40Hex) return { output_hex: amount(10_000n) };
    if (body.data_hex === SEL_EFFECTIVE_VOTING_POWER + randomTag40Hex) return { output_hex: amount(0n) };
    throw new Error('unexpected call ' + body.data_hex);
  };

  // 1. Disconnected: zero buttons visible
  assert.deepEqual(maranaiaFunds.map(f => canTriggerFund(f, null, null)), [false, false, false, false, false]);

  // 2. Unrelated signed-in account: zero buttons visible
  const unrelatedSess = {
    account: 'fort1' + 'q'.repeat(58),
    shieldedRecipientHash: '00'.repeat(32),
    contractTags: { [dao]: randomRaw },
  };
  const unrelatedDao = await fetchDaoAccess(MARANAIA_NETWORK, unrelatedSess, mockDaoRead);
  assert.deepEqual(
    maranaiaFunds.map(f => canTriggerFund(f, unrelatedSess, unrelatedDao)),
    [false, false, false, false, false]
  );

  // 3. Grexie Development Treasury account: Withdraw AND all 4 Release to DAO buttons visible
  const grexieSess = {
    account: 'fort1' + 'p'.repeat(58),
    shieldedDisplayId: maranaiaFunds[0].displayId,
    shieldedRecipientHash: maranaiaFunds[0].recipientHash,
    contractTags: { [dao]: randomRaw },
  };
  const grexieDao = await fetchDaoAccess(MARANAIA_NETWORK, grexieSess, mockDaoRead);
  assert.deepEqual(
    maranaiaFunds.map(f => canTriggerFund(f, grexieSess, grexieDao)),
    [true, true, true, true, true]
  );

  // 4. Separate Grants DAO grantAuthority account: ONLY Roles 1-4 Release to DAO visible
  const daoAuthSess = {
    account: 'fort1' + 'z'.repeat(58),
    shieldedRecipientHash: 'ff'.repeat(32),
    contractTag40s: { [dao]: formatTag40(authRaw, 4314, dao) },
  };
  const daoAuth = await fetchDaoAccess(MARANAIA_NETWORK, daoAuthSess, mockDaoRead);
  assert.deepEqual(
    maranaiaFunds.map(f => canTriggerFund(f, daoAuthSess, daoAuth)),
    [false, true, true, true, true]
  );

  // 5. Active Grants DAO voter (effectiveVotingPower(tag40) > 0): ONLY Roles 1-4 Release to DAO visible
  const voterSess = {
    account: 'fort1' + 'r'.repeat(58),
    shieldedRecipientHash: 'ee'.repeat(32),
    contractTag40s: { [dao]: voterFt1 },
  };
  const voterDao = await fetchDaoAccess(MARANAIA_NETWORK, voterSess, mockDaoRead);
  assert.deepEqual(
    maranaiaFunds.map(f => canTriggerFund(f, voterSess, voterDao)),
    [false, true, true, true, true]
  );

  // 6. DOCS-010: fetchDaoAccess fails closed on split-head OR omitted height/state_root when expectedHead is provided
  const verifiedHead = { height: 500, stateRoot: 'ab'.repeat(32) };
  await assert.rejects(
    fetchDaoAccess(
      MARANAIA_NETWORK,
      daoAuthSess,
      (p, b) => ({ ...mockDaoRead(p, b), height: 501, state_root: 'cd'.repeat(32) }),
      verifiedHead
    )
  );
  await assert.rejects(
    fetchDaoAccess(MARANAIA_NETWORK, daoAuthSess, mockDaoRead, verifiedHead),
    'omitted height/state_root must fail closed when expectedHead is provided'
  );
  const pinnedDao = await fetchDaoAccess(
    MARANAIA_NETWORK,
    daoAuthSess,
    (p, b) => ({ ...mockDaoRead(p, b), height: 500, state_root: 'ab'.repeat(32) }),
    verifiedHead
  );
  assert.equal(pinnedDao.isGrantAuthority, true);

  // 7. Grexie Development Treasury fallback matching (by displayId, raw tag, or ft1... tag40)
  assert.equal(
    isGrexieTreasurySession({
      account: 'fort1' + 'q'.repeat(58),
      contractTags: { [dao]: GREXIE_MARANAIA_AUTHORITY_TAG },
    }),
    true
  );
  assert.equal(
    isGrexieTreasurySession({
      account: 'fort1' + 'q'.repeat(58),
      contractTag40s: { [MARANAIA_ADVISORY_POOL]: MARANAIA_ADVISORY_ADMIN_TAG40 },
    }),
    true
  );
  assert.equal(
    isGrexieTreasurySession({
      account: 'fort1' + 'q'.repeat(58),
      shieldedDisplayId: maranaiaFunds[0].displayId,
    }),
    true
  );
  // Mismatching recipientHash must still reject even if a tag is present
  assert.equal(
    isGrexieTreasurySession({
      account: 'fort1' + 'q'.repeat(58),
      shieldedRecipientHash: 'ff'.repeat(32),
      contractTags: { [dao]: GREXIE_MARANAIA_AUTHORITY_TAG },
    }),
    false
  );
});

test('snapshot retries cleanly when chain head advances mid-hydration while rejecting tampered responses', async () => {
  let height = 123;
  let statusCalls = 0;
  const baseRead = makeRead(pin, funds, TERM_10Y / 2n);
  const advancingRead = (path, body) => {
    const res = baseRead(path, body);
    if (path === 'status') {
      statusCalls++;
      // Advance finalized head after the first status check so end.height > head.height on attempt 1
      if (statusCalls === 2) height = 124;
    }
    if (res && typeof res === 'object' && 'height' in res) {
      return { ...res, height, finalized_height: height };
    }
    return res;
  };
  const verified = await snapshot(pin, advancingRead, funds);
  assert.equal(verified.height, 124);
  assert.equal(verified.rows.length, 5);
});

test('WALLET-007: replayed ciphertext with sk="~~~~" cannot poison afterSk, disconnect() aborts polling, and classical downgrade is rejected', async t => {
  const old = global.fetch;
  global.location = { origin: 'https://vesting.fortitude.grexie.com' };
  t.after(() => { global.fetch = old; delete global.location; });

  // 1. Classical downgrade without mlKemCiphertext must fail closed
  {
    let sent, key, proposal;
    global.fetch = async (url, opts) => {
      const row = JSON.parse(opts.body);
      if (url.endsWith('/publish')) {
        sent = row;
      } else if (url.endsWith('/poll')) {
        const peer = await crypto.subtle.generateKey('X25519', false, ['deriveBits']);
        return Response.json({
          messages: [pack(key, row.topic, {
            type: 'wc_session_settle', proposalId: proposal.id,
            responderPublicKey: Buffer.from(await crypto.subtle.exportKey('raw', peer.publicKey)).toString('hex'),
            accounts: ['fortitude:4134:' + funds[0].to], chains: ['fortitude:4134'],
            walletMeta: { url: 'https://honeypot.grexie.com' },
          }, '10', 'settle-downgrade')],
        });
      }
      return Response.json({});
    };
    const launch = link => {
      const uri = new URLSearchParams(new URL(link).hash.slice(1)).get('wc');
      key = Buffer.from(new URLSearchParams(uri.split('?')[1]).get('symKey'), 'hex');
      proposal = unpack(key, sent);
    };
    await assert.rejects(pair(launch, pin));
  }

  // 2. Replayed ciphertext with sk="~~~~" must NOT poison chan.afterSk, and disconnect() must abort in-flight polling immediately
  let sent, key, sessionTopic, sessionAes, proposal, resp1, resp2, reqCount = 0;
  const pollCursors = [];
  let release2Aborted = false;
  const launch = link => {
    const uri = new URLSearchParams(new URL(link).hash.slice(1)).get('wc');
    key = Buffer.from(new URLSearchParams(uri.split('?')[1]).get('symKey'), 'hex');
    proposal = unpack(key, sent);
  };
  global.fetch = async (url, opts) => {
    const row = JSON.parse(opts.body);
    if (url.endsWith('/publish')) {
      sent = row;
      if (sessionTopic && row.topic === sessionTopic) {
        const body = unpack(sessionAes, row);
        if (body.type === 'wc_session_request') {
          reqCount++;
          if (reqCount === 1) {
            resp1 = pack(sessionAes, row.topic, { type: 'wc_session_response', id: body.id, result: '11'.repeat(32) }, '99', 'r-1');
          } else if (reqCount === 2) {
            resp2 = pack(sessionAes, row.topic, { type: 'wc_session_response', id: body.id, result: '22'.repeat(32) }, '100', 'r-2');
          }
        }
      }
      return Response.json({});
    }
    if (url.endsWith('/poll')) {
      if (row.topic === hash(key)) {
        const settled = await settleHybrid(proposal, row.topic);
        sessionTopic = settled.sessionTopic;
        sessionAes = settled.sessionAes;
        return Response.json({
          messages: [pack(key, row.topic, {
            type: 'wc_session_settle', proposalId: proposal.id,
            responderPublicKey: settled.responderPublicKey,
            mlKemCiphertext: settled.mlKemCiphertext,
            e2eKeySep: 'hkdf-v4',
            accounts: ['fortitude:4134:' + funds[0].to], chains: ['fortitude:4134'],
            walletMeta: { url: 'https://honeypot.grexie.com' },
          }, '10', 'settle-pq')],
        });
      }
      pollCursors.push(row.afterSk ?? null);
      if (reqCount === 1) return Response.json({ messages: [resp1] });
      if (reqCount === 2) {
        // Replay resp1 with sk="~~~~" alongside resp2 with sk="100"
        const poisonedReplay = { ...resp1, sk: '~~~~' };
        return Response.json({ messages: [poisonedReplay, resp2] });
      }
      // reqCount === 3: hang until AbortSignal fires from disconnect()
      return new Promise((_, reject) => {
        if (opts.signal?.aborted) {
          release2Aborted = true;
          reject(new Error('Aborted'));
          return;
        }
        opts.signal?.addEventListener('abort', () => {
          release2Aborted = true;
          reject(new Error('Aborted'));
        }, { once: true });
      });
    }
    return Response.json({});
  };

  const wc = await pair(launch, pin);
  assert.equal(wc.e2eSuite, 'x25519-mlkem1024');
  assert.equal(await wc.release(0), '11'.repeat(32));
  assert.equal(await wc.release(1), '22'.repeat(32));
  // Cursor progressed numerically from '99' to '100' (not poisoned by '~~~~')
  assert.deepEqual(pollCursors, [null, '99']);

  // Trigger reqCount=3 and immediately call disconnect() — AbortController must cancel polling immediately
  const pendingAssertion = assert.rejects(wc.release(2), /disconnected|Aborted/i);
  await new Promise(r => setTimeout(r, 20));
  await wc.disconnect();
  await pendingAssertion;
  assert.equal(release2Aborted, true);
});

test('WALLET-005: ML-KEM-1024 decapsulate enforces FIPS 203 §7.3 H(ekPke)==h & modulus < 3329 and wallet.js enforces HKDF-v4 key separation', () => {
  const walletSrc = readFileSync(new URL('../public/wallet.js', import.meta.url), 'utf8');
  assert.ok(!walletSrc.includes('v2-hkdf'), 'dead unused v2-hkdf branch must be removed from wallet.js');
  assert.ok(
    walletSrc.includes('honeypot:wc:e2e:pq-v4:enc') &&
      walletSrc.includes('honeypot:wc:e2e:pq-v4:topic') &&
      walletSrc.includes('honeypot:wc:e2e:pq-v4:auth'),
    'wallet.js must derive strictly separated HKDF-SHA-256 enc, topic, and auth session keys'
  );
  assert.ok(!walletSrc.includes('channel(sessionBytes)'), 'wallet.js must never reuse raw sessionBytes across AES/topic/auth');

  const kp = mlKem1024Keygen();
  const { cipherText, sharedSecret } = mlKem1024Encapsulate(kp.publicKey);
  const decapped = mlKem1024Decapsulate(cipherText, kp.secretKey);
  assert.deepEqual(decapped, sharedSecret);

  // Flip 1 byte of embedded hash h (dk[3104..3136]) -> MUST throw per FIPS 203 §7.3
  const badHashDk = kp.secretKey.slice();
  badHashDk[3104] ^= 0x01;
  assert.throws(
    () => mlKem1024Decapsulate(cipherText, badHashDk),
    /embedded hash mismatch/i
  );

  // Non-canonical 12-bit coefficient (>= 3329) in dkPke -> MUST throw
  const badDkPke = kp.secretKey.slice();
  badDkPke[0] = 0xff;
  badDkPke[1] |= 0x0f; // coeff 0 = 0xfff = 4095 >= 3329
  assert.throws(
    () => mlKem1024Decapsulate(cipherText, badDkPke),
    /non-canonical dkPke/i
  );

  // Non-canonical 12-bit coefficient (>= 3329) in ekPke (even with recomputed SHA3-256 hash) -> MUST throw
  const badEkPke = kp.secretKey.slice();
  badEkPke[1536] = 0xff;
  badEkPke[1537] |= 0x0f; // coeff 0 of ekPke = 4095 >= 3329
  const recomputedH = createHash('sha3-256').update(badEkPke.subarray(1536, 3104)).digest();
  badEkPke.set(recomputedH, 3104);
  assert.throws(
    () => mlKem1024Decapsulate(cipherText, badEkPke),
    /non-canonical ekPke/i
  );
});

test('WALLET-008 & DOCS-004: networkEpoch and monotonic selectionGen guards in view.js prevent mid-flight pair/release/disconnect races', () => {
  const viewSrc = readFileSync(new URL('../public/view.js', import.meta.url), 'utf8');
  assert.match(viewSrc, /let\s+networkEpoch\s*=\s*0/);
  assert.match(viewSrc, /let\s+selectionGen\s*=\s*0/);
  assert.match(viewSrc, /\+\+selectionGen/);
  assert.match(viewSrc, /selectionGen\s*!==\s*myGen/);
  assert.match(viewSrc, /\+\+networkEpoch/);
  assert.match(viewSrc, /networkEpoch\s*!==\s*myEpoch/);
  assert.match(viewSrc, /networkEpoch\s*!==\s*expectedEpoch/);
});

test('WALLET-003 & PRIVACY-001: vesting enforces strict script-src self, zero third-origin <script> tags, plain Support link, and disabled replay', () => {
  const phSrc = readFileSync(new URL('../public/posthog.js', import.meta.url), 'utf8');
  const cgSrc = readFileSync(new URL('../public/console-guard.js', import.meta.url), 'utf8');
  const htmlSrc = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const viewSrc = readFileSync(new URL('../public/view.js', import.meta.url), 'utf8');
  const libSrc = readFileSync(new URL('../src/lib.rs', import.meta.url), 'utf8');
  const csp = libSrc.match(/^const VESTING_CSP: &str = "([^"]+)";$/m)?.[1] || '';

  assert.ok(htmlSrc.includes('<meta name="posthog-disable-replay" content="true">'));
  assert.ok(htmlSrc.includes('<script src="/console-guard.js"></script>'));
  assert.ok(htmlSrc.includes('<script defer src="/posthog.js"></script>'));
  assert.ok(!htmlSrc.includes('hello.grexie.com/support.js'), 'vesting must not load external support.js');
  assert.ok(
    htmlSrc.includes('<a href="https://hello.grexie.com" target="_blank" rel="noopener noreferrer">Support</a>'),
    'vesting must provide plain external Support link'
  );
  // Zero third-origin <script> tags anywhere in vesting/public/index.html
  const scriptTags = [...htmlSrc.matchAll(/<script\b[^>]*>/gi)];
  assert.ok(scriptTags.length > 0);
  for (const [tag] of scriptTags) {
    const srcMatch = tag.match(/\bsrc="([^"]+)"/i);
    assert.ok(srcMatch, `vesting script tag must not be inline: ${tag}`);
    const src = srcMatch[1];
    assert.ok(src.startsWith('/') && !src.startsWith('//'), `vesting must not include third-origin script: ${src}`);
  }
  for (const idAttr of ['id="notice"', 'id="confirm"', 'id="dialogTitle"', 'id="detail"', 'id="destination"']) {
    const line = htmlSrc.split('\n').find(l => l.includes(idAttr)) || '';
    assert.ok(line.includes('ph-no-capture') && line.includes('data-pii="true"'), `vesting ${idAttr} must be marked ph-no-capture + data-pii`);
  }
  assert.ok(viewSrc.includes('ph-no-capture') && viewSrc.includes('data-pii'));
  assert.ok(csp.includes("style-src 'self';"));
  assert.ok(csp.includes("script-src 'self';"));
  assert.ok(!csp.includes('hello.grexie.com'));
  assert.ok(!csp.includes('p.grexie.com'));
  assert.ok(csp.includes("worker-src 'self';") && !csp.includes('blob:'));
  assert.ok(!csp.includes('us.i.posthog.com') && !csp.includes('us-assets.i.posthog.com'));
  assert.ok(!csp.includes('unsafe-inline'));
  assert.ok(phSrc.includes('disable_session_recording: true'));
  assert.ok(phSrc.includes('disable_external_dependency_loading: true'));
  assert.ok(phSrc.includes('maskTextSelector: "*"'));
  assert.ok(phSrc.includes('recordConsoleLogs: false'));
  assert.ok(phSrc.includes('disable_surveys: true'));
  assert.ok(phSrc.includes('mask_all_text: true'));
  assert.ok(phSrc.includes('mask_all_element_attributes: true'));
  assert.ok(phSrc.includes('mask_personal_data_properties: true'));
  assert.ok(!phSrc.includes('$pageview') && !phSrc.includes('.identify(') && !/phc_[A-Za-z0-9]/.test(phSrc) && !phSrc.includes('p.grexie.com') && !phSrc.includes('us.posthog.com'));

  // Console PII guard redacts sensitive tokens/addresses while keeping subsystem & status
  const logged = [];
  const fakeCon = { log: (...a) => logged.push(a), info: () => {}, debug: () => {}, warn: () => {}, error: (...a) => logged.push(a) };
  const cgGlobal = { console: fakeCon, URL, globalThis: {} };
  cgGlobal.globalThis = cgGlobal;
  vm.runInNewContext(cgSrc, cgGlobal);
  fakeCon.error('[vesting:wallet] relay error', { status: 502, code: -32001, wallet: 'fort1secret12345678901234567890', uri: 'wc:topic@2?symKey=secret' });
  assert.equal(logged[0][0], '[vesting:wallet] relay error');
  assert.equal(logged[0][1].status, 502);
  assert.equal(logged[0][1].code, -32001);
  assert.equal(logged[0][1].wallet, '[redacted]');
  assert.equal(logged[0][1].uri, '[redacted]');

  // On vesting (both hostname `vesting.*` and `<meta name="posthog-disable-replay" content="true">`):
  // external PostHog script loading and `window.__grexieSupportReplay` MUST be disabled!
  for (const [host, hasMeta] of [
    ['vesting.fortitude.grexie.com', true],
    ['vesting.fortitude.grexie.com', false],
    ['localhost', true],
  ]) {
    const vestAppended = [];
    const vestWin = { location: { hostname: host, href: `https://${host}/`, pathname: '/' } };
    const vestDoc = {
      querySelector: (sel) => {
        if (hasMeta && sel.includes('posthog-disable-replay')) return { getAttribute: () => 'true' };
        if (sel.includes('posthog-token')) return { getAttribute: () => 'phc_vesting_test_1' };
        if (sel.includes('posthog-host')) return { getAttribute: () => 'https://p.grexie.com' };
        return null;
      },
      createElement: () => ({ addEventListener() {} }),
      head: { appendChild: (el) => vestAppended.push(el) },
    };
    vm.runInNewContext(phSrc, { document: vestDoc, window: vestWin, URL, URLSearchParams });
    assert.equal(vestAppended.length, 0, `vesting (${host}, meta=${hasMeta}) must not inject external PostHog script`);
    assert.equal(vestWin.__grexieSupportReplay, undefined, `vesting (${host}, meta=${hasMeta}) must disable __grexieSupportReplay`);
  }

  // On non-vesting hosts without disable-replay meta, shared posthog.js keeps hardened privacy defaults
  const appended = [];
  let initCfg = null;
  const win = {
    location: { hostname: 'fortitude.grexie.com', href: 'https://fortitude.grexie.com/', pathname: '/' },
    posthog: {
      init: (_t, cfg) => { initCfg = cfg; },
      startSessionRecording: () => {},
      stopSessionRecording: () => {},
      sessionRecordingStarted: () => false,
      get_session_id: () => 'main_sess_1',
      get_session_replay_url: () => 'https://us.posthog.com/project/1/replay/main_sess_1',
    },
  };
  const docSet = {
    querySelector: (sel) => {
      if (sel.includes('posthog-token')) return { getAttribute: () => 'phc_main_test_1' };
      if (sel.includes('posthog-ui-host')) return { getAttribute: () => 'https://us.posthog.com' };
      if (sel.includes('posthog-host')) return { getAttribute: () => 'https://p.grexie.com' };
      return null;
    },
    createElement: () => ({ listeners: {}, addEventListener(ev, fn) { this.listeners[ev] = fn; } }),
    head: { appendChild: (el) => appended.push(el) },
  };
  vm.runInNewContext(phSrc, { document: docSet, window: win, URL, URLSearchParams });
  assert.equal(appended.length, 1);
  assert.equal(appended[0].src, 'https://p.grexie.com/static/array.js');
  appended[0].listeners.load();
  assert.equal(initCfg.api_host, 'https://p.grexie.com');
  assert.equal(initCfg.ui_host, 'https://us.posthog.com');
  assert.equal(initCfg.disable_session_recording, true);
  assert.equal(initCfg.disable_external_dependency_loading, true);
  assert.equal(initCfg.enable_recording_console_log, false);
  assert.equal(initCfg.disable_surveys, true);
  assert.equal(initCfg.mask_all_text, true);
  assert.equal(initCfg.mask_all_element_attributes, true);
  assert.equal(initCfg.mask_personal_data_properties, true);
  assert.equal(initCfg.session_recording.maskAllInputs, true);
  assert.equal(initCfg.session_recording.maskTextSelector, '*');
  assert.equal(initCfg.session_recording.recordConsoleLogs, false);
  assert.equal(initCfg.session_recording.recordHeaders, false);
  assert.equal(initCfg.session_recording.recordBody, false);
  assert.equal(initCfg.session_recording.recordCrossOriginIframes, false);
  const scrubbed = initCfg.before_send({
    event: '$pageview',
    properties: {
      $current_url: 'https://vesting.fortitude.grexie.com/?tab=grexie&pin=9999&wallet=fort1abc12345678901234567890#wc:abc@2',
      wallet: 'fort1qqqqqqqqqqqqqqqqqqqqqqqqqqqqq',
      email: 'alice@grexie.com',
    },
  });
  assert.equal(scrubbed.properties.$current_url, 'https://vesting.fortitude.grexie.com/?tab=grexie');
  assert.equal(scrubbed.properties.wallet, '[redacted-address]');
  assert.equal(scrubbed.properties.email, '[redacted-email]');
});


test('GrexieVestingPool v0.9.4 tag40: Rust parity, verified pool/DAO ft1 vectors, 193B poolInfo, batch codecs, strict cross-pool/chain rejection, and deep-link generator', async () => {
  const {
    sha3_256,
    SEL_POOL_INFO,
    SEL_LIST_GRANTS,
    SEL_TRANSFER_ADMIN,
    SEL_ACCEPT_ADMIN,
    SEL_ADD_BY_ADDRESS,
    SEL_ADD_BY_TAG,
    SEL_ADD_BATCH,
    SEL_REMOVE_BENEFICIARY,
    SEL_BIND_WALLET,
    SEL_CLAIM_VESTED,
    SEL_BIND_AND_CLAIM,
    SEL_BOUND_TAG_OF,
    decodePoolInfo,
    decodeListGrants,
    computeGrantVested,
    parseBeneficiaryIdentifier,
    parseSpreadsheetRows,
    buildTag40RequestLink,
    encodeAddByAddress,
    encodeAddByTag,
    encodeAddBeneficiariesBatch,
    encodeClaimVested,
    encodeBindAndClaimVested,
    buildPoolBindMessage,
    formatGrantsExport,
    fetchBoundTag,
    SEALED_ENVELOPE_BYTES,
  } = await import('../public/pools.js');
  const {
    ADVISORY_POOL_CAP,
    INVESTOR_POOL_CAP,
    POOL_CLIFF_30D,
    TERM_4Y,
    TERM_180D,
    MARANAIA_ADVISORY_POOL_HEX,
    MARANAIA_INVESTOR_POOL_HEX,
  } = await import('../public/chain.js');

  // 0. Pin Maranaia Chain 4314 v0.9.5 final genesis hash, allocations root, code hashes, and exact GrexieVestingPool selectors
  assert.equal(MARANAIA_NETWORK.genesisHash, 'c75bd28546165c461e1d2d49f44cfd314a4e84cbd72f27852d20c3012bd5f5c7');
  assert.equal(MARANAIA_NETWORK.allocationsRoot, '4f415fce0b83400ea5f98136779969e00de39e0bc4a63133177c9ebaf0995dc8');
  assert.equal(MARANAIA_NETWORK.genesisFileSha256, '7cdb41e21d4485f9b079a2ff9f309f71a708cc85409fced966609eb116d8d854');
  assert.equal(MARANAIA_NETWORK.codeHash, '5c9dc91d7d203b3e6e0ce76c962610d0ee1850c7821dff6a96dedf562d4358bb');
  assert.equal(MARANAIA_NETWORK.poolCodeHash, '0b9b7b1b6361832ff0497d22af0299a35163c0c177f8b6fbf8151f67b95999ba');
  assert.equal(MARANAIA_NETWORK.liquidityPoolCodeHash, 'eb988468b3f761c4b1d80679e823c2cf080fc22c641125b26f435aa354981f5e');
  assert.equal(MARANAIA_NETWORK.block0CodeHashes.FortitudeGrantsDAO, '9d8d394e5be7689b06d2b5e1c95f0be132b4db63555f38043a998269e1f65006');
  assert.equal(MARANAIA_NETWORK.block0CodeHashes.FortitudeBugBountyPayout, 'c8e0660bc4ede90f850ff7746280727c967d8a4b1a6ec4a3f4fe3df50a3ed20f');
  assert.equal(MARANAIA_NETWORK.block0CodeHashes.GrexieAuthorityRegistry, '8f87dcfb5bb3458775bf46404f094bfe8a15ba3e6f71f3e4d4961e588edaffe7');
  assert.equal(MARANAIA_NETWORK.genesisMs, 1798794000000);
  assert.equal(SEL_TRANSFER_ADMIN, '25e34ebb');
  assert.equal(SEL_ACCEPT_ADMIN, 'e162ada1');
  assert.equal(SEL_ADD_BY_ADDRESS, 'cb36a1c2');
  assert.equal(SEL_ADD_BY_TAG, '589076ad');
  assert.equal(SEL_ADD_BATCH, 'd113cae2');
  assert.equal(SEL_REMOVE_BENEFICIARY, '1fb4a634');
  assert.equal(SEL_BIND_WALLET, '0a72d787');
  assert.equal(SEL_CLAIM_VESTED, 'e4530fe0');
  assert.equal(SEL_BIND_AND_CLAIM, '66fd7de5');
  assert.equal(SEL_POOL_INFO, '7d02e6c7');
  assert.equal(SEL_BOUND_TAG_OF, '527b66f8');
  assert.equal(SEL_LIST_GRANTS, '7b132084');

  // 1. Pure-JS FIPS 202 SHA3-256 matches Node OpenSSL bit-for-bit across empty, short, and multi-block inputs!
  for (const input of [
    '',
    'fort:tag40:v1:',
    'fort:pool:bind:v1:',
    'a'.repeat(135),
    'a'.repeat(136),
    'a'.repeat(137),
    'fort:4314:fip101:advisory:v1:',
    'fort:4314:fip101:investor:v1:',
    'fort:4134:fip101:advisory:v1:',
    'fort:4134:fip101:investor:v1:',
    'x'.repeat(500),
  ]) {
    const got = Buffer.from(sha3_256(input)).toString('hex');
    const exp = createHash('sha3-256').update(input).digest('hex');
    assert.equal(got, exp, `SHA3-256 mismatch for len=${input.length}`);
  }
  assert.equal(Buffer.from(sha3_256('fort:4314:fip101:advisory:v1:')).toString('hex'), MARANAIA_ADVISORY_POOL_HEX);
  assert.equal(Buffer.from(sha3_256('fort:4314:fip101:investor:v1:')).toString('hex'), MARANAIA_INVESTOR_POOL_HEX);

  // 2. Ground-truth Rust fort-crypto/src/tag40.rs parity across all 4 verified Pool addresses + DAO!
  const verifiedAdminVectors = [
    [4314, MARANAIA_ADVISORY_POOL, 'fort1gwf3n5e83anvjfshezm6emh8lvye54acydph3plw5q08v8q6gasqzww66g', MARANAIA_ADVISORY_ADMIN_TAG40, 'ft1bpbohigc6fh1t8wd9njfrlaao6lpcky4k1w04xnlsmymqbb3pup75k0j7swsse', '789deb4f44f66363ffd4063cee76172af8a68f46cdf672572172db42616ca93b'],
    [4314, MARANAIA_INVESTOR_POOL, 'fort12gnftuytx3x4ktqynkrmavq7chvpa3jpe7ceqwc0lssvcyre5d0s5arcxu', MARANAIA_INVESTOR_ADMIN_TAG40, 'ft1al93qwhnh1bds8r2crxpxftq9h9lr4twirbslp6rp8t1z05wi4y338yk7ij8hc', '6d252a3eae68c666ef4e0d242d326b4720c9da6554ca5f5caa881863d151513a'],
    [4134, MAINNET_ADVISORY_POOL, 'fort1cv77rm0pape4vwwkzjusz9mxdk2hkmkgjzvaxzgqnrj2y8543pgs4l68x3', MAINNET_ADVISORY_ADMIN_TAG40, 'ft1onmnv9pehkvlny9h9iwp5nupbz35w4er24tdrznd68tdctcvxmznqkot08pl0l', 'fe1c5e06d433180f7d0bf256a7754673c6db415831550d73e53035188b27c012'],
    [4134, MAINNET_INVESTOR_POOL, 'fort1ayt4g8ulcshgwjjwnm8r6az9ztjk5tsv8py2aaqz3967zk2j29us8rdghv', MAINNET_INVESTOR_ADMIN_TAG40, 'ft1fg1fpxwz4vue8wjhqoyyp5yogr5u0qb3a1wdtek2srp562qm149u4xupevoc21', '9f2ee95591c8bb5c1ed234218de94939cc9dd756eb7e3f4e480395417cd1df2e'],
    [4314, MARANAIA_DAO_CONTRACT, 'fort1y58r73t770q4scmjg5mr68p0gdes5qm9xvm8nwxk8cdfu7a6w4eq7a4f3h', GREXIE_MARANAIA_AUTHORITY_TAG40, 'ft15ledawwp179ydqloi8l1nprfk57qidevxc26saraespm0die6yt0z32cn04b9l', GREXIE_MARANAIA_AUTHORITY_TAG],
  ];
  for (const [cid, poolAddr, expectedAddr, constTag40, expectedTag40, rawHex] of verifiedAdminVectors) {
    assert.equal(poolAddr, expectedAddr);
    assert.equal(constTag40, expectedTag40);
    assert.equal(formatTag40(rawHex, cid, poolAddr), expectedTag40);
    const decoded = decodeTag40Base36(expectedTag40, cid, poolAddr);
    assert.equal(Buffer.from(decoded.subarray(0, 32)).toString('hex'), rawHex);
    assert.equal(encodeTag40Base36(decoded), expectedTag40);
    // Case-insensitive uppercase decode accepted
    assert.deepEqual(decodeTag40Base36(expectedTag40.toUpperCase(), cid, poolAddr), decoded);
    // Wrong chain MUST fail
    assert.throws(() => decodeTag40Base36(expectedTag40, cid === 4314 ? 4134 : 4314, poolAddr), /checksum mismatch/i);
    // Single-character flip MUST fail
    const flipped = expectedTag40.slice(0, 20) + (expectedTag40[20] === 'a' ? 'b' : 'a') + expectedTag40.slice(21);
    assert.throws(() => decodeTag40Base36(flipped, cid, poolAddr), /checksum mismatch/i);
  }
  // Cross-pool verification MUST fail
  assert.equal(verifyTag40NonZero(MARANAIA_ADVISORY_ADMIN_TAG40, 4314, MARANAIA_INVESTOR_POOL), false);
  assert.equal(verifyTag40NonZero(MARANAIA_INVESTOR_ADMIN_TAG40, 4314, MARANAIA_ADVISORY_POOL), false);
  // Zero sentinel & malformed zero rejection & 320-bit bounds
  assert.equal(formatTag40('00'.repeat(32), 4314, MARANAIA_ADVISORY_POOL), TAG40_ZERO_STR);
  assert.equal(TAG40_ZERO_STR, 'ft1' + '0'.repeat(62));
  assert.equal(verifyTag40(new Uint8Array(40), 4314, MARANAIA_ADVISORY_POOL), true);
  assert.equal(verifyTag40NonZero(new Uint8Array(40), 4314, MARANAIA_ADVISORY_POOL), false);
  const badZero = new Uint8Array(40);
  badZero[39] = 1;
  assert.equal(verifyTag40(badZero, 4314, MARANAIA_ADVISORY_POOL), false);
  const maxBytes = new Uint8Array(40).fill(0xff);
  const maxStr = encodeTag40Base36(maxBytes);
  assert.equal(maxStr.length, 65);
  assert.deepEqual(decodeTag40Base36Unchecked(maxStr), maxBytes);
  assert.throws(() => decodeTag40Base36Unchecked('ft1' + 'z'.repeat(62)), /overflows/i);
  assert.throws(() => decodeTag40Base36Unchecked('ft1short'), /65 characters/i);
  assert.throws(() => decodeTag40Base36Unchecked('ft1' + '!'.repeat(62)), /invalid base36/i);

  // 3. 193-byte poolInfo() decoder + 40-byte boundTagOf() decoder + listGrants() ft1 rendering
  const admin40 = decodeTag40Base36(MARANAIA_ADVISORY_ADMIN_TAG40, 4314, MARANAIA_ADVISORY_POOL);
  const poolInfoBuf = Buffer.alloc(193);
  let off = 0;
  poolInfoBuf.writeBigUInt64LE(4314n, off); off += 8;
  Buffer.from(MARANAIA_NETWORK.genesisHash, 'hex').copy(poolInfoBuf, off); off += 32;
  Buffer.from(admin40).copy(poolInfoBuf, off); off += 40;
  // pendingAdmin = zero sentinel [0; 40]
  off += 40;
  Buffer.from(amount(ADVISORY_POOL_CAP), 'hex').copy(poolInfoBuf, off); off += 16;
  poolInfoBuf.writeBigUInt64LE(0n, off); off += 8;
  poolInfoBuf.writeBigUInt64LE(TERM_4Y, off); off += 8;
  poolInfoBuf[off++] = 1;
  Buffer.from(amount(25_000n * UNIT), 'hex').copy(poolInfoBuf, off); off += 16;
  Buffer.from(amount(0n), 'hex').copy(poolInfoBuf, off); off += 16;
  poolInfoBuf.writeBigUInt64LE(1n, off); off += 8;
  assert.equal(off, 193);

  const decodedInfo = decodePoolInfo(poolInfoBuf.toString('hex'), MARANAIA_ADVISORY_POOL);
  assert.equal(decodedInfo.chainId, 4314);
  assert.equal(decodedInfo.adminTag40, MARANAIA_ADVISORY_ADMIN_TAG40);
  assert.equal(decodedInfo.pendingAdminTag40, TAG40_ZERO_STR);
  assert.equal(decodedInfo.unallocated, 475_000n * UNIT);
  // Old 177-byte poolInfo or wrong-pool admin tag40 MUST reject
  assert.throws(() => decodePoolInfo('00'.repeat(177), MARANAIA_ADVISORY_POOL));
  assert.throws(() => decodePoolInfo(poolInfoBuf.toString('hex'), MARANAIA_INVESTOR_POOL));

  // boundTagOf returns 40B tag40 (verifies checksum & rejects malformed zero)
  const boundOk = await fetchBoundTag(
    MARANAIA_ADVISORY_POOL,
    'aa'.repeat(32),
    () => ({ output_hex: Buffer.from(admin40).toString('hex') }),
    null,
    4314
  );
  assert.equal(boundOk.tag40, MARANAIA_ADVISORY_ADMIN_TAG40);
  assert.equal(
    await fetchBoundTag(MARANAIA_ADVISORY_POOL, 'aa'.repeat(32), () => ({ output_hex: '00'.repeat(40) }), null, 4314),
    null
  );
  await assert.rejects(
    fetchBoundTag(MARANAIA_ADVISORY_POOL, 'aa'.repeat(32), () => ({ output_hex: Buffer.from(badZero).toString('hex') }), null, 4314)
  );
  await assert.rejects(
    fetchBoundTag(MARANAIA_INVESTOR_POOL, 'aa'.repeat(32), () => ({ output_hex: Buffer.from(admin40).toString('hex') }), null, 4314)
  );

  // listGrants decodes 32B raw into canonical ft1... tag40 for idKind === 1
  const labelBytes = Buffer.from('Alice');
  const recLen = 8 + 1 + 32 + 16 + 16 + 16 + 16 + 8 + 8 + 16 + 1 + 1 + labelBytes.length;
  const lgPayload = Buffer.alloc(12 + recLen);
  lgPayload.writeBigUInt64LE(1n, 0);
  lgPayload.writeUInt32LE(1, 8);
  let lp = 12;
  lgPayload.writeBigUInt64LE(1n, lp); lp += 8;
  lgPayload[lp++] = 1; // idKind = tag40
  Buffer.from(admin40.subarray(0, 32)).copy(lgPayload, lp); lp += 32;
  Buffer.from(amount(25_000n * UNIT), 'hex').copy(lgPayload, lp); lp += 16;
  lp += 48; // claimed, vested, claimable = 0
  lgPayload.writeBigUInt64LE(1798794000000n, lp); lp += 8;
  lp += 8 + 16 + 1;
  lgPayload[lp++] = labelBytes.length;
  labelBytes.copy(lgPayload, lp);
  const lgFramed = Buffer.concat([Buffer.from([lgPayload.length & 0xff, lgPayload.length >> 8]), lgPayload]);
  const lgDecoded = decodeListGrants(lgFramed.toString('hex'), 4314, MARANAIA_ADVISORY_POOL);
  assert.equal(lgDecoded.total, 1);
  assert.equal(lgDecoded.grants[0].beneficiaryTag40, MARANAIA_ADVISORY_ADMIN_TAG40);
  assert.equal(lgDecoded.grants[0].beneficiaryDisplay, MARANAIA_ADVISORY_ADMIN_TAG40);

  // 4. Google Sheets TSV & CSV batch parsing + single identifier strict cross-pool & cross-chain rejection
  const fortB = 'fort10ukha7h8v58fdj3fp4dyjglaqd9v5zq6ncxswyj8rraf8cvks6xs8lpw5d';
  const tsv = [
    'tag40\tamount\tlabel',
    `${MARANAIA_ADVISORY_ADMIN_TAG40}\t5%\tAlice Advisor`,
    `${fortB}\t12,500.5 FORT\tBob Advisor`,
  ].join('\n');
  const parsed = parseSpreadsheetRows(tsv, ADVISORY_POOL_CAP, 4314, MARANAIA_ADVISORY_POOL);
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0].idKind, 1);
  assert.equal(parsed.rows[0].tag40, MARANAIA_ADVISORY_ADMIN_TAG40);
  assert.equal(parsed.rows[0].allocation, 25_000n * UNIT); // 5% of 500,000 FORT
  assert.equal(parsed.rows[0].label, 'Alice Advisor');
  assert.equal(parsed.rows[1].idKind, 0);
  assert.equal(parsed.rows[1].allocation, 12_500_500_000_000_000_000_000n);
  assert.equal(parsed.totalAllocation, 37_500_500_000_000_000_000_000n);

  // Single-add & batch encoders produce exact v0.9.4 selectors and 40B tag40 wire layout!
  const addTagData = encodeAddByTag(MARANAIA_ADVISORY_ADMIN_TAG40, 25_000n * UNIT, 'Alice', 4314, MARANAIA_ADVISORY_POOL);
  assert.equal(Buffer.from(addTagData.subarray(0, 4)).toString('hex'), '589076ad');
  assert.equal(addTagData.length, 4 + 40 + 16 + 2 + 5);
  assert.throws(() => encodeAddByTag(MARANAIA_INVESTOR_ADMIN_TAG40, 25_000n * UNIT, 'WrongPool', 4314, MARANAIA_ADVISORY_POOL));

  const addAddrData = encodeAddByAddress(fortB, 25_000n * UNIT, 'Bob');
  assert.equal(Buffer.from(addAddrData.subarray(0, 4)).toString('hex'), 'cb36a1c2');
  assert.equal(addAddrData.length, 4 + 32 + 16 + 2 + 3);

  const batchData = encodeAddBeneficiariesBatch(parsed.rows, 4314, MARANAIA_ADVISORY_POOL);
  assert.equal(Buffer.from(batchData.subarray(0, 4)).toString('hex'), 'd113cae2'); // addBeneficiariesBatch(bytes)
  // Row 0: idKind=1(1) + tag40(40) + alloc(16) + lblLen(1) + 13 = 71; Row 1: idKind=0(1) + addr(32) + alloc(16) + lblLen(1) + 11 = 61 -> packed=132B
  assert.equal(batchData[4] | (batchData[5] << 8), 71 + 61);
  assert.equal(batchData[6], 1); // idKind=1
  assert.equal(batchData[6 + 71], 0); // idKind=0

  // Wrong-pool, wrong-chain, bare legacy tag32, and zero sentinel MUST be rejected before signing with clear errors!
  const wrongPoolRes = parseBeneficiaryIdentifier(MARANAIA_INVESTOR_ADMIN_TAG40, 4314, MARANAIA_ADVISORY_POOL);
  assert.match(wrongPoolRes.error, /Wrong pool or chain.*Investor Pool/i);
  const wrongChainRes = parseBeneficiaryIdentifier(MAINNET_ADVISORY_ADMIN_TAG40, 4314, MARANAIA_ADVISORY_POOL);
  assert.match(wrongChainRes.error, /Wrong pool or chain.*Mainnet 4134/i);
  const legacyHexRes = parseBeneficiaryIdentifier(GREXIE_MARANAIA_AUTHORITY_TAG, 4314, MARANAIA_ADVISORY_POOL);
  assert.match(legacyHexRes.error, /tag32.*rejected.*ft1/i);
  const zeroRes = parseBeneficiaryIdentifier(TAG40_ZERO_STR, 4314, MARANAIA_ADVISORY_POOL);
  assert.match(zeroRes.error, /Zero tag40/i);

  const badBatch = parseSpreadsheetRows(
    [
      `${MARANAIA_INVESTOR_ADMIN_TAG40}\t5%\tWrongPool`,
      `${MAINNET_ADVISORY_ADMIN_TAG40}\t5%\tWrongChain`,
      `${MARANAIA_ADVISORY_ADMIN_TAG40}\t150%\tTooHigh`,
    ].join('\n'),
    ADVISORY_POOL_CAP,
    4314,
    MARANAIA_ADVISORY_POOL
  );
  assert.equal(badBatch.rows.length, 0);
  assert.equal(badBatch.errors.length, 3);

  // 5. 1-click Honeypot tag40 deep-link request generator
  const simpleLink = buildTag40RequestLink({
    contract: MARANAIA_ADVISORY_POOL,
    chainId: 4314,
    label: 'Grexie Advisory Pool',
  });
  assert.equal(simpleLink.error, undefined);
  const parsedUrl = new URL(simpleLink.url);
  assert.equal(parsedUrl.origin, 'https://honeypot.grexie.com');
  assert.equal(parsedUrl.searchParams.get('action'), 'request-tag40');
  assert.equal(parsedUrl.searchParams.get('contract'), MARANAIA_ADVISORY_POOL);
  assert.equal(parsedUrl.searchParams.get('chain'), '4314');
  assert.equal(parsedUrl.searchParams.get('label'), 'Grexie Advisory Pool');
  assert.equal(parsedUrl.searchParams.has('webhook'), false);
  assert.equal(parsedUrl.searchParams.has('state'), false);

  const fullLink = buildTag40RequestLink({
    contract: MARANAIA_INVESTOR_POOL,
    chainId: 4314,
    label: 'Grexie Investor Pool',
    webhook: 'https://ops.grexie.com/hooks/tag40',
    state: 'investor-row-42',
  });
  assert.equal(fullLink.error, undefined);
  const fullUrl = new URL(fullLink.url);
  assert.equal(fullUrl.searchParams.get('webhook'), 'https://ops.grexie.com/hooks/tag40');
  assert.equal(fullUrl.searchParams.get('state'), 'investor-row-42');

  // Reject unsafe webhook URLs
  assert.match(buildTag40RequestLink({ contract: MARANAIA_ADVISORY_POOL, chainId: 4314, label: 'Adv', webhook: 'http://evil.example/cb' }).error, /https/i);
  assert.match(buildTag40RequestLink({ contract: MARANAIA_ADVISORY_POOL, chainId: 4314, label: 'Adv', webhook: 'javascript:alert(1)' }).error, /https/i);

  // 6. Exact vesting math: Mainnet 30d cliff vs Maranaia 0d cliff, Advisory 4y vs Investor 180d, removed freeze
  const t0 = 1_800_000_000_000;
  const gAdv = { allocation: 100_000n * UNIT, startMs: t0, removed: false, frozenVested: 0n };
  assert.equal(computeGrantVested(gAdv, POOL_CLIFF_30D, TERM_4Y, t0 + Number(POOL_CLIFF_30D) - 1), 0n);
  assert.equal(
    computeGrantVested(gAdv, POOL_CLIFF_30D, TERM_4Y, t0 + Number(POOL_CLIFF_30D)),
    (100_000n * UNIT * POOL_CLIFF_30D) / TERM_4Y
  );
  assert.equal(computeGrantVested(gAdv, 0n, TERM_4Y, t0 + 3_600_000) > 0n, true); // Maranaia 0d cliff!
  assert.equal(computeGrantVested(gAdv, POOL_CLIFF_30D, TERM_4Y, t0 + Number(TERM_4Y)), 100_000n * UNIT);
  const gRemoved = { ...gAdv, removed: true, frozenVested: 25_000n * UNIT };
  assert.equal(computeGrantVested(gRemoved, POOL_CLIFF_30D, TERM_4Y, t0 + Number(TERM_4Y)), 25_000n * UNIT);

  const gInv = { allocation: 600_000n * UNIT, startMs: t0, removed: false, frozenVested: 0n };
  assert.equal(computeGrantVested(gInv, POOL_CLIFF_30D, TERM_180D, t0 + Number(POOL_CLIFF_30D) - 1), 0n);
  assert.equal(computeGrantVested(gInv, POOL_CLIFF_30D, TERM_180D, t0 + Number(POOL_CLIFF_30D)), 100_000n * UNIT);
  assert.equal(computeGrantVested(gInv, POOL_CLIFF_30D, TERM_180D, t0 + Number(TERM_180D)), 600_000n * UNIT);

  // 7. Payout slot offsets & bind message parity (raw 32B and ft1... tag40 produce identical bind digest)
  const claim = encodeClaimVested(7, 1_000n * UNIT, 'fip101:advisory:claim:7');
  assert.equal(claim.payoutSlots.length, 1);
  assert.equal(claim.payoutSlots[0].byte_offset, 30);
  assert.equal(claim.payoutSlots[0].encoding, 'fip115_sealed');
  assert.equal(claim.data.length, 30 + SEALED_ENVELOPE_BYTES);

  const bindClaim = encodeBindAndClaimVested(7, '11'.repeat(1952), '22'.repeat(3309), 1_000n * UNIT);
  assert.equal(bindClaim.payoutSlots[0].byte_offset, 4 + 8 + 2 + 1952 + 2 + 3309 + 16 + 2);
  assert.equal(bindClaim.data.length, bindClaim.payoutSlots[0].byte_offset + SEALED_ENVELOPE_BYTES);

  const bindMsgRaw = buildPoolBindMessage(4314, 'aa'.repeat(32), MARANAIA_ADVISORY_POOL_HEX, '789deb4f44f66363ffd4063cee76172af8a68f46cdf672572172db42616ca93b', 'bb'.repeat(32));
  const bindMsgFt1 = buildPoolBindMessage(4314, 'aa'.repeat(32), MARANAIA_ADVISORY_POOL_HEX, MARANAIA_ADVISORY_ADMIN_TAG40, 'bb'.repeat(32));
  assert.match(bindMsgRaw, /^fort:pool:bind:v1:[a-f0-9]{64}$/);
  assert.equal(bindMsgFt1, bindMsgRaw);

  // 8. Export TSV / CSV formatting uses canonical ft1... tag40
  const tsvOut = formatGrantsExport(
    [{
      id: 1, idKind: 1, beneficiaryId: '789deb4f44f66363ffd4063cee76172af8a68f46cdf672572172db42616ca93b',
      beneficiaryTag40: MARANAIA_ADVISORY_ADMIN_TAG40, label: 'Alice',
      allocation: 25_000n * UNIT, claimed: 0n, vestedNow: 1_000n * UNIT, claimableNow: 1_000n * UNIT,
      startMs: t0, removedAtMs: 0, frozenVested: 0n, removed: false,
    }],
    { chainId: 4314, poolCap: ADVISORY_POOL_CAP },
    'Grexie Advisory Pool',
    'tsv',
    4314,
    MARANAIA_ADVISORY_POOL
  );
  assert.ok(tsvOut.includes('Grant ID\tPool\tID Type'));
  assert.ok(tsvOut.includes('\ttag40\t' + MARANAIA_ADVISORY_ADMIN_TAG40 + '\t'));
  assert.ok(tsvOut.includes('25000') && tsvOut.includes('5%'));
  assert.equal(INVESTOR_POOL_CAP, 1_000_000n * UNIT);
  assert.equal(encodeFort1FromHex(decodeFort1Hex(fortB)), fortB);
});

test('wallet.js: fort_getTag40 RPC method, fortitudeMeta.contractTag40s, rawTag32 fallback conversion, and wrong-pool rejection', async t => {
  const old = global.fetch;
  global.location = { origin: 'https://vesting.fortitude.grexie.com' };
  t.after(() => { global.fetch = old; delete global.location; });

  const mPin = { ...MARANAIA_NETWORK };
  let sent, key, sessionTopic, sessionAes, proposal, getTagResp, getTagCalls = 0;
  const wallet = 'https://honeypot.grexie.com';
  const launch = link => {
    const uri = new URLSearchParams(new URL(link).hash.slice(1)).get('wc');
    key = Buffer.from(new URLSearchParams(uri.split('?')[1]).get('symKey'), 'hex');
    proposal = unpack(key, sent);
  };
  global.fetch = async (url, opts) => {
    const row = JSON.parse(opts.body);
    if (url.endsWith('/publish')) {
      sent = row;
      if (sessionTopic && row.topic === sessionTopic) {
        const body = unpack(sessionAes, row);
        if (body.type === 'wc_session_request' && body.method === 'fort_getTag40') {
          getTagCalls++;
          const target = body.params?.[0]?.contract;
          const result = target === MARANAIA_INVESTOR_POOL
            ? { tag40: MARANAIA_INVESTOR_ADMIN_TAG40 }
            : MARANAIA_ADVISORY_ADMIN_TAG40; // deliberately wrong tag when queried for DAO!
          getTagResp = pack(sessionAes, row.topic, { type: 'wc_session_response', id: body.id, result }, String(50 + getTagCalls), 'tg-' + getTagCalls);
        }
      }
      return Response.json({});
    }
    if (url.endsWith('/poll')) {
      if (row.topic === hash(key)) {
        const settled = await settleHybrid(proposal, row.topic);
        sessionTopic = settled.sessionTopic;
        sessionAes = settled.sessionAes;
        return Response.json({
          messages: [pack(key, row.topic, {
            type: 'wc_session_settle', proposalId: proposal.id,
            responderPublicKey: settled.responderPublicKey,
            mlKemCiphertext: settled.mlKemCiphertext,
            e2eKeySep: 'hkdf-v4',
            accounts: ['fortitude:4314:' + maranaiaFunds[0].to], chains: ['fortitude:4314'],
            walletMeta: { url: wallet },
            fortitudeMeta: {
              // Advisory provided as rawTag32 fallback -> must auto-derive canonical ft1...
              contractTags: { [MARANAIA_ADVISORY_POOL]: '789deb4f44f66363ffd4063cee76172af8a68f46cdf672572172db42616ca93b' },
              // Deliberately poisoned wrong-pool tag40 for DAO -> must be ignored!
              contractTag40s: { [MARANAIA_DAO_CONTRACT]: MARANAIA_ADVISORY_ADMIN_TAG40 },
            },
          }, '10', 'settle-tag40')],
        });
      }
      return Response.json({ messages: getTagResp ? [getTagResp] : [] });
    }
    return Response.json({});
  };

  const wc = await pair(launch, mPin, maranaiaFunds);
  assert.equal(wc.contractTag40s[MARANAIA_ADVISORY_POOL], MARANAIA_ADVISORY_ADMIN_TAG40);
  assert.equal(wc.contractTag40s[MARANAIA_DAO_CONTRACT], undefined, 'wrong-pool tag40 in fortitudeMeta must be dropped');
  // Cached advisory tag40 returns without RPC roundtrip
  assert.equal(await wc.getTag40(MARANAIA_ADVISORY_POOL), MARANAIA_ADVISORY_ADMIN_TAG40);
  assert.equal(getTagCalls, 0);
  // Missing investor tag40 fetches via fort_getTag40 and verifies checksum
  assert.equal(await wc.getTag40(MARANAIA_INVESTOR_POOL), MARANAIA_INVESTOR_ADMIN_TAG40);
  assert.equal(getTagCalls, 1);
  // Wrong-pool tag40 returned by fort_getTag40 for DAO MUST fail closed!
  await assert.rejects(wc.getTag40(MARANAIA_DAO_CONTRACT));
  await wc.disconnect();
});

test('FIP-119 FortitudeLiquidityPool: deterministic addresses, issuer tag40s, exact ABI codecs, 4-field disclosure validators, SHA3-256 verifier, and zero hardcoded venues', async () => {
  const {
    SEL_LP_POOL_INFO,
    SEL_LP_AVAILABLE_FORT,
    SEL_LP_LIST_ISSUANCES,
    SEL_LP_GET_ISSUANCE,
    SEL_LP_GET_ISSUANCE_DISCLOSURE,
    SEL_LP_ISSUE_AND_WITHDRAW,
    SEL_LP_ISSUE_TO_RECIPIENT,
    SEL_LP_CANCEL_UNCLAIMED,
    SEL_LP_CLAIM_ISSUANCE,
    SEL_LP_BIND_AND_CLAIM,
    SEL_LP_RETURN_FORT,
    SEL_LP_BOUND_TAG_OF,
    DEST_ADDRESS,
    DEST_TAG,
    DEST_DIRECT_ISSUER,
    validateGithubBlobUrl,
    validateLiquidityDisclosure,
    computeRationaleHashHex,
    verifyRationaleDocumentHash,
    parseLiquidityRecipient,
    decodeAvailableFort,
    decodeLiquidityPoolInfo,
    decodeIssuance,
    decodeIssuanceDisclosure,
    encodeListIssuances,
    decodeListIssuances,
    encodeIssueAndWithdraw,
    encodeIssueToRecipient,
    encodeCancelUnclaimedIssuance,
    encodeClaimIssuance,
    encodeBindAndClaimIssuance,
    encodeReturnFort,
    buildLiquidityBindMessage,
    fetchLiquidityPoolSnapshot,
  } = await import('../public/liquidity.js');
  const { sha3_256, SEALED_ENVELOPE_BYTES, encodeFip4String } = await import('../public/pools.js');

  // 1. Exact FIP-4 selectors matching contracts/FortitudeLiquidityPool.abi.json
  assert.equal(SEL_LP_POOL_INFO, '7d02e6c7');
  assert.equal(SEL_LP_AVAILABLE_FORT, 'c44e2b2b');
  assert.equal(SEL_LP_LIST_ISSUANCES, 'e2362df8');
  assert.equal(SEL_LP_GET_ISSUANCE, '27b973af');
  assert.equal(SEL_LP_GET_ISSUANCE_DISCLOSURE, '24e05630');
  assert.equal(SEL_LP_ISSUE_AND_WITHDRAW, '8b241973');
  assert.equal(SEL_LP_ISSUE_TO_RECIPIENT, '6979ddc2');
  assert.equal(SEL_LP_CANCEL_UNCLAIMED, '58cbdae1');
  assert.equal(SEL_LP_CLAIM_ISSUANCE, '534ac463');
  assert.equal(SEL_LP_BIND_AND_CLAIM, '22559b08');
  assert.equal(SEL_LP_RETURN_FORT, '1dc7b8a2');
  assert.equal(SEL_LP_BOUND_TAG_OF, '527b66f8');

  // 2. Deterministic Block-0 address derivation & issuer tag40 Rust parity on BOTH Mainnet 4134 & Maranaia 4314
  assert.equal(Buffer.from(sha3_256('fort:4134:fip119:liquidity:v1:')).toString('hex'), MAINNET_LIQUIDITY_POOL_HEX);
  assert.equal(Buffer.from(sha3_256('fort:4314:fip119:liquidity:v1:')).toString('hex'), MARANAIA_LIQUIDITY_POOL_HEX);
  assert.equal(encodeFort1FromHex(MAINNET_LIQUIDITY_POOL_HEX), MAINNET_LIQUIDITY_POOL);
  assert.equal(encodeFort1FromHex(MARANAIA_LIQUIDITY_POOL_HEX), MARANAIA_LIQUIDITY_POOL);
  assert.equal(MAINNET_LIQUIDITY_POOL, 'fort1tmu5mxja8grslgllewr44qfrep3jqdjmyzx64q7y4cpvrua24jtq4yvspe');
  assert.equal(MARANAIA_LIQUIDITY_POOL, 'fort1dna0l5eg33frxtcvzlmwfxhju9qlwz55rj25a78pd4fseq9mwlmqtxfjgh');
  assert.equal(formatTag40(MAINNET_LIQUIDITY_ISSUER_RAW, 4134, MAINNET_LIQUIDITY_POOL), MAINNET_LIQUIDITY_ISSUER_TAG40);
  assert.equal(formatTag40(MARANAIA_LIQUIDITY_ISSUER_RAW, 4314, MARANAIA_LIQUIDITY_POOL), MARANAIA_LIQUIDITY_ISSUER_TAG40);
  assert.equal(LIQUIDITY_POOL.mainnet.address, MAINNET_LIQUIDITY_POOL);
  assert.equal(LIQUIDITY_POOL.maranaia.address, MARANAIA_LIQUIDITY_POOL);
  assert.equal(
    isGrexieTreasurySession({
      account: 'fort1' + 'q'.repeat(58),
      contractTag40s: { [MARANAIA_LIQUIDITY_POOL]: MARANAIA_LIQUIDITY_ISSUER_TAG40 },
    }),
    true
  );

  // 3. Commit-pinned GitHub blob URL & 4-field disclosure validation (byte-for-byte with FortitudeLiquidityPool.for)
  const validUrl = 'https://github.com/grexie/fortitude/blob/0123456789abcdef0123456789abcdef01234567/disclosures/liq-001.md';
  const docText = '# Liquidity Rationale #1\nSeed initial spot market liquidity.\n';
  const docHash = computeRationaleHashHex(docText);
  assert.equal(docHash, createHash('sha3-256').update(docText).digest('hex'));
  assert.equal(verifyRationaleDocumentHash(docText, docHash).ok, true);
  assert.equal(verifyRationaleDocumentHash(docText + ' ', docHash).ok, false);
  assert.equal(validateGithubBlobUrl(validUrl).ok, true);

  for (const badUrl of [
    'http://github.com/grexie/fortitude/blob/0123456789abcdef0123456789abcdef01234567/a.md',
    'https://gitlab.com/grexie/fortitude/blob/0123456789abcdef0123456789abcdef01234567/a.md',
    'https://github.com/grexie/fortitude/blob/main/disclosures/a.md',
    'https://github.com/grexie/fortitude/tree/0123456789abcdef0123456789abcdef01234567/a.md',
    'https://github.com/grexie/fortitude/blob/0123456789ABCDEF0123456789abcdef01234567/a.md',
    'https://github.com/grexie/fortitude/blob/0123456789abcdef0123456789abcdef0123456/a.md',
    'https://github.com/grexie/fortitude/blob/0123456789abcdef0123456789abcdef01234567/a.md?raw=1',
    'https://github.com/grexie/fortitude/blob/0123456789abcdef0123456789abcdef01234567/a.md#L1',
    'https://github.com/grexie/fortitude/blob/0123456789abcdef0123456789abcdef01234567/a//b.md',
    'https://github.com/grexie/fortitude/blob/0123456789abcdef0123456789abcdef01234567/a/../b.md',
    'https://github.com/grexie/fortitude/blob/0123456789abcdef0123456789abcdef01234567/',
    'https://github.com/grexie/fortitude/blob/0123456789abcdef0123456789abcdef01234567/a.md/',
    'https://github.com/../fortitude/blob/0123456789abcdef0123456789abcdef01234567/a.md',
  ]) {
    assert.equal(validateGithubBlobUrl(badUrl).ok, false, `must reject bad rationaleUrl: ${badUrl}`);
  }

  const goodDisc = {
    kind: 1,
    venue: 'Spot Venue A',
    recipientName: 'Liquidity Desk Alpha',
    reason: '12-month order-book depth agreement',
    rationaleUrl: validUrl,
    rationaleHash: '0x' + docHash,
    amountWei: 50_000n * UNIT,
    availableFortWei: LIQUIDITY_POOL_CAP,
  };
  assert.equal(validateLiquidityDisclosure(goodDisc).ok, true);
  assert.equal(validateLiquidityDisclosure({ ...goodDisc, kind: 0 }).ok, false);
  assert.equal(validateLiquidityDisclosure({ ...goodDisc, kind: 5 }).ok, false);
  assert.equal(validateLiquidityDisclosure({ ...goodDisc, recipientName: '   ' }).ok, false);
  assert.equal(validateLiquidityDisclosure({ ...goodDisc, recipientName: 'Alpha\nDesk' }).ok, false);
  assert.equal(validateLiquidityDisclosure({ ...goodDisc, reason: '\t\n  ' }).ok, false);
  assert.equal(validateLiquidityDisclosure({ ...goodDisc, rationaleHash: '00'.repeat(32) }).ok, false);
  assert.equal(validateLiquidityDisclosure({ ...goodDisc, amountWei: 0n }).ok, false);
  assert.equal(validateLiquidityDisclosure({ ...goodDisc, amountWei: LIQUIDITY_POOL_CAP + 1n }).ok, false);

  // Wrong-pool tag40 must be rejected for Liquidity Pool recipient
  assert.match(parseLiquidityRecipient(MARANAIA_ADVISORY_ADMIN_TAG40, 4314, MARANAIA_LIQUIDITY_POOL).error, /Wrong pool/i);
  const validTagRecip = parseLiquidityRecipient(MARANAIA_LIQUIDITY_ISSUER_TAG40, 4314, MARANAIA_LIQUIDITY_POOL);
  assert.equal(validTagRecip.destKind, DEST_TAG);
  assert.equal(validTagRecip.destIdHex, MARANAIA_LIQUIDITY_ISSUER_RAW);

  // 4. Exact ABI decoders & encoders (184B poolInfo, 107B getIssuance, getIssuanceDisclosure, listIssuances, write codecs)
  const issuerBytes = decodeTag40Base36(MARANAIA_LIQUIDITY_ISSUER_TAG40, 4314, MARANAIA_LIQUIDITY_POOL);
  const pi = Buffer.alloc(184);
  let off = 0;
  pi.writeBigUInt64LE(4314n, off); off += 8;
  Buffer.from(MARANAIA_NETWORK.genesisHash, 'hex').copy(pi, off); off += 32;
  Buffer.from(issuerBytes).copy(pi, off); off += 40;
  Buffer.from(amount(500_000n * UNIT), 'hex').copy(pi, off); off += 16; // poolCap
  Buffer.from(amount(360_000n * UNIT), 'hex').copy(pi, off); off += 16; // availableFort
  Buffer.from(amount(150_000n * UNIT), 'hex').copy(pi, off); off += 16; // totalDisbursed
  Buffer.from(amount(40_000n * UNIT), 'hex').copy(pi, off); off += 16;  // totalReserved
  Buffer.from(amount(50_000n * UNIT), 'hex').copy(pi, off); off += 16;  // totalReturnedFort
  Buffer.from(amount(0n), 'hex').copy(pi, off); off += 16;              // totalCancelled
  pi.writeBigUInt64LE(1n, off); off += 8;
  assert.equal(off, 184);

  const decPi = decodeLiquidityPoolInfo(pi.toString('hex'), MARANAIA_LIQUIDITY_POOL);
  assert.equal(decPi.chainId, 4314);
  assert.equal(decPi.issuerTag40, MARANAIA_LIQUIDITY_ISSUER_TAG40);
  assert.equal(decPi.availableFort, 360_000n * UNIT);
  assert.equal(decPi.totalReturnedFort, 50_000n * UNIT);
  assert.equal(decPi.netDeployed, 100_000n * UNIT);
  assert.equal(decPi.issuanceCount, 1);
  assert.throws(() => decodeLiquidityPoolInfo(pi.toString('hex'), MAINNET_LIQUIDITY_POOL));
  assert.equal(decodeAvailableFort(amount(360_000n * UNIT)), 360_000n * UNIT);

  // getIssuance(1) 107-byte decode
  const issBuf = Buffer.alloc(107);
  let ioff = 0;
  issBuf[ioff++] = 2; // CEX Liquidity
  issBuf[ioff++] = DEST_DIRECT_ISSUER;
  Buffer.from(MARANAIA_LIQUIDITY_ISSUER_RAW, 'hex').copy(issBuf, ioff); ioff += 32;
  Buffer.from(amount(100_000n * UNIT), 'hex').copy(issBuf, ioff); ioff += 16;
  Buffer.from(amount(100_000n * UNIT), 'hex').copy(issBuf, ioff); ioff += 16;
  Buffer.from(amount(25_000n * UNIT), 'hex').copy(issBuf, ioff); ioff += 16;
  Buffer.from(amount(0n), 'hex').copy(issBuf, ioff); ioff += 16;
  issBuf.writeBigUInt64LE(1798794001000n, ioff); ioff += 8;
  issBuf[ioff++] = 0;
  assert.equal(ioff, 107);
  const decIss = decodeIssuance(issBuf.toString('hex'), 1, 4314, MARANAIA_LIQUIDITY_POOL);
  assert.equal(decIss.status, 'Disbursed (Partial Return)');
  assert.equal(decIss.unclaimed, 0n);

  // getIssuanceDisclosure(1) & listIssuances(0, 25) + fetchLiquidityPoolSnapshot roundtrip
  const discBytes = Buffer.concat([
    Buffer.from(encodeFip4String('Spot Venue A')),
    Buffer.from(encodeFip4String('Liquidity Desk Alpha')),
    Buffer.from(encodeFip4String('Order-book depth support')),
    Buffer.from(encodeFip4String(validUrl)),
    Buffer.from(docHash, 'hex'),
  ]);
  const decDisc = decodeIssuanceDisclosure(discBytes.toString('hex'));
  assert.equal(decDisc.recipientName, 'Liquidity Desk Alpha');
  assert.equal(decDisc.reason, 'Order-book depth support');
  assert.equal(decDisc.rationaleHash, docHash);

  const vb = Buffer.from('Spot Venue A');
  const nb = Buffer.from('Liquidity Desk Alpha');
  const ub = Buffer.from(validUrl);
  const rec = Buffer.alloc(147 + 1 + vb.length + 1 + nb.length + 2 + ub.length);
  let rp = 0;
  rec.writeBigUInt64LE(1n, rp); rp += 8;
  rec[rp++] = 1; // MM Loan
  rec[rp++] = DEST_TAG;
  Buffer.from(MARANAIA_LIQUIDITY_ISSUER_RAW, 'hex').copy(rec, rp); rp += 32;
  Buffer.from(amount(50_000n * UNIT), 'hex').copy(rec, rp); rp += 16;
  Buffer.from(amount(10_000n * UNIT), 'hex').copy(rec, rp); rp += 16;
  Buffer.from(amount(0n), 'hex').copy(rec, rp); rp += 16;
  Buffer.from(amount(0n), 'hex').copy(rec, rp); rp += 16;
  rec.writeBigUInt64LE(1798794001000n, rp); rp += 8;
  rec[rp++] = 0;
  Buffer.from(docHash, 'hex').copy(rec, rp); rp += 32;
  rec[rp++] = vb.length; vb.copy(rec, rp); rp += vb.length;
  rec[rp++] = nb.length; nb.copy(rec, rp); rp += nb.length;
  rec.writeUInt16LE(ub.length, rp); rp += 2; ub.copy(rec, rp); rp += ub.length;
  const listInner = Buffer.concat([Buffer.alloc(12), rec]);
  listInner.writeBigUInt64LE(1n, 0);
  listInner.writeUInt32LE(1, 8);
  const listFramed = Buffer.concat([Buffer.from([listInner.length & 0xff, listInner.length >> 8]), listInner]);
  assert.equal(encodeListIssuances(0, 25).slice(0, 8), SEL_LP_LIST_ISSUANCES);
  const decList = decodeListIssuances(listFramed.toString('hex'), 4314, MARANAIA_LIQUIDITY_POOL);
  assert.equal(decList.total, 1);
  assert.equal(decList.issuances[0].unclaimed, 40_000n * UNIT);
  assert.equal(decList.issuances[0].status, 'Partially Claimed');

  const snap = await fetchLiquidityPoolSnapshot(
    MARANAIA_NETWORK,
    LIQUIDITY_POOL.maranaia,
    (_path, body) => {
      assert.equal(body.to, MARANAIA_LIQUIDITY_POOL);
      if (body.data_hex === SEL_LP_POOL_INFO) return { output_hex: pi.toString('hex') };
      if (body.data_hex.startsWith(SEL_LP_LIST_ISSUANCES)) return { output_hex: listFramed.toString('hex') };
      if (body.data_hex.startsWith(SEL_LP_GET_ISSUANCE_DISCLOSURE)) return { output_hex: discBytes.toString('hex') };
      throw new Error('unexpected call ' + body.data_hex);
    }
  );
  assert.equal(snap.issuances.length, 1);
  assert.equal(snap.issuances[0].reason, 'Order-book depth support');

  // Write codecs & payout slots & bind message
  const directEnc = encodeIssueAndWithdraw(goodDisc);
  assert.equal(Buffer.from(directEnc.data.subarray(0, 4)).toString('hex'), SEL_LP_ISSUE_AND_WITHDRAW);
  assert.equal(directEnc.payoutSlots[0].encoding, 'fip115_sealed');
  assert.equal(directEnc.data.length, directEnc.payoutSlots[0].byte_offset + SEALED_ENVELOPE_BYTES);

  const recipEnc = encodeIssueToRecipient({ ...goodDisc, destKind: DEST_ADDRESS, destId: 'aa'.repeat(32) });
  assert.equal(Buffer.from(recipEnc.subarray(0, 4)).toString('hex'), SEL_LP_ISSUE_TO_RECIPIENT);

  const cancelEnc = encodeCancelUnclaimedIssuance(1);
  assert.equal(Buffer.from(cancelEnc.subarray(0, 4)).toString('hex'), SEL_LP_CANCEL_UNCLAIMED);
  assert.equal(cancelEnc.length, 12);

  const claimEnc = encodeClaimIssuance(1, 10_000n * UNIT);
  assert.equal(Buffer.from(claimEnc.data.subarray(0, 4)).toString('hex'), SEL_LP_CLAIM_ISSUANCE);
  assert.equal(claimEnc.payoutSlots[0].byte_offset, 30);
  assert.equal(claimEnc.data.length, 30 + SEALED_ENVELOPE_BYTES);

  const bacEnc = encodeBindAndClaimIssuance(1, '11'.repeat(1952), '22'.repeat(3309), 10_000n * UNIT);
  assert.equal(Buffer.from(bacEnc.data.subarray(0, 4)).toString('hex'), SEL_LP_BIND_AND_CLAIM);
  assert.equal(bacEnc.data.length, bacEnc.payoutSlots[0].byte_offset + SEALED_ENVELOPE_BYTES);

  const retEnc = encodeReturnFort(1);
  assert.equal(Buffer.from(retEnc.subarray(0, 4)).toString('hex'), SEL_LP_RETURN_FORT);
  assert.equal(retEnc.length, 12);

  const flpBindMsg = buildLiquidityBindMessage(4314, 'aa'.repeat(32), MARANAIA_LIQUIDITY_POOL_HEX, MARANAIA_LIQUIDITY_ISSUER_TAG40, 'bb'.repeat(32));
  assert.match(flpBindMsg, /^fort:flp:bind:v1:[a-f0-9]{64}$/);
  assert.equal(
    flpBindMsg,
    buildLiquidityBindMessage(4314, 'aa'.repeat(32), MARANAIA_LIQUIDITY_POOL_HEX, MARANAIA_LIQUIDITY_ISSUER_RAW, 'bb'.repeat(32))
  );

  // 5. Vesting HTML/JS/Rust invariants: FIP-120 Pool 3 70/30 split, Authority Registry, zero stale 8.5M/850K/38.5M, zero hardcoded venues, /liquidity.js served
  const {
    DAO_GOVERNED_CAP,
    DAO_GOVERNED_INITIAL_FORT,
    DAO_POOL3_AUDITS_CAP,
    DAO_POOL3_AUDITS_GENESIS_FORT,
    BUG_BOUNTY_CAP,
    BUG_BOUNTY_GENESIS_FORT,
    BUG_BOUNTY_PRE_MAINNET_FORT,
    BUG_BOUNTY_POST_MAINNET_FORT,
    GREXIE_DEV_INITIAL_FORT,
    TOTAL_GENESIS_FLOAT,
    MAINNET_AUTHORITY_REGISTRY_PROXY,
    MAINNET_AUTHORITY_REGISTRY_PROXY_HEX,
    MARANAIA_AUTHORITY_REGISTRY_PROXY,
    MARANAIA_AUTHORITY_REGISTRY_PROXY_HEX,
    MAINNET_BUG_BOUNTY_PROXY,
    MAINNET_BUG_BOUNTY_PROXY_HEX,
    MARANAIA_BUG_BOUNTY_PROXY,
    MARANAIA_BUG_BOUNTY_PROXY_HEX,
  } = await import('../public/chain.js');
  assert.equal(DAO_GOVERNED_CAP, 27_900_000n * UNIT);
  assert.equal(DAO_GOVERNED_INITIAL_FORT, 2_790_000n * UNIT);
  assert.equal(DAO_POOL3_AUDITS_CAP, 4_900_000n * UNIT);
  assert.equal(DAO_POOL3_AUDITS_GENESIS_FORT, 490_000n * UNIT);
  assert.equal(BUG_BOUNTY_CAP, 2_100_000n * UNIT);
  assert.equal(BUG_BOUNTY_GENESIS_FORT, 210_000n * UNIT);
  assert.equal(BUG_BOUNTY_PRE_MAINNET_FORT + BUG_BOUNTY_POST_MAINNET_FORT, BUG_BOUNTY_GENESIS_FORT);
  assert.equal(DAO_GOVERNED_CAP + BUG_BOUNTY_CAP, 30_000_000n * UNIT);
  assert.equal(DAO_GOVERNED_INITIAL_FORT + BUG_BOUNTY_GENESIS_FORT + GREXIE_DEV_INITIAL_FORT + LIQUIDITY_POOL_CAP, TOTAL_GENESIS_FLOAT);
  assert.equal(Buffer.from(sha3_256('fort:4134:grexie:authority:v1:')).toString('hex'), MAINNET_AUTHORITY_REGISTRY_PROXY_HEX);
  assert.equal(encodeFort1FromHex(MAINNET_AUTHORITY_REGISTRY_PROXY_HEX), MAINNET_AUTHORITY_REGISTRY_PROXY);
  assert.equal(Buffer.from(sha3_256('fort:4314:grexie:authority:v1:')).toString('hex'), MARANAIA_AUTHORITY_REGISTRY_PROXY_HEX);
  assert.equal(encodeFort1FromHex(MARANAIA_AUTHORITY_REGISTRY_PROXY_HEX), MARANAIA_AUTHORITY_REGISTRY_PROXY);
  assert.equal(Buffer.from(sha3_256('fort:4134:fip120:bounty:v1:')).toString('hex'), MAINNET_BUG_BOUNTY_PROXY_HEX);
  assert.equal(encodeFort1FromHex(MAINNET_BUG_BOUNTY_PROXY_HEX), MAINNET_BUG_BOUNTY_PROXY);
  assert.equal(Buffer.from(sha3_256('fort:4314:fip120:bounty:v1:')).toString('hex'), MARANAIA_BUG_BOUNTY_PROXY_HEX);
  assert.equal(encodeFort1FromHex(MARANAIA_BUG_BOUNTY_PROXY_HEX), MARANAIA_BUG_BOUNTY_PROXY);
  assert.equal(maranaiaFunds[0].authorityRegistryProxy, MARANAIA_AUTHORITY_REGISTRY_PROXY);
  assert.equal(maranaiaFunds[3].bugBountyProxy, MARANAIA_BUG_BOUNTY_PROXY);
  assert.equal(funds[0].authorityRegistryProxy, MAINNET_AUTHORITY_REGISTRY_PROXY);
  assert.equal(funds[3].bugBountyProxy, MAINNET_BUG_BOUNTY_PROXY);

  const vestingHtml = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const vestingView = readFileSync(new URL('../public/view.js', import.meta.url), 'utf8');
  const vestingLib = readFileSync(new URL('../src/lib.rs', import.meta.url), 'utf8');
  assert.ok(vestingLib.includes('"/liquidity.js"'), 'vesting/src/lib.rs must serve /liquidity.js');
  assert.ok(!/(?<!\d)(?:8\.5M|850K|38\.5M)/.test(vestingHtml), 'vesting/public/index.html must not contain stale 8.5M/850K/38.5M labels');
  assert.ok(
    !vestingView.includes('3M Grants DAO') &&
    vestingView.includes('350K Grexie Dev + 2.79M Grants DAO + 210K FIP-120 Bug Bounty'),
    'vesting/public/view.js must reflect FIP-120 Pool 3 70/30 split (L-4)'
  );
  assert.ok(
    vestingHtml.includes('3,850,000') &&
    vestingHtml.includes('350K') &&
    vestingHtml.includes('27.9M') &&
    vestingHtml.includes('2.1M') &&
    vestingHtml.includes('GrexieAuthorityRegistryProxy') &&
    vestingHtml.includes('<a href="https://bounty.fortitude.grexie.com">Security Bounties</a>') &&
    vestingHtml.includes('FIP-119') &&
    vestingHtml.includes('FIP-120') &&
    vestingHtml.includes('liquidityPoolSection')
  );
  const titleMatch = vestingHtml.match(/<title>([^<]+)<\/title>/);
  assert.ok(titleMatch && !/fortitude\.grexie\.com/i.test(titleMatch[1]) && !titleMatch[1].includes('\u2014'));
  const venueRe = /\b(?:okx|binance|kraken|bybit|hyperliquid)\b/i;
  for (const rel of ['../public/index.html', '../public/chain.js', '../public/pools.js', '../public/liquidity.js', '../public/view.js', '../public/wallet.js']) {
    const src = readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.ok(!venueRe.test(src), `FIP-119 violation: hardcoded exchange venue found in ${rel}`);
  }
});
