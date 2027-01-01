// Honeypot's WalletConnect v2 hybrid post-quantum relay profile. All pairing state is ephemeral.
import {
  NETWORK,
  funds,
  hex,
  unhex,
  digest,
  requireValid,
  deriveTag40,
  verifyTag40NonZero,
  encodeTag40Base36,
  decodeTag40Base36,
  formatTag40,
} from './chain.js';
import {
  mlKem1024Keygen,
  mlKem1024Decapsulate,
  ML_KEM_1024_EK_BYTES,
  ML_KEM_1024_CT_BYTES,
} from './mlkem1024.js';
const wallet = 'https://honeypot.grexie.com';
const defaultRpcUrl = 'https://rpc.mainnet.fortitude.grexie.com';
const method = 'fort_signTransaction';
const signMessageMethod = 'fort_signMessage';
const getTag40Method = 'fort_getTag40';
const utf8 = new TextEncoder();
const random = n => crypto.getRandomValues(new Uint8Array(n));
const id = () => hex(random(16));
const sender = 'dapp_' + id();
const MAX_SEEN_MESSAGE_IDS = 1024;
const CURSOR_RE = /^[A-Za-z0-9._:/-]{1,64}$/;
const DECIMAL_RE = /^\d+$/;
const aes = raw => crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
async function sha256Bytes(bytes) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
}
function isValidCursor(sk) {
  return typeof sk === 'string' && CURSOR_RE.test(sk);
}
function isCursorNewer(nextSk, prevSk) {
  if (!isValidCursor(nextSk)) return false;
  if (!prevSk) return true;
  if (DECIMAL_RE.test(nextSk) && DECIMAL_RE.test(prevSk)) {
    return BigInt(nextSk) > BigInt(prevSk);
  }
  return nextSk > prevSk;
}
function rememberMessageId(chan, msgId) {
  if (!msgId) return;
  if (chan.seenMessageIds.size >= MAX_SEEN_MESSAGE_IDS) {
    const oldest = chan.seenMessageIds.values().next().value;
    chan.seenMessageIds.delete(oldest);
  }
  chan.seenMessageIds.add(msgId);
}
async function messageReplayKey(row, body) {
  // Key strictly on authenticated inner payload identity (never unauthenticated outer `row.id`
  // or `row.sk`), so a malicious relay mutating outer fields cannot bypass dedup or churn the
  // bounded `seenMessageIds` cache.
  const bodyType = typeof body?.type === 'string' ? body.type : '';
  const bodyId =
    typeof body?.id === 'string' && body.id.length > 0
      ? body.id
      : typeof body?.proposalId === 'string' && body.proposalId.length > 0
        ? body.proposalId
        : '';
  if (bodyId) return `body:${bodyType}:${bodyId}`;
  return 'ct:' + (await digest(utf8.encode(String(row.ciphertext || ''))));
}
function toBase64Url(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
}
async function deriveRelayAuth(raw) {
  const base = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    {name:'HKDF', hash:'SHA-256', salt:new Uint8Array(32), info:utf8.encode('honeypot:wc:relay-auth:v1')},
    base,
    256
  );
  return hex(new Uint8Array(bits));
}
async function seal(key, topic, senderId, payload) {
  const iv = random(12);
  const additionalData = utf8.encode(topic + ':' + senderId);
  const encrypted = await crypto.subtle.encrypt(
    {name:'AES-GCM', iv, additionalData},
    key,
    utf8.encode(JSON.stringify(payload))
  );
  const ct = new Uint8Array(encrypted);
  const combined = new Uint8Array(1 + 12 + ct.length);
  combined[0] = 1;
  combined.set(iv, 1);
  combined.set(ct, 13);
  return toBase64Url(combined);
}
async function open(key, topic, senderId, ciphertext) {
  requireValid(
    typeof ciphertext === 'string' &&
    ciphertext.length > 0 &&
    ciphertext.length < 65536 &&
    /^[A-Za-z0-9_-]+$/.test(ciphertext)
  );
  const pad = ciphertext.length % 4 === 0 ? '' : '='.repeat(4 - (ciphertext.length % 4));
  const bytes = Uint8Array.from(atob(ciphertext.replaceAll('-','+').replaceAll('_','/') + pad), c=>c.charCodeAt(0));
  requireValid(bytes.length >= 29 && bytes[0] === 1);
  const additionalData = utf8.encode(topic + ':' + (senderId || ''));
  const data = await crypto.subtle.decrypt(
    {name:'AES-GCM', iv:bytes.slice(1,13), additionalData},
    key,
    bytes.slice(13)
  );
  return JSON.parse(new TextDecoder().decode(data));
}
function combinedSignal(externalSignal) {
  const timeout = AbortSignal.timeout(8000);
  if (!externalSignal) return timeout;
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([timeout, externalSignal]);
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort(externalSignal.reason || new Error('Aborted'));
  if (externalSignal.aborted) {
    ctrl.abort(externalSignal.reason);
    return ctrl.signal;
  }
  externalSignal.addEventListener('abort', onAbort, { once: true });
  timeout.addEventListener('abort', () => ctrl.abort(timeout.reason), { once: true });
  return ctrl.signal;
}
async function relay(path, payload, signal) {
  if (signal?.aborted) throw new Error('Honeypot disconnected.');
  const res = await fetch(wallet+'/api/wc/'+path, {
    method:'POST', credentials:'omit', cache:'no-store', redirect:'error',
    referrerPolicy:'no-referrer', signal:combinedSignal(signal),
    headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)
  });
  if (!res.ok) throw new Error('Wallet relay unavailable.');
  if (path === 'poll') return res.json();
}
async function publish({key,topic,auth}, data, signal) {
  const ts = Date.now();
  await relay('publish',{id:id(),topic,sender,auth,ts,ciphertext:await seal(key,topic,sender,{...data,ts})},signal);
}
function waitAbortable(ms, signal) {
  if (signal?.aborted) return Promise.reject(new Error('Honeypot disconnected.'));
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('Honeypot disconnected.'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
async function receive(chan, matches, onDelete, signal) {
  const {key,topic,auth} = chan;
  const end = Date.now()+120000;
  while (Date.now()<end) {
    if (signal?.aborted) throw new Error('Honeypot disconnected.');
    let cursor = chan.afterSk;
    for (let page = 0; page < 25; page++) {
      const res = await relay('poll',{topic,auth,afterSk:cursor,limit:40},signal);
      const rows = res?.messages;
      requireValid(Array.isArray(rows));
      for (const row of rows) {
        if (row.sender === sender) continue;
        let body;
        try { body = await open(key,topic,row.sender,row.ciphertext); } catch (err) {
          console.warn('[vesting:wallet] ignored undecryptable relay envelope', {
            reason: err && err.message ? err.message : 'decrypt_failed',
          });
          continue;
        }
        // Validate freshness, non-replay, and message match BEFORE advancing `chan.afterSk`
        // so a replayed ciphertext with poisoned `row.sk` can never stall cursor progression.
        if (!body || typeof body.ts !== 'number' || !Number.isFinite(body.ts) || Math.abs(Date.now() - body.ts) > 300000) continue;
        const replayKey = await messageReplayKey(row, body);
        if (chan.seenMessageIds.has(replayKey)) continue;
        if (!(matches(body) || body.type === 'wc_session_delete')) continue;
        if (isCursorNewer(row.sk, chan.afterSk)) {
          chan.afterSk = row.sk;
        }
        rememberMessageId(chan, replayKey);
        if (isValidCursor(row.sk)) await relay('ack',{topic,auth,sks:[row.sk]},signal).catch((err) => {
          console.warn('[vesting:wallet] relay ack failed', {
            reason: err && err.message ? err.message : 'ack_failed',
          });
        });
        if (body.type === 'wc_session_delete') {
          onDelete?.();
          throw new Error('Honeypot disconnected.');
        }
        return body;
      }
      const nextSk = isValidCursor(res?.nextSk) ? res.nextSk : undefined;
      if (!nextSk || nextSk === cursor) break;
      cursor = nextSk;
    }
    await waitAbortable(1000, signal);
  }
  throw new Error('Honeypot timed out. Check wallet activity before retrying.');
}
// Matches Honeypot `wcCrypto.ts` wire protocol: AES-256-GCM key (`bytes`),
// opaque relay topic (`SHA-256(bytes)`), and domain-separated relay auth
// (`HKDF-SHA256(bytes, 0^32, "honeypot:wc:relay-auth:v1")`).
async function channel(bytes) {
  return {
    key: await aes(bytes),
    topic: await digest(bytes),
    auth: await deriveRelayAuth(bytes),
    afterSk: undefined,
    seenMessageIds: new Set(),
  };
}
export async function pair(launch, pin = NETWORK, roster = funds, { onDisconnect, signal: externalSignal } = {}) {
  // Bind the wallet call to the exact reviewed genesis and chain ID used for RPC reads.
  const genesis_hash = pin?.genesisHash;
  unhex(genesis_hash,32);
  const chainId = pin?.chainId ?? 4134;
  requireValid(chainId === 4134 || chainId === 4314);
  const chain = 'fortitude:' + chainId;
  const rpcUrl = (pin?.rpcOrigin || defaultRpcUrl).replace(/\/+$/, '');
  const accountRe = new RegExp('^fortitude:' + chainId + ':fort1[a-z0-9]{58}$');
  const raw = random(32), pairing = await channel(raw);
  const exchange = await crypto.subtle.generateKey('X25519',false,['deriveBits']);
  const proposerPublicKey = hex(new Uint8Array(await crypto.subtle.exportKey('raw',exchange.publicKey)));
  const kemKeypair = mlKem1024Keygen();
  const proposerMlKemEk = hex(kemKeypair.publicKey);
  const proposalId = id();
  const contractTagTargets = [
    pin?.daoContract,
    pin?.liquidityPoolContract,
    pin?.advisoryPoolContract,
    pin?.investorPoolContract,
  ].filter(Boolean);
  let encBytes = null;
  let topicBytes = null;
  let authBytes = null;
  let sharedBytes = null;
  let kemShared = null;
  let ikm = null;
  try {
    await publish(pairing,{type:'wc_session_propose',id:proposalId,proposerPublicKey,
      proposerMlKemAlg:'ml-kem-1024',proposerMlKemEk,e2eKeySep:'hkdf-v4',
      proposer:{name:'Fortitude Vesting',description:'FIP-101 / FIP-116 / FIP-119 treasury, liquidity, advisory & investor portal',url:location.origin,icon:location.origin+'/logo.png'},
      requiredChains:[chain],methods:[method, signMessageMethod, getTag40Method],
      ...(contractTagTargets.length ? {contractTagTargets} : {})}, externalSignal);
    const uri = 'wc:'+pairing.topic+'@2?relay-protocol=irn&symKey='+hex(raw)+'&relay-data=honeypot';
    launch(wallet+'/#wc='+encodeURIComponent(uri));
    const reply = await receive(pairing, b => b.proposalId === proposalId &&
      ['wc_session_settle','wc_session_reject'].includes(b.type), undefined, externalSignal);
    if (reply.type === 'wc_session_reject') throw new Error('Connection declined.');
    requireValid(reply.walletMeta?.url === wallet && Array.isArray(reply.chains) &&
      reply.chains.length === 1 && reply.chains[0] === chain && Array.isArray(reply.accounts));
    const matchedAccount = reply.accounts.find(a => accountRe.test(a));
    requireValid(Boolean(matchedAccount));
    const account = matchedAccount.slice(chain.length + 1);
    const fortMeta = reply.fortitudeMeta && typeof reply.fortitudeMeta === 'object' ? reply.fortitudeMeta : null;
    const fortAddrRe = /^fort1[a-z0-9]{58}$/;
    const hex32Re = /^[a-f0-9]{64}$/i;
    const hex40Re = /^[a-f0-9]{80}$/i;
    const shieldedDisplayId = typeof fortMeta?.shieldedDisplayId === 'string' && fortAddrRe.test(fortMeta.shieldedDisplayId)
      ? fortMeta.shieldedDisplayId
      : null;
    const shieldedRecipientHash = typeof fortMeta?.shieldedRecipientHash === 'string' && hex32Re.test(fortMeta.shieldedRecipientHash)
      ? fortMeta.shieldedRecipientHash.toLowerCase()
      : null;
    const publicKeyHex = typeof fortMeta?.publicKeyHex === 'string' && /^[a-f0-9]{3904}$/i.test(fortMeta.publicKeyHex)
      ? fortMeta.publicKeyHex.toLowerCase()
      : null;
    const contractTags = {};
    const contractTag40s = {};
    const recordVerifiedTag = (contractAddr, val) => {
      if (!fortAddrRe.test(contractAddr) || typeof val !== 'string') return;
      const trimmed = val.trim();
      if (trimmed.startsWith('ft1') || trimmed.startsWith('FT1')) {
        try {
          const bytes = decodeTag40Base36(trimmed, chainId, contractAddr);
          if (verifyTag40NonZero(bytes, chainId, contractAddr)) {
            contractTag40s[contractAddr] = encodeTag40Base36(bytes);
            contractTags[contractAddr] = hex(bytes.subarray(0, 32));
          }
        } catch {}
        return;
      }
      const clean = trimmed.replace(/^0x/i, '');
      if (hex40Re.test(clean)) {
        const bytes = unhex(clean, 40);
        if (verifyTag40NonZero(bytes, chainId, contractAddr)) {
          contractTag40s[contractAddr] = encodeTag40Base36(bytes);
          contractTags[contractAddr] = hex(bytes.subarray(0, 32));
        }
      } else if (hex32Re.test(clean) && !/^0+$/.test(clean)) {
        const rawHex = clean.toLowerCase();
        contractTags[contractAddr] = rawHex;
        contractTag40s[contractAddr] = formatTag40(rawHex, chainId, contractAddr);
      }
    };
    if (fortMeta?.contractTags && typeof fortMeta.contractTags === 'object') {
      for (const [k, v] of Object.entries(fortMeta.contractTags)) {
        recordVerifiedTag(k, v);
      }
    }
    if (fortMeta?.contractTag40s && typeof fortMeta.contractTag40s === 'object') {
      for (const [k, v] of Object.entries(fortMeta.contractTag40s)) {
        recordVerifiedTag(k, v);
      }
    }

    // Fail closed against classical downgrade and unseparated key reuse (`PQ-008`, `WALLET-005`)
    const responderPkBytes = unhex(reply.responderPublicKey, 32);
    const responderPublicKey = hex(responderPkBytes);
    requireValid(typeof reply.mlKemCiphertext === 'string');
    requireValid(reply.e2eKeySep === 'hkdf-v4');
    const ctBytes = unhex(reply.mlKemCiphertext, ML_KEM_1024_CT_BYTES);
    const mlKemCiphertextHex = hex(ctBytes);

    const peer = await crypto.subtle.importKey('raw',responderPkBytes,'X25519',false,[]);
    sharedBytes = new Uint8Array(await crypto.subtle.deriveBits({name:'X25519',public:peer},exchange.privateKey,256));
    let nonzero = 0;
    for (let i = 0; i < sharedBytes.length; i++) nonzero |= sharedBytes[i];
    requireValid(nonzero !== 0);

    kemShared = mlKem1024Decapsulate(ctBytes, kemKeypair.secretKey);
    ikm = new Uint8Array(sharedBytes.length + kemShared.length);
    ikm.set(sharedBytes, 0);
    ikm.set(kemShared, sharedBytes.length);

    // Strictly domain-separated HKDF-SHA-256 session keys (`WALLET-005` / `honeypot:wc:e2e:pq-v4`):
    // independent AES-256-GCM key, public relay topic, and relay auth secret.
    const transcriptSalt = await sha256Bytes(
      utf8.encode([
        'honeypot:wc:e2e:pq-v4-salt:v1',
        pairing.topic.trim().toLowerCase(),
        proposalId.trim(),
        proposerPublicKey.trim().toLowerCase(),
        proposerMlKemEk.trim().toLowerCase(),
        responderPublicKey.trim().toLowerCase(),
        mlKemCiphertextHex.trim().toLowerCase(),
      ].join('\n'))
    );
    const base = await crypto.subtle.importKey('raw',ikm,'HKDF',false,['deriveBits']);
    const [encBits, topicBits, authBits] = await Promise.all([
      crypto.subtle.deriveBits({
        name:'HKDF',hash:'SHA-256',salt:transcriptSalt,info:utf8.encode('honeypot:wc:e2e:pq-v4:enc')
      },base,256),
      crypto.subtle.deriveBits({
        name:'HKDF',hash:'SHA-256',salt:transcriptSalt,info:utf8.encode('honeypot:wc:e2e:pq-v4:topic')
      },base,256),
      crypto.subtle.deriveBits({
        name:'HKDF',hash:'SHA-256',salt:transcriptSalt,info:utf8.encode('honeypot:wc:e2e:pq-v4:auth')
      },base,256),
    ]);
    encBytes = new Uint8Array(encBits);
    topicBytes = new Uint8Array(topicBits);
    authBytes = new Uint8Array(authBits);
    const session = {
      key: await aes(encBytes),
      topic: hex(topicBytes),
      auth: hex(authBytes),
      afterSk: undefined,
      seenMessageIds: new Set(),
    };
    const check = (await digest(utf8.encode('safety:'+session.topic))).slice(0,8).toUpperCase();
    const expires = Date.now()+900000;
    const sessionAbort = new AbortController();
    let active = true;
    return {
      chainId,
      account,
      publicKeyHex,
      shieldedDisplayId,
      shieldedRecipientHash,
      contractTags,
      contractTag40s,
      e2eSuite: 'x25519-mlkem1024',
      code:check.slice(0,4)+'-'+check.slice(4),
      disconnect() {
        active = false;
        sessionAbort.abort(new Error('Honeypot disconnected.'));
        return publish(session,{type:'wc_session_delete',reason:'Disconnected'}).catch((err) => {
          console.warn('[vesting:wallet] disconnect notify failed', {
            reason: err && err.message ? err.message : 'publish_failed',
          });
        });
      },
      async release(index) {
        requireValid(active && Date.now()<expires && Number.isInteger(index) && index>=0 && index<roster.length);
        const requestId = id();
        const params = [{to:roster[index].to,data:[33,173,3,9],value:'0',gas_limit:2000000,chain_id:chainId,genesis_hash,rpc_url:rpcUrl}];
        await publish(session,{type:'wc_session_request',id:requestId,chainId:chain,method,params},sessionAbort.signal);
        const reply = await receive(
          session,
          b=>b.type==='wc_session_response' && b.id===requestId,
          () => { active = false; sessionAbort.abort(new Error('Honeypot disconnected.')); onDisconnect?.(); },
          sessionAbort.signal
        );
        if (reply.error) throw new Error('Honeypot declined or could not complete the call.');
        requireValid(typeof reply.result === 'string' && /^(?:0x)?[a-f0-9]{64}$/i.test(reply.result));
        return reply.result.toLowerCase().replace(/^0x/,'');
      },
      async callContract({ to, data, value = '0', gasLimit = 4000000, payoutSlots }) {
        requireValid(active && Date.now() < expires && typeof to === 'string' && /^fort1[a-z0-9]{58}$/.test(to));
        const valueStr = typeof value === 'bigint' ? value.toString() : String(value ?? '0').trim();
        requireValid(/^\d+$/.test(valueStr));
        const dataArr = Array.from(data instanceof Uint8Array ? data : new Uint8Array(data));
        requireValid(dataArr.length >= 4 && dataArr.length <= 65536);
        const requestId = id();
        const txParam = {
          to,
          data: dataArr,
          value: valueStr,
          gas_limit: gasLimit,
          chain_id: chainId,
          genesis_hash,
          rpc_url: rpcUrl,
          ...(Array.isArray(payoutSlots) && payoutSlots.length > 0 ? { payout_slots: payoutSlots } : {}),
        };
        await publish(session, { type: 'wc_session_request', id: requestId, chainId: chain, method, params: [txParam] }, sessionAbort.signal);
        const reply = await receive(
          session,
          b => b.type === 'wc_session_response' && b.id === requestId,
          () => { active = false; sessionAbort.abort(new Error('Honeypot disconnected.')); onDisconnect?.(); },
          sessionAbort.signal
        );
        if (reply.error) throw new Error(reply.error?.message || 'Honeypot declined or could not complete the call.');
        const txHash = typeof reply.result === 'string' ? reply.result : reply.result?.tx_hash;
        requireValid(typeof txHash === 'string' && /^(?:0x)?[a-f0-9]{64}$/i.test(txHash));
        return txHash.toLowerCase().replace(/^0x/, '');
      },
      async signMessage(message) {
        requireValid(active && Date.now() < expires && typeof message === 'string' && message.length > 0);
        const requestId = id();
        await publish(
          session,
          { type: 'wc_session_request', id: requestId, chainId: chain, method: signMessageMethod, params: [message, account] },
          sessionAbort.signal
        );
        const reply = await receive(
          session,
          b => b.type === 'wc_session_response' && b.id === requestId,
          () => { active = false; sessionAbort.abort(new Error('Honeypot disconnected.')); onDisconnect?.(); },
          sessionAbort.signal
        );
        if (reply.error) throw new Error(reply.error?.message || 'Honeypot declined the message signature.');
        requireValid(typeof reply.result === 'string' && /^(?:0x)?[a-f0-9]{6618}$/i.test(reply.result));
        return reply.result.toLowerCase().replace(/^0x/, '');
      },
      async getTag40(contractAddr) {
        requireValid(active && Date.now() < expires && typeof contractAddr === 'string' && fortAddrRe.test(contractAddr));
        if (contractTag40s[contractAddr]) return contractTag40s[contractAddr];
        if (contractTags[contractAddr]) {
          const derived = formatTag40(contractTags[contractAddr], chainId, contractAddr);
          contractTag40s[contractAddr] = derived;
          return derived;
        }
        const requestId = id();
        await publish(
          session,
          {
            type: 'wc_session_request',
            id: requestId,
            chainId: chain,
            method: getTag40Method,
            params: [{ contract: contractAddr, chain_id: chainId }],
          },
          sessionAbort.signal
        );
        const reply = await receive(
          session,
          b => b.type === 'wc_session_response' && b.id === requestId,
          () => { active = false; sessionAbort.abort(new Error('Honeypot disconnected.')); onDisconnect?.(); },
          sessionAbort.signal
        );
        if (reply.error) throw new Error(reply.error?.message || 'Honeypot declined the tag40 request.');
        const res = reply.result;
        const candidate = typeof res === 'string'
          ? res
          : (typeof res?.tag40 === 'string'
            ? res.tag40
            : (typeof res?.tag40Hex === 'string'
              ? res.tag40Hex
              : (typeof res?.rawTag32 === 'string'
                ? res.rawTag32
                : (typeof res?.raw_tag === 'string' ? res.raw_tag : null))));
        requireValid(typeof candidate === 'string');
        recordVerifiedTag(contractAddr, candidate);
        requireValid(typeof contractTag40s[contractAddr] === 'string');
        return contractTag40s[contractAddr];
      }
    };
  } finally {
    raw.fill(0);
    kemKeypair.secretKey.fill(0);
    if (sharedBytes) sharedBytes.fill(0);
    if (kemShared) kemShared.fill(0);
    if (ikm) ikm.fill(0);
    if (encBytes) encBytes.fill(0);
    if (topicBytes) topicBytes.fill(0);
    if (authBytes) authBytes.fill(0);
  }
}
