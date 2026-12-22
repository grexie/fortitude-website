// Honeypot's WalletConnect v2 relay profile. All pairing state is ephemeral.
import {NETWORK, funds, hex, unhex, digest, requireValid} from './chain.js';
const wallet = 'https://honeypot.grexie.com';
const chain = 'fortitude:4134';
const method = 'fort_signTransaction';
const utf8 = new TextEncoder();
const random = n => crypto.getRandomValues(new Uint8Array(n));
const id = () => hex(random(16));
const sender = 'dapp_' + id();
const aes = raw => crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
async function seal(key, payload) {
  const iv = random(12);
  const encrypted = await crypto.subtle.encrypt({name:'AES-GCM',iv},key,utf8.encode(JSON.stringify(payload)));
  return btoa(String.fromCharCode(1,...iv,...new Uint8Array(encrypted)))
    .replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
}
async function open(key, ciphertext) {
  requireValid(typeof ciphertext === 'string' && ciphertext.length < 65536);
  const bytes = Uint8Array.from(atob(ciphertext.replaceAll('-','+').replaceAll('_','/')), c=>c.charCodeAt(0));
  requireValid(bytes.length >= 29 && bytes[0] === 1);
  const data = await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(1,13)},key,bytes.slice(13));
  return JSON.parse(new TextDecoder().decode(data));
}
async function relay(path, payload) {
  const res = await fetch(wallet+'/api/wc/'+path, {
    method:'POST', credentials:'omit', cache:'no-store', redirect:'error',
    referrerPolicy:'no-referrer', signal:AbortSignal.timeout(8000),
    headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)
  });
  if (!res.ok) throw new Error('Wallet relay unavailable.');
  if (path === 'poll') return (await res.json()).messages;
}
async function publish({key,topic}, data) {
  const ts = Date.now();
  await relay('publish',{id:id(),topic,sender,ts,ciphertext:await seal(key,{...data,ts})});
}
async function receive({key,topic}, matches) {
  const end = Date.now()+120000;
  let afterSk;
  while (Date.now()<end) {
    const rows = await relay('poll',{topic,afterSk,limit:40});
    requireValid(Array.isArray(rows));
    for (const row of rows) {
      if (typeof row.sk === 'string') afterSk = row.sk;
      if (row.sender === sender) continue;
      let body;
      try { body = await open(key,row.ciphertext); } catch { continue; }
      if (!body || !(matches(body) || body.type === 'wc_session_delete')) continue;
      if (row.sk) await relay('ack',{topic,sks:[row.sk]}).catch(()=>{});
      if (body.type === 'wc_session_delete') throw new Error('Honeypot disconnected.');
      return body;
    }
    await new Promise(resolve => setTimeout(resolve,1000));
  }
  throw new Error('Honeypot timed out. Check wallet activity before retrying.');
}
async function channel(bytes) {
  return {key:await aes(bytes), topic:await digest(bytes)};
}
export async function pair(launch, pin = NETWORK) {
  // Bind the wallet call to the same reviewed genesis used for RPC reads.
  const genesis_hash = pin?.genesisHash;
  unhex(genesis_hash,32);
  const raw = random(32), pairing = await channel(raw);
  const exchange = await crypto.subtle.generateKey('X25519',false,['deriveBits']);
  const proposerPublicKey = hex(new Uint8Array(await crypto.subtle.exportKey('raw',exchange.publicKey)));
  const proposalId = id();
  await publish(pairing,{type:'wc_session_propose',id:proposalId,proposerPublicKey,
    proposer:{name:'Fortitude Vesting',description:'FIP-101 treasury releases',url:location.origin,icon:location.origin+'/logo.png'},
    requiredChains:[chain],methods:[method]});
  const uri = 'wc:'+pairing.topic+'@2?relay-protocol=irn&symKey='+hex(raw)+'&relay-data=honeypot';
  launch(wallet+'/#wc='+encodeURIComponent(uri));
  const reply = await receive(pairing, b => b.proposalId === proposalId &&
    ['wc_session_settle','wc_session_reject'].includes(b.type));
  if (reply.type === 'wc_session_reject') throw new Error('Connection declined.');
  requireValid(reply.walletMeta?.url === wallet && Array.isArray(reply.chains) &&
    reply.chains.length === 1 && reply.chains[0] === chain && Array.isArray(reply.accounts) &&
    reply.accounts.some(a => /^fortitude:4134:fort1[a-z0-9]{58}$/.test(a)));
  const peer = await crypto.subtle.importKey('raw',unhex(reply.responderPublicKey,32),'X25519',false,[]);
  const shared = await crypto.subtle.deriveBits({name:'X25519',public:peer},exchange.privateKey,256);
  const base = await crypto.subtle.importKey('raw',shared,'HKDF',false,['deriveBits']);
  const session = await channel(new Uint8Array(await crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',
    salt:new Uint8Array(32),info:utf8.encode('honeypot:wc:e2e:v2')},base,256)));
  const check = (await digest(utf8.encode('safety:'+session.topic))).slice(0,8).toUpperCase();
  const expires = Date.now()+900000;
  let active = true;
  return {
    code:check.slice(0,4)+'-'+check.slice(4),
    disconnect() {
      active = false;
      return publish(session,{type:'wc_session_delete',reason:'Disconnected'}).catch(()=>{});
    },
    async release(index) {
      requireValid(active && Date.now()<expires && Number.isInteger(index) && index>=0 && index<funds.length);
      const requestId = id();
      const params = [{to:funds[index].to,data:[33,173,3,9],value:'0',gas_limit:2000000,chain_id:4134,genesis_hash}];
      await publish(session,{type:'wc_session_request',id:requestId,chainId:chain,method,params});
      const reply = await receive(session,b=>b.type==='wc_session_response' && b.id===requestId);
      if (reply.error) throw new Error('Honeypot declined or could not complete the call.');
      requireValid(typeof reply.result === 'string' && /^(?:0x)?[a-f0-9]{64}$/i.test(reply.result));
      return reply.result.toLowerCase().replace(/^0x/,'');
    }
  };
}
