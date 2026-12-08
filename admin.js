(() => {
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let orders = [], settings = {}, cur = '$', filter = 'active', seen = null, menu = null;
  const money = (n) => cur + n.toFixed(2);

  const FILTERS = [
    ['active', 'Active', (o) => ['new', 'preparing', 'ready'].includes(o.status)],
    ['new', 'New', (o) => o.status === 'new'],
    ['preparing', 'Preparing', (o) => o.status === 'preparing'],
    ['ready', 'Ready', (o) => o.status === 'ready'],
    ['collected', 'Collected', (o) => o.status === 'collected'],
    ['cancelled', 'Cancelled', (o) => o.status === 'cancelled'],
    ['all', 'All', () => true],
  ];
  const ACTIONS = {
    new: [['preparing', 'Start preparing', ''], ['cancelled', 'Cancel', 'ghost']],
    preparing: [['ready', 'Mark ready', ''], ['cancelled', 'Cancel', 'ghost']],
    ready: [['collected', 'Collected', 'dark'], ['preparing', 'Back', 'ghost']],
    collected: [['ready', 'Undo', 'ghost']],
    cancelled: [['new', 'Restore', 'ghost']],
  };

  // ---------- sound ----------
  let audio = null;
  $('#soundBtn').onclick = () => {
    audio = new (window.AudioContext || window.webkitAudioContext)();
    chime();
    $('#soundHint').hidden = true;
  };
  function chime() {
    if (!audio) return;
    const t = audio.currentTime;
    [880, 1175, 1568].forEach((f, i) => {
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0, t + i * 0.18);
      g.gain.linearRampToValueAtTime(0.3, t + i * 0.18 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.18 + 0.5);
      o.connect(g).connect(audio.destination);
      o.start(t + i * 0.18); o.stop(t + i * 0.18 + 0.55);
    });
  }

  // ---------- data ----------
  let password = localStorage.getItem('adminPw') || '';
  async function api(action, data) {
    try {
      return await shopApi(action, Object.assign({ password }, data || {}));
    } catch (e) {
      if (e.message === 'Wrong password') { askLogin('Wrong password — please try again.'); throw new Error('auth'); }
      if (e.message === 'NOT_SET_UP') { askLogin('Ordering is not set up yet: paste your Apps Script link into config.js first (see README).'); throw new Error('auth'); }
      throw e;
    }
  }
  function askLogin(msg) {
    localStorage.removeItem('adminPw'); password = '';
    $('#loginError').textContent = msg || '';
    $('#login').hidden = false;
    $('#loginForm').pw.focus();
  }
  $('#loginForm').onsubmit = async (e) => {
    e.preventDefault();
    password = e.target.pw.value;
    $('#loginError').textContent = 'Checking…';
    try {
      await shopApi('login', { password });
      localStorage.setItem('adminPw', password);
      $('#login').hidden = true; e.target.pw.value = '';
      start();
    } catch (ex) { $('#loginError').textContent = ex.message === 'NOT_SET_UP' ? 'Paste your Apps Script link into config.js first (see README).' : ex.message; }
  };
  $('#logout').onclick = () => askLogin('');

  let busy = false;
  async function refresh() {
    if (!password || busy) return;
    busy = true;
    try {
      const data = await api('adminList', { days: $('#range').value });
      orders = data.orders; settings = data.settings; cur = data.currency || '$';
      const newIds = orders.filter((o) => o.status === 'new').map((o) => o.id);
      if (seen) {
        const fresh = newIds.filter((id) => !seen.has(id));
        if (fresh.length) { chime(); flashTitle(fresh.length); }
      }
      seen = new Set([...(seen || []), ...orders.map((o) => o.id)]);
      render();
    } catch (e) { if (e.message !== 'auth') console.error(e); }
    finally { busy = false; }
  }

  let flashTimer = null;
  function flashTitle(n) {
    clearInterval(flashTimer);
    let on = true, count = 0;
    flashTimer = setInterval(() => {
      document.title = on ? `🔔 ${n} new order${n > 1 ? 's' : ''}!` : 'Orders — Owner dashboard';
      on = !on;
      if (++count > 20 || document.hasFocus()) { clearInterval(flashTimer); document.title = 'Orders — Owner dashboard'; }
    }, 800);
  }

  // ---------- render ----------
  function render() {
    $('#accepting').checked = settings.acceptingOrders;
    const live = orders.filter((o) => o.status !== 'cancelled');
    const active = orders.filter(FILTERS[0][2]).length;
    $('#stats').innerHTML = `
      <div class="stat"><span>Orders</span><b>${live.length}</b></div>
      <div class="stat"><span>Revenue</span><b>${money(live.reduce((s, o) => s + o.total, 0))}</b></div>
      <div class="stat"><span>In progress</span><b>${active}</b></div>
      <div class="stat"><span>Items sold</span><b>${live.reduce((s, o) => s + o.items.reduce((a, l) => a + l.qty, 0), 0)}</b></div>`;

    $('#filters').innerHTML = FILTERS.map(([id, label, fn]) =>
      `<button data-filter="${id}" class="${filter === id ? 'on' : ''}">${label} (${orders.filter(fn).length})</button>`).join('');

    const fn = FILTERS.find((f) => f[0] === filter)[2];
    // active orders: oldest first (queue order); others: newest first
    let list = orders.filter(fn);
    if (filter !== 'all' && filter !== 'collected' && filter !== 'cancelled') list = list.slice().reverse();

    $('#orders').innerHTML = list.length === 0 ? '<div class="empty">No orders here yet.</div>' : list.map((o) => {
      const time = new Date(o.createdAt);
      const sameDay = time.toDateString() === new Date().toDateString();
      return `<article class="order s-${o.status}">
        <div class="order-head">
          <span class="num">#${o.number}</span>
          <span class="badge ${o.status}">${o.status}</span>
        </div>
        <div>
          <strong>${esc(o.customer.name)}</strong> · <a href="tel:${esc(o.customer.phone)}">${esc(o.customer.phone)}</a><br>
          <span class="muted">Ordered ${sameDay ? '' : time.toLocaleDateString() + ' '}${time.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · Pick-up: <strong style="color:var(--ink)">${esc(o.pickup)}</strong></span>
        </div>
        <ul>${o.items.map((l) => `<li><strong>${l.qty} ×</strong> ${esc(l.name)}${l.options.length ? `<span class="opts">${esc(l.options.join(', '))}</span>` : ''}</li>`).join('')}</ul>
        ${o.notes ? `<div class="notes">📝 ${esc(o.notes)}</div>` : ''}
        <div style="display:flex;justify-content:space-between;font-weight:700"><span>Total (pay at pick-up)</span><span class="price">${money(o.total)}</span></div>
        <div class="actions">${(ACTIONS[o.status] || []).map(([s, label, cls]) => `<button class="btn ${cls}" data-id="${o.id}" data-status="${s}">${label}</button>`).join('')}</div>
      </article>`;
    }).join('');

    if (menu && settings.soldOut) {
      $('#soldOut').innerHTML = menu.categories.flatMap((c) => c.items).map((i) =>
        `<label class="choice"><input type="checkbox" value="${esc(i.id)}" ${settings.soldOut.includes(i.id) ? 'checked' : ''}><span>${esc(i.name)}</span></label>`).join('');
    }
  }

  // ---------- events ----------
  document.addEventListener('click', async (e) => {
    const f = e.target.closest('[data-filter]');
    if (f) { filter = f.dataset.filter; render(); return; }
    const b = e.target.closest('[data-status]');
    if (b) {
      if (b.dataset.status === 'cancelled' && !confirm('Cancel this order?')) return;
      b.disabled = true;
      try { await api('setStatus', { id: b.dataset.id, status: b.dataset.status }); }
      catch (err) { if (err.message !== 'auth') alert(err.message); }
      refresh();
    }
  });
  $('#accepting').onchange = async (e) => {
    settings = await api('setSettings', { acceptingOrders: e.target.checked });
    render();
  };
  $('#soldOut').onchange = async () => {
    const ids = [...document.querySelectorAll('#soldOut input:checked')].map((i) => i.value);
    settings = await api('setSettings', { soldOut: ids });
  };
  $('#range').onchange = refresh;

  fetch('menu.json', { cache: 'no-cache' }).then((r) => r.json()).then((m) => { menu = m; render(); });
  let timer = null;
  function start() {
    refresh();
    clearInterval(timer);
    timer = setInterval(refresh, 10000);
  }
  if (password) start(); else askLogin('');
})();
