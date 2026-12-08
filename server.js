// Little Cup Coffee — take-away ordering server.
// Zero dependencies: run with `node server.js` (Node 18+).
//
// Environment variables:
//   PORT            port to listen on (default 3000)
//   ADMIN_PASSWORD  password for the owner dashboard at /admin (REQUIRED in production)
//   DATA_DIR        where orders are stored (default ./data)

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3000;
const ADMIN_USER = 'owner';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'changeme';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const PUBLIC_DIR = path.join(__dirname, 'public');
const MENU_FILE = path.join(__dirname, 'menu.json');
const ORDERS_FILE = path.join(DATA_DIR, 'orders.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');

const STATUSES = ['new', 'preparing', 'ready', 'collected', 'cancelled'];

if (ADMIN_PASSWORD === 'changeme') {
  console.warn('⚠  ADMIN_PASSWORD is not set — using "changeme". Set it before going live!');
}

// ---------- storage ----------
fs.mkdirSync(DATA_DIR, { recursive: true });

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJson(file, data) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file); // atomic replace
}

let menu = readJson(MENU_FILE, null);
if (!menu) throw new Error('menu.json is missing or invalid');
// Reload the menu when the file is edited, so you don't need to restart.
fs.watchFile(MENU_FILE, { interval: 2000 }, () => {
  const m = readJson(MENU_FILE, null);
  if (m) { menu = m; console.log('menu.json reloaded'); }
  else console.error('menu.json has an error — keeping the previous menu');
});

let orders = readJson(ORDERS_FILE, []);
let settings = Object.assign({ acceptingOrders: true, soldOut: [] }, readJson(SETTINGS_FILE, {}));
const saveOrders = () => writeJson(ORDERS_FILE, orders);
const saveSettings = () => writeJson(SETTINGS_FILE, settings);

// ---------- helpers ----------
const round2 = (n) => Math.round(n * 100) / 100;
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function findItem(id) {
  for (const c of menu.categories) for (const i of c.items) if (i.id === id) return i;
  return null;
}

function send(res, status, body, headers = {}) {
  const isObj = typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(status, {
    'Content-Type': isObj ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(isObj ? JSON.stringify(body) : body);
}

function readBody(req, limit = 50_000) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('Body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch { reject(new Error('Invalid JSON')); }
    });
    req.on('error', reject);
  });
}

function isAdmin(req) {
  const h = req.headers.authorization || '';
  if (!h.startsWith('Basic ')) return false;
  const [user, ...rest] = Buffer.from(h.slice(6), 'base64').toString().split(':');
  const pass = rest.join(':');
  const a = crypto.createHash('sha256').update(`${user}:${pass}`).digest();
  const b = crypto.createHash('sha256').update(`${ADMIN_USER}:${ADMIN_PASSWORD}`).digest();
  return crypto.timingSafeEqual(a, b);
}
function requireAdmin(req, res) {
  if (isAdmin(req)) return true;
  send(res, 401, 'Login required', { 'WWW-Authenticate': 'Basic realm="Coffee shop owner", charset="UTF-8"' });
  return false;
}

// Simple per-IP rate limit for placing orders: 8 orders / 10 minutes.
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < 10 * 60_000);
  list.push(now); hits.set(ip, list);
  return list.length > 8;
}

// Order numbers restart at 1 each day so they're easy to call out.
function nextOrderNumber() {
  const today = new Date().toDateString();
  const todays = orders.filter((o) => new Date(o.createdAt).toDateString() === today);
  return todays.reduce((m, o) => Math.max(m, o.number), 0) + 1;
}

// Validate an order and compute prices on the server (never trust client prices).
function buildOrder(body) {
  const name = str(body.name, 60);
  const phone = str(body.phone, 30);
  const pickup = str(body.pickup, 40) || 'ASAP';
  const notes = str(body.notes, 300);
  if (!name) throw new Error('Please enter your name.');
  if (!/^[0-9+()\-.\s]{6,30}$/.test(phone)) throw new Error('Please enter a valid phone number.');
  if (!Array.isArray(body.items) || body.items.length === 0) throw new Error('Your cart is empty.');
  if (body.items.length > 30) throw new Error('Too many items in one order.');

  const lines = body.items.map((line) => {
    const item = findItem(line && line.itemId);
    if (!item) throw new Error('An item in your cart is no longer on the menu.');
    if (settings.soldOut.includes(item.id)) throw new Error(`Sorry, ${item.name} is sold out.`);
    const qty = Number(line.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > 20) throw new Error('Invalid quantity.');

    let unit = item.price;
    const chosen = [];
    const opts = (line.options && typeof line.options === 'object') ? line.options : {};
    for (const groupId of item.options || []) {
      const group = menu.optionGroups[groupId];
      if (!group) continue;
      const picked = opts[groupId];
      const ids = group.type === 'multi' ? (Array.isArray(picked) ? picked : []) : (picked ? [picked] : []);
      if (group.required && ids.length === 0) throw new Error(`Please choose a ${group.name.toLowerCase()} for ${item.name}.`);
      for (const id of [...new Set(ids)]) {
        const choice = group.choices.find((c) => c.id === id);
        if (!choice) throw new Error(`Invalid option for ${item.name}.`);
        unit += choice.price;
        chosen.push(choice.name);
      }
    }
    unit = round2(unit);
    return { itemId: item.id, name: item.name, options: chosen, qty, unitPrice: unit, lineTotal: round2(unit * qty) };
  });

  return {
    id: crypto.randomBytes(9).toString('base64url'), // secret id used in the customer's tracking link
    number: nextOrderNumber(),
    createdAt: new Date().toISOString(),
    status: 'new',
    customer: { name, phone },
    pickup, notes, items: lines,
    total: round2(lines.reduce((s, l) => s + l.lineTotal, 0)),
  };
}

const publicOrder = (o) => ({
  id: o.id, number: o.number, createdAt: o.createdAt, status: o.status, pickup: o.pickup,
  name: o.customer.name, items: o.items, total: o.total, notes: o.notes,
});

// ---------- static files ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.webp': 'image/webp' };
function serveStatic(req, res, pathname) {
  if (pathname === '/') pathname = '/index.html';
  if (pathname === '/admin') pathname = '/admin.html';
  if (pathname === '/order') pathname = '/order.html';
  const file = path.normalize(path.join(PUBLIC_DIR, pathname));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return send(res, 403, 'Forbidden');
  if (pathname === '/admin.html' && !requireAdmin(req, res)) return;
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'Not found');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}

// ---------- routes ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress;

  try {
    // Public API
    if (req.method === 'GET' && p === '/api/menu') {
      return send(res, 200, { ...menu, soldOut: settings.soldOut, acceptingOrders: settings.acceptingOrders });
    }
    if (req.method === 'POST' && p === '/api/orders') {
      if (!settings.acceptingOrders) return send(res, 409, { error: 'Sorry, we are not taking online orders right now.' });
      if (rateLimited(ip)) return send(res, 429, { error: 'Too many orders — please wait a few minutes.' });
      const body = await readBody(req);
      let order;
      try { order = buildOrder(body); } catch (e) { return send(res, 400, { error: e.message }); }
      orders.push(order); saveOrders();
      console.log(`New order #${order.number} from ${order.customer.name} — ${menu.shop.currency}${order.total.toFixed(2)}`);
      return send(res, 201, publicOrder(order));
    }
    let m;
    if (req.method === 'GET' && (m = p.match(/^\/api\/orders\/([\w-]{6,40})$/))) {
      const o = orders.find((x) => x.id === m[1]);
      return o ? send(res, 200, publicOrder(o)) : send(res, 404, { error: 'Order not found' });
    }

    // Owner API (password protected)
    if (p.startsWith('/api/admin/')) {
      if (!requireAdmin(req, res)) return;
      if (req.method === 'GET' && p === '/api/admin/orders') {
        const days = Math.min(Number(url.searchParams.get('days')) || 1, 90);
        const since = new Date(); since.setHours(0, 0, 0, 0); since.setDate(since.getDate() - (days - 1));
        return send(res, 200, { orders: orders.filter((o) => new Date(o.createdAt) >= since).reverse(), settings, currency: menu.shop.currency });
      }
      if (req.method === 'PATCH' && (m = p.match(/^\/api\/admin\/orders\/([\w-]+)$/))) {
        const o = orders.find((x) => x.id === m[1]);
        if (!o) return send(res, 404, { error: 'Order not found' });
        const { status } = await readBody(req);
        if (!STATUSES.includes(status)) return send(res, 400, { error: 'Bad status' });
        o.status = status; o.updatedAt = new Date().toISOString(); saveOrders();
        return send(res, 200, o);
      }
      if (req.method === 'PATCH' && p === '/api/admin/settings') {
        const b = await readBody(req);
        if (typeof b.acceptingOrders === 'boolean') settings.acceptingOrders = b.acceptingOrders;
        if (Array.isArray(b.soldOut)) settings.soldOut = b.soldOut.filter((id) => typeof id === 'string' && findItem(id));
        saveSettings();
        return send(res, 200, settings);
      }
      if (req.method === 'GET' && p === '/api/admin/menu') return send(res, 200, menu);
      return send(res, 404, { error: 'Not found' });
    }

    if (req.method === 'GET') return serveStatic(req, res, p);
    send(res, 405, 'Method not allowed');
  } catch (e) {
    console.error(e);
    send(res, e.message === 'Invalid JSON' || e.message === 'Body too large' ? 400 : 500, { error: e.message || 'Server error' });
  }
});

server.listen(PORT, () => {
  console.log(`☕ ${menu.shop.name} is open at http://localhost:${PORT}`);
  console.log(`   Owner dashboard: http://localhost:${PORT}/admin  (user: ${ADMIN_USER})`);
});
