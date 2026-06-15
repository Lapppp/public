#!/usr/bin/env node
/**
 * Image Tool Server — HTTP transport
 * Runs on localhost. Serves the dashboard static assets and all
 * image-creation / scrape / flow / gallery endpoints.
 *
 * NOTE: All Amazon Ads / PPC functionality has been removed from this server.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const claudeOAuth = require('./claude-oauth');

const PORT = parseInt(process.env.AMAZON_ADS_MCP_PORT || '3456');

// Prevent crash on ANY error — server must stay alive
process.on('unhandledRejection', (err) => {
  console.error('⚠ Unhandled rejection (server stays alive):', err && err.message || err);
  if (err && err.stack) console.error(err.stack);
});
process.on('uncaughtException', (err) => {
  console.error('⚠ Uncaught exception:', err && err.message || err);
  if (err && err.stack) console.error(err.stack);
  // Port conflict = must exit so pm2 can retry cleanly
  if (err && err.code === 'EADDRINUSE') { console.error('🛑 Port in use — exiting so pm2 can retry'); process.exit(1); }
});
// Graceful shutdown for pm2 restart/stop
process.on('SIGTERM', () => { console.log('🛑 SIGTERM received — shutting down gracefully'); process.exit(0); });
process.on('SIGINT', () => { console.log('🛑 SIGINT received — shutting down gracefully'); process.exit(0); });
process.on('SIGHUP', () => { console.log('⚠ SIGHUP received — ignoring'); });

// --- Data directory (gallery + scrape metadata) ---
const DATA_DIR = path.join(path.dirname(__filename), 'ppc-data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

let _flowJobs = {};          // {jobId: {id, status, profile, ...}} — Ultra Image Flow automation queue
let _scrapeJobs = {};        // {jobId: {status, result, error, started_at, finished_at, url}} — async customize scrape jobs (Cloudflare tunnel cuts at ~100s, so long scrapes use polling)
let dashboardSSEClients = new Set(); // SSE connections for live push

// --- SSE notify helper (used by image/flow endpoints to ping the dashboard) ---
function notifyDashboard(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data || {})}\n\n`;
  for (const client of dashboardSSEClients) {
    try { client.write(payload); } catch (e) { dashboardSSEClients.delete(client); }
  }
}


// --- Memory monitoring (log every 2 min, force GC if available) ---
setInterval(() => {
  const mem = process.memoryUsage();
  const heapMB = Math.round(mem.heapUsed / 1024 / 1024);
  const rssMB = Math.round(mem.rss / 1024 / 1024);
  console.log(`  🧠 Memory: heap=${heapMB}MB rss=${rssMB}MB | SSE=${dashboardSSEClients.size}`);
  if (heapMB > 250) {
    console.log('  ⚠ High memory (' + heapMB + 'MB)! Forcing GC...');
    if (global.gc) { global.gc(); console.log('  🧹 Forced GC'); }
  }
}, 2 * 60 * 1000);

const server = http.createServer(async (req, res) => {
  // CORS headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Mcp-Session-Id');
  res.setHeader('Access-Control-Expose-Headers', 'Mcp-Session-Id');
  const CORS_JSON = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' };

  // /inject.js = serve ONLY the inline JS from dashboard HTML (no gzip, no cache)
  if (req.method === 'GET' && req.url.startsWith('/inject.js')) {
    try {
      const dp_inj = path.join(path.dirname(__filename), 'UYENUYENLA_Live_Dashboard_OLD.html');
      const dh_inj = fs.readFileSync(dp_inj, 'utf8');
      const scripts = dh_inj.match(/<script(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/gi) || [];
      let jsCode = '';
      for (const s of scripts) {
        const code = s.replace(/<\/?script[^>]*>/gi, '');
        if (code.length > 1000) jsCode += code + '\n';
      }
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
      res.end(jsCode);
    } catch(e) { res.writeHead(500); res.end('// error: ' + e.message); }
    return;
  }

  // Serve live dashboard
  // /d3 = no-gzip, no-cache version for cache-busting
  if (req.method === 'GET' && (req.url === '/d3' || req.url.startsWith('/d3?'))) {
    try {
      const dp3 = path.join(path.dirname(__filename), 'UYENUYENLA_Live_Dashboard_OLD.html');
      const dh3 = fs.readFileSync(dp3, 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0', 'Pragma': 'no-cache', 'Expires': '0' });
      res.end(dh3);
    } catch (e) { res.writeHead(404); res.end('Not found'); }
    return;
  }
  // Serve dashboard JS (external file — smaller HTML + gzipped JS = faster load, prevents OOM)
  if (req.method === 'GET' && (req.url === '/dashboard.js' || req.url.startsWith('/dashboard.js?'))) {
    try {
      // Serve minified version if available (183KB vs 259KB = 29% less parsing)
      const jsMinPath = path.join(path.dirname(__filename), 'dashboard.min.js');
      const jsPath = fs.existsSync(jsMinPath) ? jsMinPath : path.join(path.dirname(__filename), 'dashboard.js');
      const jsContent = fs.readFileSync(jsPath, 'utf8');
      const acceptEnc = (req.headers['accept-encoding'] || '');
      if (acceptEnc.includes('gzip')) {
        const compressed = zlib.gzipSync(Buffer.from(jsContent, 'utf8'));
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Content-Encoding': 'gzip', 'Cache-Control': 'no-store, no-cache' });
        res.end(compressed);
      } else {
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store, no-cache' });
        res.end(jsContent);
      }
    } catch (e) { res.writeHead(404); res.end('dashboard.js not found'); }
    return;
  }

  if (req.method === 'GET' && (req.url === '/dashboard' || req.url === '/' || req.url.startsWith('/dashboard?') || req.url.startsWith('/?'))) {
    try {
      const dashPath = path.join(path.dirname(__filename), 'dashboard_inner.html');
      const dashHTML = fs.readFileSync(dashPath, 'utf8');
      const acceptEnc = (req.headers['accept-encoding'] || '');
      if (acceptEnc.includes('gzip')) {
        const compressed = zlib.gzipSync(Buffer.from(dashHTML, 'utf8'));
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Encoding': 'gzip', 'Cache-Control': 'no-cache' });
        res.end(compressed);
      } else {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
        res.end(dashHTML);
      }
    } catch (e) {
      res.writeHead(500);
      res.end('Dashboard not found: ' + e.message);
    }
    return;
  }


  // Inner dashboard (loaded inside iframe — immune to extension parsing)
  if (req.method === 'GET' && (req.url === '/dashboard-inner' || req.url.startsWith('/dashboard-inner?'))) {
    try {
      const innerPath = path.join(path.dirname(__filename), 'dashboard_inner.html');
      const innerHTML = fs.readFileSync(innerPath, 'utf8');
      const acceptEnc = (req.headers['accept-encoding'] || '');
      if (acceptEnc.includes('gzip')) {
        const compressed = zlib.gzipSync(Buffer.from(innerHTML, 'utf8'));
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Encoding': 'gzip', 'Cache-Control': 'no-store, no-cache' });
        res.end(compressed);
      } else {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store, no-cache' });
        res.end(innerHTML);
      }
    } catch (e) { res.writeHead(404); res.end('Inner dashboard not found'); }
    return;
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  // Seller groups — server-side persistence for cross-environment sync
  const SELLER_FILE = path.join(DATA_DIR, 'seller_groups.json');
  if (req.method === 'GET' && req.url === '/api/seller_groups') {
    try {
      const data = fs.existsSync(SELLER_FILE) ? JSON.parse(fs.readFileSync(SELLER_FILE, 'utf8')) : { map: {}, groups: [] };
      res.writeHead(200, CORS_JSON);
      res.end(JSON.stringify({ ok: true, ...data }));
    } catch (e) {
      res.writeHead(200, CORS_JSON);
      res.end(JSON.stringify({ ok: true, map: {}, groups: [] }));
    }
    return;
  }
  if (req.method === 'POST' && req.url === '/api/seller_groups') {
    let body = '';
    req.on('data', c => { if (body.length < 5e6) body += c; });
    req.on('end', () => {
      try {
        const { map, groups } = JSON.parse(body);
        fs.writeFileSync(SELLER_FILE, JSON.stringify({ map: map || {}, groups: groups || [], savedAt: new Date().toISOString() }, null, 2));
        res.writeHead(200, CORS_JSON);
        res.end(JSON.stringify({ ok: true }));
      } catch (e) {
        res.writeHead(400, CORS_JSON);
        res.end(JSON.stringify({ ok: false, error: e.message }));
      }
    });
    return;
  }

  const url = new URL(req.url, `http://localhost:${PORT}`);
  // Scrape full listing data (Amazon/Etsy) via Python + Scrapling
  if (req.method === 'GET' && url.pathname === '/api/scrape_listing') {
    const listingUrl = url.searchParams.get('url');
    if (!listingUrl) {
      res.writeHead(400, CORS_JSON);
      res.end(JSON.stringify({ ok: false, error: 'Missing url parameter' }));
      return;
    }
    console.log(`🔍 Scraping listing: ${listingUrl.substring(0, 80)}...`);
    const { spawn } = require('child_process');
    const scriptPath = path.join(path.dirname(__filename), 'scrape_listing.py');
    const py = spawn('python', [scriptPath, listingUrl], {
      timeout: 90000,
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' }
    });
    let stdout = '', stderr = '';
    py.stdout.on('data', d => { stdout += d.toString('utf8'); });
    py.stderr.on('data', d => { stderr += d.toString('utf8'); });
    py.on('close', code => {
      try {
        const result = JSON.parse(stdout);
        console.log(`  ✓ Scraped: ${(result.title || '').substring(0, 60)} | imgs=${(result.images || []).length} | a+=${(result.aplus_images || []).length}`);
        res.writeHead(200, CORS_JSON);
        res.end(JSON.stringify(result));
      } catch (e) {
        console.error('  ✗ Scrape failed:', stderr.substring(0, 200) || e.message);
        res.writeHead(200, CORS_JSON);
        res.end(JSON.stringify({ ok: false, error: stderr.substring(0, 500) || 'Parse error: ' + e.message }));
      }
    });
    py.on('error', e => {
      res.writeHead(500, CORS_JSON);
      res.end(JSON.stringify({ ok: false, error: 'Failed to run scraper: ' + e.message }));
    });
    return;
  }

  // Scrape supplier / manufacturer product page (AliExpress, Alibaba, 1688, Printify, custom factory)
  // Goal: extract product specs (dimensions, material, weight, technical details) — NOT marketing/reviews
  if (req.method === 'GET' && url.pathname === '/api/scrape_supplier') {
    const supplierUrl = url.searchParams.get('url');
    if (!supplierUrl) {
      res.writeHead(400, CORS_JSON);
      res.end(JSON.stringify({ ok: false, error: 'Missing url parameter' }));
      return;
    }
    console.log(`🏭 Scraping supplier: ${supplierUrl.substring(0, 80)}...`);
    const { spawn } = require('child_process');
    const scriptPath = path.join(path.dirname(__filename), 'scrape_listing.py');
    const py = spawn('python', [scriptPath, supplierUrl, '--mode=supplier'], {
      timeout: 120000,
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' }
    });
    let stdout = '', stderr = '';
    py.stdout.on('data', d => { stdout += d.toString('utf8'); });
    py.stderr.on('data', d => { stderr += d.toString('utf8'); });
    py.on('close', code => {
      try {
        const result = JSON.parse(stdout);
        console.log(`  ✓ Supplier scraped: ${(result.title || '').substring(0, 60)} | specs=${(result.specs || []).length}`);
        res.writeHead(200, CORS_JSON);
        res.end(JSON.stringify(result));
      } catch (e) {
        console.error('  ✗ Supplier scrape failed:', stderr.substring(0, 200) || e.message);
        res.writeHead(200, CORS_JSON);
        res.end(JSON.stringify({ ok: false, error: stderr.substring(0, 500) || 'Parse error: ' + e.message }));
      }
    });
    py.on('error', e => {
      res.writeHead(500, CORS_JSON);
      res.end(JSON.stringify({ ok: false, error: 'Failed to run scraper: ' + e.message }));
    });
    return;
  }

  // Scrape Amazon customization options (Customize Now panel)
  if (req.method === 'GET' && url.pathname === '/api/scrape_customize') {
    const listingUrl = url.searchParams.get('url');
    const debug = url.searchParams.get('debug') === '1';
    if (!listingUrl) {
      res.writeHead(400, CORS_JSON);
      res.end(JSON.stringify({ ok: false, error: 'Missing url parameter' }));
      return;
    }
    console.log(`🎨 Scraping customize${debug ? ' (DEBUG)' : ''}: ${listingUrl.substring(0, 80)}...`);
    const { spawn } = require('child_process');
    const scriptPath = path.join(path.dirname(__filename), 'scrape_listing.py');
    const args = [scriptPath, listingUrl, '--mode=customize'];
    if (debug) args.push('--debug');
    const startedAt = Date.now();
    // No spawn timeout — scraper runs as long as it needs (Number of Kids with 50+
    // option clicks + per-option preview capture can legitimately take 2-3 min).
    // NOTE: if accessed via Cloudflare tunnel, CF still cuts the HTTP response at
    // ~100s, but the local process keeps running and the result is logged here.
    const py = spawn('python', args, {
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' }
    });
    let stdout = '', stderr = '';
    py.stdout.on('data', d => { stdout += d.toString('utf8'); });
    py.stderr.on('data', d => { stderr += d.toString('utf8'); });
    py.on('close', (code, signal) => {
      const elapsedMs = Date.now() - startedAt;
      const elapsedS = (elapsedMs / 1000).toFixed(1);
      try {
        if (!stdout || !stdout.trim()) {
          const reason = signal
            ? `Scraper was killed after ${elapsedS}s (signal=${signal}).`
            : `Scraper exited with no output after ${elapsedS}s (exit code ${code}).`;
          throw new Error(reason);
        }
        const result = JSON.parse(stdout);
        const n = (result.sections || []).length;
        console.log(`  ✓ Customize: ${(result.title || '').substring(0, 60)} | sections=${n} | opened=${!!result.customize_opened} | ${elapsedS}s`);
        res.writeHead(200, CORS_JSON);
        res.end(JSON.stringify(result));
      } catch (e) {
        const errMsg = stderr.substring(0, 500) || e.message;
        console.error(`  ✗ Customize scrape failed (${elapsedS}s):`, errMsg.substring(0, 300));
        res.writeHead(200, CORS_JSON);
        res.end(JSON.stringify({ ok: false, error: errMsg, elapsed_s: parseFloat(elapsedS) }));
      }
    });
    py.on('error', e => {
      res.writeHead(500, CORS_JSON);
      res.end(JSON.stringify({ ok: false, error: 'Failed to run scraper: ' + e.message }));
    });
    return;
  }

  // POST /api/scrape_customize_start — async job variant. Returns jobId
  // immediately so callers behind Cloudflare tunnel (cuts at ~100s) can poll
  // /api/scrape_customize_jobs/:id without timing out. Listings with many
  // nested options (Skin + Eyes + Hair grids + Beard + Glasses across two
  // genders) can take 5+ minutes legitimately.
  if (req.method === 'POST' && url.pathname === '/api/scrape_customize_start') {
    const listingUrl = url.searchParams.get('url');
    const debug = url.searchParams.get('debug') === '1';
    if (!listingUrl) {
      res.writeHead(400, CORS_JSON);
      res.end(JSON.stringify({ ok: false, error: 'Missing url parameter' }));
      return;
    }
    const jobId = crypto.randomBytes(6).toString('hex');
    const startedAt = Date.now();
    _scrapeJobs[jobId] = {
      id: jobId, status: 'running',
      started_at: startedAt, finished_at: 0,
      url: listingUrl, result: null, error: null,
    };
    console.log(`🎨 [job ${jobId}] Scraping customize${debug ? ' (DEBUG)' : ''}: ${listingUrl.substring(0, 80)}...`);
    const { spawn } = require('child_process');
    const scriptPath = path.join(path.dirname(__filename), 'scrape_listing.py');
    const args = [scriptPath, listingUrl, '--mode=customize'];
    if (debug) args.push('--debug');
    const py = spawn('python', args, {
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' }
    });
    let stdout = '', stderr = '';
    py.stdout.on('data', d => { stdout += d.toString('utf8'); });
    py.stderr.on('data', d => { stderr += d.toString('utf8'); });
    py.on('close', (code, signal) => {
      const job = _scrapeJobs[jobId];
      if (!job) return;
      job.finished_at = Date.now();
      const elapsedS = ((job.finished_at - job.started_at) / 1000).toFixed(1);
      try {
        if (!stdout || !stdout.trim()) {
          throw new Error(signal
            ? `Scraper killed after ${elapsedS}s (signal=${signal}).`
            : `Scraper exited with no output after ${elapsedS}s (exit ${code}).`);
        }
        job.result = JSON.parse(stdout);
        job.status = 'done';
        const n = (job.result.sections || []).length;
        console.log(`  ✓ [job ${jobId}] sections=${n} opened=${!!job.result.customize_opened} ${elapsedS}s`);
      } catch (e) {
        job.status = 'error';
        job.error = stderr.substring(0, 500) || e.message;
        console.error(`  ✗ [job ${jobId}] failed (${elapsedS}s):`, (job.error || '').substring(0, 200));
      }
    });
    py.on('error', e => {
      const job = _scrapeJobs[jobId];
      if (!job) return;
      job.status = 'error';
      job.error = 'spawn failed: ' + e.message;
      job.finished_at = Date.now();
    });
    res.writeHead(200, CORS_JSON);
    res.end(JSON.stringify({ ok: true, job_id: jobId }));
    return;
  }

  // GET /api/scrape_customize_jobs/:id — poll status. Client should poll every
  // ~3s until status != 'running', then read `result` (or `error`).
  if (req.method === 'GET' && url.pathname.startsWith('/api/scrape_customize_jobs/')) {
    const jobId = url.pathname.substring('/api/scrape_customize_jobs/'.length);
    const job = _scrapeJobs[jobId];
    if (!job) {
      res.writeHead(404, CORS_JSON);
      res.end(JSON.stringify({ ok: false, error: 'job not found' }));
      return;
    }
    const now = Date.now();
    res.writeHead(200, CORS_JSON);
    res.end(JSON.stringify({
      ok: true,
      job_id: job.id,
      status: job.status,
      elapsed_s: ((job.finished_at || now) - job.started_at) / 1000,
      result: job.status === 'done' ? job.result : null,
      error: job.error,
    }));
    // Auto-cleanup completed jobs older than 10min so the in-memory map
    // doesn't grow unbounded across long server uptimes.
    if (job.status !== 'running' && job.finished_at && (now - job.finished_at) > 600000) {
      delete _scrapeJobs[jobId];
    }
    return;
  }

  // ═══════════════════════════════════════════════════════════════════════
  // ULTRA IMAGE — Flow automation (multi-profile pool)
  // ═══════════════════════════════════════════════════════════════════════

  // GET /api/flow/profiles — list pool status
  if (req.method === 'GET' && url.pathname === '/api/flow/profiles') {
    const { spawn } = require('child_process');
    const py = spawn('python', [
      path.join(path.dirname(__filename), 'flow_profile_manager.py'), 'list'
    ], { env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
    let stdout = '', stderr = '';
    py.stdout.on('data', d => { stdout += d.toString('utf8'); });
    py.stderr.on('data', d => { stderr += d.toString('utf8'); });
    py.on('close', (code) => {
      try {
        const result = JSON.parse(stdout);
        res.writeHead(200, CORS_JSON);
        res.end(JSON.stringify(result));
      } catch (e) {
        res.writeHead(200, CORS_JSON);
        res.end(JSON.stringify({ ok: false, error: stderr.substring(0, 300) || e.message }));
      }
    });
    return;
  }

  // POST /api/flow/jobs — enqueue + spawn worker
  if (req.method === 'POST' && url.pathname === '/api/flow/jobs') {
    let body = '';
    req.on('data', chunk => { body += chunk.toString('utf8'); });
    req.on('end', () => {
      let payload;
      try { payload = JSON.parse(body || '{}'); } catch (e) {
        res.writeHead(400, CORS_JSON);
        res.end(JSON.stringify({ ok: false, error: 'Invalid JSON' }));
        return;
      }
      const { products, listings, prompt } = payload;
      if (!Array.isArray(products) || !products.length || !Array.isArray(listings) || !listings.length) {
        res.writeHead(400, CORS_JSON);
        res.end(JSON.stringify({ ok: false, error: 'Missing products[] or listings[] arrays' }));
        return;
      }
      // Prepare job directory
      const crypto = require('crypto');
      const fs = require('fs');
      const jobId = crypto.randomBytes(6).toString('hex');
      const baseDir = path.join(path.dirname(__filename), 'flow_jobs', jobId);
      try {
        fs.mkdirSync(baseDir, { recursive: true });
        fs.mkdirSync(path.join(baseDir, 'products'), { recursive: true });
        fs.mkdirSync(path.join(baseDir, 'listings'), { recursive: true });
      }
      catch (e) {
        res.writeHead(500, CORS_JSON);
        res.end(JSON.stringify({ ok: false, error: 'mkdir failed: ' + e.message }));
        return;
      }
      // Decode + save base64 dataURLs as PNG files
      const decodeDataUrl = (dataUrl) => {
        const m = (dataUrl || '').match(/^data:([^;]+);base64,(.+)$/);
        if (!m) return null;
        const mime = m[1];
        const ext = mime === 'image/jpeg' ? 'jpg' : mime === 'image/webp' ? 'webp' : 'png';
        return { mime, ext, buf: Buffer.from(m[2], 'base64') };
      };
      const productMeta = [];
      const listingMeta = [];
      try {
        // Prefix filenames so Flow's picker can distinguish product vs listing
        // (when both have same numeric index + same extension they'd collide).
        products.forEach((it, idx) => {
          const dec = decodeDataUrl(it.data || it);
          if (!dec) throw new Error('product[' + idx + '] not a valid base64 dataURL');
          const fname = 'product_' + String(idx + 1).padStart(3, '0') + '.' + dec.ext;
          fs.writeFileSync(path.join(baseDir, 'products', fname), dec.buf);
          productMeta.push({ index: idx, name: (it.name || fname), file: 'products/' + fname, basename: fname });
        });
        listings.forEach((it, idx) => {
          const dec = decodeDataUrl(it.data || it);
          if (!dec) throw new Error('listing[' + idx + '] not a valid base64 dataURL');
          const fname = 'listing_' + String(idx + 1).padStart(3, '0') + '.' + dec.ext;
          fs.writeFileSync(path.join(baseDir, 'listings', fname), dec.buf);
          listingMeta.push({ index: idx, name: (it.name || fname), file: 'listings/' + fname, basename: fname });
        });
        fs.writeFileSync(path.join(baseDir, 'prompt.txt'),
          prompt || 'Thay sản phẩm ở ảnh 1 vào sản phẩm ở ảnh 2', 'utf8');
        fs.writeFileSync(path.join(baseDir, 'job.json'), JSON.stringify({
          id: jobId,
          products: productMeta,
          listings: listingMeta,
          prompt: prompt || 'Thay sản phẩm ở ảnh 1 vào sản phẩm ở ảnh 2',
          pair_count: productMeta.length * listingMeta.length,
          enqueued_at: Date.now(),
          status: 'queued',
        }, null, 2), 'utf8');
      } catch (e) {
        res.writeHead(400, CORS_JSON);
        res.end(JSON.stringify({ ok: false, error: 'write inputs failed: ' + e.message }));
        return;
      }
      // Spawn worker (do NOT block response — it runs in background, client polls /api/flow/jobs/:id)
      const { spawn } = require('child_process');
      const worker = spawn('python', [
        path.join(path.dirname(__filename), 'flow_automation.py'), jobId, baseDir
      ], {
        env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
        detached: false,
      });
      _flowJobs[jobId] = {
        id: jobId,
        pid: worker.pid,
        status: 'running',
        product_count: productMeta.length,
        listing_count: listingMeta.length,
        pair_count: productMeta.length * listingMeta.length,
        current_pair: 0,
        base_dir: baseDir,
        started_at: Date.now(),
      };
      // Capture stdout NDJSON events for live status
      let stdoutBuf = '';
      worker.stdout.on('data', d => {
        stdoutBuf += d.toString('utf8');
        const lines = stdoutBuf.split('\n');
        stdoutBuf = lines.pop() || '';
        lines.forEach(line => {
          if (!line.trim()) return;
          try {
            const ev = JSON.parse(line);
            const job = _flowJobs[jobId];
            if (!job) return;
            if (ev.status) job.status = ev.status;
            if (ev.step) job.step = ev.step;
            if (ev.profile) job.profile = ev.profile;
            if (ev.error) job.error = ev.error;
            if (typeof ev.current_pair === 'number') job.current_pair = ev.current_pair;
          } catch (_) { /* ignore non-JSON lines */ }
        });
      });
      let stderrBuf = '';
      worker.stderr.on('data', d => { stderrBuf += d.toString('utf8'); });
      worker.on('close', (code) => {
        const job = _flowJobs[jobId];
        if (!job) return;
        // Read result.json (worker writes it)
        try {
          const rp = path.join(baseDir, 'result.json');
          if (fs.existsSync(rp)) {
            const r = JSON.parse(fs.readFileSync(rp, 'utf8'));
            if (r.status) job.status = r.status;
            if (r.error) job.error = r.error;
            if (r.profile) job.profile = r.profile;
            if (r.screenshots) job.screenshots = r.screenshots;
            if (r.note) job.note = r.note;
          }
        } catch (_) { /* ignore */ }
        if (job.status === 'running') job.status = code === 0 ? 'done' : 'error';
        if (!job.error && code !== 0 && stderrBuf) job.error = stderrBuf.substring(0, 400);
        job.finished_at = Date.now();
        console.log(`  [Flow] job ${jobId} → ${job.status} (profile=${job.profile||'?'}, ${((job.finished_at-job.started_at)/1000).toFixed(1)}s)`);
      });
      worker.on('error', e => {
        const job = _flowJobs[jobId];
        if (job) { job.status = 'error'; job.error = 'spawn failed: ' + e.message; }
      });
      console.log(`  [Flow] enqueued ${jobId} (${productMeta.length} products × ${listingMeta.length} listings = ${productMeta.length * listingMeta.length} pairs)`);
      res.writeHead(200, CORS_JSON);
      res.end(JSON.stringify({ ok: true, job_id: jobId }));
    });
    return;
  }

  // GET /api/flow/jobs/:id — status
  if (req.method === 'GET' && url.pathname.startsWith('/api/flow/jobs/')) {
    const jobId = url.pathname.substring('/api/flow/jobs/'.length);
    const job = _flowJobs[jobId];
    if (!job) {
      res.writeHead(404, CORS_JSON);
      res.end(JSON.stringify({ ok: false, error: 'job not found' }));
      return;
    }
    res.writeHead(200, CORS_JSON);
    res.end(JSON.stringify({
      ok: true,
      job_id: job.id,
      status: job.status,
      step: job.step,
      profile: job.profile,
      error: job.error,
      note: job.note,
      screenshots: job.screenshots,
      product_count: job.product_count,
      listing_count: job.listing_count,
      pair_count: job.pair_count,
      current_pair: job.current_pair,
      started_at: job.started_at,
      finished_at: job.finished_at,
    }));
    return;
  }

  // Proxy-download external image (for B3 Generate from competitor)
  if (req.method === 'GET' && url.pathname === '/api/proxy_image') {
    const imgUrl = url.searchParams.get('url');
    if (!imgUrl) {
      res.writeHead(400, CORS_JSON);
      res.end(JSON.stringify({ ok: false, error: 'Missing url parameter' }));
      return;
    }
    // === Max-resolution rewrite ===
    // Amazon's image CDN serves the same image at many sizes via inline tokens like
    //   ._SX300_   ._AC_SL1500_   ._SY450_QL70_   ._SS120_FMpng_   ._UR1500,1000_AC_   etc.
    // Stripping the token block returns the ORIGINAL upload (often 2000-3000px on long edge).
    // Affected hosts: m.media-amazon.com, images-na.ssl-images-amazon.com, gestalt-seller-images, aplus-media-library-service.
    function _maxResImage(u) {
      try {
        if (!u) return u;
        const isAmz = /(?:media-amazon\.com|ssl-images-amazon\.com|aplus-media)/.test(u);
        if (!isAmz) return u;
        // Strip the modifier block (one or more tokens joined by _) between hash and extension.
        // Token chars: letters (both cases — "FMpng"), digits, commas (UR1500,1000), underscores (nested _AC_SL1500_).
        // Examples:
        //   /I/71abc._AC_SX300_.jpg                → /I/71abc.jpg
        //   /I/71abc._AC_SL1500_QL70_.jpg          → /I/71abc.jpg
        //   /I/71abc._SY450_.png                   → /I/71abc.png
        //   /S/.../xyz._UR1500,1000_AC_.jpg        → /S/.../xyz.jpg
        //   /S/gestalt-seller.../hash._SS120_FMpng_.jpg → /S/gestalt-seller.../hash.jpg
        return u.replace(/\.(_[A-Za-z0-9,_]+_)\.(jpg|jpeg|png|webp)(\?.*)?$/i, '.$2$3');
      } catch (e) { return u; }
    }
    const fetchUrl = _maxResImage(imgUrl);
    const usedUpgrade = (fetchUrl !== imgUrl);
    (async () => {
      // Try max-res first, fall back to original if 404/403
      async function tryFetch(u) {
        const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0' } });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const mime = r.headers.get('content-type') || 'image/jpeg';
        const buf = Buffer.from(await r.arrayBuffer());
        return { mime, buf };
      }
      try {
        let got;
        try {
          got = await tryFetch(fetchUrl);
        } catch (eMax) {
          if (usedUpgrade) {
            // Max-res variant might not exist for this image — fall back to original
            got = await tryFetch(imgUrl);
          } else {
            throw eMax;
          }
        }
        const dataUrl = 'data:' + got.mime + ';base64,' + got.buf.toString('base64');
        res.writeHead(200, CORS_JSON);
        res.end(JSON.stringify({ ok: true, dataUrl, upgraded: usedUpgrade, sizeBytes: got.buf.length }));
      } catch (e) {
        res.writeHead(200, CORS_JSON);
        res.end(JSON.stringify({ ok: false, error: e.message }));
      }
    })();
    return;
  }

  // Proxy POST → BytePlus ARK Seedream image gen (bypasses CORS — browser can't call ARK directly)
  if (req.method === 'POST' && url.pathname === '/api/seedream_proxy') {
    const auth = req.headers['authorization'] || '';
    if (!auth.toLowerCase().startsWith('bearer ')) {
      res.writeHead(401, CORS_JSON);
      res.end(JSON.stringify({ error: { message: 'Missing Bearer token in Authorization header' } }));
      return;
    }
    let chunks = [];
    let total = 0;
    const MAX_BYTES = 5e7; // 50MB — plenty for prompt + base64 reference images
    let overflow = false;
    req.on('data', c => { total += c.length; if (total > MAX_BYTES) { overflow = true; return; } chunks.push(c); });
    req.on('end', async () => {
      if (overflow) {
        res.writeHead(413, CORS_JSON);
        res.end(JSON.stringify({ error: { message: 'Payload too large' } }));
        return;
      }
      try {
        const body = Buffer.concat(chunks).toString('utf8');
        const r = await fetch('https://ark.ap-southeast.bytepluses.com/api/v3/images/generations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': auth },
          body
        });
        const text = await r.text();
        const ct = r.headers.get('content-type') || 'application/json';
        res.writeHead(r.status, { ...CORS_JSON, 'Content-Type': ct });
        res.end(text);
      } catch (e) {
        res.writeHead(502, CORS_JSON);
        res.end(JSON.stringify({ error: { message: 'Proxy upstream error: ' + (e && e.message || e) } }));
      }
    });
    return;
  }

  // Proxy → v98store (OpenAI-compatible) image gen / edits / models (bypasses CORS — browser can't be sure v98store sends CORS headers)
  // Client picks the upstream path via ?path=images/generations | images/edits | models. Raw body + Content-Type are relayed as-is (works for JSON and multipart).
  if (url.pathname === '/api/v98_proxy' && (req.method === 'POST' || req.method === 'GET')) {
    const auth = req.headers['authorization'] || '';
    if (!auth.toLowerCase().startsWith('bearer ')) {
      res.writeHead(401, CORS_JSON);
      res.end(JSON.stringify({ error: { message: 'Missing Bearer token in Authorization header' } }));
      return;
    }
    const rawPath = (url.searchParams.get('path') || 'images/generations');
    const ALLOWED = ['images/generations', 'images/edits', 'chat/completions', 'models'];
    if (ALLOWED.indexOf(rawPath) === -1) {
      res.writeHead(400, CORS_JSON);
      res.end(JSON.stringify({ error: { message: 'Unsupported v98 path: ' + rawPath } }));
      return;
    }
    const upstream = 'https://v98store.com/v1/' + rawPath;
    const forward = async (bodyBuf) => {
      try {
        const headers = { 'Authorization': auth };
        if (req.method === 'POST') headers['Content-Type'] = req.headers['content-type'] || 'application/json';
        const r = await fetch(upstream, {
          method: req.method,
          headers,
          body: req.method === 'POST' ? bodyBuf : undefined
        });
        const text = await r.text();
        const ct = r.headers.get('content-type') || 'application/json';
        res.writeHead(r.status, { ...CORS_JSON, 'Content-Type': ct });
        res.end(text);
      } catch (e) {
        res.writeHead(502, CORS_JSON);
        res.end(JSON.stringify({ error: { message: 'Proxy upstream error: ' + (e && e.message || e) } }));
      }
    };
    if (req.method === 'GET') { forward(null); return; }
    let chunks = [];
    let total = 0;
    const MAX_BYTES = 5e7; // 50MB — prompt + base64 reference images
    let overflow = false;
    req.on('data', c => { total += c.length; if (total > MAX_BYTES) { overflow = true; return; } chunks.push(c); });
    req.on('end', () => {
      if (overflow) {
        res.writeHead(413, CORS_JSON);
        res.end(JSON.stringify({ error: { message: 'Payload too large' } }));
        return;
      }
      forward(Buffer.concat(chunks));
    });
    return;
  }

  // Gallery: save a run (listing + A+ images) to disk
  if (req.method === 'POST' && url.pathname === '/api/gallery/save') {
    const MAX_SAVE_BYTES = 5e8; // 500 MB — enough for many 2K PNG images
    let chunks = [];
    let total = 0;
    let overflow = false;
    req.on('data', c => {
      total += c.length;
      if (total > MAX_SAVE_BYTES) { overflow = true; return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (overflow) {
        res.writeHead(413, CORS_JSON);
        res.end(JSON.stringify({ ok: false, error: 'Payload too large (>500MB). Try fewer/smaller images.' }));
        return;
      }
      try {
        const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        const runId = String(payload.runId || 'run_' + Date.now()).replace(/[^a-zA-Z0-9_-]/g, '');
        const galleryDir = path.join(path.dirname(__filename), 'ppc-data', 'gallery');
        if (!fs.existsSync(galleryDir)) fs.mkdirSync(galleryDir, { recursive: true });
        const runDir = path.join(galleryDir, runId);
        if (!fs.existsSync(runDir)) fs.mkdirSync(runDir, { recursive: true });

        const meta = {
          runId: runId,
          timestamp: payload.timestamp || new Date().toISOString(),
          productTitle: String(payload.productTitle || 'Untitled').substring(0, 200),
          productType: payload.productType === 'fba' ? 'fba' : 'pod'
        };

        const writeB64 = (filename, dataUrl) => {
          if (!dataUrl || typeof dataUrl !== 'string') return false;
          const m = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
          if (!m) return false;
          fs.writeFileSync(path.join(runDir, filename), Buffer.from(m[2], 'base64'));
          return true;
        };

        let count = 0;
        const listing = (payload.images && payload.images.listing) || {};
        for (const key of Object.keys(listing)) {
          if (writeB64('listing_' + key.replace(/[^a-zA-Z0-9_-]/g, '') + '.png', listing[key])) count++;
        }
        const desk = (payload.images && payload.images.aplus_desk) || [];
        const mob = (payload.images && payload.images.aplus_mob) || [];
        for (let i = 0; i < 5; i++) {
          if (desk[i] && writeB64('aplus_desk_' + i + '.png', desk[i])) count++;
          if (mob[i] && writeB64('aplus_mob_' + i + '.png', mob[i])) count++;
        }

        fs.writeFileSync(path.join(runDir, 'metadata.json'), JSON.stringify(meta, null, 2));
        console.log(`📸 Saved gallery run ${runId}: ${count} images, "${meta.productTitle.substring(0, 40)}"`);
        res.writeHead(200, CORS_JSON);
        res.end(JSON.stringify({ ok: true, runId, count }));
      } catch (e) {
        res.writeHead(400, CORS_JSON);
        res.end(JSON.stringify({ ok: false, error: e.message }));
      }
    });
    return;
  }

  // Gallery: list all saved runs (metadata only)
  if (req.method === 'GET' && url.pathname === '/api/gallery/list') {
    try {
      const galleryDir = path.join(path.dirname(__filename), 'ppc-data', 'gallery');
      if (!fs.existsSync(galleryDir)) {
        res.writeHead(200, CORS_JSON);
        res.end(JSON.stringify({ ok: true, runs: [] }));
        return;
      }
      const runs = [];
      for (const entry of fs.readdirSync(galleryDir)) {
        const metaPath = path.join(galleryDir, entry, 'metadata.json');
        if (!fs.existsSync(metaPath)) continue;
        try {
          const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
          runs.push(meta);
        } catch (e) { /* skip bad */ }
      }
      runs.sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
      res.writeHead(200, CORS_JSON);
      res.end(JSON.stringify({ ok: true, runs }));
    } catch (e) {
      res.writeHead(500, CORS_JSON);
      res.end(JSON.stringify({ ok: false, error: e.message }));
    }
    return;
  }

  // Gallery: get a single run with all images as dataURLs
  if (req.method === 'GET' && url.pathname === '/api/gallery/run') {
    try {
      const runId = String(url.searchParams.get('id') || '').replace(/[^a-zA-Z0-9_-]/g, '');
      if (!runId) { res.writeHead(400, CORS_JSON); res.end(JSON.stringify({ ok: false, error: 'Missing id' })); return; }
      const runDir = path.join(path.dirname(__filename), 'ppc-data', 'gallery', runId);
      const metaPath = path.join(runDir, 'metadata.json');
      if (!fs.existsSync(metaPath)) { res.writeHead(404, CORS_JSON); res.end(JSON.stringify({ ok: false, error: 'Run not found' })); return; }
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      const listing = {};
      const aplus_desk = new Array(5).fill(null);
      const aplus_mob = new Array(5).fill(null);
      for (const file of fs.readdirSync(runDir)) {
        if (!file.endsWith('.png')) continue;
        const filePath = path.join(runDir, file);
        const b64 = fs.readFileSync(filePath).toString('base64');
        const dataUrl = 'data:image/png;base64,' + b64;
        if (file.startsWith('listing_')) {
          const key = file.replace(/^listing_/, '').replace(/\.png$/, '');
          listing[key] = dataUrl;
        } else if (file.startsWith('aplus_desk_')) {
          const idx = parseInt(file.replace(/^aplus_desk_/, '').replace(/\.png$/, ''), 10);
          if (idx >= 0 && idx < 5) aplus_desk[idx] = dataUrl;
        } else if (file.startsWith('aplus_mob_')) {
          const idx = parseInt(file.replace(/^aplus_mob_/, '').replace(/\.png$/, ''), 10);
          if (idx >= 0 && idx < 5) aplus_mob[idx] = dataUrl;
        }
      }
      res.writeHead(200, CORS_JSON);
      res.end(JSON.stringify({ ok: true, ...meta, images: { listing, aplus_desk, aplus_mob } }));
    } catch (e) {
      res.writeHead(500, CORS_JSON);
      res.end(JSON.stringify({ ok: false, error: e.message }));
    }
    return;
  }

  // Gallery: delete a run
  if (req.method === 'DELETE' && url.pathname === '/api/gallery/run') {
    try {
      const runId = String(url.searchParams.get('id') || '').replace(/[^a-zA-Z0-9_-]/g, '');
      if (!runId) { res.writeHead(400, CORS_JSON); res.end(JSON.stringify({ ok: false, error: 'Missing id' })); return; }
      const runDir = path.join(path.dirname(__filename), 'ppc-data', 'gallery', runId);
      if (fs.existsSync(runDir)) fs.rmSync(runDir, { recursive: true, force: true });
      console.log(`🗑  Deleted gallery run ${runId}`);
      res.writeHead(200, CORS_JSON);
      res.end(JSON.stringify({ ok: true }));
    } catch (e) {
      res.writeHead(500, CORS_JSON);
      res.end(JSON.stringify({ ok: false, error: e.message }));
    }
    return;
  }

  // --- SSE endpoint for dashboard live updates (max 5 connections) ---
  if (req.method === 'GET' && url.pathname === '/api/sse') {
    // Limit SSE connections — evict oldest if over limit
    const MAX_SSE = 5;
    if (dashboardSSEClients.size >= MAX_SSE) {
      const oldest = dashboardSSEClients.values().next().value;
      try { oldest.end(); } catch(e) {}
      dashboardSSEClients.delete(oldest);
      console.log('  ⚠ SSE: evicted oldest connection (limit ' + MAX_SSE + ')');
    }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*'
    });
    res.write('event: connected\ndata: {"status":"ok","clients":' + (dashboardSSEClients.size + 1) + '}\n\n');
    dashboardSSEClients.add(res);
    req.on('close', () => dashboardSSEClients.delete(res));
    // Keep alive every 30s
    const ka = setInterval(() => {
      try { res.write('event: ping\ndata: {}\n\n'); } catch(e) { clearInterval(ka); dashboardSSEClients.delete(res); }
    }, 30000);
    req.on('close', () => clearInterval(ka));
    return;
  }

  // --- Force notify endpoint: trigger SSE events to all dashboards ---
  if (req.method === 'GET' && url.pathname === '/api/force_reload') {
    notifyDashboard('data_updated', { reason: 'force_reload', time: new Date().toISOString() });
    res.writeHead(200, CORS_JSON);
    res.end(JSON.stringify({ ok: true, clients: dashboardSSEClients.size }));
    return;
  }

  // Claude AI proxy — dùng OAuth token từ OpenClaw, dashboard không cần nhập key
  if (req.method === 'POST' && url.pathname === '/api/claude') {
    let body = '';
    req.on('data', c => { if (body.length < 5e6) body += c; });
    req.on('end', async () => {
      try {
        const headers = await claudeOAuth.getClaudeHeaders();
        const upstream = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers,
          body,
        });
        const data = await upstream.text();
        res.writeHead(upstream.status, { 'Content-Type': 'application/json' });
        res.end(data);
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { type: 'claude_oauth_error', message: e.message } }));
      }
    });
    return;
  }

  // Health check
  if (url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', server: 'image-tool-server', version: '0.4.0' }));
    return;
  }

  // Root path → redirect to dashboard
  if (req.url === '/' || req.url === '') {
    res.writeHead(302, { 'Location': '/dashboard' });
    res.end();
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found', url: req.url, available_endpoints: ['GET /health', 'GET /dashboard', 'GET /dashboard.js', 'GET /api/scrape_listing', 'POST /api/flow/jobs', 'POST /api/claude'] }));
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Image Tool Server v0.4.0 (HTTP)`);
  console.log(`  Health: http://127.0.0.1:${PORT}/health`);
  console.log(`  Dashboard: http://127.0.0.1:${PORT}/dashboard`);
  console.log(`  📂 Data folder: ${DATA_DIR}`);
});
