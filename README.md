# 🌊 PoolMirage — Is that Stellar liquidity real?

**PoolMirage is an auditable liquidity-risk agent for Stellar AMM pools.**
Headline reserves lie: a pool can advertise millions while one LP holder,
zero real turnover, or a shallow side means your trade exits at a terrible
price. PoolMirage reads live Horizon data, computes an explained
**Mirage Score (0 = solid, 100 = pure mirage)**, simulates slippage before
you trade, and gives one clear agent decision: **PROCEED / SPLIT / AVOID**.

Built from scratch during **Stellar Hacks: Full Orbit** (DoraHacks,
14–29 Dec 2026). MIT licensed.

## Who it is for

- Traders checking a Stellar pool before sending size into it.
- Liquidity providers deciding whether a pool's volume is real.
- Builders/agents that need a deterministic, explainable pre-trade check
  instead of a black-box "trust me" number.

## Run it (2 minutes)

Requires Node.js ≥ 18. No API keys — Horizon is public.

```bash
npm install
npm start          # http://localhost:4173
npm test           # unit tests for scoring, slippage and agent decisions
```

CLI:

```bash
# Analyze the mainnet XLM/USDC pool, then ask the agent about selling 50,000 XLM
npm run analyze -- a468d41d8e9b8f3c7209651608b74b7db7ac9952dcae0cdf24871d1d9c7b0088 mainnet 50000

# Approved testnet proof flow (refuses to run without --approve)
npm run demo:testnet -- --approve
```

## What it does

1. **Pool report (mainnet read-only or testnet).** Reserves, spot price,
   LP-holder count, 24h/7d trade volume and count (paginated from Horizon;
   rate-extrapolated and labelled when a busy pool hits the sample cap),
   order-book spread for comparison, and a slippage ladder at
   0.1% / 1% / 5% / 10% of reserve.
2. **Mirage Score, explained factor by factor** (weights sum to 100):
   reserve depth incl. the shallow side (25), real 24h turnover vs
   reserves (25), slippage at 1% of pool (20), LP concentration (15),
   recent activity (15). Every factor shows its inputs — no hidden math.
3. **Agent decision.** Give a trade size and a max price-impact budget;
   the agent simulates the exact constant-product outcome (fee included),
   computes the largest trade inside your budget, and returns
   PROCEED / SPLIT / AVOID with a step-by-step reasoning trace.
   The agent never signs or sends anything.
4. **Testnet proof with explicit approval.** Tick the approval box in the
   UI (or pass `--approve`): PoolMirage creates two ephemeral testnet
   accounts, funds them via Friendbot, issues a test asset, seeds a real
   XLM/POOL constant-product pool, swaps through it with a path payment,
   and returns every transaction hash. Secret keys exist only in server
   memory during the run — never logged, stored, or returned.

## Verified on Stellar testnet (2026-12-14)

Pool: `eec6703b0a49cb2f8ba188679b86974a214071ef4bd140425d185e59c98bd5f7`
(XLM/POOL, reserves after swap: 510 XLM / 490.22 POOL)

| Step | Transaction hash |
|---|---|
| Trustline | `fad5b38fdc45a5ab0102ce3b045e283b18a656a1548d7e385921c422c3140e4f` |
| Issue POOL | `34867bd4c1d1e403c355e6fe2537e5b747b4eafd5d40b7d03f3d988cedf56d09` |
| LP trustline | `5524e0770732c9884c7d273f00e02086f0973fbf785cbc9b90df9488c7be1b65` |
| Seed pool | `89f84dc7b26fd20e5bf7a8d6fca433364b1beedc8a028f0fefef69737358883b` |
| Swap 10 XLM → POOL | `8915b2bbc6fd8c3ba77a8273fd7ab64fd052522ce56d123250d3ee3e823d743d` |

Verify any hash at `https://horizon-testnet.stellar.org/transactions/<hash>`
or on Stellar Expert (testnet). Pool state:
`https://horizon-testnet.stellar.org/liquidity_pools/eec6703b0a49cb2f8ba188679b86974a214071ef4bd140425d185e59c98bd5f7`

Example live readings (2026-12-14): mainnet XLM/USDC scores **Solid**;
EURC/USDC scores **Watch** (thin reserves, near-zero turnover) — and the
agent correctly tells you to split a 100 EURC trade. Our own freshly
seeded testnet pool scores **Risky** (one LP holder), which is the point:
the score does not flatter its own pool.

## Architecture

```
server.js            zero-framework Node HTTP server + JSON API
src/horizon.js       Horizon reads: pools, trades (paginated), order book
src/score.js         pure scoring + constant-product slippage math (tested)
src/agent.js         deterministic PROCEED/SPLIT/AVOID decision + trace
src/testnet.js       approval-gated testnet proof flow (stellar-sdk)
public/              single-page UI (no build step)
scripts/             CLI analyze + testnet demo
test/                node:test unit tests
```

Only dependency: `@stellar/stellar-sdk`. Mainnet is read-only; the only
writes ever made are the approval-gated testnet demo transactions.

## Limitations (honest list)

- Scores are heuristics calibrated on live pools, not financial advice.
- Trade volume is sampled (≤400 trades, rate-extrapolated when capped and
  labelled as such); LP concentration uses holder count, not share split.
- Depth compares raw units across assets with different prices; the
  shallow-side term mitigates but does not eliminate this.

## License

MIT — see `LICENSE`.
