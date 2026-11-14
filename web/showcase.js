/* ReorderAI showcase background.
   Draws a dotted world map behind the device with animated shipping routes from every
   supplier to the Istanbul warehouse (colored by risk), plus floating live alert cards.
   It only reads data; mobile.js sends it with the "reorderai:data" event. */
(function () {
  const canvas = document.getElementById("bgMap");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const HOME = { lon: 28.98, lat: 41.01, name: "Istanbul" };
  const COLOR = { HIGH: "#ff5a5f", MEDIUM: "#ffb340", LOW: "#2dd4bf" };
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const LAND_URL = "https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/land-110m.json";

  let land = null, products = [], dots = [], routes = [], project = null, home = null;
  let W = 0, H = 0, dpr = 1, raf = 0;

  /* ---------- projection (d3 if loaded, simple equirectangular otherwise) ---------- */
  function makeProjection() {
    if (window.d3 && d3.geoNaturalEarth1) {
      const p = d3.geoNaturalEarth1().fitExtent([[-W * 0.03, H * 0.02], [W * 1.03, H * 1.06]], { type: "Sphere" });
      return { fn: (lon, lat) => p([lon, lat]), d3: p };
    }
    return { fn: (lon, lat) => [((lon + 180) / 360) * W, ((90 - lat) / 180) * H], d3: null };
  }

  /* ---------- dot-matrix land: draw land once off-screen, then sample pixels ---------- */
  function buildDots() {
    dots = [];
    const step = Math.max(7, Math.round(Math.min(W, H) / 95));
    if (land && project.d3) {
      const off = document.createElement("canvas");
      off.width = W; off.height = H;
      const o = off.getContext("2d");
      o.fillStyle = "#fff";
      o.beginPath();
      d3.geoPath(project.d3, o)(land);
      o.fill();
      const px = o.getImageData(0, 0, W, H).data;
      for (let y = step / 2; y < H; y += step) {
        for (let x = step / 2; x < W; x += step) {
          if (px[(Math.floor(y) * W + Math.floor(x)) * 4 + 3] > 0) dots.push([x, y]);
        }
      }
    } else {
      for (let y = step; y < H; y += step * 2) for (let x = step; x < W; x += step * 2) dots.push([x, y]);
    }
    dots.step = step;
  }

  function buildRoutes() {
    home = project.fn(HOME.lon, HOME.lat);
    routes = products.map((p, i) => {
      const a = project.fn(p.lon, p.lat);
      const dx = home[0] - a[0], dy = home[1] - a[1];
      const dist = Math.hypot(dx, dy);
      const mid = [(a[0] + home[0]) / 2, (a[1] + home[1]) / 2];
      const ctrl = [mid[0] - dy * 0.22, mid[1] - Math.abs(dx) * 0.22 - dist * 0.08];
      return { a, ctrl, level: p.risk.risk_level, city: p.supplier_city, speed: 2600 + dist * 6 + i * 250 };
    });
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = canvas.clientWidth; H = canvas.clientHeight;
    if (!W || !H) return;
    canvas.width = W * dpr; canvas.height = H * dpr;
    project = makeProjection();
    buildDots();
    buildRoutes();
    placeCards();
    if (reduceMotion) draw(0);
  }

  /* ---------- drawing ---------- */
  function bez(r, t) {
    const u = 1 - t;
    return [u * u * r.a[0] + 2 * u * t * r.ctrl[0] + t * t * home[0], u * u * r.a[1] + 2 * u * t * r.ctrl[1] + t * t * home[1]];
  }

  function draw(now) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // land dots
    const r = Math.max(1, dots.step * 0.16);
    ctx.fillStyle = "rgba(148, 163, 184, 0.20)";
    ctx.beginPath();
    for (const [x, y] of dots) { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2); }
    ctx.fill();

    if (!home) return;

    // routes
    for (const rt of routes) {
      const c = COLOR[rt.level];
      ctx.strokeStyle = c; ctx.globalAlpha = 0.22; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(rt.a[0], rt.a[1]); ctx.quadraticCurveTo(rt.ctrl[0], rt.ctrl[1], home[0], home[1]); ctx.stroke();

      // moving cargo dots with a short tail
      ctx.globalAlpha = 1;
      for (let k = 0; k < 3; k++) {
        const t = ((now / rt.speed) + k / 3) % 1;
        for (let s = 0; s < 6; s++) {
          const tt = t - s * 0.012;
          if (tt < 0) continue;
          const [x, y] = bez(rt, tt);
          ctx.globalAlpha = (1 - s / 6) * 0.9;
          ctx.fillStyle = c;
          ctx.beginPath(); ctx.arc(x, y, s === 0 ? 2.6 : 2 - s * 0.25, 0, Math.PI * 2); ctx.fill();
        }
      }

      // supplier node with a pulse when at risk
      ctx.globalAlpha = 1;
      if (rt.level !== "LOW") {
        const p = (now / 1600) % 1;
        ctx.strokeStyle = c; ctx.globalAlpha = 1 - p; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(rt.a[0], rt.a[1], 5 + p * 16, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = c;
      ctx.beginPath(); ctx.arc(rt.a[0], rt.a[1], 4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgba(226, 232, 240, 0.75)";
      ctx.font = "600 12px Inter, system-ui, sans-serif";
      ctx.fillText(rt.city, rt.a[0] + 9, rt.a[1] + 4);
    }

    // warehouse
    const p = (now / 2000) % 1;
    ctx.strokeStyle = "#5eead4"; ctx.lineWidth = 2;
    ctx.globalAlpha = 1 - p;
    ctx.beginPath(); ctx.arc(home[0], home[1], 7 + p * 22, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#5eead4";
    ctx.beginPath(); ctx.arc(home[0], home[1], 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#04070d";
    ctx.beginPath(); ctx.arc(home[0], home[1], 2.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#99f6e4";
    ctx.font = "700 12px Inter, system-ui, sans-serif";
    ctx.fillText(window.t ? t("legend_home") : "Istanbul warehouse", home[0] + 12, home[1] - 10);
  }

  function loop(now) {
    if (!document.hidden) draw(now);
    raf = requestAnimationFrame(loop);
  }

  /* ---------- floating cards (only where there is free space next to the device) ---------- */
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ico = (n) => (window.icon ? icon(n) : "");

  function cardData() {
    if (!products.length) return [];
    const sorted = [...products].sort((a, b) => a.risk.days_of_stock_left - b.risk.days_of_stock_left);
    const worst = sorted[0];
    const wet = [...products].filter((p) => p.weather_ok).sort((a, b) => b.weather.max_rain_mm - a.weather.max_rain_mm)[0];
    const pending = products.filter((p) => p.order_status === "pending");
    const value = pending.reduce((s, p) => s + p.order_value, 0);
    const cards = [];
    const T = window.t || ((k) => k);
    const ratio = Math.min(worst.risk.days_of_stock_left / (worst.risk.days_until_new_order_arrives || 1), 1) * 100;
    cards.push({ cls: worst.risk.risk_level, ic: "alert", top: T("fc_next"),
      main: T("fc_left", { name: worst.name, d: worst.risk.days_of_stock_left }),
      sub: T("fc_left_sub", { d: worst.risk.days_until_new_order_arrives }),
      bar: `<div class="fc-bar"><i style="width:${ratio}%;background:${COLOR[worst.risk.risk_level]}"></i></div>` });
    if (wet) cards.push({ cls: "WX", ic: "cloudRain", top: T("fc_wx", { city: wet.supplier_city }),
      main: T("fc_rain", { r: wet.weather.max_rain_mm }),
      sub: wet.weather.expected_delay_days ? T("fc_delay", { n: wet.weather.expected_delay_days }) : T("fc_nodelay") });
    cards.push({ cls: "OK", ic: "shield", top: T("fc_wait"),
      main: pending.length ? T("fc_drafts", { v: money.format(value) }) : T("fc_none"),
      sub: pending.length ? T("fc_drafts_sub", { n: pending.length }) : T("all_ok_sub") });
    cards.push({ cls: "OK", ic: "activity", top: T("fc_how"), main: T("fc_how_main"), sub: T("fc_how_sub") });
    return cards;
  }

  function placeCards() {
    const box = document.getElementById("floats");
    const holder = document.getElementById("holder");
    if (!box || !holder) return;
    const r = holder.getBoundingClientRect();
    const sb = box.getBoundingClientRect();
    const space = Math.min(r.left - sb.left, sb.right - r.right);
    const cards = cardData();
    if (space < 290 || !cards.length || !document.body.classList.contains("framed")) { box.innerHTML = ""; return; }
    const gap = Math.min(70, (space - 250) / 2 + 10);
    const leftX = r.left - sb.left - 250 - gap;
    const rightX = r.right - sb.left + gap;
    const ys = [0.2, 0.58];
    const pos = [[leftX, ys[0]], [rightX, ys[0] + 0.06], [leftX, ys[1]], [rightX, ys[1] + 0.08]];
    box.innerHTML = cards.map((c, i) => `
      <div class="float-card ${c.cls}" style="left:${pos[i][0]}px;top:${r.top - sb.top + r.height * pos[i][1]}px;animation-delay:${0.3 + i * 0.15}s, ${i * 1.3}s">
        <div class="fc-top">${ico(c.ic)}${esc(c.top)}</div>
        <div class="fc-main">${esc(c.main)}</div>
        <div class="fc-sub">${esc(c.sub)}</div>${c.bar || ""}
      </div>`).join("");
  }

  /* ---------- wiring ---------- */
  window.addEventListener("reorderai:data", (e) => {
    products = (e.detail && e.detail.products) || [];
    if (project) { buildRoutes(); placeCards(); if (reduceMotion) draw(0); }
  });
  window.addEventListener("reorderai:layout", () => setTimeout(placeCards, 60));
  window.addEventListener("reorderai:lang", () => setTimeout(placeCards, 30));
  window.addEventListener("reorderai:currency", () => setTimeout(placeCards, 30));
  window.addEventListener("resize", () => { clearTimeout(resize._t); resize._t = setTimeout(resize, 120); });

  /* Shared with mobile.js (the supplier map card): load the world shape only once. */
  let landPromise = null;
  window.loadLand = function () {
    if (!landPromise) {
      landPromise = (async () => {
        try {
          if (!window.topojson) return null;
          const topo = await fetch(LAND_URL).then((r) => r.json());
          return topojson.feature(topo, topo.objects.land);
        } catch (e) { return null; /* offline: simple dot grid */ }
      })();
    }
    return landPromise;
  };

  async function start() {
    land = await window.loadLand();
    resize();
    if (!reduceMotion) raf = requestAnimationFrame(loop);
  }
  start();
})();
