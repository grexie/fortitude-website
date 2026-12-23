import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash, randomBytes, createCipheriv, createDecipheriv, hkdfSync} from 'node:crypto';
import {NETWORK, funds, UNIT, TERM, snapshot, receipt, vested} from '../public/chain.js';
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
  Buffer.from(manifest[roles[index]].address.slice(7),'base64url').copy(cfg,9);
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
test('verify all four contracts at one final head, including all beneficiary bytes',async()=>{
  const data = await snapshot(pin,read);
  assert.equal(data.rows.length,4);
  assert.equal(data.rows[0].due,5500000n*UNIT-1n);
  for (const [path,change] of [
    ['status',s=>s.chain_id=4080],['status',s=>s.genesis_hash='00'.repeat(32)],
    ['status',s=>s.finalized_height--],['block-header',s=>s.timestamp_ms-=310000],
    ['account',s=>s.code_hash[2]=1],['storage',s=>s.value_hex='ef'+s.value_hex.slice(2)],
    ['storage',s=>s.value_hex=s.value_hex.slice(0,-2)+'99'],['call',s=>s.height++],
    ['call',s=>s.output_hex=amount(0n)],['call',s=>s.state_root='99'.repeat(32)]
  ]) await assert.rejects(snapshot(pin,(p,b)=>{const v=read(p,b);if(p.startsWith(path))change(v);return v;}));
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
function pack(key,topic,obj) {
  const sender='wallet';
  const iv=randomBytes(12), c=createCipheriv('aes-256-gcm',key,iv);
  c.setAAD(Buffer.from(topic+':'+sender));
  return {sender,sk:'1',ciphertext:Buffer.concat([Buffer.of(1),iv,c.update(JSON.stringify({...obj,ts:Date.now()})),c.final(),c.getAuthTag()]).toString('base64url')};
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
          assert.deepEqual(body.params,[{to:funds[requests].to,data:[33,173,3,9],value:'0',gas_limit:2000000,chain_id:4134,genesis_hash:pin.genesisHash,rpc_url:'https://rpc.fortitude.grexie.com'}]);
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
