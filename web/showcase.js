/* ReorderAI showcase extras around the device:
   - floating live cards next to the device (only where there is free space)
   - window.loadLand(): world shapes for the supplier map inside the app (loaded once)
   It only reads data; mobile.js sends it with the "reorderai:data" event. */
(function () {
  const COLOR = { HIGH: "#ff3b30", MEDIUM: "#ff9500", LOW: "#34c759" };
  const LAND_URL = "https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/land-110m.json";
  let products = [];

  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ico = (n) => (window.icon ? icon(n) : "");

  function cardData() {
    if (!products.length) return [];
    const T = window.t || ((k) => k);
    const delay = (p) => (p.weather_ok ? p.weather.expected_delay_days : 0) + (p.storm_days || 0);
    const worst = [...products].sort((a, b) => a.risk.days_of_stock_left - b.risk.days_of_stock_left)[0];
    const stormy = products.find((p) => p.storm_days);
    const wet = stormy || [...products].filter((p) => p.weather_ok).sort((a, b) => b.weather.max_rain_mm - a.weather.max_rain_mm)[0];
    const pending = products.filter((p) => p.order_status === "pending");
    const value = pending.reduce((s, p) => s + p.order_value, 0);
    const ratio = Math.min(worst.risk.days_of_stock_left / (worst.risk.days_until_new_order_arrives || 1), 1) * 100;
    const cards = [{
      cls: worst.risk.risk_level, ic: "alert", top: T("fc_next"),
      main: T("fc_left", { name: worst.name, d: worst.risk.days_of_stock_left }),
      sub: T("fc_left_sub", { d: worst.risk.days_until_new_order_arrives }),
      bar: `<div class="fc-bar"><i style="width:${ratio}%;background:${COLOR[worst.risk.risk_level]}"></i></div>`,
    }];
    if (wet) cards.push({
      cls: "WX", ic: wet.storm_days ? "storm" : "cloudRain", top: T("fc_wx", { city: wet.supplier_city }),
      main: wet.storm_days ? T("storm_on_card") : T("fc_rain", { r: wet.weather.max_rain_mm }),
      sub: delay(wet) ? T("fc_delay", { n: delay(wet) }) : T("fc_nodelay"),
    });
    cards.push({
      cls: "OK", ic: "shield", top: T("fc_wait"),
      main: pending.length ? T("fc_drafts", { v: money.format(value) }) : T("fc_none"),
      sub: pending.length ? T("fc_drafts_sub", { n: pending.length }) : T("all_ok_sub"),
    });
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
    const pos = [[leftX, 0.2], [rightX, 0.26], [leftX, 0.58], [rightX, 0.66]];
    box.innerHTML = cards.map((c, i) => `
      <div class="float-card ${c.cls}" style="left:${pos[i][0]}px;top:${r.top - sb.top + r.height * pos[i][1]}px;animation-delay:${0.3 + i * 0.15}s, ${i * 1.3}s">
        <div class="fc-top">${ico(c.ic)}${esc(c.top)}</div>
        <div class="fc-main">${esc(c.main)}</div>
        <div class="fc-sub">${esc(c.sub)}</div>${c.bar || ""}
      </div>`).join("");
  }

  window.addEventListener("reorderai:data", (e) => { products = (e.detail && e.detail.products) || []; placeCards(); });
  window.addEventListener("reorderai:layout", () => setTimeout(placeCards, 60));
  window.addEventListener("reorderai:lang", () => setTimeout(placeCards, 30));
  window.addEventListener("reorderai:currency", () => setTimeout(placeCards, 30));
  window.addEventListener("resize", () => { clearTimeout(placeCards._t); placeCards._t = setTimeout(placeCards, 120); });

  /* Shared with mobile.js (the supplier map card): load the world shape only once. */
  let landPromise = null;
  window.loadLand = function () {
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
  };
})();
