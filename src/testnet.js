'use strict';
/**
 * Live Stellar TESTNET proof flow. Only ever runs after explicit user
 * approval (UI checkbox + button, or CLI --approve flag).
 *
 * It creates two EPHEMERAL testnet accounts (issuer + trader), funds them
 * with Friendbot, issues a test asset, seeds a real constant-product
 * liquidity pool (XLM / POOL), then swaps through that pool with a
 * path payment — returning every transaction hash for verification.
 * Secret keys live only in memory for the duration of the call and are
 * never logged, stored, or returned. Testnet XLM has no value.
 */
const StellarSdk = require('@stellar/stellar-sdk');

const HORIZON = 'https://horizon-testnet.stellar.org';
const FRIENDBOT = 'https://friendbot.stellar.org';

async function fund(publicKey) {
  const res = await fetch(`${FRIENDBOT}/?addr=${encodeURIComponent(publicKey)}`);
  if (!res.ok) throw new Error(`Friendbot failed (${res.status}) for ${publicKey}`);
  return res.json();
}

async function runTestnetDemo({ onStep = () => {} } = {}) {
  const server = new StellarSdk.Horizon.Server(HORIZON);
  const issuer = StellarSdk.Keypair.random();
  const trader = StellarSdk.Keypair.random();
  const poolAssetCode = 'POOL';
  const issued = new StellarSdk.Asset(poolAssetCode, issuer.publicKey());
  const hashes = [];
  const step = (name, extra = {}) => { onStep(name); return { name, ...extra }; };
  const steps = [];

  steps.push(step('fund', { detail: 'Funding two ephemeral testnet accounts via Friendbot' }));
  await fund(issuer.publicKey());
  await fund(trader.publicKey());

  async function loadWithRetry(publicKey) {
    let last;
    for (let i = 0; i < 5; i++) {
      try { return await server.loadAccount(publicKey); }
      catch (e) { last = e; await new Promise((r) => setTimeout(r, 2000 * (i + 1))); }
    }
    throw last;
  }
  async function submit(source, build, memo) {
    const account = await loadWithRetry(source.publicKey());
    const tx = new StellarSdk.TransactionBuilder(account, {
      fee: '10000', networkPassphrase: StellarSdk.Networks.TESTNET,
    });
    build(tx);
    if (memo) tx.addMemo(StellarSdk.Memo.text(memo));
    const built = tx.setTimeout(180).build();
    built.sign(source);
    const hash = built.hash().toString('hex');
    // Submit directly (SDK client times out at 60s; Horizon ingestion can
    // take longer). On any transport timeout, poll by hash instead of
    // resubmitting — the transaction may already have landed.
    try {
      const res = await fetch(`${HORIZON}/transactions`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ tx: built.toXDR() }),
        signal: AbortSignal.timeout(120000),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.hash) { hashes.push(body.hash); return body.hash; }
      if (res.status !== 504 && res.status !== 503) {
        const codes = body.extras && body.extras.result_codes;
        throw new Error(`Horizon ${res.status}: ${JSON.stringify(codes || body)}`);
      }
    } catch (err) {
      if (!/timeout|abort|fetch failed/i.test(String(err.message))) throw err;
    }
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 4000));
      const check = await fetch(`${HORIZON}/transactions/${hash}`);
      if (check.ok) { hashes.push(hash); return hash; }
    }
    throw new Error(`Transaction ${hash} not confirmed after polling Horizon`);
  }

  // 1) Trader trusts POOL; issuer issues 1,000 POOL to the trader.
  const h1 = await submit(trader, (tx) => tx.addOperation(
    StellarSdk.Operation.changeTrust({ asset: issued })), 'PoolMirage trust');
  steps.push(step('trustline', { hash: h1 }));
  const h2 = await submit(issuer, (tx) => tx.addOperation(
    StellarSdk.Operation.payment({ destination: trader.publicKey(), asset: issued, amount: '1000' })), 'PoolMirage issue');
  steps.push(step('issue', { hash: h2 }));

  // 2) Trader trusts the pool-share asset, then seeds XLM/POOL 500/500.
  const lpAsset = new StellarSdk.LiquidityPoolAsset(StellarSdk.Asset.native(), issued, StellarSdk.LiquidityPoolFeeV18);
  const poolId = Buffer.from(StellarSdk.getLiquidityPoolId('constant_product', lpAsset)).toString('hex');
  const h3 = await submit(trader, (tx) => tx.addOperation(
    StellarSdk.Operation.changeTrust({ asset: lpAsset })), 'PoolMirage LP trust');
  steps.push(step('lp-trustline', { hash: h3, poolId }));
  const h4 = await submit(trader, (tx) => tx.addOperation(
    StellarSdk.Operation.liquidityPoolDeposit({
      liquidityPoolId: poolId, maxAmountA: '500', maxAmountB: '500',
      minPrice: '0.9', maxPrice: '1.1',
    })), 'PoolMirage seed pool');
  steps.push(step('seed-pool', { hash: h4, poolId }));

  // 3) Swap 10 XLM -> POOL through the pool (path payment, min 9 POOL).
  const h5 = await submit(trader, (tx) => tx.addOperation(
    StellarSdk.Operation.pathPaymentStrictSend({
      sendAsset: StellarSdk.Asset.native(), sendAmount: '10',
      destination: trader.publicKey(), destAsset: issued, destMin: '9', path: [],
    })), 'PoolMirage swap');
  steps.push(step('swap', { hash: h5, poolId }));

  // 4) Read the pool back from Horizon so callers can verify state.
  let pool = null;
  for (let i = 0; i < 5 && !pool; i++) {
    try {
      const poolRes = await fetch(`${HORIZON}/liquidity_pools/${poolId}`);
      if (poolRes.ok) pool = await poolRes.json();
    } catch { /* transient read failure: retry, hashes are already final */ }
    if (!pool) await new Promise((r) => setTimeout(r, 2000));
  }

  return {
    network: 'testnet',
    issuer: issuer.publicKey(),
    trader: trader.publicKey(),
    poolId,
    asset: `${poolAssetCode}:${issuer.publicKey()}`,
    hashes,
    steps,
    poolReserves: pool ? pool.reserves : null,
    explorer: hashes.map((h) => `https://stellar.expert/explorer/testnet/tx/${h}`),
    horizonPool: `${HORIZON}/liquidity_pools/${poolId}`,
  };
}

module.exports = { runTestnetDemo };
