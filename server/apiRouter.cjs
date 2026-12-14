const express = require('express');
const axios = require('axios');
const musicmu = require('../musicmu-scrape.js');

const CACHE_MAX = 150;
const CACHE_TTL_MS = 5 * 60 * 1000;
const responseCache = new Map();

let upstreamCircuitOpenUntil = 0;
let lastUpstreamError = null;

function getCached(key) {
  const entry = responseCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    responseCache.delete(key);
    return null;
  }
  // Refresh LRU order
  responseCache.delete(key);
  responseCache.set(key, entry);
  return entry.value;
}

function setCached(key, value, ttl = CACHE_TTL_MS) {
  if (responseCache.size >= CACHE_MAX) {
    const oldestKey = responseCache.keys().next().value;
    if (oldestKey !== undefined) responseCache.delete(oldestKey);
  }
  responseCache.set(key, { value, expiresAt: Date.now() + ttl });
}

function isNetworkEgressError(errOrMessage) {
  const msg = typeof errOrMessage === 'string'
    ? errOrMessage
    : (errOrMessage && (errOrMessage.code || errOrMessage.message)) || '';
  return /ECONNRESET|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ETIMEDOUT|socket disconnected|timeout/i.test(String(msg));
}

async function runScraperOp(cacheKey, fn) {
  if (cacheKey) {
    const hit = getCached(cacheKey);
    if (hit !== null) {
      return { ok: true, cached: true, data: hit };
    }
  }

  if (Date.now() < upstreamCircuitOpenUntil) {
    return {
      ok: false,
      status: 503,
      code: 'UPSTREAM_CIRCUIT_OPEN',
      error: lastUpstreamError || 'Upstream network temporarily unavailable from server',
    };
  }

  try {
    const res = await fn();
    if (res && res.status === false) {
      if (isNetworkEgressError(res.error)) {
        lastUpstreamError = res.error;
        upstreamCircuitOpenUntil = Date.now() + 45_000;
        return { ok: false, status: 503, code: 'UPSTREAM_UNREACHABLE', error: res.error };
      }
      return { ok: false, status: 502, code: 'SCRAPER_ERROR', error: res.error || 'Upstream error' };
    }

    const payload = res && Object.prototype.hasOwnProperty.call(res, 'result') ? res.result : res;
    if (cacheKey && payload !== undefined && payload !== null) {
      setCached(cacheKey, payload);
    }
    return { ok: true, cached: false, data: payload };
  } catch (err) {
    const errMsg = err && err.message ? err.message : String(err);
    if (isNetworkEgressError(err) || isNetworkEgressError(errMsg)) {
      lastUpstreamError = errMsg;
      upstreamCircuitOpenUntil = Date.now() + 45_000;
      return { ok: false, status: 503, code: 'UPSTREAM_UNREACHABLE', error: errMsg };
    }
    return { ok: false, status: 500, code: 'INTERNAL_ERROR', error: errMsg };
  }
}

function createApiRouter() {
  const router = express.Router();
  router.use(express.json({ limit: '64kb' }));

  router.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      scraperLoaded: typeof musicmu.ythome === 'function',
      circuitOpen: Date.now() < upstreamCircuitOpenUntil,
      lastUpstreamError,
      cacheEntries: responseCache.size,
    });
  });

  router.get('/home', async (req, res) => {
    const p = typeof req.query.p === 'string' && req.query.p.trim() ? req.query.p.trim() : '';
    const key = `home:${p || 'default'}`;
    const out = await runScraperOp(key, () =>
      p
        ? musicmu.apiRequest('ythome', { v: 3, p }, { timeout: 6000 })
        : musicmu.apiRequest('ythome', { v: 3 }, { timeout: 6000 })
    );
    if (!out.ok) return res.status(out.status).json(out);
    res.json({ status: true, cached: out.cached, result: out.data });
  });

  router.get('/trending', async (_req, res) => {
    const out = await runScraperOp('trending', () =>
      musicmu.apiRequest('trending', {}, { timeout: 6000 })
    );
    if (!out.ok) return res.status(out.status).json(out);
    res.json({ status: true, cached: out.cached, result: out.data });
  });

  router.get('/search', async (req, res) => {
    const q = String(req.query.q || '').trim();
    if (!q) return res.status(400).json({ ok: false, error: 'Parameter q wajib diisi' });
    const out = await runScraperOp(`search:${q.toLowerCase()}`, () =>
      musicmu.apiRequest('search', { q }, { timeout: 6000 })
    );
    if (!out.ok) return res.status(out.status).json(out);
    res.json({ status: true, cached: out.cached, result: out.data });
  });

  router.get('/ytsearch', async (req, res) => {
    const q = String(req.query.q || '').trim();
    if (!q) return res.status(400).json({ ok: false, error: 'Parameter q wajib diisi' });
    const out = await runScraperOp(`ytsearch:${q.toLowerCase()}`, () =>
      musicmu.apiRequest('ytsearch', { q }, { timeout: 6000 })
    );
    if (!out.ok) return res.status(out.status).json(out);
    res.json({ status: true, cached: out.cached, result: out.data });
  });

  router.get('/suggest', async (req, res) => {
    const q = String(req.query.q || '').trim();
    if (!q) return res.json({ status: true, result: [] });
    const out = await runScraperOp(`suggest:${q.toLowerCase()}`, () =>
      musicmu.apiRequest('suggest', { q }, { timeout: 4000 })
    );
    if (!out.ok) return res.status(out.status).json(out);
    res.json({ status: true, cached: out.cached, result: out.data });
  });

  router.get('/track', async (req, res) => {
    const id = String(req.query.id || '').trim();
    if (!id) return res.status(400).json({ ok: false, error: 'Parameter id wajib diisi' });
    const out = await runScraperOp(`track:${id}`, () =>
      musicmu.apiRequest('track', { id }, { timeout: 5000 })
    );
    if (!out.ok) return res.status(out.status).json(out);
    res.json({ status: true, cached: out.cached, result: out.data });
  });

  router.get('/radio', async (req, res) => {
    const id = String(req.query.id || '').trim();
    if (!id) return res.status(400).json({ ok: false, error: 'Parameter id wajib diisi' });
    const out = await runScraperOp(`radio:${id}`, () =>
      musicmu.apiRequest('radio', { id }, { timeout: 6000 })
    );
    if (!out.ok) return res.status(out.status).json(out);
    res.json({ status: true, cached: out.cached, result: out.data });
  });

  router.get('/artist', async (req, res) => {
    const b = String(req.query.b || '').trim();
    if (!b) return res.status(400).json({ ok: false, error: 'Parameter b wajib diisi' });
    const out = await runScraperOp(`artist:${b}`, () =>
      musicmu.apiRequest('ytart', { b }, { timeout: 6000 })
    );
    if (!out.ok) return res.status(out.status).json(out);
    res.json({ status: true, cached: out.cached, result: out.data });
  });

  router.get('/playlist', async (req, res) => {
    const b = String(req.query.b || '').trim();
    if (!b) return res.status(400).json({ ok: false, error: 'Parameter b wajib diisi' });
    const out = await runScraperOp(`playlist:${b}`, () =>
      musicmu.apiRequest('ytlist', { b }, { timeout: 6000 })
    );
    if (!out.ok) return res.status(out.status).json(out);
    res.json({ status: true, cached: out.cached, result: out.data });
  });

  router.get('/lyrics', async (req, res) => {
    const title = String(req.query.title || '').trim();
    const artist = String(req.query.artist || '').trim();
    if (!title) return res.status(400).json({ ok: false, error: 'Parameter title wajib diisi' });
    const out = await runScraperOp(`lyrics:${title.toLowerCase()}:${artist.toLowerCase()}`, () =>
      musicmu.apiRequest('lyrics', artist ? { title, artist } : { title }, { timeout: 6000 })
    );
    if (!out.ok) return res.status(out.status).json(out);
    res.json({ status: true, cached: out.cached, result: out.data });
  });

  router.post('/translate', async (req, res) => {
    const text = String((req.body && req.body.text) || '').trim();
    const to = String((req.body && req.body.to) || 'id').trim();
    if (!text) return res.status(400).json({ ok: false, error: 'Body text wajib diisi' });
    const out = await runScraperOp(null, () =>
      musicmu.translate(text, to)
    );
    if (!out.ok) return res.status(out.status).json(out);
    res.json({ status: true, result: out.data });
  });

  router.get('/audio', async (req, res) => {
    const id = String(req.query.id || '').trim();
    if (!id) return res.status(400).json({ ok: false, error: 'Parameter id wajib diisi' });
    const out = await runScraperOp(null, () =>
      musicmu.apiRequest('audio', { id }, { timeout: 8000 })
    );
    if (!out.ok) return res.status(out.status).json(out);
    res.json({ status: true, result: out.data });
  });

  router.get('/stream/:id', async (req, res) => {
    const id = String(req.params.id || '').trim();
    if (!id) return res.status(400).end();
    if (Date.now() < upstreamCircuitOpenUntil) {
      return res.status(503).json({ ok: false, code: 'UPSTREAM_CIRCUIT_OPEN' });
    }
    try {
      const headers = {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Referer: 'https://www.musicmu.my.id/',
        Accept: '*/*',
        'Accept-Encoding': 'identity',
      };
      if (req.headers.range) {
        headers.Range = req.headers.range;
      }
      const upstream = await axios({
        url: 'https://www.musicmu.my.id/api/a',
        method: 'GET',
        params: { op: 'audio', id },
        responseType: 'stream',
        timeout: 30000,
        headers,
        // Never decompress binary audio — forward raw bytes straight through
        decompress: false,
        validateStatus: (s) => s >= 200 && s < 400,
      });

      const contentType = upstream.headers['content-type'] || 'audio/webm';
      if (contentType.includes('application/json')) {
        const chunks = [];
        upstream.data.on('data', (c) => chunks.push(c));
        upstream.data.on('end', () => {
          try {
            const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            const directUrl =
              (parsed && (parsed.url || parsed.audioUrl || parsed.stream || parsed.src)) ||
              (parsed && parsed.result && (parsed.result.url || parsed.result.audioUrl));
            if (directUrl && typeof directUrl === 'string') {
              return res.redirect(302, directUrl);
            }
            res.status(404).json({ ok: false, error: 'Stream URL tidak ditemukan' });
          } catch (err) {
            res.status(502).json({ ok: false, error: 'Respons audio tidak valid' });
          }
        });
        return;
      }

      res.status(upstream.status);
      const passHeaders = ['content-type', 'content-length', 'content-range', 'accept-ranges'];
      for (const h of passHeaders) {
        if (upstream.headers[h]) res.setHeader(h, upstream.headers[h]);
      }
      upstream.data.pipe(res);
      req.on('close', () => {
        if (upstream.data && typeof upstream.data.destroy === 'function') {
          upstream.data.destroy();
        }
      });
    } catch (err) {
      if (isNetworkEgressError(err)) {
        lastUpstreamError = err.message;
        upstreamCircuitOpenUntil = Date.now() + 45_000;
        return res.status(503).end();
      }
      res.status(502).end();
    }
  });

  return router;
}

module.exports = { createApiRouter };
