// Mainnet Chain 4134 remains null until signed production genesis and bytecode review.
// Expected {chainId, genesisHash, genesisMs, codeHash, rpcOrigin, wsUrl, daoContract, daoAddressHex}.
export const NETWORK = null;
export const UNIT = 10n ** 18n;
// Multi-horizon FIP-101 / FIP-116 vesting terms (nominal 365-day years in ms):
// - Role 0 (Grexie Development Treasury): 10 years (sole 10-year exception)
// - Roles 1..=4 (Fortitude Grants DAO pools): 20 years
export const TERM_180D = 15552000000n;
export const TERM_4Y = 126144000000n;
export const POOL_CLIFF_30D = 2592000000n;
export const TERM_10Y = 315360000000n;
export const TERM_20Y = 630720000000n;
export const TERM = TERM_20Y;
export const TOTAL_SUPPLY = 100000000n * UNIT;
export const NETWORK_REWARDS_CAP = 60000000n * UNIT;
// Four 20-year vesting contracts total 30M FORT, atomically split at the protocol host under FIP-120:
// - 27,900,000 FORT (2.79M genesis) governed by FortitudeGrantsDAO (15M / 6M / 4.9M Audits / 2M)
// -  2,100,000 FORT (210K genesis = 105K pre + 105K post; 94.5K/yr) routed to FortitudeBugBountyProxy (30% of Pool 3)
export const DAO_TOTAL_CAP = 30000000n * UNIT;
export const DAO_GOVERNED_CAP = 27900000n * UNIT;
export const DAO_GOVERNED_INITIAL_FORT = 2790000n * UNIT;
export const DAO_POOL3_AUDITS_CAP = 4900000n * UNIT;
export const DAO_POOL3_AUDITS_GENESIS_FORT = 490000n * UNIT;
export const BUG_BOUNTY_CAP = 2100000n * UNIT;
export const BUG_BOUNTY_GENESIS_FORT = 210000n * UNIT;
export const BUG_BOUNTY_PRE_MAINNET_FORT = 105000n * UNIT;
export const BUG_BOUNTY_POST_MAINNET_FORT = 105000n * UNIT;
export const GREXIE_DEV_CAP = 8000000n * UNIT;
export const GREXIE_DEV_INITIAL_FORT = 350000n * UNIT;
export const LIQUIDITY_POOL_CAP = 500000n * UNIT;
export const ADVISORY_POOL_CAP = 500000n * UNIT;
export const INVESTOR_POOL_CAP = 1000000n * UNIT;
export const TOTAL_CUSTODY_POOLS_CAP = LIQUIDITY_POOL_CAP + ADVISORY_POOL_CAP + INVESTOR_POOL_CAP;
export const GREXIE_VESTING_POOLS_CAP = ADVISORY_POOL_CAP + INVESTOR_POOL_CAP;
export const GREXIE_POOLS_CAP = TOTAL_CUSTODY_POOLS_CAP;
export const GREXIE_CAP = GREXIE_DEV_CAP;
export const GREXIE_TOTAL_CAP = 10000000n * UNIT;
export const TOTAL_VESTING_CAP = 38000000n * UNIT;
export const TOTAL_GENESIS_CAP = 40000000n * UNIT;
export const TOTAL_GENESIS_FLOAT = 3850000n * UNIT;
// Minimum non-final release floor (FIP-101: 10^12 base units = 0.000001 FORT).
export const MIN_RELEASE_DUST = 1_000_000_000_000n;
// KoalaBear field prime p = 2^31 - 2^24 + 1 (every canonical spend_pk u32 LE lane must be < p).
export const KOALABEAR_PRIME = 0x7f000001;

// Role 0 canonical FIP-118 ML-KEM-1024 forts3: recipient pinned from specs/FIP-101-treasuries.json
// (recipientHash is SHA-256 of the 1,601-byte spend_pk(32) || kem_alg(1) || viewing_ek(1568) payload).
const GREXIE_RECIPIENT = 'forts3:Ak0iUkU-1U…trp_juuufuF';
export const GREXIE_DISPLAY_ID = 'fort10ukha7h8v58fdj3fp4dyjglaqd9v5zq6ncxswyj8rraf8cvks6xs8lpw5d';
export const GREXIE_RECIPIENT_HASH = 'a20e805cca23d3b7b696e1491b3f2b53ff7ac47afb31b3d15b05f2ed1d8454ba';
export const GREXIE_MAINNET_AUTHORITY_TAG = '46ce390a28846455b902784411ac03421d4f4844d28bd131540b963b99056d41';
export const GREXIE_MAINNET_AUTHORITY_TAG40 = 'ft16vbv1yk8865rzuo12af97fb5o0mrsuw15h9k5nsnq2qwe1poo6dc1creyizm9f';
export const GREXIE_MARANAIA_AUTHORITY_TAG = '39a81709cb75a268b8fd282e9135b814657c1a797672483130e9ef31e8595e7a';
export const GREXIE_MARANAIA_AUTHORITY_TAG40 = 'ft15ledawwp179ydqloi8l1nprfk57qidevxc26saraespm0die6yt0z32cn04b9l';

// Exact FIP-4 v0.9.4 tag40 selectors for FortitudeGrantsDAO (FIP-116)
export const SEL_GRANT_AUTHORITY = 'c38292e6'; // grantAuthority() -> tag40
export const SEL_BOOTSTRAP_MODE = 'c47bb263'; // bootstrapMode() -> bool
export const SEL_EFFECTIVE_VOTING_POWER = 'ee3cc61a'; // effectiveVotingPower(tag40) -> uint128
export const SEL_TAG_BY_DISPLAY_ADDR = '3e653716'; // tagByDisplayAddr(bytes32) -> tag40

export const MAINNET_DAO_CONTRACT = 'fort1sngsy2vfvywy290mjtsdcps6nmatn96hjk8rasw3lj8gfw75vngsxdwlcg';
export const MAINNET_DAO_ADDRESS_HEX = '84d1022989611c4515fb92e0dc061a9efab99757958e3ec1d1fc8e84bbd464d1';

export const MARANAIA_DAO_CONTRACT = 'fort1y58r73t770q4scmjg5mr68p0gdes5qm9xvm8nwxk8cdfu7a6w4eq7a4f3h';
export const MARANAIA_DAO_ADDRESS_HEX = '250e3f457ef3c158637245363d1c2f43730a0365333679b8d63e1a9e7bba7572';

export const MAINNET_ADVISORY_POOL = 'fort1cv77rm0pape4vwwkzjusz9mxdk2hkmkgjzvaxzgqnrj2y8543pgs4l68x3';
export const MAINNET_ADVISORY_POOL_HEX = 'c33de1ede1e8735639d614b90117666d957b6ec89099d3090098e4a21e958851';
export const MAINNET_ADVISORY_ADMIN_TAG40 = 'ft1onmnv9pehkvlny9h9iwp5nupbz35w4er24tdrznd68tdctcvxmznqkot08pl0l';
export const MAINNET_INVESTOR_POOL = 'fort1ayt4g8ulcshgwjjwnm8r6az9ztjk5tsv8py2aaqz3967zk2j29us8rdghv';
export const MAINNET_INVESTOR_POOL_HEX = 'e917541f9fc42e874a4e9ece3d744512e56a2e0c3848aef4028975e159525179';
export const MAINNET_INVESTOR_ADMIN_TAG40 = 'ft1fg1fpxwz4vue8wjhqoyyp5yogr5u0qb3a1wdtek2srp562qm149u4xupevoc21';

export const MARANAIA_ADVISORY_POOL = 'fort1gwf3n5e83anvjfshezm6emh8lvye54acydph3plw5q08v8q6gasqzww66g';
export const MARANAIA_ADVISORY_POOL_HEX = '439319d3278f66c92617c8b7aceee7fb099a57b823437887eea01e761c1a4760';
export const MARANAIA_ADVISORY_ADMIN_TAG40 = 'ft1bpbohigc6fh1t8wd9njfrlaao6lpcky4k1w04xnlsmymqbb3pup75k0j7swsse';
export const MARANAIA_INVESTOR_POOL = 'fort12gnftuytx3x4ktqynkrmavq7chvpa3jpe7ceqwc0lssvcyre5d0s5arcxu';
export const MARANAIA_INVESTOR_POOL_HEX = '522695f08b344d5b2c049d87beb01ec5d81ec641cfb1903b0ffc20cc1079a35f';
export const MARANAIA_INVESTOR_ADMIN_TAG40 = 'ft1al93qwhnh1bds8r2crxpxftq9h9lr4twirbslp6rp8t1z05wi4y338yk7ij8hc';

export const MAINNET_LIQUIDITY_POOL = 'fort1tmu5mxja8grslgllewr44qfrep3jqdjmyzx64q7y4cpvrua24jtq4yvspe';
export const MAINNET_LIQUIDITY_POOL_HEX = '5ef94d9a5d3a070fa3ffcb875a8123c86320365b208daa83c4ae02c1f3aaac96';
export const MAINNET_LIQUIDITY_ISSUER_TAG40 = 'ft14y2nm15gv4mzs959juyrus1k0bx5zqghc2mvjdn6odrx50a91pcd0qmc7s2ern';
export const MAINNET_LIQUIDITY_ISSUER_RAW = '32faa023c0b5c879834ccb397402be00e643a4733155231d908b2e1d6559603f';

export const MARANAIA_LIQUIDITY_POOL = 'fort1dna0l5eg33frxtcvzlmwfxhju9qlwz55rj25a78pd4fseq9mwlmqtxfjgh';
export const MARANAIA_LIQUIDITY_POOL_HEX = '6cfaffd3288c52332f0c17f6e49af2e141f70a941c954ef8e16d530c80bb77f6';
export const MARANAIA_LIQUIDITY_ISSUER_TAG40 = 'ft14byuwcpn8011ul4hgp8ri52iy5pujfy2z1ls9mkge3t14n8hp5sw28619uaoqf';
export const MARANAIA_LIQUIDITY_ISSUER_RAW = '2ca6906989cba724f9c85a0ff5cd555d02e2bb12fbc0a957c286632a1b29d82a';

// FIP-120 Block-0 System Contracts: GrexieAuthorityRegistryProxy & FortitudeBugBountyProxy (Mainnet 4134 & Maranaia 4314)
export const MAINNET_AUTHORITY_REGISTRY_PROXY = 'fort12wvfpwlpfy7xt8cq4444jwk3y0xj4k5s208mrdm4hyl5a6rj7qqsdjjz5c';
export const MAINNET_AUTHORITY_REGISTRY_PROXY_HEX = '539890bbe1493c659f00ad6b593ad123cd2ada9053cfb1b775b93f4ee872f001';
export const MAINNET_AUTHORITY_REGISTRY_IMPL = 'fort1dmhsazg9t3hau5z5tdea0z3r7ewrnkfrg3lz0xw4pv0p2q4skyps4zc4d3';
export const MAINNET_AUTHORITY_REGISTRY_TAG40 = 'ft1n70919q2snfmds9anlcsc33a8h27b1qd9yt9tbgi0za0wl0z01daygx82nb0qv';
export const MAINNET_BUG_BOUNTY_PROXY = 'fort1ja9y5gvgepeukplu5p9s2lwfag47m57u9erugzt69tzsswwcjtjq5a5g96';
export const MAINNET_BUG_BOUNTY_PROXY_HEX = '974a4a2188c873cb07fca04b057dc9ea2bedd3dc2e47c4097a2ac50839d892e4';
export const MAINNET_BUG_BOUNTY_IMPL = 'fort16eyvwl9lhvmdnl4ztjfj2qa6yjg925yednuhh45t95nlntqd533q5d6dfz';
export const MAINNET_BUG_BOUNTY_TAG40 = 'ft1h0a659928no772m1z9c7wyo37emfcm9wk6v7ccvu5suk8erqw6175hins6cgzy';

export const MARANAIA_AUTHORITY_REGISTRY_PROXY = 'fort19x42eyx3wuur2sk8p5a32h8dzxva76k5nstjylprpz8jlnam8fwsqm2jm8';
export const MARANAIA_AUTHORITY_REGISTRY_PROXY_HEX = '29aaac90d177383542c70d3b155ced1199df6ad49c17227c23088f2fcfbb3a5d';
export const MARANAIA_AUTHORITY_REGISTRY_IMPL = 'fort1cymlyvmhlpv65tmzx3vshz9fzckf6v5whxz83lreyqxqu5lgj4xsyj203n';
export const MARANAIA_AUTHORITY_REGISTRY_TAG40 = 'ft18th3315iq8tqro4u1bzxyt9jholc4qrvxt1zvtstivvzdwu4ygzvu1rkah5aee';
export const MARANAIA_BUG_BOUNTY_PROXY = 'fort14u9kp22prsuqd2q6vrau5dpfpvd4du896ypn5rccmsuq9dezds5seykwre';
export const MARANAIA_BUG_BOUNTY_PROXY_HEX = 'af0b60a9411c3806a81a60fbca34290b1b56f0e5d1033a0f18dc3802b7226c29';
export const MARANAIA_BUG_BOUNTY_IMPL = 'fort17l9pk77rs30t2y58swqrnnjrhapkyrag0mr6mq0s908z74fqg60qxz820d';
export const MARANAIA_BUG_BOUNTY_TAG40 = 'ft1089gjumo4scg6wt80kjdsog6k2kragsfyefj4p784b9y0tn20b450arjrntbnr';
export const BUG_BOUNTY_PORTAL_URL = 'https://bounty.fortitude.grexie.com/';

export const LIQUIDITY_POOL_MAINNET = Object.freeze({
  key: 'liquidity',
  chainId: 4134,
  standard: 'FIP-119',
  name: 'Genesis Liquidity Pool',
  shortName: 'Liquidity Pool',
  badge: '500K · Immutable · 4-Field Disclosure',
  policyNote: '5% of Grexie Allocation (500,000 FORT) carved supply-neutrally at Block 0 in immutable FIP-115 custody (issuer authenticated fail-closed via GrexieAuthorityRegistryProxy). Permanently available (never expires at 180d); every withdrawal or recipient-bound allocation requires mandatory 4-field on-chain public disclosure (recipient name, reason, commit-pinned GitHub rationale URL, and SHA3-256 hash). Returned FORT stays in custody and requires fresh disclosure to leave.',
  cap: LIQUIDITY_POOL_CAP,
  immutable: true,
  expiresAt180d: false,
  address: MAINNET_LIQUIDITY_POOL,
  addressHex: MAINNET_LIQUIDITY_POOL_HEX,
  issuerTag40: MAINNET_LIQUIDITY_ISSUER_TAG40,
  issuerRaw: MAINNET_LIQUIDITY_ISSUER_RAW,
});

export const LIQUIDITY_POOL_MARANAIA = Object.freeze({
  ...LIQUIDITY_POOL_MAINNET,
  chainId: 4314,
  address: MARANAIA_LIQUIDITY_POOL,
  addressHex: MARANAIA_LIQUIDITY_POOL_HEX,
  issuerTag40: MARANAIA_LIQUIDITY_ISSUER_TAG40,
  issuerRaw: MARANAIA_LIQUIDITY_ISSUER_RAW,
});

export const LIQUIDITY_POOL = Object.freeze({
  mainnet: LIQUIDITY_POOL_MAINNET,
  maranaia: LIQUIDITY_POOL_MARANAIA,
  4134: LIQUIDITY_POOL_MAINNET,
  4314: LIQUIDITY_POOL_MARANAIA,
});

export const GREXIE_POOLS_MAINNET = Object.freeze([
  Object.freeze({
    key: 'advisory',
    name: 'Grexie Advisory Pool',
    shortName: 'Advisory Pool',
    badge: '4y · 30d cliff',
    policyNote: '5% of Grexie Allocation (500,000 FORT) · 0% initial, 30-day cliff, 4-year linear vesting from start date (admin read fail-closed via GrexieAuthorityRegistryProxy). Grexie may remove unvested share; already-vested FORT is permanently protected.',
    cap: ADVISORY_POOL_CAP,
    cliffMs: POOL_CLIFF_30D,
    termMs: TERM_4Y,
    revocable: true,
    address: MAINNET_ADVISORY_POOL,
    addressHex: MAINNET_ADVISORY_POOL_HEX,
    adminTag40: MAINNET_ADVISORY_ADMIN_TAG40,
  }),
  Object.freeze({
    key: 'investor',
    name: 'Grexie Investor Pool',
    shortName: 'Investor Pool',
    badge: '180d · 30d cliff · Irrevocable',
    policyNote: '10% of Grexie Allocation (1,000,000 FORT) · 0% initial, 30-day cliff, 180-day linear vesting from start date (admin read fail-closed via GrexieAuthorityRegistryProxy). Strictly irrevocable once added.',
    cap: INVESTOR_POOL_CAP,
    cliffMs: POOL_CLIFF_30D,
    termMs: TERM_180D,
    revocable: false,
    address: MAINNET_INVESTOR_POOL,
    addressHex: MAINNET_INVESTOR_POOL_HEX,
    adminTag40: MAINNET_INVESTOR_ADMIN_TAG40,
  }),
]);

export const GREXIE_POOLS_MARANAIA = Object.freeze([
  Object.freeze({
    ...GREXIE_POOLS_MAINNET[0],
    badge: '4y · 0d testnet cliff',
    policyNote: '5% of Grexie Treasury (500,000 FORT) · 0-day cliff on Maranaia (30-day cliff on Mainnet 4134), 4-year linear vesting from start date. Grexie may remove unvested share; already-vested FORT is permanently protected.',
    cliffMs: 0n,
    address: MARANAIA_ADVISORY_POOL,
    addressHex: MARANAIA_ADVISORY_POOL_HEX,
    adminTag40: MARANAIA_ADVISORY_ADMIN_TAG40,
  }),
  Object.freeze({
    ...GREXIE_POOLS_MAINNET[1],
    badge: '180d · 0d testnet cliff · Irrevocable',
    policyNote: '10% of Grexie Treasury (1,000,000 FORT) · 0-day cliff on Maranaia (30-day cliff on Mainnet 4134), 180-day linear vesting from start date. Strictly irrevocable once added.',
    cliffMs: 0n,
    address: MARANAIA_INVESTOR_POOL,
    addressHex: MARANAIA_INVESTOR_POOL_HEX,
    adminTag40: MARANAIA_INVESTOR_ADMIN_TAG40,
  }),
]);

// Deterministic FIP-101 / FIP-116 / FIP-119 / FIP-120 Mainnet (Chain 4134) 5-contract vesting roster:
// Role 0: Grexie Development Treasury (8M = 80% of 10M, 10y: 350K automatic Block-0 + 7.65M linear, live destination via GrexieAuthorityRegistryProxy; remaining 20% in 500K Liquidity + 500K Advisory + 1M Investor pools = 80/5/5/10 split)
// Roles 1..=4: 30M total 20y vesting contracts split atomically into 27.9M Fortitude Grants DAO (15M / 6M / 4.9M Audits / 2M; 2.79M genesis) + 2.1M FIP-120 FortitudeBugBountyProxy (30% of Pool 3: 210K genesis [105K pre + 105K post] + 94.5K/yr, zero DAO control)
export const funds = Object.freeze([
  Object.freeze({
    role: 0,
    key: 'grexie_treasury',
    name: 'Grexie Development Treasury',
    group: 'Grexie · 10-Year Exception (80/5/5/10 Split)',
    horizonYears: 10,
    term: TERM_10Y,
    cap: GREXIE_DEV_CAP,
    initial: GREXIE_DEV_INITIAL_FORT,
    kind: 'shielded',
    authorityRegistryProxy: MAINNET_AUTHORITY_REGISTRY_PROXY,
    to: 'fort1ws36qfsnf78605j2g70kwqxrsy7868j9tkzm094l449f8yacvfeszalr78',
    recipient: GREXIE_RECIPIENT,
    displayId: GREXIE_DISPLAY_ID,
    recipientHash: GREXIE_RECIPIENT_HASH,
    note: '80% of Grexie 10M share (8M: 350K automatic Block-0 + 7.65M linear over 10y = 765K/yr, 4.175M at 5y, 8M at 10y). Protocol V18 resolves the live shielded forts3: payout destination via GrexieAuthorityRegistryProxy.devTreasuryDestination() (falling back to the Block-0 genesis-pinned forts3: wallet when unset). Remaining 20% is ring-fenced separately: 5% (500K) FIP-119 Liquidity Pool, 5% (500K) Advisory Pool, and 10% (1M) Investor Pool.',
  }),
  Object.freeze({
    role: 1,
    key: 'ecosystem_grants',
    name: 'Ecosystem Development',
    group: 'Grants DAO Pool 1 · 20-Year',
    horizonYears: 20,
    term: TERM_20Y,
    cap: 15000000n * UNIT,
    initial: 1500000n * UNIT,
    kind: 'dao',
    poolId: 1,
    daoContract: MAINNET_DAO_CONTRACT,
    daoAddressHex: MAINNET_DAO_ADDRESS_HEX,
    to: 'fort137tlhw0lxxzszpd5m9ct4waxd5xg542k89h45elq2wjdtacdnfds2a7te6',
    recipient: 'FortitudeGrantsDAO · Pool 1',
    note: 'Core tooling, SDKs, Forlica/ZK libraries, wallets, and open-source infrastructure (1.5M genesis, 675k/yr). Auto-claimed by Grants DAO whenever a proposal is processed.',
  }),
  Object.freeze({
    role: 2,
    key: 'community_adoption',
    name: 'Community Adoption',
    group: 'Grants DAO Pool 2 · 20-Year',
    horizonYears: 20,
    term: TERM_20Y,
    cap: 6000000n * UNIT,
    initial: 600000n * UNIT,
    kind: 'dao',
    poolId: 2,
    daoContract: MAINNET_DAO_CONTRACT,
    daoAddressHex: MAINNET_DAO_ADDRESS_HEX,
    to: 'fort1gtm5mafsy52xtyfvcny5rvp0k89xkcrcae6qdn79vksdvktgwy8q8gzusd',
    recipient: 'FortitudeGrantsDAO · Pool 2',
    note: 'Developer education, documentation, regional communities, and adoption grants (600k genesis, 270k/yr). Auto-claimed by Grants DAO whenever a proposal is processed.',
  }),
  Object.freeze({
    role: 3,
    key: 'security_research',
    name: 'Security Audits (70%) & Bug Bounty (30%)',
    group: 'Pool 3 · 4.9M DAO Audits / 2.1M FIP-120 Bug Bounty · 20-Year',
    horizonYears: 20,
    term: TERM_20Y,
    cap: 7000000n * UNIT,
    initial: 700000n * UNIT,
    kind: 'dao',
    poolId: 3,
    daoContract: MAINNET_DAO_CONTRACT,
    daoAddressHex: MAINNET_DAO_ADDRESS_HEX,
    bugBountyProxy: MAINNET_BUG_BOUNTY_PROXY,
    to: 'fort1ld4qq80kaw3swpajwh3rm3evs0pgkqt4gpnaa62zep88sq6htalqtrqvtc',
    recipient: 'FortitudeGrantsDAO Pool 3 (70%) + FortitudeBugBountyProxy (30%)',
    note: 'Protocol V18 atomically splits every Pool 3 release 70/30 (FIP-120): 70% (4.9M lifetime: 490K genesis, 220.5K/yr) to FortitudeGrantsDAO Pool 3 for proactive community security audits & research, and 30% (2.1M lifetime: 210K genesis = 105K pre-mainnet + 105K post-mainnet, 94.5K/yr) to FortitudeBugBountyProxy with zero DAO control (bounty.fortitude.grexie.com).',
  }),
  Object.freeze({
    role: 4,
    key: 'sponsored_transactions',
    name: 'Sponsored Transaction Pool',
    group: 'Grants DAO Pool 4 · 20-Year · FIP-103',
    horizonYears: 20,
    term: TERM_20Y,
    cap: 2000000n * UNIT,
    initial: 200000n * UNIT,
    kind: 'dao',
    poolId: 4,
    nonExtractable: true,
    daoContract: MAINNET_DAO_CONTRACT,
    daoAddressHex: MAINNET_DAO_ADDRESS_HEX,
    to: 'fort15yesn88vdnf46tszddvdr3f0naxp8c9dshag03ndt60j2x397jyqltuxp6',
    recipient: 'FortitudeGrantsDAO · Pool 4 (Non-Extractable)',
    note: 'DAO-approved smart contract fee sponsorship registry allocated strictly from already-vested funds (200k genesis, 90k/yr). Auto-claimed by Grants DAO whenever a proposal is processed.',
  }),
]);

// Live Maranaia Testnet (Chain 4314) deterministic FIP-101 / FIP-116 / FIP-120 5-contract roster.
export const maranaiaFunds = Object.freeze([
  Object.freeze({
    ...funds[0],
    authorityRegistryProxy: MARANAIA_AUTHORITY_REGISTRY_PROXY,
    to: 'fort16hq2jdgx8yuxwe73ru0wsan0p3k2g6vfmv025rpp8cafdrpvddjqq2m5vx',
  }),
  Object.freeze({
    ...funds[1],
    daoContract: MARANAIA_DAO_CONTRACT,
    daoAddressHex: MARANAIA_DAO_ADDRESS_HEX,
    to: 'fort139vp02lu2tqs500pp4z4u370rkf009u8ep07nnez785r0hjzpzwqjuggce',
  }),
  Object.freeze({
    ...funds[2],
    daoContract: MARANAIA_DAO_CONTRACT,
    daoAddressHex: MARANAIA_DAO_ADDRESS_HEX,
    to: 'fort1f6k6u80mzafr5fkpyvx4faav0vq6nvmhkuq93cygswhw4wg9wt5sm7l6cl',
  }),
  Object.freeze({
    ...funds[3],
    daoContract: MARANAIA_DAO_CONTRACT,
    daoAddressHex: MARANAIA_DAO_ADDRESS_HEX,
    bugBountyProxy: MARANAIA_BUG_BOUNTY_PROXY,
    to: 'fort1z9y57ydhdjf4gh3gpk4eac0uq0a2rh7r9dmhhzjxr02r6gjwk8gqngqw78',
  }),
  Object.freeze({
    ...funds[4],
    daoContract: MARANAIA_DAO_CONTRACT,
    daoAddressHex: MARANAIA_DAO_ADDRESS_HEX,
    to: 'fort194f9z8dhxhse8qywg355cxfztdcnxqqr5lu9dpdl9nudffn4t9ns7zhdg8',
  }),
]);

export const MARANAIA_NETWORK = Object.freeze({
  chainId: 4314,
  genesisHash: 'c75bd28546165c461e1d2d49f44cfd314a4e84cbd72f27852d20c3012bd5f5c7',
  allocationsRoot: '4f415fce0b83400ea5f98136779969e00de39e0bc4a63133177c9ebaf0995dc8',
  genesisFileSha256: '7cdb41e21d4485f9b079a2ff9f309f71a708cc85409fced966609eb116d8d854',
  genesisMs: 1798794000000,
  codeHash: '5c9dc91d7d203b3e6e0ce76c962610d0ee1850c7821dff6a96dedf562d4358bb',
  poolCodeHash: '0b9b7b1b6361832ff0497d22af0299a35163c0c177f8b6fbf8151f67b95999ba',
  liquidityPoolCodeHash: 'eb988468b3f761c4b1d80679e823c2cf080fc22c641125b26f435aa354981f5e',
  block0CodeHashes: Object.freeze({
    TreasuryVesting: '5c9dc91d7d203b3e6e0ce76c962610d0ee1850c7821dff6a96dedf562d4358bb',
    GrexieVestingPool: '0b9b7b1b6361832ff0497d22af0299a35163c0c177f8b6fbf8151f67b95999ba',
    FortitudeLiquidityPool: 'eb988468b3f761c4b1d80679e823c2cf080fc22c641125b26f435aa354981f5e',
    DaoUpgradeProxy: 'f851f592883b82a22bc237fed39abac67ae7a15ba48bac93fb49fc0ec565b2f3',
    FortitudeGrantsDAO: '9d8d394e5be7689b06d2b5e1c95f0be132b4db63555f38043a998269e1f65006',
    FortitudeBugBountyProxy: '01cfa40c12ec35e64f41ec06f5166e70335bf129682194cab989d60c3a8a32ae',
    FortitudeBugBountyPayout: 'c8e0660bc4ede90f850ff7746280727c967d8a4b1a6ec4a3f4fe3df50a3ed20f',
    GrexieAuthorityRegistryProxy: 'ad3dbbccbde3047af0e862e7e1fe9e9803e0b2695572c13d34e1a3d1079515bc',
    GrexieAuthorityRegistry: '8f87dcfb5bb3458775bf46404f094bfe8a15ba3e6f71f3e4d4961e588edaffe7',
  }),
  rpcOrigin: 'https://rpc.testnet-maranaia.fortitude.grexie.com',
  wsUrl: 'wss://rpc.testnet-maranaia.fortitude.grexie.com/ws',
  daoContract: MARANAIA_DAO_CONTRACT,
  daoAddressHex: MARANAIA_DAO_ADDRESS_HEX,
  authorityRegistryProxy: MARANAIA_AUTHORITY_REGISTRY_PROXY,
  bugBountyProxy: MARANAIA_BUG_BOUNTY_PROXY,
  liquidityPoolContract: MARANAIA_LIQUIDITY_POOL,
  advisoryPoolContract: MARANAIA_ADVISORY_POOL,
  investorPoolContract: MARANAIA_INVESTOR_POOL,
  // On-demand / tx-driven BFT testnets may remain idle for >5m between blocks; still reject future skew.
  maxBlockAgeMs: null,
});

export const NETWORKS = Object.freeze({
  maranaia: Object.freeze({
    id: 'maranaia',
    chainId: 4314,
    label: 'Maranaia Testnet',
    kicker: 'Maranaia Testnet (Chain 4314 · Live)',
    pin: MARANAIA_NETWORK,
    funds: maranaiaFunds,
    liquidityPool: LIQUIDITY_POOL_MARANAIA,
    grexiePools: GREXIE_POOLS_MARANAIA,
    daoContract: MARANAIA_DAO_CONTRACT,
    authorityRegistryProxy: MARANAIA_AUTHORITY_REGISTRY_PROXY,
    bugBountyProxy: MARANAIA_BUG_BOUNTY_PROXY,
    explorerOrigin: 'https://fortscan.grexie.com',
    explorerPathPrefix: '/testnet-maranaia',
  }),
  mainnet: Object.freeze({
    id: 'mainnet',
    chainId: 4134,
    label: 'Mainnet Preview',
    kicker: 'Mainnet Schedule (Chain 4134 · Pre-Genesis)',
    pin: NETWORK,
    funds,
    liquidityPool: LIQUIDITY_POOL_MAINNET,
    grexiePools: GREXIE_POOLS_MAINNET,
    daoContract: MAINNET_DAO_CONTRACT,
    authorityRegistryProxy: MAINNET_AUTHORITY_REGISTRY_PROXY,
    bugBountyProxy: MAINNET_BUG_BOUNTY_PROXY,
    explorerOrigin: 'https://fortscan.grexie.com',
    explorerPathPrefix: '/mainnet',
  }),
});

export function vested(cap, ms, term = TERM_10Y, initial) {
  if (ms < 0n) return 0n;
  const init = initial !== undefined && initial !== null
    ? BigInt(initial)
    : (cap === GREXIE_DEV_CAP && term === TERM_10Y ? GREXIE_DEV_INITIAL_FORT : cap / 10n);
  const clamped = ms > term ? term : ms;
  return init + (cap - init) * clamped / term;
}
export function totalVestedAt(ms, roster = funds) {
  return roster.reduce((sum, f) => sum + vested(f.cap, ms, f.term, f.initial), 0n);
}
export function isReleasable(due, released, cap) {
  return due > 0n && (due >= MIN_RELEASE_DUST || (released + due) >= cap);
}
export function isCanonicalKoalaSpendPk(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length !== 32) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, 32);
  for (let i = 0; i < 8; i++) {
    if (view.getUint32(i * 4, true) >= KOALABEAR_PRIME) return false;
  }
  return true;
}
export const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
export const digest = async bytes => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
export function requireValid(ok) {
  if (!ok) throw new Error('Unable to verify the network or treasury data.');
}
export function unhex(value, length) {
  requireValid(typeof value === 'string');
  const clean = value.startsWith('0x') || value.startsWith('0X') ? value.slice(2) : value;
  requireValid(clean.length === length * 2 && /^[a-f0-9]+$/i.test(clean));
  return Uint8Array.from(clean.toLowerCase().match(/../g), s => parseInt(s, 16));
}
function asHex(val, size) {
  if (typeof val === 'string') {
    const clean = val.startsWith('0x') || val.startsWith('0X') ? val.slice(2) : val;
    requireValid(clean.length === size * 2 && /^[a-f0-9]+$/i.test(clean));
    return clean.toLowerCase();
  }
  requireValid(Array.isArray(val) && val.length === size &&
    val.every(b => Number.isInteger(b) && b >= 0 && b < 256));
  return hex(val);
}
const amount = value => BigInt('0x' + hex(unhex(value, 16).reverse()));
const key = name => hex(new TextEncoder().encode('fip101:v1:' + name));

export function createRpc(origin = 'https://rpc.mainnet.fortitude.grexie.com') {
  const base = origin.replace(/\/+$/, '');
  return async (path, body) => {
    for (let attempt = 0; attempt < 4; attempt++) {
      const response = await fetch(base + '/' + path, {
        credentials: 'omit', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000),
        ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {})
      });
      if (response.ok) return response.json();
      if (attempt < 3 && (response.status === 429 || response.status === 502 || response.status === 503)) {
        const retryAfter = Number(response.headers.get('retry-after'));
        const baseDelay = Number.isFinite(retryAfter) && retryAfter > 0
          ? Math.min(retryAfter * 1000, 3000)
          : 400 * (attempt + 1);
        const jitter = Math.floor(Math.random() * 250);
        await new Promise(r => setTimeout(r, baseDelay + jitter));
        continue;
      }
      throw new Error('Public RPC unavailable.');
    }
    throw new Error('Public RPC unavailable.');
  };
}
const defaultRpc = createRpc('https://rpc.mainnet.fortitude.grexie.com');

function status(s, pin) {
  const expectedChain = pin.chainId ?? 4134;
  requireValid(s.chain_id === expectedChain && s.shielded_only === true &&
    s.genesis_hash === pin.genesisHash && Number.isSafeInteger(s.height) &&
    s.height > 0 && s.finalized_height === s.height);
  unhex(s.state_root, 32);
}

class HeadAdvancedError extends Error {
  constructor() { super('Chain head advanced during snapshot hydration.'); }
}

async function snapshotOnce(pin, fetcher, roster) {
  const expectedChain = pin.chainId ?? 4134;
  const head = await fetcher('status');
  status(head, pin);
  const same = s => requireValid(s.height === head.height && s.state_root === head.state_root);
  const block = await fetcher('block-header/' + head.height);
  const time = block.timestamp_ms;
  requireValid(block.chain_id === expectedChain && block.height === head.height &&
    asHex(block.state_root, 32) === head.state_root && Number.isSafeInteger(time) &&
    time >= pin.genesisMs);
  const maxAge = pin.maxBlockAgeMs === undefined ? 300000 : pin.maxBlockAgeMs;
  if (time - Date.now() > 300000 || (maxAge !== null && Date.now() - time > maxAge)) {
    throw new Error('Device clock differs from finalized block time by more than 5 minutes. Check your system clock.');
  }
  const elapsed = BigInt(time - pin.genesisMs);
  // Hydrate each vesting contract sequentially (<= 4 concurrent RPC calls at a time)
  // so public RPC per-client concurrency and burst limits are never tripped on page load.
  const rows = [];
  for (let i = 0; i < roster.length; i++) {
    const fund = roster[i];
    const to = fund.to;
    const role = fund.role ?? i;
    const term = fund.term ?? (role === 0 ? TERM_10Y : TERM_20Y);
    const [acct, conf, paid, call] = await Promise.all([
      fetcher('account/' + to),
      fetcher('storage/' + to + '/' + key('config')),
      fetcher('storage/' + to + '/' + key('released')),
      fetcher('call', { to, data_hex: '30792662' })
    ]);
    // If a new block finalized mid-loop, confirm with /status before retrying (tampered responses still fail closed).
    for (const res of [conf, paid, call]) {
      if (Number.isSafeInteger(res?.height) && res.height > head.height) {
        const latest = await fetcher('status');
        status(latest, pin);
        if (latest.height > head.height) throw new HeadAdvancedError();
      }
      same(res);
    }
    requireValid(asHex(acct.code_hash, 32) === pin.codeHash);
    if (fund.kind === 'dao') {
      // DAO pool feed config: role(1) || genesis_ms(8 LE) || dao_contract(32) || pool_id(1)
      const cfg = unhex(conf.value_hex, 42);
      const expectedDaoHex = (fund.daoAddressHex || pin.daoAddressHex || '').toLowerCase();
      unhex(expectedDaoHex, 32);
      requireValid(cfg[0] === role &&
        new DataView(cfg.buffer).getBigUint64(1, true) === BigInt(pin.genesisMs) &&
        hex(cfg.subarray(9, 41)) === expectedDaoHex &&
        cfg[41] === fund.poolId);
    } else {
      // Direct shielded payout config: role(1) || genesis_ms(8 LE) || spend_pk(32) || kem_alg(1) || viewing_ek(1568)
      const cfg = unhex(conf.value_hex, 1610);
      requireValid(cfg[0] === role &&
        new DataView(cfg.buffer).getBigUint64(1, true) === BigInt(pin.genesisMs) &&
        isCanonicalKoalaSpendPk(cfg.subarray(9, 41)) &&
        cfg[41] === 2 &&
        await digest(cfg.slice(9)) === fund.recipientHash);
    }
    const due = amount(call.output_hex), released = amount(paid.value_hex);
    requireValid(due + released === vested(fund.cap, elapsed, term, fund.initial));
    rows.push({ due, released });
  }
  const end = await fetcher('status');
  status(end, pin);
  if (end.height > head.height) throw new HeadAdvancedError();
  same(end);
  return { height: head.height, stateRoot: head.state_root, time, elapsed, rows };
}

export async function snapshot(pin = NETWORK, read, roster = funds) {
  requireValid(pin && Number.isSafeInteger(pin.genesisMs) && pin.genesisMs > 0);
  unhex(pin.genesisHash, 32);
  unhex(pin.codeHash, 32);
  const fetcher = read || (pin.rpcOrigin ? createRpc(pin.rpcOrigin) : defaultRpc);
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await snapshotOnce(pin, fetcher, roster);
    } catch (err) {
      if (err instanceof HeadAdvancedError && attempt < 2) continue;
      throw err;
    }
  }
  throw new Error('Unable to verify the network or treasury data.');
}

/**
 * Lightweight verified header advance for empty WebSocket heartbeat blocks whose `stateRoot`
 * matches the already-verified snapshot (`txCount === 0` and unchanged `stateRoot`):
 * fetches only `GET /block-header/<height>` (1 permit) and recomputes exact vested `due`
 * from the verified `released` counters without re-issuing 20+ contract reads.
 */
export async function advanceIdleHead(prevHead, ev, pin = NETWORK, read, roster = funds) {
  requireValid(prevHead && ev && pin && prevHead.stateRoot === ev.stateRoot && ev.txCount === 0);
  const expectedChain = pin.chainId ?? 4134;
  // Require strict finality parity — never advance UI state on unfinalized heights (DOCS-010).
  requireValid(
    Number.isSafeInteger(ev.height) &&
    Number.isSafeInteger(ev.finalizedHeight) &&
    ev.finalizedHeight === ev.height
  );
  const targetHeight = ev.finalizedHeight;
  requireValid(targetHeight > prevHead.height);
  const fetcher = read || (pin.rpcOrigin ? createRpc(pin.rpcOrigin) : defaultRpc);
  // Cross-check GET /status (pinned genesis_hash + finalized_height >= targetHeight) before advancing (WALLET-010).
  const [s, block] = await Promise.all([
    fetcher('status'),
    fetcher('block-header/' + targetHeight),
  ]);
  status(s, pin);
  requireValid(s.finalized_height >= targetHeight);
  const time = block.timestamp_ms;
  requireValid(block.chain_id === expectedChain && block.height === targetHeight &&
    asHex(block.state_root, 32) === prevHead.stateRoot && Number.isSafeInteger(time) &&
    time >= pin.genesisMs && time >= prevHead.time);
  const maxAge = pin.maxBlockAgeMs === undefined ? 300000 : pin.maxBlockAgeMs;
  if (time - Date.now() > 300000 || (maxAge !== null && Date.now() - time > maxAge)) {
    throw new Error('Device clock differs from finalized block time by more than 5 minutes. Check your system clock.');
  }
  const elapsed = BigInt(time - pin.genesisMs);
  const rows = prevHead.rows.map((row, i) => {
    const fund = roster[i];
    const term = fund.term ?? ((fund.role ?? i) === 0 ? TERM_10Y : TERM_20Y);
    const total = vested(fund.cap, elapsed, term, fund.initial);
    requireValid(total >= row.released);
    return { due: total - row.released, released: row.released };
  });
  return { height: targetHeight, stateRoot: prevHead.stateRoot, time, elapsed, rows };
}

export async function receipt(hash, pin = NETWORK, read) {
  unhex(hash, 32);
  requireValid(pin);
  const fetcher = read || (pin.rpcOrigin ? createRpc(pin.rpcOrigin) : defaultRpc);
  const tx = await fetcher('receipt/' + hash);
  const s = await fetcher('status');
  status(s, pin);
  requireValid(asHex(tx.tx_hash, 32) === hash && Number.isSafeInteger(tx.block_height) &&
    tx.block_height > 0 && tx.block_height <= s.finalized_height);
  if (tx.success === false) return { failed: true };
  requireValid(tx.success === true);
  return { released: amount(asHex(tx.output, 16)), height: tx.block_height };
}

const BECH32_CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const BECH32M_CONST = 0x2bc830a3;
const BECH32_GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];

function bech32Polymod(values) {
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) {
      if ((top >>> i) & 1) chk ^= BECH32_GEN[i];
    }
  }
  return chk >>> 0;
}

function bech32HrpExpand(hrp) {
  const out = [];
  for (let i = 0; i < hrp.length; i++) out.push(hrp.charCodeAt(i) >>> 5);
  out.push(0);
  for (let i = 0; i < hrp.length; i++) out.push(hrp.charCodeAt(i) & 31);
  return out;
}

export function decodeFort1Hex(address) {
  if (typeof address !== 'string') return null;
  const trimmed = address.trim();
  // Reject mixed-case Bech32m strings per BIP-350.
  if (trimmed !== trimmed.toLowerCase() && trimmed !== trimmed.toUpperCase()) return null;
  const lower = trimmed.toLowerCase();
  const sep = lower.lastIndexOf('1');
  if (sep < 1 || lower.slice(0, sep) !== 'fort' || sep + 7 > lower.length) return null;
  const data = [];
  for (let i = sep + 1; i < lower.length; i++) {
    const v = BECH32_CHARSET.indexOf(lower[i]);
    if (v < 0) return null;
    data.push(v);
  }
  // Full Bech32m checksum verification (DOCS-010).
  if (bech32Polymod([...bech32HrpExpand('fort'), ...data]) !== BECH32M_CONST) return null;
  const payload = data.slice(0, -6);
  let acc = 0, bits = 0;
  const out = [];
  for (const v of payload) {
    acc = (acc << 5) | v;
    bits += 5;
    while (bits >= 8) {
      bits -= 8;
      out.push((acc >> bits) & 0xff);
    }
  }
  if (bits >= 5 || ((acc << (8 - bits)) & 0xff) !== 0 || out.length !== 32) return null;
  return hex(out);
}

export function encodeFort1FromHex(hex32) {
  const bytes = unhex(hex32, 32);
  let acc = 0, bits = 0;
  const words = [];
  for (const b of bytes) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      words.push((acc >> bits) & 31);
    }
  }
  if (bits > 0) words.push((acc << (5 - bits)) & 31);
  const pm = bech32Polymod([...bech32HrpExpand('fort'), ...words, 0, 0, 0, 0, 0, 0]) ^ BECH32M_CONST;
  const chk = [];
  for (let i = 0; i < 6; i++) chk.push((pm >>> (5 * (5 - i))) & 31);
  return 'fort1' + [...words, ...chk].map(d => BECH32_CHARSET[d]).join('');
}

// ============================================================================
// Pure-JS FIPS 202 SHA3-256 & Native tag40 (ft1... Base36, FIP-4 v0.9.4)
// Matches Rust /crates/fort-crypto/src/tag40.rs byte-for-byte.
// ============================================================================
const UTF8_ENC = new TextEncoder();
const MASK64 = 0xffffffffffffffffn;
const KECCAK_RC = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
  0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
  0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
  0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
  0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];
const KECCAK_RHO = [
  0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14,
];
const KECCAK_PI = [
  0, 10, 20, 5, 15, 16, 1, 11, 21, 6, 7, 17, 2, 12, 22, 23, 8, 18, 3, 13, 14, 24, 9, 19, 4,
];

function rotl64(x, n) {
  const s = BigInt(n);
  return s === 0n ? x : (((x << s) | (x >> (64n - s))) & MASK64);
}

function keccakF1600(st) {
  const B = new Array(25);
  const C = new Array(5);
  const D = new Array(5);
  for (let round = 0; round < 24; round++) {
    for (let x = 0; x < 5; x++) {
      C[x] = st[x] ^ st[x + 5] ^ st[x + 10] ^ st[x + 15] ^ st[x + 20];
    }
    for (let x = 0; x < 5; x++) {
      D[x] = C[(x + 4) % 5] ^ rotl64(C[(x + 1) % 5], 1);
    }
    for (let i = 0; i < 25; i++) st[i] ^= D[i % 5];
    for (let i = 0; i < 25; i++) B[KECCAK_PI[i]] = rotl64(st[i], KECCAK_RHO[i]);
    for (let y = 0; y < 25; y += 5) {
      for (let x = 0; x < 5; x++) {
        st[y + x] = B[y + x] ^ ((~B[y + ((x + 1) % 5)] & MASK64) & B[y + ((x + 2) % 5)]);
      }
    }
    st[0] ^= KECCAK_RC[round];
  }
}

export function sha3_256(input) {
  const bytes = typeof input === 'string' ? UTF8_ENC.encode(input) : input;
  const rate = 136;
  const st = new Array(25).fill(0n);
  const padLen = rate - (bytes.length % rate);
  const padded = new Uint8Array(bytes.length + padLen);
  padded.set(bytes);
  padded[bytes.length] ^= 0x06; // FIPS 202 SHA3-256 domain separator (NOT Keccak-256 0x01)
  padded[padded.length - 1] ^= 0x80;
  for (let off = 0; off < padded.length; off += rate) {
    for (let lane = 0; lane < rate / 8; lane++) {
      let v = 0n;
      const base = off + lane * 8;
      for (let b = 7; b >= 0; b--) v = (v << 8n) | BigInt(padded[base + b]);
      st[lane] ^= v;
    }
    keccakF1600(st);
  }
  const out = new Uint8Array(32);
  for (let lane = 0; lane < 4; lane++) {
    let v = st[lane];
    for (let b = 0; b < 8; b++) {
      out[lane * 8 + b] = Number(v & 0xffn);
      v >>= 8n;
    }
  }
  return out;
}

export const TAG40_DOMAIN_SEP = 'fort:tag40:v1:';
export const TAG40_PREFIX = 'ft1';
export const TAG40_BASE36_LEN = 62;
export const TAG40_STR_LEN = 65;
export const TAG40_BYTE_LEN = 40;
export const TAG40_ZERO_STR = 'ft1' + '0'.repeat(62);
const TAG40_DOMAIN_BYTES = UTF8_ENC.encode(TAG40_DOMAIN_SEP);
const MAX_U320 = 1n << 320n;

function toBytes32(val) {
  if (val instanceof Uint8Array) {
    requireValid(val.length === 32);
    return val;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (/^fort1/i.test(trimmed)) {
      const decoded = decodeFort1Hex(trimmed);
      requireValid(decoded !== null);
      return unhex(decoded, 32);
    }
    return unhex(trimmed, 32);
  }
  requireValid(false);
}

function toBytes40(val) {
  if (val instanceof Uint8Array) {
    requireValid(val.length === 40);
    return val;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (trimmed.startsWith('ft1') || trimmed.startsWith('FT1')) {
      return decodeTag40Base36Unchecked(trimmed);
    }
    return unhex(trimmed, 40);
  }
  requireValid(false);
}

function isAllZero(bytes) {
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] !== 0) return false;
  }
  return true;
}

export function tag40Checksum(chainId, contractAddr, rawTag32) {
  const cid = BigInt(chainId);
  requireValid(cid >= 0n && cid < (1n << 64n));
  const addr = toBytes32(contractAddr);
  const raw = toBytes32(rawTag32);
  const preimage = new Uint8Array(14 + 8 + 32 + 32);
  preimage.set(TAG40_DOMAIN_BYTES, 0);
  let v = cid;
  for (let i = 0; i < 8; i++) {
    preimage[14 + i] = Number(v & 0xffn);
    v >>= 8n;
  }
  preimage.set(addr, 22);
  preimage.set(raw, 54);
  return sha3_256(preimage).subarray(0, 8);
}

export function deriveTag40(rawTag32, chainId, contractAddr) {
  const raw = toBytes32(rawTag32);
  if (isAllZero(raw)) return new Uint8Array(40);
  const cksum = tag40Checksum(chainId, contractAddr, raw);
  const out = new Uint8Array(40);
  out.set(raw, 0);
  out.set(cksum, 32);
  return out;
}

export function verifyTag40(tag40, chainId, contractAddr) {
  let bytes;
  try {
    bytes = toBytes40(tag40);
  } catch {
    return false;
  }
  const raw = bytes.subarray(0, 32);
  const ck = bytes.subarray(32, 40);
  if (isAllZero(raw)) return isAllZero(ck);
  const expected = tag40Checksum(chainId, contractAddr, raw);
  for (let i = 0; i < 8; i++) {
    if (ck[i] !== expected[i]) return false;
  }
  return true;
}

export function verifyTag40NonZero(tag40, chainId, contractAddr) {
  let bytes;
  try {
    bytes = toBytes40(tag40);
  } catch {
    return false;
  }
  return !isAllZero(bytes.subarray(0, 32)) && verifyTag40(bytes, chainId, contractAddr);
}

export function encodeTag40Base36(tag40) {
  const bytes = toBytes40(tag40);
  const val = BigInt('0x' + hex(bytes));
  const body = val.toString(36).padStart(TAG40_BASE36_LEN, '0');
  requireValid(body.length === TAG40_BASE36_LEN);
  return TAG40_PREFIX + body;
}

export function decodeTag40Base36Unchecked(str) {
  if (typeof str !== 'string') throw new Error("tag40 must start with 'ft1' prefix");
  const trimmed = str.trim();
  if (!trimmed.startsWith(TAG40_PREFIX) && !trimmed.startsWith('FT1')) {
    throw new Error("tag40 must start with 'ft1' prefix");
  }
  const body = trimmed.slice(TAG40_PREFIX.length);
  if (body.length !== TAG40_BASE36_LEN) {
    throw new Error(`tag40 must be ${TAG40_STR_LEN} characters ('${TAG40_PREFIX}' + ${TAG40_BASE36_LEN} base36 chars), got ${trimmed.length}`);
  }
  let val = 0n;
  for (let i = 0; i < TAG40_BASE36_LEN; i++) {
    const code = body.charCodeAt(i);
    let digit;
    if (code >= 48 && code <= 57) digit = BigInt(code - 48);
    else if (code >= 97 && code <= 122) digit = BigInt(code - 87);
    else if (code >= 65 && code <= 90) digit = BigInt(code - 55);
    else throw new Error(`invalid base36 character '${body[i]}' in tag40`);
    val = val * 36n + digit;
  }
  if (val >= MAX_U320) {
    throw new Error('tag40 base36 value overflows 40 bytes (320 bits)');
  }
  return unhex(val.toString(16).padStart(80, '0'), 40);
}

export function decodeTag40Base36(str, chainId, contractAddr) {
  const bytes = decodeTag40Base36Unchecked(str);
  if (!verifyTag40(bytes, chainId, contractAddr)) {
    const addrLabel = typeof contractAddr === 'string' && /^fort1/i.test(contractAddr)
      ? contractAddr.toLowerCase()
      : encodeFort1FromHex(hex(toBytes32(contractAddr)));
    throw new Error(`tag40 checksum mismatch: this tag is not designated for contract ${addrLabel} on chain ${chainId}`);
  }
  return bytes;
}

export function formatTag40(rawTag32, chainId, contractAddr) {
  return encodeTag40Base36(deriveTag40(rawTag32, chainId, contractAddr));
}

export function resolveSessionTag40(session, contractAddr, chainId) {
  if (!session || !contractAddr) return null;
  const from40 = session.contractTag40s?.[contractAddr];
  if (typeof from40 === 'string') {
    try {
      const bytes = decodeTag40Base36(from40, chainId, contractAddr);
      if (!isAllZero(bytes.subarray(0, 32))) {
        return {
          bytes,
          hex: hex(bytes),
          rawHex: hex(bytes.subarray(0, 32)),
          tag40: encodeTag40Base36(bytes),
        };
      }
    } catch {}
  }
  const fromLegacy = session.contractTags?.[contractAddr];
  if (typeof fromLegacy === 'string') {
    const trimmed = fromLegacy.trim();
    try {
      if (trimmed.startsWith('ft1') || trimmed.startsWith('FT1')) {
        const bytes = decodeTag40Base36(trimmed, chainId, contractAddr);
        if (!isAllZero(bytes.subarray(0, 32))) {
          return {
            bytes,
            hex: hex(bytes),
            rawHex: hex(bytes.subarray(0, 32)),
            tag40: encodeTag40Base36(bytes),
          };
        }
      } else {
        const clean = trimmed.replace(/^0x/i, '');
        if (/^[a-f0-9]{80}$/i.test(clean)) {
          const bytes = unhex(clean, 40);
          if (verifyTag40NonZero(bytes, chainId, contractAddr)) {
            return {
              bytes,
              hex: hex(bytes),
              rawHex: hex(bytes.subarray(0, 32)),
              tag40: encodeTag40Base36(bytes),
            };
          }
        } else if (/^[a-f0-9]{64}$/i.test(clean) && !/^0+$/.test(clean)) {
          const bytes = deriveTag40(clean, chainId, contractAddr);
          return {
            bytes,
            hex: hex(bytes),
            rawHex: clean.toLowerCase(),
            tag40: encodeTag40Base36(bytes),
          };
        }
      }
    } catch {}
  }
  return null;
}

/**
 * Inspects FortitudeGrantsDAO on-chain authority and connected account voting power so the UI
 * reveals `Release to DAO` strictly to the DAO grant authority or active DAO voters.
 * When `expectedHead` is supplied, every RPC response carrying `height`/`state_root` MUST match
 * the verified `expectedHead` (DOCS-010).
 */
export async function fetchDaoAccess(pin, session, read, expectedHead = null) {
  if (!pin?.daoContract || !session) return null;
  const fetcher = read || (pin.rpcOrigin ? createRpc(pin.rpcOrigin) : defaultRpc);
  const dao = pin.daoContract;
  const chainId = pin.chainId ?? 4134;
  const checkHead = res => {
    if (!expectedHead) return;
    // Fail closed unconditionally when expectedHead is provided: omitting height or state_root MUST reject (DOCS-010).
    requireValid(
      Boolean(res) &&
      res.height === expectedHead.height &&
      asHex(res.state_root, 32) === expectedHead.stateRoot
    );
  };
  const [authCall, bootCall] = await Promise.all([
    fetcher('call', { to: dao, data_hex: SEL_GRANT_AUTHORITY }),
    fetcher('call', { to: dao, data_hex: SEL_BOOTSTRAP_MODE }),
  ]);
  checkHead(authCall);
  checkHead(bootCall);
  if (authCall.height !== undefined && bootCall.height !== undefined) {
    requireValid(authCall.height === bootCall.height && asHex(authCall.state_root, 32) === asHex(bootCall.state_root, 32));
  }
  const authBytes = unhex(authCall.output_hex, 40);
  requireValid(verifyTag40(authBytes, chainId, dao));
  const grantAuthority = hex(authBytes);
  const grantAuthorityRaw = hex(authBytes.subarray(0, 32));
  const grantAuthorityTag40 = encodeTag40Base36(authBytes);
  const bootstrapMode = unhex(bootCall.output_hex, 1)[0] !== 0;

  const resolvedSession = resolveSessionTag40(session, dao, chainId);
  let callerTag40Hex = resolvedSession ? resolvedSession.hex : null;
  let callerTag = resolvedSession ? resolvedSession.rawHex : null;
  let callerTag40 = resolvedSession ? resolvedSession.tag40 : null;

  if (!callerTag40Hex && session.account) {
    const addrHex = decodeFort1Hex(session.account);
    if (addrHex) {
      try {
        const tagCall = await fetcher('call', { to: dao, data_hex: SEL_TAG_BY_DISPLAY_ADDR + addrHex });
        checkHead(tagCall);
        const resolvedBytes = unhex(tagCall.output_hex, 40);
        if (verifyTag40NonZero(resolvedBytes, chainId, dao)) {
          callerTag40Hex = hex(resolvedBytes);
          callerTag = hex(resolvedBytes.subarray(0, 32));
          callerTag40 = encodeTag40Base36(resolvedBytes);
        }
      } catch {}
    }
  }

  const isGrantAuthority = Boolean(callerTag40Hex && callerTag40Hex === grantAuthority);
  let votingPower = 0n;
  if (callerTag40Hex && !isGrantAuthority) {
    try {
      const vpCall = await fetcher('call', { to: dao, data_hex: SEL_EFFECTIVE_VOTING_POWER + callerTag40Hex });
      checkHead(vpCall);
      votingPower = amount(vpCall.output_hex);
    } catch {}
  }

  return {
    daoContract: dao,
    grantAuthority,
    grantAuthorityRaw,
    grantAuthorityTag40,
    bootstrapMode,
    callerTag,
    callerTag40,
    callerTag40Hex,
    isGrantAuthority,
    votingPower,
    isDaoAuthorized: isGrantAuthority || votingPower > 0n,
  };
}

/**
 * Returns true if the signed-in Honeypot session matches the pinned Grexie Development Treasury
 * recipient (`fort-fip101-grexie-treasury`).
 */
export function isGrexieTreasurySession(session) {
  if (!session) return false;
  const sessHash = typeof session.shieldedRecipientHash === 'string'
    ? session.shieldedRecipientHash.trim().toLowerCase()
    : '';
  if (sessHash) {
    return sessHash === GREXIE_RECIPIENT_HASH.toLowerCase();
  }
  const sessDisplay = typeof session.shieldedDisplayId === 'string'
    ? session.shieldedDisplayId.trim().toLowerCase()
    : '';
  if (sessDisplay) {
    return sessDisplay === GREXIE_DISPLAY_ID.toLowerCase();
  }
  const sessAccount = typeof session.account === 'string'
    ? session.account.trim().toLowerCase()
    : '';
  if (sessAccount && sessAccount === GREXIE_DISPLAY_ID.toLowerCase()) {
    return true;
  }
  const pinnedPairs = [
    [MARANAIA_DAO_CONTRACT, 4314, GREXIE_MARANAIA_AUTHORITY_TAG40],
    [MAINNET_DAO_CONTRACT, 4134, GREXIE_MAINNET_AUTHORITY_TAG40],
    [MARANAIA_LIQUIDITY_POOL, 4314, MARANAIA_LIQUIDITY_ISSUER_TAG40],
    [MAINNET_LIQUIDITY_POOL, 4134, MAINNET_LIQUIDITY_ISSUER_TAG40],
    [MARANAIA_ADVISORY_POOL, 4314, MARANAIA_ADVISORY_ADMIN_TAG40],
    [MARANAIA_INVESTOR_POOL, 4314, MARANAIA_INVESTOR_ADMIN_TAG40],
    [MAINNET_ADVISORY_POOL, 4134, MAINNET_ADVISORY_ADMIN_TAG40],
    [MAINNET_INVESTOR_POOL, 4134, MAINNET_INVESTOR_ADMIN_TAG40],
  ];
  for (const [contract, cid, expectedTag40] of pinnedPairs) {
    const resolved = resolveSessionTag40(session, contract, cid);
    if (resolved && resolved.tag40 === expectedTag40) {
      return true;
    }
  }
  return false;
}

/**
 * Determines whether the currently signed-in Honeypot session is authorized to see and trigger
 * a vesting contract row:
 * - Role 0 (`Withdraw`): Grexie Development Treasury (`fort-fip101-grexie-treasury`) only.
 * - Roles 1–4 (`Release to DAO`): Grexie Development Treasury OR on-chain Grants DAO
 *   `grantAuthority` / active DAO voters (`effectiveVotingPower > 0`).
 */
export function canTriggerFund(fund, session, daoAccess) {
  if (!fund || !session) return false;
  if (fund.kind === 'dao') {
    return Boolean(
      isGrexieTreasurySession(session) ||
      (daoAccess && daoAccess.daoContract === fund.daoContract && daoAccess.isDaoAuthorized)
    );
  }
  return isGrexieTreasurySession(session);
}

/**
 * Subscribe to real-time Fortitude WebSocket BlockEvent notifications (`wss://<rpc>/ws`).
 * Uses jittered exponential backoff and visibility/online recovery; zero REST polling loops.
 */
export function subscribeHead(pin, { onHead, onStatus } = {}) {
  if (!pin?.wsUrl || typeof WebSocket === 'undefined') {
    onStatus?.('offline');
    return () => {};
  }
  const expectedChain = pin.chainId ?? 4134;
  let closed = false;
  let ws = null;
  let reconnectTimer = null;
  let backoffMs = 1000;
  let lastHeight = 0;
  let lastStateRoot = '';

  const setStatus = s => { if (!closed) onStatus?.(s); };
  const clearReconnect = () => {
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };
  const scheduleReconnect = () => {
    if (closed) return;
    clearReconnect();
    setStatus('reconnecting');
    const delay = Math.round(backoffMs * (0.8 + Math.random() * 0.4));
    backoffMs = Math.min(backoffMs * 2, 30000);
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (!closed && (typeof document === 'undefined' || document.visibilityState !== 'hidden')) {
        connect();
      }
    }, delay);
  };
  const connect = () => {
    if (closed) return;
    clearReconnect();
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
    setStatus(lastHeight > 0 ? 'reconnecting' : 'connecting');
    let socket;
    try { socket = new WebSocket(pin.wsUrl); } catch { scheduleReconnect(); return; }
    ws = socket;
    socket.onopen = () => {
      if (closed || ws !== socket) { socket.close(); return; }
      backoffMs = 1000;
      setStatus('live');
    };
    socket.onmessage = msg => {
      if (closed || ws !== socket || typeof msg.data !== 'string') return;
      let ev;
      try { ev = JSON.parse(msg.data); } catch { return; }
      if (!ev || ev.chain_id !== expectedChain ||
        !Number.isSafeInteger(ev.height) || ev.height <= 0 ||
        !Number.isSafeInteger(ev.finalized_height) ||
        ev.finalized_height !== ev.height ||
        typeof ev.state_root !== 'string') return;
      backoffMs = 1000;
      setStatus('live');
      const h = ev.finalized_height;
      if (h > lastHeight || (h === lastHeight && ev.state_root !== lastStateRoot)) {
        lastHeight = h;
        lastStateRoot = ev.state_root;
        onHead?.({
          event: typeof ev.event === 'string' ? ev.event : 'head',
          chainId: ev.chain_id,
          height: ev.height,
          finalizedHeight: ev.finalized_height,
          stateRoot: ev.state_root,
          txCount: typeof ev.tx_count === 'number' && Number.isFinite(ev.tx_count) ? ev.tx_count : 0,
        });
      }
    };
    socket.onerror = () => {};
    socket.onclose = () => {
      if (ws === socket) ws = null;
      if (!closed) scheduleReconnect();
    };
  };
  const onResume = () => {
    if (closed || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) return;
    if (!ws || ws.readyState === WebSocket.CLOSED) {
      backoffMs = 1000;
      connect();
    }
  };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onResume);
  if (typeof window !== 'undefined') window.addEventListener('online', onResume);
  connect();
  return () => {
    closed = true;
    clearReconnect();
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onResume);
    if (typeof window !== 'undefined') window.removeEventListener('online', onResume);
    if (ws) {
      try { ws.onclose = null; ws.onerror = null; ws.onmessage = null; ws.close(); } catch {}
      ws = null;
    }
  };
}
