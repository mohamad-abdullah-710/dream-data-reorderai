/* ReorderAI — iPhone app view.
   Uses the same JSON API as the desktop dashboard (app.py). All risk numbers come from
   Python (calculate_risk); this file only shows them. */

const HOME = { name: "Your warehouse", city: "Istanbul", lat: 41.01, lon: 28.98 };
const RISK_ORDER = { HIGH: 0, MEDIUM: 1, LOW: 2 };
const RISK_HEX = { HIGH: "#ff3b30", MEDIUM: "#ff9500", LOW: "#34c759" };
const riskName = (level) => t("risk_" + level);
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

const days = (n) => t("n_days", { n });
/* Shipping delay in days: live weather delay + a simulated storm (if any). */
function delayOf(p) { return (p.weather_ok ? p.weather.expected_delay_days : 0) + (p.storm_days || 0); }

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
/* Device sizes in points (frame included): iPhone Pro Max portrait, iPad Pro landscape. */
const DEVICES = { iphone: { W: 464, H: 980 }, ipad: { W: 1230, H: 870 } };
state.device = store("reorderai-device") === "iphone" ? "iphone" : "ipad";

function fitDevice() {
  const framed = window.innerWidth > 560 && window.innerHeight > 500;
  document.body.classList.toggle("framed", framed);
  document.body.classList.toggle("ipad", framed && state.device === "ipad");
  const holder = $("holder"), device = $("device");
  if (!framed) { holder.style.width = holder.style.height = ""; device.style.transform = ""; state.scale = 1; return; }
  const { W, H } = DEVICES[state.device];
  const bar = 64, pad = state.device === "ipad" ? 44 : 36;
  const s = Math.min(1, (window.innerHeight - bar - pad) / H, (window.innerWidth - 48) / W);
  state.scale = s;
  device.style.transform = `scale(${s})`;
  holder.style.width = W * s + "px";
  holder.style.height = H * s + "px";
  window.dispatchEvent(new Event("reorderai:layout"));
}

function setDevice(kind) {
  state.device = kind;
  store("reorderai-device", kind);
  $("devSwitch").dataset.dev = kind;
  $("devSwitch").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.dev === kind));
  fitDevice();
  tickClock();
  // The live wallpaper is drawn for a tall phone. The wide iPad shows a different crop:
  // the band from the clouds down to the road, so the sky, plane, rain and trucks all fit.
  const wallSvg = document.querySelector("#wall svg");
  if (wallSvg) {
    const wide = document.body.classList.contains("ipad");
    wallSvg.setAttribute("viewBox", wide ? "0 520 440 360" : "0 0 440 956");
    wallSvg.setAttribute("preserveAspectRatio", wide ? "xMidYMid slice" : "xMidYMax slice");
  }
  if (state.map && state.products.length) setTimeout(() => renderMap(state.products), 80);
}
$("devSwitch").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-dev]");
  if (b && b.dataset.dev !== state.device) setDevice(b.dataset.dev);
});

function tickClock() {
  const d = new Date();
  $("clock").textContent = (d.getHours() % 12 || 12) + ":" + String(d.getMinutes()).padStart(2, "0");
  $("clockDate").textContent = d.toLocaleDateString(locale(), { weekday: "short", month: "short", day: "numeric" }).replace(",", "");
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

function confirmAlert({ title, message, ok = t("ok"), destructive = false }) {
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
  if (name === "home" && state.products.length) renderMap(state.products);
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
    window.dispatchEvent(new CustomEvent("reorderai:data", { detail: state.data }));
    if (force) banner(t("refreshed"));
    if (!state.bannerShown) maybeWarn();
  } catch (e) {
    $("hero").className = "hero";
    $("hero").innerHTML = `<div class="hero-top">${icon("alert")}<span>${t("offline")}</span></div>
      <div class="hero-title">${t("no_server")}</div>
      <div class="hero-sub">${t("no_server_sub")}</div>`;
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
    setTimeout(() => banner(t("warn_banner", { name: worst.name, d: worst.risk.days_of_stock_left }),
      () => openDetail(worst.name)), 900);
  }
}

function renderAll() {
  renderHome();
  renderStock();
  renderOrders();
  if (state.detail === SETTINGS) openSettings(true);
  else if (state.detail) openDetail(state.detail, true);
  if (shown("lock")) renderLock();
  if (shown("home")) renderHomeScreen();
  $("chatModel").textContent = state.data.ai_ready ? "Gemini · " + state.data.model : t("ai_offline");
  const time = new Date(state.data.generated_at).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });
  $("sideFoot").innerHTML = `<span class="dot"></span><b>${t("side_live")}</b><br>${esc(t("side_upd", { t: time, n: state.products.length }))}<br>${t("side_ai")}: ${esc(state.data.ai_ready ? state.data.model : t("offline_word"))}`;
}

/* ---------------- TODAY ---------------- */
function renderHome() {
  const ps = state.products;
  const now = new Date();
  const h = now.getHours();
  $("greeting").textContent = t(h < 12 ? "morning" : h < 18 ? "afternoon" : "evening");
  $("homeDate").textContent = now.toLocaleDateString(locale(), { weekday: "long", month: "long", day: "numeric" }).toLocaleUpperCase(locale());
  $("updated").textContent = new Date(state.data.generated_at).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });

  const high = ps.filter((p) => p.risk.risk_level === "HIGH");
  const medium = ps.filter((p) => p.risk.risk_level === "MEDIUM");
  const pending = ps.filter((p) => p.order_status === "pending");
  const pendingValue = pending.reduce((s, p) => s + p.order_value, 0);
  const next = ps.reduce((a, b) => (b.risk.days_of_stock_left < a.risk.days_of_stock_left ? b : a));
  const level = high.length ? "HIGH" : medium.length ? "MEDIUM" : "LOW";
  const title = high.length ? t("hero_high", { n: high.length })
    : medium.length ? t("hero_med", { n: medium.length }) : t("hero_ok");

  $("hero").className = "hero " + level;
  $("hero").innerHTML = `
    <div class="hero-top">${icon(level === "LOW" ? "shield" : "alert")}<span>${t("supply_status")}</span><span>${esc($("updated").textContent)}</span></div>
    <div class="hero-title">${esc(title)}</div>
    <div class="hero-sub">${t("next_out", { name: esc(next.name), d: next.risk.days_of_stock_left })}</div>
    <div class="hero-stats">
      <div><b>${ps.length}</b><span>${t("products")}</span></div>
      <div><b>${pending.length}</b><span>${t("to_approve")}</span></div>
      <div><b>${money.format(pendingValue)}</b><span>${t("order_value")}</span></div>
    </div>`;

  const risky = ps.filter((p) => p.risk.risk_level !== "LOW");
  let rows = risky.map((p) => `
    <button class="row" data-open="${esc(p.name)}">
      <span class="tile ${p.risk.risk_level}">${icon(p.risk.risk_level === "HIGH" ? "alert" : "clock")}</span>
      <span class="txt"><b>${esc(p.name)}</b><small>${esc(t("row_sub", { d: p.risk.days_of_stock_left, l: p.risk.days_until_new_order_arrives }))}</small></span>
      <span class="pill ${p.risk.risk_level}">${riskName(p.risk.risk_level)}</span>
      <span class="chev">${icon("chevron")}</span>
    </button>`).join("");
  if (!risky.length) rows = `<div class="row"><span class="tile LOW">${icon("check")}</span><span class="txt"><b>${t("all_ok")}</b><small>${t("all_ok_sub")}</small></span></div>`;
  if (pending.length) rows += `
    <button class="row" data-tab-go="orders">
      <span class="tile accent">${icon("file")}</span>
      <span class="txt"><b class="accent-txt">${t("review_n", { n: pending.length })}</b><small>${t("waiting_approval", { v: money.format(pendingValue) })}</small></span>
      <span class="chev">${icon("chevron")}</span>
    </button>`;
  $("attention").innerHTML = rows;
  $("quickActions").innerHTML = `
    <button class="qa" data-tab-go="orders"><i class="blue">${icon("file")}</i><span>${t("tab_orders")}</span>${pending.length ? `<em>${pending.length}</em>` : ""}</button>
    <button class="qa" data-tab-go="stock"><i class="teal">${icon("package")}</i><span>${t("tab_stock")}</span></button>
    <button class="qa" data-tab-go="chat"><i class="purple">${icon("sparkles")}</i><span>${t("qa_ai")}</span></button>
    <button class="qa" id="shareReport"><i class="orange">${icon("share")}</i><span>${t("qa_share")}</span></button>`;
  $("shareReport").onclick = () => shareReport();

  $("weatherCards").innerHTML = ps.map((p) => {
    const code = worstCode(p.forecast);
    const ic = p.weather_ok ? wxIcon(code) : "cloud";
    const cls = p.storm_days || ic === "storm" ? "storm" : ic === "cloudRain" || ic === "snow" ? "rain" : ic === "sun" ? "sun" : "";
    const meta = p.weather_ok ? t("rain_wind", { r: p.weather.max_rain_mm, w: p.weather.max_wind_kmh }) : t("no_wx");
    const delay = delayOf(p) ? `<span class="delay">${t("delay_n", { n: delayOf(p) })}</span>` : "";
    return `<button class="wx-card ${cls}" data-open="${esc(p.name)}" style="text-align:start">
      <div class="city">${esc(p.supplier_city)}</div><div class="sup">${esc(p.supplier)}</div>
      <div class="big">${icon(p.storm_days ? "storm" : ic)}</div><div class="meta">${p.storm_days ? `<b>${t("storm_badge")}</b><br>` : ""}${meta}</div>${delay}</button>`;
  }).join("");

  renderMap(ps);
}

/* Supplier map drawn as SVG (no map tiles, no API key). Land shapes come from the
   world-atlas file that showcase.js already loads (window.loadLand). */
async function renderMap(ps) {
  const box = $("map");
  state.map = true;
  const W = box.clientWidth || 400, H = box.clientHeight || 220;
  const land = window.loadLand ? await window.loadLand() : null;
  if (!window.d3 || !d3.geoNaturalEarth1) {
    box.innerHTML = `<div class="empty">Map needs an internet connection.</div>`;
    return;
  }
  const pts = ps.map((p) => [p.lon, p.lat]).concat([[HOME.lon, HOME.lat]]);
  const proj = d3.geoNaturalEarth1().fitExtent([[40, 34], [W - 40, H - 26]], { type: "MultiPoint", coordinates: pts });
  const path = d3.geoPath(proj);
  const home = proj([HOME.lon, HOME.lat]);
  const routes = ps.map((p) => {
    const a = proj([p.lon, p.lat]);
    const c = RISK_HEX[p.risk.risk_level];
    const mx = (a[0] + home[0]) / 2, my = (a[1] + home[1]) / 2 - Math.hypot(home[0] - a[0], home[1] - a[1]) * 0.22;
    const ring = p.risk.risk_level === "LOW" ? "" : `<circle class="ring" cx="${a[0]}" cy="${a[1]}" r="6" fill="${c}" opacity=".5"/>`;
    const right = a[0] < W - 90;
    return {
      line: `<path class="route" d="M${a[0]},${a[1]} Q${mx},${my} ${home[0]},${home[1]}" stroke="${c}" opacity=".75"/>`,
      pin: `<g class="sup" data-open="${esc(p.name)}">${ring}<circle cx="${a[0]}" cy="${a[1]}" r="6" fill="${c}" stroke="#fff" stroke-width="2"/>
        <text x="${right ? a[0] + 10 : a[0] - 10}" y="${a[1] + 4}" text-anchor="${right ? "start" : "end"}">${esc(p.supplier_city)}</text></g>`,
    };
  });
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Map of suppliers and shipping routes to Istanbul">
    ${land ? `<path class="land" d="${path(land)}"/>` : ""}
    ${routes.map((r) => r.line).join("")}${routes.map((r) => r.pin).join("")}
    <circle class="ring" cx="${home[0]}" cy="${home[1]}" r="7" fill="var(--accent)" opacity=".5"/>
    <circle cx="${home[0]}" cy="${home[1]}" r="7" fill="var(--accent)" stroke="#fff" stroke-width="2.5"/>
    <text class="home-lbl" x="${home[0] + 11}" y="${home[1] - 9}">${HOME.city}</text></svg>`;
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
        <span class="tile art">${productArt(p.category)}</span>
        <span class="txt"><b>${esc(p.name)}</b><small>${esc(p.supplier)} · ${esc(p.supplier_city)}</small></span>
        <span class="pill ${p.risk.risk_level}">${riskName(p.risk.risk_level)}</span>
      </div>
      ${runwayHtml(p, maxDays)}
      <div class="p-foot"><span>${t("p_foot", { d: p.risk.days_of_stock_left, u: p.stock })}</span><span>${t("arrives_d", { d: p.risk.days_until_new_order_arrives })}</span></div>
    </button>`).join("")
    : `<div class="empty">${icon("search")}${t("no_match")}</div>`;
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
  const why = t("po_why", { d: r.days_of_stock_left, l: p.lead_time_days, extra: delayOf(p) ? t("po_weather", { n: delayOf(p) }) : "" });
  const bottom = st === "pending"
    ? `<div class="po-actions">
        <button class="btn-reject" data-act="reject" data-name="${esc(p.name)}">${icon("x")}${t("reject")}</button>
        <button class="btn-approve" data-act="approve" data-name="${esc(p.name)}">${icon("check")}${t("approve")}</button>
      </div>`
    : `<div class="po-done">
        <span class="pill ${st}">${icon(st === "approved" ? "check" : "x")}${esc(t(st === "approved" ? "approved_at" : "rejected_at", { t: p.order_decided_at }))}</span>
        <span class="spacer"></span>
        ${st === "approved" ? `<button class="link-btn" data-act="download" data-name="${esc(p.name)}">${icon("download")}PO</button>` : ""}
        <button class="link-btn" data-act="reset" data-name="${esc(p.name)}">${icon("undo")}${t("undo")}</button>
      </div>`;
  return `<div class="po" style="animation-delay:${i * 50}ms">
    <div class="po-head">
      <span class="tile art">${productArt(p.category)}</span>
      <span class="txt"><b>${esc(p.name)}</b><small>${poId(p)} · ${esc(p.supplier)}</small></span>
      <span class="pill ${r.risk_level}">${riskName(r.risk_level)}</span>
    </div>
    <div class="po-total">${money.format(p.order_value)} <small>${t("units_x", { q: r.suggested_order_quantity, c: money.format(p.unit_cost) })}</small></div>
    <div class="po-facts">
      <div><small>${t("ships_from")}</small><b>${esc(p.supplier_city)}</b></div>
      <div><small>${t("arrives_in")}</small><b>${days(r.days_until_new_order_arrives)}</b></div>
      <div><small>${t("stock_left")}</small><b>${days(r.days_of_stock_left)}</b></div>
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
    : `<div class="empty">${icon(state.orderTab === "pending" ? "shield" : "file")}${t(state.orderTab === "pending" ? "empty_pending" : "empty_history")}</div>`;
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
      title: t("approve_q"),
      message: t("approve_msg", { q: p.risk.suggested_order_quantity, name: p.name, sup: p.supplier, v: money.format(p.order_value) }),
      ok: t("approve"),
    });
    if (!ok) return;
  }
  if (act === "reject") {
    const ok = await confirmAlert({ title: t("reject_q"), message: t("reject_msg", { name: p.name }), ok: t("reject"), destructive: true });
    if (!ok) return;
  }
  busy(true);
  try {
    await api("/api/orders", { name, action: act });
    await load(false);
    banner(act === "approve" ? t("b_approved", { name }) : act === "reject" ? t("b_rejected", { name }) : t("b_undone"));
  } catch (e) {
    banner(t("b_fail"));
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
    "Unit cost:  " + money.format(p.unit_cost) + (activeCurrency() !== "USD" ? " (" + money.usd(p.unit_cost) + ")" : ""),
    "Total:      " + money.format(p.order_value) + (activeCurrency() !== "USD" ? " (" + money.usd(p.order_value) + ")" : ""),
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
  const verdict = t("verdict_" + r.risk_level);

  const body = $("sheetBody");
  const scroll = body.scrollTop;
  body.innerHTML = `
    <div class="sheet-top">
      <span class="tile art">${productArt(p.category)}</span>
      <span class="txt"><h2>${esc(p.name)}</h2><small>${esc(p.supplier)} · ${esc(p.supplier_city)}</small></span>
      <button class="done-btn" id="sheetDone">${t("done")}</button>
    </div>
    <div class="qa-row in-sheet">
      <button class="qa" data-qa="order"><i class="green">${icon("file")}</i><span>${t("qa_order")}</span></button>
      <button class="qa" data-qa="ask"><i class="purple">${icon("sparkles")}</i><span>${t("qa_ai")}</span></button>
      <button class="qa" data-qa="storm"><i class="indigo">${icon("storm")}</i><span>${t("qa_storm")}</span></button>
      <button class="qa" data-qa="share"><i class="orange">${icon("share")}</i><span>${t("qa_share")}</span></button>
    </div>
    <div class="gauge-card">
      <div class="gauge">
        <svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="50" stroke="var(--fill)" stroke-width="12" fill="none"/>
          <circle cx="60" cy="60" r="50" stroke="${color}" stroke-width="12" fill="none" stroke-linecap="round"
            stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - ratio)}" style="transition:stroke-dashoffset .6s"/></svg>
        <div class="g-in"><b>${r.days_of_stock_left}</b><small>${t("days_left")}</small></div>
      </div>
      <div class="gauge-facts">
        <span class="pill ${r.risk_level}">${riskName(r.risk_level)}</span>
        <p>${verdict}</p>
        <p>${t("new_order_in", { n: days(r.days_until_new_order_arrives) })}</p>
      </div>
    </div>
    <div class="stats">
      <div class="stat"><small><i class="ci teal">${icon("package")}</i>${t("in_stock")}</small><b>${p.stock} <span>${t("units")}</span></b></div>
      <div class="stat"><small><i class="ci purple">${icon("activity")}</i>${t("use_day")}</small><b>${p.daily_usage} <span>${t("units")}</span></b></div>
      <div class="stat"><small><i class="ci orange">${icon("truck")}</i>${t("lead_time")}</small><b>${p.lead_time_days} <span>${t("days_w")}</span></b></div>
      <div class="stat"><small><i class="ci blue">${icon("cloudRain")}</i>${t("wx_delay")}</small><b>+${delayOf(p)} <span>${t("days_w")}</span></b></div>
    </div>

    <h3 class="section">${t("forecast_title")}</h3>
    <div class="chart-card">${stockChart(p)}</div>
    <p class="footnote">${t("chart_note")}</p>

    <h3 class="section">${t("wx7")} <span class="section-note">${esc(p.supplier_city)}</span></h3>
    ${fc.length ? `<div class="forecast">${fc.map((d) => {
      const day = new Date(d.date + "T12:00").toLocaleDateString(locale(), { weekday: "short" });
      const rain = d.rain || 0;
      return `<div class="${rain > 5 ? "wet" : ""}"><span class="d">${esc(day)}</span>${icon(wxIcon(d.code))}
        <span class="bar"><i style="height:${Math.max(6, (rain / maxRain) * 100)}%"></i></span><span class="mm">${rain}</span></div>`;
    }).join("")}</div><p class="footnote">${t("rain_note")}</p>`
    : `<div class="group"><div class="row"><span class="tile" style="background:var(--label-3)">${icon("cloud")}</span><span class="txt"><b>${t("no_wx")}</b><small>${t("no_wx_sub")}</small></span></div></div>`}
    <button class="storm-btn ${p.storm_days ? "on" : ""}" id="stormBtn">${icon("storm")}<span>${p.storm_days ? t("storm_clear") : t("storm_sim", { n: 3 })}</span></button>
    <p class="footnote">${t("storm_note")}</p>

    ${p.order_status !== "none" ? `<h3 class="section" id="sheetOrder">${t("purchase_order")}</h3>${orderCard(p, 0)}` : ""}

    <h3 class="section">${t("what_if")}</h3>
    <div class="sim">
      <label class="slider"><span class="lbl">${t("sim_stock")} <output id="oStock"></output></span><input type="range" id="sStock" min="0" max="${Math.max(600, p.stock * 2)}" step="5" value="${p.stock}"></label>
      <label class="slider"><span class="lbl">${t("sim_use")} <output id="oUse"></output></span><input type="range" id="sUse" min="1" max="${Math.max(80, p.daily_usage * 2)}" step="1" value="${p.daily_usage}"></label>
      <label class="slider"><span class="lbl">${t("sim_delay")} <output id="oDelay"></output></span><input type="range" id="sDelay" min="0" max="10" step="1" value="${delayOf(p)}"></label>
      <div class="sim-out" id="simOut"></div>
    </div>
    <p class="footnote">${t("sim_note")}</p>`;

  $("sheetDone").onclick = closeDetail;
  $("stormBtn").onclick = () => toggleStorm(p);
  body.querySelectorAll("[data-qa]").forEach((b) => b.addEventListener("click", () => sheetAction(b.dataset.qa, p)));
  ["sStock", "sUse", "sDelay"].forEach((id) => $(id).addEventListener("input", () => simulate(p)));
  simulate(p);
  if (keepScroll) body.scrollTop = scroll; else body.scrollTop = 0;

  $("sheet").classList.add("open");
  $("sheet").setAttribute("aria-hidden", "false");
  $("sheetBackdrop").classList.add("show");
  $("tabbar").classList.add("hide");
}

/* Stock forecast chart: stock goes down by the daily usage each day.
   The numbers it marks (days left, arrival day) come from Python's calculate_risk. */
function stockChart(p) {
  const r = p.risk;
  const left = r.days_of_stock_left, arrive = r.days_until_new_order_arrives;
  const D = Math.min(30, Math.max(7, Math.ceil(Math.max(left, arrive)) + 2));
  const W = 400, H = 180, L = 40, R = 14, T = 16, B = 28;
  const maxY = Math.max(p.stock, p.daily_usage, 1);
  const x = (d) => L + (Math.min(d, D) / D) * (W - L - R);
  const y = (v) => T + (1 - v / maxY) * (H - T - B);
  const out = Math.min(left, D);
  const line = `M${x(0)},${y(p.stock)} L${x(out)},${y(Math.max(0, p.stock - p.daily_usage * out))} L${x(D)},${y(Math.max(0, p.stock - p.daily_usage * D))}`;
  const area = `${line} L${x(D)},${y(0)} L${x(0)},${y(0)} Z`;
  const color = RISK_HEX[r.risk_level];
  const gap = arrive > left ? Math.round((arrive - left) * 10) / 10 : 0;
  const step = D > 14 ? 5 : D > 8 ? 2 : 1;
  const ticks = [];
  for (let d = 0; d <= D; d += step) ticks.push(`<text class="ax" x="${x(d)}" y="${H - 8}" text-anchor="middle">${d === 0 ? t("tab_today") : d}</text>`);
  const gridY = [0, 0.5, 1].map((f) => `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(maxY * f)}" y2="${y(maxY * f)}"/><text class="ax" x="${L - 6}" y="${y(maxY * f) + 4}" text-anchor="end">${Math.round(maxY * f)}</text>`).join("");
  return `<svg viewBox="0 0 ${W} ${H}" class="stock-chart" role="img" aria-label="${esc(t("forecast_title"))}">
    ${gridY}
    ${gap ? `<rect class="gap" x="${x(left)}" y="${y(0) - 16}" width="${x(arrive) - x(left)}" height="16" rx="4"/>
      <text class="gap-t" x="${(x(left) + x(arrive)) / 2}" y="${y(0) - 22}" text-anchor="middle">${esc(t("chart_gap", { n: gap }))}</text>` : ""}
    <path d="${area}" fill="${color}" opacity=".13"/>
    <path d="${line}" fill="none" stroke="${color}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round" class="draw"/>
    <line class="arrive" x1="${x(arrive)}" x2="${x(arrive)}" y1="${T}" y2="${y(0)}"/>
    <text class="arrive-t" x="${x(arrive) + (x(arrive) > W - 90 ? -6 : 6)}" y="${T + 10}" text-anchor="${x(arrive) > W - 90 ? "end" : "start"}">${esc(t("chart_arrives"))}</text>
    ${left <= D ? `<circle cx="${x(left)}" cy="${y(0)}" r="5.5" fill="${color}" stroke="var(--card)" stroke-width="2"/>` : ""}
    ${ticks.join("")}
  </svg>`;
}

/* Quick actions inside a product's details. */
function sheetAction(kind, p) {
  if (kind === "storm") return toggleStorm(p);
  if (kind === "share") return shareReport(p);
  if (kind === "order") {
    const el = $("sheetOrder");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    else banner(t("no_order_needed", { name: p.name }));
    return;
  }
  if (kind === "ask") {  // prepare the question; the user presses send (saves Gemini quota)
    closeDetail();
    showTab("chat");
    $("chatInput").value = t("ask_about", { name: p.name });
    setTimeout(() => $("chatInput").focus(), 300);
    banner(t("ai_prefilled"));
  }
}

/* A short text report of the stock risk: shared with the system share sheet,
   or copied to the clipboard, or downloaded as a .txt file. */
async function shareReport(only) {
  const list = only ? [only] : state.products;
  const lines = [
    t("report_title") + " · " + new Date().toLocaleString(locale(), { dateStyle: "medium", timeStyle: "short" }),
    "",
    ...list.map((p) => `• ${p.name}: ${riskName(p.risk.risk_level)} · ${t("row_sub", { d: p.risk.days_of_stock_left, l: p.risk.days_until_new_order_arrives })}` +
      (p.order_status === "pending" ? ` · ${t("units_x", { q: p.risk.suggested_order_quantity, c: money.format(p.unit_cost) })} = ${money.format(p.order_value)}` : "")),
  ];
  const text = lines.join("\n");
  try {
    if (navigator.share) { await navigator.share({ title: t("report_title"), text }); return; }
  } catch (e) { if (e && e.name === "AbortError") return; }
  try {
    await navigator.clipboard.writeText(text);
    banner(t("report_copied"));
  } catch (e) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    a.download = "reorderai-report.txt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
}

/* Demo: simulate a storm at this product's supplier (+3 delay days), or clear it. */
async function toggleStorm(p) {
  const on = !p.storm_days;
  const city = p.supplier_city;
  const before = Object.fromEntries(state.products.map((x) => [x.name, x.risk.risk_level]));
  busy(true);
  try {
    await api("/api/storm", { city, on });
    await load(false);
    if (on) {
      const worse = state.products.find((x) => x.supplier_city === city && x.risk.risk_level === "HIGH" && before[x.name] !== "HIGH");
      banner(t("storm_banner", { city, n: 3 }) + (worse ? " " + t("storm_now_high", { name: worse.name }) : ""), () => openDetail(p.name));
    } else {
      banner(t("storm_cleared", { city }));
    }
  } catch (e) {
    banner(t("b_fail"));
  } finally { busy(false); }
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
  $("oStock").textContent = t("o_units", { n: stock });
  $("oUse").textContent = t("o_day", { n: use });
  $("oDelay").textContent = t("o_delay", { n: delay });
  ["sStock", "sUse", "sDelay"].forEach((id) => {
    const el = $(id);
    el.style.setProperty("--p", ((el.value - el.min) / (el.max - el.min)) * 100 + "%");
  });
  clearTimeout(simTimer);
  simTimer = setTimeout(async () => {
    try {
      const r = await api("/api/simulate", { stock, daily_usage: use, lead_time_days: p.lead_time_days, delay });
      $("simOut").innerHTML = `
        <div class="num" style="color:${RISK_HEX[r.risk_level]}">${r.days_of_stock_left}<small>${t("days_left")}</small></div>
        <div><span class="pill ${r.risk_level}">${riskName(r.risk_level)}</span><br>
        ${t("sim_res", { a: days(r.days_until_new_order_arrives), q: t("o_units", { n: r.suggested_order_quantity }), v: money.format(r.suggested_order_quantity * p.unit_cost) })}</div>`;
    } catch (e) {
      $("simOut").textContent = t("sim_fail");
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
    typing.innerHTML = t("chat_fail");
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

/* ---------------- appearance (light / dark / auto) ---------------- */
const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");
state.theme = ["light", "dark"].includes(store("reorderai-theme")) ? store("reorderai-theme") : "auto";

function applyTheme() {
  const dark = state.theme === "dark" || (state.theme === "auto" && darkQuery.matches);
  const root = document.documentElement;
  root.classList.toggle("theme-dark", dark);
  root.classList.toggle("theme-light", !dark);
  $("themeBtn").innerHTML = icon(state.theme === "auto" ? "contrast" : dark ? "moon" : "sun");
  $("themeBtn").title = t("theme_now", { v: t(state.theme) });
}

function setTheme(value, announce = false) {
  state.theme = value;
  store("reorderai-theme", value === "auto" ? null : value);
  applyTheme();
  if (state.detail === SETTINGS) openSettings(true);
  if (announce) banner(t("theme_now", { v: t(value) }));
}

darkQuery.addEventListener("change", () => { if (state.theme === "auto") applyTheme(); });
$("themeBtn").addEventListener("click", () => {
  const order = ["auto", "light", "dark"];
  setTheme(order[(order.indexOf(state.theme) + 1) % 3], true);
});

/* ---------------- language ---------------- */
function markLang() {
  $("langSwitch").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.lang === LANG));
}
$("langSwitch").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-lang]");
  if (b) setLang(b.dataset.lang);
});
/* ---------------- currency ---------------- */
$("curSelect").addEventListener("change", (e) => setCurrency(e.target.value));
window.addEventListener("reorderai:currency", () => {
  fillCurrencySelect($("curSelect"));
  if (state.data) renderAll();
  else if (state.detail === SETTINGS) openSettings(true);
});

window.addEventListener("reorderai:lang", () => {
  markLang();
  fillCurrencySelect($("curSelect"));
  applyTheme();
  tickClock();
  if (state.data) renderAll();
  else if (state.detail === SETTINGS) openSettings(true);
});

/* ---------------- settings sheet (iOS style) ---------------- */
const SETTINGS = "__settings";
function openSettings(keepScroll = false) {
  state.detail = SETTINGS;
  const body = $("sheetBody");
  const scroll = body.scrollTop;
  const themes = [["auto", "contrast"], ["light", "sun"], ["dark", "moon"]];
  body.innerHTML = `
    <div class="sheet-top">
      <span class="tile">${icon("settings")}</span>
      <span class="txt"><h2>${t("settings")}</h2><small>ReorderAI</small></span>
      <button class="done-btn" id="sheetDone">${t("done")}</button>
    </div>
    <h3 class="section">${t("appearance")}</h3>
    <div class="theme-pick">
      ${themes.map(([v, ic]) => `
        <button class="theme-opt ${state.theme === v ? "on" : ""}" data-theme-set="${v}">
          <span class="theme-prev ${v}"><i></i><i></i><i></i></span>
          <span class="theme-name">${icon(ic)}${t(v)}</span>
        </button>`).join("")}
    </div>
    <p class="footnote">${t("auto")}: ${t("auto_sub")}</p>
    <h3 class="section">${t("language")}</h3>
    <div class="group">
      ${Object.keys(LANG_NAMES).map((k) => `
        <button class="row lang-row" data-lang-set="${k}">
          <span class="tile accent">${icon("globe")}</span>
          <span class="txt"><b>${LANG_NAMES[k]}</b><small>${k.toUpperCase()}</small></span>
          ${LANG === k ? `<span class="check">${icon("check")}</span>` : ""}
        </button>`).join("")}
    </div>
    <h3 class="section">${t("currency")}</h3>
    <div class="group cur-group">
      ${availableCurrencies().map(([c, region]) => `
        <button class="row" data-cur-set="${c}">
          <span class="tile cur-sym">${esc(currencySymbol(c))}</span>
          <span class="txt"><b>${esc(currencyName(c))}</b><small>${c} · ${esc(regionName(region))}</small></span>
          ${activeCurrency() === c ? `<span class="check">${icon("check")}</span>` : ""}
        </button>`).join("")}
    </div>
    <p class="footnote">${t(FX.live ? "rates_live" : "rates_approx", { src: FX.source })}. ${t("cur_note")}</p>
    <h3 class="section">${t("about")}</h3>
    <div class="group">
      <div class="row"><span class="tile accent">${icon("shield")}</span><span class="txt"><b>ReorderAI</b><small>${t("version")} 1.2</small></span></div>
      <button class="row" id="settingsReplay"><span class="tile accent">${icon("refresh")}</span><span class="txt"><b>${t("replay")}</b></span><span class="chev">${icon("chevron")}</span></button>
    </div>
    <p class="footnote">${t("about_text")}</p>`;
  $("sheetDone").onclick = closeDetail;
  $("settingsReplay").onclick = replayIntro;
  body.querySelectorAll("[data-theme-set]").forEach((b) => b.addEventListener("click", () => setTheme(b.dataset.themeSet)));
  body.querySelectorAll("[data-lang-set]").forEach((b) => b.addEventListener("click", () => setLang(b.dataset.langSet)));
  body.querySelectorAll("[data-cur-set]").forEach((b) => b.addEventListener("click", () => setCurrency(b.dataset.curSet)));
  body.scrollTop = keepScroll ? scroll : 0;
  $("sheet").classList.add("open");
  $("sheet").setAttribute("aria-hidden", "false");
  $("sheetBackdrop").classList.add("show");
  $("tabbar").classList.add("hide");
}
$("settingsBtn").addEventListener("click", () => openSettings());

/* ---------------- lock screen + home screen (only inside the device frame) ---------------- */
/* Generic apps around ReorderAI on the home screen: [name key, icon in appicons.js] */
const HOME_APPS = [
  ["a_mail", "mail"], ["a_cal", "calendar"], ["a_photos", "photos"], ["a_camera", "camera"],
  ["a_maps", "maps"], ["a_clock", "clock"], ["a_weather", "weather"], ["a_notes", "notes"],
  ["a_social", "social"], ["a_videos", "videos"], ["a_clips", "clips"], ["a_wallet", "wallet"],
  ["a_calc", "calculator"], ["settings", "settings"],
];
const DOCK_APPS = [["a_msg", "messages"], ["a_web", "browser"], ["a_music", "music"], ["a_files", "files"]];

function shown(id) { return !$(id).hidden; }
function updateDarkTop() {
  const dark = shown("lock") || shown("home") || !$("splash").classList.contains("hide");
  $("screen").classList.toggle("on-dark", dark);
}

function renderLock() {
  const d = new Date();
  $("lockTime").textContent = (d.getHours() % 12 || 12) + ":" + String(d.getMinutes()).padStart(2, "0");
  $("lockDate").textContent = d.toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long" });
  if (!state.products.length) { $("lockNotes").innerHTML = ""; return; }
  const worst = state.products[0];
  const pending = state.products.filter((p) => p.order_status === "pending");
  const notes = [];
  if (worst.risk.risk_level !== "LOW") {
    notes.push({ open: worst.name, text: t("warn_banner", { name: worst.name, d: worst.risk.days_of_stock_left }) });
  }
  if (pending.length) {
    notes.push({ go: "orders", text: t("notif_orders", { n: pending.length, v: money.format(pending.reduce((s, p) => s + p.order_value, 0)) }) });
  }
  $("lockNotes").innerHTML = notes.map((n, i) => `
    <button class="lock-note" ${n.open ? `data-note-open="${esc(n.open)}"` : `data-note-go="${n.go}"`} style="animation-delay:${0.15 + i * 0.12}s">
      <span class="app-icon small"><img src="logo.svg" alt=""></span>
      <span class="ln-text"><span class="ln-head"><b>ReorderAI</b><span>${t("now")}</span></span><span class="ln-body">${esc(n.text)}</span></span>
    </button>`).join("");
}

function appIcon(label, key, extra = "") {
  const now = new Date();
  const draw = APP_ICON_SVG[key];
  const art = key === "calendar" ? draw(now, locale()) : key === "clock" ? draw(now) : draw();
  return `<button class="sb-app" ${extra}><span class="sb-ic real">${art}</span><span class="sb-name">${esc(label)}</span></button>`;
}

function renderHomeScreen() {
  const ps = state.products;
  const risky = ps.filter((p) => p.risk.risk_level !== "LOW").length;
  const pending = ps.filter((p) => p.order_status === "pending");
  const next = ps.length ? ps.reduce((a, b) => (b.risk.days_of_stock_left < a.risk.days_of_stock_left ? b : a)) : null;
  const level = ps.some((p) => p.risk.risk_level === "HIGH") ? "HIGH" : risky ? "MEDIUM" : "LOW";
  const widget = `
    <button class="sb-widget ${level}" data-launch="1">
      <span class="w-head"><img src="logo.svg" alt=""><b>ReorderAI</b><span>${t("supply_risk")}</span></span>
      <span class="w-stats">
        <span><b>${risky}</b><small>${t("w_risk")}</small></span>
        <span><b>${pending.length}</b><small>${t("to_approve")}</small></span>
        <span><b>${money.format(pending.reduce((s, p) => s + p.order_value, 0))}</b><small>${t("order_value")}</small></span>
      </span>
      ${next ? `<span class="w-next">${t("fc_next")}: <b>${esc(next.name)}</b> · ${days(next.risk.days_of_stock_left)}</span>` : ""}
    </button>`;
  const reorder = `<button class="sb-app" data-launch="1" id="reorderIcon"><span class="sb-ic brand"><img src="logo.svg" alt=""></span><span class="sb-name">ReorderAI</span>${pending.length ? `<em class="sb-badge">${pending.length}</em>` : ""}</button>`;
  $("sbGrid").innerHTML = widget + reorder + HOME_APPS.map(([k, ic]) => appIcon(t(k), ic, "data-wiggle")).join("");
  $("sbDock").innerHTML = DOCK_APPS.map(([k, ic]) => appIcon(t(k), ic, "data-wiggle")).join("");
}

function showLock() {
  closeDetail();
  renderLock();
  $("wall").hidden = false;
  $("lock").hidden = false;
  $("lock").classList.remove("unlocking");
  $("home").hidden = true;
  updateDarkTop();
}

function unlock(thenOpen) {
  const lock = $("lock");
  renderHomeScreen();
  $("home").hidden = false;
  $("home").classList.add("appear");
  lock.classList.add("unlocking");
  setTimeout(() => {
    lock.hidden = true;
    lock.classList.remove("unlocking");
    $("home").classList.remove("appear");
    updateDarkTop();
    if (thenOpen) launchApp(thenOpen);
  }, 420);
}

function goHome() {
  if (!document.body.classList.contains("framed") || shown("lock") || shown("home")) return;
  closeDetail();
  renderHomeScreen();
  $("wall").hidden = false;
  $("home").hidden = false;
  $("home").classList.add("zoom-back");
  updateDarkTop();
  setTimeout(() => $("home").classList.remove("zoom-back"), 400);
}

/* Open the app from the home screen. thenOpen: { product } or { tab } to jump to after launch. */
function launchApp(thenOpen) {
  const screen = $("screen").getBoundingClientRect();
  const iconEl = $("reorderIcon");
  const r = iconEl ? iconEl.getBoundingClientRect() : screen;
  const ox = (r.left + r.width / 2 - screen.left) / state.scale;
  const oy = (r.top + r.height / 2 - screen.top) / state.scale;
  const after = () => {
    if (thenOpen && thenOpen.product) openDetail(thenOpen.product);
    if (thenOpen && thenOpen.tab) showTab(thenOpen.tab);
  };
  const hideHome = () => { $("home").hidden = true; $("wall").hidden = true; updateDarkTop(); };

  if (state.launched) {  // app already running: just zoom back in
    $("views").style.transformOrigin = `${ox}px ${oy}px`;
    $("screen").classList.add("app-open");
    setTimeout(() => $("screen").classList.remove("app-open"), 420);
    hideHome();
    after();
    return;
  }
  state.launched = true;
  const splash = $("splash");
  splash.style.transformOrigin = `${ox}px ${oy}px`;
  splash.classList.remove("hide");
  splash.classList.add("launch");
  setTimeout(hideHome, 380);
  runSplash(after);
}

/* Splash → welcome (first run only) → app. */
function runSplash(after) {
  updateDarkTop();
  setTimeout(() => {
    const firstRun = store("reorderai-intro") !== "done";
    if (firstRun) $("welcome").hidden = false;
    $("splash").classList.add("hide");
    $("splash").classList.remove("launch");
    state.ready = true;
    updateDarkTop();
    if (!firstRun) { if (state.data) maybeWarn(); if (after) after(); }
    else state.afterWelcome = after;
  }, 1250);
}

$("lock").addEventListener("click", (e) => {
  const note = e.target.closest("[data-note-open], [data-note-go]");
  if (note && note.dataset.noteOpen) { e.stopPropagation(); return unlock({ product: note.dataset.noteOpen }); }
  if (note && note.dataset.noteGo) { e.stopPropagation(); return unlock({ tab: note.dataset.noteGo }); }
  unlock();
});
$("home").addEventListener("click", (e) => {
  if (e.target.closest("[data-launch]")) return launchApp();
  const other = e.target.closest("[data-wiggle]");
  if (other) { other.classList.remove("wiggle"); void other.offsetWidth; other.classList.add("wiggle"); }
});
$("homeHit").addEventListener("click", goHome);
$("lockBtn").addEventListener("click", () => { if (document.body.classList.contains("framed")) showLock(); });

/* ---------------- startup ---------------- */
function startApp() {
  hydrateIcons();
  setLang(LANG);
  applyTheme();
  setDevice(state.device);
  setInterval(() => { tickClock(); if (shown("lock")) renderLock(); if (shown("home")) renderHomeScreen(); }, 15000);
  window.addEventListener("resize", fitDevice);
  load();

  // Inside the device frame the demo starts like a real device: lock screen → home → app.
  let seen = false;
  try { seen = sessionStorage.getItem("reorderai-booted") === "1"; sessionStorage.setItem("reorderai-booted", "1"); } catch (e) { /* ignore */ }
  if (document.body.classList.contains("framed") && !seen) {
    $("splash").classList.add("hide");
    showLock();
  } else {
    state.launched = true;
    runSplash();
  }

  $("welcomeBtn").addEventListener("click", () => {
    store("reorderai-intro", "done");
    $("welcome").classList.add("hide");
    setTimeout(() => {
      $("welcome").hidden = true;
      $("welcome").classList.remove("hide");
      if (state.data) maybeWarn();
      if (state.afterWelcome) { state.afterWelcome(); state.afterWelcome = null; }
    }, 450);
  });
}

/* Replay the whole intro: lock screen, home screen, splash and welcome. */
function replayIntro() {
  store("reorderai-intro", null);
  try { sessionStorage.removeItem("reorderai-booted"); } catch (e) { /* ignore */ }
  location.reload();
}

startApp();
