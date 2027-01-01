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
  isGrexieTreasurySession,
  GREXIE_MARANAIA_AUTHORITY_TAG,
  canTriggerFund,
  fetchDaoAccess,
  SEL_GRANT_AUTHORITY,
  SEL_BOOTSTRAP_MODE,
  SEL_EFFECTIVE_VOTING_POWER,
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
      const v = vested(fund.cap, elapsedMs, fund.term);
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

test('mainnet preview stays offline and follows the exact 10y Grexie + 20y DAO formula', async () => {
  assert.equal(NETWORK, null);
  assert.equal(TERM, TERM_20Y);
  assert.equal(funds.length, 5);
  assert.equal(maranaiaFunds.length, 5);
  await assert.rejects(snapshot());

  // Exact multi-horizon milestones matching crates/fort-state/src/vesting.rs:
  // Genesis: 1M Grexie + 3M DAO = 4M
  // Year 5:  5.5M Grexie + 9.75M DAO = 15.25M
  // Year 10: 10M Grexie + 16.5M DAO = 26.5M
  // Year 15: 10M Grexie + 23.25M DAO = 33.25M
  // Year 20: 10M Grexie + 30M DAO = 40M
  assert.equal(totalVestedAt(-1n), 0n);
  assert.equal(totalVestedAt(0n), 4_000_000n * UNIT);
  assert.ok(totalVestedAt(1n) > totalVestedAt(0n));
  assert.equal(totalVestedAt(TERM_10Y / 2n), 15_250_000n * UNIT);
  assert.equal(totalVestedAt(TERM_10Y), 26_500_000n * UNIT);
  assert.equal(totalVestedAt(TERM_20Y * 3n / 4n), 33_250_000n * UNIT);
  assert.equal(totalVestedAt(TERM_20Y), 40_000_000n * UNIT);
  assert.equal(totalVestedAt(TERM_20Y + 1n), 40_000_000n * UNIT);

  // Per-role caps: 10M Grexie + 15M Eco + 6M Comm + 7M Sec + 2M Sponsored = 40M
  assert.deepEqual(
    funds.map(f => f.cap),
    [10_000_000n, 15_000_000n, 6_000_000n, 7_000_000n, 2_000_000n].map(x => x * UNIT)
  );
  assert.equal(funds[0].cap, BigInt(grexieManifest.allocation_fort) * UNIT);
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
  // At Year 5 (TERM_10Y / 2): Grexie = 5.5M, Pool 1 (15M/20y) = 4.875M,
  // Pool 2 (6M/20y) = 1.95M, Pool 3 (7M/20y) = 2.275M, Pool 4 (2M/20y) = 0.65M
  assert.equal(verified.rows[0].due, 5_500_000n * UNIT - 1n);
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
    assert.deepEqual(proposal.methods, ['fort_signTransaction']);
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
  const authTag = 'c9db4d5605168a31b777b023695c733bfd76782e1139e1392c65073beccbb60d';
  const voterTag = '11'.repeat(32);
  const randomTag = '22'.repeat(32);

  const mockDaoRead = (path, body) => {
    assert.equal(path, 'call');
    assert.equal(body.to, dao);
    if (body.data_hex === SEL_GRANT_AUTHORITY) return { output_hex: authTag };
    if (body.data_hex === SEL_BOOTSTRAP_MODE) return { output_hex: '01' };
    if (body.data_hex === SEL_EFFECTIVE_VOTING_POWER + voterTag) return { output_hex: amount(10_000n) };
    if (body.data_hex === SEL_EFFECTIVE_VOTING_POWER + randomTag) return { output_hex: amount(0n) };
    throw new Error('unexpected call ' + body.data_hex);
  };

  // 1. Disconnected: zero buttons visible
  assert.deepEqual(maranaiaFunds.map(f => canTriggerFund(f, null, null)), [false, false, false, false, false]);

  // 2. Unrelated signed-in account: zero buttons visible
  const unrelatedSess = {
    account: 'fort1' + 'q'.repeat(58),
    shieldedRecipientHash: '00'.repeat(32),
    contractTags: { [dao]: randomTag },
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
    contractTags: { [dao]: randomTag },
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
    contractTags: { [dao]: authTag },
  };
  const daoAuth = await fetchDaoAccess(MARANAIA_NETWORK, daoAuthSess, mockDaoRead);
  assert.deepEqual(
    maranaiaFunds.map(f => canTriggerFund(f, daoAuthSess, daoAuth)),
    [false, true, true, true, true]
  );

  // 5. Active Grants DAO voter (effectiveVotingPower > 0): ONLY Roles 1-4 Release to DAO visible
  const voterSess = {
    account: 'fort1' + 'r'.repeat(58),
    shieldedRecipientHash: 'ee'.repeat(32),
    contractTags: { [dao]: voterTag },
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

  // 7. Grexie Development Treasury fallback matching (by displayId or pinned Maranaia DAO authority tag when recipientHash omitted)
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
