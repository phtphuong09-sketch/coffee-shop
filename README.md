# Coffee shop ordering website

A take-away coffee shop website that runs for free on **GitHub Pages**, with orders saved into a **Google Sheet**.

| Page | Who uses it | What it does |
|---|---|---|
| `index.html` | Customers | Menu, choice of size, milk, extras and so on, a cart, and checkout (name, phone, pick-up time, notes). |
| `order.html` | Customers | Order number and live status (Received → Preparing → Ready → Collected). |
| `admin.html` | You | Password protected. New orders appear with a chime. You can move orders through each status, see revenue, mark items sold out, and pause online ordering. |

Your website address: **https://phtphuong09-sketch.github.io/coffee-shop/**
Your dashboard: **https://phtphuong09-sketch.github.io/coffee-shop/admin.html**

Customers pay at pick-up.

---

## One-time setup (about 5 minutes)

### 1. Create the Google Sheet that receives orders

1. Go to https://sheets.new to make a new Google Sheet. Name it e.g. **Coffee Orders**.
2. In the menu click **Extensions → Apps Script**.
3. Delete everything in the editor. Open [`google-apps-script/Code.gs`](google-apps-script/Code.gs)
   from this repository, copy **all** of it, and paste it in.
4. Near the top, change `'change-me'` to your own dashboard password, for example
   `const ADMIN_PASSWORD = 'MyShop2026!';`. Then click the 💾 **Save** icon.
5. Click **Deploy → New deployment**. Click the ⚙️ gear next to "Select type" and choose **Web app**.
   - Execute as: **Me**
   - Who has access: **Anyone**

   Click **Deploy**.
6. Google asks you to **Authorize access**. Choose your account. If you see "Google hasn't verified this app",
   click **Advanced → Go to (project name) (unsafe)** and then **Allow**. This is normal for your own script:
   it only lets the script write to your sheet and read your menu.
7. Copy the **Web app URL**. It looks like `https://script.google.com/macros/s/AKfy…/exec`.

### 2. Connect the website to the sheet

1. In this GitHub repository open **`config.js`** and click the ✏️ pencil (Edit).
2. Paste your link between the quotes:
   ```js
   window.ORDERS_URL = 'https://script.google.com/macros/s/AKfy…/exec';
   ```
3. Click **Commit changes**. After about 1 minute the website is live with ordering turned on.

### 3. Test it

Place a test order on the website. It appears in the Google Sheet's **Orders** tab and on
your dashboard (`admin.html`, sign in with your password). On the dashboard, click **Turn on sound** so you hear new orders.

---

## Everyday use

- Keep `admin.html` open on a tablet or laptop at the counter. It checks for new orders every 10 seconds.
- Use **Start preparing → Mark ready → Collected** on each order. The customer's page updates by itself.
- Untick **Accepting online orders** when you're closed or too busy.
- **Mark items as sold out** when something runs out.
- The Google Sheet keeps every order, so you can sort, filter or download it for your records.

## Changing the menu

Edit **`menu.json`** on GitHub (✏️ pencil → change → **Commit changes**). The site updates in about a minute.

- `shop`: name, tagline, address, opening hours, currency symbol, usual prep time.
- `optionGroups`: choices like Size and Milk with their extra price (`0` = free).
  `"single"` means pick one, `"multi"` means pick any.
- `categories` → `items`: each item has an `id` (unique, no spaces), `name`, `description`, `price`,
  and which option groups it offers.

Prices are checked by the Google script against `menu.json`, so customers can't change them.
After a menu change it can take up to 5 minutes before the script sees the new prices.

## If you change the Apps Script later

After editing the script (for example a new password), click **Deploy → Manage deployments → ✏️ Edit →
Version: New version → Deploy**. This keeps the same link, so you don't need to change `config.js`.

## Good to know

- Everything is free: GitHub Pages hosts the website and Google hosts the sheet and script.
- The repository is public, so anyone can see the code. That's fine: your password lives only inside your
  Google Apps Script, and customer orders live only in your Google Sheet.
- Google's free plan easily handles a small shop. Updates take a few seconds to show up, not instantly.
