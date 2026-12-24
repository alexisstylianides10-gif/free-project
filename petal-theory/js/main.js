{
/* ---------- Original SVG flowers ---------- */
const C = {plum:'#3a1235', wine:'#8a2c62', rose:'#e5577f', pink:'#f4a7bd', blush:'#fbd6e1',
  white:'#fffafc', gold:'#f2c46d', lilac:'#c9a0dc', coral:'#f28b82', peach:'#f9c4a8'};

// one petal pointing up from the flower's centre (100,100)
const pet = (l, w) => `M100 100C${100-w} ${100-l*.45} ${100-w*.75} ${100-l} 100 ${100-l}C${100+w*.75} ${100-l} ${100+w} ${100-l*.45} 100 100Z`;

const T = {
  daisy:   {r:[{n:14, l:50, w:9,  c:'white'}], c:{r:13, c:'gold'}},
  poppy:   {r:[{n:5, l:60, w:36, c:'rose'}, {n:5, l:42, w:26, c:'coral', o:36}], c:{r:11, c:'plum', dots:1}},
  rose:    {r:[{n:5, l:56, w:32, c:'pink'}, {n:5, l:44, w:26, c:'rose', o:36}, {n:4, l:28, w:18, c:'wine', o:20}], c:{r:7, c:'wine'}},
  anemone: {r:[{n:6, l:54, w:28, c:'blush'}], c:{r:15, c:'plum', dots:1}},
  tulip:   {r:[{a:[-28,28], l:64, w:28, c:'rose'}, {a:[0], l:68, w:30, c:'pink'}]},
  cosmos:  {r:[{n:8, l:56, w:20, c:'wine'}], c:{r:11, c:'gold'}},
};

// "rose:white/blush" -> {t:'rose', c:['white','blush']}
const parse = s => { const [t, c] = s.trim().split(':'); return {t, c: c ? c.split('/') : []}; };

const draw = (t, cols = [], stem = 160, d0 = 0, sway = 10) => {
  const f = T[t] || T.daisy, h = stem ? 100 + stem : 200;
  let out = '';
  if (stem) {
    const ly = 100 + stem * .62;
    out += `<path class="stem" pathLength="1" d="M100 ${h}C${100+sway} ${h-stem*.4} ${100-sway} ${100+stem*.5} 100 104" style="--d:${d0}"/>`
      + `<path class="leaf" fill="#6f9d68" d="M100 ${ly}c18-22 42-24 60-30c-10 26-36 36-60 30z" style="--d:${(d0+.35).toFixed(2)}"/>`
      + `<path class="leaf l" fill="#5f8d5a" d="M100 ${ly+16}c-18-22-42-24-58-30c10 26 34 36 58 30z" style="--d:${(d0+.45).toFixed(2)}"/>`;
  }
  const start = d0 + (stem ? .55 : 0);
  f.r.forEach((r, ri) => {
    const angs = r.a || [...Array(r.n)].map((_, i) => i * 360 / r.n + (r.o || 0));
    const col = C[cols[ri]] || cols[ri] || C[r.c];
    angs.forEach((a, i) => {
      out += `<path class="p" d="${pet(r.l, r.w)}" fill="${col}" stroke="rgba(58,18,53,.18)" stroke-width="1" style="--a:${a}deg;--d:${(start + ri*.22 + i*.035).toFixed(2)}"/>`;
    });
  });
  if (f.c) {
    const cd = (start + f.r.length * .22 + .2).toFixed(2), cc = C[cols[f.r.length]] || C[f.c.c];
    out += `<circle class="c" cx="100" cy="100" r="${f.c.r}" fill="${cc}" style="--d:${cd}"/>`;
    if (f.c.dots) for (let i = 0; i < 9; i++) {
      const a = i * 40 * Math.PI / 180, rr = f.c.r + 5;
      out += `<circle class="c" cx="${(100 + Math.cos(a)*rr).toFixed(1)}" cy="${(100 + Math.sin(a)*rr).toFixed(1)}" r="2.4" fill="${C.gold}" style="--d:${cd}"/>`;
    }
  }
  return {out, h};
};

const single = (spec, stem) => {
  const {t, c} = parse(spec), {out, h} = draw(t, c, stem);
  // head-only flowers (stem 0) are cropped tight around the bloom
  return `<svg class="fl" viewBox="${stem ? `0 0 200 ${h}` : '30 26 140 140'}" aria-hidden="true">${out}</svg>`;
};

// flowers laid out in a W x H scene, bottom-aligned
const scene = (items, W, H) => `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true">${items.map(it => {
  const {t, c} = parse(it.f), {out, h} = draw(t, c, it.stem, it.d || 0, it.sway ?? 10);
  const w = 200 * it.s, hh = h * it.s;
  return `<svg class="fl" x="${it.x}" y="${H - hh + (it.y || 0)}" width="${w}" height="${hh}" viewBox="0 0 200 ${h}" overflow="visible">${out}</svg>`;
}).join('')}</svg>`;

const trio = specs => {
  const [a, b, c] = specs.split(',');
  return scene([
    {f:a, x:10,  s:.82, stem:170, d:.25, sway:-14},
    {f:c, x:192, s:.8,  stem:140, d:.4,  sway:14},
    {f:b, x:98,  s:1,   stem:200, d:0},
  ], 400, 320);
};

const hero = () => scene([
  {f:'cosmos',          x:0,   s:.8,  stem:300, d:.5, sway:-18},
  {f:'tulip',           x:120, s:.95, stem:250, d:.3, sway:-10},
  {f:'daisy',           x:470, s:.75, stem:210, d:.7, sway:16},
  {f:'anemone',         x:380, s:.9,  stem:330, d:.4, sway:12},
  {f:'rose',            x:215, s:1.25,stem:280, d:0},
  {f:'poppy:pink/blush',x:60,  s:.6,  stem:120, d:.9, sway:8},
  {f:'daisy:blush',     x:520, s:.55, stem:90,  d:1,  sway:-6},
], 640, 560);

// a wide meadow along the bottom of the home hero; flowers open from the centre out
const meadow = () => scene([
  {f:'daisy',             x:0,    s:.6,  stem:220, sway:-12},
  {f:'tulip',             x:90,   s:.75, stem:250, sway:10},
  {f:'poppy:pink/blush',  x:200,  s:.55, stem:160, sway:-8},
  {f:'cosmos',            x:270,  s:.7,  stem:280, sway:14},
  {f:'anemone',           x:390,  s:.8,  stem:230, sway:-10},
  {f:'daisy:blush',       x:660,  s:.55, stem:150, sway:8},
  {f:'tulip:pink/blush',  x:720,  s:.8,  stem:270, sway:-12},
  {f:'anemone:white',     x:840,  s:.7,  stem:200, sway:10},
  {f:'cosmos:lilac',      x:940,  s:.75, stem:260, sway:-14},
  {f:'poppy',             x:1060, s:.6,  stem:200, sway:10},
  {f:'rose',              x:510,  s:.95, stem:230, sway:0},
].map(it => ({...it, d: +(Math.abs(it.x + 100 * it.s - 600) / 900).toFixed(2)})), 1200, 320);

/* ---------- bloom on scroll ---------- */
const io = 'IntersectionObserver' in window
  ? new IntersectionObserver(es => es.forEach(e => e.target.classList.toggle('open', e.isIntersecting)), {threshold:.3})
  : null;

const grow = root => root.querySelectorAll('[data-f],[data-trio],[data-hero],[data-meadow],.bloom').forEach(el => {
  if (el.dataset.done) return;
  el.dataset.done = 1;
  if (el.dataset.meadow !== undefined) el.innerHTML = meadow();
  if (el.dataset.hero !== undefined) el.innerHTML = hero();
  else if (el.dataset.trio) el.innerHTML = trio(el.dataset.trio);
  else if (el.dataset.f) el.innerHTML = single(el.dataset.f, +(el.dataset.stem ?? 160));
  el.classList.add('bloom');
  io ? io.observe(el) : el.classList.add('open');
});

/* ---------- logo ---------- */
document.querySelectorAll('.logo').forEach(l => {
  l.insertAdjacentHTML('afterbegin', `<svg class="fl" viewBox="36 36 128 128" aria-hidden="true">${draw('poppy', ['rose','pink'], 0).out}</svg>`);
  l.classList.add('open');
});

/* ---------- floating petals in page headers ---------- */
const petalCols = ['#f7b6cc', '#f4c6dc', '#e2c1f3', '#ffd3e0', '#f9a9c4'];
document.querySelectorAll('.hero,.page-hero').forEach(h => {
  const d = document.createElement('div');
  d.className = 'drift';
  d.setAttribute('aria-hidden', 'true');
  d.innerHTML = [...Array(12)].map((_, i) =>
    `<i style="left:${(i * 8.3 + Math.random() * 6).toFixed(1)}%;--s:${8 + Math.random() * 10 | 0}px;--c:${petalCols[i % 5]};--t:${(10 + Math.random() * 8).toFixed(1)}s;--dl:-${(Math.random() * 16).toFixed(1)}s"></i>`).join('');
  h.prepend(d);
});

/* ---------- mobile menu ---------- */
const hdr = document.querySelector('header'), btn = hdr.querySelector('.menu');
const setMenu = on => { hdr.classList.toggle('open', on); btn.setAttribute('aria-expanded', on); };
btn.addEventListener('click', () => setMenu(btn.getAttribute('aria-expanded') !== 'true'));
hdr.querySelectorAll('nav a').forEach(a => a.addEventListener('click', () => setMenu(false)));
addEventListener('keydown', e => { if (e.key === 'Escape' && hdr.classList.contains('open')) { setMenu(false); btn.focus(); } });
matchMedia('(min-width:900px)').addEventListener('change', e => e.matches && setMenu(false));

/* ---------- current nav link ---------- */
const here = location.pathname.split('/').pop() || 'index.html';
document.querySelectorAll('nav a').forEach(a => { if (a.getAttribute('href') === here) a.setAttribute('aria-current', 'page'); });

/* ---------- bouquets page ---------- */
const list = document.getElementById('list');
if (list) {
  const OCC = {birthday:'Birthday', love:'Love & romance', sympathy:'Sympathy', thanks:'Thank you', baby:'New baby', just:'Just because'};
  const B = [
    {n:'Blush Hypothesis', p:42, o:['birthday','just'], f:'daisy,rose,anemone', d:'Garden roses, white daisies and blush anemones, loosely tied.'},
    {n:'Plum Proof', p:65, o:['love'], f:'rose:wine/plum/rose,rose,cosmos', d:'Deep wine roses and cosmos for the person who is the answer.'},
    {n:'Quiet Theorem', p:55, o:['sympathy'], f:'anemone:white,daisy,anemone:white', d:'White anemones and daisies in a calm, low arrangement.'},
    {n:'Small Equation', p:29, o:['thanks','just'], f:'daisy,tulip,daisy:blush', d:'A hand-sized posy of tulips and daisies. Says a lot for its size.'},
    {n:'First Light', p:48, o:['baby'], f:'tulip:blush/white,daisy:blush,tulip:pink/blush', d:'Soft pink tulips and blush daisies for a brand-new arrival.'},
    {n:'Midnight Garden', p:78, o:['love','birthday'], f:'poppy:wine/rose,rose,cosmos:plum', d:'Dark poppies, roses and cosmos with a dramatic, moody edge.'},
    {n:'Field Notes', p:36, o:['birthday','thanks'], f:'cosmos:pink,daisy,poppy', d:'Wild, airy and slightly untamed, like a walk through a meadow.'},
    {n:'Soft Constant', p:52, o:['sympathy','thanks'], f:'tulip:white/blush,rose:white/blush/pink,anemone:white', d:'Ivory roses and white tulips. Gentle, steady, lasting.'},
    {n:'Grand Postulate', p:110, o:['love','birthday'], f:'rose:rose/wine/plum,rose,rose:pink/blush/rose', d:'An armful of three-tone garden roses. Go big or go home.'},
    {n:'Tiny Variable', p:24, o:['baby','just'], f:'daisy:blush,daisy,daisy:white/pink', d:'Three little daisy stems in a jam jar. Instant smile.'},
    {n:'Pink Paradox', p:46, o:['birthday','love'], f:'poppy:pink/blush,tulip,anemone:pink', d:'Bright pinks clashing in the best possible way.'},
    {n:'Lilac Lemma', p:58, o:['thanks','sympathy','just'], f:'cosmos:lilac,anemone:lilac,tulip:lilac/blush', d:'Cool lilac tones with blush tulips, in a ceramic vase you keep.'},
  ];
  const eur = new Intl.NumberFormat('en-IE', {style:'currency', currency:'EUR', maximumFractionDigits:0});
  const chips = document.getElementById('chips'), sort = document.getElementById('sort'), count = document.getElementById('count');
  let cur = Object.keys(OCC).includes(location.hash.slice(1)) ? location.hash.slice(1) : 'all';

  chips.innerHTML = [['all','All'], ...Object.entries(OCC)]
    .map(([k, v]) => `<button class="chip" type="button" data-k="${k}" aria-pressed="false">${v}</button>`).join('');

  const render = () => {
    let rows = B.filter(b => cur === 'all' || b.o.includes(cur));
    if (sort.value === 'low') rows = [...rows].sort((a, b) => a.p - b.p);
    if (sort.value === 'high') rows = [...rows].sort((a, b) => b.p - a.p);
    chips.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', c.dataset.k === cur));
    count.textContent = `${rows.length} bouquet${rows.length === 1 ? '' : 's'}`;
    list.innerHTML = rows.length ? rows.map(b => `
      <article class="card">
        <div class="pic" data-trio="${b.f}"></div>
        <div class="meta"><h3>${b.n}</h3><span class="price">${eur.format(b.p)}</span></div>
        <p>${b.d}</p>
        <div class="tags">${b.o.map(o => `<span>${OCC[o]}</span>`).join('')}</div>
      </article>`).join('') : '<p class="empty">Nothing here yet.</p>';
    grow(list);
  };

  chips.addEventListener('click', e => {
    const k = e.target.closest('.chip')?.dataset.k;
    if (!k) return;
    cur = k;
    history.replaceState(null, '', k === 'all' ? location.pathname : '#' + k);
    render();
  });
  sort.addEventListener('change', render);
  addEventListener('hashchange', () => { const h = location.hash.slice(1); cur = OCC[h] ? h : 'all'; render(); });
  render();
}

/* ---------- contact form ---------- */
const form = document.getElementById('enquiry');
if (form) form.addEventListener('submit', e => {
  e.preventDefault();
  const name = form.querySelector('#name').value.trim().split(' ')[0] || 'friend';
  const t = document.getElementById('thanks');
  t.textContent = `Thank you, ${name}. This is a demo site, so nothing was sent, but in the real studio we would reply within one working day.`;
  t.classList.add('show');
  form.reset();
});

grow(document);
}
