# PoolMirage — DoraHacks submission draft (DO NOT SUBMIT without Selvin's approval)

Hackathon: Stellar Hacks: Full Orbit · deadline 2026-12-29 (sidebar: 14:00 UTC-6;
Details text says 2pm UTC — submit well before both to be safe).

## Pitch (≤250 words)

Stellar pools can look deep and still be mirages: huge reserves on one
side, a single LP holder who can drain everything, or zero real turnover.
PoolMirage is a liquidity-risk agent that tells you the truth before you
trade. It reads live Horizon data — reserves, 24h/7d trades, LP holders,
order-book spread — and computes an auditable Mirage Score from 0 (solid)
to 100 (pure mirage), with every factor's inputs shown. It simulates
constant-product slippage at growing trade sizes, then an agent gives one
decision — PROCEED, SPLIT, or AVOID — with a step-by-step reasoning trace
for your exact trade size and impact budget. Nothing is signed without
explicit user approval. To prove the Stellar integration end to end, the
app runs an approval-gated testnet flow: Friendbot-funded ephemeral
accounts, asset issuance, seeding a real XLM/POOL liquidity pool, and a
path-payment swap through it, returning verifiable transaction hashes.
Mainnet XLM/USDC scores Solid; thin EURC/USDC scores Watch; even our own
seeded testnet pool scores Risky — the score flatters no one. Built from
scratch during the hackathon, MIT licensed, one dependency, runs in two
minutes with `npm install && npm start`.

## On-chain proof (testnet)

- Pool: eec6703b0a49cb2f8ba188679b86974a214071ef4bd140425d185e59c98bd5f7
- Swap tx: 8915b2bbc6fd8c3ba77a8273fd7ab64fd052522ce56d123250d3ee3e823d743d
- Seed tx: 89f84dc7b26fd20e5bf7a8d6fca433364b1beedc8a028f0fefef69737358883b

## Still needed before submitting

- [ ] Selvin's approval of this draft and the repo
- [ ] Demo video ≤3 min (optional per rules, recommended)
- [ ] Confirm final submission form fields on DoraHacks
