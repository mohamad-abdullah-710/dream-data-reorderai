/* ReorderAI dashboard */
const HOME = { name: "Your warehouse", city: "Istanbul", lat: 41.01, lon: 28.98 };
const RISK_COLOR = { HIGH: "#e5484d", MEDIUM: "#e8890c", LOW: "#12a150" };
const RISK_ORDER = { HIGH: 0, MEDIUM: 1, LOW: 2 };

const state = { data: null, map: null, mapLayer: null, sessionId: newSessionId() };
const $ = (id) => document.getElementById(id);

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function newSessionId() {
  try {
    const saved = sessionStorage.getItem("reorderai-session");
    if (saved) return saved;
    const id = "s" + Math.random().toString(36).slice(2, 10);
    sessionStorage.setItem("reorderai-session", id);
    return id;
  } catch (e) {
    return "s" + Math.random().toString(36).slice(2, 10);
  }
}

async function api(path, body) {
  const res = await fetch(path, body
    ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
    : undefined);
  if (!res.ok) {
    const err = new Error("Request failed: " + res.status);
    err.status = res.status;
    try { err.data = await res.json(); } catch (e) { err.data = {}; }
    throw err;
  }
  return res.json();
}

/* ---------------- accounts (only when the server has REQUIRE_LOGIN=1) ----------------
   The login page, account menu, change name and admin page are in account.js. */
function isAdmin() { const d = state.data; return !d || !d.accounts || d.admin; }

function renderAdmin() {
  renderAccountButton(state.data || {});
  document.body.classList.toggle("view-only", !isAdmin());
}

function toast(text) {
  let el = document.querySelector(".toast");
  if (!el) {
    el = document.createElement("div");
    el.className = "toast";
    document.body.appendChild(el);
  }
  el.innerHTML = icon("check") + esc(text);
  el.classList.add("show");
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove("show"), 2400);
}

/* ---------------- weather helpers ---------------- */
function wxIcon(code) {
  if (code == null) return "cloud";
  if (code >= 95) return "storm";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "cloudRain";
  if (code === 3 || code === 45 || code === 48) return "cloud";
  if (code === 1 || code === 2) return "cloudSun";
  return "sun";
}

function worstCode(forecast) {
  return forecast && forecast.length ? Math.max(...forecast.map((d) => d.code ?? 0)) : null;
}

function delayOf(p) {
  return (p.weather_ok ? p.weather.expected_delay_days : 0) + (p.storm_days || 0);
}

/* ---------------- load + render ---------------- */
async function load(force = false) {
  const btn = $("refreshBtn");
  btn.classList.add("spin");
  try {
    state.data = await api("/api/dashboard" + (force ? "?refresh=1" : ""));
    render();
    renderAdmin();
    if (force) toast("Live data refreshed");
  } catch (e) {
    if (e.status === 401) return showLogin(e.data);  // not logged in: show the login page
    $("updated").textContent = "Server not reachable";
  } finally {
    btn.classList.remove("spin");
  }
}

function render() {
  const d = state.data;
  const products = [...d.products].sort((a, b) => {
    const riskDiff =
      RISK_ORDER[a.risk.risk_level] - RISK_ORDER[b.risk.risk_level];
  
    if (riskDiff !== 0) return riskDiff;
  
    const aDays = a.risk.days_of_stock_left;
    const bDays = b.risk.days_of_stock_left;
  
    if (aDays === null && bDays === null) return 0;
    if (aDays === null) return 1;
    if (bDays === null) return -1;
  
    return aDays - bDays;
  });

  const time = new Date(d.generated_at);
  $("updated").textContent = "Updated " + time.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  $("modelChip").lastChild.textContent = d.ai_ready ? "AI · " + d.model : "AI · no API key";
  $("drawerModel").textContent = "Gemini agent (" + d.model + ") · uses the same tools";

  renderKPIs(products);
  if (!state.counted) { state.counted = true; countUp(); }
  renderMap(products);
  renderAlerts(products);
  renderTable(products);
  renderMarket(products);
  renderOrders(products);
  renderSimulatorOptions(products);
}

function renderKPIs(products) {
  const high = products.filter((p) => p.risk.risk_level === "HIGH");
  const medium = products.filter((p) => p.risk.risk_level === "MEDIUM");
  const next = products
  .filter((p) => p.risk.days_of_stock_left !== null)
  .reduce(
    (a, b) =>
      !a || b.risk.days_of_stock_left < a.risk.days_of_stock_left
        ? b
        : a,
    null
  );
  const pending = products.filter((p) => p.order_status === "pending");
  const approved = products.filter((p) => p.order_status === "approved");
  const pendingValue = pending.reduce((s, p) => s + p.order_value, 0);
  const approvedValue = approved.reduce((s, p) => s + p.order_value, 0);

  const cards = [
    { cls: "", ic: "package", label: "Products monitored", value: products.length,
      sub: products.length + " suppliers · " + new Set(products.map((p) => p.supplier_city)).size + " cities" },
    { cls: "high", ic: "alert", label: "High risk", value: high.length,
      sub: high.length ? high.map((p) => p.name).join(", ") : "Nothing critical", },
    { cls: "medium", ic: "clock", label: "Next stock-out",
      value: next ? next.risk.days_of_stock_left : "N/A",
      unit: next ? "days" : "",
      sub: next ? next.name : "No products currently being consumed" },
    { cls: "violet", ic: "coins", label: "Awaiting your approval", value: money.format(pendingValue),
      sub: pending.length + " draft orders" + (approved.length ? " · " + money.format(approvedValue) + " approved" : "") },
  ];

  $("kpis").innerHTML = cards.map((c, i) => `
    <div class="card kpi ${c.cls} fade-in" style="animation-delay:${i * 60}ms">
      <div class="k-icon">${icon(c.ic)}</div>
      <div class="k-label">${esc(c.label)}</div>
      <div class="k-value"><span class="k-num">${esc(c.value)}</span>${c.unit ? `<small>${esc(c.unit)}</small>` : ""}</div>
      <div class="k-sub">${esc(c.sub)}</div>
    </div>`).join("");
}

/* ---------------- map ---------------- */
function curve(a, b, steps = 40) {
  const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const dx = b[1] - a[1], dy = b[0] - a[0];
  const ctrl = [mid[0] + dx * 0.18, mid[1] - dy * 0.18];
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push([
      (1 - t) ** 2 * a[0] + 2 * (1 - t) * t * ctrl[0] + t ** 2 * b[0],
      (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * ctrl[1] + t ** 2 * b[1],
    ]);
  }
  return pts;
}

function popupHtml(p) {
  const r = p.risk;
  const wx = p.weather_ok
    ? `${p.weather.max_rain_mm} mm rain · ${p.weather.max_wind_kmh} km/h wind`
    : "Weather unavailable";
  return `<div class="pop-title">${esc(p.supplier)}</div>
    <div class="pop-sub">${esc(p.supplier_city)} · supplies ${esc(p.name)}</div>
    <div style="margin-top:8px"><span class="badge ${r.risk_level}">${r.risk_level}</span></div>
    <div style="margin-top:8px">${r.days_of_stock_left === null ? "No consumption" : r.days_of_stock_left + " days of stock"} · arrives in ${r.days_until_new_order_arrives} days</div>
    <div class="pop-sub">${esc(wx)}</div>`;
}

/* Supplier map drawn as SVG with real country shapes (Natural Earth via world-atlas).
   No map tiles, so no API key is needed. Click a supplier to see its details. */
const LAND_URL = "https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/land-110m.json";
let landPromise = null;
function loadLand() {
  if (!landPromise) {
    landPromise = (async () => {
      try {
        if (!window.topojson) return null;
        const topo = await fetch(LAND_URL).then((r) => r.json());
        return topojson.feature(topo, topo.objects.land);
      } catch (e) { return null; }
    })();
  }
  return landPromise;
}

async function renderMap(products) {
  const box = $("map");
  const land = await loadLand();
  if (!window.d3 || !d3.geoNaturalEarth1) return renderSvgMap(products);
  const W = box.clientWidth || 800, H = box.clientHeight || 360;
  const pts = products.map((p) => [p.lon, p.lat]).concat([[HOME.lon, HOME.lat]]);
  const proj = d3.geoNaturalEarth1().fitExtent([[60, 40], [W - 60, H - 30]], { type: "MultiPoint", coordinates: pts });
  const path = d3.geoPath(proj);
  const home = proj([HOME.lon, HOME.lat]);
  const lanes = [], pins = [];
  products.forEach((p) => {
    const a = proj([p.lon, p.lat]);
    const c = RISK_COLOR[p.risk.risk_level];
    const mx = (a[0] + home[0]) / 2, my = (a[1] + home[1]) / 2 - Math.hypot(home[0] - a[0], home[1] - a[1]) * 0.22;
    lanes.push(`<path class="lane" d="M${a[0]},${a[1]} Q${mx},${my} ${home[0]},${home[1]}" stroke="${c}" stroke-width="2" fill="none" opacity="0.8"/>`);
    const right = a[0] < W - 120;
    pins.push(`<g class="sup" data-sup="${esc(p.name)}"><title>${esc(p.supplier)} · ${esc(p.supplier_city)}</title>
      ${p.risk.risk_level === "LOW" ? "" : `<circle class="ring" cx="${a[0]}" cy="${a[1]}" r="7" fill="${c}" opacity=".5"/>`}
      <circle cx="${a[0]}" cy="${a[1]}" r="7" fill="${c}" stroke="#fff" stroke-width="2"/>
      <text x="${right ? a[0] + 12 : a[0] - 12}" y="${a[1] + 4}" text-anchor="${right ? "start" : "end"}" style="fill:var(--text)" font-size="12">${esc(p.supplier_city)}</text></g>`);
  });
  box.innerHTML = `<svg class="map-fallback" viewBox="0 0 ${W} ${H}">
    ${land ? `<path class="land" d="${path(land)}"/>` : ""}${lanes.join("")}${pins.join("")}
    <circle class="ring" cx="${home[0]}" cy="${home[1]}" r="8" style="fill:var(--home)" opacity=".5"/>
    <circle cx="${home[0]}" cy="${home[1]}" r="8" style="fill:var(--home)" stroke="#fff" stroke-width="2"/>
    <text x="${home[0] + 12}" y="${home[1] - 10}" style="fill:var(--home)" font-size="12" font-weight="600">${HOME.city} (warehouse)</text></svg>
    <div class="map-pop" id="mapPop" hidden></div>`;
}

$("map").addEventListener("click", (e) => {
  const g = e.target.closest("[data-sup]");
  const pop = $("mapPop");
  if (!pop) return;
  if (!g) { pop.hidden = true; return; }
  const p = state.data.products.find((x) => x.name === g.dataset.sup);
  const r = $("map").getBoundingClientRect();
  pop.innerHTML = popupHtml(p);
  pop.style.left = Math.min(e.clientX - r.left + 12, r.width - 250) + "px";
  pop.style.top = Math.max(e.clientY - r.top - 20, 8) + "px";
  pop.hidden = false;
});

/* Offline fallback: simple world grid with supplier routes (no map tiles needed). */
function renderSvgMap(products) {
  const W = 800, H = 380;
  const lats = products.map((p) => p.lat).concat(HOME.lat), lons = products.map((p) => p.lon).concat(HOME.lon);
  const pad = 14;
  const lon0 = Math.min(...lons) - pad, lon1 = Math.max(...lons) + pad;
  const lat0 = Math.min(...lats) - pad, lat1 = Math.max(...lats) + pad;
  const proj = (lat, lon) => [((lon - lon0) / (lon1 - lon0)) * W, ((lat1 - lat) / (lat1 - lat0)) * H];
  let grid = "";
  for (let lon = -180; lon <= 180; lon += 15) { const [x] = proj(0, lon); grid += `<line x1="${x}" y1="0" x2="${x}" y2="${H}"/>`; }
  for (let lat = -75; lat <= 75; lat += 15) { const [, y] = proj(lat, 0); grid += `<line x1="0" y1="${y}" x2="${W}" y2="${y}"/>`; }
  const [hx, hy] = proj(HOME.lat, HOME.lon);
  const items = products.map((p) => {
    const [x, y] = proj(p.lat, p.lon);
    const cx = (x + hx) / 2, cy = Math.min(y, hy) - 50;
    const c = RISK_COLOR[p.risk.risk_level];
    return `<path class="lane" d="M${x},${y} Q${cx},${cy} ${hx},${hy}" stroke="${c}" stroke-width="2" fill="none" opacity="0.8"/>
      <circle cx="${x}" cy="${y}" r="7" fill="${c}" stroke="#fff" stroke-width="2"/>
      <text x="${x > W - 110 ? x - 11 : x + 11}" y="${y + 4}" text-anchor="${x > W - 110 ? "end" : "start"}" style="fill:var(--text)" font-size="12">${esc(p.supplier_city)}</text>`;
  }).join("");
  $("map").innerHTML = `<svg class="map-fallback" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">
    <g stroke="rgba(28,25,23,0.06)">${grid}</g>${items}
    <circle cx="${hx}" cy="${hy}" r="8" style="fill:var(--home)" stroke="#fff" stroke-width="2"/>
    <text x="${hx + 12}" y="${hy - 8}" style="fill:var(--home)" font-size="12" font-weight="600">${HOME.city} (warehouse)</text></svg>`;
}

/* ---------------- alerts ---------------- */
function renderAlerts(products) {
  const items = [];
  products.forEach((p) => {
    const r = p.risk;
    if (r.risk_level === "HIGH") {
      items.push({ cls: "high", ic: "alert", title: `${p.name} runs out in ${r.days_of_stock_left} days`,
        text: `A new order needs ${r.days_until_new_order_arrives} days to arrive. Reorder ${r.suggested_order_quantity} units now.` });
    } else if (r.risk_level === "MEDIUM") {
      items.push({ cls: "medium", ic: "clock", title: `${p.name} is getting close`,
        text: `${r.days_of_stock_left} days of stock vs ${r.days_until_new_order_arrives} days delivery. Order soon.` });
    }
  });
  products.forEach((p) => {
    if (!p.weather_ok) {
      items.push({ cls: "weather", ic: "cloud", title: `No weather data for ${p.supplier_city}`, text: "Assuming no extra delay for now." });
    } else if (p.weather.expected_delay_days > 0) {
      items.push({ cls: "weather", ic: wxIcon(worstCode(p.forecast)) === "storm" ? "storm" : "cloudRain",
        title: `Bad weather near ${p.supplier_city}`,
        text: `Up to ${p.weather.max_rain_mm} mm rain and ${p.weather.max_wind_kmh} km/h wind → +${p.weather.expected_delay_days} day${p.weather.expected_delay_days > 1 ? "s" : ""} shipping delay.` });
    }
  });
  const risky = products.filter((p) => p.risk.risk_level !== "LOW").length;
  if (!risky) items.push({ cls: "ok", ic: "shield", title: "All clear", text: "Every product has enough stock for its next delivery." });

  $("alertCount").textContent = risky + " at risk";
  $("alerts").innerHTML = items.map((a, i) => `
    <li class="alert ${a.cls} fade-in" style="animation-delay:${i * 50}ms">
      <div class="a-icon">${icon(a.ic)}</div>
      <div><b>${esc(a.title)}</b><p>${esc(a.text)}</p></div>
    </li>`).join("");
}

/* ---------------- inventory table ---------------- */
function renderTable(products) {
  const maxDays = Math.max(
    1,
    Math.min(
      30,
      Math.max(
        ...products.map((p) =>
          Math.max(
            p.risk.days_of_stock_left ?? 0,
            p.risk.days_until_new_order_arrives
          )
        )
      ) * 1.1
    )
  );

  $("invBody").innerHTML = products.map((p, i) => {
    const r = p.risk;
    const color = RISK_COLOR[r.risk_level];
    const fill = r.days_of_stock_left === null
      ? 100
      : Math.min(r.days_of_stock_left / maxDays, 1) * 100;
    const mark = Math.min(r.days_until_new_order_arrives / maxDays, 1) * 100;
    const fc = p.forecast || [];
    const maxRain = Math.max(15, ...fc.map((d) => d.rain || 0));
    const spark = fc.map((d) => `<i class="${(d.rain || 0) > 5 ? "wet" : ""}" style="height:${Math.max(8, ((d.rain || 0) / maxRain) * 100)}%" title="${esc(d.date)}: ${d.rain} mm, ${d.wind} km/h"></i>`).join("");
    const wxText = p.weather_ok
      ? `${p.weather.max_rain_mm} mm · ${p.weather.max_wind_kmh} km/h<br>${delayOf(p) ? `<span style="color:var(--medium)">+${delayOf(p)} day delay</span>` : "no delay"}`
      : "unavailable";
    return `<tr class="fade-in" style="animation-delay:${i * 50}ms">
      <td><div class="prod"><div class="p-icon">${icon(p.category)}</div><div><b>${esc(p.name)}</b><small>${money.format(p.unit_cost)} / unit</small></div></div></td>
      <td><div class="sup"><span>${esc(p.supplier)}</span><small data-icon="pin">${esc(p.supplier_city)}</small></div></td>
      <td class="num">${p.stock}</td>
      <td class="num">${p.daily_usage}</td>
      <td>
        <div class="runway"><div class="fill" style="width:${fill}%;background:${color}"></div><div class="mark" style="left:${mark}%"></div></div>
        <div class="runway-label"><span>${r.days_of_stock_left === null ? "No consumption" : r.days_of_stock_left + " d left"}</span><span>arrives in ${r.days_until_new_order_arrives} d</span></div>
      </td>
      <td><div class="wx"><span class="wx-icon">${icon(wxIcon(worstCode(fc)))}</span>${spark ? `<div class="spark">${spark}</div>` : ""}<div class="wx-text">${wxText}</div></div></td>
      <td><span class="badge ${r.risk_level}"><span class="dot bg-${r.risk_level.toLowerCase()}"></span>${r.risk_level}</span></td>
    </tr>`;
  }).join("");
  hydrateIcons($("invBody"));
}

/* ---------------- purchase orders ---------------- */
function poId(p, i) {
  const d = new Date();
  return `PO-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`;
}

function renderOrders(products) {
  const list = products.filter((p) => p.order_status !== "none");
  if (!list.length) {
    $("orders").innerHTML = `<div class="empty">${icon("shield")} No orders needed right now.</div>`;
    return;
  }
  $("orders").innerHTML = list.map((p, i) => {
    const r = p.risk;
    const status = p.order_status;
    const actions = status === "pending"
      ? `<button class="btn approve" data-act="approve" data-name="${esc(p.name)}">${icon("check")}Approve</button>
         <button class="btn reject" data-act="reject" data-name="${esc(p.name)}">${icon("x")}Reject</button>
         <span class="status pending">${icon("clock")}Awaiting approval</span>`
      : `<span class="status ${status}">${icon(status === "approved" ? "check" : "x")}${status === "approved" ? "Approved" : "Rejected"} at ${esc(p.order_decided_at)}</span>
         ${status === "approved" ? `<button class="link" data-act="download" data-name="${esc(p.name)}" data-id="${poId(p, i)}">${icon("package")}Download PO</button>` : ""}
         <button class="link" data-act="reset" data-name="${esc(p.name)}">${icon("undo")}Undo</button>`;
    return `<div class="po ${status} fade-in" style="animation-delay:${i * 60}ms">
      <div class="po-top">
        <div class="prod"><div class="p-icon">${icon(p.category)}</div><div><b>${esc(p.name)}</b><span class="po-id">${poId(p, i)} · ${esc(p.supplier)}</span></div></div>
        <span class="badge ${r.risk_level}">${r.risk_level}</span>
      </div>
      <div class="po-grid">
        <div><small>Quantity</small><b>${p.order_qty}</b></div>
        <div><small>Est. cost</small><b>${money.format(p.order_value)}</b></div>
        <div><small>Ship from</small><b>${esc(p.supplier_city)}</b></div>
        <div><small>Arrives in</small><b>${r.days_until_new_order_arrives} d</b></div>
      </div>
      ${p.ai_draft
        ? `<p class="po-reason ai">${icon("bot")}<span><b>Drafted by the procurement agent</b> · ${esc(p.ai_draft.drafted_at)}<br>${esc(p.ai_draft.reason)}</span></p>`
        : `<p class="po-reason">${r.days_of_stock_left === null
          ? "No daily consumption; stock is not being depleted."
          : `Only ${r.days_of_stock_left} days of stock left, but delivery takes ${p.lead_time_days} days${delayOf(p) ? ` + ${delayOf(p)} day weather delay` : ""}. Quantity covers delivery time plus 14 days of buffer.`}</p>`}
      <div class="po-actions">${actions}</div>
    </div>`;
  }).join("");
}

function downloadPo(name, id) {
  const p = state.data.products.find((x) => x.name === name);
  const r = p.risk;
  const text = [
    "PURCHASE ORDER " + id, "Generated by ReorderAI · approved by a human", "",
    "Supplier:   " + p.supplier + " (" + p.supplier_city + ")",
    "Ship to:    " + HOME.name + ", " + HOME.city,
    "Product:    " + p.name,
    "Quantity:   " + p.order_qty + " units",
    "Unit cost:  " + money.format(p.unit_cost) + (activeCurrency() !== "USD" ? " (" + money.usd(p.unit_cost) + ")" : ""),
    "Total:      " + money.format(p.order_value) + (activeCurrency() !== "USD" ? " (" + money.usd(p.order_value) + ")" : ""),
    "Risk:       " + r.risk_level + " (" +
      (r.days_of_stock_left === null ? "No daily consumption" : r.days_of_stock_left + " days of stock left") + ")",
    "Approved:   " + p.order_decided_at,
  ].join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  a.download = id + ".txt";
  a.click();
  URL.revokeObjectURL(a.href);
}

$("orders").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-act]");
  if (!btn) return;
  const { act, name } = btn.dataset;
  if (act === "download") return downloadPo(name, btn.dataset.id);
  const run = async () => {
    btn.disabled = true;
    try {
      await api("/api/orders", { name, action: act });
      await load(false);
      toast(act === "approve" ? `Order for ${name} approved` : act === "reject" ? `Order for ${name} rejected` : "Decision undone");
    } catch (err) {
      btn.disabled = false;
      if (err.status === 401) return showLogin(err.data);
      if (err.status === 403) return toast("Only an admin can approve or reject orders");
      toast("Could not save. Is the server still running?");
    }
  };
  if (!isAdmin()) return toast("Only an admin can approve or reject orders");
  run();
});

/* ---------------- market & demand signals ---------------- */
function signal(level, text) {
  return `<span class="sig ${level || "LOW"}">${esc(text)}</span>`;
}

function pct(n) { return (n > 0 ? "+" : "") + n + "%"; }

function renderMarket(products) {
  const d = state.data;
  const s = d.sales || {};
  $("salesInfo").textContent = s.rows
    ? `Sales data: ${s.uploaded ? "your file" : "sample file"} · ${s.rows} rows · up to ${s.last_day}`
    : "Sales data: none (simulated)";
  $("salesUpload").hidden = !isAdmin();
  $("salesReset").hidden = !isAdmin() || !s.uploaded;

  $("market").innerHTML = products.map((p, i) => {
    const m = p.market || {};
    const fx = m.currency || {}, cm = m.commodity || {}, nw = m.news || {}, dm = p.demand || {};
    const hist = (dm.history || []).slice(-14), fc = dm.forecast || [];
    const top = Math.max(1, ...hist.map((h) => h.units), ...fc.map((f) => f.units));
    const bars = hist.map((h) => `<i style="height:${(h.units / top) * 100}%" title="${esc(h.date)}: ${h.units} sold"></i>`).join("")
      + fc.map((f) => `<i class="f" style="height:${(f.units / top) * 100}%" title="${esc(f.date)}: forecast ${f.units}"></i>`).join("");
    const above = dm.forecast_daily_average > dm.planned_daily_usage * 1.1;
    const fxRow = fx.error ? signal("LOW", "no data")
      : fx.currency === "USD" ? signal("LOW", "USD")
      : signal(fx.cost_risk, `${fx.currency} ${pct(fx.cost_change_percent)} cost`);
    const cmRow = cm.error ? signal("LOW", "no data")
      : !cm.available ? signal("LOW", "not tracked")
      : signal(cm.price_risk, `${pct(cm.change_percent)} in 30 d`);
    const nwRow = nw.error ? signal("LOW", "no data") : signal(nw.news_risk, `${nw.risky_headlines} headline${nw.risky_headlines === 1 ? "" : "s"}`);
    const heads = (nw.headlines || []).slice(0, 2).map((h) =>
      `<li><a href="${esc(h.link)}" target="_blank" rel="noopener noreferrer">${esc(h.title)}</a><small>${esc(h.source)}</small></li>`).join("");
    return `<article class="mk fade-in" style="animation-delay:${i * 50}ms">
      <header><div class="p-icon">${icon(p.category)}</div><div><b>${esc(p.name)}</b><small>${esc(p.supplier)} · ${esc(p.supplier_city)}</small></div></header>
      <div class="mk-demand">
        <div class="mk-bars" title="Grey: units sold (last 14 days) · colour: forecast (next 7 days)">${bars}</div>
        <div class="mk-num"><b>${dm.next_7_days_total ?? "–"}</b><small>units next 7 days</small>
          ${signal(above ? "MEDIUM" : "LOW", `trend ${pct(dm.trend_percent ?? 0)}`)}</div>
      </div>
      ${above ? `<p class="mk-warn">${icon("alert")} Selling faster than planned (${dm.forecast_daily_average}/day vs ${dm.planned_daily_usage}/day).</p>` : ""}
      <dl class="mk-rows">
        <div><dt>${icon("coins")}Currency</dt><dd>${fxRow}</dd></div>
        <div><dt>${icon("trending")}Market price</dt><dd>${cmRow}</dd></div>
        <div><dt>${icon("globe")}Supplier news</dt><dd>${nwRow}</dd></div>
      </dl>
      ${cm.available ? `<p class="mk-note">${esc(cm.market)}</p>` : ""}
      ${heads ? `<ul class="mk-news">${heads}</ul>` : ""}
    </article>`;
  }).join("");
  hydrateIcons($("market"));
}

$("salesUpload").addEventListener("click", () => $("salesFile").click());
$("salesFile").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  if (file.size > 1_500_000) return toast("That file is too big (max 1.5 MB)");
  try {
    const res = await api("/api/sales", { csv: await file.text() });
    toast(`Sales data loaded: ${res.rows} rows`);
    load(true);
  } catch (err) {
    if (err.status === 403) return toast("Only an admin can upload sales data");
    toast(err.data && err.data.help ? err.data.help : "Could not read that CSV file");
  }
});
$("salesReset").addEventListener("click", async () => {
  try { await api("/api/sales", { reset: true }); toast("Back to the sample sales data"); load(true); }
  catch (err) { toast("Could not reset the sales data"); }
});

/* ---------------- what-if simulator ---------------- */
let simTimer;
function renderSimulatorOptions(products) {
  const sel = $("simProduct");
  const current = sel.value;
  sel.innerHTML = products.map((p) => `<option value="${esc(p.name)}">${esc(p.name)}</option>`).join("");
  sel.value = current && products.some((p) => p.name === current) ? current : products[0].name;
  if (!current) resetSimulator();
}

function resetSimulator() {
  const p = state.data.products.find((x) => x.name === $("simProduct").value);
  $("simStock").max = Math.max(600, p.stock * 2);
  $("simStock").value = p.stock;
  $("simUse").value = p.daily_usage;
  $("simDelay").value = delayOf(p);
  runSimulator();
}

function runSimulator() {
  const p = state.data.products.find((x) => x.name === $("simProduct").value);
  const stock = +$("simStock").value, use = +$("simUse").value, delay = +$("simDelay").value;
  $("simStockOut").textContent = stock + " units";
  $("simUseOut").textContent = use + " / day";
  $("simDelayOut").textContent = "+" + delay + (delay === 1 ? " day" : " days");
  clearTimeout(simTimer);
  simTimer = setTimeout(async () => {
    const r = await api("/api/simulate", { stock, daily_usage: use, lead_time_days: p.lead_time_days, delay });
    const color = RISK_COLOR[r.risk_level];
    const ratio = r.days_of_stock_left === null
      ? 1
      : Math.min(r.days_of_stock_left / (r.days_until_new_order_arrives + 3), 1);
    const C = 2 * Math.PI * 52;
    $("simResult").innerHTML = `
      <div class="gauge">
        <svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="52" style="stroke:var(--track)" stroke-width="10" fill="none"/>
        <circle cx="60" cy="60" r="52" stroke="${color}" stroke-width="10" fill="none" stroke-linecap="round"
          stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - ratio)}" style="transition:stroke-dashoffset .5s, stroke .3s"/></svg>
        <div class="g-text"><div><b>${r.days_of_stock_left === null ? "∞" : r.days_of_stock_left}</b><small>${r.days_of_stock_left === null ? "no consumption" : "days left"}</small></div></div>
      </div>
      <div class="sim-facts">
        <div><span class="badge ${r.risk_level}">${r.risk_level} RISK</span></div>
        <p>New order arrives in <b>${r.days_until_new_order_arrives} days</b></p>
        <p>Suggested order <b>${r.suggested_order_quantity} units</b> (~${money.format(r.suggested_order_quantity * p.unit_cost)})</p>
        <p>${r.risk_level === "HIGH" ? "Stock runs out before the order can arrive." : r.risk_level === "MEDIUM" ? "Tight: less than 3 days of safety margin." : "Safe: enough stock for the next delivery."}</p>
      </div>`;
  }, 120);
}

$("simProduct").addEventListener("change", resetSimulator);
["simStock", "simUse", "simDelay"].forEach((id) => $(id).addEventListener("input", runSimulator));

/* ---------------- AI assistant ---------------- */
function openDrawer(open = true) {
  $("drawer").classList.toggle("open", open);
  $("drawer").setAttribute("aria-hidden", String(!open));
  $("scrim").classList.toggle("show", open);
  if (open) setTimeout(() => $("chatInput").focus(), 250);
}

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
      const body = rows.filter((r) => !/^\s*\|[\s:|-]+\|\s*$/.test(r));
      const [head, ...rest] = body;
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
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { html += "<hr style='border:none;border-top:1px solid var(--border)'>"; i++; continue; }
    if (line.trim()) html += `<p>${inline(line)}</p>`;
    i++;
  }
  return html;
}

function addMessage(cls, html) {
  const el = document.createElement("div");
  el.className = "msg " + cls + " fade-in";
  el.innerHTML = html;
  $("messages").appendChild(el);
  $("messages").scrollTop = $("messages").scrollHeight;
  return el;
}

function toolLabel(t) {
  const args = Object.values(t.args || {});
  const shown = args.length && args.length <= 2 ? args.map((a) => JSON.stringify(a).slice(0, 40)).join(", ") : args.length ? "…" : "";
  const who = t.agent && t.agent !== "reorder_monitor_agent" ? t.agent.replace("_agent", "") + " › " : "";
  return `${who}${t.name}(${shown})`;
}

async function sendChat(text) {
  text = text.trim();
  if (!text) return;
  $("suggestions").style.display = "none";
  addMessage("user", esc(text));
  $("chatInput").value = "";
  $("composer").querySelector("button").disabled = true;
  const typing = addMessage("bot", `<div class="typing"><i></i><i></i><i></i><span>Agents are checking stock, weather and markets…</span></div>`);
  try {
    const res = await api("/api/chat", { message: text, session_id: state.sessionId });
    const tools = (res.tools || []).length
      ? `<div class="tools">${res.tools.map((t) => `<span class="tool-chip">${icon("tool")}${esc(toolLabel(t))}</span>`).join("")}</div>` : "";
    typing.innerHTML = tools + markdown(res.reply);
    if ((res.tools || []).some((t) => t.name === "draft_purchase_order")) load(false);  // show the new drafts
    if (res.model && state.data && res.model !== state.data.model)
      typing.insertAdjacentHTML("beforeend", `<p class="quota-note">${esc(state.data.model)} was busy, so the backup model ${esc(res.model)} answered.</p>`);
    if (res.chat_left != null) typing.insertAdjacentHTML("beforeend", `<p class="quota-note">${res.chat_left} AI message${res.chat_left === 1 ? "" : "s"} left today</p>`);
    if (res.error) typing.classList.add("error");
  } catch (e) {
    typing.innerHTML = "Could not reach the server. Is <code>python app.py</code> still running?";
    typing.classList.add("error");
  } finally {
    $("composer").querySelector("button").disabled = false;
    $("messages").scrollTop = $("messages").scrollHeight;
  }
}

$("askBtn").addEventListener("click", () => openDrawer(true));
$("fab").addEventListener("click", () => openDrawer(true));
$("closeDrawer").addEventListener("click", () => openDrawer(false));
$("scrim").addEventListener("click", () => openDrawer(false));
document.addEventListener("keydown", (e) => { if (e.key === "Escape") openDrawer(false); });
$("suggestions").addEventListener("click", (e) => { if (e.target.tagName === "BUTTON") sendChat(e.target.textContent); });
$("composer").addEventListener("submit", (e) => { e.preventDefault(); sendChat($("chatInput").value); });
$("refreshBtn").addEventListener("click", () => load(true));
$("curSelect").addEventListener("change", (e) => setCurrency(e.target.value));
window.addEventListener("reorderai:currency", () => {
  fillCurrencySelect($("curSelect"));
  if (state.data) { render(); runSimulator(); }
});

/* ---------------- motion ---------------- */
// KPI numbers run up from 0 (only the first time, and not when "reduce motion" is on).
function countUp() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  document.querySelectorAll("#kpis .k-num").forEach((el) => {
    const text = el.textContent;
    const m = text.match(/[\d.,]+/);
    if (!m) return;
    const target = parseFloat(m[0].replace(/,/g, ""));
    if (!isFinite(target) || target === 0) return;
    const decimals = (m[0].split(".")[1] || "").length;
    const start = performance.now(), dur = 1100;
    const step = (now) => {
      const k = Math.min(1, (now - start) / dur);
      const v = target * (1 - Math.pow(1 - k, 3));  // ease-out
      const shown = v.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
      el.textContent = k < 1 ? text.replace(m[0], shown) : text;
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

// Sections slide in when you scroll to them.
(function revealOnScroll() {
  const items = document.querySelectorAll(".wrap > section:not(.hero):not(.kpis), .foot");
  if (!("IntersectionObserver" in window)) return;
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } });
  }, { threshold: 0.08 });
  items.forEach((el) => { el.classList.add("reveal"); io.observe(el); });
})();

hydrateIcons();
load();
