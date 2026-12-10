"""Tests for the agent tools. They run offline: no Gemini and no internet calls."""

from reorder_agent import agent
from reorder_agent.agent import (
    AI_DRAFTS,
    INVENTORY,
    calculate_risk,
    delay_from_weather,
    draft_purchase_order,
    forecast_demand,
    get_currency_risk,
    read_sales,
)


def product(name):
    return next(p for p in INVENTORY if p["name"] == name)


# ---- sample inventory and risk ----

def test_coffee_beans_is_high_risk_for_the_demo():
    p = product("Coffee Beans 1kg")
    result = calculate_risk(p["stock"], p["daily_usage"], p["lead_time_days"], 0)
    assert result["risk_level"] == "HIGH"
    assert result["suggested_order_quantity"] > 0


def test_weather_delay_rules():
    assert delay_from_weather(0, 0) == 0
    assert delay_from_weather(12, 0) == 1     # rain over 10 mm
    assert delay_from_weather(0, 40) == 1     # wind over 35 km/h
    assert delay_from_weather(25, 0) == 3     # heavy rain
    assert delay_from_weather(0, 60) == 3     # storm wind


def test_weather_delay_can_raise_the_risk():
    p = product("Olive Oil 5L")  # 4 days of stock, 3 days lead time
    calm = calculate_risk(p["stock"], p["daily_usage"], p["lead_time_days"], 0)
    storm = calculate_risk(p["stock"], p["daily_usage"], p["lead_time_days"], 3)
    assert calm["risk_level"] == "MEDIUM"
    assert storm["risk_level"] == "HIGH"


# ---- purchase order drafts (human in the loop) ----

def test_draft_order_waits_for_human_approval():
    AI_DRAFTS.clear()
    result = draft_purchase_order("Coffee Beans 1kg", 220, "test")
    assert result["status"] == "AWAITING HUMAN APPROVAL"
    assert "NOT ordered" in result["note"]
    assert result["estimated_cost_usd"] == 220 * 14.0   # cost calculated in Python
    assert AI_DRAFTS["Coffee Beans 1kg"]["quantity"] == 220
    AI_DRAFTS.clear()


def test_draft_order_rejects_bad_input():
    AI_DRAFTS.clear()
    assert "error" in draft_purchase_order("Unknown product", 10, "test")
    assert "error" in draft_purchase_order("Coffee Beans 1kg", 0, "test")
    assert "error" in draft_purchase_order("Coffee Beans 1kg", -5, "test")
    assert "error" in draft_purchase_order("Coffee Beans 1kg", "ten", "test")
    assert AI_DRAFTS == {}


# ---- sales history and forecast ----

def test_read_sales_csv(tmp_path):
    csv_file = tmp_path / "sales.csv"
    csv_file.write_text(
        "date,product,units_sold\n"
        "2026-12-01,Coffee Beans 1kg,9\n"
        "2026-12-02,coffee beans 1kg,11\n"    # names are matched case-insensitively
        "2026-12-02,Not in inventory,5\n",    # unknown products are skipped
        encoding="utf-8",
    )
    sales = read_sales(csv_file)
    assert list(sales) == ["Coffee Beans 1kg"]
    assert [units for _, units in sales["Coffee Beans 1kg"]] == [9, 11]


def test_read_sales_bad_file_returns_nothing(tmp_path):
    bad = tmp_path / "bad.csv"
    bad.write_text("date,product,units_sold\nnot-a-date,Coffee Beans 1kg,9\n", encoding="utf-8")
    assert read_sales(bad) == {}
    assert read_sales(tmp_path / "missing.csv") == {}


def test_forecast_gives_seven_days():
    result = forecast_demand("Coffee Beans 1kg")
    assert len(result["forecast"]) == 7
    assert result["next_7_days_total"] == sum(d["units"] for d in result["forecast"])
    assert all(d["units"] >= 0 for d in result["forecast"])


def test_forecast_unknown_product():
    assert "error" in forecast_demand("Unknown product")


# ---- market signals (internet call replaced by fake data) ----

class FakeResponse:
    def __init__(self, data):
        self.data = data

    def json(self):
        return self.data


def test_currency_risk_when_supplier_currency_gets_stronger(monkeypatch):
    # 30 days ago 1 USD = 40 TRY, now 1 USD = 38 TRY -> orders cost about 5% more
    rates = {"rates": {"2026-11-01": {"TRY": 40.0}, "2026-12-01": {"TRY": 38.0}}}
    monkeypatch.setattr(agent.requests, "get", lambda *a, **k: FakeResponse(rates))
    agent._cache.clear()
    result = get_currency_risk("TRY")
    assert result["cost_risk"] == "HIGH"
    assert result["cost_change_percent"] > 3
    agent._cache.clear()


def test_currency_risk_usd_has_no_risk():
    assert get_currency_risk("usd")["cost_risk"] == "LOW"
