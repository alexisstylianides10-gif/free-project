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

    /* pickup date: from tomorrow, never on a Monday or on 25 December */
    const d = $("date");
    const ymd = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
    const parse = v => { const [y, m, dd] = v.split("-").map(Number); return new Date(y, m - 1, dd); };
    const isXmas = x => x.getMonth() === 11 && x.getDate() === 25;
    const closedWhy = x => x.getDay() === 1 ? "We're closed on Mondays. Pick another day." : isXmas(x) ? "We're closed on 25 December. Pick another day." : "";
    const first = new Date(); first.setDate(first.getDate() + 1);
    while (closedWhy(first)) first.setDate(first.getDate() + 1);
    d.min = ymd(first);
    if (!d.value) d.value = ymd(first);

    const FIELDS = ["picks", "date", "slot", "name", "contact"];
    const say = (k, msg) => {
      $(k + "-err").textContent = msg;
      const el = k === "picks" ? null : $(k);
      if (el) el.toggleAttribute("aria-invalid", !!msg);
    };
    const check = () => {
      const e = {};
      if (!lines().length) e.picks = "Your basket is empty. Add at least one item with the + buttons.";
      if (!d.value) e.date = "Choose a pickup day.";
      else if (d.value < d.min) e.date = "Pick a day from " + parse(d.min).toLocaleDateString(undefined, { day: "numeric", month: "long" }) + " onwards.";
      else if (closedWhy(parse(d.value))) e.date = closedWhy(parse(d.value));
      else {
        const hrs = HOURS[parse(d.value).getDay()];
        const [sh, sm] = $("slot").value.split(":").map(Number);
        const at = sh * 60 + sm;
        if (at < hrs[0] || at > hrs[1] - 30) e.slot = `That day we're open ${hm(hrs[0])}–${hm(hrs[1])}. Pick a time before ${hm(hrs[1] - 30)}.`;
      }
      if (!$("name").value.trim()) e.name = "Add your name, so we know whose order it is.";
      const c = $("contact").value.trim();
      if (!c) e.contact = "Add a phone number or an email address.";
      else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c) && (c.replace(/\D/g, "").length < 7 || /[^\d\s()+.-]/.test(c))) e.contact = "That doesn't look like a phone number or an email address.";
      return e;
    };
    d.addEventListener("change", () => say("date", d.value && closedWhy(parse(d.value)) ? closedWhy(parse(d.value)) : ""));
    form.addEventListener("input", e => {
      const k = e.target.matches("input[data-price]") ? "picks" : e.target.id;
      if (FIELDS.includes(k) && $(k + "-err").textContent && !check()[k]) say(k, "");
    });

    form.addEventListener("submit", e => {
      e.preventDefault();
      const err = check();
      FIELDS.forEach(k => say(k, err[k] || ""));
      const bad = FIELDS.filter(k => err[k]);
      if (bad.length) {
        $("err").textContent = bad.length === 1 ? "One thing to fix before you can place the order." : `${bad.length} things to fix before you can place the order.`;
        const target = bad[0] === "picks" ? qs[0] : $(bad[0]);
        target.focus({ preventScroll: true });
        (bad[0] === "picks" ? $("picks-err") : target.closest(".field")).scrollIntoView({ block: "center" });
        return;
      }
      $("err").textContent = "";
      const day = parse(d.value);
      $("done-ref").textContent = "DEMO-" + Math.random().toString(36).slice(2, 7).toUpperCase();
      $("done-when").textContent = `${day.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}, ${$("slot").value}`;
      $("done-name").textContent = $("name").value.trim();
      $("done-total").textContent = $("total").textContent;
      $("done").hidden = false;
      $("done").scrollIntoView({ block: "start" });
      $("done").focus({ preventScroll: true });
      form.reset();
      d.value = ymd(first);
      draw();
    });
    draw();
  }

  /* Phone numbers: demo only, no real call */
  const toast = $("toast");
  let tt;
  document.addEventListener("click", e => {
    if (!e.target.closest("[data-tel]") || !toast) return;
    toast.textContent = "Demo: on your site this would call you";
    toast.hidden = false;
    clearTimeout(tt);
    tt = setTimeout(() => { toast.hidden = true; }, 4000);
  });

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
