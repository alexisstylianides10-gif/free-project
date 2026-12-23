/* Torque Yard: shared script for every page */
{
  /* ---------- data ---------- */
  const ICON = {
    brakes:'<circle cx="24" cy="24" r="17" fill="none" stroke="currentColor" stroke-width="4"/><circle cx="24" cy="24" r="5" fill="currentColor"/><path d="M10 12a19 19 0 0 1 12-6" stroke="currentColor" stroke-width="7" fill="none"/>',
    engine:'<path d="M6 20h6v-6h14l4 4h6v-4h6v22h-6v-4h-6l-4 4H12v-6H6z" fill="currentColor"/>',
    oil:'<path d="M24 5c-7 11-12 17-12 24a12 12 0 0 0 24 0c0-7-5-13-12-24z" fill="currentColor"/>',
    cooling:'<path d="M24 4v40M8 14l32 20M8 34l32-20" stroke="currentColor" stroke-width="4"/><circle cx="24" cy="24" r="6" fill="currentColor"/>',
    electrical:'<path d="M27 3L9 27h13l-3 18 20-26H26z" fill="currentColor"/>',
    suspension:'<path d="M24 4v6M16 10h16M18 14l12 4-12 4 12 4-12 4 12 4M16 38h16M24 38v6" stroke="currentColor" stroke-width="4" fill="none"/>',
    transmission:'<path d="M10 8v32M24 8v32M38 8v16M10 24h28" stroke="currentColor" stroke-width="5" fill="none"/><circle cx="10" cy="8" r="4" fill="currentColor"/><circle cx="24" cy="8" r="4" fill="currentColor"/><circle cx="38" cy="8" r="4" fill="currentColor"/>',
    tires:'<circle cx="24" cy="24" r="19" fill="none" stroke="currentColor" stroke-width="7" stroke-dasharray="6 3"/><circle cx="24" cy="24" r="6" fill="currentColor"/>',
    exhaust:'<path d="M4 30h24a6 6 0 0 0 0-12H16" stroke="currentColor" stroke-width="5" fill="none"/><path d="M34 14c4 0 4-6 8-6M36 24c4 0 4-6 8-6M34 34c4 0 4-6 8-6" stroke="currentColor" stroke-width="3" fill="none"/>',
    ac:'<path d="M24 4v40M7 14l34 20M7 34l34-20M18 6l6 5 6-5M18 42l6-5 6 5" stroke="currentColor" stroke-width="3.5" fill="none"/>'
  };
  const SERVICES = [
    {id:'diagnostics',icon:'engine',name:'Engine diagnostics',price:'$89',time:'1 hr',text:'Full code scan, live sensor data and a road test. You get a plain-English report and a quote before we touch a bolt.'},
    {id:'brakes',icon:'brakes',name:'Brake service',price:'$149',time:'2 hrs',text:'Pads, discs, calipers and fluid. We measure everything and only swap what is actually worn.'},
    {id:'oil',icon:'oil',name:'Oil and filter',price:'$59',time:'45 min',text:'Correct-spec oil, new filter, and a 20-point check of fluids, belts and lights while it drains.'},
    {id:'cooling',icon:'cooling',name:'Cooling system',price:'$129',time:'2 to 4 hrs',text:'Pressure test, thermostat, radiator, hoses and water pump. Stops a hot engine turning into a dead one.'},
    {id:'electrical',icon:'electrical',name:'Battery and electrical',price:'$79',time:'1 hr',text:'Battery load test, alternator output, starter draw and the wiring gremlins nobody else will chase.'},
    {id:'suspension',icon:'suspension',name:'Suspension and steering',price:'$119',time:'2 to 3 hrs',text:'Shocks, struts, bushings, ball joints and tie rods, checked on the lift with the wheels loaded.'},
    {id:'transmission',icon:'transmission',name:'Clutch and transmission',price:'$139',time:'Half day',text:'Fluid service, clutch inspection, slip and shift diagnosis for manuals and automatics.'},
    {id:'tires',icon:'tires',name:'Tires and alignment',price:'$99',time:'1.5 hrs',text:'Fitting, balancing and a four-wheel laser alignment so the car tracks straight and tires last.'},
    {id:'exhaust',icon:'exhaust',name:'Exhaust and emissions',price:'$95',time:'1 to 2 hrs',text:'Leaks, hangers, catalytic converters and O2 sensors. We prep you to pass inspection first time.'},
    {id:'ac',icon:'ac',name:'A/C recharge',price:'$109',time:'1 hr',text:'Leak test, vacuum, recharge to spec and a vent temperature check. Cold air back by lunchtime.'}
  ];
  const SYMPTOMS = [
    {area:'Brakes',s:'Squealing or grinding when I brake',svc:'brakes',u:3,why:'Grinding usually means the pads are down to metal and are chewing into the discs.',check:['Pad thickness','Disc scoring and run-out','Caliper slide pins']},
    {area:'Brakes',s:'Pedal feels soft or sinks to the floor',svc:'brakes',u:3,why:'Air or moisture in the fluid, or a leak, means the brakes can fail when you need them most.',check:['Fluid level and moisture content','Lines and hoses for leaks','Master cylinder']},
    {area:'Brakes',s:'Steering wheel shakes when stopping',svc:'brakes',u:2,why:'Warped or unevenly worn discs make the wheel judder under braking.',check:['Disc run-out','Hub face condition','Wheel bolt torque']},
    {area:'Engine',s:'Check engine light is on',svc:'diagnostics',u:2,why:'The light covers hundreds of faults, from a loose fuel cap to a misfire. A scan tells us which one.',check:['Stored and pending codes','Live sensor data','Road test to confirm']},
    {area:'Engine',s:'Engine shakes or misfires at idle',svc:'diagnostics',u:2,why:'Worn plugs, a failing coil or a vacuum leak can make the engine stumble and waste fuel.',check:['Misfire counters per cylinder','Spark plugs and coils','Vacuum and intake leaks']},
    {area:'Engine',s:'Temperature gauge climbing into the red',svc:'cooling',u:3,why:'Overheating can warp the head in minutes. Pull over, let it cool, and tow it in if it keeps happening.',check:['Coolant level and pressure test','Thermostat and fans','Water pump and radiator']},
    {area:'Engine',s:'Oil light flickers or oil change is overdue',svc:'oil',u:2,why:'Low or old oil wears the engine fast. Cheapest fix on the list, most expensive one to skip.',check:['Oil level and condition','Leaks around the sump and seals','Filter and service reset']},
    {area:'Electrical',s:'Car clicks but will not start',svc:'electrical',u:2,why:'A single click is usually a flat battery or a tired starter motor.',check:['Battery load test','Terminals and earth straps','Starter current draw']},
    {area:'Electrical',s:'Battery keeps going flat overnight',svc:'electrical',u:1,why:'Something is drawing power with the key out, or the alternator is not charging.',check:['Parasitic draw test','Alternator output','Battery health']},
    {area:'Ride',s:'Clunk over bumps',svc:'suspension',u:2,why:'A knock over bumps points to worn bushings, drop links or a tired strut mount.',check:['Drop links and bushings','Strut mounts','Ball joints']},
    {area:'Ride',s:'Car pulls to one side',svc:'tires',u:1,why:'Alignment knocked out by a pothole, or uneven tire pressure, makes the car drift.',check:['Tire pressures and wear','Four-wheel alignment','Steering rack and tie rods']},
    {area:'Ride',s:'Gears slip or the clutch smells burnt',svc:'transmission',u:2,why:'A slipping clutch or low transmission fluid gets worse fast and costs more the longer it runs.',check:['Clutch bite point and wear','Transmission fluid level and colour','Mounts and linkage']},
    {area:'Ride',s:'Vibration at highway speed',svc:'tires',u:1,why:'A wheel out of balance or a damaged tire sets up a shake around 60 to 70 mph.',check:['Wheel balance','Tire bulges and wear','Wheel bearing play']},
    {area:'Noise & smell',s:'Loud rumble from under the car',svc:'exhaust',u:2,why:'A blown exhaust is noisy and can let fumes into the cabin.',check:['Pipe and joint leaks','Hangers and heat shields','Catalytic converter']},
    {area:'Noise & smell',s:'Sweet smell or steam from the hood',svc:'cooling',u:3,why:'That syrupy smell is coolant escaping. Stop driving before the engine overheats.',check:['Hoses and clamps','Radiator and heater core','Head gasket test']},
    {area:'Noise & smell',s:'A/C blows warm air',svc:'ac',u:1,why:'Usually low refrigerant from a small leak, sometimes a compressor clutch.',check:['Refrigerant pressure','UV leak test','Compressor and fan']}
  ];
  const URG = {1:'Book when it suits',2:'Book this week',3:'Stop driving soon'};
  const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const svg = k => `<svg viewBox="0 0 48 48" aria-hidden="true">${ICON[k]}</svg>`;
  const byId = Object.fromEntries(SERVICES.map(s => [s.id, s]));
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- mobile menu ---------- */
  const menu = document.querySelector('.menu'), nav = document.getElementById('mainnav');
  if (menu && nav) {
    const setOpen = open => { nav.classList.toggle('open', open); menu.setAttribute('aria-expanded', open); menu.textContent = open ? 'Close' : 'Menu'; };
    menu.addEventListener('click', () => setOpen(!nav.classList.contains('open')));
    nav.addEventListener('click', e => { if (e.target.closest('a')) setOpen(false); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && nav.classList.contains('open')) { setOpen(false); menu.focus(); } });
    matchMedia('(min-width: 880px)').addEventListener('change', e => { if (e.matches) setOpen(false); });
  }

  /* ---------- rev gauge ---------- */
  const g = document.getElementById('gauge');
  if (g) {
    const NS = 'http://www.w3.org/2000/svg', C = 200, MAX = 8, RED = 6.5;
    const ang = v => -135 + v / MAX * 270;
    const pt = (a, r) => [C + r * Math.sin(a * Math.PI / 180), C - r * Math.cos(a * Math.PI / 180)];
    const arc = (v0, v1, r) => {
      const [x0, y0] = pt(ang(v0), r), [x1, y1] = pt(ang(v1), r);
      return `M${x0} ${y0}A${r} ${r} 0 ${ang(v1) - ang(v0) > 180 ? 1 : 0} 1 ${x1} ${y1}`;
    };
    let ticks = '';
    for (let v = 0; v <= MAX; v += .25) {
      const major = v % 1 === 0, half = v % .5 === 0;
      const [x0, y0] = pt(ang(v), 168), [x1, y1] = pt(ang(v), major ? 138 : half ? 150 : 156);
      ticks += `<line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}" stroke="${v >= RED ? '#ff4b2b' : '#f2f0ea'}" stroke-width="${major ? 6 : 3}"/>`;
      if (major) {
        const [tx, ty] = pt(ang(v), 112);
        ticks += `<text x="${tx}" y="${ty + 12}" text-anchor="middle" font-family="Big Shoulders Display,Impact,sans-serif" font-weight="900" font-size="34" fill="${v >= 7 ? '#ff4b2b' : '#f2f0ea'}">${v}</text>`;
      }
    }
    g.querySelector('svg').innerHTML = `
      <circle cx="200" cy="200" r="196" fill="#111214"/>
      <circle cx="200" cy="200" r="186" fill="none" stroke="#ffc400" stroke-width="6"/>
      <path d="${arc(RED, MAX, 172)}" fill="none" stroke="#ff4b2b" stroke-width="16"/>
      <path id="sweep" d="${arc(0, MAX, 180)}" fill="none" stroke="#ffc400" stroke-width="6" pathLength="100" stroke-dasharray="0 100"/>
      ${ticks}
      <text x="200" y="128" text-anchor="middle" font-family="Barlow,Arial,sans-serif" font-weight="700" font-size="15" fill="#a9a69e" letter-spacing="2">X1000 RPM</text>
      <g id="needle"><path d="M194 214L198 52h4l4 162z" fill="#ffc400"/><circle cx="200" cy="200" r="22" fill="#25272a" stroke="#ffc400" stroke-width="5"/></g>`;
    const needle = g.querySelector('#needle'), sweep = g.querySelector('#sweep'), out = g.querySelector('.rpm b');
    const set = v => {
      needle.style.transform = `rotate(${ang(v)}deg)`;
      sweep.setAttribute('stroke-dasharray', `${v / MAX * 100} 100`);
      sweep.setAttribute('stroke', v >= RED ? '#ff4b2b' : '#ffc400');
      out.textContent = Math.round(v * 1000 / 50) * 50;
    };
    const IDLE = .85;
    /* keyframes: [time ms, rpm] — blip to the redline, bounce off the limiter, drop to idle */
    const K = [[0,0],[950,7.6],[1100,7.1],[1250,7.55],[1400,7.2],[2300,IDLE+.4],[2600,IDLE-.08],[2850,IDLE]];
    const ease = t => 1 - (1 - t) ** 3;
    let raf = 0;
    const rev = () => {
      cancelAnimationFrame(raf);
      if (reduce) return set(IDLE);
      const t0 = performance.now(), end = K[K.length - 1][0];
      const tick = now => {
        const t = Math.min(now - t0, end);
        let i = 1; while (K[i][0] < t) i++;
        const [ta, va] = K[i - 1], [tb, vb] = K[i];
        set(va + (vb - va) * ease((t - ta) / (tb - ta || 1)));
        if (t < end) raf = requestAnimationFrame(tick);
        else idle();
      };
      raf = requestAnimationFrame(tick);
    };
    /* gentle idle flutter afterwards */
    const idle = () => {
      const t0 = performance.now();
      const f = now => { set(IDLE + Math.sin((now - t0) / 260) * .025 + Math.sin((now - t0) / 97) * .012); raf = requestAnimationFrame(f); };
      raf = requestAnimationFrame(f);
    };
    set(0);
    document.fonts?.ready.then(rev) ?? rev();
    document.getElementById('rev')?.addEventListener('click', rev);
  }

  /* ---------- services list ---------- */
  const list = document.getElementById('services');
  if (list) {
    const only = list.dataset.only?.split(',');
    list.innerHTML = SERVICES.filter(s => !only || only.includes(s.id)).map(s => `
      <article class="svc" id="${s.id}">
        ${svg(s.icon)}
        <h3>${esc(s.name)}</h3>
        <p>${esc(s.text)}</p>
        <div class="meta"><span class="p">From ${s.price}</span><span class="t">${s.time}</span></div>
      </article>`).join('');
  }

  /* ---------- problem checker ---------- */
  const chk = document.getElementById('checker');
  if (chk) {
    const areas = ['All', ...new Set(SYMPTOMS.map(x => x.area))];
    const aBox = chk.querySelector('.areas'), sBox = chk.querySelector('.sym'), res = chk.querySelector('.result');
    let area = 'All', pick = -1;
    try { const sv = sessionStorage.getItem('ty-pick'); pick = sv === null ? -1 : +sv; if (!(pick >= 0 && pick < SYMPTOMS.length)) pick = -1; } catch { pick = -1; }
    const draw = () => {
      aBox.innerHTML = areas.map(a => `<button type="button" aria-pressed="${a === area}" data-a="${esc(a)}">${esc(a)}</button>`).join('');
      sBox.innerHTML = SYMPTOMS.map((x, i) => (area === 'All' || x.area === area) ?
        `<button type="button" aria-pressed="${i === pick}" data-i="${i}"><span>${esc(x.s)}</span><span aria-hidden="true">→</span></button>` : '').join('');
      if (pick < 0) { res.innerHTML = '<p class="empty">Pick the thing your car is doing. We will show you the service that fixes it, what we check and how soon you should come in.</p>'; return; }
      const x = SYMPTOMS[pick], s = byId[x.svc];
      res.innerHTML = `
        <div class="kicker">You said: ${esc(x.s)}</div>
        <h2>${esc(s.name)}</h2>
        <div class="meter" aria-hidden="true">${[1,2,3].map(n => `<i style="background:${n <= x.u ? (x.u === 3 ? 'var(--red)' : 'var(--yel)') : ''}"></i>`).join('')}</div>
        <span class="urg u${x.u}">${URG[x.u]}</span>
        <p>${esc(x.why)}</p>
        <h3>What we check</h3>
        <ul>${x.check.map(c => `<li>${esc(c)}</li>`).join('')}</ul>
        <div class="meta" style="margin-bottom:20px"><span class="p">From ${s.price}</span><span class="t">${s.time}</span></div>
        <div class="row"><a class="btn" href="contact.html?service=${s.id}">Book this</a><a class="btn ghost" href="services.html#${s.id}">See the service</a></div>`;
    };
    aBox.addEventListener('click', e => { const b = e.target.closest('button'); if (b) { area = b.dataset.a; draw(); } });
    sBox.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      pick = +b.dataset.i; try { sessionStorage.setItem('ty-pick', pick); } catch {}
      draw();
      if (innerWidth < 860) res.scrollIntoView({behavior: reduce ? 'auto' : 'smooth', block: 'start'});
    });
    draw();
  }

  /* ---------- contact form ---------- */
  const form = document.getElementById('book');
  if (form) {
    const sel = form.querySelector('#service');
    sel.innerHTML = '<option value="">Not sure yet</option>' + SERVICES.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('');
    const want = new URLSearchParams(location.search).get('service');
    if (want && byId[want]) sel.value = want;
    form.addEventListener('submit', e => {
      e.preventDefault();
      const name = form.querySelector('#name').value.trim() || 'there';
      const done = document.getElementById('done');
      done.hidden = false;
      done.textContent = `Thanks, ${name}. This is a demo site, so nothing was sent and nobody will call. On a real garage site, this is where your booking would go through.`;
      form.reset();
      done.focus();
    });
  }
}
