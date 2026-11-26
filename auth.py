"""User accounts for ReorderAI: sign up, log in (email + password or Google) and sessions.

Only used when REQUIRE_LOGIN=1 (set it before sharing the app with a public link).
Without it the app stays open with no login, like before.

How it works, in short:
- Accounts are stored in a small SQLite database (built into Python) in DATA_DIR.
  By default DATA_DIR is the data/ folder (kept out of git).
- Passwords are never stored. We store a scrypt hash with a random salt.
- "Sign in with Google": the browser gets a signed ID token from Google; the server checks
  it with google-auth (installed with google-adk) against GOOGLE_CLIENT_ID.
- After logging in, the browser keeps a signed, HttpOnly cookie (user id + expiry).
- Admins are the emails listed in ADMIN_EMAILS. Only they can approve orders or run storms.
- Each normal user gets CHAT_DAILY_LIMIT AI messages per day (admins: no limit).
"""

import hashlib
import hmac
import os
import re
import secrets
import sqlite3
import threading
import time
from datetime import datetime, timezone
from pathlib import Path

ACCOUNTS_ENABLED = os.getenv("REQUIRE_LOGIN", "").strip().lower() in ("1", "true", "yes")
ADMIN_EMAILS = {e.strip().lower() for e in os.getenv("ADMIN_EMAILS", "").split(",") if e.strip()}
GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID", "").strip()
CHAT_DAILY_LIMIT = int(os.getenv("CHAT_DAILY_LIMIT", "3"))
DATA_DIR = Path(os.getenv("DATA_DIR") or Path(__file__).resolve().parent / "data")

COOKIE_NAME = "ra_session"
SESSION_DAYS = 7
MIN_PASSWORD = 8
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

_lock = threading.Lock()
_conn = None
_secret = None


# ---------------------------------------------------------------
# Database
# ---------------------------------------------------------------
def _db() -> sqlite3.Connection:
    global _conn
    if _conn is None:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        _conn = sqlite3.connect(DATA_DIR / "reorderai.db", check_same_thread=False)
        _conn.row_factory = sqlite3.Row
        _conn.executescript("""
            CREATE TABLE IF NOT EXISTS users (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                email       TEXT UNIQUE NOT NULL,
                name        TEXT NOT NULL DEFAULT '',
                pw_hash     TEXT,              -- NULL for Google-only accounts
                google_sub  TEXT UNIQUE,       -- Google's id for the account
                created_at  TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS chat_use (
                user_id INTEGER NOT NULL,
                day     TEXT NOT NULL,
                count   INTEGER NOT NULL,
                PRIMARY KEY (user_id, day)
            );
            CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS order_log (     -- every approve / reject / undo, for the history
                id         INTEGER PRIMARY KEY AUTOINCREMENT,
                at         TEXT NOT NULL,              -- UTC time, ISO format
                product    TEXT NOT NULL,
                action     TEXT NOT NULL,              -- approved, rejected, undone
                quantity   INTEGER NOT NULL,
                value_usd  REAL NOT NULL,
                risk_level TEXT NOT NULL,
                by_name    TEXT NOT NULL
            );
        """)
        _conn.commit()
    return _conn


def _session_secret() -> bytes:
    """Secret that signs the login cookies. Kept in the database so logins survive restarts."""
    global _secret
    if _secret is None:
        env = os.getenv("SESSION_SECRET")
        if env:
            _secret = env.encode("utf-8")
        else:
            with _lock:
                row = _db().execute("SELECT value FROM settings WHERE key='session_secret'").fetchone()
                if row is None:
                    value = secrets.token_hex(32)
                    _db().execute("INSERT INTO settings(key, value) VALUES('session_secret', ?)", (value,))
                    _db().commit()
                else:
                    value = row["value"]
            _secret = value.encode("utf-8")
    return _secret


# ---------------------------------------------------------------
# Passwords (scrypt: slow on purpose, so stolen hashes are hard to crack)
# ---------------------------------------------------------------
def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=2 ** 14, r=8, p=1, dklen=32)
    return "scrypt$%s$%s" % (salt.hex(), digest.hex())


def check_password(password: str, stored: str) -> bool:
    try:
        _, salt_hex, digest_hex = stored.split("$")
        digest = hashlib.scrypt(password.encode("utf-8"), salt=bytes.fromhex(salt_hex), n=2 ** 14, r=8, p=1, dklen=32)
        return hmac.compare_digest(digest.hex(), digest_hex)
    except (ValueError, AttributeError):
        return False


_DUMMY_HASH = None


def _dummy_check(password: str):
    """Same work as a real check, so the answer time does not reveal if an email exists."""
    global _DUMMY_HASH
    if _DUMMY_HASH is None:
        _DUMMY_HASH = hash_password(secrets.token_hex(8))
    check_password(password, _DUMMY_HASH)


# ---------------------------------------------------------------
# Users
# ---------------------------------------------------------------
def _row(query: str, args=()):
    with _lock:
        return _db().execute(query, args).fetchone()


def user_by_id(user_id: int):
    return _row("SELECT * FROM users WHERE id=?", (user_id,))


def _create_user(email: str, name: str, pw_hash=None, google_sub=None):
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    with _lock:
        cur = _db().execute(
            "INSERT INTO users(email, name, pw_hash, google_sub, created_at) VALUES(?,?,?,?,?)",
            (email, name, pw_hash, google_sub, now))
        _db().commit()
        return _db().execute("SELECT * FROM users WHERE id=?", (cur.lastrowid,)).fetchone()


def is_admin(user) -> bool:
    """Admin = email on the ADMIN_EMAILS list AND proven by Google sign-in.
    A password sign-up does not prove that someone owns the email address, so it can never
    give admin rights (otherwise anyone could sign up with the admin's email)."""
    return bool(user) and bool(user["google_sub"]) and user["email"].lower() in ADMIN_EMAILS


def public_user(user):
    if not user:
        return None
    return {"email": user["email"], "name": user["name"] or user["email"].split("@")[0],
            "google": bool(user["google_sub"])}


def signup(email: str, password: str, name: str):
    """Returns (user, error). Error codes: bad_email, short_password, email_taken."""
    email = (email or "").strip().lower()
    name = (name or "").strip()[:60]
    if not EMAIL_RE.match(email) or len(email) > 200:
        return None, "bad_email"
    if len(password or "") < MIN_PASSWORD:
        return None, "short_password"
    if _row("SELECT id FROM users WHERE email=?", (email,)):
        return None, "email_taken"
    try:
        return _create_user(email, name, pw_hash=hash_password(password)), None
    except sqlite3.IntegrityError:
        return None, "email_taken"


def login(email: str, password: str):
    """Returns (user, error). One error for both "no such email" and "wrong password"."""
    email = (email or "").strip().lower()
    user = _row("SELECT * FROM users WHERE email=?", (email,))
    if not user or not user["pw_hash"]:
        _dummy_check(password or "")
        return None, "wrong_login"
    if not check_password(password or "", user["pw_hash"]):
        return None, "wrong_login"
    return user, None


def google_login(credential: str):
    """Check a Google ID token and log in (creating the account the first time).
    Returns (user, error). Error codes: google_off, google_failed, google_unverified."""
    if not GOOGLE_CLIENT_ID:
        return None, "google_off"
    try:
        from google.auth.transport import requests as google_requests
        from google.oauth2 import id_token
        info = id_token.verify_oauth2_token(credential, google_requests.Request(), GOOGLE_CLIENT_ID)
    except Exception:  # noqa: BLE001  (bad, expired or forged token)
        return None, "google_failed"
    if not info.get("email") or not info.get("email_verified"):
        return None, "google_unverified"
    email, sub = info["email"].strip().lower(), info["sub"]
    name = (info.get("name") or "").strip()[:60]

    user = _row("SELECT * FROM users WHERE google_sub=?", (sub,))
    if user:
        return user, None
    user = _row("SELECT * FROM users WHERE email=?", (email,))
    if user:
        # Someone signed up with this email using a password before. Google has now proven who
        # really owns the email, so link the account to Google and REMOVE the old password:
        # whoever chose it may not be the owner (protects against account pre-hijacking).
        with _lock:
            _db().execute("UPDATE users SET google_sub=?, pw_hash=NULL, "
                          "name=CASE WHEN name='' THEN ? ELSE name END WHERE id=?",
                          (sub, name, user["id"]))
            _db().commit()
        return user_by_id(user["id"]), None
    return _create_user(email, name, google_sub=sub), None


# ---------------------------------------------------------------
# Sessions (signed cookie: "<user id>.<expiry>.<signature>")
# ---------------------------------------------------------------
def make_session(user) -> str:
    payload = "%d.%d" % (user["id"], int(time.time()) + SESSION_DAYS * 86400)
    sig = hmac.new(_session_secret(), payload.encode("utf-8"), "sha256").hexdigest()
    return payload + "." + sig


def user_from_session(token: str):
    try:
        user_id, expires, sig = token.split(".")
        good = hmac.new(_session_secret(), ("%s.%s" % (user_id, expires)).encode("utf-8"), "sha256").hexdigest()
        if not hmac.compare_digest(sig, good) or int(expires) < time.time():
            return None
        return user_by_id(int(user_id))
    except (ValueError, AttributeError):
        return None


# ---------------------------------------------------------------
# AI chat: messages per user per day
# ---------------------------------------------------------------
def _today() -> str:
    return datetime.now(timezone.utc).date().isoformat()


def chat_left(user) -> int:
    row = _row("SELECT count FROM chat_use WHERE user_id=? AND day=?", (user["id"], _today()))
    return max(0, CHAT_DAILY_LIMIT - (row["count"] if row else 0))


def use_chat_message(user) -> bool:
    """Count one AI message. False when the user's daily limit is reached."""
    with _lock:
        row = _db().execute("SELECT count FROM chat_use WHERE user_id=? AND day=?",
                            (user["id"], _today())).fetchone()
        used = row["count"] if row else 0
        if used >= CHAT_DAILY_LIMIT:
            return False
        _db().execute("INSERT INTO chat_use(user_id, day, count) VALUES(?,?,1) "
                      "ON CONFLICT(user_id, day) DO UPDATE SET count = count + 1", (user["id"], _today()))
        _db().commit()
        return True


# ---------------------------------------------------------------
# Order history: every human decision is saved (also without accounts)
# ---------------------------------------------------------------
def log_order(product: str, action: str, quantity: int, value_usd: float, risk_level: str, by_name: str):
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    with _lock:
        _db().execute(
            "INSERT INTO order_log(at, product, action, quantity, value_usd, risk_level, by_name) VALUES(?,?,?,?,?,?,?)",
            (now, product, action, int(quantity), float(value_usd), risk_level, by_name))
        _db().commit()


def order_history(limit: int = 200) -> list:
    """Newest first."""
    with _lock:
        rows = _db().execute("SELECT * FROM order_log ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
    return [dict(r) for r in rows]


# ---------------------------------------------------------------
# Admin overview: who signed up and how much AI they used today
# ---------------------------------------------------------------
def list_users() -> dict:
    today = _today()
    with _lock:
        rows = _db().execute(
            "SELECT u.*, COALESCE(c.count, 0) AS chat_today FROM users u "
            "LEFT JOIN chat_use c ON c.user_id = u.id AND c.day = ? ORDER BY u.id DESC", (today,)).fetchall()
    users = [{
        "name": r["name"] or r["email"].split("@")[0],
        "email": r["email"],
        "method": "google" if r["google_sub"] else "email",
        "admin": is_admin(r),
        "created_at": r["created_at"],
        "chat_today": r["chat_today"],
    } for r in rows]
    return {
        "users": users,
        "total": len(users),
        "new_today": sum(1 for u in users if u["created_at"][:10] == today),
        "chat_today": sum(u["chat_today"] for u in users),
        "chat_limit": CHAT_DAILY_LIMIT,
    }


def set_name(user, name: str):
    """Change the name the app shows. Returns (user, error). Error: bad_name."""
    name = " ".join((name or "").split())[:40]
    if not name:
        return None, "bad_name"
    with _lock:
        _db().execute("UPDATE users SET name=? WHERE id=?", (name, user["id"]))
        _db().commit()
    return user_by_id(user["id"]), None
