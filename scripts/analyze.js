'use strict';
// Usage: npm run analyze -- <poolId> [mainnet|testnet] [amountIn]
const { analyzePool, FEATURED } = require('../src/horizon');
const { decide } = require('../src/agent');
(async () => {
  const id = process.argv[2] || FEATURED[0].id;
  const network = process.argv[3] === 'testnet' ? 'testnet' : 'mainnet';
  const a = await analyzePool(network, id);
  console.log(`${a.assetA.label}/${a.assetB.label} (${network}) Mirage Score ${a.score}/100 — ${a.verdict.label}`);
  for (const f of a.factors) console.log(`  ${f.label} (w${f.weight}, risk ${f.risk.toFixed(0)}): ${f.detail}`);
  if (process.argv[4]) {
    const d = decide(a, { amountIn: Number(process.argv[4]) });
    console.log(`\nAgent: ${d.action} — ${d.headline}`);
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
