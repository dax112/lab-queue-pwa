import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');
const distDir = path.join(repoRoot, 'dist');

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = process.env.LABFLOW_DATA_DIR
  ? path.resolve(process.env.LABFLOW_DATA_DIR)
  : path.join(repoRoot, 'server', 'data');
const STORE_PATH = path.join(DATA_DIR, 'labflow-sync-store.json');
const MAX_BODY_BYTES = 2 * 1024 * 1024; // 2 MB

const ORDER_STATUS_RANK = {
  COLLECTED: 1,
  COMPLETE: 2,
  READY: 3,
  DELIVERED: 4
};

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

function loadStore() {
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && parsed.labs && typeof parsed.labs === 'object') {
        return parsed;
      }
    }
  } catch (err) {
    console.error('[LabFlow Sync] Failed to load existing store, starting fresh:', err.message);
  }
  return { labs: {} };
}

function saveStore(store) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

function ensureLab(store, labId) {
  const key = (labId || 'default').trim() || 'default';
  if (!store.labs[key]) {
    store.labs[key] = {
      orders: {},
      order_tests: {},
      tests_catalog: {}
    };
  }
  return store.labs[key];
}

const store = loadStore();

/** @type {Map<string, Set<http.ServerResponse>>} */
const sseSubscribers = new Map();

function broadcastSse(labId, eventName, payload) {
  const subs = sseSubscribers.get(labId);
  if (!subs || subs.size === 0) return;
  const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of subs) {
    try {
      res.write(frame);
    } catch {
      subs.delete(res);
    }
  }
}

function setApiCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function sendJson(res, statusCode, data, withCors = true) {
  if (withCors) setApiCorsHeaders(res);
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let totalBytes = 0;
    const chunks = [];

    req.on('data', (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Payload too large (max 2 MB)'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(Object.assign(new Error('Invalid JSON body'), { statusCode: 400 }));
      }
    });

    req.on('error', (err) => reject(err));
  });
}

function mergeOrder(lab, incoming) {
  const existing = lab.orders[incoming.id];
  if (!existing) {
    const stored = { ...incoming, synced: true };
    lab.orders[incoming.id] = stored;
    return stored;
  }

  const existingRank = ORDER_STATUS_RANK[existing.status] || 0;
  const incomingRank = ORDER_STATUS_RANK[incoming.status] || 0;
  const keepExistingStatus = existingRank > incomingRank;

  const merged = {
    ...incoming,
    status: keepExistingStatus ? existing.status : incoming.status,
    ready_at: incoming.ready_at ?? existing.ready_at ?? null,
    delivered_at: incoming.delivered_at ?? existing.delivered_at ?? null,
    synced: true
  };
  lab.orders[incoming.id] = merged;
  return merged;
}

function mergeOrderTest(lab, incoming) {
  const existing = lab.order_tests[incoming.id];
  if (existing && existing.status === 'DONE' && incoming.status === 'PENDING') {
    return existing;
  }
  const merged = { ...incoming };
  lab.order_tests[incoming.id] = merged;
  return merged;
}

function checkWaitAllCompletion(lab, orderId) {
  const parentOrder = lab.orders[orderId];
  if (!parentOrder || parentOrder.status !== 'COLLECTED') return null;

  const siblings = Object.values(lab.order_tests).filter((t) => t.order_id === orderId);
  if (siblings.length > 0 && siblings.every((t) => t.status === 'DONE')) {
    const updatedOrder = {
      ...parentOrder,
      status: 'COMPLETE',
      synced: true
    };
    lab.orders[orderId] = updatedOrder;
    return updatedOrder;
  }
  return null;
}

function serveStaticFile(reqPath, res) {
  if (!fs.existsSync(distDir)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('dist/ not built yet. Run "npm run build" first, or use /api/sync/* endpoints.');
    return;
  }

  let cleanPath = decodeURIComponent(reqPath.split('?')[0]);
  if (cleanPath === '/') cleanPath = '/index.html';

  const candidate = path.resolve(distDir, `.${cleanPath}`);
  const isInsideDist =
    candidate === distDir || candidate.startsWith(`${distDir}${path.sep}`);

  if (!isInsideDist) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  let targetFile = candidate;
  if (!fs.existsSync(targetFile) || fs.statSync(targetFile).isDirectory()) {
    targetFile = path.join(distDir, 'index.html');
  }

  const ext = path.extname(targetFile).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const headers = { 'Content-Type': contentType };

  if (path.basename(targetFile) === 'sw.js' || path.basename(targetFile).startsWith('workbox-')) {
    headers['Cache-Control'] = 'no-cache, no-store, must-revalidate';
  } else if (cleanPath.startsWith('/assets/')) {
    headers['Cache-Control'] = 'public, max-age=31536000, immutable';
  } else {
    headers['Cache-Control'] = 'no-cache';
  }

  res.writeHead(200, headers);
  fs.createReadStream(targetFile).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  if (pathname.startsWith('/api/sync/')) {
    setApiCorsHeaders(res);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (pathname === '/api/sync/health' && req.method === 'GET') {
      sendJson(res, 200, {
        ok: true,
        service: 'labflow-local-sync',
        time: new Date().toISOString()
      });
      return;
    }

    if (pathname === '/api/sync/pull' && req.method === 'GET') {
      const labId = (url.searchParams.get('labId') || 'default').trim() || 'default';
      const workDate = (url.searchParams.get('workDate') || '').trim();
      const lab = ensureLab(store, labId);

      const allOrders = Object.values(lab.orders);
      const orders = workDate
        ? allOrders.filter((o) => o.work_date === workDate)
        : allOrders;
      orders.sort((a, b) => (a.lab_number || 0) - (b.lab_number || 0));

      const orderIdSet = new Set(orders.map((o) => o.id));
      const allOrderTests = Object.values(lab.order_tests);
      const orderTests = workDate
        ? allOrderTests.filter((t) => orderIdSet.has(t.order_id))
        : allOrderTests;

      const testsCatalog = Object.values(lab.tests_catalog);

      sendJson(res, 200, {
        orders,
        order_tests: orderTests,
        tests_catalog: testsCatalog
      });
      return;
    }

    if (pathname === '/api/sync/push' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const labId = (String(body.labId || 'default')).trim() || 'default';
        const entity = body.entity;
        const record = body.record;

        if (!record || typeof record !== 'object' || !record.id) {
          sendJson(res, 400, { ok: false, error: 'Missing entity record or id' });
          return;
        }

        const lab = ensureLab(store, labId);
        let mergedRecord = record;
        let completedOrder = null;

        if (entity === 'order') {
          mergedRecord = mergeOrder(lab, record);
          completedOrder = checkWaitAllCompletion(lab, mergedRecord.id);
          if (completedOrder) {
            mergedRecord = completedOrder;
          }
        } else if (entity === 'order_test') {
          mergedRecord = mergeOrderTest(lab, record);
          if (mergedRecord.status === 'DONE') {
            completedOrder = checkWaitAllCompletion(lab, mergedRecord.order_id);
          }
        } else if (entity === 'catalog') {
          lab.tests_catalog[record.id] = { ...record };
          mergedRecord = lab.tests_catalog[record.id];
        } else {
          sendJson(res, 400, { ok: false, error: `Unknown entity: ${String(entity)}` });
          return;
        }

        saveStore(store);

        broadcastSse(labId, 'upsert', {
          entity,
          record: mergedRecord,
          ...(completedOrder ? { completedOrder } : {})
        });

        sendJson(res, 200, {
          ok: true,
          record: mergedRecord,
          ...(completedOrder ? { completedOrder } : {})
        });
      } catch (err) {
        sendJson(res, err.statusCode || 500, {
          ok: false,
          error: err.message || 'Push failed'
        });
      }
      return;
    }

    if (pathname === '/api/sync/events' && req.method === 'GET') {
      const labId = (url.searchParams.get('labId') || 'default').trim() || 'default';
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'Access-Control-Allow-Origin': '*'
      });

      res.write(`event: ready\ndata: ${JSON.stringify({ ok: true, labId })}\n\n`);

      if (!sseSubscribers.has(labId)) {
        sseSubscribers.set(labId, new Set());
      }
      const subs = sseSubscribers.get(labId);
      subs.add(res);

      const keepAlive = setInterval(() => {
        try {
          res.write(': keep-alive\n\n');
        } catch {
          clearInterval(keepAlive);
          subs.delete(res);
        }
      }, 20000);

      req.on('close', () => {
        clearInterval(keepAlive);
        subs.delete(res);
      });
      return;
    }

    sendJson(res, 404, { ok: false, error: 'Unknown sync endpoint' });
    return;
  }

  serveStaticFile(pathname, res);
});

server.listen(PORT, HOST, () => {
  console.log('\n[LabFlow] Local Wi-Fi Hotspot Sync Relay & PWA Server running:');
  console.log(`  Local:   http://127.0.0.1:${PORT}`);
  const nets = os.networkInterfaces();
  for (const entries of Object.values(nets)) {
    if (!entries) continue;
    for (const net of entries) {
      if (net.family === 'IPv4' && !net.internal) {
        console.log(`  LAN/WiFi: http://${net.address}:${PORT}`);
      }
    }
  }
  console.log(`  Data:    ${STORE_PATH}`);
  console.log(`  Static:  ${fs.existsSync(distDir) ? distDir : 'dist/ not built yet'}\n`);
});
