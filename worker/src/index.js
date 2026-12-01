// Cloudflare Worker: the price proxy for the GitHub Pages site.
// Same two endpoints as server.js (/api/quotes, /api/history), plus CORS so only your site can call it.
// Deploy: see worker/README.md

const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', Accept: 'application/json,text/plain,*/*', 'Accept-Language': 'en-US,en;q=0.9' };
// Sites allowed to call this API. Override with the ALLOWED_ORIGINS variable (comma-separated) in the Worker settings.
const DEFAULT_ORIGINS = ['https://mr-developer-354.github.io', 'http://localhost:3000', 'http://127.0.0.1:3000'];
const SYM = /^[\w^.=-]{1,20}$/;
const cache = new Map(); // best effort: lives as long as this Worker instance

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
    } catch (e) { err = new Error(e.name === 'TimeoutError' ? 'Yahoo timed out after 8s' : e.message); }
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

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = env && env.ALLOWED_ORIGINS ? env.ALLOWED_ORIGINS.split(',').map(s => s.trim()) : DEFAULT_ORIGINS;
    const cors = { Vary: 'Origin' };
    if (allowed.includes(origin)) cors['Access-Control-Allow-Origin'] = origin;
    const send = (code, body) => new Response(JSON.stringify(body), { status: code, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

    if (request.method === 'OPTIONS')
      return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Allow-Headers': '*', 'Access-Control-Max-Age': '600' } });
    if (request.method !== 'GET') return send(405, { error: 'method not allowed' });

    const u = new URL(request.url);
    try {
      if (u.pathname === '/api/quotes') {
        const syms = (u.searchParams.get('symbols') || '').split(',').filter(s => SYM.test(s)).slice(0, 20), out = {}, errs = [];
        for (let i = 0; i < syms.length; i += 4)
          await Promise.all(syms.slice(i, i + 4).map(async s => { try { out[s] = await quote(s); } catch (e) { out[s] = null; errs.push(s + ': ' + e.message); } }));
        if (!Object.values(out).some(Boolean)) return send(502, { error: errs[0] || 'No data returned from Yahoo Finance', details: errs.slice(0, 5) });
        return send(200, out);
      }
      if (u.pathname === '/api/history') {
        const s = u.searchParams.get('symbol') || '', iv = u.searchParams.get('interval'), rg = u.searchParams.get('range');
        if (!SYM.test(s) || !/^(1m|5m|15m|60m|1d)$/.test(iv) || !/^(5d|1mo|3mo|1y)$/.test(rg)) return send(400, { error: 'bad params' });
        return send(200, { candles: await history(s, iv, rg) });
      }
      return send(404, { error: 'not found' });
    } catch (e) {
      return send(502, { error: e.message });
    }
  }
};
