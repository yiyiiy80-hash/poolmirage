'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { simulateSwap, maxSafeTrade, mirageScore } = require('../src/score');
const { decide } = require('../src/agent');

test('constant-product swap: output, fee and impact are consistent', () => {
  const s = simulateSwap(1000, 1000, 10, 30);
  assert.ok(s.amountOut > 9.8 && s.amountOut < 9.9, `amountOut ${s.amountOut}`);
  assert.ok(s.priceImpactPct > 1 && s.priceImpactPct < 1.4);
  assert.strictEqual(simulateSwap(1000, 1000, 0).amountOut, 0);
});

test('bigger trades have strictly worse impact', () => {
  const small = simulateSwap(10000, 10000, 10).priceImpactPct;
  const big = simulateSwap(10000, 10000, 1000).priceImpactPct;
  assert.ok(big > small * 5);
});

test('maxSafeTrade respects the impact budget', () => {
  const safe = maxSafeTrade(100000, 50000, 30, 1);
  assert.ok(simulateSwap(100000, 50000, safe).priceImpactPct <= 1.01);
  assert.ok(simulateSwap(100000, 50000, safe * 1.5).priceImpactPct > 1);
});

test('deep, busy, widely-held pool scores solid; thin dead pool scores mirage', () => {
  const solid = mirageScore({ reserveA: 7_000_000, reserveB: 860_000, totalTrustlines: 831,
    volume24hA: 900_000, trades24h: 180, trades7d: 200, ageHours: 0.1, sampleCapped: true });
  assert.ok(solid.score < 30, `solid score ${solid.score}`);
  const mirage = mirageScore({ reserveA: 5, reserveB: 900_000, totalTrustlines: 1,
    volume24hA: 0, trades24h: 0, trades7d: 0, ageHours: 24 * 90 });
  assert.ok(mirage.score > 75, `mirage score ${mirage.score}`);
  assert.strictEqual(mirage.factors.length, 5);
  assert.strictEqual(mirage.factors.reduce((s, f) => s + f.weight, 0), 100);
});

test('agent decides PROCEED / SPLIT / AVOID with reasons', () => {
  const base = { assetA: { label: 'XLM', reserve: 1_000_000 }, assetB: { label: 'USDC', reserve: 120_000 },
    feeBp: 30, turnover: 0.1, trades24h: 50, totalTrustlines: 100 };
  assert.strictEqual(decide({ ...base, score: 12, verdict: { label: 'Solid' } }, { amountIn: 100 }).action, 'PROCEED');
  assert.strictEqual(decide({ ...base, score: 40, verdict: { label: 'Watch' } }, { amountIn: 200_000 }).action, 'SPLIT');
  assert.strictEqual(decide({ ...base, score: 90, verdict: { label: 'Mirage' } }, { amountIn: 100 }).action, 'AVOID');
});
