'use strict';
/**
 * PoolMirage scoring — pure, auditable math. No I/O here so every number
 * the UI shows can be unit-tested and reproduced from the same inputs.
 *
 * Mirage Score: 0 = solid pool, 100 = pure mirage (headline liquidity
 * that evaporates when you actually try to trade against it).
 */
const clamp = (v, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));
const logScale = (value, floor, ceil) => {
  if (!(value > 0)) return 0;
  const t = (Math.log10(value) - Math.log10(floor)) / (Math.log10(ceil) - Math.log10(floor));
  return clamp(t * 100);
};

/** Constant-product output for selling `amountIn` of reserve A into reserve B. */
function simulateSwap(reserveIn, reserveOut, amountIn, feeBp = 30) {
  if (!(reserveIn > 0) || !(reserveOut > 0) || !(amountIn > 0)) {
    return { amountOut: 0, spotPrice: 0, effectivePrice: 0, priceImpactPct: 100, feePaid: 0 };
  }
  const feeRate = feeBp / 10000;
  const inAfterFee = amountIn * (1 - feeRate);
  const amountOut = (reserveOut * inAfterFee) / (reserveIn + inAfterFee);
  const spotPrice = reserveOut / reserveIn; // out per 1 in, before the trade
  const effectivePrice = amountOut / amountIn;
  const priceImpactPct = spotPrice > 0 ? (1 - effectivePrice / spotPrice) * 100 : 100;
  return {
    amountOut,
    spotPrice,
    effectivePrice,
    priceImpactPct,
    feePaid: amountIn * feeRate,
  };
}

/** Largest input (as % of reserveIn) whose price impact stays <= maxImpactPct. */
function maxSafeTrade(reserveIn, reserveOut, feeBp, maxImpactPct) {
  let lo = 0, hi = reserveIn; // searching amountIn in [0, reserveIn]
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    const { priceImpactPct } = simulateSwap(reserveIn, reserveOut, mid, feeBp);
    if (priceImpactPct <= maxImpactPct) lo = mid; else hi = mid;
  }
  return lo;
}

function verdictFor(score) {
  if (score < 30) return { label: 'Solid', tone: 'solid', advice: 'Liquidity looks real for normal trade sizes.' };
  if (score < 55) return { label: 'Watch', tone: 'watch', advice: 'Tradable, but size carefully and check impact before sending.' };
  if (score < 75) return { label: 'Risky', tone: 'risky', advice: 'Headline liquidity overstates what you can actually exit.' };
  return { label: 'Mirage', tone: 'mirage', advice: 'This pool is mostly an illusion — avoid size, or avoid it entirely.' };
}

/**
 * @param {object} input
 * @param {number} input.reserveA  amount of asset A in the pool
 * @param {number} input.reserveB  amount of asset B in the pool
 * @param {number} input.feeBp     pool fee in basis points (Stellar AMMs: 30)
 * @param {number} input.totalTrustlines  LP share holders (concentration proxy)
 * @param {number} input.volume24hA  traded volume of A in last 24h (sampled)
 * @param {number} input.trades24h   trade count in last 24h (sampled)
 * @param {number} input.trades7d    trade count in last 7d (sampled)
 * @param {number} input.ageHours    hours since the pool last changed on-chain
 * @param {boolean} input.sampleCapped true if the trade sample hit the page cap
 */
function mirageScore(input) {
  const { reserveA, reserveB, feeBp = 30, totalTrustlines = 0,
    volume24hA = 0, trades24h = 0, trades7d = 0, ageHours = 0, sampleCapped = false } = input;

  // 1) Depth (25): geometric mean of reserves — a pool is only as deep as
  //    its shallow side. 10 units = empty, 1,000,000 = deep.
  const depth = Math.sqrt(Math.max(reserveA, 0) * Math.max(reserveB, 0));
  // A pool drains through its shallow side, so score the smaller reserve too:
  // 5 units on one side is a mirage however huge the other side looks.
  const shallow = Math.min(Math.max(reserveA, 0), Math.max(reserveB, 0));
  const depthRisk = ((100 - logScale(depth, 10, 1_000_000)) + (100 - logScale(shallow, 10, 1_000_000))) / 2;

  // 2) Turnover (25): 24h volume vs reserve A. A pool nobody trades is a
  //    museum exhibit, however big the reserves look. >=5%/day = healthy (calibrated on live XLM/USDC, ~3%/day).
  const turnover = reserveA > 0 ? volume24hA / reserveA : 0;
  const turnoverRisk = clamp(100 - (turnover / 0.05) * 100);

  // 3) Slippage (20): price impact of selling 1% of reserve A.
  const probe = simulateSwap(reserveA, reserveB, reserveA * 0.01, feeBp);
  const slippageRisk = clamp((probe.priceImpactPct / 5) * 100); // 5% impact = max risk

  // 4) Concentration (15): LP holders. 1 holder can pull everything.
  const concentrationRisk = 100 - logScale(Math.max(totalTrustlines, 0), 1, 500);

  // 5) Activity (15): recency + trade cadence.
  const recencyRisk = clamp((ageHours / (24 * 30)) * 100); // untouched 30d = max
  const cadenceRisk = trades7d === 0 ? 100 : clamp(100 - logScale(trades7d, 1, 200));
  const activityRisk = (recencyRisk + cadenceRisk) / 2;

  const factors = [
    { key: 'depth', label: 'Reserve depth', weight: 25, risk: depthRisk,
      detail: `Geometric-mean depth ${fmt(depth)} units (reserves ${fmt(reserveA)} / ${fmt(reserveB)}).` },
    { key: 'turnover', label: 'Real turnover (24h)', weight: 25, risk: turnoverRisk,
      detail: `${fmt(volume24hA)} units of A traded in 24h = ${(turnover * 100).toFixed(2)}% of reserve A across ${trades24h} trades${sampleCapped ? ' (rate-extrapolated from a capped trade sample)' : ''}.` },
    { key: 'slippage', label: 'Slippage at 1% of pool', weight: 20, risk: slippageRisk,
      detail: `Selling 1% of reserve A moves the price ${probe.priceImpactPct.toFixed(2)}% (fee included).` },
    { key: 'concentration', label: 'LP concentration', weight: 15, risk: concentrationRisk,
      detail: `${totalTrustlines} LP share holder(s)${totalTrustlines <= 1 ? ' — one exit can drain this pool' : ''}.` },
    { key: 'activity', label: 'Recent activity', weight: 15, risk: activityRisk,
      detail: `Last on-chain change ${ageHours < 1 ? 'under an hour' : ageHours.toFixed(1) + 'h'} ago; ${trades7d} trades in 7d${sampleCapped ? ' (sample capped)' : ''}.` },
  ];
  const score = Math.round(factors.reduce((s, f) => s + (f.risk * f.weight) / 100, 0));
  return { score, verdict: verdictFor(score), factors, depth, turnover, probeImpactPct: probe.priceImpactPct };
}

function fmt(n) {
  if (!isFinite(n)) return '0';
  if (n >= 1000) return n.toLocaleString('en-US', { maximumFractionDigits: 0 });
  if (n >= 1) return n.toFixed(2);
  return n.toPrecision(3);
}

module.exports = { simulateSwap, maxSafeTrade, mirageScore, verdictFor, clamp, logScale, fmt };
