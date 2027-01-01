"""ReorderAI dashboard server.

Runs a local web dashboard on top of the ReorderAI agent tools:
live supplier weather, stock-out risk, draft purchase orders with
approve / reject, a what-if simulator and an AI assistant chat.

Run from the project root:   python app.py
Then open:                   http://localhost:8080

Only uses packages that are already installed with google-adk.
"""

import asyncio
import inspect
import json
import mimetypes
import os
import sys
import threading
import time
import uuid
import webbrowser
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent
WEB_DIR = ROOT / "web"

# Load the API key (and optional GEMINI_MODEL) before the agent is imported.
try:
    from dotenv import load_dotenv

    load_dotenv(ROOT / "reorder_agent" / ".env")
except ImportError:
    pass

from reorder_agent import agent as agent_module  # noqa: E402
from reorder_agent.agent import (  # noqa: E402
    AI_DRAFTS,
    FALLBACK_MODELS,
    INVENTORY,
    MODEL,
    TOOL_LOG,
    build_agents,
    calculate_risk,
    forecast_demand,
    get_commodity_price,
    get_currency_risk,
    get_supplier_news,
    get_weather_risk,
    read_sales,
    root_agent,
    sales_file,
)

# Windows sometimes maps .js to text/plain, so set the common types explicitly.
TYPES = {".html": "text/html", ".js": "text/javascript", ".css": "text/css",
         ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon"}

# The online version sets DISABLE_CHAT=1: the AI chat is off and no API key is needed.
CHAT_ENABLED = os.getenv("DISABLE_CHAT", "").strip() not in ("1", "true", "yes")

APP_NAME = "reorderai"
USER_ID = "demo-user"
CACHE_SECONDS = 600
MAX_BODY_BYTES = 2_000_000     # biggest request accepted
MAX_DISCARD_BYTES = 20_000_000  # bigger than this: hang up instead of reading it all

# ---------------------------------------------------------------
# Accounts (sign up / log in / Google) live in auth.py. They are only used when
# REQUIRE_LOGIN=1 (the online version). On your own laptop everything stays open.
# ---------------------------------------------------------------
import auth  # noqa: E402

LOGIN_MAX_FAILS = 5          # wrong logins allowed per visitor ...
LOGIN_WINDOW_SECONDS = 600   # ... within 10 minutes, then they must wait
_login_fails = {}            # visitor ip -> [times of failed logins / sign ups]
_auth_lock = threading.Lock()


def login_blocked(ip: str) -> bool:
    with _auth_lock:
        recent = [t for t in _login_fails.get(ip, []) if time.time() - t < LOGIN_WINDOW_SECONDS]
        _login_fails[ip] = recent
        return len(recent) >= LOGIN_MAX_FAILS


def note_login_fail(ip: str):
    with _auth_lock:
        _login_fails.setdefault(ip, []).append(time.time())


# ---------------------------------------------------------------
# Live data (weather + risk), cached so the page loads fast
# ---------------------------------------------------------------
_cache = {"time": 0.0, "data": None}
_cache_lock = threading.Lock()

# Purchase order decisions made by the human in the dashboard.
_orders = {}
_orders_lock = threading.Lock()

# Demo storms: supplier city -> extra shipping delay days (set from the app's
# "Simulate storm" button). Only changes the dashboard numbers, never real data.
_storms = {}
_storms_lock = threading.Lock()
STORM_DAYS = 3


def _forecast(product: dict) -> list:
    """7-day forecast for the supplier location (used for the mini charts)."""
    try:
        data = requests.get(
            "https://api.open-meteo.com/v1/forecast",
            params={
                "latitude": product["lat"],
                "longitude": product["lon"],
                "daily": "precipitation_sum,wind_speed_10m_max,temperature_2m_max,weather_code",
                "forecast_days": 7,
                "timezone": "auto",
            },
            timeout=10,
        ).json()["daily"]
        return [
            {
                "date": data["time"][i],
                "rain": data["precipitation_sum"][i],
                "wind": data["wind_speed_10m_max"][i],
                "temp": data["temperature_2m_max"][i],
                "code": data["weather_code"][i],
            }
            for i in range(len(data["time"]))
        ]
    except Exception:
        return []


# ---------------------------------------------------------------
# Exchange rates (display only). All prices in INVENTORY are in USD and all
# risk math stays in USD; the pages only convert the numbers they show.
# ---------------------------------------------------------------
RATES_SECONDS = 6 * 3600
RATES_URL = "https://open.er-api.com/v6/latest/USD"  # free, no API key
# Used when the rate service cannot be reached. Approximate, so the page says so.
FALLBACK_RATES = {  # snapshot of live rates on 2026-11-14
    "USD": 1, "EUR": 0.906, "GBP": 0.7564, "TRY": 50.37, "SAR": 3.75, "AED": 3.6725,
    "QAR": 3.64, "KWD": 0.3113, "EGP": 53.44, "JOD": 0.709, "IQD": 1514.27, "MAD": 9.8884,
    "INR": 94.29, "CNY": 6.6849, "BRL": 5.6483, "JPY": 159.8,
}
_rates = {"time": 0.0, "data": None}
_rates_lock = threading.Lock()


def get_rates() -> dict:
    """USD exchange rates for the currency picker, cached for 6 hours."""
    with _rates_lock:
        if _rates["data"] and time.time() - _rates["time"] < RATES_SECONDS:
            return _rates["data"]
        try:
            body = requests.get(RATES_URL, timeout=8).json()
            if body.get("result") != "success":
                raise ValueError("rate service error")
            rates = {code: body["rates"][code] for code in FALLBACK_RATES if code in body["rates"]}
            data = {"base": "USD", "rates": rates, "live": True,
                    "updated": body.get("time_last_update_utc", ""), "source": "open.er-api.com"}
        except Exception:
            data = {"base": "USD", "rates": FALLBACK_RATES, "live": False,
                    "updated": "", "source": "approximate built-in rates"}
        _rates.update(time=time.time(), data=data)
        return data


def _analyse(product: dict) -> dict:
    """Runs the same tools the agent uses for one product."""
    weather = get_weather_risk(product["supplier_city"])
    delay = weather.get("expected_delay_days", 0)
    risk = calculate_risk(product["stock"], product["daily_usage"], product["lead_time_days"], delay)
    return {
        **product,
        "weather": weather,
        "weather_ok": "error" not in weather,
        "forecast": _forecast(product),
        "demand": forecast_demand(product["name"]),
        "market": {
            "currency": get_currency_risk(product.get("currency", "USD")),
            "commodity": get_commodity_price(product.get("category", "")),
            "news": get_supplier_news(product["supplier_city"]),
        },
        "risk": risk,
        "order_value": round(risk["suggested_order_quantity"] * product.get("unit_cost", 0), 2),
    }


def build_dashboard(force: bool = False) -> dict:
    with _cache_lock:
        fresh = _cache["data"] and time.time() - _cache["time"] < CACHE_SECONDS
        if fresh and not force:
            data = _cache["data"]
        else:
            with ThreadPoolExecutor(max_workers=5) as pool:
                products = list(pool.map(_analyse, INVENTORY))
            data = {"products": products, "generated_at": datetime.now().isoformat(timespec="seconds")}
            _cache.update(time=time.time(), data=data)

    with _orders_lock:
        orders = dict(_orders)
    with _storms_lock:
        storms = dict(_storms)
    with agent_module._drafts_lock:
        drafts = dict(AI_DRAFTS)

    products = []
    for base in data["products"]:
        p = dict(base)  # copy, so the cached live data stays unchanged
        storm = storms.get(p["supplier_city"], 0)
        p["storm_days"] = storm
        if storm:
            # Demo "what if a storm hits": same Python risk function, more delay days.
            weather_delay = p["weather"].get("expected_delay_days", 0) if p["weather_ok"] else 0
            p["risk"] = calculate_risk(p["stock"], p["daily_usage"], p["lead_time_days"], weather_delay + storm)
            p["order_value"] = round(p["risk"]["suggested_order_quantity"] * p.get("unit_cost", 0), 2)
        # A draft saved by the procurement agent replaces the default suggestion.
        draft = drafts.get(p["name"])
        p["ai_draft"] = draft
        p["order_qty"] = draft["quantity"] if draft else p["risk"]["suggested_order_quantity"]
        if draft:
            p["order_value"] = draft["estimated_cost_usd"]
        decision = orders.get(p["name"])
        p["order_status"] = decision["status"] if decision else (
            "pending" if draft or p["risk"]["risk_level"] in ("HIGH", "MEDIUM") else "none")
        p["order_decided_at"] = decision["at"] if decision else None
        products.append(p)

    return {
        **data,
        "products": products,
        "model": MODEL,
        "ai_ready": CHAT_ENABLED and bool(os.getenv("GOOGLE_API_KEY")),
        "sales": sales_info(),
    }


def sales_info() -> dict:
    """Which sales file the forecast uses, and how much data is in it."""
    path = sales_file()
    sales = read_sales(path)
    days = sorted({d for rows in sales.values() for d, _ in rows})
    return {
        "file": path.name,
        "uploaded": path.parent != ROOT / "reorder_agent",
        "products": len(sales),
        "rows": sum(len(rows) for rows in sales.values()),
        "first_day": days[0].isoformat() if days else None,
        "last_day": days[-1].isoformat() if days else None,
    }


def save_sales(body: dict):
    """Admin upload of a sales export (CSV: date, product, units_sold), or "reset"
    to go back to the sample file. Returns (json, status code)."""
    target = Path(os.getenv("DATA_DIR") or ROOT / "data") / "sales_history.csv"
    if body.get("reset"):
        target.unlink(missing_ok=True)
    else:
        text = str(body.get("csv") or "")
        if not text.strip() or len(text) > 1_500_000:
            return {"error": "empty_or_too_big"}, 400
        target.parent.mkdir(parents=True, exist_ok=True)
        tmp = target.with_suffix(".tmp")
        tmp.write_text(text, encoding="utf-8")
        sales = read_sales(tmp)
        if not sales:
            tmp.unlink(missing_ok=True)
            return {"error": "bad_csv", "help": "Columns needed: date (YYYY-MM-DD), product, units_sold. "
                                                 "Product names must match the inventory."}, 400
        tmp.replace(target)
    with _cache_lock:
        _cache["time"] = 0.0  # recalculate the forecasts with the new data
    return {"ok": True, **sales_info()}, 200


# ---------------------------------------------------------------
# AI assistant (Google ADK runner on one background event loop)
# ---------------------------------------------------------------
_loop = asyncio.new_event_loop()
threading.Thread(target=_loop.run_forever, daemon=True).start()
_runners = {}  # model name -> ADK runner (a backup model gets its own set of agents)
_session_service = None


async def _maybe_await(value):
    return await value if inspect.isawaitable(value) else value


async def _chat(session_id: str, message: str, model: str = MODEL) -> dict:
    global _session_service
    from google.adk.runners import Runner
    from google.adk.sessions import InMemorySessionService
    from google.genai import types

    if _session_service is None:
        _session_service = InMemorySessionService()
    if model not in _runners:
        agent = root_agent if model == MODEL else build_agents(model)
        _runners[model] = Runner(agent=agent, app_name=APP_NAME, session_service=_session_service)
    _runner = _runners[model]

    session = await _maybe_await(
        _session_service.get_session(app_name=APP_NAME, user_id=USER_ID, session_id=session_id))
    if session is None:
        await _maybe_await(
            _session_service.create_session(app_name=APP_NAME, user_id=USER_ID, session_id=session_id))

    content = types.Content(role="user", parts=[types.Part(text=message)])
    tools, final_text, all_text = [], [], []
    TOOL_LOG.set(tools)  # every agent's tool calls are added to this list

    async for event in _runner.run_async(user_id=USER_ID, session_id=session_id, new_message=content):
        parts = event.content.parts if event.content and event.content.parts else []
        texts = [p.text for p in parts if getattr(p, "text", None) and not getattr(p, "thought", False)]
        all_text.extend(texts)
        if texts and event.is_final_response():
            final_text.extend(texts)

    reply = "\n".join(final_text or all_text).strip() or "I could not produce an answer. Please try again."
    return {"reply": reply, "tools": tools, "model": model}


def _friendly_error(err: Exception) -> str:
    text = str(err)
    if "429" in text or "RESOURCE_EXHAUSTED" in text:
        return ("The free Gemini quota for **" + MODEL + "** is used up for today. "
                "Set another model in `reorder_agent/.env`, e.g. `GEMINI_MODEL=gemini-3.8-flash`, "
                "and restart. The dashboard data above still works without AI.")
    if "503" in text or "UNAVAILABLE" in text or "504" in text:
        return "Gemini is very busy right now. Wait a few seconds and send your message again."
    if "API key" in text or "API_KEY" in text or "401" in text or "403" in text:
        return "The Gemini API key is missing or not valid. Check `GOOGLE_API_KEY` in `reorder_agent/.env`."
    return "The AI assistant hit an error: " + text[:300]


def chat(session_id: str, message: str) -> dict:
    if not CHAT_ENABLED:
        # Online version (DISABLE_CHAT=1): no Gemini calls, so no API key is needed or used.
        return {
            "reply": "The AI assistant is turned off in the online version. Everything else works: "
                     "stock, orders, the storm demo and the map. The chat runs on the owner's laptop.",
            "tools": [], "error": True,
        }
    # Try the main model first; if Google says it is busy or used up, try the backup models.
    started = time.time()
    last_error = None
    for model in [MODEL] + FALLBACK_MODELS:
        if time.time() - started > 150:
            break  # do not keep the visitor waiting for minutes
        try:
            future = asyncio.run_coroutine_threadsafe(_chat(session_id, message, model), _loop)
            return future.result(timeout=200)
        except Exception as err:  # noqa: BLE001
            last_error = err
            text = str(err)
            if not any(code in text for code in ("503", "UNAVAILABLE", "504", "429", "RESOURCE_EXHAUSTED")):
                break  # a real error: another model would not help
            print("  %s is busy, trying the next model" % model, flush=True)
    return {"reply": _friendly_error(last_error), "tools": [], "error": True}


# ---------------------------------------------------------------
# HTTP server
# ---------------------------------------------------------------
class Handler(BaseHTTPRequestHandler):
    # Keep connections open between requests. Tunnels (VS Code port forwarding) get stuck
    # when every file needs a new connection. Every response sends Content-Length, so this is safe.
    protocol_version = "HTTP/1.1"
    timeout = 60  # close idle connections after a minute

    def log_message(self, fmt, *args):  # keep the terminal clean
        if "/api/" in (str(args[0]) if args else ""):
            sys.stdout.write("  " + (fmt % args) + "\n")

    def _send(self, code: int, body: bytes, content_type: str, cookie: str = None):
        self.send_response(code)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if cookie:
            self.send_header("Set-Cookie", cookie)
        self.end_headers()
        self.wfile.write(body)

    def _json(self, data, code: int = 200, cookie: str = None):
        self._send(code, json.dumps(data).encode("utf-8"), "application/json; charset=utf-8", cookie)

    # ---- who is asking ----
    def _client_ip(self) -> str:
        # Behind a tunnel or proxy the real visitor address is the last X-Forwarded-For entry
        # (added by the proxy itself, so a visitor cannot fake it).
        forwarded = self.headers.get("X-Forwarded-For")
        if forwarded:
            return forwarded.split(",")[-1].strip()
        return self.client_address[0]

    def _user(self):
        """The logged-in account (a database row), or None."""
        if not auth.ACCOUNTS_ENABLED:
            return None
        # Read the cookie header by hand: Python's SimpleCookie gives up on the whole header
        # when another cookie (like Google's "g_state" JSON) has unusual characters.
        for part in self.headers.get("Cookie", "").split(";"):
            name, _, value = part.strip().partition("=")
            if name == auth.COOKIE_NAME and value:
                return auth.user_from_session(value.strip('"'))
        return None

    def _is_admin(self, user=None) -> bool:
        if not auth.ACCOUNTS_ENABLED:
            return True  # your own laptop: no login, everything open
        return auth.is_admin(user if user is not None else self._user())

    def _cookie(self, value: str, max_age: int) -> str:
        cookie = "%s=%s; Path=/; HttpOnly; SameSite=Lax; Max-Age=%d" % (auth.COOKIE_NAME, value, max_age)
        if self.headers.get("X-Forwarded-Proto", "") == "https":
            cookie += "; Secure"  # only sent over HTTPS
        return cookie

    def _me(self, user=None) -> dict:
        if not auth.ACCOUNTS_ENABLED:
            return {"accounts": False, "logged_in": True, "user": None, "admin": True,
                    "auth_required": False, "google_client_id": "", "chat_limit": None, "chat_left": None}
        user = user if user is not None else self._user()
        admin = auth.is_admin(user)
        limited = bool(user) and not admin
        return {
            "accounts": True,
            "auth_required": True,
            "logged_in": bool(user),
            "user": auth.public_user(user),
            "admin": admin,
            "google_client_id": auth.GOOGLE_CLIENT_ID,
            "chat_limit": auth.CHAT_DAILY_LIMIT if limited else None,
            "chat_left": auth.chat_left(user) if limited else None,
        }

    def _body(self):
        """The JSON object sent by the page ({} if nothing was sent).
        A bad request gets an error answer here, and None is returned."""
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = -1
        if length < 0:
            self.close_connection = True  # we cannot know where the next request starts
            self._json({"error": "bad input"}, 400)
            return None
        if length > MAX_BODY_BYTES:
            # Read and throw away the data first: a browser that is still sending would
            # otherwise see a broken connection instead of this error.
            self.close_connection = True
            left = min(length, MAX_DISCARD_BYTES)
            while left > 0:
                chunk = self.rfile.read(min(left, 65536))
                if not chunk:
                    break
                left -= len(chunk)
            self._json({"error": "empty_or_too_big"}, 413)
            return None
        if not length:
            return {}
        try:
            body = json.loads(self.rfile.read(length).decode("utf-8"))
        except ValueError:
            body = None
        if not isinstance(body, dict):
            self._json({"error": "bad input"}, 400)
            return None
        return body

    def _logged_in_response(self, user):
        cookie = self._cookie(auth.make_session(user), auth.SESSION_DAYS * 86400)
        return self._json({"ok": True, **self._me(user)}, cookie=cookie)

    def do_GET(self):
        path = self.path.split("?")[0]
        host = self.headers.get("Host", "")
        if host.startswith("127.0.0.1:") and not path.startswith("/api/"):
            # Same app, but the browser keeps a separate login for each address: use one.
            self.send_response(302)
            self.send_header("Location", "http://localhost:" + host.split(":", 1)[1] + self.path)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if path == "/api/dashboard":
            user = self._user()
            if auth.ACCOUNTS_ENABLED and not user:
                return self._json({"error": "login_required", **self._me(user)}, 401)
            return self._json({**build_dashboard(force="refresh=1" in self.path), **self._me(user)})
        if path == "/api/me":
            return self._json(self._me())
        if path == "/api/orders/history":
            if auth.ACCOUNTS_ENABLED and not self._user():
                return self._json({"error": "login_required"}, 401)
            return self._json({"history": auth.order_history()})
        if path == "/api/admin/users":
            user = self._user()
            if not auth.ACCOUNTS_ENABLED:
                return self._json({"error": "accounts_off"}, 404)
            if not self._is_admin(user):
                return self._json({"error": "admin_only"}, 403)
            return self._json(auth.list_users())
        if path == "/api/rates":
            return self._json(get_rates())
        if path == "/api/sales":
            if auth.ACCOUNTS_ENABLED and not self._user():
                return self._json({"error": "login_required"}, 401)
            return self._json(sales_info())
        if path == "/":
            path = "/index.html"
        if path == "/mobile":
            path = "/mobile.html"
        file = (WEB_DIR / path.lstrip("/")).resolve()
        if WEB_DIR not in file.parents or not file.is_file():
            return self._send(404, b"Not found", "text/plain")
        ctype = TYPES.get(file.suffix) or mimetypes.guess_type(file.name)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype.endswith("javascript"):
            ctype += "; charset=utf-8"
        return self._send(200, file.read_bytes(), ctype)

    def do_POST(self):
        path = self.path.split("?")[0]
        body = self._body()
        if body is None:
            return None  # the error was already sent

        if path == "/api/simulate":
            try:
                result = calculate_risk(
                    int(body["stock"]), int(body["daily_usage"]),
                    int(body["lead_time_days"]), int(body.get("delay", 0)))
                return self._json(result)
            except (KeyError, ValueError, TypeError):
                return self._json({"error": "bad input"}, 400)

        # ---- accounts ----
        if path.startswith("/api/auth/"):
            if not auth.ACCOUNTS_ENABLED:
                return self._json({"ok": True, **self._me()})
            if path == "/api/auth/logout":
                logged_out = {"ok": True, "accounts": True, "auth_required": True, "logged_in": False,
                              "user": None, "admin": False, "google_client_id": auth.GOOGLE_CLIENT_ID,
                              "chat_limit": None, "chat_left": None}
                return self._json(logged_out, cookie=self._cookie("", 0))
            ip = self._client_ip()
            if login_blocked(ip):
                return self._json({"error": "too_many", "wait_minutes": LOGIN_WINDOW_SECONDS // 60}, 429)
            if path == "/api/auth/signup":
                user, error = auth.signup(body.get("email"), str(body.get("password") or ""), body.get("name"))
            elif path == "/api/auth/login":
                user, error = auth.login(body.get("email"), str(body.get("password") or ""))
            elif path == "/api/auth/google":
                user, error = auth.google_login(str(body.get("credential") or ""))
            else:
                return self._json({"error": "not found"}, 404)
            if error:
                if error in ("wrong_login", "google_failed"):
                    note_login_fail(ip)
                    time.sleep(1)  # slows down password guessing
                return self._json({"error": error}, 400 if error != "wrong_login" else 401)
            return self._logged_in_response(user)

        # Everything below needs a logged-in account (when accounts are on).
        user = self._user()
        if auth.ACCOUNTS_ENABLED and not user:
            return self._json({"error": "login_required"}, 401)

        # Changing orders and the storm demo is for admins only.
        if path in ("/api/orders", "/api/storm", "/api/sales") and not self._is_admin(user):
            return self._json({"error": "admin_only"}, 403)

        if path == "/api/me/name":
            if not auth.ACCOUNTS_ENABLED:
                return self._json({"error": "accounts_off"}, 400)
            changed, err = auth.set_name(user, body.get("name"))
            if err:
                return self._json({"error": err}, 400)
            return self._json({"ok": True, **self._me(changed)})

        if path == "/api/orders":
            name, action = body.get("name"), body.get("action")
            if name not in {p["name"] for p in INVENTORY} or action not in ("approve", "reject", "reset"):
                return self._json({"error": "bad input"}, 400)
            with _orders_lock:
                if action == "reset":
                    _orders.pop(name, None)
                else:
                    _orders[name] = {
                        "status": "approved" if action == "approve" else "rejected",
                        "at": datetime.now().strftime("%H:%M"),
                    }
            # Save the decision in the order history (same numbers the dashboard shows).
            product = next((p for p in build_dashboard()["products"] if p["name"] == name), None)
            if product:
                who = auth.public_user(user)["name"] if user else "Admin"
                auth.log_order(name, {"approve": "approved", "reject": "rejected", "reset": "undone"}[action],
                               product["order_qty"], product["order_value"],
                               product["risk"]["risk_level"], who)
            return self._json({"ok": True})

        if path == "/api/sales":
            return self._json(*save_sales(body))

        if path == "/api/storm":
            city, on = body.get("city"), bool(body.get("on"))
            if city not in {p["supplier_city"] for p in INVENTORY}:
                return self._json({"error": "bad input"}, 400)
            with _storms_lock:
                if on:
                    _storms[city] = STORM_DAYS
                else:
                    _storms.pop(city, None)
            return self._json({"ok": True, "city": city, "storm_days": STORM_DAYS if on else 0})

        if path == "/api/chat":
            message = (body.get("message") or "").strip()
            if not message:
                return self._json({"error": "empty message"}, 400)
            limited = CHAT_ENABLED and auth.ACCOUNTS_ENABLED and not self._is_admin(user)
            if limited and not auth.use_chat_message(user):
                return self._json({
                    "reply": "You have used your %d free AI messages for today. They reset tomorrow." % auth.CHAT_DAILY_LIMIT,
                    "tools": [], "error": True, "limit": True, "chat_left": 0,
                })
            result = chat(body.get("session_id") or uuid.uuid4().hex, message)
            if limited:
                result["chat_left"] = auth.chat_left(user)
            return self._json(result)

        return self._json({"error": "not found"}, 404)


def main():
    port = int(os.getenv("PORT", "8080"))
    # 127.0.0.1 = only this computer (default). VS Code port forwarding still works with it,
    # because the tunnel connects from this computer.
    host = os.getenv("HOST", "127.0.0.1")
    for candidate in range(port, port + 10):
        try:
            server = ThreadingHTTPServer((host, candidate), Handler)
            break
        except OSError:
            continue
    else:
        sys.exit("No free port found between %d and %d." % (port, port + 9))

    url = "http://localhost:%d" % server.server_address[1]
    print("")
    print("  ReorderAI dashboard is running")
    print("  Open: " + url)
    print("  Phone app: " + url + "/mobile")
    if auth.ACCOUNTS_ENABLED:
        print("  Accounts: login required (admins: %d, Google sign-in: %s)"
              % (len(auth.ADMIN_EMAILS), "on" if auth.GOOGLE_CLIENT_ID else "off"))
    if CHAT_ENABLED:
        print("  AI model: " + MODEL + ("" if os.getenv("GOOGLE_API_KEY") else "  (no API key found)"))
    else:
        print("  AI chat: turned off (DISABLE_CHAT=1)")
    print("  Press Ctrl+C to stop")
    print("")
    if "--no-browser" not in sys.argv:
        start = url + "/mobile" if "--mobile" in sys.argv else url
        threading.Timer(1.0, lambda: webbrowser.open(start)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n  Stopped.")


if __name__ == "__main__":
    main()
