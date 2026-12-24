{
/* Petal Theory (demo). Every flower is already drawn in the HTML, so the
   artwork shows even if this script, or the animation, never runs.
   This file only adds the bloom animation and the page behaviour. */

/* ---------- bloom on scroll ----------
   Flowers start open. Only when the browser can animate (IntersectionObserver,
   no reduced-motion setting) do we "arm" them: close them, then open each one
   the first time it scrolls into view. If the observer never reports, we give up and leave
   everything open. */
const canAnimate = 'IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches;
let reported = false;
const io = canAnimate ? new IntersectionObserver(entries => {
  reported = true;
  // bloom once, then stay open (so printing or a full-page capture shows every flower)
  entries.forEach(e => { if (e.isIntersecting) { e.target.classList.add('open'); io.unobserve(e.target); } });
}, {threshold: .25}) : null;

if (io) {
  document.querySelectorAll('.bloom').forEach(el => { el.classList.add('armed'); io.observe(el); });
  setTimeout(() => {
    if (reported) return;
    io.disconnect();
    document.querySelectorAll('.armed').forEach(el => el.classList.remove('armed'));
  }, 2500);
}

/* ---------- floating petals in page headers (decoration only) ---------- */
if (canAnimate) {
  const cols = ['#f7b6cc', '#f4c6dc', '#e2c1f3', '#ffd3e0', '#f9a9c4'];
  document.querySelectorAll('.hero').forEach(h => {
    const d = document.createElement('div');
    d.className = 'drift';
    d.setAttribute('aria-hidden', 'true');
    d.innerHTML = [...Array(12)].map((_, i) =>
      `<i style="left:${(i * 8.3 + Math.random() * 6).toFixed(1)}%;--s:${8 + Math.random() * 10 | 0}px;--c:${cols[i % 5]};--t:${(10 + Math.random() * 8).toFixed(1)}s;--dl:-${(Math.random() * 16).toFixed(1)}s"></i>`).join('');
    h.prepend(d);
  });
}

/* ---------- mobile menu ---------- */
const hdr = document.querySelector('header'), menuBtn = hdr.querySelector('.menu');
const setMenu = on => { hdr.classList.toggle('open', on); menuBtn.setAttribute('aria-expanded', on); };
menuBtn.addEventListener('click', () => setMenu(menuBtn.getAttribute('aria-expanded') !== 'true'));
hdr.querySelectorAll('nav a').forEach(a => a.addEventListener('click', () => setMenu(false)));
addEventListener('keydown', e => { if (e.key === 'Escape' && hdr.classList.contains('open')) { setMenu(false); menuBtn.focus(); } });
matchMedia('(min-width:900px)').addEventListener('change', e => e.matches && setMenu(false));

/* ---------- current nav link ---------- */
const here = location.pathname.split('/').pop() || 'index.html';
document.querySelectorAll('header nav a, footer .links a').forEach(a => {
  if (a.getAttribute('href') === here) a.setAttribute('aria-current', 'page');
});

/* ---------- toast for demo messages ---------- */
const toast = document.getElementById('toast');
let toastTimer;
const say = msg => {
  toast.textContent = msg;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 3500);
};

/* ---------- phone numbers: look tappable, but only say what would happen ---------- */
document.querySelectorAll('[data-call]').forEach(b =>
  b.addEventListener('click', () => say('Demo: on your site this would call you')));

/* ---------- bouquets page: filter by occasion + sort by price ---------- */
const list = document.getElementById('list');
if (list) {
  const chips = [...document.querySelectorAll('#chips .chip')];
  const cards = [...list.querySelectorAll('.card')];          // original (featured) order
  const keys = chips.map(c => c.dataset.k);
  const sort = document.getElementById('sort'), count = document.getElementById('count'), empty = document.getElementById('empty');
  const fromHash = () => { const h = location.hash.slice(1); return keys.includes(h) ? h : null; };
  let cur = fromHash() || 'all';

  const render = () => {
    const order = sort.value === 'low' ? [...cards].sort((a, b) => a.dataset.p - b.dataset.p)
                : sort.value === 'high' ? [...cards].sort((a, b) => b.dataset.p - a.dataset.p)
                : cards;
    let shown = 0;
    order.forEach(c => {
      const ok = cur === 'all' || c.dataset.o.split(' ').includes(cur);
      c.hidden = !ok;
      shown += ok;
      list.appendChild(c);
    });
    chips.forEach(c => c.setAttribute('aria-pressed', c.dataset.k === cur));
    count.textContent = `${shown} bouquet${shown === 1 ? '' : 's'}`;
    empty.hidden = shown > 0;
  };

  chips.forEach(c => c.addEventListener('click', () => {
    cur = c.dataset.k;
    history.replaceState(null, '', cur === 'all' ? location.pathname : '#' + cur);
    render();
  }));
  sort.addEventListener('change', render);
  // a link such as bouquets.html#love picks that occasion; #shop just scrolls
  addEventListener('hashchange', () => { const k = fromHash(); if (k) { cur = k; render(); } });
  render();
}

/* ---------- contact form: clear errors, then a demo-only confirmation ---------- */
const form = document.getElementById('enquiry');
if (form) {
  const alertBox = document.getElementById('form-alert'), thanks = document.getElementById('thanks');
  const rules = {
    name:    v => v ? '' : 'Please enter your name.',
    email:   v => !v ? 'Please enter your email address.'
               : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? '' : 'Please enter an email address like name@example.com.',
    message: v => v ? '' : 'Please tell us a little about what you need.',
  };
  const check = id => {
    const input = document.getElementById(id), err = document.getElementById(id + '-err');
    const msg = rules[id](input.value.trim());
    err.textContent = msg;
    err.hidden = !msg;
    input.setAttribute('aria-invalid', msg ? 'true' : 'false');
    return msg;
  };
  // once a field has shown an error, re-check it as the visitor types
  Object.keys(rules).forEach(id => document.getElementById(id).addEventListener('input', () => {
    if (document.getElementById(id).getAttribute('aria-invalid') === 'true') check(id);
  }));

  form.addEventListener('submit', e => {
    e.preventDefault();
    thanks.classList.remove('show');
    const bad = Object.keys(rules).filter(check);
    if (bad.length) {
      alertBox.textContent = bad.length === 1 ? 'Please fix the highlighted field below.' : `Please fix the ${bad.length} highlighted fields below.`;
      alertBox.hidden = false;
      document.getElementById(bad[0]).focus();
      return;
    }
    alertBox.hidden = true;
    form.reset();
    Object.keys(rules).forEach(id => document.getElementById(id).removeAttribute('aria-invalid'));
    thanks.innerHTML = '<strong>Demo: nothing was sent.</strong> On a real studio site, your enquiry would go to the florist here.';
    thanks.classList.add('show');
  });
}
}
