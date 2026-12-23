/* Crumb & Ember — shared script: menu data, menu page, order basket, opening hours */
{
  const MENU = [
    { cat: "Loaves", note: "Naturally leavened, fermented 36–48 hours, baked in the wood oven every morning.", items: [
      { id: "campagne", name: "Pain de campagne", desc: "Our house loaf. Wheat and a little rye, deep blistered crust, open crumb.", price: 6.5, tags: ["Vegan"] },
      { id: "rye", name: "Dark rye & caraway", desc: "Dense, sour and keeps for a week. Best sliced thin.", price: 7.2, tags: ["Vegan"] },
      { id: "seeded", name: "Ember seeded", desc: "Toasted sunflower, pumpkin, flax and sesame through a spelt dough.", price: 7.5, tags: ["Vegan"] },
      { id: "baguette", name: "Fire baguette", desc: "Long, thin, and gone by noon.", price: 3.2, tags: ["Vegan"] },
      { id: "focaccia", name: "Rosemary focaccia", desc: "Olive oil, flaky salt, rosemary from the yard. Sold by the slab.", price: 5.8, tags: ["Vegan"] }
    ]},
    { cat: "Pastry", note: "Laminated with cultured butter over three days.", items: [
      { id: "croissant", name: "Butter croissant", desc: "Shatters on the first bite. Expect crumbs.", price: 2.9, tags: [] },
      { id: "painchoc", name: "Pain au chocolat", desc: "Two batons of 70% dark chocolate.", price: 3.3, tags: [] },
      { id: "bun", name: "Cardamom knot", desc: "Twisted, glazed with honey syrup, scented with freshly cracked cardamom.", price: 3.6, tags: [] },
      { id: "morning", name: "Burnt-orange morning bun", desc: "Our namesake: candied orange, brown sugar, a dark caramel edge.", price: 3.8, tags: [] }
    ]},
    { cat: "Sweet", note: "Baked in the falling heat after the bread comes out.", items: [
      { id: "basque", name: "Basque cheesecake, slice", desc: "Scorched top, soft middle.", price: 4.9, tags: ["Gluten-free"] },
      { id: "cookie", name: "Brown-butter rye cookie", desc: "Sea salt, dark chocolate, rye flour for depth.", price: 2.6, tags: [] },
      { id: "tart", name: "Seasonal fruit galette", desc: "Whatever the market has. Ask at the counter.", price: 4.5, tags: [] }
    ]},
    { cat: "Savoury", note: "Lunch, from 11:30 until it runs out.", items: [
      { id: "toastie", name: "Comté & onion toastie", desc: "On campagne, with slow-cooked onions and mustard.", price: 8.5, tags: [] },
      { id: "tomato", name: "Tomato toast", desc: "Grated tomato, garlic, olive oil, salt. Simple and right.", price: 6.2, tags: ["Vegan"] },
      { id: "quiche", name: "Leek & gruyère quiche", desc: "Tall, wobbly, with a rye crust.", price: 6.9, tags: [] }
    ]},
    { cat: "Drinks", note: "Coffee roasted two streets away.", items: [
      { id: "espresso", name: "Espresso", desc: "", price: 2.2, tags: [] },
      { id: "flat", name: "Flat white", desc: "", price: 3.6, tags: [] },
      { id: "cocoa", name: "Hot chocolate", desc: "Made with the same 70% chocolate as the pastry.", price: 4.0, tags: [] },
      { id: "tea", name: "Pot of tea", desc: "Black, green or mint.", price: 3.0, tags: [] }
    ]}
  ];
  const DRINKS = "Drinks";
  const eur = n => "€" + n.toFixed(2);
  const $ = id => document.getElementById(id);
  /* Opening hours: 0=Sun … 6=Sat, [open, close] in minutes */
  const HOURS = { 0: [480, 780], 1: null, 2: [420, 1080], 3: [420, 1080], 4: [420, 1080], 5: [420, 1080], 6: [420, 960] };
  const hm = m => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

  /* Menu page */
  const menuEl = $("menu");
  if (menuEl) {
    menuEl.innerHTML = MENU.map(c => `
      <section class="menu-cat" id="${c.cat.toLowerCase()}">
        <div><h2>${c.cat}</h2><p>${c.note}</p></div>
        <div>${c.items.map(i => `
          <div class="dish">
            <h3>${i.name}</h3><span class="price">${eur(i.price)}</span>
            ${i.desc || i.tags.length ? `<p>${i.tags.map(t => `<span class="tag">${t}</span>`).join("")}${i.desc}</p>` : ""}
          </div>`).join("")}
        </div>
      </section>`).join("");
  }

  /* Order page */
  const pickEl = $("picks");
  if (pickEl) {
    const all = MENU.filter(c => c.cat !== DRINKS).flatMap(c => c.items);
    pickEl.innerHTML = MENU.filter(c => c.cat !== DRINKS).map(c => `
      <p class="cat-h">${c.cat}</p>
      ${c.items.map(i => `
        <div class="pick">
          <div><h3 id="n-${i.id}">${i.name}</h3><small>${eur(i.price)}</small></div>
          <div class="qty">
            <button type="button" data-step="-1" data-for="q-${i.id}" aria-label="One fewer ${i.name}">−</button>
            <input type="number" id="q-${i.id}" name="q-${i.id}" min="0" max="40" value="0" inputmode="numeric" aria-labelledby="n-${i.id}">
            <button type="button" data-step="1" data-for="q-${i.id}" aria-label="One more ${i.name}">+</button>
          </div>
        </div>`).join("")}`).join("");

    const lines = () => all.map(i => ({ ...i, q: Math.max(0, Math.min(40, parseInt($("q-" + i.id).value, 10) || 0)) })).filter(i => i.q > 0);
    const draw = () => {
      const L = lines();
      const total = L.reduce((s, i) => s + i.q * i.price, 0);
      $("lines").innerHTML = L.length
        ? L.map(i => `<li><span>${i.q} × ${i.name}</span><span>${eur(i.q * i.price)}</span></li>`).join("")
        : `<li class="empty">Your basket is empty. Add a loaf or two.</li>`;
      $("total").textContent = eur(total);
      $("count").textContent = L.reduce((s, i) => s + i.q, 0);
    };
    pickEl.addEventListener("click", e => {
      const b = e.target.closest("button[data-step]");
      if (!b) return;
      const inp = $(b.dataset.for);
      inp.value = Math.max(0, Math.min(40, (parseInt(inp.value, 10) || 0) + Number(b.dataset.step)));
      inp.dispatchEvent(new Event("input", { bubbles: true }));
    });
    document.addEventListener("input", draw);
    document.addEventListener("change", draw);

    /* pickup date: tomorrow onward, not Mondays (closed) */
    const d = $("date");
    const ymd = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
    const t = new Date(); t.setDate(t.getDate() + 1);
    if (t.getDay() === 1) t.setDate(t.getDate() + 1);
    d.min = ymd(t);
    if (!d.value) d.value = ymd(t);

    $("form").addEventListener("submit", e => {
      e.preventDefault();
      const err = $("err");
      const L = lines();
      const [y, m, dd] = d.value.split("-").map(Number);
      const day = new Date(y, m - 1, dd);
      if (!L.length) { err.textContent = "Add at least one item to your basket."; return; }
      if (!d.value || d.value < d.min) { err.textContent = "Pick a date from tomorrow onwards."; return; }
      if (day.getDay() === 1) { err.textContent = "We're closed on Mondays. Choose another day."; return; }
      const [sh, sm] = $("slot").value.split(":").map(Number);
      const hrs = HOURS[day.getDay()], at = sh * 60 + sm;
      if (at < hrs[0] || at >= hrs[1] - 15) { err.textContent = `That day we're open ${hm(hrs[0])}–${hm(hrs[1])}. Pick an earlier time.`; return; }
      if (!$("name").value.trim() || !$("contact").value.trim()) { err.textContent = "We need your name and a phone or email."; return; }
      err.textContent = "";
      const ref = "CE-" + Math.random().toString(36).slice(2, 7).toUpperCase();
      const when = day.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
      $("done-ref").textContent = ref;
      $("done-when").textContent = `${when}, ${$("slot").value}`;
      $("done-name").textContent = $("name").value.trim();
      $("done-total").textContent = $("total").textContent;
      $("done").hidden = false;
      $("done").scrollIntoView({ behavior: "smooth", block: "start" });
      e.target.reset();
      d.value = ymd(t);
      draw();
    });
    draw();
  }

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
  const row = document.querySelector(`tr[data-day="${now.getDay()}"]`);
  if (row) row.classList.add("today");
  document.querySelectorAll("[data-year]").forEach(el => (el.textContent = now.getFullYear()));
}
