/* ReorderAI — iPhone app view.
   Uses the same JSON API as the desktop dashboard (app.py). All risk numbers come from
   Python (calculate_risk); this file only shows them. */

const HOME = { name: "Your warehouse", city: "Istanbul", lat: 41.01, lon: 28.98 };
const RISK_ORDER = { HIGH: 0, MEDIUM: 1, LOW: 2 };
const RISK_HEX = { HIGH: "#ff3b30", MEDIUM: "#ff9500", LOW: "#34c759" };
const RISK_NAME = { HIGH: "High risk", MEDIUM: "Medium", LOW: "Low risk" };
const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const $ = (id) => document.getElementById(id);

const state = {
  data: null, products: [], map: null, layer: null,
  filter: "ALL", query: "", orderTab: "pending",
  detail: null, scale: 1, bannerShown: false, sessionId: sessionId(),
};

/* ---------------- small helpers ---------------- */
function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function store(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value);
  } catch (e) { /* private mode: ignore */ }
  return null;
}

function sessionId() {
  try {
    let id = sessionStorage.getItem("reorderai-session");
    if (!id) { id = "s" + Math.random().toString(36).slice(2, 10); sessionStorage.setItem("reorderai-session", id); }
    return id;
  } catch (e) { return "s" + Math.random().toString(36).slice(2, 10); }
}

async function api(path, body) {
  const res = await fetch(path, body
    ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
    : undefined);
  if (!res.ok) throw new Error("Request failed: " + res.status);
  return res.json();
}

function plural(n, word) { return n + " " + word + (n === 1 ? "" : "s"); }
function delayOf(p) { return p.weather_ok ? p.weather.expected_delay_days : 0; }

function wxIcon(code) {
  if (code == null) return "cloud";
  if (code >= 95) return "storm";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "cloudRain";
  if (code === 3 || code === 45 || code === 48) return "cloud";
  if (code === 1 || code === 2) return "cloudSun";
  return "sun";
}
function worstCode(fc) { return fc && fc.length ? Math.max(...fc.map((d) => d.code ?? 0)) : null; }

function poId(p) {
  const d = new Date();
  const i = state.data.products.findIndex((x) => x.name === p.name);
  return `PO-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`;
}

/* ---------------- device frame + clock ---------------- */
function fitDevice() {
  const framed = window.innerWidth > 560 && window.innerHeight > 500;
  document.body.classList.toggle("framed", framed);
  const holder = $("holder"), device = $("device");
  if (!framed) { holder.style.width = holder.style.height = ""; device.style.transform = ""; state.scale = 1; return; }
  const W = 464, H = 980;
  const s = Math.min(1, (window.innerHeight - 40) / H, (window.innerWidth - 40) / W);
  state.scale = s;
  device.style.transform = `scale(${s})`;
  holder.style.width = W * s + "px";
  holder.style.height = H * s + "px";
}

function tickClock() {
  const d = new Date();
  $("clock").textContent = (d.getHours() % 12 || 12) + ":" + String(d.getMinutes()).padStart(2, "0");
}

function busy(on) { $("island").classList.toggle("busy", on); }

/* ---------------- banner + alert ---------------- */
function banner(text, onTap) {
  const el = $("banner");
  $("bannerMsg").textContent = text;
  el.onclick = () => { el.classList.remove("show"); if (onTap) onTap(); };
  el.classList.add("show");
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove("show"), 3800);
}

function confirmAlert({ title, message, ok = "OK", destructive = false }) {
  return new Promise((resolve) => {
    $("alertTitle").textContent = title;
    $("alertMsg").textContent = message;
    const okBtn = $("alertOk");
    okBtn.textContent = ok;
    okBtn.className = destructive ? "destructive" : "bold";
    const done = (value) => { $("alertBackdrop").classList.remove("show"); resolve(value); };
    okBtn.onclick = () => done(true);
    $("alertCancel").onclick = () => done(false);
    $("alertBackdrop").classList.add("show");
  });
}

/* ---------------- tabs + scrolling ---------------- */
function showTab(name) {
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === "view-" + name));
  document.querySelectorAll(".tabbar button").forEach((b) => b.classList.toggle("on", b.dataset.tab === name));
  if (name === "home" && state.map) setTimeout(() => state.map.invalidateSize(), 260);
  if (name === "chat") setTimeout(() => { const m = $("messages"); m.scrollTop = m.scrollHeight; }, 50);
}

document.querySelectorAll(".view .scroller").forEach((sc) => {
  sc.addEventListener("scroll", () => sc.closest(".view").classList.toggle("scrolled", sc.scrollTop > 46), { passive: true });
});
$("tabbar").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-tab]");
  if (b) showTab(b.dataset.tab);
});

/* ---------------- load data ---------------- */
async function load(force = false) {
  $("refreshBtn").classList.add("spin");
  busy(true);
  try {
    state.data = await api("/api/dashboard" + (force ? "?refresh=1" : ""));
    state.products = [...state.data.products].sort((a, b) =>
      RISK_ORDER[a.risk.risk_level] - RISK_ORDER[b.risk.risk_level] || a.risk.days_of_stock_left - b.risk.days_of_stock_left);
    renderAll();
    if (force) banner("Live weather and stock refreshed.");
    if (!state.bannerShown) maybeWarn();
  } catch (e) {
    $("hero").className = "hero";
    $("hero").innerHTML = `<div class="hero-top">${icon("alert")}<span>Offline</span></div>
      <div class="hero-title">Can't reach the server</div>
      <div class="hero-sub">Start it with <b>python app.py</b>, then pull refresh.</div>`;
  } finally {
    $("refreshBtn").classList.remove("spin");
    busy(false);
  }
}

function maybeWarn() {
  if (!state.ready || !$("welcome").hidden) return; // wait until splash + intro are closed
  state.bannerShown = true;
  const worst = state.products[0];
  if (worst && worst.risk.risk_level === "HIGH") {
    setTimeout(() => banner(`${worst.name} runs out in ${worst.risk.days_of_stock_left} days. A draft order is ready for your approval.`,
      () => openDetail(worst.name)), 900);
  }
}

function renderAll() {
  renderHome();
  renderStock();
  renderOrders();
  if (state.detail) openDetail(state.detail, true);
  $("chatModel").textContent = state.data.ai_ready ? "Gemini · " + state.data.model : "AI offline · no API key";
}

/* ---------------- TODAY ---------------- */
function renderHome() {
  const ps = state.products;
  const now = new Date();
  const h = now.getHours();
  $("greeting").textContent = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  $("homeDate").textContent = now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }).toUpperCase();
  $("updated").textContent = new Date(state.data.generated_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  const high = ps.filter((p) => p.risk.risk_level === "HIGH");
  const medium = ps.filter((p) => p.risk.risk_level === "MEDIUM");
  const pending = ps.filter((p) => p.order_status === "pending");
  const pendingValue = pending.reduce((s, p) => s + p.order_value, 0);
  const next = ps.reduce((a, b) => (b.risk.days_of_stock_left < a.risk.days_of_stock_left ? b : a));
  const level = high.length ? "HIGH" : medium.length ? "MEDIUM" : "LOW";
  const title = high.length ? `${plural(high.length, "product")} will run out before new stock arrives`
    : medium.length ? `${plural(medium.length, "product")} getting close` : "All stock is safe";

  $("hero").className = "hero " + level;
  $("hero").innerHTML = `
    <div class="hero-top">${icon(level === "LOW" ? "shield" : "alert")}<span>Supply status</span><span>${esc($("updated").textContent)}</span></div>
    <div class="hero-title">${esc(title)}</div>
    <div class="hero-sub">Next stock-out: <b>${esc(next.name)}</b> in ${next.risk.days_of_stock_left} days</div>
    <div class="hero-stats">
      <div><b>${ps.length}</b><span>Products</span></div>
      <div><b>${pending.length}</b><span>To approve</span></div>
      <div><b>${money.format(pendingValue)}</b><span>Order value</span></div>
    </div>`;

  const risky = ps.filter((p) => p.risk.risk_level !== "LOW");
  let rows = risky.map((p) => `
    <button class="row" data-open="${esc(p.name)}">
      <span class="tile ${p.risk.risk_level}">${icon(p.risk.risk_level === "HIGH" ? "alert" : "clock")}</span>
      <span class="txt"><b>${esc(p.name)}</b><small>${p.risk.days_of_stock_left} days left · delivery takes ${p.risk.days_until_new_order_arrives}</small></span>
      <span class="pill ${p.risk.risk_level}">${RISK_NAME[p.risk.risk_level]}</span>
      <span class="chev">${icon("chevron")}</span>
    </button>`).join("");
  if (!risky.length) rows = `<div class="row"><span class="tile LOW">${icon("check")}</span><span class="txt"><b>Everything is on track</b><small>Every product has enough stock for its next delivery.</small></span></div>`;
  if (pending.length) rows += `
    <button class="row" data-tab-go="orders">
      <span class="tile accent">${icon("file")}</span>
      <span class="txt"><b class="accent-txt">Review ${plural(pending.length, "draft order")}</b><small>${money.format(pendingValue)} waiting for your approval</small></span>
      <span class="chev">${icon("chevron")}</span>
    </button>`;
  $("attention").innerHTML = rows;

  $("weatherCards").innerHTML = ps.map((p) => {
    const code = worstCode(p.forecast);
    const ic = p.weather_ok ? wxIcon(code) : "cloud";
    const cls = ic === "storm" ? "storm" : ic === "cloudRain" || ic === "snow" ? "rain" : ic === "sun" ? "sun" : "";
    const meta = p.weather_ok ? `${p.weather.max_rain_mm} mm rain<br>${p.weather.max_wind_kmh} km/h wind` : "No weather data";
    const delay = delayOf(p) ? `<span class="delay">+${plural(delayOf(p), "day")} delay</span>` : "";
    return `<button class="wx-card ${cls}" data-open="${esc(p.name)}" style="text-align:left">
      <div class="city">${esc(p.supplier_city)}</div><div class="sup">${esc(p.supplier)}</div>
      <div class="big">${icon(ic)}</div><div class="meta">${meta}</div>${delay}</button>`;
  }).join("");

  renderMap(ps);
}

function renderMap(ps) {
  if (!window.L) { $("map").innerHTML = `<div class="empty">Map needs an internet connection.</div>`; return; }
  const dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  if (!state.map) {
    state.map = L.map("map", {
      zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false,
      doubleClickZoom: false, boxZoom: false, keyboard: false, touchZoom: false,
    });
    L.tileLayer(`https://{s}.basemaps.cartocdn.com/${dark ? "dark_all" : "light_all"}/{z}/{x}/{y}{r}.png`, { maxZoom: 8, subdomains: "abcd" }).addTo(state.map);
    state.layer = L.layerGroup().addTo(state.map);
  }
  state.layer.clearLayers();
  const home = [HOME.lat, HOME.lon];
  ps.forEach((p) => {
    const c = RISK_HEX[p.risk.risk_level];
    L.polyline([[p.lat, p.lon], home], { color: c, weight: 2, opacity: 0.6, dashArray: "4 6" }).addTo(state.layer);
    L.marker([p.lat, p.lon], {
      icon: L.divIcon({ className: "", html: `<div class="pin" style="color:${c}">${p.risk.risk_level === "LOW" ? "" : "<i></i>"}<b></b></div>`, iconSize: [14, 14] }),
    }).on("click", () => openDetail(p.name)).addTo(state.layer);
  });
  L.marker(home, { icon: L.divIcon({ className: "", html: `<div class="pin home"><i></i><b></b></div>`, iconSize: [14, 14] }) }).addTo(state.layer);
  state.map.fitBounds(L.latLngBounds(ps.map((p) => [p.lat, p.lon]).concat([home])).pad(0.15));
  setTimeout(() => state.map.invalidateSize(), 300);
}

/* ---------------- STOCK ---------------- */
function runwayHtml(p, maxDays) {
  const r = p.risk;
  const fill = Math.min(r.days_of_stock_left / maxDays, 1) * 100;
  const mark = Math.min(r.days_until_new_order_arrives / maxDays, 1) * 100;
  return `<div class="runway"><div class="fill" style="width:${fill}%;background:${RISK_HEX[r.risk_level]}"></div><div class="mark" style="left:${mark}%"></div></div>`;
}

function renderStock() {
  const q = state.query.toLowerCase();
  const list = state.products.filter((p) =>
    (state.filter === "ALL" || p.risk.risk_level === state.filter) &&
    (!q || (p.name + " " + p.supplier + " " + p.supplier_city).toLowerCase().includes(q)));
  const maxDays = Math.min(30, Math.max(...state.products.map((p) => Math.max(p.risk.days_of_stock_left, p.risk.days_until_new_order_arrives))) * 1.1);
  $("stockList").innerHTML = list.length ? list.map((p, i) => `
    <button class="p-card" data-open="${esc(p.name)}" style="animation-delay:${i * 40}ms">
      <div class="p-top">
        <span class="tile">${icon(p.category)}</span>
        <span class="txt"><b>${esc(p.name)}</b><small>${esc(p.supplier)} · ${esc(p.supplier_city)}</small></span>
        <span class="pill ${p.risk.risk_level}">${RISK_NAME[p.risk.risk_level]}</span>
      </div>
      ${runwayHtml(p, maxDays)}
      <div class="p-foot"><span><b>${p.risk.days_of_stock_left} days</b> of stock · ${p.stock} units</span><span>arrives in ${p.risk.days_until_new_order_arrives} d</span></div>
    </button>`).join("")
    : `<div class="empty">${icon("search")}No products match.</div>`;
}

$("search").addEventListener("input", (e) => { state.query = e.target.value.trim(); renderStock(); });
$("riskFilter").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  state.filter = b.dataset.f;
  $("riskFilter").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
  renderStock();
});

/* ---------------- ORDERS ---------------- */
function orderCard(p, i) {
  const r = p.risk;
  const st = p.order_status;
  const why = `Only ${r.days_of_stock_left} days of stock left, but delivery takes ${p.lead_time_days} days${delayOf(p) ? ` + ${delayOf(p)} day weather delay` : ""}. Quantity covers delivery plus 14 days of buffer.`;
  const bottom = st === "pending"
    ? `<div class="po-actions">
        <button class="btn-reject" data-act="reject" data-name="${esc(p.name)}">${icon("x")}Reject</button>
        <button class="btn-approve" data-act="approve" data-name="${esc(p.name)}">${icon("check")}Approve</button>
      </div>`
    : `<div class="po-done">
        <span class="pill ${st}">${icon(st === "approved" ? "check" : "x")}${st === "approved" ? "Approved" : "Rejected"} at ${esc(p.order_decided_at)}</span>
        <span class="spacer"></span>
        ${st === "approved" ? `<button class="link-btn" data-act="download" data-name="${esc(p.name)}">${icon("download")}PO</button>` : ""}
        <button class="link-btn" data-act="reset" data-name="${esc(p.name)}">${icon("undo")}Undo</button>
      </div>`;
  return `<div class="po" style="animation-delay:${i * 50}ms">
    <div class="po-head">
      <span class="tile">${icon(p.category)}</span>
      <span class="txt"><b>${esc(p.name)}</b><small>${poId(p)} · ${esc(p.supplier)}</small></span>
      <span class="pill ${r.risk_level}">${RISK_NAME[r.risk_level]}</span>
    </div>
    <div class="po-total">${money.format(p.order_value)} <small>${r.suggested_order_quantity} units × ${money.format(p.unit_cost)}</small></div>
    <div class="po-facts">
      <div><small>Ships from</small><b>${esc(p.supplier_city)}</b></div>
      <div><small>Arrives in</small><b>${r.days_until_new_order_arrives} days</b></div>
      <div><small>Stock left</small><b>${r.days_of_stock_left} days</b></div>
    </div>
    ${st === "pending" ? `<p class="po-why">${esc(why)}</p>` : ""}
    ${bottom}
  </div>`;
}

function renderOrders() {
  const all = state.products.filter((p) => p.order_status !== "none");
  const pending = all.filter((p) => p.order_status === "pending");
  const list = state.orderTab === "pending" ? pending : all.filter((p) => p.order_status !== "pending");
  $("orderList").innerHTML = list.length ? list.map(orderCard).join("")
    : `<div class="empty">${icon(state.orderTab === "pending" ? "shield" : "file")}${state.orderTab === "pending" ? "No orders waiting. You're all caught up." : "Approved and rejected orders show up here."}</div>`;
  const badge = $("orderBadge");
  badge.hidden = !pending.length;
  badge.textContent = pending.length;
}

$("orderFilter").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  state.orderTab = b.dataset.f;
  $("orderFilter").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
  renderOrders();
});

async function orderAction(act, name) {
  const p = state.data.products.find((x) => x.name === name);
  if (act === "download") return downloadPo(p);
  if (act === "approve") {
    const ok = await confirmAlert({
      title: "Approve purchase order?",
      message: `${p.risk.suggested_order_quantity} units of ${p.name} from ${p.supplier} for ${money.format(p.order_value)}.`,
      ok: "Approve",
    });
    if (!ok) return;
  }
  if (act === "reject") {
    const ok = await confirmAlert({ title: "Reject this order?", message: `The draft order for ${p.name} will be marked as rejected. You can undo this later.`, ok: "Reject", destructive: true });
    if (!ok) return;
  }
  busy(true);
  try {
    await api("/api/orders", { name, action: act });
    await load(false);
    banner(act === "approve" ? `Order for ${name} approved. Download the PO from History.` : act === "reject" ? `Order for ${name} rejected.` : "Decision undone.");
  } catch (e) {
    banner("Could not save. Is the server still running?");
  } finally { busy(false); }
}

document.addEventListener("click", (e) => {
  const act = e.target.closest("[data-act]");
  if (act) { orderAction(act.dataset.act, act.dataset.name); return; }
  const open = e.target.closest("[data-open]");
  if (open) { openDetail(open.dataset.open); return; }
  const go = e.target.closest("[data-tab-go]");
  if (go) showTab(go.dataset.tabGo);
});

function downloadPo(p) {
  const r = p.risk, id = poId(p);
  const text = [
    "PURCHASE ORDER " + id, "Generated by ReorderAI · approved by a human", "",
    "Supplier:   " + p.supplier + " (" + p.supplier_city + ")",
    "Ship to:    " + HOME.name + ", " + HOME.city,
    "Product:    " + p.name,
    "Quantity:   " + r.suggested_order_quantity + " units",
    "Unit cost:  " + money.format(p.unit_cost),
    "Total:      " + money.format(p.order_value),
    "Risk:       " + r.risk_level + " (" + r.days_of_stock_left + " days of stock left)",
    "Approved:   " + p.order_decided_at,
  ].join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  a.download = id + ".txt";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ---------------- product detail sheet ---------------- */
function openDetail(name, keepScroll = false) {
  const p = state.data && state.data.products.find((x) => x.name === name);
  if (!p) return;
  state.detail = name;
  const r = p.risk;
  const color = RISK_HEX[r.risk_level];
  const ratio = Math.min(r.days_of_stock_left / (r.days_until_new_order_arrives + 3), 1);
  const C = 2 * Math.PI * 50;
  const fc = p.forecast || [];
  const maxRain = Math.max(10, ...fc.map((d) => d.rain || 0));
  const verdict = r.risk_level === "HIGH" ? "Stock runs out <strong>before</strong> a new order can arrive."
    : r.risk_level === "MEDIUM" ? "Tight: less than 3 days of safety margin." : "Safe: enough stock for the next delivery.";

  const body = $("sheetBody");
  const scroll = body.scrollTop;
  body.innerHTML = `
    <div class="sheet-top">
      <span class="tile">${icon(p.category)}</span>
      <span class="txt"><h2>${esc(p.name)}</h2><small>${esc(p.supplier)} · ${esc(p.supplier_city)}</small></span>
      <button class="done-btn" id="sheetDone">Done</button>
    </div>
    <div class="gauge-card">
      <div class="gauge">
        <svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="50" stroke="var(--fill)" stroke-width="12" fill="none"/>
          <circle cx="60" cy="60" r="50" stroke="${color}" stroke-width="12" fill="none" stroke-linecap="round"
            stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - ratio)}" style="transition:stroke-dashoffset .6s"/></svg>
        <div class="g-in"><b>${r.days_of_stock_left}</b><small>days left</small></div>
      </div>
      <div class="gauge-facts">
        <span class="pill ${r.risk_level}">${RISK_NAME[r.risk_level]}</span>
        <p>${verdict}</p>
        <p>New order arrives in <strong>${r.days_until_new_order_arrives} days</strong>.</p>
      </div>
    </div>
    <div class="stats">
      <div class="stat"><small>${icon("package")}In stock</small><b>${p.stock} <span>units</span></b></div>
      <div class="stat"><small>${icon("activity")}Use per day</small><b>${p.daily_usage} <span>units</span></b></div>
      <div class="stat"><small>${icon("truck")}Lead time</small><b>${p.lead_time_days} <span>days</span></b></div>
      <div class="stat"><small>${icon("cloudRain")}Weather delay</small><b>+${delayOf(p)} <span>days</span></b></div>
    </div>

    <h3 class="section">7-day weather <span class="section-note">${esc(p.supplier_city)}</span></h3>
    ${fc.length ? `<div class="forecast">${fc.map((d) => {
      const day = new Date(d.date + "T12:00").toLocaleDateString("en-US", { weekday: "short" });
      const rain = d.rain || 0;
      return `<div class="${rain > 5 ? "wet" : ""}"><span class="d">${esc(day)}</span>${icon(wxIcon(d.code))}
        <span class="bar"><i style="height:${Math.max(6, (rain / maxRain) * 100)}%"></i></span><span class="mm">${rain}</span></div>`;
    }).join("")}</div><p class="footnote">Rain in mm per day. Heavy rain or strong wind adds shipping delay.</p>`
    : `<div class="group"><div class="row"><span class="tile" style="background:var(--label-3)">${icon("cloud")}</span><span class="txt"><b>No weather data</b><small>Assuming no extra delay for now.</small></span></div></div>`}

    ${p.order_status !== "none" ? `<h3 class="section">Purchase order</h3>${orderCard(p, 0)}` : ""}

    <h3 class="section">What if…</h3>
    <div class="sim">
      <label class="slider"><span class="lbl">Stock <output id="oStock"></output></span><input type="range" id="sStock" min="0" max="${Math.max(600, p.stock * 2)}" step="5" value="${p.stock}"></label>
      <label class="slider"><span class="lbl">Daily usage <output id="oUse"></output></span><input type="range" id="sUse" min="1" max="${Math.max(80, p.daily_usage * 2)}" step="1" value="${p.daily_usage}"></label>
      <label class="slider"><span class="lbl">Extra shipping delay <output id="oDelay"></output></span><input type="range" id="sDelay" min="0" max="10" step="1" value="${delayOf(p)}"></label>
      <div class="sim-out" id="simOut"></div>
    </div>
    <p class="footnote">Risk is calculated by the same Python function the AI agent uses.</p>`;

  $("sheetDone").onclick = closeDetail;
  ["sStock", "sUse", "sDelay"].forEach((id) => $(id).addEventListener("input", () => simulate(p)));
  simulate(p);
  if (keepScroll) body.scrollTop = scroll; else body.scrollTop = 0;

  $("sheet").classList.add("open");
  $("sheet").setAttribute("aria-hidden", "false");
  $("sheetBackdrop").classList.add("show");
  $("tabbar").classList.add("hide");
}

function closeDetail() {
  state.detail = null;
  const sheet = $("sheet");
  sheet.style.transform = "";
  sheet.classList.remove("open");
  sheet.setAttribute("aria-hidden", "true");
  $("sheetBackdrop").classList.remove("show");
  $("tabbar").classList.remove("hide");
}

let simTimer;
function simulate(p) {
  const stock = +$("sStock").value, use = +$("sUse").value, delay = +$("sDelay").value;
  $("oStock").textContent = stock + " units";
  $("oUse").textContent = use + " / day";
  $("oDelay").textContent = "+" + plural(delay, "day");
  ["sStock", "sUse", "sDelay"].forEach((id) => {
    const el = $(id);
    el.style.setProperty("--p", ((el.value - el.min) / (el.max - el.min)) * 100 + "%");
  });
  clearTimeout(simTimer);
  simTimer = setTimeout(async () => {
    try {
      const r = await api("/api/simulate", { stock, daily_usage: use, lead_time_days: p.lead_time_days, delay });
      $("simOut").innerHTML = `
        <div class="num" style="color:${RISK_HEX[r.risk_level]}">${r.days_of_stock_left}<small>days left</small></div>
        <div><span class="pill ${r.risk_level}">${RISK_NAME[r.risk_level]}</span><br>
        Arrives in <b>${r.days_until_new_order_arrives} days</b> · order <b>${r.suggested_order_quantity} units</b>
        (~${money.format(r.suggested_order_quantity * p.unit_cost)})</div>`;
    } catch (e) {
      $("simOut").textContent = "Simulator needs the server.";
    }
  }, 120);
}

$("sheetBackdrop").addEventListener("click", closeDetail);

/* drag the sheet down to close it */
(function sheetDrag() {
  const sheet = $("sheet"), grab = $("sheetGrab");
  let startY = null, dy = 0;
  grab.addEventListener("pointerdown", (e) => { startY = e.clientY; dy = 0; sheet.classList.add("dragging"); grab.setPointerCapture(e.pointerId); });
  grab.addEventListener("pointermove", (e) => {
    if (startY == null) return;
    dy = Math.max(0, (e.clientY - startY) / state.scale);
    sheet.style.transform = `translateY(${dy}px)`;
  });
  const end = () => {
    if (startY == null) return;
    startY = null;
    sheet.classList.remove("dragging");
    if (dy > 120) closeDetail(); else sheet.style.transform = "";
  };
  grab.addEventListener("pointerup", end);
  grab.addEventListener("pointercancel", end);
})();

/* ---------------- ASSISTANT ---------------- */
function inline(text) {
  return text
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<i>$2</i>");
}

/* Tiny markdown renderer: headings, lists, tables, bold, code. */
function markdown(src) {
  const lines = esc(src).split(/\r?\n/);
  let html = "", i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (/^\s*\|.*\|\s*$/.test(line)) {
      const rows = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(lines[i++]);
      const cells = (r) => r.trim().replace(/^\||\|$/g, "").split("|").map((c) => inline(c.trim()));
      const [head, ...rest] = rows.filter((r) => !/^\s*\|[\s:|-]+\|\s*$/.test(r));
      html += "<table><thead><tr>" + cells(head).map((c) => `<th>${c}</th>`).join("") + "</tr></thead><tbody>" +
        rest.map((r) => "<tr>" + cells(r).map((c) => `<td>${c}</td>`).join("") + "</tr>").join("") + "</tbody></table>";
      continue;
    }
    if (/^\s*([-*•]|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const items = [];
      while (i < lines.length && /^\s*([-*•]|\d+\.)\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*([-*•]|\d+\.)\s+/, ""));
      html += (ordered ? "<ol>" : "<ul>") + items.map((t) => `<li>${inline(t)}</li>`).join("") + (ordered ? "</ol>" : "</ul>");
      continue;
    }
    const h = line.match(/^(#{1,4})\s+(.*)/);
    if (h) { html += `<h4>${inline(h[2])}</h4>`; i++; continue; }
    if (line.trim() && !/^\s*(-{3,}|\*{3,})\s*$/.test(line)) html += `<p>${inline(line)}</p>`;
    i++;
  }
  return html;
}

function addBubble(cls, html) {
  const el = document.createElement("div");
  el.className = "bubble " + cls;
  el.innerHTML = html;
  $("messages").appendChild(el);
  $("messages").scrollTop = $("messages").scrollHeight;
  return el;
}

function toolLabel(t) {
  const args = Object.values(t.args || {});
  const shown = args.length && args.length <= 2 ? args.map((a) => JSON.stringify(a)).join(", ") : args.length ? "…" : "";
  return `${t.name}(${shown})`;
}

async function sendChat(text) {
  text = text.trim();
  if (!text) return;
  $("suggest").style.display = "none";
  addBubble("user", esc(text));
  $("chatInput").value = "";
  const btn = $("composer").querySelector("button");
  btn.disabled = true;
  busy(true);
  const typing = addBubble("bot", `<div class="typing"><i></i><i></i><i></i></div>`);
  try {
    const res = await api("/api/chat", { message: text, session_id: state.sessionId });
    const tools = (res.tools || []).length
      ? `<div class="tools">${res.tools.map((t) => `<span class="tool-chip">${icon("tool")}${esc(toolLabel(t))}</span>`).join("")}</div>` : "";
    typing.innerHTML = tools + markdown(res.reply);
    if (res.error) typing.classList.add("error");
    if ((res.tools || []).length) load(false); // tools may change what the agent saw; refresh quietly
  } catch (e) {
    typing.innerHTML = "Could not reach the server. Is <code>python app.py</code> still running?";
    typing.classList.add("error");
  } finally {
    btn.disabled = false;
    busy(false);
    $("messages").scrollTop = $("messages").scrollHeight;
  }
}

$("suggest").addEventListener("click", (e) => { if (e.target.tagName === "BUTTON") sendChat(e.target.textContent); });
$("composer").addEventListener("submit", (e) => { e.preventDefault(); sendChat($("chatInput").value); });
$("refreshBtn").addEventListener("click", () => load(true));
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if ($("alertBackdrop").classList.contains("show")) $("alertCancel").click();
  else if (state.detail) closeDetail();
});

/* ---------------- startup: splash → welcome (first time) → app ---------------- */
function startApp() {
  hydrateIcons();
  fitDevice();
  tickClock();
  setInterval(tickClock, 15000);
  window.addEventListener("resize", fitDevice);
  load();

  const firstRun = store("reorderai-intro") !== "done";
  setTimeout(() => {
    if (firstRun) $("welcome").hidden = false;
    $("splash").classList.add("hide");
    $("screen").classList.remove("on-dark");
    state.ready = true;
    if (!firstRun && state.data) maybeWarn();
  }, 1300);

  $("welcomeBtn").addEventListener("click", () => {
    store("reorderai-intro", "done");
    $("welcome").classList.add("hide");
    setTimeout(() => { $("welcome").hidden = true; $("welcome").classList.remove("hide"); if (state.data) maybeWarn(); }, 450);
  });
  $("resetIntro").addEventListener("click", () => {
    store("reorderai-intro", null);
    location.reload();
  });
}

startApp();
