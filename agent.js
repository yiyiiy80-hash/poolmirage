'use strict';
const { simulateSwap, maxSafeTrade, fmt } = require('./score');

/**
 * PoolMirage agent: given a pool analysis, a trade size and a slippage
 * budget, it reasons step by step and returns ONE decision —
 * PROCEED / SPLIT / AVOID — with the numbers behind it. Deterministic
 * and auditable: same inputs, same decision, every step shown.
 */
function decide(analysis, { amountIn, maxImpactPct = 1 }) {
  const { assetA, assetB, feeBp, score, verdict } = analysis;
  const reserveA = assetA.reserve, reserveB = assetB.reserve;
  const sim = simulateSwap(reserveA, reserveB, amountIn, feeBp);
  const safe = maxSafeTrade(reserveA, reserveB, feeBp, maxImpactPct);
  const steps = [
    `Pool ${assetA.label}/${assetB.label}: Mirage Score ${score}/100 (${verdict.label}).`,
    `Reserves ${fmt(reserveA)} ${assetA.label} / ${fmt(reserveB)} ${assetB.label}; spot ${fmt(sim.spotPrice)} ${assetB.label} per ${assetA.label}.`,
    `Selling ${fmt(amountIn)} ${assetA.label} returns ~${fmt(sim.amountOut)} ${assetB.label} at ${sim.priceImpactPct.toFixed(2)}% price impact (incl. ${feeBp / 100}% pool fee).`,
    `Largest trade inside your ${maxImpactPct}% impact budget: ${fmt(safe)} ${assetA.label}.`,
    `24h turnover is ${(analysis.turnover * 100).toFixed(2)}% of reserve A across ${analysis.trades24h} trades; ${analysis.totalTrustlines} LP holder(s).`,
  ];
  let action, headline;
  if (score >= 75) {
    action = 'AVOID';
    headline = `Avoid this pool: score ${score}/100 says the liquidity is mostly a mirage, whatever the trade size.`;
  } else if (sim.priceImpactPct <= maxImpactPct && score < 55) {
    action = 'PROCEED';
    headline = `Proceed: impact ${sim.priceImpactPct.toFixed(2)}% is inside your ${maxImpactPct}% budget and the pool scores ${score}/100.`;
  } else if (safe > 0 && amountIn > safe) {
    const chunks = Math.ceil(amountIn / safe);
    action = 'SPLIT';
    headline = `Split into ~${chunks} chunks of <= ${fmt(safe)} ${assetA.label} (or wait for depth): one trade costs ${sim.priceImpactPct.toFixed(2)}% impact.`;
    steps.push('Splitting only helps if other traders refill the pool between chunks; on a quiet pool, waiting beats slicing.');
  } else {
    action = 'AVOID';
    headline = `Avoid at this size: impact ${sim.priceImpactPct.toFixed(2)}% breaks your ${maxImpactPct}% budget.`;
  }
  steps.push('Nothing is signed or sent by the agent. Execution always needs your explicit approval.');
  return { action, headline, steps, simulation: sim, maxSafeTrade: safe, amountIn, maxImpactPct };
}

module.exports = { decide };
