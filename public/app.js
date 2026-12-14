'use strict';
const $ = (id) => document.getElementById(id);
const fmt = (n) => n >= 1000 ? n.toLocaleString('en-US', { maximumFractionDigits: 0 }) : Number(n).toPrecision(4);
let current = null;

async function api(path, opts) {
  const r = await fetch(path, opts);
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || r.status);
  return data;
}
function setStatus(t) { $('status').textContent = t; }

async function loadFeatured() {
  const { featured } = await api('/api/featured');
  $('featured').innerHTML = featured.map((f) =>
    `<button class="ghost" data-net="${f.network}" data-id="${f.id}">${f.label}</button>`).join('');
  document.querySelectorAll('#featured button').forEach((b) => b.onclick = () => {
    $('network').value = b.dataset.net; $('poolId').value = b.dataset.id; analyze();
  });
}

async function analyze() {
  const id = $('poolId').value.trim(), network = $('network').value;
  setStatus('Reading pool + trades from Horizon…');
  try {
    current = await api(`/api/analyze?network=${network}&id=${encodeURIComponent(id)}`);
    render(current); setStatus('');
  } catch (e) { setStatus('Error: ' + e.message); }
}

function render(a) {
  $('report').classList.remove('hidden'); $('agentCard').classList.remove('hidden');
  const s = $('scoreNum'); s.textContent = a.score; s.className = 'score ' + a.verdict.tone;
  $('verdict').textContent = `${a.verdict.label} — Mirage Score ${a.score}/100`;
  $('pairLine').textContent = `${a.assetA.label} / ${a.assetB.label} · ${a.network} · pool ${a.id.slice(0, 12)}…`;
  $('advice').textContent = a.verdict.advice;
  $('factors').innerHTML = a.factors.map((f) => `
    <div class="factor"><b>${f.label}</b> <span class="muted">(weight ${f.weight}, risk ${f.risk.toFixed(0)}/100)</span>
    <div class="bar"><div class="fill" style="width:${f.risk}%"></div></div><small>${f.detail}</small></div>`).join('');
  document.querySelector('#ladder tbody').innerHTML = a.ladder.map((r) =>
    `<tr><td>${r.pctOfReserve}%</td><td>${fmt(r.amountIn)} ${a.assetA.label}</td><td>${fmt(r.amountOut)} ${a.assetB.label}</td><td>${r.priceImpactPct.toFixed(2)}%</td></tr>`).join('');
  $('metaLine').innerHTML =
    `Reserves ${fmt(a.assetA.reserve)} ${a.assetA.label} / ${fmt(a.assetB.reserve)} ${a.assetB.label} · ` +
    `spot ${fmt(a.spotPrice)} ${a.assetB.label}/${a.assetA.label} · ${a.totalTrustlines} LP holders · ` +
    `24h: ${a.trades24h} trades, ${fmt(a.volume24hA)} ${a.assetA.label} · ` +
    (a.orderBook ? `order-book spread ${a.orderBook.spreadPct.toFixed(2)}% · ` : '') +
    `max trade at 1% impact: ${fmt(a.maxSafe.at1PctImpact)} ${a.assetA.label} · ` +
    `<a href="${a.source}" target="_blank" rel="noopener">Horizon source</a> · analyzed ${a.analyzedAt}`;
}

async function browse() {
  setStatus('Scanning recent pools…');
  const { pools } = await api(`/api/pools?network=${$('network').value}&q=${encodeURIComponent($('search').value)}`);
  $('poolList').innerHTML = pools.slice(0, 25).map((p) =>
    `<div class="poolRow" data-id="${p.id}"><span><b>${p.pair}</b> <span class="mono">${p.id.slice(0, 10)}…</span></span><span class="muted">${p.totalTrustlines} LP · ${p.lastModified.slice(0, 10)}</span></div>`).join('')
    || '<p class="muted">No pools matched in the latest page. Paste a pool id instead.</p>';
  document.querySelectorAll('.poolRow').forEach((r) => r.onclick = () => { $('poolId').value = r.dataset.id; analyze(); });
  setStatus('');
}

async function decide() {
  const out = $('decision'); out.innerHTML = '<p class="muted">Agent is reasoning…</p>';
  try {
    const { decision } = await api('/api/decide', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ network: $('network').value, id: $('poolId').value.trim(),
        amountIn: Number($('amountIn').value), maxImpactPct: Number($('maxImpact').value) }) });
    out.innerHTML = `<div class="decision ${decision.action}"><b>${decision.action}</b> — ${decision.headline}
      <ol>${decision.steps.map((s) => `<li>${s}</li>`).join('')}</ol></div>`;
  } catch (e) { out.innerHTML = '<p>Error: ' + e.message + '</p>'; }
}

async function runDemo() {
  const out = $('demoOut'); out.innerHTML = '<p class="muted">Running on testnet (Friendbot → issue → seed pool → swap)…</p>';
  $('demoBtn').disabled = true;
  try {
    const d = await api('/api/testnet/demo', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ approved: $('approve').checked }) });
    out.innerHTML = `<p>✅ Pool <span class="mono">${d.poolId}</span> created and swapped through on testnet.</p>
      <p class="muted">Trader ${d.trader}<br>Asset ${d.asset}<br>Reserves now: ${JSON.stringify(d.poolReserves)}</p>
      <ol>${d.steps.filter((s) => s.hash).map((s) =>
        `<li>${s.name}: <a href="https://stellar.expert/explorer/testnet/tx/${s.hash}" target="_blank" rel="noopener" class="mono">${s.hash}</a></li>`).join('')}</ol>
      <p><button class="ghost" id="analyzeDemo">Analyze this testnet pool</button></p>`;
    $('analyzeDemo').onclick = () => { $('network').value = 'testnet'; $('poolId').value = d.poolId; analyze(); };
  } catch (e) { out.innerHTML = '<p>Error: ' + e.message + '</p>'; }
  $('demoBtn').disabled = !$('approve').checked;
}

$('analyzeBtn').onclick = analyze;
$('searchBtn').onclick = browse;
$('decideBtn').onclick = decide;
$('demoBtn').onclick = runDemo;
$('approve').onchange = () => { $('demoBtn').disabled = !$('approve').checked; };
loadFeatured();
