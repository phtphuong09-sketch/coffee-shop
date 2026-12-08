/**
 * Coffee shop orders: Google Sheets back end.
 *
 * Paste this whole file into Extensions → Apps Script of a Google Sheet,
 * change ADMIN_PASSWORD below, then Deploy → New deployment → Web app
 * (Execute as: Me, Who has access: Anyone). Full steps are in README.md.
 */

// ===================== CHANGE THESE =====================
const ADMIN_PASSWORD = 'change-me';   // password for your order dashboard
const MENU_URL = 'https://phtphuong09-sketch.github.io/coffee-shop/menu.json';
// ========================================================

const ORDERS_SHEET = 'Orders';
const HEADERS = ['Order ID', 'No.', 'Created', 'Status', 'Name', 'Phone', 'Pick-up', 'Notes', 'Items', 'Total', 'Items (data)', 'Updated'];
const COL = { id: 1, number: 2, created: 3, status: 4, name: 5, phone: 6, pickup: 7, notes: 8, summary: 9, total: 10, items: 11, updated: 12 };
const STATUSES = ['new', 'preparing', 'ready', 'collected', 'cancelled'];

// ---------- entry points ----------
function doGet(e) { return respond_((e && e.parameter) || {}); }
function doPost(e) {
  let body = {};
  try { body = JSON.parse(e.postData.contents); } catch (err) { /* ignore */ }
  return respond_(body);
}

function respond_(p) {
  let out;
  try { out = route_(p); } catch (err) { out = { error: err.message || String(err) }; }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function route_(p) {
  switch (p.action) {
    case 'state': return getState_();
    case 'placeOrder': return placeOrder_(p.order || {});
    case 'getOrder': return getOrder_(p.id);
    case 'login': checkAdmin_(p.password); return { ok: true };
    case 'adminList': checkAdmin_(p.password); return adminList_(Number(p.days) || 1);
    case 'setStatus': checkAdmin_(p.password); return setStatus_(p.id, p.status);
    case 'setSettings': checkAdmin_(p.password); return setSettings_(p);
    default: return { ok: true, message: 'Coffee shop order service is running.' };
  }
}

function checkAdmin_(pw) {
  if (ADMIN_PASSWORD === 'change-me') throw new Error('Set ADMIN_PASSWORD in the Apps Script first, then deploy a new version.');
  if (String(pw || '') !== ADMIN_PASSWORD) throw new Error('Wrong password');
}

// ---------- settings (sold out / accepting orders) ----------
function getState_() {
  const props = PropertiesService.getScriptProperties();
  return {
    acceptingOrders: props.getProperty('acceptingOrders') !== 'false',
    soldOut: JSON.parse(props.getProperty('soldOut') || '[]'),
  };
}
function setSettings_(p) {
  const props = PropertiesService.getScriptProperties();
  if (typeof p.acceptingOrders === 'boolean') props.setProperty('acceptingOrders', String(p.acceptingOrders));
  if (Array.isArray(p.soldOut)) props.setProperty('soldOut', JSON.stringify(p.soldOut.filter(function (x) { return typeof x === 'string'; }).slice(0, 200)));
  return getState_();
}

// ---------- menu (read from the website so prices can't be faked) ----------
function getMenu_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('menu');
  if (hit) return JSON.parse(hit);
  const res = UrlFetchApp.fetch(MENU_URL + '?t=' + Date.now(), { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('Could not load the menu. Please try again.');
  const text = res.getContentText();
  JSON.parse(text); // make sure it's valid
  cache.put('menu', text, 300); // 5 minutes
  return JSON.parse(text);
}

// ---------- sheet helpers ----------
function sheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(ORDERS_SHEET);
  if (!sh) {
    sh = ss.insertSheet(ORDERS_SHEET);
    sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.setColumnWidth(COL.summary, 320);
    sh.hideColumns(COL.items);
  }
  return sh;
}
function tz_() { return SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone(); }
function dayKey_(d) { return Utilities.formatDate(d, tz_(), 'yyyy-MM-dd'); }
function toIso_(v) { return v instanceof Date ? v.toISOString() : String(v); }

function readOrders_() {
  const sh = sheet_();
  const n = sh.getLastRow() - 1;
  if (n < 1) return [];
  return sh.getRange(2, 1, n, HEADERS.length).getValues().map(function (r, i) {
    let items = [];
    try { items = JSON.parse(r[COL.items - 1] || '[]'); } catch (e) { /* ignore */ }
    return {
      row: i + 2,
      id: String(r[COL.id - 1]),
      number: Number(r[COL.number - 1]),
      createdAt: toIso_(r[COL.created - 1]),
      status: String(r[COL.status - 1]),
      customer: { name: String(r[COL.name - 1]), phone: String(r[COL.phone - 1]) },
      pickup: String(r[COL.pickup - 1]),
      notes: String(r[COL.notes - 1]),
      items: items,
      total: Number(r[COL.total - 1]),
    };
  });
}

function publicOrder_(o) {
  return { id: o.id, number: o.number, createdAt: o.createdAt, status: o.status, pickup: o.pickup,
    name: o.customer.name, items: o.items, total: o.total, notes: o.notes };
}

// ---------- orders ----------
const round2_ = function (n) { return Math.round(n * 100) / 100; };
const str_ = function (v, max) { return typeof v === 'string' ? v.trim().slice(0, max) : ''; };

function placeOrder_(body) {
  const state = getState_();
  if (!state.acceptingOrders) throw new Error('Sorry, we are not taking online orders right now.');
  const menu = getMenu_();
  const allItems = [];
  menu.categories.forEach(function (c) { c.items.forEach(function (i) { allItems.push(i); }); });

  const name = str_(body.name, 60);
  const phone = str_(body.phone, 30);
  const pickup = str_(body.pickup, 40) || 'ASAP';
  const notes = str_(body.notes, 300);
  if (!name) throw new Error('Please enter your name.');
  if (!/^[0-9+()\-.\s]{6,30}$/.test(phone)) throw new Error('Please enter a valid phone number.');
  if (!Array.isArray(body.items) || body.items.length === 0) throw new Error('Your cart is empty.');
  if (body.items.length > 30) throw new Error('Too many items in one order.');

  const lines = body.items.map(function (line) {
    const item = allItems.filter(function (i) { return line && i.id === line.itemId; })[0];
    if (!item) throw new Error('An item in your cart is no longer on the menu. Please refresh the page.');
    if (state.soldOut.indexOf(item.id) >= 0) throw new Error('Sorry, ' + item.name + ' is sold out.');
    const qty = Number(line.qty);
    if (!(qty >= 1 && qty <= 20 && Math.floor(qty) === qty)) throw new Error('Invalid quantity.');
    let unit = item.price;
    const chosen = [];
    const opts = (line.options && typeof line.options === 'object') ? line.options : {};
    (item.options || []).forEach(function (groupId) {
      const group = menu.optionGroups[groupId];
      if (!group) return;
      const picked = opts[groupId];
      let ids = group.type === 'multi' ? (Array.isArray(picked) ? picked : []) : (picked ? [picked] : []);
      ids = ids.filter(function (v, i, a) { return a.indexOf(v) === i; });
      if (group.required && ids.length === 0) throw new Error('Please choose a ' + group.name.toLowerCase() + ' for ' + item.name + '.');
      ids.forEach(function (id) {
        const choice = group.choices.filter(function (c) { return c.id === id; })[0];
        if (!choice) throw new Error('Invalid option for ' + item.name + '.');
        unit += choice.price;
        chosen.push(choice.name);
      });
    });
    unit = round2_(unit);
    return { itemId: item.id, name: item.name, options: chosen, qty: qty, unitPrice: unit, lineTotal: round2_(unit * qty) };
  });
  const total = round2_(lines.reduce(function (s, l) { return s + l.lineTotal; }, 0));
  const summary = lines.map(function (l) { return l.qty + ' × ' + l.name + (l.options.length ? ' (' + l.options.join(', ') + ')' : ''); }).join('\n');

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const now = new Date();
    const today = dayKey_(now);
    const number = readOrders_().reduce(function (m, o) {
      return dayKey_(new Date(o.createdAt)) === today ? Math.max(m, o.number) : m;
    }, 0) + 1;
    const id = Utilities.getUuid().replace(/-/g, '').slice(0, 16);
    const sh = sheet_();
    const row = sh.getLastRow() + 1;
    const range = sh.getRange(row, 1, 1, HEADERS.length);
    const formats = HEADERS.map(function () { return '@'; });
    formats[COL.number - 1] = '0';
    formats[COL.total - 1] = '0.00';
    range.setNumberFormats([formats]);
    range.setValues([[id, number, now.toISOString(), 'new', name, phone, pickup, notes, summary, total, JSON.stringify(lines), '']]);
    SpreadsheetApp.flush();
    return { id: id, number: number, createdAt: now.toISOString(), status: 'new', pickup: pickup, name: name, items: lines, total: total, notes: notes };
  } finally {
    lock.releaseLock();
  }
}

function getOrder_(id) {
  const o = readOrders_().filter(function (x) { return x.id === String(id || ''); })[0];
  if (!o) throw new Error('Order not found');
  return publicOrder_(o);
}

function adminList_(days) {
  days = Math.min(Math.max(days, 1), 90);
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - (days - 1));
  const cutoffKey = dayKey_(cutoff);
  const orders = readOrders_()
    .filter(function (o) { return dayKey_(new Date(o.createdAt)) >= cutoffKey; })
    .map(function (o) { delete o.row; return o; })
    .reverse();
  const menu = getMenu_();
  return { orders: orders, settings: getState_(), currency: (menu.shop && menu.shop.currency) || '$' };
}

function setStatus_(id, status) {
  if (STATUSES.indexOf(status) < 0) throw new Error('Bad status');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const o = readOrders_().filter(function (x) { return x.id === String(id || ''); })[0];
    if (!o) throw new Error('Order not found');
    const sh = sheet_();
    sh.getRange(o.row, COL.status).setValue(status);
    sh.getRange(o.row, COL.updated).setValue(new Date().toISOString());
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}
