import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash, randomBytes, createCipheriv, createDecipheriv, hkdfSync} from 'node:crypto';
import {NETWORK, funds, UNIT, TERM, MIN_RELEASE_DUST, KOALABEAR_PRIME, isReleasable, isCanonicalKoalaSpendPk, snapshot, receipt, vested} from '../public/chain.js';
import {pair} from '../public/wallet.js';
const manifest = JSON.parse(readFileSync(new URL('../../public/specs/FIP-101-treasuries.json',import.meta.url)));
const pin = {genesisHash:'12'.repeat(32),genesisMs:Date.now()-Number(TERM/2n),codeHash:'34'.repeat(32)};
const head = {chain_id:4134,genesis_hash:pin.genesisHash,shielded_only:true,finalized_height:123,height:123,state_root:'ab'.repeat(32)};
function amount(n) {
  return Buffer.from(n.toString(16).padStart(32,'0'),'hex').reverse().toString('hex');
}
const roles = ['grexie_treasury','ecosystem_grants','community_adoption','security_research'];
function read(path,body) {
  const [kind,who,k] = path.split('/');
  const index = funds.findIndex(f=>f.to===(body?.to||who));
  if (kind==='status') return {...head};
  if (kind==='block-header') return {...head,state_root:Array(32).fill(171),timestamp_ms:pin.genesisMs+Number(TERM/2n)};
  if (kind==='receipt') return {tx_hash:Array(32).fill(123),block_height:122,success:true,output:[1,...Array(15).fill(0)]};
  assert.ok(index>=0);
  if (kind==='account') return {code_hash:Array(32).fill(52)};
  if (kind==='call') {
    assert.equal(body.data_hex,'30792662');
    return {...head,output_hex:amount(funds[index].cap*55n/100n-1n)};
  }
  assert.equal(kind,'storage');
  const key = Buffer.from(k,'hex').toString();
  if (key==='fip101:v1:released') return {...head,value_hex:amount(1n)};
  assert.equal(key,'fip101:v1:config');
  const cfg = Buffer.alloc(1225);
  cfg[0]=index;
  cfg.writeBigUInt64LE(BigInt(pin.genesisMs),1);
  Buffer.from(manifest[roles[index]].address.slice(7),'base64url').copy(cfg,9,0,1216);
  return {...head,value_hex:cfg.toString('hex')};
}
test('preview stays offline and follows the exact ten-year formula',async()=>{
  assert.equal(NETWORK,null);
  await assert.rejects(snapshot());
  const total = t => funds.reduce((sum,f)=>sum+vested(f.cap,t),0n);
  assert.equal(total(-1n),0n);
  assert.equal(total(0n),4000000n*UNIT);
  assert.ok(total(1n)>total(0n));
  assert.equal(total(TERM/2n),22000000n*UNIT);
  assert.equal(total(TERM+1n),40000000n*UNIT);
  for (const [i,f] of funds.entries()) assert.equal(f.cap,BigInt(manifest[roles[i]].allocation_fort)*UNIT);
});
test('KoalaBear spend_pk lane validation and MIN_RELEASE_DUST floor',async()=>{
  // Canonical KoalaBear spend_pk: all 8 u32 LE lanes < 0x7f000001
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
  // Canonical KoalaBear forts2: funds[] pinned in chain.js MUST pass snapshot() against FIP-101-treasuries.json
  const verified = await snapshot(pin, read);
  assert.equal(verified.rows.length, 4);
  assert.equal(verified.rows[0].due, 5500000n * UNIT - 1n);
  // MIN_RELEASE_DUST floor (10^12 base units = 0.000001 FORT) for non-final releases
  const cap = 10_000_000n * UNIT;
  assert.equal(MIN_RELEASE_DUST, 1_000_000_000_000n);
  assert.equal(isReleasable(0n, 0n, cap), false);
  assert.equal(isReleasable(MIN_RELEASE_DUST - 1n, 0n, cap), false);
  assert.equal(isReleasable(MIN_RELEASE_DUST, 0n, cap), true);
  assert.equal(isReleasable(1n, cap - 1n, cap), true);
});
test('verify all four contracts at one final head, including KoalaBear spend_pk and all beneficiary bytes',async()=>{
  // Build canonical KoalaBear recipients for the 4 treasuries
  const koalaPayloads = funds.map((_, idx) => {
    const payload = Buffer.alloc(1216);
    for (let lane = 0; lane < 8; lane++) payload.writeUInt32LE((idx + 1) * 100 + lane, lane * 4);
    payload.fill(0x22 + idx, 32);
    return payload;
  });
  const koalaFunds = funds.map((f, idx) => ({
    ...f,
    recipientHash: createHash('sha256').update(koalaPayloads[idx]).digest('hex'),
  }));
  const koalaRead = (path, body) => {
    const res = read(path, body);
    const [kind, who, k] = path.split('/');
    if (kind === 'storage' && Buffer.from(k, 'hex').toString() === 'fip101:v1:config') {
      const idx = funds.findIndex(f => f.to === who);
      const cfg = Buffer.from(res.value_hex, 'hex');
      koalaPayloads[idx].copy(cfg, 9);
      return {...res, value_hex: cfg.toString('hex')};
    }
    return res;
  };
  const data = await snapshot(pin, koalaRead, koalaFunds);
  assert.equal(data.rows.length, 4);
  assert.equal(data.rows[0].due, 5500000n * UNIT - 1n);
  for (const [path, change] of [
    ['status', s => s.chain_id = 4080], ['status', s => s.genesis_hash = '00'.repeat(32)],
    ['status', s => s.finalized_height--], ['block-header', s => s.timestamp_ms -= 310000],
    ['account', s => s.code_hash[2] = 1], ['storage', s => s.value_hex = 'ef' + s.value_hex.slice(2)],
    ['storage', s => s.value_hex = s.value_hex.slice(0, -2) + '99'],
    ['storage', s => {
      // Non-canonical KoalaBear spend_pk lane (0x7f000001) must reject even if hash matched
      const buf = Buffer.from(s.value_hex, 'hex');
      if (buf.length === 1225) { buf.writeUInt32LE(KOALABEAR_PRIME, 9); s.value_hex = buf.toString('hex'); }
    }],
    ['call', s => s.height++],
    ['call', s => s.output_hex = amount(0n)], ['call', s => s.state_root = '99'.repeat(32)]
  ]) await assert.rejects(snapshot(pin, (p, b) => { const v = koalaRead(p, b); if (p.startsWith(path)) change(v); return v; }, koalaFunds));
});
test('receipt requires the submitted hash and a finalized outcome',async()=>{
  const hash='7b'.repeat(32);
  assert.deepEqual(await receipt(hash,pin,read),{height:122,released:1n});
  await assert.rejects(receipt('00'.repeat(32),pin,read));
  await assert.rejects(receipt(hash,pin,p=>({...read(p),block_height:124})));
  assert.deepEqual(await receipt(hash,pin,p=>({...read(p),success:false})),{failed:true});
});
const hash = b => createHash('sha256').update(b).digest('hex');
const relayAuth = key => Buffer.from(hkdfSync('sha256', key, Buffer.alloc(32), 'honeypot:wc:relay-auth:v1', 32)).toString('hex');
function unpack(key,row) {
  const b=Buffer.from(row.ciphertext,'base64url');
  assert.equal(b[0],1);
  const d=createDecipheriv('aes-256-gcm',key,b.subarray(1,13));
  d.setAAD(Buffer.from(row.topic+':'+row.sender));
  d.setAuthTag(b.subarray(-16));
  return JSON.parse(Buffer.concat([d.update(b.subarray(13,-16)),d.final()]));
}
function pack(key,topic,obj,sk='1',msgId) {
  const sender='wallet';
  const iv=randomBytes(12), c=createCipheriv('aes-256-gcm',key,iv);
  c.setAAD(Buffer.from(topic+':'+sender));
  return {
    ...(msgId ? {id:msgId} : {}),
    sender,
    sk,
    ciphertext:Buffer.concat([Buffer.of(1),iv,c.update(JSON.stringify({...obj,ts:Date.now()})),c.final(),c.getAuthTag()]).toString('base64url')
  };
}
test('Honeypot encrypted relay, wrong network rejection, explicit calls and disconnect',async t=>{
  const old=global.fetch;
  global.location={origin:'https://vesting.fortitude.grexie.com'};
  t.after(()=>{global.fetch=old;delete global.location;});
  let sent,key,session,proposal,uri,reply,attempt=0,requests=0;
  const wallet='https://honeypot.grexie.com';
  const launch=link=>{
    const url=new URL(link);
    assert.equal(url.origin,wallet);
    assert.equal(url.search,'');
    uri=new URLSearchParams(url.hash.slice(1)).get('wc');
    key=Buffer.from(new URLSearchParams(uri.split('?')[1]).get('symKey'),'hex');
    assert.equal(hash(key),sent.topic);
    assert.ok(uri.startsWith('wc:'+sent.topic+'@2?'));
    proposal=unpack(key,sent);
    assert.deepEqual(proposal.requiredChains,['fortitude:4134']);
    assert.deepEqual(proposal.methods,['fort_signTransaction']);
  };
  global.fetch=async(url,opts)=>{
    assert.ok(url.startsWith(wallet+'/api/wc/'));
    assert.equal(opts.credentials,'omit');
    assert.equal(opts.redirect,'error');
    const row=JSON.parse(opts.body);
    if (url.endsWith('/publish')) {
      sent=row;
      assert.match(row.auth, /^[0-9a-f]{64}$/);
      if (session && row.topic===hash(session)) {
        assert.equal(row.auth, relayAuth(session));
        const body=unpack(session,row);
        if (body.type==='wc_session_request') {
          assert.equal(body.method,'fort_signTransaction');
          assert.equal(body.chainId,'fortitude:4134');
          assert.deepEqual(body.params,[{to:funds[requests].to,data:[33,173,3,9],value:'0',gas_limit:2000000,chain_id:4134,genesis_hash:pin.genesisHash,rpc_url:'https://rpc.mainnet.fortitude.grexie.com'}]);
          requests++;
          reply=pack(session,row.topic,{type:'wc_session_response',id:body.id,result:'cd'.repeat(32)});
        } else assert.equal(body.type,'wc_session_delete');
      }
    } else if (url.endsWith('/poll')) {
      if (row.topic===hash(key)) {
        assert.equal(row.auth, relayAuth(key));
        const peer=await crypto.subtle.generateKey('X25519',false,['deriveBits']);
        const pub=await crypto.subtle.importKey('raw',Buffer.from(proposal.proposerPublicKey,'hex'),'X25519',false,[]);
        const secret=await crypto.subtle.deriveBits({name:'X25519',public:pub},peer.privateKey,256);
        session=Buffer.from(hkdfSync('sha256',Buffer.from(secret),Buffer.alloc(32),'honeypot:wc:e2e:v2',32));
        const chain=attempt++?'fortitude:4134':'fortitude:4080';
        reply=pack(key,row.topic,{type:'wc_session_settle',proposalId:proposal.id,
          responderPublicKey:Buffer.from(await crypto.subtle.exportKey('raw',peer.publicKey)).toString('hex'),
          accounts:[chain+':'+funds[0].to],chains:[chain],walletMeta:{url:wallet}});
      } else {
        assert.equal(row.topic,hash(session));
        assert.equal(row.auth, relayAuth(session));
      }
      // Include a poisoned ciphertext with high sk to verify cursor does not advance on failed decryption
      return Response.json({messages:[sent,{sender:'attacker',sk:'999999999999999#bad',ciphertext:'invalid'},reply]});
    } else {
      assert.match(row.auth, /^[0-9a-f]{64}$/);
      assert.deepEqual(row.sks,['1']);
    }
    return Response.json({});
  };
  await assert.rejects(pair(launch));
  assert.equal(attempt,0);
  await assert.rejects(pair(launch,pin));
  const wc=await pair(launch,pin);
  assert.equal(wc.code.replace('-',''),hash('safety:'+hash(session)).slice(0,8).toUpperCase());
  await assert.rejects(wc.release(4));
  for(let i=0;i<4;i++) assert.equal(await wc.release(i),'cd'.repeat(32));
  await wc.disconnect();
  await assert.rejects(wc.release(0));
  assert.equal(requests,4);
});
test('wallet session persists afterSk cursor and ignores replayed unacknowledged messages',async t=>{
  const old=global.fetch;
  global.location={origin:'https://vesting.fortitude.grexie.com'};
  t.after(()=>{global.fetch=old;delete global.location;});
  let sent,key,session,proposal,seq=0;
  const pollCursors=[];
  const seenReplies=[];
  const wallet='https://honeypot.grexie.com';
  const launch=link=>{
    const uri=new URLSearchParams(new URL(link).hash.slice(1)).get('wc');
    key=Buffer.from(new URLSearchParams(uri.split('?')[1]).get('symKey'),'hex');
    proposal=unpack(key,sent);
  };
  global.fetch=async(url,opts)=>{
    const row=JSON.parse(opts.body);
    if (url.endsWith('/publish')) {
      sent=row;
      if (session && row.topic===hash(session)) {
        const body=unpack(session,row);
        if (body.type==='wc_session_request') {
          seq++;
          const sk=String(100+seq);
          const msg=pack(session,row.topic,{type:'wc_session_response',id:body.id,result:(seq===1?'aa':'bb').repeat(32)},sk,'msg-'+seq);
          seenReplies.push(msg);
        }
      }
    } else if (url.endsWith('/poll')) {
      if (row.topic===hash(key)) {
        const peer=await crypto.subtle.generateKey('X25519',false,['deriveBits']);
        const pub=await crypto.subtle.importKey('raw',Buffer.from(proposal.proposerPublicKey,'hex'),'X25519',false,[]);
        const secret=await crypto.subtle.deriveBits({name:'X25519',public:pub},peer.privateKey,256);
        session=Buffer.from(hkdfSync('sha256',Buffer.from(secret),Buffer.alloc(32),'honeypot:wc:e2e:v2',32));
        return Response.json({messages:[pack(key,row.topic,{type:'wc_session_settle',proposalId:proposal.id,
          responderPublicKey:Buffer.from(await crypto.subtle.exportKey('raw',peer.publicKey)).toString('hex'),
          accounts:['fortitude:4134:'+funds[0].to],chains:['fortitude:4134'],walletMeta:{url:wallet}},'10','settle-1')]});
      }
      pollCursors.push(row.afterSk ?? null);
      // Replay the unacknowledged first message before delivering the second response
      return Response.json({messages:[...seenReplies]});
    }
    return Response.json({});
  };
  const wc=await pair(launch,pin);
  assert.equal(await wc.release(0),'aa'.repeat(32));
  assert.equal(await wc.release(1),'bb'.repeat(32));
  assert.deepEqual(pollCursors,[null,'101']);
  await wc.disconnect();
});
test('mutated outer row.id replays are dropped and out-of-order row.sk cannot rewind afterSk',async t=>{
  const old=global.fetch;
  global.location={origin:'https://vesting.fortitude.grexie.com'};
  t.after(()=>{global.fetch=old;delete global.location;});
  let sent,key,session,proposal,stage=0,deleteMsg,stage2Resp,validResp;
  const pollCursors=[];
  const ackedSks=[];
  const wallet='https://honeypot.grexie.com';
  const launch=link=>{
    const uri=new URLSearchParams(new URL(link).hash.slice(1)).get('wc');
    key=Buffer.from(new URLSearchParams(uri.split('?')[1]).get('symKey'),'hex');
    proposal=unpack(key,sent);
  };
  global.fetch=async(url,opts)=>{
    const row=JSON.parse(opts.body);
    if (url.endsWith('/publish')) {
      sent=row;
      if (session && row.topic===hash(session)) {
        const body=unpack(session,row);
        if (body.type==='wc_session_request') {
          stage++;
          if (stage===1) {
            deleteMsg=pack(session,row.topic,{type:'wc_session_delete',reason:'peer'},'200','outer-del-1');
          } else if (stage===2) {
            // Deliver valid response with out-of-order sk '180' (< '200') after replaying deleteMsg
            stage2Resp=pack(session,row.topic,{type:'wc_session_response',id:body.id,result:'ee'.repeat(32)},'180','outer-resp-2');
            validResp=stage2Resp;
          } else {
            validResp=pack(session,row.topic,{type:'wc_session_response',id:body.id,result:'ff'.repeat(32)},'250','outer-resp-3');
          }
        }
      }
    } else if (url.endsWith('/poll')) {
      if (row.topic===hash(key)) {
        const peer=await crypto.subtle.generateKey('X25519',false,['deriveBits']);
        const pub=await crypto.subtle.importKey('raw',Buffer.from(proposal.proposerPublicKey,'hex'),'X25519',false,[]);
        const secret=await crypto.subtle.deriveBits({name:'X25519',public:pub},peer.privateKey,256);
        session=Buffer.from(hkdfSync('sha256',Buffer.from(secret),Buffer.alloc(32),'honeypot:wc:e2e:v2',32));
        return Response.json({messages:[pack(key,row.topic,{type:'wc_session_settle',proposalId:proposal.id,
          responderPublicKey:Buffer.from(await crypto.subtle.exportKey('raw',peer.publicKey)).toString('hex'),
          accounts:['fortitude:4134:'+funds[0].to],chains:['fortitude:4134'],walletMeta:{url:wallet}},'10','settle-1')]});
      }
      pollCursors.push(row.afterSk ?? null);
      if (stage===1) return Response.json({messages:[deleteMsg]});
      if (stage===2) {
        // Replay exact deleteMsg ciphertext with mutated outer row.id AND lower out-of-order sk '150'
        const mutatedReplay={...deleteMsg,id:'mutated-outer-id-999',sk:'150'};
        return Response.json({messages:[mutatedReplay,validResp]});
      }
      // Replay already-seen stage2Resp with mutated outer row.id & out-of-order sk '120' before stage 3 response
      const mutatedRespReplay={...stage2Resp,id:'mutated-resp-id-999',sk:'120'};
      return Response.json({messages:[mutatedRespReplay,validResp]});
    } else if (url.endsWith('/ack')) {
      ackedSks.push(...row.sks);
    }
    return Response.json({});
  };
  const wc=await pair(launch,pin);
  // Stage 1: initial wc_session_delete throws and advances afterSk to '200'
  await assert.rejects(wc.release(0), /Honeypot disconnected/);
  // Stage 2: mutated-row.id replay of wc_session_delete is dropped (does NOT throw or rewind afterSk)
  assert.equal(await wc.release(0),'ee'.repeat(32));
  // Stage 3: poll cursor MUST remain '200' (not rewound to '150' or '180'), and mutated stage2Resp replay is dropped
  assert.equal(await wc.release(1),'ff'.repeat(32));
  assert.deepEqual(pollCursors,[null,'200','200']);
  assert.ok(!ackedSks.includes('150') && !ackedSks.includes('120'), 'mutated-row.id replays must never be re-acked');
  await wc.disconnect();
});
