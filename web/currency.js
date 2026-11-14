/* ReorderAI currency display.
   All prices in the data are US dollars, and the risk math stays in USD (Python).
   This file only converts money for display: money.format(usd) shows the amount in the
   currency the user picked, using rates from /api/rates (live, or approximate when offline).
   Currency names come from the browser (Intl.DisplayNames), so they follow the app language. */

/* currency code -> country/region it belongs to (used for the default and the label) */
const CURRENCIES = [
  ["USD", "US"], ["EUR", "EU"], ["GBP", "GB"], ["TRY", "TR"], ["SAR", "SA"], ["AED", "AE"],
  ["QAR", "QA"], ["KWD", "KW"], ["EGP", "EG"], ["JOD", "JO"], ["IQD", "IQ"], ["MAD", "MA"],
  ["INR", "IN"], ["CNY", "CN"], ["BRL", "BR"], ["JPY", "JP"],
];
const EURO_REGIONS = ["DE", "FR", "IT", "ES", "NL", "BE", "AT", "IE", "PT", "FI", "GR"];

const FX = { rates: { USD: 1 }, live: false, updated: "", source: "", loaded: false };

function moneyLocale() { return typeof locale === "function" ? locale() : "en-US"; }

/* Guess the user's currency from the browser region, e.g. "tr-TR" -> TRY. */
function detectCurrency() {
  const langs = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || "en-US"];
  for (const l of langs) {
    const region = (l.split("-")[1] || "").toUpperCase();
    if (!region) continue;
    if (EURO_REGIONS.includes(region)) return "EUR";
    const hit = CURRENCIES.find(([, r]) => r === region);
    if (hit) return hit[0];
  }
  return "USD";
}

let CUR = (() => {
  try { const s = localStorage.getItem("reorderai-currency"); if (s && CURRENCIES.some(([c]) => c === s)) return s; } catch (e) { /* ignore */ }
  return detectCurrency();
})();

function rateOf(code) { return FX.rates[code] || null; }
function activeCurrency() { return rateOf(CUR) ? CUR : "USD"; }

/* Drop-in replacement for the old Intl.NumberFormat: money.format(amountInUsd). */
const money = {
  format(usd) {
    const code = activeCurrency();
    const value = usd * rateOf(code);
    const digits = Math.abs(value) < 100 ? 2 : 0;
    try {
      return new Intl.NumberFormat(moneyLocale(), {
        style: "currency", currency: code, minimumFractionDigits: 0, maximumFractionDigits: digits,
      }).format(value);
    } catch (e) {
      return code + " " + value.toFixed(digits);
    }
  },
  usd(usd) {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(usd);
  },
};

function currencyName(code) {
  try { return new Intl.DisplayNames([moneyLocale()], { type: "currency" }).of(code); } catch (e) { return code; }
}
function regionName(region) {
  try { return new Intl.DisplayNames([moneyLocale()], { type: "region" }).of(region); } catch (e) { return region; }
}
function currencySymbol(code) {
  try {
    return new Intl.NumberFormat(moneyLocale(), { style: "currency", currency: code, currencyDisplay: "narrowSymbol" })
      .formatToParts(0).find((p) => p.type === "currency").value;
  } catch (e) { return code; }
}

/* Currencies we actually have a rate for. */
function availableCurrencies() { return CURRENCIES.filter(([c]) => rateOf(c)); }

function setCurrency(code) {
  if (!CURRENCIES.some(([c]) => c === code)) return;
  CUR = code;
  try { localStorage.setItem("reorderai-currency", code); } catch (e) { /* ignore */ }
  window.dispatchEvent(new Event("reorderai:currency"));
}

async function loadRates() {
  try {
    const res = await fetch("/api/rates");
    const data = await res.json();
    Object.assign(FX, { rates: data.rates || { USD: 1 }, live: !!data.live, updated: data.updated || "", source: data.source || "" });
  } catch (e) { /* keep USD only */ }
  FX.loaded = true;
  window.dispatchEvent(new Event("reorderai:currency"));
}

/* Fill a <select> with the currencies (used in the top bars). */
function fillCurrencySelect(select) {
  const list = availableCurrencies();
  select.innerHTML = list.map(([c]) => `<option value="${c}">${c} · ${currencySymbol(c)}</option>`).join("");
  select.value = activeCurrency();
  select.title = currencyName(activeCurrency());
}

loadRates();
