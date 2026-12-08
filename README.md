# Coffee shop ordering website

A take-away coffee shop website with three parts:

| Page | Who uses it | What it does |
|---|---|---|
| `/` | Customers | Menu, choice of size, milk, extras and so on, a cart, and checkout (name, phone, pick-up time, notes). |
| `/order?id=…` | Customers | Shows the order number and live status (Received → Preparing → Ready → Collected). |
| `/admin` | You | Password protected. New orders show up within 5 seconds with a chime. You can move orders through each status, see today's revenue, mark items sold out, and pause online orders. |

Customers **pay at pick-up**. There's no online payment yet (see "Next steps").

## Run it on your computer

You need [Node.js](https://nodejs.org) 18 or newer. There's nothing else to install.

```bash
cd coffee-shop
ADMIN_PASSWORD=your-secret-password node server.js
```

* Shop: http://localhost:3000
* Owner dashboard: http://localhost:3000/admin. Username **owner**, password is whatever you set.

On Windows PowerShell: `$env:ADMIN_PASSWORD="your-secret-password"; node server.js`

## Change the menu, prices and shop details

Edit **`menu.json`**. It reloads automatically, so you don't need to restart.

* `shop`: name, tagline, address, opening hours, currency symbol, usual prep time.
* `optionGroups`: choices like Size and Milk, each with an extra price (`0` = free).
  `"type": "single"` means pick one, `"multi"` means pick any.
* `categories` → `items`: each item has an `id` (unique, no spaces), `name`,
  `description`, base `price`, and the list of option groups it offers.

## Where orders are stored

In `data/orders.json`, which is created automatically. Back this file up occasionally. Sold-out items and
the "accepting orders" switch are kept in `data/settings.json`.

## Put it online (from GitHub, with Render)

GitHub stores the code, but GitHub Pages can't run the order server. Render can run it straight from this repository:

1. Sign up at https://render.com with your GitHub account.
2. Click **New → Blueprint** and pick this `coffee-shop` repository. It reads `render.yaml`.
3. When asked, type in an `ADMIN_PASSWORD`, then click **Apply**.
4. After a minute or two you get a link like `https://coffee-shop-xxxx.onrender.com`. Share it with customers,
   and open `…/admin` yourself.

Every time you change something on GitHub (for example `menu.json`), Render updates the site automatically.

`render.yaml` uses Render's *Starter* plan (about $7/month) because it includes a disk that keeps
your orders when the server restarts. To try it for free first, change `plan: starter` to `plan: free`
and delete the `disk:` section. On the free plan, saved orders are wiped on every restart, and
the site sleeps when idle, so the first visit after a quiet period takes about a minute to load.

## Other hosts

Any host that runs Node.js works. Things to set:

1. **Environment variable** `ADMIN_PASSWORD`: pick a strong one.
2. **Persistent storage** for the `data/` folder, or orders are lost when the host restarts.
   Set `DATA_DIR` to the path of the host's persistent disk.
3. **HTTPS**: most hosts provide this automatically. It's needed so your password is sent securely.

Easy options: **Render** (Web Service + a Disk mounted at e.g. `/var/data`, `DATA_DIR=/var/data`),
**Railway** (add a Volume), **Fly.io** (add a volume), or a small VPS.
Start command: `node server.js`. The host's `PORT` variable is picked up automatically.

## Tips for the shop

* Keep `/admin` open on a tablet or laptop behind the counter, and press **Turn on sound** once.
* Tap a customer's phone number to call them if there's a problem.
* Untick **Accepting online orders** when you're closed or too busy.

## Next steps (not included yet)

* Online card payment (for example Stripe Checkout)
* SMS or email to the customer when their order is ready
* Opening-hours check that stops orders when the shop is closed
* Product photos
