#!/usr/bin/env node
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  DOM_FRC34_KV,
  DOM_FRC34_KV_INIT,
  DOM_FRC34_OWNER,
  DOM_SPEND_PK,
  bytesToHex,
  deriveFrcKoalaSpendSk,
  encodeCall,
  initFortZk,
  proveForlicaCircuit,
  zkPoseidon2HashBytes,
  zkPoseidon2Sponge,
  zkU128ToLimbs5Pad8,
} from "libfortitude";

const contractAddress = process.argv[2];
const countArg = process.argv[3] ?? "0";
if (!contractAddress || !contractAddress.startsWith("fort1")) {
  console.error("Usage: node create-counter.mjs <CONTRACT_ADDRESS> [INITIAL_COUNT]");
  process.exit(1);
}

const initialCount = BigInt(countArg);
if (initialCount < 0n || initialCount >= 1n << 128n) {
  console.error("INITIAL_COUNT must be a uint128 integer");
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

await initFortZk();

const wallet = JSON.parse(fs.readFileSync(walletPath, "utf8"));
const rawSpendKey = Array.isArray(wallet.spend_key)
  ? Uint8Array.from(wallet.spend_key)
  : wallet.spend_key;
const spendSk = deriveFrcKoalaSpendSk(rawSpendKey);

const newTweak = zkPoseidon2HashBytes(randomBytes(32));
const newBlind = zkPoseidon2HashBytes(randomBytes(32));
const ownerPk = zkPoseidon2Sponge(DOM_SPEND_PK, [spendSk]);
const newStealth = zkPoseidon2Sponge(DOM_FRC34_OWNER, [ownerPk, newTweak]);
const initNf = zkPoseidon2Sponge(DOM_FRC34_KV_INIT, [spendSk]);
const newCm = zkPoseidon2Sponge(DOM_FRC34_KV, [
  newStealth,
  zkU128ToLimbs5Pad8(initialCount),
  newBlind,
]);

const abi = JSON.parse(fs.readFileSync(abiPath, "utf8"));
const circuits = JSON.parse(fs.readFileSync(circuitsPath, "utf8"));
const createCircuit = circuits.find((c) => c.function_name === "createCounter");
if (!createCircuit) {
  throw new Error("createCounter circuit not found in PrivateCounter.circuits.json");
}

let deployHeight = 0;
try {
  const statusRes = await fetch(`${rpcUrl}/status`);
  if (statusRes.ok) {
    const st = await statusRes.json();
    const h = Number(st.finalized_height ?? st.height ?? 0);
    if (Number.isSafeInteger(h) && h > 0) {
      deployHeight = Math.max(0, h - 50);
    }
  }
} catch {
  // Optional hint for log paging; update-counter.mjs falls back safely if 0.
}

const t0 = Date.now();
const proof = proveForlicaCircuit(createCircuit, contractAddress, {
  privateDigests: {
    spendSk,
    newTweak,
    newBlind,
  },
  privateU128s: {
    newCount: initialCount,
  },
  publicBytes32: {
    initNf,
    newCm,
  },
  chainId,
});
const proveMs = Date.now() - t0;

const calldata = encodeCall(abi, "createCounter", [initNf, newCm, proof.proof]);
fs.writeFileSync("create-counter.calldata.bin", calldata);
fs.writeFileSync(
  "counter-state.json",
  JSON.stringify(
    {
      contractAddress,
      chainId,
      count: initialCount.toString(),
      tweakHex: bytesToHex(newTweak),
      blindHex: bytesToHex(newBlind),
      commitmentHex: bytesToHex(newCm),
      initNfHex: bytesToHex(initNf),
      deployHeight,
    },
    null,
    2
  ) + "\n",
  { mode: 0o600 }
);

console.log(`l2 proof bytes ${proof.proof.length} prove ms ${proveMs}`);
console.log(
  `calldata bytes ${calldata.length} initNf ${bytesToHex(initNf)} newCm ${bytesToHex(newCm)}`
);
