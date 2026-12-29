// Honeypot's WalletConnect v2 relay profile. All pairing state is ephemeral.
// Note (PQ boundary): Browser WebCrypto currently provides classical X25519 + HKDF ("honeypot:wc:e2e:v2"),
// compatible with Honeypot's responder fallback alongside its hybrid X25519+ML-KEM-768 ("pq-v3") mode.
import {NETWORK, funds, hex, unhex, digest, requireValid} from './chain.js';
const wallet = 'https://honeypot.grexie.com';
const defaultRpcUrl = 'https://rpc.mainnet.fortitude.grexie.com';
const method = 'fort_signTransaction';
const utf8 = new TextEncoder();
const random = n => crypto.getRandomValues(new Uint8Array(n));
const id = () => hex(random(16));
const sender = 'dapp_' + id();
const MAX_SEEN_MESSAGE_IDS = 1024;
const RELAY_CRYPTO_PROFILE = 'v1-compat';
const aes = raw => crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
// Hook for domain-separated HKDF AES-GCM key derivation when coordinated with Honeypot's
// v2 relay profile (separating encryption key material from `topic = SHA-256(raw)` and
// `auth = HKDF(raw, 'honeypot:wc:relay-auth:v1')`). Current live Honeypot relay uses raw
// `bytes` as the AES-GCM key (`v1-compat`) so we preserve wire compatibility until coordinated cutover.
async function deriveChannelAesKey(raw, profile = RELAY_CRYPTO_PROFILE) {
  if (profile === 'v2-hkdf') {
    const base = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
      {name:'HKDF', hash:'SHA-256', salt:new Uint8Array(32), info:utf8.encode('honeypot:wc:aes-gcm:v2')},
      base,
      256
    );
    return aes(new Uint8Array(bits));
  }
  return aes(raw);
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
async function relay(path, payload) {
  const res = await fetch(wallet+'/api/wc/'+path, {
    method:'POST', credentials:'omit', cache:'no-store', redirect:'error',
    referrerPolicy:'no-referrer', signal:AbortSignal.timeout(8000),
    headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)
  });
  if (!res.ok) throw new Error('Wallet relay unavailable.');
  if (path === 'poll') return res.json();
}
async function publish({key,topic,auth}, data) {
  const ts = Date.now();
  await relay('publish',{id:id(),topic,sender,auth,ts,ciphertext:await seal(key,topic,sender,{...data,ts})});
}
async function receive(chan, matches, onDelete) {
  const {key,topic,auth} = chan;
  const end = Date.now()+120000;
  while (Date.now()<end) {
    let cursor = chan.afterSk;
    for (let page = 0; page < 25; page++) {
      const res = await relay('poll',{topic,auth,afterSk:cursor,limit:40});
      const rows = res?.messages;
      requireValid(Array.isArray(rows));
      for (const row of rows) {
        if (row.sender === sender) continue;
        let body;
        try { body = await open(key,topic,row.sender,row.ciphertext); } catch { continue; }
        // Advance durable cursor monotonically ONLY after authenticated decryption succeeds
        if (typeof row.sk === 'string' && row.sk.length > 0 && (!chan.afterSk || row.sk > chan.afterSk)) {
          chan.afterSk = row.sk;
        }
        if (!body || typeof body.ts !== 'number' || !Number.isFinite(body.ts) || Math.abs(Date.now() - body.ts) > 300000) continue;
        const replayKey = await messageReplayKey(row, body);
        if (chan.seenMessageIds.has(replayKey)) continue;
        if (!(matches(body) || body.type === 'wc_session_delete')) continue;
        rememberMessageId(chan, replayKey);
        if (row.sk) await relay('ack',{topic,auth,sks:[row.sk]}).catch(()=>{});
        if (body.type === 'wc_session_delete') {
          onDelete?.();
          throw new Error('Honeypot disconnected.');
        }
        return body;
      }
      const nextSk = typeof res?.nextSk === 'string' && res.nextSk.length > 0 ? res.nextSk : undefined;
      if (!nextSk || nextSk === cursor) break;
      cursor = nextSk;
    }
    await new Promise(resolve => setTimeout(resolve,1000));
  }
  throw new Error('Honeypot timed out. Check wallet activity before retrying.');
}
async function channel(bytes) {
  return {
    key: await deriveChannelAesKey(bytes),
    topic: await digest(bytes),
    auth: await deriveRelayAuth(bytes),
    afterSk: undefined,
    seenMessageIds: new Set(),
  };
}
export async function pair(launch, pin = NETWORK, roster = funds, { onDisconnect } = {}) {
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
  const proposalId = id();
  const contractTagTargets = pin?.daoContract ? [pin.daoContract] : [];
  await publish(pairing,{type:'wc_session_propose',id:proposalId,proposerPublicKey,
    proposer:{name:'Fortitude Vesting',description:'FIP-101 / FIP-116 treasury releases',url:location.origin,icon:location.origin+'/logo.png'},
    requiredChains:[chain],methods:[method],
    ...(contractTagTargets.length ? {contractTagTargets} : {})});
  const uri = 'wc:'+pairing.topic+'@2?relay-protocol=irn&symKey='+hex(raw)+'&relay-data=honeypot';
  launch(wallet+'/#wc='+encodeURIComponent(uri));
  const reply = await receive(pairing, b => b.proposalId === proposalId &&
    ['wc_session_settle','wc_session_reject'].includes(b.type));
  if (reply.type === 'wc_session_reject') throw new Error('Connection declined.');
  requireValid(reply.walletMeta?.url === wallet && Array.isArray(reply.chains) &&
    reply.chains.length === 1 && reply.chains[0] === chain && Array.isArray(reply.accounts));
  const matchedAccount = reply.accounts.find(a => accountRe.test(a));
  requireValid(Boolean(matchedAccount));
  const account = matchedAccount.slice(chain.length + 1);
  const fortMeta = reply.fortitudeMeta && typeof reply.fortitudeMeta === 'object' ? reply.fortitudeMeta : null;
  const fortAddrRe = /^fort1[a-z0-9]{58}$/;
  const hex32Re = /^[a-f0-9]{64}$/i;
  const shieldedDisplayId = typeof fortMeta?.shieldedDisplayId === 'string' && fortAddrRe.test(fortMeta.shieldedDisplayId)
    ? fortMeta.shieldedDisplayId
    : null;
  const shieldedRecipientHash = typeof fortMeta?.shieldedRecipientHash === 'string' && hex32Re.test(fortMeta.shieldedRecipientHash)
    ? fortMeta.shieldedRecipientHash.toLowerCase()
    : null;
  const contractTags = {};
  if (fortMeta?.contractTags && typeof fortMeta.contractTags === 'object') {
    for (const [k, v] of Object.entries(fortMeta.contractTags)) {
      if (fortAddrRe.test(k) && typeof v === 'string' && hex32Re.test(v)) {
        contractTags[k] = v.toLowerCase();
      }
    }
  }
  const peer = await crypto.subtle.importKey('raw',unhex(reply.responderPublicKey,32),'X25519',false,[]);
  const shared = await crypto.subtle.deriveBits({name:'X25519',public:peer},exchange.privateKey,256);
  const base = await crypto.subtle.importKey('raw',shared,'HKDF',false,['deriveBits']);
  const session = await channel(new Uint8Array(await crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',
    salt:new Uint8Array(32),info:utf8.encode('honeypot:wc:e2e:v2')},base,256)));
  const check = (await digest(utf8.encode('safety:'+session.topic))).slice(0,8).toUpperCase();
  const expires = Date.now()+900000;
  let active = true;
  return {
    chainId,
    account,
    shieldedDisplayId,
    shieldedRecipientHash,
    contractTags,
    code:check.slice(0,4)+'-'+check.slice(4),
    disconnect() {
      active = false;
      return publish(session,{type:'wc_session_delete',reason:'Disconnected'}).catch(()=>{});
    },
    async release(index) {
      requireValid(active && Date.now()<expires && Number.isInteger(index) && index>=0 && index<roster.length);
      const requestId = id();
      const params = [{to:roster[index].to,data:[33,173,3,9],value:'0',gas_limit:2000000,chain_id:chainId,genesis_hash,rpc_url:rpcUrl}];
      await publish(session,{type:'wc_session_request',id:requestId,chainId:chain,method,params});
      const reply = await receive(
        session,
        b=>b.type==='wc_session_response' && b.id===requestId,
        () => { active = false; onDisconnect?.(); }
      );
      if (reply.error) throw new Error('Honeypot declined or could not complete the call.');
      requireValid(typeof reply.result === 'string' && /^(?:0x)?[a-f0-9]{64}$/i.test(reply.result));
      return reply.result.toLowerCase().replace(/^0x/,'');
    }
  };
}
