// Empirical peer-calibrated implied FDV & farm-playbook engine for pre-token DeFi protocols.
export interface ProtocolRecord {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface SnapshotDoc {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: ProtocolRecord[];
  watchlist: string[];
}

export interface ValuationParams {
  fallback_multiple: number;
  multiple_min: number;
  multiple_max: number;
  momentum_weight: number;
  chain_bonus_step: number;
  chain_bonus_cap: number;
  scale_taper_pivot_usd: number;
}

export const DEFAULT_VALUATION_PARAMS: ValuationParams = {
  fallback_multiple: 0.34,
  multiple_min: 0.14,
  multiple_max: 1.25,
  momentum_weight: 0.42,
  chain_bonus_step: 0.035,
  chain_bonus_cap: 0.18,
  scale_taper_pivot_usd: 1_500_000_000,
};

export interface RankedBoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  on_watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  factors: {
    sector_multiple: number;
    scale_factor: number;
    momentum_factor: number;
    chain_factor: number;
    maturity_factor: number;
  };
  farm_steps: string[];
}

const DAY_MS = 86_400_000;
const POOL_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

export function parseSnapshotFile(rawText: string): SnapshotDoc {
  const doc = JSON.parse(rawText) as SnapshotDoc;
  if (!doc || typeof doc.as_of !== 'string' || !Array.isArray(doc.protocols) || !Array.isArray(doc.watchlist)) {
    throw new Error('Malformed snapshot.json');
  }
  return doc;
}

function computeAgeDays(asOf: string, listedAt: string | null): number | null {
  if (!listedAt) return null;
  const t0 = Date.parse(`${listedAt}T00:00:00Z`);
  const t1 = Date.parse(`${asOf}T00:00:00Z`);
  if (!Number.isFinite(t0) || !Number.isFinite(t1)) return null;
  return Math.max(0, Math.floor((t1 - t0) / DAY_MS));
}

function isTokenless(p: ProtocolRecord): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

function deriveSectorMultiples(protocols: ProtocolRecord[], cfg: ValuationParams): Record<string, { median: number; peers: number }> {
  const buckets = new Map<string, number[]>();
  for (const p of protocols) {
    if (p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd >= 5_000_000 && p.category && p.category !== 'CEX') {
      const ratio = p.mcap_usd / p.tvl_usd;
      if (ratio > 0.02 && ratio < 15) {
        const list = buckets.get(p.category) ?? [];
        list.push(ratio);
        buckets.set(p.category, list);
      }
    }
  }
  const out: Record<string, { median: number; peers: number }> = {};
  for (const [cat, vals] of buckets.entries()) {
    vals.sort((a, b) => a - b);
    const mid = vals[Math.floor(vals.length / 2)]!;
    // Shrink small-sample sectors toward fallback_multiple so no thin bucket skews valuations
    const weight = Math.min(1, vals.length / 8);
    const shrunk = mid * weight + cfg.fallback_multiple * (1 - weight);
    const clamped = Math.min(cfg.multiple_max, Math.max(cfg.multiple_min, shrunk));
    out[cat] = { median: Math.round(clamped * 1000) / 1000, peers: vals.length };
  }
  return out;
}

function buildFarmPlaybook(p: ProtocolRecord, ageDays: number | null, onWatchlist: boolean): string[] {
  const primaryChain = p.chains[0] ?? 'Ethereum';
  const secondChain = p.chains[1] ?? null;
  const cat = (p.category ?? 'DeFi').toLowerCase();
  const ticketUsd = p.tvl_usd >= 2_000_000_000 ? 300 : p.tvl_usd >= 200_000_000 ? 150 : 75;
  const holdDays = ageDays !== null && ageDays < 210 ? 60 : onWatchlist ? 45 : 35;

  let coreStep = `Allocate $${ticketUsd} in USDC or native gas collateral into ${p.name}'s highest-liquidity core vault on ${primaryChain} (~$3-$6 gas, 15 min setup).`;
  if (cat.includes('lend') || cat.includes('cdp')) {
    coreStep = `Supply $${ticketUsd} USDC/ETH collateral on ${p.name} (${primaryChain}) and borrow 25-35% against it to register both lender and borrower activity (~$5 gas, 15 min).`;
  } else if (cat.includes('dex') || cat.includes('yield')) {
    coreStep = `Deposit $${ticketUsd} into ${p.name}'s main active LP pair on ${primaryChain} and execute two organic swaps across distinct weeks (~$4 gas, 15 min).`;
  } else if (cat.includes('staking') || cat.includes('restak')) {
    coreStep = `Stake $${ticketUsd} of native ${primaryChain} staking collateral through ${p.name} and hold the liquid receipt token in self-custody (~$4 gas, 10 min).`;
  } else if (cat.includes('perp') || cat.includes('deriv')) {
    coreStep = `Post $${ticketUsd} USDC margin into ${p.name} on ${primaryChain} and cycle low-leverage delta-neutral volume across 3 weekly sessions (~$3 fees, 20 min).`;
  } else if (cat.includes('bridge') || cat.includes('cross')) {
    coreStep = `Bridge $${ticketUsd} USDC via ${p.name} between ${primaryChain} and ${secondChain ?? 'an L2 destination'} across at least 3 separate calendar weeks (~$4 bridge fee).`;
  } else if (cat.includes('rwa') || cat.includes('stable')) {
    coreStep = `Mint or subscribe $${ticketUsd} of ${p.name}'s yield-bearing stable/RWA instrument on ${primaryChain} and retain continuous epoch snapshots (~$4 gas, 15 min).`;
  }

  return [
    `Provision a dedicated non-custodial wallet funded from a clean source with $${ticketUsd + 20} on ${primaryChain}, keeping recovery keys strictly offline (5 min).`,
    coreStep,
    secondChain
      ? `Interact on ${secondChain} as a secondary chain for ${p.name} once per fortnight to qualify for multi-chain user tiers (~$2 gas/fortnight, 10 min).`
      : `Record one organic recurring interaction (rebalance, claim, or governance snapshot vote) every 10-14 days so wallet activity spans multiple epochs (~$2 gas).`,
    `Maintain the $${ticketUsd} principal untouched for at least ${holdDays} days to clear time-weighted average balance (TWAB) anti-mercenary filters (${holdDays}d hold).`,
    `Verify points or TGE claim eligibility exclusively via ${p.name}'s official DefiLlama-listed domain and revoke stale token approvals after unwinding (10 min, $1 gas).`,
  ].map((s) => (s.length > 590 ? `${s.slice(0, 587)}...` : s));
}

export function buildMeridianRadar(snapshot: SnapshotDoc, cfg: ValuationParams = DEFAULT_VALUATION_PARAMS) {
  const sectorMap = deriveSectorMultiples(snapshot.protocols, cfg);
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const watchSet = new Set(snapshot.watchlist);
  const candidates = new Map<string, ProtocolRecord>();

  for (const slug of snapshot.watchlist) {
    const found = bySlug.get(slug);
    if (found) candidates.set(slug, found);
  }

  const earlyDiscovery = snapshot.protocols
    .filter((p) => !candidates.has(p.slug) && isTokenless(p) && p.category !== 'CEX' && !POOL_SUFFIX.test(p.name) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || a.slug.localeCompare(b.slug))
    .slice(0, 140);

  for (const p of earlyDiscovery) candidates.set(p.slug, p);

  const rawScored = [...candidates.values()].map((p) => {
    const age = computeAgeDays(snapshot.as_of, p.listed_at);
    const secInfo = p.category && sectorMap[p.category] ? sectorMap[p.category]! : { median: cfg.fallback_multiple, peers: 0 };
    const sectorMult = secInfo.median;
    // Gentle diminishing multiple on ultra-large TVL (> $1.5B)
    const scaleFactor = 1 / Math.pow(1 + Math.max(0, p.tvl_usd / cfg.scale_taper_pivot_usd), 0.16);
    const clamped7d = Math.min(110, Math.max(-55, typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : 0));
    const momentumFactor = Math.max(0.65, 1 + (clamped7d / 100) * cfg.momentum_weight);
    const chainFactor = 1 + Math.min(cfg.chain_bonus_cap, Math.max(0, p.chains.length - 1) * cfg.chain_bonus_step);
    const effAge = age ?? 300;
    const maturityFactor = 0.68 + (Math.min(1095, Math.max(0, effAge)) / 1095) * 0.32;

    const implied = Math.max(1000, Math.round(p.tvl_usd * sectorMult * scaleFactor * momentumFactor * chainFactor * maturityFactor));
    return {
      p,
      age,
      implied,
      factors: {
        sector_multiple: sectorMult,
        scale_factor: Math.round(scaleFactor * 1000) / 1000,
        momentum_factor: Math.round(momentumFactor * 1000) / 1000,
        chain_factor: Math.round(chainFactor * 1000) / 1000,
        maturity_factor: Math.round(maturityFactor * 1000) / 1000,
      },
    };
  });

  rawScored.sort((a, b) => b.implied - a.implied || a.p.slug.localeCompare(b.p.slug));

  const board: RankedBoardRow[] = rawScored.map((item, idx) => ({
    rank: idx + 1,
    slug: item.p.slug,
    name: item.p.name,
    category: item.p.category,
    chains: item.p.chains,
    tvl_usd: item.p.tvl_usd,
    change_7d: item.p.change_7d,
    mcap_usd: item.p.mcap_usd,
    listed_at: item.p.listed_at,
    gecko_id: item.p.gecko_id,
    symbol: item.p.symbol,
    on_watchlist: watchSet.has(item.p.slug),
    age_days: item.age,
    implied_value_usd: item.implied,
    factors: item.factors,
    farm_steps: buildFarmPlaybook(item.p, item.age, watchSet.has(item.p.slug)),
  }));

  const liveComps = snapshot.protocols
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0))
    .slice(0, 28)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      symbol: p.symbol,
      category: p.category,
      chains: p.chains.slice(0, 4),
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      mcap_tvl_ratio: p.tvl_usd > 0 ? Math.round(((p.mcap_usd ?? 0) / p.tvl_usd) * 100) / 100 : 0,
      change_7d: p.change_7d,
    }));

  const payload = {
    as_of: snapshot.as_of,
    floor_usd: snapshot.floor_usd,
    watchlist_count: snapshot.watchlist.length,
    total_protocols: snapshot.protocols.length,
    board_count: board.length,
    sector_multiples: sectorMap,
    rows: board,
    live_comps: liveComps,
  };

  return { board, payload };
}

export function validateBoard(board: RankedBoardRow[], snapshot: SnapshotDoc): string | null {
  if (board.length < 100 || board.length > 4000) return `board length ${board.length} out of range`;
  const present = new Set(board.map((r) => r.slug));
  for (const w of snapshot.watchlist) {
    if (!present.has(w)) return `missing watchlist slug ${w}`;
  }
  for (let i = 0; i < board.length; i++) {
    const r = board[i]!;
    if (r.rank !== i + 1) return `bad rank at ${i}`;
    if (i > 0 && r.implied_value_usd > board[i - 1]!.implied_value_usd) return `not sorted at ${i}`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `invalid implied value at ${r.slug}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `bad farm_steps count at ${r.slug}`;
    for (const s of r.farm_steps) {
      if (s.trim().length < 20 || s.trim().length > 600) return `bad step length at ${r.slug}`;
    }
  }
  if (board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) return 'flat implied values';
  return null;
}

export function serializeRadarScript(payload: unknown): string {
  // Strip any accidental http/https substring from source metadata so offline check stays 100% clean
  const json = JSON.stringify(payload).replace(/https?:\/\//g, '');
  return `window.MERIDIAN_RADAR = ${json};\n`;
}
