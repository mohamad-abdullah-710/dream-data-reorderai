/* ReorderAI desktop: accounts (log in, sign up, Google), account menu, change name and the
   admin page. Same server API as the iPad / iPhone view, so one login works on both pages.
   Uses $, api, esc, toast and load() from app.js, icon() from icons.js, productArt() from appicons.js. */

const account = { me: null, mode: "login", gsi: null, gsiReady: false, tagTimer: null };

const AUTH_ERRORS = {
  bad_email: "Enter a valid email address.",
  short_password: "The password needs at least 8 characters.",
  email_taken: "This email already has an account. Log in instead.",
  wrong_login: "Wrong email or password.",
  google_failed: "Google sign-in did not work. Try again.",
  google_unverified: "Google sign-in did not work. Try again.",
  google_off: "Google sign-in is not set up on this server.",
};
const TAGLINES = [
  "See how many days of stock you have left for every product.",
  "Storms and heavy rain near a supplier add shipping delay to the risk.",
  "ReorderAI only drafts purchase orders. You approve every one.",
];

/* ---------------- login page ---------------- */
function showLogin(me) {
  account.me = me || account.me || {};
  const google = account.me.google_client_id;
  const page = $("loginPage");
  const orbit = ["coffee", "flour", "oil", "grain", "box"]
    .map((c, i) => `<span class="lp-orb" style="--i:${i}"><span>${productArt(c)}</span></span>`).join("");
  page.innerHTML = `
    <section class="lp-hero">
      <div class="lp-brand"><img src="logo.svg" alt=""><span>Reorder<b>AI</b></span></div>
      <div class="lp-visual" aria-hidden="true">
        <span class="lp-ring"></span><span class="lp-ring r2"></span><span class="lp-ring r3"></span>
        <div class="lp-orbit">${orbit}</div>
        <div class="lp-logo"><img src="logo.svg" alt=""></div>
      </div>
      <h1>Know what will run out <em>before</em> it runs out.</h1>
      <p class="lp-tag" id="lpTag"><span>${TAGLINES[0]}</span></p>
      <ul class="lp-points">
        <li style="--d:0">${icon("cloudRain")}<span><b>Live supplier weather</b>Checked for every supplier city</span></li>
        <li style="--d:1">${icon("activity")}<span><b>Risk math in Python</b>Days of stock left vs. delivery time</span></li>
        <li style="--d:2">${icon("shield")}<span><b>You stay in control</b>Orders are only drafts until you approve</span></li>
      </ul>
    </section>
    <section class="lp-side">
      <div class="lp-card">
        <h2 id="lpTitle"></h2>
        <p class="lp-sub" id="lpSub"></p>
        ${google ? `<div class="lp-google" id="lpGoogle"></div><div class="lp-or"><span>or</span></div>` : ""}
        <div class="lp-tabs" id="lpTabs">
          <span class="lp-thumb" aria-hidden="true"></span>
          <button type="button" data-mode="login">Log in</button>
          <button type="button" data-mode="signup">Sign up</button>
        </div>
        <form id="lpForm" novalidate>
          <div class="lp-name"><div>
            <label class="lp-field">${icon("user")}<input id="lpName" autocomplete="name" maxlength="60" placeholder="Name"></label>
          </div></div>
          <label class="lp-field">${icon("mail")}<input id="lpEmail" type="email" autocomplete="email" placeholder="Email"></label>
          <label class="lp-field">${icon("lock")}<input id="lpPw" type="password">
            <button type="button" class="lp-eye" id="lpEye" aria-label="Show password">${icon("eye")}</button></label>
          <p class="lp-error" id="lpError" role="alert"></p>
          <button class="lp-submit" id="lpSubmit" type="submit"><span id="lpSubmitText"></span></button>
        </form>
        <p class="lp-fine">${icon("shield")}Passwords are stored hashed (scrambled), never as plain text. Google only shares your name and email.</p>
      </div>
      <a class="lp-app" href="/mobile">${icon("phone")}Open the iPad / iPhone view</a>
    </section>`;
  page.hidden = false;
  document.body.classList.add("locked");
  applyMode();

  $("lpTabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-mode]");
    if (b && b.dataset.mode !== account.mode) { account.mode = b.dataset.mode; applyMode(); }
  });
  $("lpEye").addEventListener("click", () => {
    const pw = $("lpPw");
    const show = pw.type === "password";
    pw.type = show ? "text" : "password";
    $("lpEye").innerHTML = icon(show ? "eyeOff" : "eye");
  });
  $("lpForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const signup = account.mode === "signup";
    const btn = $("lpSubmit");
    btn.disabled = true;
    btn.classList.add("loading");
    $("lpError").textContent = "";
    const body = { email: $("lpEmail").value, password: $("lpPw").value };
    if (signup) body.name = $("lpName").value;
    finishLogin(api(signup ? "/api/auth/signup" : "/api/auth/login", body)).finally(() => {
      if ($("lpSubmit")) { $("lpSubmit").disabled = false; $("lpSubmit").classList.remove("loading"); }
    });
  });
  startTaglines();
  if (google) mountGoogle();
  setTimeout(() => { const f = $(account.mode === "signup" ? "lpName" : "lpEmail"); if (f) f.focus(); }, 700);
}

function applyMode() {
  const signup = account.mode === "signup";
  const card = document.querySelector(".lp-card");
  card.classList.toggle("signup", signup);
  $("lpTabs").querySelectorAll("[data-mode]").forEach((b) => b.classList.toggle("on", b.dataset.mode === account.mode));
  $("lpTitle").textContent = signup ? "Create your account" : "Welcome back";
  $("lpSub").textContent = signup ? "Free, and it takes a few seconds." : "Log in to see your stock risks and orders.";
  $("lpSubmitText").textContent = signup ? "Create account" : "Log in";
  $("lpPw").placeholder = signup ? "Password (at least 8 characters)" : "Password";
  $("lpPw").autocomplete = signup ? "new-password" : "current-password";
  $("lpName").tabIndex = signup ? 0 : -1;
  $("lpError").textContent = "";
}

function startTaglines() {
  clearInterval(account.tagTimer);
  let i = 0;
  account.tagTimer = setInterval(() => {
    const el = $("lpTag");
    if (!el || $("loginPage").hidden) return clearInterval(account.tagTimer);
    i = (i + 1) % TAGLINES.length;
    el.querySelectorAll("span").forEach((old) => { old.classList.add("out"); setTimeout(() => old.remove(), 500); });
    const next = document.createElement("span");
    next.textContent = TAGLINES[i];
    el.appendChild(next);
  }, 3200);
}

/* "Sign in with Google": Google's own button and popup. The server checks Google's signed token. */
function loadGoogleScript() {
  if (window.google && google.accounts && google.accounts.id) return Promise.resolve();
  if (!account.gsi) {
    account.gsi = new Promise((resolve, reject) => {
      const tag = document.createElement("script");
      tag.src = "https://accounts.google.com/gsi/client";
      tag.async = true;
      tag.onload = resolve;
      tag.onerror = () => { account.gsi = null; reject(new Error("gsi")); };
      document.head.appendChild(tag);
    });
  }
  return account.gsi;
}

async function mountGoogle() {
  const box = $("lpGoogle");
  try { await loadGoogleScript(); } catch (e) { if (box) box.textContent = AUTH_ERRORS.google_failed; return; }
  if (!$("lpGoogle")) return;
  if (!account.gsiReady) {
    google.accounts.id.initialize({
      client_id: account.me.google_client_id,
      callback: (resp) => finishLogin(api("/api/auth/google", { credential: resp.credential })),
      ux_mode: "popup",
    });
    account.gsiReady = true;
  }
  google.accounts.id.renderButton($("lpGoogle"), {
    theme: "filled_black", size: "large", shape: "pill", text: "continue_with", width: 340,
  });
}

async function finishLogin(promise) {
  try {
    const me = await promise;
    account.me = me;
    clearInterval(account.tagTimer);
    const page = $("loginPage");
    page.classList.add("leaving");  // the login page fades away and the dashboard appears
    await new Promise((r) => setTimeout(r, 550));
    page.hidden = true;
    page.classList.remove("leaving");
    page.innerHTML = "";
    document.body.classList.remove("locked");
    await load(false);
    toast(`Welcome, ${(me.user && me.user.name) || ""}!`);
  } catch (e) {
    const code = e.data && e.data.error;
    const msg = code === "too_many" ? `Too many tries. Wait ${e.data.wait_minutes || 10} minutes.`
      : AUTH_ERRORS[code] || "Something went wrong. Try again.";
    if ($("lpError")) $("lpError").textContent = msg;
    const form = $("lpForm");
    if (form) { form.classList.remove("shake"); void form.offsetWidth; form.classList.add("shake"); }
  }
}

async function logout() {
  closeMenu();
  try { account.me = await api("/api/auth/logout", {}); } catch (e) { /* ignore */ }
  if (window.google && google.accounts && google.accounts.id) google.accounts.id.disableAutoSelect();
  account.mode = "login";
  showLogin(account.me);
}

/* ---------------- account menu (top bar) ---------------- */
function renderAccountButton(d) {
  account.me = d;
  const btn = $("adminBtn");
  btn.hidden = !(d.accounts && d.user);
  if (!d.user) return;
  btn.innerHTML = `<span class="acc-avatar">${esc((d.user.name || "?").trim().slice(0, 1).toUpperCase())}</span>
    <span>${esc(d.user.name)}</span><span class="acc-role ${d.admin ? "admin" : ""}">${d.admin ? "Admin" : "User"}</span>${icon("chevron")}`;
}

function openMenu() {
  const d = account.me;
  if (!d || !d.user) return;
  let menu = $("accMenu");
  if (menu && !menu.hidden) return closeMenu();
  if (!menu) {
    menu = document.createElement("div");
    menu.id = "accMenu";
    menu.className = "acc-menu";
    document.body.appendChild(menu);
  }
  const r = $("adminBtn").getBoundingClientRect();
  menu.style.top = r.bottom + 10 + "px";
  menu.style.right = Math.max(16, window.innerWidth - r.right) + "px";
  menu.innerHTML = `
    <div class="acc-head"><span class="acc-avatar big">${esc((d.user.name || "?").trim().slice(0, 1).toUpperCase())}</span>
      <span><b>${esc(d.user.name)}</b><small>${esc(d.user.email)}${d.user.google ? " · Google" : ""}</small></span></div>
    <button data-acc="rename">${icon("user")}<span>Change name<small>The name others see in the app</small></span></button>
    ${d.admin ? `<button data-acc="users">${icon("activity")}<span>Users &amp; AI usage<small>Only admins can see this</small></span></button>` : ""}
    <button data-acc="logout" class="danger">${icon("x")}<span>Log out</span></button>`;
  menu.hidden = false;
  requestAnimationFrame(() => menu.classList.add("show"));
  menu.onclick = (e) => {
    const b = e.target.closest("[data-acc]");
    if (!b) return;
    if (b.dataset.acc === "rename") renameMe();
    if (b.dataset.acc === "users") openUsers();
    if (b.dataset.acc === "logout") logout();
  };
}
function closeMenu() {
  const menu = $("accMenu");
  if (!menu || menu.hidden) return;
  menu.classList.remove("show");
  setTimeout(() => { menu.hidden = true; }, 180);
}
document.addEventListener("click", (e) => {
  if (e.target.closest("#adminBtn")) return openMenu();
  if (!e.target.closest("#accMenu")) closeMenu();
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") { closeMenu(); closeDialog(); } });

/* ---------------- dialogs: change name, users ---------------- */
function openDialog(html, wide = false) {
  closeMenu();
  let box = $("accDialog");
  if (!box) {
    box = document.createElement("div");
    box.id = "accDialog";
    box.className = "acc-dialog";
    document.body.appendChild(box);
    box.addEventListener("click", (e) => { if (e.target === box || e.target.closest("[data-close]")) closeDialog(); });
  }
  box.innerHTML = `<div class="acc-dialog-card ${wide ? "wide" : ""}">${html}</div>`;
  box.hidden = false;
  requestAnimationFrame(() => box.classList.add("show"));
  return box;
}
function closeDialog() {
  const box = $("accDialog");
  if (!box || box.hidden) return;
  box.classList.remove("show");
  setTimeout(() => { box.hidden = true; }, 200);
}

function renameMe() {
  const box = openDialog(`
    <h3>Change name</h3>
    <p>Choose the name shown in the app and in the order history. Your Google account does not change.</p>
    <form id="renameForm">
      <label class="lp-field">${icon("user")}<input id="renameInput" maxlength="40" value="${esc(account.me.user.name)}"></label>
      <p class="lp-error" id="renameError"></p>
      <div class="acc-dialog-btns"><button type="button" class="btn ghost" data-close>Cancel</button>
        <button class="btn primary" type="submit">Save</button></div>
    </form>`);
  const input = box.querySelector("#renameInput");
  setTimeout(() => { input.focus(); input.select(); }, 120);
  box.querySelector("#renameForm").onsubmit = async (e) => {
    e.preventDefault();
    try {
      const me = await api("/api/me/name", { name: input.value });
      closeDialog();
      await load(false);
      toast(`Name changed to ${me.user.name}`);
    } catch (err) {
      if (err.status === 401) { closeDialog(); return showLogin(err.data); }
      box.querySelector("#renameError").textContent = "Please type a name.";
    }
  };
}

async function openUsers() {
  const box = openDialog(`<h3>Users &amp; AI usage</h3><p>Loading…</p>`, true);
  let data;
  try { data = await api("/api/admin/users"); } catch (e) {
    box.querySelector("p").textContent = e.status === 403 ? "Only an admin can see this." : "Could not load the users.";
    return;
  }
  const date = (iso) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  box.querySelector(".acc-dialog-card").innerHTML = `
    <div class="acc-dialog-top"><h3>Users &amp; AI usage</h3><button class="btn ghost" data-close>${icon("x")}</button></div>
    <div class="acc-stats">
      <div><small>Users</small><b>${data.total}</b></div>
      <div><small>New today</small><b>${data.new_today}</b></div>
      <div><small>AI messages today</small><b>${data.chat_today}</b></div>
    </div>
    ${data.users.length ? `<table class="acc-table">
      <thead><tr><th>Name</th><th>Email</th><th>Sign-in</th><th>Joined</th><th>AI today</th></tr></thead>
      <tbody>${data.users.map((u, i) => `<tr style="animation-delay:${Math.min(i, 15) * 35}ms">
        <td><span class="acc-avatar">${esc((u.name || "?").trim().slice(0, 1).toUpperCase())}</span>${esc(u.name)}
          ${u.admin ? `<span class="acc-role admin">Admin</span>` : ""}</td>
        <td class="muted">${esc(u.email)}</td>
        <td>${u.method === "google" ? "Google" : "Email"}</td>
        <td class="muted">${esc(date(u.created_at))}</td>
        <td>${u.admin ? "No limit" : `${u.chat_today} / ${data.chat_limit}`}</td></tr>`).join("")}</tbody>
    </table>` : `<p>Nobody has signed up yet.</p>`}`;
}
