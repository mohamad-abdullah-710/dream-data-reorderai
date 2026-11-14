/* Product pictures used inside the ReorderAI app (one per inventory category). */
const PRODUCT_ART = (() => {
  const svg = (id, a, b, body) =>
    `<svg viewBox="0 0 60 60" aria-hidden="true"><defs><linearGradient id="pa-${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="60" height="60" fill="url(#pa-${id})"/>${body}</svg>`;
  return {
    coffee: () => svg("coffee", "#f7ead9", "#e8cfb0", `
      <path d="M19 16h22l3 34a3 3 0 0 1-3 3H19a3 3 0 0 1-3-3z" fill="#a8743f"/>
      <path d="M19 16h22l-1 5H20z" fill="#7a5128"/>
      <rect x="21" y="27" width="18" height="14" rx="2" fill="#f4e4cc"/>
      <ellipse cx="27" cy="34" rx="3.2" ry="4.4" fill="#5b3716" transform="rotate(-20 27 34)"/>
      <path d="M25.6 31c1.4 1.4 1.6 4.4.2 6" stroke="#f4e4cc" stroke-width=".9" fill="none" transform="rotate(-20 27 34)"/>
      <ellipse cx="33.5" cy="34" rx="3.2" ry="4.4" fill="#5b3716" transform="rotate(20 33.5 34)"/>
      <path d="M32.1 31c1.4 1.4 1.6 4.4.2 6" stroke="#f4e4cc" stroke-width=".9" fill="none" transform="rotate(20 33.5 34)"/>`),
    flour: () => svg("flour", "#fff6e3", "#f1dfb8", `
      <path d="M18 22c0-4 5-6 12-6s12 2 12 6l2 26a5 5 0 0 1-5 5H21a5 5 0 0 1-5-5z" fill="#fbfaf6"/>
      <path d="M22 18c2-3 14-3 16 0" stroke="#d8cfb8" stroke-width="2" fill="none"/>
      <path d="M26 15l4 3 4-3" stroke="#c9a46a" stroke-width="2.2" fill="none" stroke-linecap="round"/>
      <path d="M30 28v16" stroke="#d7a64a" stroke-width="1.6"/>
      <g fill="#e2b45a"><ellipse cx="27.5" cy="31" rx="1.8" ry="3" transform="rotate(-35 27.5 31)"/><ellipse cx="32.5" cy="31" rx="1.8" ry="3" transform="rotate(35 32.5 31)"/>
      <ellipse cx="27.5" cy="36" rx="1.8" ry="3" transform="rotate(-35 27.5 36)"/><ellipse cx="32.5" cy="36" rx="1.8" ry="3" transform="rotate(35 32.5 36)"/>
      <ellipse cx="30" cy="26.5" rx="1.6" ry="2.8"/></g>`),
    oil: () => svg("oil", "#eef6dc", "#d7e9b0", `
      <rect x="26" y="9" width="8" height="6" rx="1.5" fill="#2f5d1f"/>
      <path d="M26.5 15h7v4c5 2 8 6 8 11v18a5 5 0 0 1-5 5H23.5a5 5 0 0 1-5-5V30c0-5 3-9 8-11z" fill="#d9c23a"/>
      <path d="M26.5 15h7v4c5 2 8 6 8 11v3H18.5v-3c0-5 3-9 8-11z" fill="#e8d86a"/>
      <rect x="21" y="34" width="18" height="12" rx="2" fill="#fffbe8"/>
      <ellipse cx="30" cy="40" rx="3" ry="4.2" fill="#5f8a2d"/>
      <path d="M33 37c3-3 6-2 7-1-2 2-5 2-7 1z" fill="#7fa83a"/>`),
    grain: () => svg("rice", "#f5f1e6", "#e4dcc6", `
      <path d="M17 24c0-5 6-8 13-8s13 3 13 8l1 24a5 5 0 0 1-5 5H21a5 5 0 0 1-5-5z" fill="#cfae7a"/>
      <path d="M17 24c2 2 6 3 13 3s11-1 13-3c-1-4-6-7-13-7s-12 3-13 7z" fill="#fbfaf3"/>
      <g fill="#ffffff" stroke="#e8e2d0" stroke-width=".4"><ellipse cx="25" cy="21" rx="1.2" ry="2.2" transform="rotate(30 25 21)"/><ellipse cx="30" cy="20" rx="1.2" ry="2.2"/><ellipse cx="35" cy="21" rx="1.2" ry="2.2" transform="rotate(-30 35 21)"/></g>
      <path d="M19 34h22M19 40h22" stroke="#b8945e" stroke-width="1.2" stroke-dasharray="2 2"/>
      <rect x="23" y="36" width="14" height="9" rx="1.5" fill="#8a5a2b"/>`),
    box: () => svg("box", "#f7ebdc", "#ead2b3", `
      <path d="M30 14 47 22v20L30 50 13 42V22z" fill="#c98f52"/>
      <path d="M30 14 47 22 30 30 13 22z" fill="#e0ad72"/>
      <path d="M30 30v20L13 42V22z" fill="#b57b40"/>
      <path d="M21.5 18 38.5 26v6l-4-2v-4L17.5 20z" fill="#f2d7a8"/>
      <path d="M17 34l8 4" stroke="#8d5a2b" stroke-width="1.2"/>`),
  };
})();
function productArt(category) { return (PRODUCT_ART[category] || PRODUCT_ART.box)(); }

/* Home-screen app icons in an iOS style: full-bleed gradient tiles with solid glyphs.
   All drawn by hand for this project (generic apps, no real company logos).
   Each entry returns an <svg> for a 60 x 60 tile; the rounded corners come from CSS.
   Calendar and Clock are "live": they show today's date and the current time. */

const APP_ICON_SVG = (() => {
  const svg = (id, defs, body) =>
    `<svg viewBox="0 0 60 60" aria-hidden="true"><defs>${defs.replace(/ID/g, id)}</defs>${body.replace(/ID/g, id)}</svg>`;
  const lg = (name, a, b, x2 = 0, y2 = 1) =>
    `<linearGradient id="ID-${name}" x1="0" y1="0" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
  const shine = `<rect width="60" height="30" fill="#fff" opacity=".07"/>`;

  return {
    mail: () => svg("mail", lg("bg", "#3fb4ff", "#1067f0"), `
      <rect width="60" height="60" fill="url(#ID-bg)"/>${shine}
      <rect x="11" y="18" width="38" height="25" rx="4" fill="#fff"/>
      <path d="M12.5 20.5 30 33l17.5-12.5" fill="none" stroke="#1d7cf2" stroke-width="2.6" stroke-linejoin="round"/>`),

    calendar: (date = new Date(), loc = "en-US") => {
      const day = date.toLocaleDateString(loc, { weekday: "short" }).replace(".", "").toLocaleUpperCase(loc);
      return svg("cal", "", `
        <rect width="60" height="60" fill="#fff"/>
        <text x="30" y="17" text-anchor="middle" font-family="-apple-system,Inter,Segoe UI,sans-serif" font-size="9.5" font-weight="700" fill="#ff3b30">${day}</text>
        <text x="30" y="46" text-anchor="middle" font-family="-apple-system,Inter,Segoe UI,sans-serif" font-size="30" font-weight="300" fill="#1c1c1e">${date.getDate()}</text>`);
    },

    notes: () => svg("notes", lg("top", "#ffe082", "#ffc400"), `
      <rect width="60" height="60" fill="#fff"/>
      <rect width="60" height="16" fill="url(#ID-top)"/>
      <g stroke="#d9d9de" stroke-width="1.4"><path d="M8 26h44M8 33h44M8 40h44M8 47h44"/></g>
      <g fill="#c8c8cc"><circle cx="10" cy="10" r="1.3"/><circle cx="15" cy="10" r="1.3"/><circle cx="20" cy="10" r="1.3"/></g>`),

    maps: () => svg("maps", lg("land", "#e9f3d9", "#d6e9bd"), `
      <rect width="60" height="60" fill="url(#ID-land)"/>
      <path d="M0 42c10-4 16 4 26 0V60H0z" fill="#9fd36b"/>
      <path d="M38 0h22v20c-8 2-14-6-22-4z" fill="#8cc8ff"/>
      <path d="M-4 30 64 14" stroke="#fff" stroke-width="9"/><path d="M-4 30 64 14" stroke="#ffcc33" stroke-width="2.2"/>
      <path d="M20 64 34 -4" stroke="#fff" stroke-width="6"/>
      <path d="M40 28c-5 0-8 3.6-8 7.8 0 5.6 8 13.2 8 13.2s8-7.6 8-13.2c0-4.2-3-7.8-8-7.8z" fill="#ff3b30"/>
      <circle cx="40" cy="35.6" r="3" fill="#fff"/>`),

    photos: () => svg("photos", lg("sky", "#7fd3ff", "#2b7be4"), `
      <rect width="60" height="60" fill="url(#ID-sky)"/>${shine}
      <circle cx="42" cy="18" r="7" fill="#ffe259"/>
      <path d="M0 48 18 28l12 13 8-8 22 19v8H0z" fill="#2e9e4f"/>
      <path d="M0 52 18 34l14 14 6-5 22 13v4H0z" fill="#22803d"/>`),

    clock: (date = new Date()) => {
      const h = (date.getHours() % 12) * 30 + date.getMinutes() * 0.5;
      const m = date.getMinutes() * 6;
      const ticks = Array.from({ length: 12 }, (_, i) =>
        `<rect x="29.3" y="10" width="1.4" height="${i % 3 ? 3 : 4.6}" fill="#1c1c1e" transform="rotate(${i * 30} 30 30)"/>`).join("");
      return svg("clock", "", `
        <rect width="60" height="60" fill="#111"/>
        <circle cx="30" cy="30" r="22" fill="#fff"/>${ticks}
        <rect x="28.6" y="17" width="2.8" height="14" rx="1.4" fill="#1c1c1e" transform="rotate(${h} 30 30)"/>
        <rect x="29.1" y="12" width="1.8" height="19" rx=".9" fill="#1c1c1e" transform="rotate(${m} 30 30)"/>
        <rect x="29.6" y="11" width=".8" height="22" fill="#ff9500" transform="rotate(${m + 140} 30 30)"/>
        <circle cx="30" cy="30" r="2" fill="#ff9500"/>`);
    },

    settings: () => {
      const teeth = Array.from({ length: 10 }, (_, i) =>
        `<rect x="26.5" y="8" width="7" height="10" rx="1.5" fill="url(#ID-gear)" transform="rotate(${i * 36} 30 30)"/>`).join("");
      return svg("set", lg("bg", "#b8b8bd", "#76767b") + lg("gear", "#f2f2f4", "#c9c9ce"), `
        <rect width="60" height="60" fill="url(#ID-bg)"/>${shine}
        ${teeth}<circle cx="30" cy="30" r="15" fill="url(#ID-gear)"/>
        <circle cx="30" cy="30" r="8.5" fill="#8a8a8f"/><circle cx="30" cy="30" r="5" fill="#d8d8dc"/>`);
    },

    camera: () => svg("cam", lg("bg", "#e4e4e8", "#a9a9ae"), `
      <rect width="60" height="60" fill="url(#ID-bg)"/>
      <rect x="9" y="19" width="42" height="27" rx="6" fill="#2c2c2e"/>
      <rect x="22" y="14" width="16" height="7" rx="2" fill="#2c2c2e"/>
      <circle cx="30" cy="32.5" r="10" fill="#4a4a4e"/><circle cx="30" cy="32.5" r="7" fill="#111"/>
      <circle cx="30" cy="32.5" r="4" fill="#2c3e66"/><circle cx="28" cy="30.5" r="1.4" fill="#9ec5ff"/>
      <circle cx="45" cy="24" r="1.6" fill="#ffd60a"/>`),

    messages: () => svg("msg", lg("bg", "#6cf27f", "#0dbd2b"), `
      <rect width="60" height="60" fill="url(#ID-bg)"/>${shine}
      <path d="M30 13c-11.6 0-21 7.2-21 16.2 0 5.3 3.3 10 8.4 13-.4 2.6-1.8 5.2-4 7 4.2-.2 8-1.8 10.6-4 2 .5 3.9.7 6 .7 11.6 0 21-7.3 21-16.3S41.6 13 30 13z" fill="#fff"/>`),

    browser: () => {
      const ticks = Array.from({ length: 24 }, (_, i) =>
        `<rect x="29.6" y="10.5" width=".8" height="${i % 2 ? 2 : 3.4}" fill="#fff" opacity=".9" transform="rotate(${i * 15} 30 30)"/>`).join("");
      return svg("web", lg("dial", "#1fd1ff", "#1b5ef0"), `
        <rect width="60" height="60" fill="#fff"/>
        <circle cx="30" cy="30" r="22" fill="url(#ID-dial)"/>${ticks}
        <path d="M30 30 42 18 33.5 33.5z" fill="#ff3b30"/><path d="M30 30 18 42l8.5-15.5z" fill="#fff"/>
        <path d="M42 18 33.5 33.5 18 42l8.5-15.5z" fill="none"/>`);
    },

    music: () => svg("music", lg("bg", "#ff6a86", "#f5203f"), `
      <rect width="60" height="60" fill="url(#ID-bg)"/>${shine}
      <path d="M25 17.5 43 14v22.5a5.5 5.5 0 1 1-3-4.9V21.3l-12 2.4V40a5.5 5.5 0 1 1-3-4.9z" fill="#fff"/>`),

    weather: () => svg("wx", lg("bg", "#5ab4f5", "#1f6fd8"), `
      <rect width="60" height="60" fill="url(#ID-bg)"/>${shine}
      <circle cx="25" cy="24" r="9" fill="#ffd54f"/>
      <path d="M22 44h20a7.5 7.5 0 0 0 .9-14.9A10 10 0 0 0 24 31.6 6.2 6.2 0 0 0 22 44z" fill="#fff"/>`),

    social: () => svg("soc", `<linearGradient id="ID-bg" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#ffb347"/><stop offset=".5" stop-color="#ff4f8b"/><stop offset="1" stop-color="#7b5cff"/></linearGradient>`, `
      <rect width="60" height="60" fill="url(#ID-bg)"/>${shine}
      <rect x="14" y="14" width="32" height="32" rx="10" fill="none" stroke="#fff" stroke-width="3.2"/>
      <path d="M30 39.5s-8-4.8-8-10.2a4.6 4.6 0 0 1 8-3.1 4.6 4.6 0 0 1 8 3.1c0 5.4-8 10.2-8 10.2z" fill="#fff"/>`),

    videos: () => svg("vid", lg("bg", "#ff4b4b", "#c80f1e"), `
      <rect width="60" height="60" fill="url(#ID-bg)"/>${shine}
      <circle cx="30" cy="30" r="15" fill="#fff"/>
      <path d="M26 22.5v15l12-7.5z" fill="#d7121f"/>`),

    clips: () => svg("clip", lg("bg", "#2b2b30", "#0b0b0d"), `
      <rect width="60" height="60" fill="url(#ID-bg)"/>
      <rect x="17" y="12" width="26" height="36" rx="7" fill="none" stroke="#5ee7ff" stroke-width="3" transform="translate(-1.5 -1.5)"/>
      <rect x="17" y="12" width="26" height="36" rx="7" fill="none" stroke="#ff4fd8" stroke-width="3" transform="translate(1.5 1.5)"/>
      <rect x="17" y="12" width="26" height="36" rx="7" fill="none" stroke="#fff" stroke-width="3"/>
      <path d="M27 24v12l9.5-6z" fill="#fff"/>`),

    files: () => svg("files", "", `
      <rect width="60" height="60" fill="#fff"/>
      <path d="M10 19a4 4 0 0 1 4-4h10l4 4h18a4 4 0 0 1 4 4v19a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4z" fill="#1f8bff"/>
      <path d="M10 25h40v17a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4z" fill="#4fa9ff"/>`),

    calculator: () => {
      const keys = [];
      for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
        const fill = c === 3 ? "#ff9f0a" : r === 0 ? "#a5a5aa" : "#505055";
        keys.push(`<circle cx="${15 + c * 10}" cy="${21 + r * 10}" r="4" fill="${fill}"/>`);
      }
      return svg("calc", "", `<rect width="60" height="60" fill="#1c1c1e"/>${keys.join("")}`);
    },

    wallet: () => svg("wal", "", `
      <rect width="60" height="60" fill="#111"/>
      <rect x="11" y="13" width="38" height="12" rx="3" fill="#34c759"/>
      <rect x="11" y="18" width="38" height="12" rx="3" fill="#ff9f0a"/>
      <rect x="11" y="23" width="38" height="12" rx="3" fill="#0a84ff"/>
      <path d="M8 30h16c1 3 3.5 5 6 5s5-2 6-5h16v14a4 4 0 0 1-4 4H12a4 4 0 0 1-4-4z" fill="#d7d7dc"/>`),
  };
})();
