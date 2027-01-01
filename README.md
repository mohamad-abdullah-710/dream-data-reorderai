# Dream Data – ReorderAI

> An AI agent that helps businesses avoid stock shortages before they happen.

Built for **JOB191 – Dream Data Labs Solutions: AI Augmented Software Engineering** (İstinye University).

---

## The Problem

Small and mid-size businesses often discover stock shortages too late. Delayed shipments, bad weather and price swings are tracked manually, if at all, so purchase orders go out late and the business loses sales or overpays for rush orders.

## The Solution

ReorderAI is an AI agent that:

1. **Monitors** external risk signals: live weather, the supplier's currency, world market prices
   and supply-chain news near each supplier
2. **Compares** them with current inventory
3. **Predicts** which products are likely to run out
4. **Drafts risk-scored purchase orders** for a human to approve (a procurement agent saves them
   straight into the dashboard)

The agent never places orders on its own. Every purchase order is marked **AWAITING HUMAN APPROVAL**.

---

## Current Status

| Feature | Status |
|---|---|
| Inventory data (sample products) | ✅ Done (in-memory) |
| Live weather risk tool (Open-Meteo API) | ✅ Done |
| Stock-out risk calculation (HIGH / MEDIUM / LOW) | ✅ Done |
| Monitor agent built with Google ADK + Gemini | ✅ Done |
| Draft purchase orders with human approval status | ✅ Done |
| Chat interface (ADK Dev UI) | ✅ Done |
| Web dashboard: supplier map, risk alerts, inventory runway, 7-day weather | ✅ Done |
| Purchase order approve / reject + PO download | ✅ Done |
| What-if simulator (stock, usage, delay) | ✅ Done |
| AI assistant chat inside the dashboard | ✅ Done |
| iPad / iPhone app view (`/mobile`) with English, Turkish, Arabic and light/dark mode | ✅ Done |
| Fallback demo script (no LLM needed) | ✅ Done |
| Demand forecast tool (`forecast_demand`) on a sales history CSV (upload your own) | ✅ Done |
| Accounts: log in / sign up, Google sign-in, admin role, AI message limit | ✅ Done |
| Order history (every approve / reject / undo saved, CSV download) | ✅ Done |
| Admin page: users and AI usage | ✅ Done |
| Forecast agent (multi-agent: sub-agent of the main agent) | ✅ Done |
| Procurement agent: saves draft orders into the dashboard for approval | ✅ Done |
| News, FX (currency) and commodity price tools + "Market & demand signals" section | ✅ Done |
| Automatic backup Gemini model when one model is busy | ✅ Done |
| Online version on Railway (always on) | ✅ Done |
| Zero-usage handling + input checks in the risk math (by Kaan, PR #1) | ✅ Done |
| Clear errors for bad requests and too-big uploads (by Izzettin, PR #2) | ✅ Done |
| Automated tests (`pytest`) + GitHub Actions on Ubuntu and Windows | ✅ Done |

The app is complete for the course. Ideas for **future work** are in the [Roadmap](#roadmap).

---

## How It Works

```
                    ┌─────────────────────────────┐
  User  ─────────▶  │   reorder_monitor_agent     │  main agent (Gemini via Google ADK)
                    │   decides who does the work │
                    └──────┬───────────────┬──────┘
             demand questions               purchase planning
                    ▼                               ▼
          ┌──────────────────┐           ┌────────────────────────┐
          │  forecast_agent  │           │   procurement_agent    │
          └────────┬─────────┘           └───────────┬────────────┘
     get_inventory()                      get_inventory()
     forecast_demand(product)             get_weather_risk(city)
       (sales history CSV)                calculate_risk(...)
                                          get_currency_risk(currency)
                                          get_commodity_price(category)
                                          get_supplier_news(city)
                                          draft_purchase_order(product, qty, reason)
                                                     │
                                                     ▼
                              Draft orders appear in the dashboard
                              (AWAITING HUMAN APPROVAL → you approve / reject)
```

The main agent can also call every tool itself for a quick question ("What is the weather in
Mumbai?"). In the chat, each tool call is shown with the agent that made it, for example
`procurement › get_currency_risk("BRL")`.

**Risk rule:**

- `days_left = stock / daily_usage`
- `arrival_days = lead_time_days + weather_delay_days`
- **HIGH** if `days_left < arrival_days`
- **MEDIUM** if `days_left < arrival_days + 3`
- **LOW** otherwise

**Weather delay rule:** rain > 20 mm or wind > 50 km/h → +3 days; rain > 10 mm or wind > 35 km/h → +1 day.

**Demand forecast rule** (`forecast_demand`): for each of the next 7 days, take the average units
sold on the same weekday over the last 4 weeks of the sales history, then adjust it by half of the
trend (last 14 days compared with the 14 days before, limited to ±30%). It does not change the risk
level, which still uses `daily_usage`.

**Sales history:** the forecast reads `reorder_agent/sales_history.csv` (a sample export with 90
days, columns `date,product,units_sold`). An admin can upload the business's own CSV with
**Upload sales CSV** on the desktop page; it is saved as `data/sales_history.csv` and used instead.
**Use sample data** goes back to the sample file. A product with no rows falls back to a simulated
history.

**Market signal rules** (each tool returns a LOW / MEDIUM / HIGH level calculated in Python):

| Tool | Data (free, no key) | Rule |
|---|---|---|
| `get_currency_risk` | European Central Bank rates via frankfurter.dev | supplier currency vs USD in 30 days: cost +3% → HIGH, +1% → MEDIUM |
| `get_commodity_price` | futures prices via Yahoo Finance (coffee, rice, wheat, soybean oil) | price change in 30 days: +8% → HIGH, +3% → MEDIUM |
| `get_supplier_news` | Google News, last 7 days | supply-chain headlines (shipping, port, cargo, floods, shortages…) near the supplier: 8+ → HIGH, 3+ → MEDIUM |

These signals do not change the stock risk level. The procurement agent uses them to explain its
drafts and may add up to 20% to the quantity when a price or currency risk is HIGH. Results are
cached (1 hour; news 30 minutes) so the free services are not called too often.

The math runs in Python, not in the LLM, so the numbers are always correct. Gemini decides which tools to call and writes the final report.

---

## Tech Stack

- **Python 3.11+** (google-adk needs 3.11 or newer)
- **Google ADK** (Agent Development Kit): one main agent + two sub-agents (`AgentTool`)
- **Gemini** (`GEMINI_MODEL` in `.env`, with backup models in `GEMINI_FALLBACK_MODELS`)
- **Open-Meteo API** (free weather + geocoding, no key needed)
- **frankfurter.dev** (ECB exchange rates), **Yahoo Finance** (commodity prices), **Google News RSS** (news)
- **Railway** (online version, built from this repo)
- **pytest** + **GitHub Actions** (automated tests on every push)

---

## Project Structure

```
dream-data-reorderai/
├── reorder_agent/
│   ├── __init__.py        # makes the agent loadable by ADK
│   ├── agent.py           # inventory, 8 tools and the 3 agents (main, forecast, procurement)
│   ├── sales_history.csv  # sample sales export used by the forecast
│   └── .env               # your API key (NOT committed)
├── web/                   # dashboard (index.html, account.js = login) + iPad/iPhone app view (mobile.html, i18n.js)
├── app.py                 # dashboard server: python app.py
├── auth.py                # accounts (sign up, log in, Google), order history, admin user list
├── demo.py                # fallback demo: runs the tools without Gemini
├── tests/                 # automated tests (risk math, tools, drafts, forecast), no AI needed
├── .github/workflows/     # GitHub Actions: runs the tests on every push
├── .env.example           # template for the .env file
├── requirements.txt
├── .gitignore
└── README.md
```

---

## Setup

### 1. Clone the repo

```bash
git clone https://github.com/mohamad-abdullah-710/dream-data-reorderai.git
cd dream-data-reorderai
```

### 2. Create a virtual environment

**Windows**
```bash
python -m venv venv
venv\Scripts\activate
```

**macOS / Linux**
```bash
python3 -m venv venv
source venv/bin/activate
```

### 3. Install dependencies

```bash
python -m pip install -r requirements.txt
```

### 4. Add your Gemini API key

Get a free key at [Google AI Studio](https://aistudio.google.com/api-keys).

Copy `.env.example` into `reorder_agent/.env` and paste your key:

```
GOOGLE_GENAI_USE_VERTEXAI=FALSE
GOOGLE_API_KEY=your_api_key_here
```

⚠️ Never commit your `.env` file. It is already listed in `.gitignore`.

---

## Running

### Option A: Dashboard (main demo)

From the project root folder:

```bash
python app.py
```

It opens **http://127.0.0.1:8080** in your browser. The dashboard shows:

- **KPIs**: products monitored, high-risk items, next stock-out, value awaiting approval
- **Supplier network map**: every supplier, colored by risk, with shipping lanes to the warehouse
- **Risk alerts**: stock and weather warnings
- **Inventory runway**: days of stock left vs. days until a new order arrives, plus a 7-day rain chart
- **Draft purchase orders**: approve, reject, undo, download the PO
- **Market & demand signals**: for every product, sales of the last 14 days + the 7-day forecast,
  the supplier currency against the USD, the world market price and supply-chain news headlines
- **What-if simulator**: change stock, usage or delay and see the risk update live
- **Ask ReorderAI**: chat with the main agent, which hands work to the forecast agent or the
  procurement agent (the chat shows every tool call and which agent made it). Drafts from the
  procurement agent appear in **Draft purchase orders** marked "Drafted by the procurement agent"

The dashboard data does not need Gemini, so it keeps working even when the free AI quota is used up. Only the chat uses Gemini.

### iPad and iPhone app view

Open **http://127.0.0.1:8080/mobile** (or click **Phone app** in the dashboard, or run `python app.py --mobile`).
It shows ReorderAI as an iOS-style app inside a device frame on a clean "studio" background
(light or dark, following the appearance setting).

- **Starts like a real device:** a lock screen with ReorderAI notifications, then a home screen with
  a ReorderAI widget and app icon. Click the icon to open the app. Click the bar at the bottom of the
  screen to go back to the home screen, and use **Lock** in the top bar to lock it again.
- **Live wallpaper** on the lock and home screens: delivery trucks driving to a warehouse, drifting
  clouds, a rain cloud, a cargo plane and twinkling stars. The device "powers on" when the page opens.
- **Stock forecast chart** in every product's details: stock going down day by day, the day it runs
  out, and the days with no stock before a new order can arrive.
- **Demand forecast** in every product's details: the last 4 weeks of usage (grey bars) and the
  next 7 days (coloured bars), the 7-day total, the trend and how long the stock lasts at that pace.
  The numbers come from `forecast_demand()` in Python. The AI assistant can use the same tool
  ("How much coffee will we use next week?").
- **Market signals** in every product's details: supplier currency, world market price and
  supply-chain news, each with a Low / Medium / High level.
- **Order history:** Orders → **Activity** lists every approve, reject and undo with the time, the
  quantity, the value and who did it. **Download CSV** saves it as a spreadsheet. It is saved in
  `data/reorderai.db`, so it survives restarts.
- **Desktop login:** with accounts on, the desktop dashboard (`/`) has its own animated login page
  (log in, sign up, Google). The name button in the top bar opens a menu with **Change name**,
  **Users & AI usage** (admins) and **Log out** (`web/account.js`).
- **Change name:** Settings → Account → **Change name** sets the name the app shows (Google gives
  the Google account's name at the first sign-in).
- **Admin page** (admins only, when accounts are on): Settings → **Users & AI usage** shows everyone
  who signed up, how they signed in, when they joined and how many AI messages they used today.
- **Motion:** a moving colour light and dot grid behind the device, the device floats and leans a
  little towards the mouse, a soft light follows the mouse, side cards slide in and float, and the
  light/dark switch grows as a circle from where you click. Turned off when the computer is set to
  "reduce motion".
- **Storm simulation** (demo): in a product's details, **Simulate a storm here** adds 3 delay days at
  that supplier. The same Python `calculate_risk` runs again, so risk levels and draft orders update
  live (`POST /api/storm`). **Clear the storm** removes it. Restarting the server clears all storms.
- **iPad / iPhone switch** at the top. iPad (landscape) has a sidebar, two-column screens and
  centered detail sheets. iPhone has a floating tab bar and bottom sheets.
- **Screens:** Today, Stock, Orders, Assistant, plus product details with the 7-day weather and
  what-if sliders. Every purchase order needs an Approve / Reject confirmation.
- **Languages:** English, Turkish and Arabic (right-to-left). Use **EN / TR / ع** in the top bar or
  the **Settings** (gear) button on the Today screen.
- **Appearance:** Auto, Light or Dark. Use the sun/moon button in the top bar or Settings.
- **Currency:** 16 currencies (USD, EUR, GBP, TRY, SAR, AED, QAR, KWD, EGP, JOD, IQD, MAD, INR,
  CNY, BRL, JPY). The default is guessed from your browser's country, and you can change it in the
  top bar or Settings. The desktop dashboard has the same picker.
- Floating live alert cards appear next to the device when there is room.
- On a narrow (phone-sized) browser window the frame is hidden and the app fills the screen.
- **Replay intro** (in Settings) shows the lock screen, home screen and welcome screen again.

The maps (dashboard and app) are drawn from Natural Earth country shapes, so they need no map API key.

**About currencies:** all prices in the inventory are stored in US dollars, and the risk math stays in
USD. The pages only convert the numbers they show, using live exchange rates from
[open.er-api.com](https://open.er-api.com) (free, no key, cached for 6 hours by `app.py` at
`GET /api/rates`). If the rate service can't be reached, built-in approximate rates are used and the
Settings screen says so. A downloaded purchase order shows the chosen currency and the USD amount.

### Online version (Railway)

The app also runs online at **https://reorderai-production.up.railway.app** (works when your laptop
is off). Railway builds it from this GitHub repo and redeploys after every push to `main`.

- Start command: `python app.py --no-browser`
- Variables (set in Railway, never in the repo): `HOST=0.0.0.0`, `DATA_DIR=/data` (a Railway volume,
  so accounts and order history survive restarts), `REQUIRE_LOGIN=1`, `ADMIN_EMAILS`,
  `GOOGLE_CLIENT_ID`, `SESSION_SECRET`, `GOOGLE_API_KEY`, `GEMINI_MODEL`, `CHAT_DAILY_LIMIT=3`
- The site address must be in the Google OAuth client's **Authorized JavaScript origins**.

### Share it from VS Code (public link while your laptop runs it)

The app runs on your own laptop. VS Code's built-in **port forwarding** gives it a public link, so
the group can open it. The link only works while `python app.py` is running in VS Code.

1. Start the app in the VS Code terminal: `python app.py`
2. Open the **Ports** tab (next to Terminal). If you don't see it: **View → Open View → Ports**.
3. Click **Forward a Port**, type `8080`, press Enter (sign in with GitHub the first time).
4. Right-click the row → **Port Visibility → Public**.
5. Copy the **Forwarded Address** (like `https://xxxx-8080.euw.devtunnels.ms`) and share it.
   Visitors see a one-time Microsoft "dev tunnel" notice; they click **Continue**.

Stop sharing: right-click the port → **Stop Forwarding Port**, or stop the app with `Ctrl + C`.

**Turn on accounts before you share** (otherwise everyone gets full control and uses your AI key).
Add these lines to `reorder_agent/.env`:

- `REQUIRE_LOGIN=1`: the app opens with a log in / sign up screen (email + password, or
  **Sign in with Google**). Anyone with the link can sign up.
- `ADMIN_EMAILS=you@gmail.com`: comma-separated admin emails. Only admins can approve / reject
  orders and run the storm demo. Admins must use **Sign in with Google**: a password sign-up does
  not prove who owns an email, so it never gives admin rights.
- `GOOGLE_CLIENT_ID=...`: the OAuth client ID from Google Cloud for the Google button. Its
  **Authorized JavaScript origins** must include the forwarded address (and
  `http://127.0.0.1:8080` for your own laptop).
- `CHAT_DAILY_LIMIT` (default 3): AI messages per user per day. Admins have no limit.
- `DISABLE_CHAT=1` turns the AI chat off completely.

Accounts are saved in the `data/` folder (not uploaded to GitHub). How they are protected
(`auth.py`): passwords are stored as scrypt hashes (never as plain text), Google sign-ins are
checked with Google's signed ID token, the login is kept in a signed HttpOnly cookie, and failed
logins are slowed down (5 tries per 10 minutes).

Without `REQUIRE_LOGIN` there is no login and everything stays open, like before.

### Option B: ADK developer UI

From the project root folder:

```bash
python -m google.adk.cli web
```

1. Open **http://127.0.0.1:8000**
2. Select **reorder_agent** at the top left
3. Send: `Check my stock risks and draft purchase orders.`

The UI shows each tool call and the final risk table with draft purchase orders.

### Option C: Terminal demo (no Gemini needed)

```bash
python demo.py
```

Runs the same tools directly (live weather included) and prints the risk report and draft purchase orders in the terminal.

### Run the tests

```bash
python -m pip install pytest
python -m pytest -q
```

The tests check the risk math, the weather delay rules, the forecast, the sales CSV reader,
the currency risk (with fake rates) and that draft orders always wait for human approval.
They need no API key and no internet. GitHub Actions runs them on every push.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `pip.exe was blocked` (Windows policy) | Use `python -m pip ...` instead of `pip ...` |
| `adk` command blocked | Use `python -m google.adk.cli web` instead of `adk web` |
| `404 NOT_FOUND ... model is no longer available` | Change `model=` in `agent.py` to a current model from AI Studio |
| `503 UNAVAILABLE ... high demand` | Gemini is busy. The app already tries the backup models in `GEMINI_FALLBACK_MODELS`; if all are busy, wait a few minutes |
| `429 RESOURCE_EXHAUSTED` (free daily limit) | Add `GEMINI_MODEL=gemini-3.8-flash` (or another model) to `reorder_agent/.env` and restart |
| Chat keeps loading forever after restarting the server | Close the old tab and open http://127.0.0.1:8000 again (sessions reset on restart) |

---

## Roadmap

Everything planned for the course is done. Possible future work:

- Store inventory and sales in PostgreSQL with SQLAlchemy instead of the sample data
- FastAPI backend
- Deploy on Google Cloud Run with Secret Manager and Cloud Scheduler (today it runs on Railway)
