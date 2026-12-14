'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { analyzePool, listPools, FEATURED } = require('./src/horizon');
const { decide } = require('./src/agent');
const { simulateSwap } = require('./src/score');
const { runTestnetDemo } = require('./src/testnet');

const PORT = process.env.PORT || 4173;
const PUBLIC = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
let demoRunning = false;

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 1e5) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(data || '{}')); } catch { resolve({}); } });
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  try {
    if (url.pathname === '/api/featured') return json(res, 200, { featured: FEATURED });
    if (url.pathname === '/api/pools') {
      const network = url.searchParams.get('network') === 'testnet' ? 'testnet' : 'mainnet';
      return json(res, 200, { pools: await listPools(network, url.searchParams.get('q') || '') });
    }
    if (url.pathname === '/api/analyze') {
      const network = url.searchParams.get('network') === 'testnet' ? 'testnet' : 'mainnet';
      const id = (url.searchParams.get('id') || '').trim();
      if (!/^[0-9a-f]{64}$/i.test(id)) return json(res, 400, { error: 'Pool id must be 64 hex characters.' });
      return json(res, 200, await analyzePool(network, id));
    }
    if (url.pathname === '/api/decide' && req.method === 'POST') {
      const b = await readBody(req);
      const network = b.network === 'testnet' ? 'testnet' : 'mainnet';
      if (!/^[0-9a-f]{64}$/i.test(b.id || '')) return json(res, 400, { error: 'Invalid pool id.' });
      const amountIn = Number(b.amountIn);
      if (!(amountIn > 0)) return json(res, 400, { error: 'amountIn must be positive.' });
      const analysis = await analyzePool(network, b.id);
      return json(res, 200, { analysis, decision: decide(analysis, { amountIn, maxImpactPct: Number(b.maxImpactPct) || 1 }) });
    }
    if (url.pathname === '/api/simulate') {
      const s = simulateSwap(Number(url.searchParams.get('reserveIn')), Number(url.searchParams.get('reserveOut')),
        Number(url.searchParams.get('amountIn')), Number(url.searchParams.get('feeBp')) || 30);
      return json(res, 200, s);
    }
    if (url.pathname === '/api/testnet/demo' && req.method === 'POST') {
      const b = await readBody(req);
      // Hard approval gate: the UI checkbox must be ticked by a human.
      if (b.approved !== true) return json(res, 403, { error: 'Explicit approval required: tick the approval box first.' });
      if (demoRunning) return json(res, 409, { error: 'A testnet demo is already running.' });
      demoRunning = true;
      try { return json(res, 200, await runTestnetDemo()); }
      finally { demoRunning = false; }
    }
    // Static files
    const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    const full = path.join(PUBLIC, path.normalize(file));
    if (!full.startsWith(PUBLIC) || !fs.existsSync(full)) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'content-type': MIME[path.extname(full)] || 'application/octet-stream' });
    return res.end(fs.readFileSync(full));
  } catch (err) {
    return json(res, 502, { error: String(err.message || err) });
  }
});

if (require.main === module) {
  server.listen(PORT, () => console.log(`PoolMirage running at http://localhost:${PORT}`));
}
module.exports = server;
