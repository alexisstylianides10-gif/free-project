/* Crumb & Ember (demo site): mobile menu, order basket, opening-hours badge. No frameworks. */
{
  const $ = id => document.getElementById(id);
  const eur = n => "€" + n.toFixed(2);
  /* Opening hours: 0=Sun … 6=Sat, [open, close] in minutes after midnight */
  const HOURS = { 0: [480, 780], 1: null, 2: [420, 1080], 3: [420, 1080], 4: [420, 1080], 5: [420, 1080], 6: [420, 960] };
  const hm = m => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

  /* Mobile menu */
  const btn = $("menu-btn"), nav = $("site-nav");
  if (btn && nav) {
    const set = open => {
      nav.classList.toggle("is-open", open);
      btn.setAttribute("aria-expanded", String(open));
      btn.querySelector(".sr").textContent = open ? "Close site menu" : "Open site menu";
    };
    btn.addEventListener("click", () => set(btn.getAttribute("aria-expanded") !== "true"));
    nav.addEventListener("click", e => { if (e.target.closest("a")) set(false); });
    document.addEventListener("keydown", e => {
      if (e.key === "Escape" && nav.classList.contains("is-open")) { set(false); btn.focus(); }
    });
  }

  /* Order page */
  const form = $("form");
  if (form) {
    const qs = [...form.querySelectorAll("input[data-price]")];
    const clamp = v => Math.max(0, Math.min(40, parseInt(v, 10) || 0));
    const lines = () => qs.map(i => ({ name: i.dataset.name, price: Number(i.dataset.price), q: clamp(i.value) })).filter(l => l.q > 0);
    const draw = () => {
      const L = lines();
      const ul = $("lines");
      ul.replaceChildren(...(L.length ? L.map(l => {
        const li = document.createElement("li");
        const a = document.createElement("span"), b = document.createElement("span");
        a.textContent = `${l.q} × ${l.name}`; b.textContent = eur(l.q * l.price);
        li.append(a, b); return li;
      }) : [Object.assign(document.createElement("li"), { className: "empty", textContent: "Your basket is empty. Add a loaf or two." })]));
      $("total").textContent = eur(L.reduce((s, l) => s + l.q * l.price, 0));
      $("count").textContent = L.reduce((s, l) => s + l.q, 0);
      $("jump-total").textContent = $("total").textContent;
      const c = Number($("count").textContent);
      $("jump-count").textContent = c === 1 ? "1 item" : `${c} items`;
    };
    form.addEventListener("click", e => {
      const b = e.target.closest("button[data-step]");
      if (!b) return;
      const inp = $(b.dataset.for);
      inp.value = clamp(clamp(inp.value) + Number(b.dataset.step));
      inp.dispatchEvent(new Event("input", { bubbles: true }));
    });
    form.addEventListener("input", draw);
    form.addEventListener("change", draw);

    /* pickup date: from tomorrow, skipping Mondays (closed) */
    const d = $("date");
    const ymd = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
    const first = new Date(); first.setDate(first.getDate() + 1);
    if (first.getDay() === 1) first.setDate(first.getDate() + 1);
    d.min = ymd(first);
    if (!d.value) d.value = ymd(first);

    form.addEventListener("submit", e => {
      e.preventDefault();
      const err = $("err");
      const L = lines();
      if (!L.length) { err.textContent = "Add at least one item to your basket."; return; }
      if (!d.value || d.value < d.min) { err.textContent = "Pick a day from tomorrow onwards."; return; }
      const [y, m, dd] = d.value.split("-").map(Number);
      const day = new Date(y, m - 1, dd);
      const hrs = HOURS[day.getDay()];
      if (!hrs) { err.textContent = "We're closed on Mondays. Choose another day."; return; }
      const [sh, sm] = $("slot").value.split(":").map(Number);
      const at = sh * 60 + sm;
      if (at < hrs[0] || at > hrs[1] - 30) { err.textContent = `That day we're open ${hm(hrs[0])}–${hm(hrs[1])}. Pick a time inside those hours.`; return; }
      if (!$("name").value.trim() || !$("contact").value.trim()) { err.textContent = "Add your name and a phone number or email."; return; }
      err.textContent = "";
      $("done-ref").textContent = "DEMO-" + Math.random().toString(36).slice(2, 7).toUpperCase();
      $("done-when").textContent = `${day.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}, ${$("slot").value}`;
      $("done-name").textContent = $("name").value.trim();
      $("done-total").textContent = $("total").textContent;
      $("done").hidden = false;
      $("done").scrollIntoView({ behavior: "smooth", block: "start" });
      form.reset();
      d.value = ymd(first);
      draw();
    });
    draw();
  }

  /* Open-now badge and today's row */
  const now = new Date();
  const mins = now.getHours() * 60 + now.getMinutes();
  const today = HOURS[now.getDay()];
  const isOpen = !!today && mins >= today[0] && mins < today[1];
  document.querySelectorAll("[data-open]").forEach(el => {
    el.classList.toggle("yes", isOpen);
    el.querySelector("span").textContent = isOpen
      ? `Open now, until ${hm(today[1])}`
      : today && mins < today[0] ? `Closed now, opens at ${hm(today[0])}` : "Closed now";
  });
  document.querySelector(`tr[data-day="${now.getDay()}"]`)?.classList.add("today");
}
