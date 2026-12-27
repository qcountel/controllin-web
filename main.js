(() => {
  'use strict';
  const root = document.documentElement;
  const buttons = document.querySelectorAll('[data-set-lang]');
  const setLang = (l) => {
    root.setAttribute('data-lang', l);
    root.setAttribute('lang', l);
    buttons.forEach((b) => b.classList.toggle('active', b.dataset.setLang === l));
    try { localStorage.setItem('controllin.lang', l); } catch (e) { /* private mode */ }
  };
  buttons.forEach((b) => b.addEventListener('click', () => setLang(b.dataset.setLang)));
  setLang(root.getAttribute('data-lang') === 'en' ? 'en' : 'ru');
  const y = document.getElementById('year');
  if (y) y.textContent = String(new Date().getFullYear());

  const links = document.querySelectorAll('.nav a');
  const phone = window.matchMedia('(max-width: 760px), (pointer: coarse) and (max-height: 550px), (pointer: coarse) and (max-width: 960px)');
  const preview = document.getElementById('menu-preview');
  const menuLink = document.querySelector('.nav a[href="#menu-preview"]');
  const nav = menuLink.parentNode;
  const hero = preview.parentNode;
  let loaded = false;
  function syncPreview() {
    if (phone.matches) {
      preview.classList.remove('expanded');
      preview.remove();
      menuLink.remove();
      if (location.hash === '#menu-preview') history.replaceState(null, '', '#top');
      return;
    }
    if (!preview.isConnected) {
      hero.append(preview);
      nav.prepend(menuLink);
    }
    if (loaded) return;
    loaded = true;
    for (const src of ['menu-preview-data.js?v=8', 'menu-preview.js?v=10']) {
      const script = document.createElement('script');
      script.async = false;
      script.src = src;
      document.head.append(script);
    }
  }
  const updateNav = () => {
    syncPreview();

    const section = document.querySelector('main :target')?.closest('.section');
    const id = section?.id === 'inside' ? 'features' : section?.id;
    links.forEach((link) => {
      if (id && link.hash === '#' + id) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
  };
  window.addEventListener('hashchange', updateNav);
  phone.addEventListener('change', updateNav);
  updateNav();

  const snowBtn = document.querySelector('[data-toggle-snow]');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let storedSnow = null;
  try { storedSnow = localStorage.getItem('controllin.snow'); } catch (e) {}
  let snowOn = storedSnow ? storedSnow === 'on' : false;

  const canvas = document.createElement('canvas');
  canvas.className = 'snow-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');

  let w = 0, h = 0, dpr = 1, flakes = [], raf = 0, last = 0;

  const spawn = (randomY) => {
    const depth = Math.random();
    return {
      x: Math.random() * w,
      y: randomY ? Math.random() * h : -10 - Math.random() * 40,
      r: 0.9 + depth * 2.1,
      vy: 16 + depth * 36,
      vx: -6 + Math.random() * 14,
      phase: Math.random() * Math.PI * 2,
      sway: 6 + depth * 14,
      alpha: 0.14 + depth * 0.42,
    };
  };

  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const target = Math.max(22, Math.min(68, Math.round((w * h) / 28000)));
    while (flakes.length < target) flakes.push(spawn(true));
    if (flakes.length > target) flakes.length = target;
  };

  const tick = (now) => {
    if (!snowOn || document.hidden) { raf = 0; return; }
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
    last = now;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i];
      f.y += f.vy * dt;
      f.x += (f.vx + Math.sin(now * 0.0008 + f.phase) * f.sway) * dt;
      if (f.y > h + 10) {
        flakes[i] = spawn(false);
        continue;
      }
      if (f.x < -10) f.x = w + 10;
      else if (f.x > w + 10) f.x = -10;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(220,238,255,${f.alpha.toFixed(3)})`;
      ctx.fill();
    }
    raf = requestAnimationFrame(tick);
  };

  const syncSnow = () => {
    canvas.hidden = !snowOn;
    if (snowBtn) {
      snowBtn.classList.toggle('active', snowOn);
      snowBtn.setAttribute('aria-pressed', String(snowOn));
    }
    if (snowOn && !document.hidden) {
      if (!w) resize();
      last = 0;
      if (!raf) raf = requestAnimationFrame(tick);
    } else if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  };

  if (snowBtn) {
    snowBtn.addEventListener('click', () => {
      snowOn = !snowOn;
      try { localStorage.setItem('controllin.snow', snowOn ? 'on' : 'off'); } catch (e) {}
      syncSnow();
    });
  }
  window.addEventListener('resize', () => { if (snowOn) resize(); });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && snowOn && !raf) { last = 0; raf = requestAnimationFrame(tick); }
  });
  syncSnow();
})();

(() => {
  const filters = [...document.querySelectorAll('.feature-filter button')];
  const choose = active => {
    for (const filter of filters) {
      filter.setAttribute('aria-pressed', String(active === filter));
      document.getElementById(filter.getAttribute('aria-controls')).hidden = active !== filter;
    }
  };
  for (const filter of filters) filter.addEventListener('click', () => {
    if (location.hash === '#music') history.replaceState(null, '', '#features');
    choose(filter);
  });
  function syncFeatures() {
    if (location.hash === '#music') {
      choose(filters.find(button => button.getAttribute('aria-controls') === 'show-4'));
      document.getElementById('music').scrollIntoView({block:'center'});
    }
  }
  choose(filters[0]);
  window.addEventListener('hashchange', syncFeatures);
  syncFeatures();
})();
