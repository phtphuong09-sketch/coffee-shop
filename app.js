(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let MENU, CUR = '$';
  const money = (n) => CUR + n.toFixed(2);

  // ---------- cart (saved in the browser) ----------
  let cart = [];
  try { cart = JSON.parse(localStorage.getItem('cart') || '[]'); } catch { cart = []; }
  const saveCart = () => { localStorage.setItem('cart', JSON.stringify(cart)); renderCart(); };

  const findItem = (id) => MENU.categories.flatMap((c) => c.items).find((i) => i.id === id);

  function linePrice(line) {
    const item = findItem(line.itemId);
    if (!item) return 0;
    let p = item.price;
    for (const g of item.options || []) {
      const group = MENU.optionGroups[g]; if (!group) continue;
      const picked = [].concat(line.options[g] || []);
      for (const id of picked) { const c = group.choices.find((x) => x.id === id); if (c) p += c.price; }
    }
    return p;
  }
  function lineLabel(line) {
    const item = findItem(line.itemId);
    const names = [];
    for (const g of item.options || []) {
      const group = MENU.optionGroups[g]; if (!group) continue;
      for (const id of [].concat(line.options[g] || [])) { const c = group.choices.find((x) => x.id === id); if (c) names.push(c.name); }
    }
    return names.join(', ');
  }

  // ---------- menu ----------
  async function load() {
    const res = await fetch('menu.json', { cache: 'no-cache' });
    MENU = await res.json();
    MENU.soldOut = []; MENU.acceptingOrders = true;
    try {
      const state = await shopApi('state');
      MENU.soldOut = state.soldOut || []; MENU.acceptingOrders = state.acceptingOrders;
    } catch (e) {
      MENU.acceptingOrders = false;
      $('#closedText').textContent = e.message === 'NOT_SET_UP'
        ? 'Online ordering is not set up yet (the shop owner needs to add the order link in config.js).'
        : 'Online ordering is unavailable right now — please try again soon or order in store.';
    }
    CUR = MENU.shop.currency || '$';
    document.title = `${MENU.shop.name} — Order Online`;
    $('#shopName').textContent = MENU.shop.name;
    $('#tagline').textContent = MENU.shop.tagline || '';
    $('#hours').textContent = MENU.shop.hours ? '🕒 ' + MENU.shop.hours : '';
    $('#address').textContent = MENU.shop.address ? '📍 ' + MENU.shop.address : '';
    $('#closedBanner').hidden = MENU.acceptingOrders;
    // drop anything from an old cart that's gone from the menu
    cart = cart.filter((l) => findItem(l.itemId));
    renderMenu(); renderCart();
  }

  function renderMenu() {
    $('#tabs').innerHTML = MENU.categories.map((c) => `<a href="#cat-${esc(c.id)}">${esc(c.name)}</a>`).join('');
    $('#menu').innerHTML = MENU.categories.map((c) => `
      <section class="category" id="cat-${esc(c.id)}">
        <h2>${esc(c.name)}</h2>
        <div class="grid">
          ${c.items.map((i) => {
            const sold = MENU.soldOut.includes(i.id);
            return `<article class="item ${sold ? 'soldout' : ''}">
              <div class="item-top"><h3>${esc(i.name)}</h3><span class="price">${money(i.price)}</span></div>
              <p class="muted">${esc(i.description || '')}</p>
              <button class="btn add" data-add="${esc(i.id)}" ${sold || !MENU.acceptingOrders ? 'disabled' : ''}>${sold ? 'Sold out' : 'Add'}</button>
            </article>`;
          }).join('')}
        </div>
      </section>`).join('');
  }

  // ---------- item modal ----------
  let modalItem = null, modalQty = 1;
  function openItem(id) {
    const item = findItem(id);
    if (!item.options || item.options.length === 0) { addToCart(item.id, {}, 1); return; }
    modalItem = item; modalQty = 1;
    $('#itemTitle').textContent = item.name;
    $('#itemDesc').textContent = item.description || '';
    $('#itemOptions').innerHTML = item.options.map((g) => {
      const group = MENU.optionGroups[g]; if (!group) return '';
      const multi = group.type === 'multi';
      return `<fieldset><legend>${esc(group.name)}${multi ? ' <small class="muted">(optional)</small>' : ''}</legend><div class="choices">
        ${group.choices.map((c, idx) => `<label class="choice"><input type="${multi ? 'checkbox' : 'radio'}" name="${esc(g)}" value="${esc(c.id)}" ${!multi && idx === 0 ? 'checked' : ''}>
          <span>${esc(c.name)}${c.price ? ` <small>+${money(c.price)}</small>` : ''}</span></label>`).join('')}
      </div></fieldset>`;
    }).join('');
    updateModalPrice();
    show('#itemModal');
  }
  function modalOptions() {
    const opts = {};
    for (const g of modalItem.options || []) {
      const group = MENU.optionGroups[g]; if (!group) continue;
      const checked = [...document.querySelectorAll(`#itemOptions input[name="${CSS.escape(g)}"]:checked`)].map((i) => i.value);
      opts[g] = group.type === 'multi' ? checked : checked[0];
    }
    return opts;
  }
  function updateModalPrice() {
    $('#qtyVal').textContent = modalQty;
    const p = linePrice({ itemId: modalItem.id, options: modalOptions() }) * modalQty;
    $('#addBtn').textContent = `Add ${modalQty > 1 ? modalQty + ' ' : ''}· ${money(p)}`;
  }
  $('#itemOptions').addEventListener('change', updateModalPrice);
  $('#qtyMinus').onclick = () => { modalQty = Math.max(1, modalQty - 1); updateModalPrice(); };
  $('#qtyPlus').onclick = () => { modalQty = Math.min(20, modalQty + 1); updateModalPrice(); };
  $('#itemForm').onsubmit = (e) => { e.preventDefault(); addToCart(modalItem.id, modalOptions(), modalQty); hide('#itemModal'); };

  function addToCart(itemId, options, qty) {
    const key = itemId + '|' + JSON.stringify(options);
    const existing = cart.find((l) => l.key === key);
    if (existing) existing.qty = Math.min(20, existing.qty + qty);
    else cart.push({ key, itemId, options, qty });
    saveCart();
    const fab = $('#cartFab');
    fab.animate([{ transform: 'translateX(-50%) scale(1)' }, { transform: 'translateX(-50%) scale(1.08)' }, { transform: 'translateX(-50%) scale(1)' }], { duration: 300 });
  }

  // ---------- cart drawer ----------
  function renderCart() {
    if (!MENU) return;
    const count = cart.reduce((s, l) => s + l.qty, 0);
    const total = cart.reduce((s, l) => s + linePrice(l) * l.qty, 0);
    $('#cartFab').hidden = count === 0;
    $('#cartCount').textContent = count;
    $('#cartTotal').textContent = money(total);
    $('#drawerTotal').textContent = money(total);
    $('#cartLines').innerHTML = cart.length === 0 ? '<p class="muted">Your order is empty.</p>' : cart.map((l, i) => `
      <div class="line">
        <div><strong>${esc(findItem(l.itemId).name)}</strong><div class="opts">${esc(lineLabel(l))}</div></div>
        <div class="price">${money(linePrice(l) * l.qty)}</div>
        <div class="controls"><div class="qty"><button type="button" data-dec="${i}" aria-label="Less">−</button><span>${l.qty}</span><button type="button" data-inc="${i}" aria-label="More">+</button></div></div>
      </div>`).join('');
    $('#placeBtn').disabled = cart.length === 0 || !MENU.acceptingOrders;
    $('#placeBtn').textContent = `Place order · ${money(total)}`;
  }
  $('#cartLines').addEventListener('click', (e) => {
    const inc = e.target.dataset.inc, dec = e.target.dataset.dec;
    if (inc !== undefined) cart[inc].qty = Math.min(20, cart[inc].qty + 1);
    else if (dec !== undefined) { cart[dec].qty -= 1; if (cart[dec].qty <= 0) cart.splice(dec, 1); }
    else return;
    saveCart();
    if (cart.length === 0) hide('#cartDrawer');
  });

  function fillPickupTimes() {
    const prep = MENU.shop.prepMinutes || 10;
    const sel = $('#pickupSelect');
    const opts = [`<option value="ASAP">As soon as possible (~${prep} min)</option>`];
    const t = new Date(Date.now() + (prep + 5) * 60000);
    t.setMinutes(Math.ceil(t.getMinutes() / 15) * 15, 0, 0);
    for (let i = 0; i < 12; i++) {
      const label = t.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      opts.push(`<option value="${label}">${label}</option>`);
      t.setMinutes(t.getMinutes() + 15);
    }
    sel.innerHTML = opts.join('');
  }

  // remember the customer's details for next time
  const form = $('#checkoutForm');
  try { const me = JSON.parse(localStorage.getItem('me') || '{}'); form.name.value = me.name || ''; form.phone.value = me.phone || ''; } catch {}

  form.onsubmit = async (e) => {
    e.preventDefault();
    const err = $('#checkoutError'); err.textContent = '';
    const data = { name: form.name.value.trim(), phone: form.phone.value.trim(), pickup: form.pickup.value, notes: form.notes.value.trim() };
    if (!data.name) { err.textContent = 'Please enter your name.'; form.name.focus(); return; }
    if (!/^[0-9+()\-.\s]{6,30}$/.test(data.phone)) { err.textContent = 'Please enter a valid phone number.'; form.phone.focus(); return; }
    const btn = $('#placeBtn'); btn.disabled = true; btn.textContent = 'Placing order…';
    try {
      const out = await shopApi('placeOrder', {
        order: { ...data, items: cart.map((l) => ({ itemId: l.itemId, options: l.options, qty: l.qty })) },
      });
      localStorage.setItem('me', JSON.stringify({ name: data.name, phone: data.phone }));
      cart = []; saveCart();
      location.href = 'order.html?id=' + encodeURIComponent(out.id);
    } catch (ex) {
      err.textContent = ex.message; renderCart();
    }
  };

  // ---------- open/close helpers ----------
  function show(sel) { $(sel).hidden = false; }
  function hide(sel) { $(sel).hidden = true; }
  document.addEventListener('click', (e) => {
    const add = e.target.closest('[data-add]');
    if (add) return openItem(add.dataset.add);
    if (e.target.closest('[data-close]') || e.target.classList.contains('overlay')) {
      e.target.closest('.overlay').hidden = true;
    }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') document.querySelectorAll('.overlay').forEach((o) => (o.hidden = true)); });
  $('#cartFab').onclick = () => { fillPickupTimes(); renderCart(); show('#cartDrawer'); };

  load().catch(() => { $('#menu').innerHTML = '<p class="error" style="padding-top:28px">Could not load the menu. Please refresh.</p>'; });
})();
