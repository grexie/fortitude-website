(() => {
  'use strict';

  const root = document.getElementById('economics');
  if (!root) return;

  // Protocol constants from crates/fort-node/src/economics.rs (FIP-100 / FIP-110 / FIP-112)
  const ERA_0_TOTAL_FORT = 30_000_000;
  const ERA_DAYS = 1_460; // 4 nominal years (35,040 hourly epochs)
  const SECONDS_PER_DAY = 86_400;
  const VALIDATOR_KEY_WEIGHT_CAP = 0.10; // FIP-109 per-validator-key committee voting-weight cap (not Sybil-resistant against multi-key operators)

  const ERAS = [
    { label: 'Era 0, Years 0–4', short: 'Years 0–4' },
    { label: 'Era 1, Years 4–8', short: 'Years 4–8' },
    { label: 'Era 2, Years 8–12', short: 'Years 8–12' },
    { label: 'Era 3, Years 12–16', short: 'Years 12–16' },
    { label: 'Era 4, Years 16–20', short: 'Years 16–20' },
  ];

  // Smooth logarithmic-feel TPS steps (10 TPS .. 5,000 TPS)
  const TPS_MIN = 10;
  const TPS_MAX = 5000;

  // Smooth logarithmic FORT price scale ($0.05 .. $100,000)
  const PRICE_MIN = 0.05;
  const PRICE_MAX = 100_000;
  const PRICE_STEPS = 200;

  const ROLES = {
    validator: {
      name: 'Validator',
      pillarShare: 0.15,
      pillText: '15% BFT Consensus pillar',
      infraLabel: 'Supply',
      minNodes: 10,
      maxNodes: 100,
      defaultNodes: 40,
      unitSingular: 'validator',
      unitPlural: 'validators',
      computeModel(tps, era, nodeCount) {
        const eraPool = (ERA_0_TOTAL_FORT / Math.pow(2, era)) / ERA_DAYS;
        const txPerDay = tps * SECONDS_PER_DAY;
        // 15% BFT consensus pillar + modest optional priority fee tips
        const priorityTipsFort = txPerDay * 2e-8;
        const dailyFort = (eraPool * 0.15 + priorityTipsFort) / nodeCount;

        // Hardware class scales realistically with TPS load
        let tier = 'c7g.large';
        let computeDay = 2.40;
        let nvmeDay = 1.20;
        if (tps >= 2000) {
          tier = 'c7g.4xlarge';
          computeDay = 14.40;
          nvmeDay = 3.60;
        } else if (tps >= 750) {
          tier = 'c7g.2xlarge';
          computeDay = 7.60;
          nvmeDay = 2.60;
        } else if (tps >= 150) {
          tier = 'c7g.xlarge';
          computeDay = 4.20;
          nvmeDay = 1.80;
        }
        // Batched P2P gossip (~5.6 KB/tx including FIP-118 ML-KEM-1024 +960 B/tx across bounded peer fanout)
        const dailyGb = (txPerDay * 5600) / 1e9;
        const bandwidthDay = dailyGb * 0.025;
        const dailyCost = computeDay + nvmeDay + bandwidthDay;

        return {
          dailyFort,
          dailyCost,
          tierDesc: `${tier} + NVMe + P2P`,
          infraSub: `${nodeCount} active committee, ${tier} class`,
          pillDesc: `15% BFT Consensus, ${tier}`,
        };
      },
    },
    archive: {
      name: 'Archive Node',
      pillarShare: 0.35,
      pillText: '25% Archive + 10% Retrieval pillars',
      infraLabel: 'Supply',
      minNodes: 10,
      maxNodes: 250,
      defaultNodes: 60,
      unitSingular: 'archive node',
      unitPlural: 'archive nodes',
      computeModel(tps, era, nodeCount) {
        const eraPool = (ERA_0_TOTAL_FORT / Math.pow(2, era)) / ERA_DAYS;
        const txPerDay = tps * SECONDS_PER_DAY;
        const dailyFort = (eraPool * 0.35) / nodeCount;

        const tier = tps >= 1000 ? 'c7g.4xlarge' : 'c7g.2xlarge';
        const computeDay = tps >= 1000 ? 11.80 : 6.80;
        // Exact batched archive growth including FIP-118 ML-KEM-1024 +960 B/tx (~5.6 GB / 1M tx)
        const dailyGb = (txPerDay / 1e6) * 5.6;
        const rollingTb = Math.max(4, (dailyGb * 180) / 1000);
        // Blended hot NVMe + erasure-coded shard storage (~$0.035/GB-mo = $1.167/TB-day)
        const storageDay = rollingTb * 1.17;
        // Retrieval audit egress
        const egressDay = dailyGb * 0.35 * 0.02;
        const dailyCost = computeDay + storageDay + egressDay;

        return {
          dailyFort,
          dailyCost,
          tierDesc: `${tier}, ${rollingTb.toFixed(1)} TB NVMe/S3`,
          infraSub: `${nodeCount} archive nodes, ${rollingTb.toFixed(1)} TB footprint`,
          pillDesc: `35% Archive + Retrieval, ${tier}`,
        };
      },
    },
    prover: {
      name: 'Prover Worker',
      pillarShare: 0.20,
      pillText: '20% Proof Network (useful work)',
      infraLabel: 'Supply',
      minNodes: 5,
      maxNodes: 200,
      defaultNodes: 20,
      unitSingular: 'worker',
      unitPlural: 'prover workers',
      computeModel(tps, era, nodeCount) {
        const eraPool = (ERA_0_TOTAL_FORT / Math.pow(2, era)) / ERA_DAYS;
        // Historical uncalibrated v0.8.3 (q=13, commit_pow=0) baseline: 105.75 TPS on 64-vCPU c7a.16xlarge
        // => ~26.4 TPS per 16-vCPU c7a.4xlarge, ~$3.65 / 1M tx Spot. Hardened v0.9.0 V17 FRI (q=54..76,
        // batch_pow=20..26, ood_pow=12..14, lookup_pow=10..17) incurs higher proving cost until V17 re-benchmarking runs.
        const workerMaxTps = 26.4;
        const provedNetworkTps = Math.min(tps, nodeCount * workerMaxTps);
        const workerTps = provedNetworkTps / nodeCount;
        const utilization = Math.min(1, workerTps / workerMaxTps);

        // FIP-110 useful-work-only emission ramps with verified throughput up to 20% ceiling + FIP-100 prover fee escrow
        const usefulFactor = Math.min(1, provedNetworkTps / 1000);
        const proverFeeFort = provedNetworkTps * SECONDS_PER_DAY * 1e-8;
        const dailyPoolFort = eraPool * 0.20 * usefulFactor + proverFeeFort;
        const dailyFort = dailyPoolFort / nodeCount;

        // Uncalibrated historical v0.8.3 Spot baseline (~$3.65 / 1M tx) + $1.40 standby + $0.40 NVMe/net
        const txProvedDay = workerTps * SECONDS_PER_DAY;
        const proveComputeDay = (txProvedDay / 1e6) * 3.65;
        const dailyCost = 1.80 + proveComputeDay;
        const utilPct = Math.round(utilization * 100);

        return {
          dailyFort,
          dailyCost,
          tierDesc: `c7a.4xlarge Spot (v0.8.3 hist. baseline), ${utilPct}% load`,
          infraSub: `${nodeCount} workers, ${utilPct}% of 26.4 TPS/node (uncalibrated v0.8.3 q=13 baseline; v0.9.5 re-bench TBD)`,
          pillDesc: `20% Proof Network, c7a.4xlarge Spot (v0.8.3 baseline)`,
        };
      },
    },
    storage: {
      name: 'Storage Node',
      pillarShare: 0.30,
      pillText: '30% PoRep / PoSt Capacity pillar',
      infraLabel: 'Supply',
      minNodes: 20,
      maxNodes: 500,
      defaultNodes: 100,
      unitSingular: 'storage node',
      unitPlural: 'storage nodes',
      computeModel(tps, era, nodeCount) {
        const eraPool = (ERA_0_TOTAL_FORT / Math.pow(2, era)) / ERA_DAYS;
        const dailyFort = (eraPool * 0.30) / nodeCount;

        // 16 TB sealed PoRep/PoSt sectors + lightweight c7g.large host
        const computeDay = 2.60;
        const sectorStorageDay = 5.40;
        const syncEgressDay = ((tps * SECONDS_PER_DAY) / 1e6) * 0.08;
        const dailyCost = computeDay + sectorStorageDay + syncEgressDay;

        return {
          dailyFort,
          dailyCost,
          tierDesc: 'c7g.large, 16 TB PoRep/PoSt',
          infraSub: `${nodeCount} storage nodes, 16 TB sealed sectors`,
          pillDesc: '30% Storage Capacity, 16 TB PoSt',
        };
      },
    },
  };

  // DOM refs
  const roleSelect = document.getElementById('econ-role');
  const rolePill = document.getElementById('econ-role-pill');
  const tpsInput = document.getElementById('econ-tps');
  const eraInput = document.getElementById('econ-era');
  const infraInput = document.getElementById('econ-infra');
  const ownedInput = document.getElementById('econ-owned');
  const priceInput = document.getElementById('econ-price');

  const tpsValEl = document.getElementById('econ-tps-val');
  const tpsSubEl = document.getElementById('econ-tps-sub');
  const eraValEl = document.getElementById('econ-era-val');
  const eraSubEl = document.getElementById('econ-era-sub');
  const infraValEl = document.getElementById('econ-infra-val');
  const infraSubEl = document.getElementById('econ-infra-sub');
  const ownedValEl = document.getElementById('econ-owned-val');
  const ownedSubEl = document.getElementById('econ-owned-sub');
  const ownedHintEl = document.getElementById('econ-owned-hint');
  const priceValEl = document.getElementById('econ-price-val');
  const priceSubEl = document.getElementById('econ-price-sub');

  const statGrossEl = document.getElementById('econ-stat-gross');
  const statGrossSubEl = document.getElementById('econ-stat-gross-sub');
  const statCostEl = document.getElementById('econ-stat-cost');
  const statCostSubEl = document.getElementById('econ-stat-cost-sub');
  const statNetCardEl = document.getElementById('econ-stat-net-card');
  const statNetEl = document.getElementById('econ-stat-net');
  const statNetSubEl = document.getElementById('econ-stat-net-sub');
  const statBeEl = document.getElementById('econ-stat-be');
  const statBeSubEl = document.getElementById('econ-stat-be-sub');

  const chartTitleEl = document.getElementById('econ-chart-title');
  const chartSubEl = document.getElementById('econ-chart-sub');
  const svg = document.getElementById('econ-svg');

  if (!roleSelect || !svg) return;

  // State
  let currentRole = 'validator';
  let hoverPrice = null;
  let draggingChart = false;
  let lastMaxX = 5;

  // Log mapping helpers for crisp slider feel
  function sliderToLog(pos, minVal, maxVal, steps) {
    const t = pos / (steps || 100);
    return minVal * Math.pow(maxVal / minVal, t);
  }

  function logToSlider(val, minVal, maxVal, steps) {
    const maxStep = steps || 100;
    const clamped = Math.max(minVal, Math.min(maxVal, val));
    return Math.round((Math.log(clamped / minVal) / Math.log(maxVal / minVal)) * maxStep);
  }

  function roundNiceTps(raw) {
    if (raw < 50) return Math.round(raw / 5) * 5;
    if (raw < 250) return Math.round(raw / 10) * 10;
    if (raw < 1000) return Math.round(raw / 25) * 25;
    return Math.round(raw / 100) * 100;
  }

  function roundNicePrice(raw) {
    if (raw >= PRICE_MAX * 0.995) return PRICE_MAX;
    if (raw < 0.25) return Math.round(raw * 100) / 100;
    if (raw < 2) return Math.round(raw * 20) / 20;
    if (raw < 10) return Math.round(raw * 10) / 10;
    if (raw < 50) return Math.round(raw * 2) / 2;
    if (raw < 250) return Math.round(raw);
    if (raw < 1000) return Math.round(raw / 5) * 5;
    if (raw < 5000) return Math.round(raw / 25) * 25;
    if (raw < 25000) return Math.round(raw / 100) * 100;
    return Math.round(raw / 500) * 500;
  }

  function getTps() {
    return roundNiceTps(sliderToLog(Number(tpsInput.value), TPS_MIN, TPS_MAX, 100));
  }

  function getEra() {
    return Number(eraInput.value);
  }

  function getNodeCount() {
    const role = ROLES[currentRole];
    const t = Number(infraInput.value) / 100;
    const raw = role.minNodes + t * (role.maxNodes - role.minNodes);
    return Math.max(role.minNodes, Math.min(role.maxNodes, Math.round(raw)));
  }

  function syncOwnedBounds(totalNodes) {
    ownedInput.max = String(totalNodes);
    const cur = Math.max(1, Math.min(totalNodes, Math.round(Number(ownedInput.value) || 1)));
    ownedInput.value = String(cur);
    return cur;
  }

  function getPrice() {
    return roundNicePrice(sliderToLog(Number(priceInput.value), PRICE_MIN, PRICE_MAX, PRICE_STEPS));
  }

  function setInfraForRole(roleKey) {
    const role = ROLES[roleKey];
    const pct = ((role.defaultNodes - role.minNodes) / (role.maxNodes - role.minNodes)) * 100;
    infraInput.value = String(Math.round(pct));
  }

  // Formatting helpers
  function fmtUsd(val, signed) {
    const abs = Math.abs(val);
    let body;
    if (abs >= 1e9) {
      body = '$' + (abs / 1e9).toFixed(2) + 'B';
    } else if (abs >= 1e6) {
      body = '$' + (abs / 1e6).toFixed(abs >= 1e7 ? 1 : 2) + 'M';
    } else if (abs >= 10000) {
      body = '$' + Math.round(abs).toLocaleString('en-US');
    } else if (abs >= 100) {
      body = '$' + abs.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
    } else if (abs >= 1) {
      body = '$' + abs.toFixed(2);
    } else if (abs >= 0.01) {
      body = '$' + abs.toFixed(3);
    } else {
      body = '$' + abs.toFixed(4);
    }
    if (val < -1e-9) return '-' + body;
    if (signed && val > 1e-9) return '+' + body;
    return body;
  }

  function fmtPrice(val) {
    if (val >= 1000) return '$' + Math.round(val).toLocaleString('en-US');
    if (val >= 100) return '$' + Math.round(val).toLocaleString('en-US');
    if (val >= 1) return '$' + val.toFixed(2);
    return '$' + val.toFixed(3);
  }

  function fmtAxisUsd(val) {
    const abs = Math.abs(val);
    const sign = val < 0 ? '-' : '';
    if (abs === 0) return '$0';
    if (abs >= 1e9) return sign + '$' + (abs / 1e9).toFixed(1) + 'B';
    if (abs >= 1e6) return sign + '$' + (abs / 1e6).toFixed(abs >= 1e7 || abs % 1e6 === 0 ? 0 : 1) + 'M';
    if (abs >= 1000) return sign + '$' + (abs / 1000).toFixed(abs >= 10000 || abs % 1000 === 0 ? 0 : 1) + 'k';
    if (abs >= 10) return sign + '$' + Math.round(abs);
    return sign + '$' + abs.toFixed(1);
  }

  function fmtAxisPrice(val) {
    if (val === 0) return '$0';
    if (val >= 1000) return '$' + (val / 1000).toFixed(val >= 10000 || val % 1000 === 0 ? 0 : 1) + 'k';
    if (val >= 10) return '$' + Math.round(val);
    if (Number.isInteger(val)) return '$' + val;
    return '$' + val.toFixed(2).replace(/0$/, '');
  }

  function fmtFort(val) {
    if (val >= 100) return val.toLocaleString('en-US', { maximumFractionDigits: 1 });
    if (val >= 10) return val.toFixed(2);
    return val.toFixed(3);
  }

  function fmtTps(tps) {
    if (tps >= 1000) {
      const k = tps / 1000;
      return (Number.isInteger(k) ? k.toFixed(0) : k.toFixed(1)) + 'k TPS';
    }
    return tps.toLocaleString('en-US') + ' TPS';
  }

  function niceCeiling(val) {
    if (val <= 0) return 10;
    const exp = Math.floor(Math.log10(val));
    const base = Math.pow(10, exp);
    const norm = val / base;
    if (norm <= 1.2) return 1.2 * base;
    if (norm <= 1.5) return 1.5 * base;
    if (norm <= 2) return 2 * base;
    if (norm <= 2.5) return 2.5 * base;
    if (norm <= 3) return 3 * base;
    if (norm <= 4) return 4 * base;
    if (norm <= 5) return 5 * base;
    if (norm <= 6) return 6 * base;
    if (norm <= 8) return 8 * base;
    return 10 * base;
  }

  // SVG element builder
  const SVG_NS = 'http://www.w3.org/2000/svg';
  function el(tag, attrs, text) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        node.setAttribute(k, String(v));
      }
    }
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // Chart geometry constants
  const W = 720;
  const H = 370;
  const PAD_L = 70;
  const PAD_R = 26;
  const PAD_T = 26;
  const PAD_B = 52;
  const PLOT_W = W - PAD_L - PAD_R;
  const PLOT_H = H - PAD_T - PAD_B;

  function render() {
    const role = ROLES[currentRole];
    const tps = getTps();
    const era = getEra();
    const nodeCount = getNodeCount();
    const ownedCount = syncOwnedBounds(nodeCount);
    const selectedPrice = getPrice();

    const model = role.computeModel(tps, era, nodeCount);
    const physicalShare = ownedCount / nodeCount;
    const isValidator = currentRole === 'validator';
    const eligibleShare = isValidator
      ? Math.min(physicalShare, VALIDATOR_KEY_WEIGHT_CAP)
      : physicalShare;
    const isCapped = isValidator && physicalShare > VALIDATOR_KEY_WEIGHT_CAP + 1e-9;

    // Physical nodes always incur infrastructure cost; Validator key weight is capped at 10% per validator key (FIP-109)
    const networkRoleDailyFort = model.dailyFort * nodeCount;
    const dailyFort = networkRoleDailyFort * eligibleShare;
    const dailyCost = model.dailyCost * ownedCount;
    const breakEven = dailyFort > 0 ? dailyCost / dailyFort : Infinity;

    const grossAtSelected = dailyFort * selectedPrice;
    const netAtSelected = grossAtSelected - dailyCost;

    // Update control labels & readouts
    rolePill.textContent = isValidator ? `${model.pillDesc}, 10% key cap` : model.pillDesc;

    const txPerDayM = (tps * SECONDS_PER_DAY) / 1e6;
    tpsValEl.textContent = fmtTps(tps);
    tpsSubEl.textContent = `${txPerDayM >= 100 ? Math.round(txPerDayM) : txPerDayM.toFixed(1)}M tx / day`;

    const eraDailyPool = (ERA_0_TOTAL_FORT / Math.pow(2, era)) / ERA_DAYS;
    eraValEl.textContent = ERAS[era].label;
    eraSubEl.textContent = `${Math.round(eraDailyPool).toLocaleString('en-US')} FORT/day network pool`;

    infraValEl.textContent = `${nodeCount} ${nodeCount === 1 ? role.unitSingular : role.unitPlural}`;
    infraSubEl.textContent = model.infraSub;

    const physPct = physicalShare * 100;
    const physStr = physPct >= 10 ? physPct.toFixed(1) : physPct.toFixed(2);
    ownedValEl.textContent = `${ownedCount} ${ownedCount === 1 ? role.unitSingular : role.unitPlural}`;
    ownedSubEl.classList.toggle('econ-cap-warn', isCapped);
    if (isCapped) {
      ownedSubEl.textContent = `${physStr}% physical, capped at 10% per-validator-key weight`;
    } else if (isValidator) {
      ownedSubEl.textContent = `${physStr}% physical & voting weight (10% per-key cap)`;
    } else {
      ownedSubEl.textContent = `${physStr}% of network supply`;
    }
    ownedHintEl.textContent = isValidator
      ? `1 – ${nodeCount} (10% cap)`
      : `1 – ${nodeCount} nodes`;

    priceValEl.textContent = fmtPrice(selectedPrice);
    priceSubEl.textContent = `FORT/USD, click chart to adjust`;

    // Update summary cards
    statGrossEl.textContent = fmtUsd(grossAtSelected, false);
    statGrossSubEl.textContent = isCapped
      ? `${fmtFort(dailyFort)} FORT/day (10% cap), ${fmtUsd(grossAtSelected * 30, false)}/mo`
      : `${fmtFort(dailyFort)} FORT/day, ${fmtUsd(grossAtSelected * 30, false)}/mo`;

    statCostEl.textContent = fmtUsd(dailyCost, false);
    statCostSubEl.textContent = `${ownedCount}× ${model.tierDesc}, ${fmtUsd(dailyCost * 30, false)}/mo`;

    statNetEl.textContent = fmtUsd(netAtSelected, true);
    statNetEl.className = 'econ-stat-val ' + (netAtSelected >= 0 ? 'econ-stat-val-pos' : 'econ-stat-val-neg');
    statNetCardEl.classList.toggle('is-negative', netAtSelected < 0);
    if (netAtSelected >= 0) {
      const margin = grossAtSelected > 0 ? (netAtSelected / grossAtSelected) * 100 : 0;
      statNetSubEl.textContent = `${fmtUsd(netAtSelected * 30, true)}/mo, ${margin.toFixed(0)}% operating margin`;
    } else {
      statNetSubEl.textContent = `${fmtUsd(netAtSelected * 30, true)}/mo, below break-even`;
    }

    if (Number.isFinite(breakEven)) {
      statBeEl.textContent = fmtPrice(breakEven);
      if (selectedPrice >= breakEven) {
        const multiple = selectedPrice / breakEven;
        statBeSubEl.textContent = `${multiple >= 10 ? multiple.toFixed(0) : multiple.toFixed(1)}× buffer at current price`;
      } else {
        const needed = breakEven / selectedPrice;
        statBeSubEl.textContent = `${needed.toFixed(1)}× above selected price`;
      }
    } else {
      statBeEl.textContent = '-';
      statBeSubEl.textContent = 'No reward allocation';
    }

    const ownedNoun = ownedCount === 1 ? role.name : `${ownedCount}× ${role.name}s`;
    chartTitleEl.textContent = `${ownedNoun}, Daily Economics vs. FORT Price`;
    chartSubEl.textContent = isCapped
      ? `${fmtTps(tps)}, ${ERAS[era].short}, ${ownedCount}/${nodeCount} physical (10% rewarded weight)`
      : `${fmtTps(tps)}, ${ERAS[era].short}, ${ownedCount} of ${nodeCount} ${role.unitPlural}`;

    // Determine clean X-axis domain [$0 .. maxX] — frozen during chart drag (`[M1]`) so
    // dragging never triggers a runaway X-axis feedback loop!
    const rawMaxX = Math.max(
      2.5,
      selectedPrice * 1.85,
      Number.isFinite(breakEven) ? Math.min(breakEven * 1.65, PRICE_MAX) : 5
    );
    const maxX = draggingChart && dragMaxX !== null ? dragMaxX : niceCeiling(rawMaxX);
    lastMaxX = maxX;

    // Determine clean Y-axis domain [minY .. maxY]
    const maxNetY = dailyFort * maxX - dailyCost;
    const rawMaxY = Math.max(dailyCost * 1.6, maxNetY * 1.12, 10);
    const maxY = niceCeiling(rawMaxY);
    const rawMinY = -Math.max(dailyCost * 1.25, maxY * 0.14);
    const minY = -niceCeiling(Math.abs(rawMinY));

    const xToPx = (p) => PAD_L + (p / maxX) * PLOT_W;
    const yToPx = (v) => PAD_T + ((maxY - v) / (maxY - minY)) * PLOT_H;

    // Clear & rebuild SVG cleanly
    while (svg.firstChild) svg.removeChild(svg.firstChild);

    // Y gridlines (5 clean intervals)
    const yStep = niceCeiling((maxY - minY) / 5);
    const yZeroPx = yToPx(0);

    const gridGroup = el('g');
    const yTicks = [];
    for (let y = Math.ceil(minY / yStep) * yStep; y <= maxY + 1e-6; y += yStep) {
      if (Math.abs(y) < yStep * 0.15) continue; // draw $0 explicitly
      yTicks.push(y);
    }
    yTicks.push(0);

    for (const yVal of yTicks) {
      const py = yToPx(yVal);
      if (py < PAD_T - 2 || py > PAD_T + PLOT_H + 2) continue;
      const isZero = Math.abs(yVal) < 1e-9;
      gridGroup.appendChild(
        el('line', {
          x1: PAD_L,
          y1: py.toFixed(1),
          x2: PAD_L + PLOT_W,
          y2: py.toFixed(1),
          class: isZero ? 'econ-zero-line' : 'econ-grid-line',
        })
      );
      gridGroup.appendChild(
        el(
          'text',
          {
            x: PAD_L - 10,
            y: (py + 4).toFixed(1),
            'text-anchor': 'end',
            class: 'econ-axis-label',
          },
          fmtAxisUsd(yVal)
        )
      );
    }

    // X gridlines (5 ticks)
    const xCount = 5;
    for (let i = 0; i <= xCount; i++) {
      const xVal = (maxX * i) / xCount;
      const px = xToPx(xVal);
      if (i > 0) {
        gridGroup.appendChild(
          el('line', {
            x1: px.toFixed(1),
            y1: PAD_T,
            x2: px.toFixed(1),
            y2: PAD_T + PLOT_H,
            class: 'econ-grid-line',
          })
        );
      }
      gridGroup.appendChild(
        el(
          'text',
          {
            x: px.toFixed(1),
            y: PAD_T + PLOT_H + 18,
            'text-anchor': i === 0 ? 'start' : i === xCount ? 'end' : 'middle',
            class: 'econ-axis-label',
          },
          fmtAxisPrice(xVal)
        )
      );
    }
    svg.appendChild(gridGroup);

    // Axis titles
    svg.appendChild(
      el(
        'text',
        {
          x: PAD_L + PLOT_W / 2,
          y: H - 10,
          'text-anchor': 'middle',
          class: 'econ-axis-title',
        },
        'Price of Fortitude (USD / FORT)'
      )
    );
    svg.appendChild(
      el(
        'text',
        {
          x: 16,
          y: PAD_T + PLOT_H / 2,
          'text-anchor': 'middle',
          transform: `rotate(-90 16 ${(PAD_T + PLOT_H / 2).toFixed(1)})`,
          class: 'econ-axis-title',
        },
        'Daily Value (USD / day)'
      )
    );

    // Shaded profit/loss regions between Net Income line and $0 baseline
    const clampBe = Math.max(0, Math.min(maxX, breakEven));
    if (clampBe > 0) {
      const netAt0 = -dailyCost;
      const netAtBe = dailyFort * clampBe - dailyCost;
      const lossPath = [
        `M ${xToPx(0).toFixed(1)} ${yZeroPx.toFixed(1)}`,
        `L ${xToPx(0).toFixed(1)} ${yToPx(netAt0).toFixed(1)}`,
        `L ${xToPx(clampBe).toFixed(1)} ${yToPx(netAtBe).toFixed(1)}`,
        `L ${xToPx(clampBe).toFixed(1)} ${yZeroPx.toFixed(1)}`,
        'Z',
      ].join(' ');
      svg.appendChild(el('path', { d: lossPath, class: 'econ-area-loss' }));
    }
    if (clampBe < maxX) {
      const netAtMax = dailyFort * maxX - dailyCost;
      const profitPath = [
        `M ${xToPx(clampBe).toFixed(1)} ${yZeroPx.toFixed(1)}`,
        `L ${xToPx(maxX).toFixed(1)} ${yToPx(netAtMax).toFixed(1)}`,
        `L ${xToPx(maxX).toFixed(1)} ${yZeroPx.toFixed(1)}`,
        'Z',
      ].join(' ');
      svg.appendChild(el('path', { d: profitPath, class: 'econ-area-profit' }));
    }

    // Two series lines (Daily Cost & Daily Net Income vs. FORT price)
    // 1. Daily Cost (constant horizontal in USD across FORT price)
    const costY = yToPx(dailyCost);
    svg.appendChild(
      el('line', {
        x1: xToPx(0).toFixed(1),
        y1: costY.toFixed(1),
        x2: xToPx(maxX).toFixed(1),
        y2: costY.toFixed(1),
        class: 'econ-line-cost',
      })
    );

    // 2. Daily Net Income (passes through (0, -dailyCost) to (maxX, dailyFort * maxX - dailyCost))
    svg.appendChild(
      el('line', {
        x1: xToPx(0).toFixed(1),
        y1: yToPx(-dailyCost).toFixed(1),
        x2: xToPx(maxX).toFixed(1),
        y2: yToPx(dailyFort * maxX - dailyCost).toFixed(1),
        class: 'econ-line-net',
      })
    );

    // Break-even marker on $0 baseline (when inside visible X domain)
    if (Number.isFinite(breakEven) && breakEven > 0 && breakEven <= maxX * 0.96) {
      const beX = xToPx(breakEven);
      svg.appendChild(
        el('circle', {
          cx: beX.toFixed(1),
          cy: yZeroPx.toFixed(1),
          r: 4.5,
          class: 'econ-be-ring',
        })
      );
      const label = `Break-even ${fmtPrice(breakEven)}`;
      const pillW = Math.max(108, label.length * 6.8 + 14);
      const pillX = Math.max(
        PAD_L + 4,
        Math.min(PAD_L + PLOT_W - pillW - 4, beX - pillW / 2)
      );
      const pillY = yZeroPx + 10;
      svg.appendChild(
        el('rect', {
          x: pillX.toFixed(1),
          y: pillY.toFixed(1),
          width: pillW.toFixed(1),
          height: 20,
          rx: 6,
          class: 'econ-be-pill',
        })
      );
      svg.appendChild(
        el(
          'text',
          {
            x: (pillX + pillW / 2).toFixed(1),
            y: (pillY + 13.5).toFixed(1),
            'text-anchor': 'middle',
            class: 'econ-be-text',
          },
          label
        )
      );
    }

    // Active inspection price (either hovered or selected slider price)
    const activePrice = hoverPrice !== null ? hoverPrice : selectedPrice;
    const activeX = xToPx(Math.max(0, Math.min(maxX, activePrice)));
    const activeGross = dailyFort * activePrice;
    const activeNet = activeGross - dailyCost;

    // Vertical guide line
    svg.appendChild(
      el('line', {
        x1: activeX.toFixed(1),
        y1: PAD_T,
        x2: activeX.toFixed(1),
        y2: PAD_T + PLOT_H,
        class: 'econ-cursor-line',
      })
    );

    // Price pill at top of cursor
    const tagTxt = fmtPrice(activePrice);
    const tagW = Math.max(54, tagTxt.length * 7.2 + 14);
    const tagX = Math.max(PAD_L, Math.min(PAD_L + PLOT_W - tagW, activeX - tagW / 2));
    svg.appendChild(
      el('rect', {
        x: tagX.toFixed(1),
        y: 4,
        width: tagW.toFixed(1),
        height: 19,
        rx: 6,
        class: 'econ-cursor-tag-bg',
      })
    );
    svg.appendChild(
      el(
        'text',
        {
          x: (tagX + tagW / 2).toFixed(1),
          y: 17,
          'text-anchor': 'middle',
          class: 'econ-cursor-tag-text',
        },
        tagTxt
      )
    );

    // Points on Cost and Net Income curves
    svg.appendChild(
      el('circle', {
        cx: activeX.toFixed(1),
        cy: yToPx(dailyCost).toFixed(1),
        r: 5,
        class: 'econ-dot econ-dot-cost',
      })
    );
    svg.appendChild(
      el('circle', {
        cx: activeX.toFixed(1),
        cy: yToPx(activeNet).toFixed(1),
        r: 5.5,
        class: activeNet >= 0 ? 'econ-dot econ-dot-net' : 'econ-dot econ-dot-net-neg',
      })
    );

    // In-SVG glassmorphic tooltip on hover (zero inline CSS, crisp on every screen)
    if (hoverPrice !== null) {
      const tipW = 192;
      const tipH = 70;
      const onRight = activeX + 14 + tipW <= PAD_L + PLOT_W;
      const tipX = onRight ? activeX + 14 : Math.max(PAD_L + 6, activeX - 14 - tipW);
      const midY = yToPx(activeNet);
      const tipY = Math.max(PAD_T + 8, Math.min(PAD_T + PLOT_H - tipH - 8, midY - tipH / 2));

      const tipG = el('g');
      tipG.appendChild(
        el('rect', {
          x: tipX.toFixed(1),
          y: tipY.toFixed(1),
          width: tipW,
          height: tipH,
          rx: 10,
          class: 'econ-tooltip-box',
        })
      );
      tipG.appendChild(
        el(
          'text',
          { x: (tipX + 12).toFixed(1), y: (tipY + 20).toFixed(1), class: 'econ-tooltip-head' },
          `FORT @ ${fmtPrice(activePrice)}`
        )
      );
      tipG.appendChild(
        el(
          'text',
          { x: (tipX + 12).toFixed(1), y: (tipY + 40).toFixed(1), class: 'econ-tooltip-row econ-tooltip-cost' },
          `Cost: ${fmtUsd(dailyCost, false)} / day`
        )
      );
      tipG.appendChild(
        el(
          'text',
          {
            x: (tipX + 12).toFixed(1),
            y: (tipY + 58).toFixed(1),
            class:
              'econ-tooltip-row ' +
              (activeNet >= 0 ? 'econ-tooltip-pos' : 'econ-tooltip-neg'),
          },
          `Net:  ${fmtUsd(activeNet, true)} / day`
        )
      );
      svg.appendChild(tipG);
    }
  }

  let dragMaxX = null;

  // Pointer interaction on SVG chart (hover preview + click/drag sets FORT price slider)
  function clientXToPrice(clientX) {
    const rect = svg.getBoundingClientRect();
    if (!rect.width) return null;
    const svgX = ((clientX - rect.left) / rect.width) * W;
    const clampedX = Math.max(PAD_L, Math.min(PAD_L + PLOT_W, svgX));
    const ratio = (clampedX - PAD_L) / PLOT_W;
    const spanX = draggingChart && dragMaxX !== null ? dragMaxX : lastMaxX;
    return Math.max(0.01, ratio * spanX);
  }

  function applyChartPrice(p) {
    const clamped = Math.max(PRICE_MIN, Math.min(PRICE_MAX, p));
    priceInput.value = String(logToSlider(clamped, PRICE_MIN, PRICE_MAX, PRICE_STEPS));
  }

  svg.addEventListener('pointermove', (ev) => {
    const p = clientXToPrice(ev.clientX);
    if (p === null) return;
    hoverPrice = p;
    if (draggingChart) {
      applyChartPrice(p);
    }
    render();
  });

  svg.addEventListener('pointerdown', (ev) => {
    dragMaxX = lastMaxX;
    draggingChart = true;
    const p = clientXToPrice(ev.clientX);
    if (p === null) {
      draggingChart = false;
      dragMaxX = null;
      return;
    }
    hoverPrice = p;
    applyChartPrice(p);
    render();
  });

  window.addEventListener('pointerup', () => {
    if (!draggingChart) return;
    draggingChart = false;
    dragMaxX = null;
    render();
  });

  svg.addEventListener('pointerleave', () => {
    hoverPrice = null;
    if (draggingChart) {
      draggingChart = false;
      dragMaxX = null;
    }
    render();
  });

  // Control event listeners
  roleSelect.addEventListener('change', () => {
    currentRole = roleSelect.value in ROLES ? roleSelect.value : 'validator';
    setInfraForRole(currentRole);
    ownedInput.value = '1';
    render();
  });

  for (const input of [tpsInput, eraInput, infraInput, ownedInput, priceInput]) {
    input.addEventListener('input', render);
  }

  // Initialize sensible defaults: Validator, 250 TPS, Era 0, 40 validators (1 owned), $1.50 FORT
  tpsInput.value = String(logToSlider(250, TPS_MIN, TPS_MAX, 100));
  eraInput.value = '0';
  setInfraForRole('validator');
  ownedInput.value = '1';
  priceInput.value = String(logToSlider(1.5, PRICE_MIN, PRICE_MAX, PRICE_STEPS));
  render();
})();
