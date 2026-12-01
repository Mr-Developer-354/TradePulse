// Zero-dependency server: serves the app and proxies Yahoo Finance (browsers can't call it directly: CORS).
// Needs Node 18+. Run: npm start  ->  http://localhost:3000
const http = require('http'), fs = require('fs'), path = require('path');
const PORT = process.env.PORT || 3000, HOST = process.env.HOST || '127.0.0.1', ROOT = __dirname;
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', Accept: 'application/json,text/plain,*/*', 'Accept-Language': 'en-US,en;q=0.9' };
const lastLog = {};
const logErr = (k, m) => { if (lastLog[k] !== m) { lastLog[k] = m; console.log('[' + new Date().toLocaleTimeString() + '] ' + k + ': ' + m); } };
const cache = new Map();

async function chart(sym, interval, range, ttl) {
  const key = sym + '|' + interval + '|' + range, hit = cache.get(key);
  if (hit && Date.now() - hit.t < ttl) return hit.v;
  let err;
  for (const host of ['query1', 'query2']) {
    try {
      const url = `https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=${interval}&range=${range}&includePrePost=false`;
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error('Yahoo HTTP ' + r.status + (r.status === 429 ? ' (rate limited, will back off)' : ''));
      const j = await r.json(), res = j.chart && j.chart.result && j.chart.result[0];
      if (!res) throw new Error((j.chart && j.chart.error && j.chart.error.description) || 'no data');
      cache.set(key, { t: Date.now(), v: res });
      return res;
    } catch (e) { err = new Error(e.cause && e.cause.code ? e.message + ' (' + e.cause.code + ')' : e.name === 'TimeoutError' ? 'Yahoo timed out after 8s' : e.message); }
  }
  throw err;
}
async function quote(sym) {
  const m = (await chart(sym, '1m', '1d', 5000)).meta, now = Date.now() / 1000;
  const p = m.currentTradingPeriod && m.currentTradingPeriod.regular;
  return {
    price: m.regularMarketPrice, vol: m.regularMarketVolume || 0, prev: m.previousClose || m.chartPreviousClose, time: m.regularMarketTime,
    open: !!p && now >= p.start && now <= p.end && now - m.regularMarketTime < 1800
  };
}
async function history(sym, interval, range) {
  const r = await chart(sym, interval, range, 30000), q = r.indicators.quote[0], out = [];
  (r.timestamp || []).forEach((t, i) => {
    if (q.open[i] == null || q.close[i] == null) return;
    out.push({ time: t, open: q.open[i], high: q.high[i], low: q.low[i], close: q.close[i], volume: q.volume[i] || 0 });
  });
  return out;
}
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const send = (res, code, body, type = 'application/json') => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(Buffer.isBuffer(body) || typeof body === 'string' ? body : JSON.stringify(body)); };

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  try {
    if (u.pathname === '/api/quotes') {
      const syms = (u.searchParams.get('symbols') || '').split(',').filter(s => /^[\w^.=-]{1,20}$/.test(s)).slice(0, 20), out = {};
      const errs = [];
      for (let i = 0; i < syms.length; i += 4)
        await Promise.all(syms.slice(i, i + 4).map(async s => { try { out[s] = await quote(s); } catch (e) { out[s] = null; errs.push(s + ': ' + e.message); logErr(s, e.message); } }));
      if (!Object.values(out).some(Boolean)) return send(res, 502, { error: errs[0] || 'No data returned from Yahoo Finance', details: errs.slice(0, 5) });
      return send(res, 200, out);
    }
    if (u.pathname === '/api/history') {
      const s = u.searchParams.get('symbol') || '', iv = u.searchParams.get('interval'), rg = u.searchParams.get('range');
      if (!/^[\w^.=-]{1,20}$/.test(s) || !/^(1m|5m|15m|60m|1d)$/.test(iv) || !/^(5d|1mo|3mo|1y)$/.test(rg)) return send(res, 400, { error: 'bad params' });
      return send(res, 200, { candles: await history(s, iv, rg) });
    }
    const file = path.normalize(path.join(ROOT, u.pathname === '/' ? 'index.html' : u.pathname));
    if (!file.startsWith(ROOT + path.sep) || /server\.js|package\.json/.test(file)) return send(res, 404, 'Not found', 'text/plain');
    fs.readFile(file, (e, buf) => e ? send(res, 404, 'Not found', 'text/plain') : send(res, 200, buf, MIME[path.extname(file)] || 'application/octet-stream'));
  } catch (e) { logErr('server', e.message); send(res, 502, { error: e.message }); }
}).listen(PORT, HOST, () => console.log(`TradePulse on http://${HOST}:${PORT}`));
