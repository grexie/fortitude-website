#!/usr/bin/env node
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  DOM_FRC34_KV,
  DOM_FRC34_NF,
  DOM_FRC34_OWNER,
  DOM_SPEND_PK,
  ShieldedMapTree,
  bytesToHex,
  deriveFrcKoalaSpendSk,
  encodeCall,
  fip4Selector,
  hexToBytes,
  initFortZk,
  proveForlicaCircuit,
  zkPoseidon2HashBytes,
  zkPoseidon2Sponge,
  zkU128ToLimbs5Pad8,
} from "libfortitude";

const contractAddress = process.argv[2];
const nextCountArg = process.argv[3];
const deployHeightArg = process.argv[4];
if (!contractAddress || !contractAddress.startsWith("fort1") || nextCountArg === undefined) {
  console.error("Usage: node update-counter.mjs <CONTRACT_ADDRESS> <NEW_COUNT> [DEPLOY_HEIGHT]");
  process.exit(1);
}

const newCount = BigInt(nextCountArg);
if (newCount < 0n || newCount >= 1n << 128n) {
  console.error("NEW_COUNT must be a uint128 integer");
  process.exit(1);
}

const rpcUrl = (
  process.env.FORT_RPC || "https://rpc.testnet-maranaia.fortitude.grexie.com"
).replace(/\/+$/, "");
const chainId = Number(process.env.FORT_CHAIN_ID || "4314");
const walletPath = process.env.FORT_WALLET || path.resolve("../wallet/quickstart.json");
const abiPath = process.env.FORT_ABI || path.resolve("../contracts/PrivateCounter.abi.json");
const circuitsPath =
  process.env.FORT_CIRCUITS || path.resolve("../contracts/PrivateCounter.circuits.json");
const statePath = process.env.FORT_COUNTER_STATE || path.resolve("counter-state.json");

async function viewCall(dataHex) {
  const res = await fetch(`${rpcUrl}/call`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ to: contractAddress, data_hex: dataHex }),
  });
  if (!res.ok) {
    throw new Error(`/call failed with HTTP ${res.status}`);
  }
  const json = await res.json();
  if (!json.ok && json.error) {
    throw new Error(`/call reverted: ${json.error}`);
  }
  return String(json.output_hex || "").replace(/^0x/, "");
}

function decodeU64Le(hex) {
  const bytes = hexToBytes(hex);
  if (bytes.length < 8) throw new Error(`expected 8 bytes for u64, got ${bytes.length}`);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, 8);
  return Number(dv.getBigUint64(0, true));
}

async function fetchNotesetLeaves(startHint, expectedCount) {
  const statusRes = await fetch(`${rpcUrl}/status`);
  if (!statusRes.ok) throw new Error(`/status failed with HTTP ${statusRes.status}`);
  const status = await statusRes.json();
  const tip = Number(status.finalized_height ?? status.height ?? 0);

  const allLogs = [];
  const step = 1000;
  const fromStart = Math.max(0, startHint);
  for (let from = fromStart; from <= tip; from += step) {
    const to = Math.min(tip, from + step - 1);
    const url = `${rpcUrl}/logs?address=${encodeURIComponent(contractAddress)}&from_block=${from}&to_block=${to}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`/logs (${from}..${to}) failed with HTTP ${res.status}`);
    const page = await res.json();
    for (const log of page.logs || []) {
      if (log.removed) continue;
      if (log.event_name === "CounterCreated" || log.event_name === "CounterUpdated") {
        allLogs.push(log);
      }
    }
  }

  // If the saved deployHeight hint was newer than earlier events, walk backward to block 0.
  if (allLogs.length < expectedCount && fromStart > 0) {
    for (let to = fromStart - 1; to >= 0 && allLogs.length < expectedCount; to -= step) {
      const from = Math.max(0, to - step + 1);
      const url = `${rpcUrl}/logs?address=${encodeURIComponent(contractAddress)}&from_block=${from}&to_block=${to}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`/logs (${from}..${to}) failed with HTTP ${res.status}`);
      const page = await res.json();
      for (const log of page.logs || []) {
        if (log.removed) continue;
        if (log.event_name === "CounterCreated" || log.event_name === "CounterUpdated") {
          allLogs.push(log);
        }
      }
    }
  }

  allLogs.sort((a, b) => {
    if (a.block_height !== b.block_height) return a.block_height - b.block_height;
    if (a.tx_index !== b.tx_index) return a.tx_index - b.tx_index;
    return a.log_index - b.log_index;
  });

  return allLogs.map((log) => {
    const argsHex = String(log.args_hex || "").replace(/^0x/, "");
    if (argsHex.length < 128) {
      throw new Error(`unexpected ${log.event_name} args_hex length ${argsHex.length}`);
    }
    return argsHex.slice(64, 128).toLowerCase();
  });
}

await initFortZk();

const wallet = JSON.parse(fs.readFileSync(walletPath, "utf8"));
const rawSpendKey = Array.isArray(wallet.spend_key)
  ? Uint8Array.from(wallet.spend_key)
  : wallet.spend_key;
const spendSk = deriveFrcKoalaSpendSk(rawSpendKey);

const state = JSON.parse(fs.readFileSync(statePath, "utf8"));
if (state.contractAddress && state.contractAddress !== contractAddress) {
  throw new Error(
    `counter-state.json belongs to ${state.contractAddress}, not ${contractAddress}`
  );
}

const prevTweak = hexToBytes(state.tweakHex);
const prevBlind = hexToBytes(state.blindHex);
const prevCount = BigInt(state.count);
const prevCmHex = state.commitmentHex.toLowerCase();

const ownerPk = zkPoseidon2Sponge(DOM_SPEND_PK, [spendSk]);
const prevStealth = zkPoseidon2Sponge(DOM_FRC34_OWNER, [ownerPk, prevTweak]);
const prevCm = zkPoseidon2Sponge(DOM_FRC34_KV, [
  prevStealth,
  zkU128ToLimbs5Pad8(prevCount),
  prevBlind,
]);
if (bytesToHex(prevCm) !== prevCmHex) {
  throw new Error("Local counter-state.json commitment does not match wallet spend key");
}

const merkleRootSel = bytesToHex(fip4Selector("merkleRoot()"));
const nextLeafSel = bytesToHex(fip4Selector("nextLeafIndex()"));
const chainRootHex = (await viewCall(merkleRootSel)).toLowerCase();
const expectedLeaves = decodeU64Le(await viewCall(nextLeafSel));

const startHint =
  deployHeightArg !== undefined
    ? Number(deployHeightArg)
    : Number(state.deployHeight || 0);
const leaves = await fetchNotesetLeaves(startHint, expectedLeaves);
const tree = new ShieldedMapTree(leaves);
const localRootHex = bytesToHex(tree.root()).toLowerCase();
if (localRootHex !== chainRootHex) {
  throw new Error(
    `Reconstructed noteset root ${localRootHex} does not match on-chain merkleRoot() ${chainRootHex} (leaves=${leaves.length}, expected=${expectedLeaves})`
  );
}
console.log(`noteset leaves ${leaves.length} root matches chain`);

const leafIdx = leaves.indexOf(prevCmHex);
if (leafIdx < 0) {
  throw new Error(
    `Previous commitment ${prevCmHex} not found in on-chain noteset yet. Wait for createCounter finality and retry.`
  );
}
const prevPath = tree.merklePath(leafIdx);
const anchorRoot = tree.root();
const prevNf = zkPoseidon2Sponge(DOM_FRC34_NF, [spendSk, prevCm]);

const newTweak = zkPoseidon2HashBytes(randomBytes(32));
const newBlind = zkPoseidon2HashBytes(randomBytes(32));
const newStealth = zkPoseidon2Sponge(DOM_FRC34_OWNER, [ownerPk, newTweak]);
const newCm = zkPoseidon2Sponge(DOM_FRC34_KV, [
  newStealth,
  zkU128ToLimbs5Pad8(newCount),
  newBlind,
]);

const abi = JSON.parse(fs.readFileSync(abiPath, "utf8"));
const circuits = JSON.parse(fs.readFileSync(circuitsPath, "utf8"));
const updateCircuit = circuits.find((c) => c.function_name === "updateCounter");
if (!updateCircuit) {
  throw new Error("updateCounter circuit not found in PrivateCounter.circuits.json");
}

const t0 = Date.now();
const proof = proveForlicaCircuit(updateCircuit, contractAddress, {
  privateDigests: {
    spendSk,
    prevTweak,
    prevBlind,
    newTweak,
    newBlind,
  },
  privateU128s: {
    prevCount,
    newCount,
  },
  privateMerklePaths: {
    prevPath,
  },
  publicBytes32: {
    anchorRoot,
    prevNf,
    newCm,
  },
  chainId,
});
const proveMs = Date.now() - t0;

const calldata = encodeCall(abi, "updateCounter", [
  anchorRoot,
  prevNf,
  newCm,
  proof.proof,
]);
fs.writeFileSync("update-counter.calldata.bin", calldata);
fs.writeFileSync(
  "counter-state.next.json",
  JSON.stringify(
    {
      contractAddress,
      chainId,
      count: newCount.toString(),
      tweakHex: bytesToHex(newTweak),
      blindHex: bytesToHex(newBlind),
      commitmentHex: bytesToHex(newCm),
      prevNfHex: bytesToHex(prevNf),
      deployHeight: startHint,
    },
    null,
    2
  ) + "\n",
  { mode: 0o600 }
);

console.log(`l2 proof bytes ${proof.proof.length} prove ms ${proveMs}`);
