'use strict';
const { mirageScore, simulateSwap, maxSafeTrade } = require('./score');

const NETWORKS = {
  mainnet: 'https://horizon.stellar.org',
  testnet: 'https://horizon-testnet.stellar.org',
};
// Well-known mainnet pools judges can open immediately (verified live on
// Horizon 2026-12-14). Any other pool id can be pasted into the UI / CLI.
const FEATURED = [
  { network: 'mainnet', id: 'a468d41d8e9b8f3c7209651608b74b7db7ac9952dcae0cdf24871d1d9c7b0088', label: 'XLM / USDC (mainnet)' },
  { network: 'mainnet', id: '328306d8d623aa358415f29fca051afbbe8f0c591c28bbcb78e80907deffb2a7', label: 'EURC / USDC (mainnet)' },
];

async function getJson(url) {
  let last;
  for (let i = 0; i < 4; i++) {
    try {
      const res = await fetch(url, { headers: { accept: 'application/json' } });
      if (!res.ok) throw new Error(`Horizon ${res.status} for ${url}`);
      return await res.json();
    } catch (e) { last = e; await new Promise((r) => setTimeout(r, 1500 * (i + 1))); }
  }
  throw last;
}
const assetLabel = (a) => (a === 'native' ? 'XLM' : a.split(':')[0]);
const assetParts = (a) => a === 'native'
  ? { code: 'XLM', issuer: null, type: 'native' }
  : { code: a.split(':')[0], issuer: a.split(':')[1], type: 'credit' };

async function fetchPool(network, id) {
  const base = NETWORKS[network] || NETWORKS.mainnet;
  return getJson(`${base}/liquidity_pools/${encodeURIComponent(id)}`);
}

/**
 * Pool trades newest-first, paginating until they cover the last 7 days
 * (or a hard cap, so a hyperactive pool cannot stall the analysis).
 * Returns { records, capped } — capped means volume is a lower bound.
 */
async function fetchTrades(network, id, { maxRecords = 400, now = Date.now() } = {}) {
  const base = NETWORKS[network] || NETWORKS.mainnet;
  const cutoff = now - 7 * 24 * 3600 * 1000;
  let url = `${base}/liquidity_pools/${encodeURIComponent(id)}/trades?limit=200&order=desc`;
  const records = [];
  while (url && records.length < maxRecords) {
    const data = await getJson(url);
    const page = data._embedded.records;
    if (!page.length) break;
    records.push(...page);
    if (Date.parse(page[page.length - 1].ledger_close_time) < cutoff) break;
    url = data._links.next ? data._links.next.href : null;
  }
  const capped = records.length >= maxRecords &&
    Date.parse(records[records.length - 1].ledger_close_time) >= cutoff;
  return { records, capped };
}

/** Best bid/ask from the classic order book, to compare pool vs book spread. */
async function fetchOrderBookSpread(network, assetA, assetB) {
  const base = NETWORKS[network] || NETWORKS.mainnet;
  const q = (prefix, a) => a === 'native'
    ? `${prefix}_asset_type=native`
    : `${prefix}_asset_type=${a.split(':')[0].length <= 4 ? 'credit_alphanum4' : 'credit_alphanum12'}&${prefix}_asset_code=${a.split(':')[0]}&${prefix}_asset_issuer=${a.split(':')[1]}`;
  try {
    const book = await getJson(`${base}/order_book?${q('selling', assetA)}&${q('buying', assetB)}&limit=1`);
    const ask = book.asks[0] ? parseFloat(book.asks[0].price) : null; // B per A sellers ask
    const bid = book.bids[0] ? parseFloat(book.bids[0].price) : null;
    if (!ask || !bid) return null;
    return { bestAsk: ask, bestBid: bid, spreadPct: ((ask - bid) / ((ask + bid) / 2)) * 100 };
  } catch { return null; }
}

/** Full auditable analysis of one pool. */
async function analyzePool(network, id, now = Date.now()) {
  const [pool, { records: trades, capped }] = await Promise.all([
    fetchPool(network, id), fetchTrades(network, id, { now })]);
  const [rA, rB] = pool.reserves;
  const reserveA = parseFloat(rA.amount), reserveB = parseFloat(rB.amount);
  const day = 24 * 3600 * 1000;
  let volume24hA = 0, trades24h = 0, trades7d = 0, volume7dA = 0;
  for (const t of trades) {
    const age = now - Date.parse(t.ledger_close_time);
    // Trade amounts are denominated in base/counter assets; count the leg
    // that matches reserve A so turnover is reserve-A-denominated.
    const baseIsA = (t.base_asset_type === 'native' && rA.asset === 'native') ||
      (t.base_asset_code && rA.asset.startsWith(t.base_asset_code + ':'));
    const amountA = parseFloat(baseIsA ? t.base_amount : t.counter_amount);
    if (age <= day) { trades24h++; volume24hA += amountA; }
    if (age <= 7 * day) { trades7d++; volume7dA += amountA; }
  }
  const sampleCapped = capped;
  // If the sample hit the cap before covering the window, extrapolate the
  // observed rate instead of under-counting a busy pool (labelled in UI).
  let volumeEstimated = false;
  if (capped && trades.length > 1) {
    const spanH = Math.max(0.01, (now - Date.parse(trades[trades.length - 1].ledger_close_time)) / 3600000);
    if (spanH < 24) { const k = 24 / spanH; volume24hA *= k; trades24h = Math.round(trades24h * k); volumeEstimated = true; }
    if (spanH < 24 * 7) { trades7d = Math.round(trades7d * (24 * 7 / spanH)); volume7dA *= (24 * 7 / spanH); }
  }
  const ageHours = Math.max(0, (now - Date.parse(pool.last_modified_time)) / 3600000);
  const scored = mirageScore({
    reserveA, reserveB, feeBp: pool.fee_bp,
    totalTrustlines: parseInt(pool.total_trustlines, 10) || 0,
    volume24hA, trades24h, trades7d, ageHours, sampleCapped,
  });
  const ladder = [0.001, 0.01, 0.05, 0.10].map((frac) => {
    const amountIn = reserveA * frac;
    const s = simulateSwap(reserveA, reserveB, amountIn, pool.fee_bp);
    return { pctOfReserve: frac * 100, amountIn, amountOut: s.amountOut, priceImpactPct: s.priceImpactPct };
  });
  const book = await fetchOrderBookSpread(network, rA.asset, rB.asset);
  return {
    network, id: pool.id, feeBp: pool.fee_bp,
    assetA: { ...assetParts(rA.asset), label: assetLabel(rA.asset), reserve: reserveA },
    assetB: { ...assetParts(rB.asset), label: assetLabel(rB.asset), reserve: reserveB },
    totalShares: parseFloat(pool.total_shares),
    totalTrustlines: parseInt(pool.total_trustlines, 10) || 0,
    lastModified: pool.last_modified_time, ageHours,
    spotPrice: reserveA > 0 ? reserveB / reserveA : 0,
    volume24hA, volume7dA, trades24h, trades7d, sampleCapped, volumeEstimated,
    tradesSampled: trades.length,
    orderBook: book,
    ladder,
    maxSafe: {
      at1PctImpact: maxSafeTrade(reserveA, reserveB, pool.fee_bp, 1),
      at2PctImpact: maxSafeTrade(reserveA, reserveB, pool.fee_bp, 2),
    },
    ...scored,
    analyzedAt: new Date(now).toISOString(),
    source: `${NETWORKS[network] || NETWORKS.mainnet}/liquidity_pools/${pool.id}`,
  };
}

/** Scan a page of pools and return lightweight rows for browsing/search. */
async function listPools(network, search = '', limit = 200) {
  const base = NETWORKS[network] || NETWORKS.mainnet;
  const data = await getJson(`${base}/liquidity_pools?limit=${Math.min(limit, 200)}&order=desc`);
  let rows = data._embedded.records.map((p) => ({
    id: p.id,
    pair: p.reserves.map((r) => assetLabel(r.asset)).join(' / '),
    reserves: p.reserves.map((r) => parseFloat(r.amount)),
    totalTrustlines: parseInt(p.total_trustlines, 10) || 0,
    lastModified: p.last_modified_time,
  }));
  if (search) rows = rows.filter((r) => r.pair.toLowerCase().includes(search.toLowerCase()) || r.id.startsWith(search.toLowerCase()));
  return rows;
}

module.exports = { NETWORKS, FEATURED, analyzePool, listPools, fetchPool, fetchTrades };
