import os
import random
from datetime import date, timedelta

import requests
from google.adk.agents import Agent

# ---------------------------------------------------------------
# 1. INVENTORY DATABASE (sample data, will move to Cloud SQL next sprint)
# ---------------------------------------------------------------
INVENTORY = [
    {"name": "Olive Oil 5L", "category": "oil", "stock": 40, "daily_usage": 10, "lead_time_days": 3,
     "unit_cost": 18.5, "supplier": "Ege Olive Co.", "supplier_city": "Izmir", "lat": 38.42, "lon": 27.14},
    {"name": "Rice 25kg", "category": "grain", "stock": 200, "daily_usage": 15, "lead_time_days": 10,
     "unit_cost": 32.0, "supplier": "Basmati Exports", "supplier_city": "Mumbai", "lat": 19.08, "lon": 72.88},
    {"name": "Coffee Beans 1kg", "category": "coffee", "stock": 20, "daily_usage": 10, "lead_time_days": 7,
     "unit_cost": 14.0, "supplier": "Santos Roasters", "supplier_city": "Sao Paulo", "lat": -23.55, "lon": -46.63},
    {"name": "Packaging Boxes", "category": "box", "stock": 500, "daily_usage": 40, "lead_time_days": 5,
     "unit_cost": 0.8, "supplier": "Pearl River Pack", "supplier_city": "Shanghai", "lat": 31.23, "lon": 121.47},
    {"name": "Flour 50kg", "category": "flour", "stock": 120, "daily_usage": 12, "lead_time_days": 4,
     "unit_cost": 27.0, "supplier": "Hanse Mills", "supplier_city": "Hamburg", "lat": 53.55, "lon": 9.99},
]


# ---------------------------------------------------------------
# 2. TOOL: read inventory
# ---------------------------------------------------------------
def get_inventory() -> list:
    """Returns all products with their current stock, daily usage,
    supplier lead time in days, unit cost, supplier name and supplier city."""
    return INVENTORY


# ---------------------------------------------------------------
# 3. TOOL: weather risk for a supplier city
# ---------------------------------------------------------------
def get_weather_risk(city: str) -> dict:
    """Checks the 7-day weather forecast for a supplier city and estimates
    how many extra days of shipping delay bad weather could cause."""
    try:
        geo = requests.get(
            "https://geocoding-api.open-meteo.com/v1/search",
            params={"name": city, "count": 1},
            timeout=10,
        ).json()

        if not geo.get("results"):
            return {"city": city, "error": "City not found"}

        lat = geo["results"][0]["latitude"]
        lon = geo["results"][0]["longitude"]

        weather = requests.get(
            "https://api.open-meteo.com/v1/forecast",
            params={
                "latitude": lat,
                "longitude": lon,
                "daily": "precipitation_sum,wind_speed_10m_max",
                "forecast_days": 7,
            },
            timeout=10,
        ).json()

        max_rain = max(weather["daily"]["precipitation_sum"])
        max_wind = max(weather["daily"]["wind_speed_10m_max"])

        return {
            "city": city,
            "max_rain_mm": max_rain,
            "max_wind_kmh": max_wind,
            "expected_delay_days": delay_from_weather(max_rain, max_wind),
        }
    except Exception as e:
        return {"city": city, "error": str(e)}


def delay_from_weather(max_rain: float, max_wind: float) -> int:
    """Rule: heavy rain or strong wind slows shipping down."""
    if max_rain > 20 or max_wind > 50:
        return 3
    if max_rain > 10 or max_wind > 35:
        return 1
    return 0


# ---------------------------------------------------------------
# 4. TOOL: calculate stock-out risk (math in Python, not the LLM)
# ---------------------------------------------------------------
def calculate_risk(stock: int, daily_usage: int, lead_time_days: int, expected_delay_days: int) -> dict:
    """Calculates how many days of stock are left and compares it with
    the total time a new order would take to arrive. Returns a risk level
    (HIGH, MEDIUM, LOW) and a suggested order quantity."""
    days_left = stock / daily_usage if daily_usage else 999
    arrival_days = lead_time_days + expected_delay_days

    if days_left < arrival_days:
        risk = "HIGH"
    elif days_left < arrival_days + 3:
        risk = "MEDIUM"
    else:
        risk = "LOW"

    suggested_qty = max(0, int(daily_usage * (arrival_days + 14) - stock))

    return {
        "days_of_stock_left": round(days_left, 1),
        "days_until_new_order_arrives": arrival_days,
        "risk_level": risk,
        "suggested_order_quantity": suggested_qty,
    }


# ---------------------------------------------------------------
# 5. TOOL: demand forecast (math in Python, not the LLM)
# ---------------------------------------------------------------
HISTORY_DAYS = 28
# Some products sell more on weekends, some less (Mon=0 ... Sun=6).
WEEKEND_FACTOR = {"coffee": 1.25, "flour": 1.15, "oil": 1.1, "grain": 0.95, "box": 0.7}


def usage_history(product_name: str) -> list:
    """Sample daily usage for the last 28 days. Until real sales data is connected
    (Cloud SQL), it is simulated around the product's daily_usage, always the same
    for the same day, with a weekend pattern and a small trend."""
    product = next((p for p in INVENTORY if p["name"].lower() == product_name.lower()), None)
    if product is None:
        return []
    base = product["daily_usage"]
    weekend = WEEKEND_FACTOR.get(product.get("category"), 1.0)
    rng = random.Random(product["name"] + date.today().isoformat())
    trend = rng.uniform(-0.12, 0.18)  # whole month: -12% ... +18%
    history = []
    for i in range(HISTORY_DAYS):
        day = date.today() - timedelta(days=HISTORY_DAYS - i)
        factor = weekend if day.weekday() >= 5 else 1.0
        growth = 1 + trend * (i - HISTORY_DAYS) / HISTORY_DAYS  # ends at today's level
        value = base * factor * growth * rng.uniform(0.85, 1.15)
        history.append({"date": day.isoformat(), "units": max(0, round(value))})
    return history


def forecast_demand(product_name: str) -> dict:
    """Forecasts how many units of one product will be used in the next 7 days.
    Uses the last 28 days of usage: the average for each weekday, adjusted by the
    trend (last 14 days compared with the 14 days before). Returns the daily
    forecast, the 7-day total, the trend in percent and the days of stock left
    at the forecast usage."""
    history = usage_history(product_name)
    if not history:
        return {"product": product_name, "error": "Product not found"}
    product = next(p for p in INVENTORY if p["name"].lower() == product_name.lower())
    units = [h["units"] for h in history]
    recent, before = sum(units[-14:]), sum(units[:14])
    trend = (recent - before) / before if before else 0.0
    trend = max(-0.3, min(0.3, trend))  # keep it sensible
    by_weekday = {}
    for h in history:
        by_weekday.setdefault(date.fromisoformat(h["date"]).weekday(), []).append(h["units"])
    forecast = []
    for i in range(1, 8):
        day = date.today() + timedelta(days=i - 1)
        same_day = by_weekday.get(day.weekday()) or units
        value = sum(same_day) / len(same_day) * (1 + trend / 2)
        forecast.append({"date": day.isoformat(), "units": round(value)})
    total = sum(f["units"] for f in forecast)
    avg = total / 7
    return {
        "product": product["name"],
        "history": history,
        "forecast": forecast,
        "next_7_days_total": total,
        "forecast_daily_average": round(avg, 1),
        "planned_daily_usage": product["daily_usage"],
        "trend_percent": round(trend * 100),
        "days_of_stock_left_at_forecast": round(product["stock"] / avg, 1) if avg else 999,
        "note": "Based on sample usage history until real sales data is connected.",
    }


# ---------------------------------------------------------------
# 6. THE AGENT
# ---------------------------------------------------------------
# The model can be changed in reorder_agent/.env with GEMINI_MODEL=...
# (useful when the free daily quota of one model is used up).
MODEL = os.getenv("GEMINI_MODEL", "gemini-3.6-flash")

root_agent = Agent(
    name="reorder_monitor_agent",
    model=MODEL,
    description="Monitors inventory and external risks to prevent stock shortages.",
    instruction="""
You are ReorderAI, an assistant that helps small businesses avoid stock shortages.

When the user asks you to check stock or risks:
1. Call get_inventory to get all products.
2. For each product, call get_weather_risk with its supplier_city.
3. For each product, call calculate_risk using its stock, daily_usage,
   lead_time_days and the expected_delay_days from the weather result
   (use 0 if the weather check returned an error).
4. Show a short table: product, days of stock left, weather delay, risk level.
5. For every HIGH or MEDIUM risk product, write a draft purchase order:
   - Product, supplier, supplier city, suggested quantity, estimated cost
     (quantity x unit_cost), risk level, short reason.
   - Clearly mark it: "STATUS: AWAITING HUMAN APPROVAL".
6. Never say an order was placed. You only draft orders; a human approves them.

When the user asks about future demand, sales trends or how much will be used
next week, call forecast_demand for the product(s). Say the forecast is based on
sample usage history.

For other questions (one product, one city, what-if scenarios), call only the
tools you need. Keep answers clear and short.
""",
    tools=[get_inventory, get_weather_risk, calculate_risk, forecast_demand],
)
