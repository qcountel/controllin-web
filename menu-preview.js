(() => {
  'use strict';

  const root = document.querySelector('[data-menu-preview]');
  const data = window.ControllinMenuPreview;
  if (!root || !data) return;

  const { categories, themes, settings, skinNames, native, previews, featured } = data;
  const modules = data.modules.map(([id, name, category, access], index) => ({
    id, name: id === 'menu_settings' ? 'Menu Settings' : name, category, access, index,
  }));
  const catalog = new Map(Array.from(document.querySelectorAll('#modules .mods li'), row => [
    row.querySelector('b').textContent, ['ru', 'en'].map(lang => row.querySelector('[lang="' + lang + '"]').textContent),
  ]));
  catalog.set('No Cam Reset', ['Сервер больше не разворачивает камеру.', 'Keeps your camera rotation during server corrections.']);
  catalog.set('Ping Fix', ['Настройки очереди отправки и диагностики пинга.', 'Send queue settings and ping diagnostics.']);
  catalog.set('GUI Scaler', ['Настройка масштаба интерфейса Minecraft.', 'Adjusts the Minecraft GUI scale.']);
  catalog.set('Shaders', ['Встроенные шейдеры с пресетами качества.', 'Built-in shaders with quality presets.']);

  const search = root.querySelector('.mp-search');
  const categoryNav = root.querySelector('.mp-categories');
  const list = root.querySelector('.mp-list');
  const listContent = root.querySelector('.mp-list-content');
  const detail = root.querySelector('.mp-detail');
  const status = root.querySelector('.mp-status');
  const hudButton = root.querySelector('[data-preview-page="hud"]');
  const proPill = root.querySelector('[data-preview-pro]');
  const visibilityButton = root.querySelector('.mp-visibility');
  const layout = root.querySelector('.mp-layout');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const easing = 'cubic-bezier(.215,.61,.355,1)';
  const animatedArt = new Set();
  const clipUrls = new Map();
  let motionBuffer = null;
  let motionLoading = false;
  const storageKey = 'controllin.menu-preview.dusk116';
  const defaultHud = {
    fps_counter: [14, 14], ping_counter: [84, 14], cps_counter: [14, 30], keystrokes: [19, 78],
    gamepad_viewer: [80, 77], gamepad_battery: [85, 30], module_list: [85, 50],
    java_debug: [26, 50], tab_list: [50, 22], controllin_tag: [51, 38], music_player: [18, 86],
  };
  const tr = text => text.split('|').at(-1);
  const description = (module, lang = 'en') => (lang === 'ru' && catalog.get(module.name)?.[0]) || native[module.id][0];
  const make = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  const button = (text, className, onClick) => {
    const node = make('button', className, text);
    node.type = 'button';
    node.addEventListener('click', onClick);
    return node;
  };
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const validKey = value => typeof value === 'string' && value.length <= 25;

  function cleanState(raw = {}) {
    const result = { version: 1, enabled: {}, values: {}, binds: {}, hud: {} };
    for (const { id, access } of modules) {
      if (access !== 'settings' && access !== 'soon') {
        result.enabled[id] = typeof raw.enabled?.[id] === 'boolean' ? raw.enabled[id] : false;
        if (validKey(raw.binds?.[id])) result.binds[id] = raw.binds[id];
      }
      result.values[id] = {};
      for (const field of settings[id] || []) {
        const value = raw.values?.[id]?.[field.id];
        if (field.type === 'checkbox' && typeof value === 'boolean') result.values[id][field.id] = value;
        if (field.type === 'range' && Number.isFinite(value)) result.values[id][field.id] = clamp(value, field.min, field.max);
        if (field.type === 'select' && Number.isInteger(value) && value >= 0 && value < field.options.length) result.values[id][field.id] = value;
        if (field.type === 'color' && typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)) result.values[id][field.id] = value;
        if (field.type === 'key' && validKey(value)) result.values[id][field.id] = value;
      }
      const position = raw.hud?.[id];
      if (Object.hasOwn(defaultHud, id) && Array.isArray(position) && position.length === 2 && position.every(Number.isFinite)) {
        result.hud[id] = position.map(value => clamp(value, 8, 92));
      }
    }
    return result;
  }

  let state = cleanState({
    enabled: { fps_counter:true, hide_recipes:true, hitbox:true, fullbright:true, music_player:true },
    values: { gamepad_viewer: { skin:2, size:1.65, corner:0 } }
  });
  let profiles = new Map();
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey));
    if (stored?.version === 1) state = cleanState(stored);
    const saved = JSON.parse(localStorage.getItem(storageKey + '.profiles'));
    if (Array.isArray(saved)) profiles = new Map(saved.filter(entry =>
      Array.isArray(entry) && typeof entry[0] === 'string' && entry[1]?.version === 1)
      .map(([name, config]) => [name, cleanState(config)]));
  } catch {}
  let category = 'All';
  let selected = featured[0];
  let page = 'modules';
  let capture = null;
  let collapsed = layout.hidden;
  let showPro = true;
  let statusTimer;
  let sampleCanvas;
  let previewStarted = 0;
  let visibilityAnimation;
  const pressedKeys = new Set();

  function save() {
    try { localStorage.setItem(storageKey, JSON.stringify(state)); } catch {}
  }

  function announce(text) {
    clearTimeout(statusTimer);
    status.textContent = text;
    statusTimer = setTimeout(() => { status.textContent = ''; }, 2400);
  }

  function get(id, field) {
    return state.values[id][field] ?? settings[id]?.find(option => option.id === field)?.value;
  }

  function contrastInk(hex) {
    const n = Number.parseInt(hex.slice(1), 16);
    const toLin = c => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    const lum = 0.2126 * toLin((n >> 16) & 255) + 0.7152 * toLin((n >> 8) & 255) + 0.0722 * toLin(n & 255);
    return lum > 0.28 ? '#101012' : '#ffffff';
  }

  function setAppearance() {
    const style = ['modern', 'pixel', 'erase'][get('menu_settings', 'style')];
    const palette = Object.entries(themes)[get('menu_settings', 'theme')];
    const accent = style === 'erase' ? get('menu_settings', 'eraseAccent') : palette[1];
    const backgrounds = ['#100b0d', '#0a0d13', '#090f0c', '#0d0a14', '#110d08', '#0e0f11', '#120b0f'];
    const surface = style === 'erase' ? get('menu_settings', 'eraseBackground') : backgrounds[get('menu_settings', 'theme')];
    const position = get('menu_settings', 'position');
    root.dataset.style = style;
    root.dataset.layout = get('menu_settings', 'layout') ? 'grid' : 'list';
    root.dataset.position = ['center', 'center', 'left', 'right', 'left', 'right', 'left', 'center', 'right'][position];
    root.style.setProperty('--mp-accent', accent);
    root.style.setProperty('--mp-on-accent', contrastInk(accent));
    root.style.setProperty('--mp-base', surface);
    root.style.setProperty('--mp-scale', get('menu_settings', 'scale'));
    root.style.setProperty('--mp-width', get('menu_settings', 'width'));
    root.style.setProperty('--mp-opacity', get('menu_settings', 'background'));
    root.style.setProperty('--mp-height', get('menu_settings', 'height'));
    root.style.setProperty('--mp-rail', get('menu_settings', 'rail') + 'px');
    root.style.setProperty('--mp-panel', get('menu_settings', 'detail') + 'px');
    root.style.setProperty('--mp-row', get('menu_settings', 'row') + 'px');
    root.style.setProperty('--mp-corner', get('menu_settings', 'radius') + 'px');
    root.style.setProperty('--mp-border', get('menu_settings', 'border') + 'px');
    root.style.setProperty('--mp-scrim', get('menu_settings', 'scrim'));
  }

  function visibleModules() {
    const query = search.value.trim().toLowerCase();
    const matches = modules.filter(module => query
      ? [module.name, module.id, description(module, 'ru'), description(module)].some(text => text.toLowerCase().includes(query))
      : category === 'Social' ? module.id === 'social' : category === 'All' || module.category === category);
    if (category !== 'All' || query) return matches;
    const rank = module => {
      const index = featured.indexOf(module.id);
      return index < 0 ? featured.length : index;
    };
    const classic = get('menu_settings', 'layout') === 0;
    const order = Object.keys(categories);
    return matches.sort((a, b) => classic ? order.indexOf(a.category) - order.indexOf(b.category) : rank(a) - rank(b));
  }

  function changePage(next, nextCategory = category) {
    const sections = Object.keys(categories);
    const previousIndex = sections.indexOf(page === 'configs' ? 'Configs' : category);
    const nextIndex = sections.indexOf(next === 'configs' ? 'Configs' : nextCategory);
    capture = null;
    if (collapsed) toggleVisibility();
    page = next;
    category = nextCategory;
    search.value = '';
    render();
    animateRows(next === 'modules' && previousIndex !== nextIndex ? Math.sign(nextIndex - previousIndex) : 0);
  }

  function sectionStep(delta) {
    const ids = Object.keys(categories);
    const index = ids.indexOf(page === 'configs' ? 'Configs' : category);
    const id = ids[(index + delta + ids.length) % ids.length];
    changePage(id === 'Configs' ? 'configs' : 'modules', id === 'Configs' ? category : id);
    categoryNav.querySelector('[data-category="' + id + '"]').focus({ preventScroll: true });
  }

  function toggleVisibility() {
    collapsed = !collapsed;
    visibilityAnimation?.cancel();
    layout.inert = collapsed;
    if (!collapsed) {
      layout.hidden = false;
      startPreview();
      if (activeOnScreen) onScreen();
    }
    if (reducedMotion.matches || root.dataset.style === 'pixel') {
      layout.hidden = collapsed;
    } else if (collapsed) {
      visibilityAnimation = layout.animate([
        { opacity: 1, scale: 1 },
        { opacity: 0, scale: .97 },
      ], { duration: 160, easing, fill: 'forwards' });
      visibilityAnimation.onfinish = () => {
        layout.hidden = true;
        visibilityAnimation.cancel();
      };
    } else {
      animateOpen();
      animateRows();
    }
    if (collapsed) visibilityButton.focus({ preventScroll: true });
    updateVisibility();
  }

  function animateOpen() {
    if (reducedMotion.matches || root.dataset.style === 'pixel') return;
    const erase = root.dataset.style === 'erase';
    visibilityAnimation = root.animate([
      { opacity: 0, scale: erase ? .97 : .95, translate: erase ? '0 10px' : '0 22px' },
      { opacity: 1, scale: 1, translate: '0 0' },
    ], { duration: 240, easing });
  }

  function animateRows(direction = 0) {
    if (reducedMotion.matches || root.dataset.style === 'pixel' || page !== 'modules') return;
    const grid = root.dataset.layout === 'grid';
    const rows = [...listContent.querySelectorAll('.mp-row')];
    const columns = grid ? getComputedStyle(rows[0]?.parentElement || listContent).gridTemplateColumns.split(' ').length : 1;
    const erase = root.dataset.style === 'erase';
    const x = direction * (erase ? 16 : 36);
    const y = x ? 0 : erase ? 8 : 14;
    rows.forEach((row, index) => row.animate([
      { opacity: 0, translate: x + 'px ' + y + 'px' },
      { opacity: 1, translate: '0 0' },
    ], { duration: 260, easing, fill: 'backwards', delay: Math.min(Math.floor(index / columns), grid ? 3 : 9) * 30 }));
  }

  function updateVisibility() {
    visibilityButton.setAttribute('aria-expanded', String(!collapsed));
    visibilityButton.textContent = collapsed ? '+' : '×';
    visibilityButton.title = tr(collapsed ? 'Открыть меню|Open menu' : 'Свернуть меню|Collapse menu');
    visibilityButton.setAttribute('aria-label', visibilityButton.title);
  }

  function categoryIcon(id) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '-10 -10 20 20');
    svg.setAttribute('aria-hidden', 'true');
    const icons = {
      All: 'M-8-6H8 M-8 0H8 M-8 6H2',
      Tweaks: 'M-8-4H.5 M5.5-4H8 M-8 4H-5.5 M-.5 4H8 M5.5-4a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0 M-.5 4a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
      Visual: 'M-7-7h5v5h-5z M2-7h5v5h-5z M-7 2h5v5h-5z M2 2h5v5h-5z',
      Gamepad: 'M-4-6H4A5 5 0 0 1 9-1V1A5 5 0 0 1 4 6H-4A5 5 0 0 1-9 1V-1A5 5 0 0 1-4-6Z M-6 0h4 M-4-2v4 M3 1h.5 M6-1h.5',
      Settings: 'M3 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M0-6v-2 M0 6v2 M-6 0h-2 M6 0h2 M-4-4l-1.5-1.5 M4-4l1.5-1.5 M-4 4l-1.5 1.5 M4 4l1.5 1.5',
      Social: 'M-3 0a4 4 0 1 0 0-8a4 4 0 1 0 0 8M-9 8v-2q6-9 12 0v2M6-5v7M3-2h6',
      Configs: 'M-8-5h5l2 2h9v9H-8Z',
    };
    const base = { HUD: 'All', Performance: 'Tweaks', Other: 'Visual' }[id] || id;
    const shape = document.createElementNS(svg.namespaceURI, 'path');
    shape.setAttribute('d', icons[base]);
    shape.setAttribute('fill', base === 'Visual' ? 'currentColor' : 'none');
    shape.setAttribute('stroke', 'currentColor');
    shape.setAttribute('stroke-width', '1.35');
    svg.append(shape);
    return svg;
  }

  function renderCategories() {
    categoryNav.replaceChildren();
    for (const [id, label] of Object.entries(categories)) {
      const current = page === 'configs' ? id === 'Configs' : page === 'modules' && id === category && !search.value.trim();
      const node = button(tr(label), 'mp-category', () => {
        changePage(id === 'Configs' ? 'configs' : 'modules', id === 'Configs' ? category : id);
        categoryNav.querySelector('[data-category="' + id + '"]').focus({ preventScroll: true });
      });
      node.dataset.category = id;
      node.title = id;
      node.setAttribute('aria-label', id);
      node.replaceChildren(categoryIcon(id), make('span', '', id));
      node.setAttribute('aria-pressed', String(current));
      categoryNav.append(node);
    }
  }

  function updatePressed(module) {
    const enabled = Boolean(state.enabled[module.id]);
    for (const node of root.querySelectorAll('[data-toggle-module="' + module.id + '"]')) {
      node.setAttribute('aria-checked', String(enabled));
      if (node.classList.contains('mp-action')) node.textContent = tr(enabled ? 'Включён|Enabled' : 'Выключен|Disabled');
    }
  }

  function toggleModule(module) {
    if (module.access === 'soon' || module.access === 'settings') return;
    if (module.access === 'pro' && !showPro) { openPro(); return; }
    state.enabled[module.id] = !state.enabled[module.id];
    save();
    updatePressed(module);
    announce(module.name + ' · ' + tr(state.enabled[module.id] ? 'включён|enabled' : 'выключен|disabled'));
    if (page === 'hud') renderDetail();
    if (page === 'modules' && (module.id === selected || selected === 'module_list')) refreshSample();
    const art = listContent.querySelector('[data-art="' + module.id + '"]');
    if (art) setAtlasFrame(art, module);
    if (module.id === selected) startPreview();
  }

  function moduleSwitch(module, inDetail = false) {
    const node = button('', inDetail ? 'mp-action mp-detail-switch' : 'mp-switch', () => {
      if (!inDetail && page === 'modules' && selected !== module.id) {
        node.closest('.mp-row')?.querySelector('.mp-module')?.click();
      }
      toggleModule(module);
    });
    node.dataset.toggleModule = module.id;
    node.setAttribute('role', 'switch');
    node.setAttribute('aria-label', module.name);
    node.setAttribute('aria-checked', String(Boolean(state.enabled[module.id])));
    if (inDetail) node.className = 'mp-switch';
    return node;
  }

  function setAtlasFrame(art, module) {
    if (drawnIcons.has(module.id)) return;
    const base = native[module.id][1];
    if (base === null || base === undefined) return;
    const frame = base + Number(Boolean(state.enabled[module.id]));
    const { w, h, cols, tw, th, gx, gy } = previews.idle;
    const col = frame % cols;
    const row = Math.floor(frame / cols);
    if (module.id === 'fps_counter') {
      art.classList.add('fps-art');
      art.textContent = '– FPS';
      return;
    }
    const idleLayer = art.firstElementChild;
    if (idleLayer) {
      idleLayer.style.backgroundPosition = (col * (tw + gx) / (w - tw) * 100) + '% ' + (row * (th + gy) / (h - th) * 100) + '%';
    }
  }

  const drawnIcons = new Set(['low_hp', 'hide_recipes', 'hitbox', 'motion_blur', 'crosshair', 'fullbright', 'zoom', 'music_player', 'cps_counter', 'cps_limiter']);
  function paintIcon(art, id, now) {
    const canvas = art.firstElementChild;
    const enabled = !!state.enabled[id];
    const active = !reducedMotion.matches && id === selected;
    const time = active ? Math.max(0, now - previewStarted) / 1000 : 0;
    const accent = root.style.getPropertyValue('--mp-accent') || '#d65959';
    const end = {hide_recipes: .32, hitbox: .40}[id];
    const hpTime = lowHpStart == null || reducedMotion.matches ? 0 : (now - lowHpStart) / 1000;
    const moving = !reducedMotion.matches && ((id === 'low_hp' && hpTime > 0 && hpTime < 1.24) || (id === 'music_player' && enabled) || (id === 'zoom' && enabled) || (active && (end ? time < end : !['zoom','fullbright','low_hp'].includes(id))));
    const key = [active, enabled, accent, reducedMotion.matches].join();
    if (art.lastKey === key && !moving && !art.moving) return;
    if (art.enabled !== enabled) {
      art.from = art.light ?? Number(enabled);
      art.enabled = enabled;
      art.since = now;
    }
    art.lastKey = key;
    const fade = reducedMotion.matches ? 1 : Math.min(1, (now - art.since) / (id === 'zoom' ? 230 : 340));
    art.light = art.from + (Number(enabled) - art.from) * fade;
    art.moving = moving || (fade < 1 && (id === 'fullbright' || id === 'zoom'));
    const g = canvas.getContext('2d');
    g.setTransform(3, 0, 0, 3, 168, 66);
    g.clearRect(-56, -22, 112, 44);
    const ink = '#f1f0ea91';
    const gray = n => 'rgb(' + [n,n,n].join(',') + ')';
    const ease = t => 1 - (1 - clamp(t, 0, 1)) ** 3;
    function box(x,y,w,h,color,r=0,stroke=null) {
      g.beginPath();
      g.roundRect(x-w/2,y-h/2,w,h,r);
      if (color) { g.fillStyle=color; g.fill(); }
      if (stroke) { g.strokeStyle=stroke; g.lineWidth=1; g.stroke(); }
    }
    function line(x,y,a,b,w,color) {
      g.beginPath(); g.moveTo(x,y); g.lineTo(a,b);
      g.lineWidth=w; g.strokeStyle=color; g.stroke();
    }
    if (id === 'hide_recipes') {
      for (const y of [-6,6]) for (let x=-24;x<=24;x+=12) box(x,y,9,9,null,1,ink);
      const t = active ? ease(time/.32) : Number(enabled);
      line(-31,14,-31+62*t,14-28*t,2,accent);
    } else if (id === 'hitbox') {
      const face = (x,y) => [[x-14,y-18],[x+14,y-18],[x+14,y+18],[x-14,y+18]];
      const front = face(-3,2), back = face(3,-2);
      function edges(start,alpha,points,to) {
        const t = active ? clamp((time-start)/.27,0,1) : Number(enabled);
        const k = t*t*(3-2*t);
        g.globalAlpha = alpha*k/255;
        points.forEach(([x,y],i) => {
          const [a,b] = to ? to[i] : points[(i+1)%4];
          line(x,y,x+(a-x)*k,y+(b-y)*k,.95,accent);
        });
        g.globalAlpha=1;
      }
      edges(0,108,back);
      edges(.065,166,back,front);
      for (const [x,y,w,h,n] of [[0,-10.5,9,9,232],[0,-1,8,10,177],[-6,-.5,4,11,151],[6,-.5,4,11,136],[-2,9.5,4,11,156],[2,9.5,4,11,143]]) box(x,y,w,h,gray(n));
      for (const x of [-2,2]) box(x,-10,1.2,1.15,gray(79));
      edges(.13,231,front);
    } else if (id === 'crosshair') {
      const pulse = start => Math.sin(Math.PI*clamp((time%4.35-start)/1.65,0,1))**4;
      const w=2.4+.85*pulse(0), len=7+2.6*pulse(1.35), gap=4-1.7*pulse(2.7);
      for (const sign of [-1,1]) {
        const d=sign*(gap+len/2);
        box(d,0,len,w,'white'); box(0,d,w,len,'white');
      }
    } else if (id === 'motion_blur') {
      const pos = t => Math.sin(t*Math.PI)*29*ease(t/.24);
      for (let i=enabled && active ? 5 : 0;i>=0;i--) {
        g.globalAlpha=i ? (151-25*i)/255 : 1;
        box(pos(Math.max(0,time-i*.043)),0,15,20,'#e82e42',7);
      }
    } else if (id === 'music_player') {
      const phase=now/1000;
      [8,16,24,12,20,9,14].forEach((base,i)=>{
        const h=moving ? 15+6*Math.sin(phase*(2.1+i*.43)+i*2.37)+3*Math.sin(phase*(3.9-i*.24)+i*1.71) : base;
        box((i-3)*6,0,2.8,h,'#e82e42',1.4);
      });
    } else if (id === 'fullbright' || id === 'low_hp') {
      const hp = id === 'low_hp';
      g.save();
      if (hp) g.scale(96/62,38/34);
      const tone = (a,b) => gray(Math.round(a+(b-a)*(hp ? .1 : art.light)));
      box(0,0,62,34,tone(76,205),3);
      box(17,-9,6,6,tone(184,255));
      for (const [tops,color] of [[[6,2,5,2,0],tone(116,135)],[[12,10,13,10,8],tone(48,57)]]) {
        tops.forEach((top,i)=>box((i-2)*12.4,(top+17)/2,12.5,17-top,color));
      }
      g.restore();
      if (hp) {
        if (enabled && hpTime > .93) {
          g.save();
          g.shadowColor = 'rgba(232,46,66,' + .85*clamp((hpTime-.93)/.28,0,1) + ')';
          g.shadowBlur = 24;
          g.beginPath(); g.rect(-48,-19,96,38); g.clip();
          g.strokeStyle='#e82e42'; g.lineWidth=12; g.strokeRect(-54,-25,108,50);
          g.restore();
        }
        const rows=['011000110','122101221','123212321','122222221','012222210','001222100','000121000','000010000'];
        for(let i=0;i<5;i++){
          const t=clamp((hpTime-.18-(4-i)*.25)/.30,0,1);
          const fill=1-t*t*(3-2*t)*(i===0 ? 0 : i===1 ? .5 : 1);
          rows.forEach((row,y)=>Array.from(row).forEach((v,x)=>{
            if(v==='0') return;
            const brightness=v==='1' ? 127 : 40+(v==='3'?215:172)*clamp(fill*8-x+.5,0,1);
            box((i-2)*18+(x-4)*1.5,(y-3.5)*1.5,1.5,1.5,gray(brightness));
          }));
        }
      }
    } else if (id === 'zoom') {
      for (const x of [-1,1]) for (const y of [-1,1]) {
        line(20*x,17*y,12*x,17*y,1.4,ink); line(20*x,17*y,20*x,9*y,1.4,ink);
      }
      const k=.65+(reducedMotion.matches ? 0 : art.light*(1-Math.cos((now-art.since)*.0027))*.22);
      for (const [points,n] of [[[[0,-10],[9,-5],[0,0],[-9,-5]],225],[[[-9,-5],[0,0],[0,10],[-9,5]],105],[[[0,0],[9,-5],[9,5],[0,10]],157]]) {
        g.beginPath(); for (const [x,y] of points) g.lineTo(x*k,y*k);
        g.closePath(); g.fillStyle=gray(n); g.fill(); g.strokeStyle='#eee'; g.lineWidth=.75; g.stroke();
      }
    } else {
      const cy=id==='cps_limiter' ? -7 : 0;
      const click=(p,s)=>active ? Math.max(0,1-((time+s)%p)/p/.55)**2 : 0;
      box(-34,cy-7,8,10,'rgba(255,255,255,'+(.094+.686*click(.27,0))+')',3);
      box(-30,cy,19,29,null,7,'white');
      line(-39,cy-2,-21,cy-2,1,ink); line(-30,cy-14,-30,cy-2,1,ink); line(-14,cy-12,-14,cy+12,1,'#ffffff30');
      g.textAlign='center'; g.textBaseline='middle'; g.font='bold 10px Arial';
      for (const [label,x,p,s] of [['LB',2,.39,.16],['RB',27,.48,.33]]) {
        box(x,cy,22,16,'rgba(255,255,255,'+(.07+.49*click(p,s))+')',4,'white');
        g.fillStyle='#fff'; g.fillText(label,x,cy);
      }
      if (cy) g.fillText(enabled ? '20 → 15 CPS' : '20 → 20 CPS',0,14);
    }
  }

  function nativeArt(module) {
    if (native[module.id][1] === null || native[module.id][1] === undefined) return null;
    const art = make('div', 'mp-native-art');
    art.dataset.art = module.id;
    art.setAttribute('aria-hidden', 'true');
    if (drawnIcons.has(module.id)) {
      const canvas = make('canvas', 'mp-icon-canvas');
      canvas.width = 336;
      canvas.height = 132;
      art.append(canvas);
      animatedArt.add(art);
      return art;
    }
    const idleLayer = make('span', 'mp-idle-layer');
    art.append(idleLayer);
    setAtlasFrame(art, module);
    if (previews.clips[module.id] && module.id !== 'fps_counter') animatedArt.add(art);
    return art;
  }

  let motionId;
  let lowHpStart;
  function startPreview() {
    if (motionId === selected && (selected === "motion_blur" || selected === "keep_cursor_pos")) return;
    motionId = selected;
    previewStarted = performance.now();
    if (selected === 'low_hp') lowHpStart ??= previewStarted;
  }

  function getClipUrl(offset, length) {
    let url = clipUrls.get(offset);
    if (!url && motionBuffer) {
      url = URL.createObjectURL(new Blob([new Uint8Array(motionBuffer, offset, length)], { type: 'image/png' }));
      clipUrls.set(offset, url);
    }
    return url;
  }

  let fpsStart = 0;
  let frames = 0;
  function paintModuleMotion(now) {
    if (!fpsStart || now - fpsStart > 2000) { fpsStart = now; frames = 0; }
    frames++;
    if (now - fpsStart >= 500) {
      const fps = Math.round(frames * 1000 / (now - fpsStart));
      root.querySelectorAll('.fps-art').forEach(node => { node.textContent = fps + ' FPS'; });
      fpsStart = now;
      frames = 0;
    }
    for (const art of animatedArt) {
      if (!art.isConnected) { animatedArt.delete(art); continue; }
      const id = art.dataset.art;
      if (drawnIcons.has(id)) {
        paintIcon(art, id, now);
        continue;
      }
      const entry = previews.clips[id];
      const clip = (id === selected || (id === 'weather' && state.enabled[id])) && !reducedMotion.matches && motionBuffer && entry
        ? entry[Number(Boolean(state.enabled[id]))] : null;
      if (!clip) {
        if (art.classList.contains('is-animated')) {
          art.classList.remove('is-animated');
          setAtlasFrame(art, modules.find(module => module.id === id));
        }
        continue;
      }
      const [offset, length, pngW, pngH, cols, tw, th, x, y, lw, lh, count, period, once] = clip;
      const url = getClipUrl(offset, length);
      if (!url) continue;
      const elapsed = Math.max(0, now - previewStarted);
      let phase;
      if (id === 'gamepad_cursor_speed') {
        const angle = elapsed * Math.PI / (period * 1.3);
        phase = period * (1 - Math.cos(angle)) * 0.5;
      } else {
        phase = once ? Math.min(elapsed, period) : elapsed % period;
      }
      const frame = Math.min(count - 1, Math.floor(phase * count / period));
      const col = frame % cols;
      const row = Math.floor(frame / cols);
      let layer = art.querySelector('.mp-motion-layer');
      if (!layer) {
        layer = make('span', 'mp-motion-layer');
        const bounds = make('span', 'mp-clip-bounds');
        bounds.append(layer);
        art.append(bounds);
      }
      if (layer.dataset.clipOffset !== String(offset)) {
        layer.dataset.clipOffset = String(offset);
        layer.style.left = (x / lw * 100) + '%';
        layer.style.top = (y / lh * 100) + '%';
        layer.style.width = (tw / lw * 100) + '%';
        layer.style.height = (th / lh * 100) + '%';
        layer.style.backgroundImage = 'url("' + url + '")';
        layer.style.backgroundSize = (pngW / tw * 100) + '% ' + (pngH / th * 100) + '%';
      }
      const px = pngW > tw ? (col * (tw + 2)) / (pngW - tw) * 100 : 0;
      const py = pngH > th ? (row * (th + 2)) / (pngH - th) * 100 : 0;
      layer.style.backgroundPosition = px + '% ' + py + '%';
      art.classList.add('is-animated');
    }
  }

  function renderList() {
    const previousScroll = listContent.scrollTop;
    const items = visibleModules();
    if (!items.some(module => module.id === selected)) selected = items[0]?.id;
    const rows = make('div', 'mp-rows');
    listContent.replaceChildren(rows);
    for (const module of items) {
      const row = make('div', 'mp-row');
      if (module.access === 'soon') row.dataset.soon = 'true';
      const item = button('', 'mp-module', event => {
        selected = module.id;
        startPreview();
        capture = null;
        for (const other of rows.querySelectorAll('[data-module]')) {
          other.setAttribute('aria-pressed', String(other === item));
        }
        renderDetail();
      });
      item.dataset.module = module.id;
      item.setAttribute('aria-label', module.name);
      item.setAttribute('aria-pressed', String(module.id === selected));
      item.append(make('span', 'mp-module-title', module.name), make('span', 'mp-card-description', description(module)));
      row.append(item);
      if (module.access === 'soon') {
        row.append(make('span', 'mp-soon', 'Скоро'));
      } else if (module.access === 'pro' && !showPro) {
        row.append(button('PRO', 'mp-pro mp-pro-button', () => { item.click(); openPro(); }));
      } else if (module.access !== 'settings') {
        row.append(moduleSwitch(module));
      }
      const art = nativeArt(module);
      if (art) item.append(art);
      rows.append(row);
    }
    if (!items.length) rows.append(make('p', 'mp-empty', tr('Модули не найдены.|No modules found.')));
    listContent.scrollTop = previousScroll;
  }

  function openPro() {
    const existing = root.querySelector('dialog');
    if (existing) return;
    const dialog = make('dialog', 'mp-license');
    const title = make('h3', '', 'Controllin PRO');
    const text = make('p', '', 'Try PRO settings in the menu preview.');
    const preview = button('Preview PRO', 'mp-action mp-primary', () => {
      showPro = true;
      dialog.close();
      render();
      detail.querySelector('h3')?.focus();
    });
    const link = make('a', 'mp-action', 'Open PRO');
    link.href = '#pro';
    link.addEventListener('click', () => dialog.close());
    const close = button('×', 'mp-action mp-visibility', () => dialog.close());
    close.setAttribute('aria-label', 'Close');
    dialog.append(close, title, text, preview, link);
    root.append(dialog);
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    dialog.showModal();
  }

  function keyControl(label, value, apply) {
    const row = make('div', 'mp-field');
    const buttonText = () => value || tr('Назначить|Assign');
    const node = button(buttonText(), 'mp-action mp-key', () => {
      if (capture) capture.cancel();
      node.textContent = tr('Нажми клавишу|Press a key');
      capture = {
        cancel: () => { node.textContent = buttonText(); capture = null; },
        assign: next => {
          value = next;
          apply(next);
          node.textContent = buttonText();
          capture = null;
        },
      };
    });
    node.setAttribute('aria-label', tr(label));
    node.addEventListener('blur', () => {
      if (capture && node.textContent === tr('Нажми клавишу|Press a key')) capture.cancel();
    });
    row.append(make('span', '', tr(label)), node);
    return row;
  }

  function settingControl(module, field) {
    const apply = value => {
      state.values[module.id][field.id] = value;
      if (Object.hasOwn(defaultHud, module.id) && field.id === 'corner') delete state.hud[module.id];
      save();
      setAppearance();
      if (field.id === 'skin') updateSkinFields();
      refreshSample();
    };
    const value = get(module.id, field.id);
    if (module.id === 'gamepad_viewer' && field.type === 'select') {
      const choices = make('div', 'pad-choices');
      const labels = field.id === 'skin' ? ['classic','v4pro','dualshock 4','tarantula 8k','machenike f1','zv ultimate'] : field.options.map(o => tr(o).toLowerCase());
      labels.forEach((label, index) => {
        const option = button(label, 'pad-choice', () => {
          apply(index);
          Array.from(choices.children).forEach((child, i) => child.setAttribute('aria-pressed', String(i === index)));
        });
        option.setAttribute('aria-pressed', String(index === value));
        choices.append(option);
      });
      return choices;
    }
    if (field.type === 'key') return keyControl(field.label, value, apply);
    const row = make('label', 'mp-field mp-' + field.type);
    if (field.skin) row.dataset.previewSkin = field.skin;
    const caption = make('span', '', tr(field.label));
    const input = make(field.type === 'select' ? 'select' : 'input');
    input.setAttribute('aria-label', tr(field.label));
    row.append(caption);
    if (field.type === 'select') {
      field.options.forEach((name, index) => input.add(new Option(tr(name), index)));
      input.value = value;
      input.addEventListener('change', () => apply(Number(input.value)));
    } else {
      input.type = field.type;
      if (field.type === 'checkbox') {
        input.checked = value;
        input.setAttribute('role', 'switch');
        input.addEventListener('change', () => apply(input.checked));
      } else if (field.type === 'range') {
        Object.assign(input, { min: field.min, max: field.max, step: field.step, value });
        const percent = module.id === 'menu_settings' && ['scale', 'width', 'height', 'background', 'scrim'].includes(field.id);
        const display = () => module.id === 'gamepad_viewer' ? input.valueAsNumber.toFixed(field.id === 'size' ? 2 : 3) : percent ? Math.round(input.valueAsNumber * 100) + '%' : input.value;
        const output = make('output', '', display());
        row.append(output);
        input.addEventListener('input', () => { output.value = display(); apply(input.valueAsNumber); });
      } else {
        input.value = value;
        input.addEventListener('input', () => apply(input.value));
      }
    }
    row.append(input);
    return row;
  }

  function menuSettings(module) {
    const fields = make('div', 'mp-menu-settings');
    const find = id => settings[module.id].find(field => field.id === id);
    const section = (title, ...items) => fields.append(make('h4', '', title), ...items);
    const segments = (id, className = '', order) => {
      const group = make('div', 'mp-segments ' + className);
      const field = find(id);
      const value = get(module.id, id);
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', tr(field.label));
      (order || field.options.map((_, index) => index)).forEach(index => {
        const text = tr(field.options[index]);
        const control = button(className === 'mp-positions' ? '▪' : text, '', () => {
          const scroll = detail.scrollTop;
          state.values[module.id][id] = index;
          save();
          setAppearance();
          renderList();
          renderDetail();
          detail.scrollTop = scroll;
          detail.querySelector('[data-choice="' + id + '-' + index + '"]')?.focus({ preventScroll: true });
        });
        control.dataset.choice = id + '-' + index;
        control.setAttribute('aria-label', text);
        control.setAttribute('aria-pressed', String(value === index));
        group.append(control);
      });
      return group;
    };
    const controls = (...ids) => ids.map(id => settingControl(module, find(id)));
    section('Menu layout', segments('layout'));
    section('Style', segments('style'));
    if (get(module.id, 'style') === 2) section('Colors', ...controls('eraseAccent', 'eraseBackground'));
    else section('Theme', segments('theme', 'mp-theme-options'));
    section('Position', segments('position', 'mp-positions', [2, 0, 3, 4, 1, 5, 6, 7, 8]));
    section('Size', ...controls('scale', 'width', 'height', 'rail', 'detail', 'row'));
    section('Frame & background', ...controls('radius', 'border', 'background', 'scrim'));
    fields.append(button('Reset look to default', 'mp-action', () => {
      const { key, start } = state.values[module.id];
      state.values[module.id] = { key, start };
      root.style.removeProperty('--mp-drag-x');
      root.style.removeProperty('--mp-drag-y');
      offset = [0, 0];
      save();
      render();
    }));
    section('Controls', ...controls('key', 'start'));
    return fields;
  }

  function titleBlock(title, subtitle) {
    const head = make('header', 'mp-detail-head');
    const heading = make('h3', '', title);
    heading.tabIndex = -1;
    head.append(heading);
    if (subtitle) head.append(make('p', '', subtitle));
    return head;
  }

  function renderDetail() {
    capture = null;
    sampleCanvas = null;
    detail.replaceChildren();
    detail.scrollTop = 0;
    if (page === 'hud') {
      renderHud();
      return;
    }
    if (page === 'configs') {
      renderConfigs();
      return;
    }
    const module = modules.find(item => item.id === selected);
    if (!module) {
      detail.append(titleBlock(tr('Выбери модуль|Select a module')));
      return;
    }
    const head = titleBlock(module.name, description(module));
    detail.append(head);
    if (module.access === 'soon') {
      detail.append(make('p', 'mp-soon-note', 'Скоро'));
      return;
    }
    if (module.id === 'menu_settings') {
      detail.append(menuSettings(module));
      return;
    }
    if (sampleFor[module.id] || (native[module.id][1] !== null && native[module.id][1] !== undefined)) {
      const sample = make('div', 'mp-sample');
      if (module.id === 'keystrokes') {
        sample.tabIndex = 0;
        sample.setAttribute('aria-label', tr('Нажми WASD или пробел для проверки|Press WASD or Space to try it'));
        const mouseCap = event => event.button === 0 ? 'LMB' : event.button === 2 ? 'RMB' : '';
        sample.addEventListener('pointerdown', event => markKey(mouseCap(event), true));
        sample.addEventListener('pointerup', event => markKey(mouseCap(event), false));
        sample.addEventListener('pointerleave', () => { markKey('LMB', false); markKey('RMB', false); });
        sample.addEventListener('contextmenu', event => event.preventDefault());
      }
      detail.append(sample);
      if (!sampleFor[module.id]) sample.append(nativeArt(module));
    }
    if (module.access === 'pro' && !showPro) {
      detail.append(button('Open PRO', 'mp-action mp-primary', openPro));
      refreshSample();
      return;
    }
    if (module.access !== 'settings') {
      const stateRow = make('div', 'mp-field mp-state');
      stateRow.append(make('span', '', get('menu_settings', 'style') === 2 ? 'Enabled' : 'State'), moduleSwitch(module, true));
      detail.append(stateRow);
    }
    if (module.id === 'cosmetics') {
      detail.append(cosmeticsPanel(module));
      return;
    }
    const fields = make('div', 'mp-fields');
    const skinColors = make('details', 'mp-setting-group');
    skinColors.append(make('summary', '', tr('Цвета скина|Skin colours')));
    const hiddenModules = make('details', 'mp-setting-group');
    hiddenModules.append(make('summary', '', tr('Скрытые модули|Hidden modules')));
    for (const field of settings[module.id] || []) {
      const group = field.skin ? skinColors : field.id.startsWith('hide_') ? hiddenModules : fields;
      group.append(settingControl(module, field));
    }
    if (module.id === 'module_list') fields.append(hiddenModules);
    if (module.id === 'gamepad_viewer') {
      skinColors.append(button(tr('Сбросить цвета скина|Reset skin colours'), 'mp-action', () => {
        const skin = skinNames[get(module.id, 'skin')];
        for (const field of settings[module.id].filter(field => field.skin === skin)) delete state.values[module.id][field.id];
        save();
        renderDetail();
        const group = detail.querySelector('details');
        group.open = true;
        group.querySelector('summary').focus();
      }));
      fields.classList.add('pad-fields');
      skinColors.querySelector('summary').textContent = 'colors';
      const [skins, corners, size, opacity] = fields.children;
      size.querySelector('span').textContent = 'scale';
      opacity.querySelector('span').textContent = 'opacity';
      fields.replaceChildren(skins, skinColors, size, opacity, corners, button('move on screen (HUD editor)', 'mp-action', () => changePage('hud')));
    }
    if (module.access !== 'settings' && module.id !== 'gamepad_viewer') {
      fields.append(keyControl('Бинд модуля|Module bind', state.binds[module.id], value => {
        state.binds[module.id] = value;
        save();
      }));
    }
    detail.append(fields);
    updateSkinFields();
    refreshSample();
  }

  const cosPalettes = [
    ['Rose', '#ed5c8f', '#91365c'], ['Frost', '#57c4ff', '#2e69bd'], ['Ember', '#ff8514', '#b8330d'],
    ['Mint', '#4ae39e', '#177d57'], ['Ruby', '#ee3043', '#a41630'], ['Gold', '#ffc330', '#b9700c'],
    ['Amethyst', '#b66bfa', '#7536bb'], ['Ocean', '#09d6e4', '#007fa7'], ['Lime', '#abec32', '#609619'],
    ['Forest', '#44ae4c', '#236c37'], ['Sapphire', '#486cff', '#273bbe'], ['Sunset', '#ff784b', '#c8395b'],
    ['Candy', '#ff91e0', '#c452bd'], ['Sandstone', '#daa875', '#a36740'], ['Pearl', '#d6ddec', '#99a3bc'],
    ['Obsidian', '#514966', '#2c283e'],
  ];
  const cosCapes = ['Off', 'Gamepad', 'Crystal', 'OF Classic', 'Ghoul', 'Pink Sky', 'Frieren', 'Cross', 'White'];
  const cosWings = ['Off', 'Feather', 'Bat', 'Dragon', 'Crystal', 'Butterfly'];
  const cosHats = ['Off', 'Crown', 'Horns', 'Cat Ears', 'Witch Hat', 'Samurai'];
  const cosEffects = ['Off', 'Halo', 'Sparks', 'Orbit Rings', 'Rune Aura', 'AFK Campfire', 'Paint Trail', 'Pixel Dissolve'];
  const cosTrails = ['Off', 'Ribbon', 'Helix', 'Sparks', 'Comet'];
  const cosPets = ['Off', 'Parrot', 'Mini Dragon', 'Mini Bee', 'Mini UFO', 'Jellyfish', 'Baby Turtle', 'Cloud', 'Mini Golem', 'Bat Pet', 'Floating Eye', 'Penguin', 'Mini Train'];
  const cosPersonalities = ['Default', 'Curious', 'Lazy', 'Playful', 'Shy', 'Protective'];
  const cosAccessories = [
    ['katana', 'Катана|Katana'], ['aquarium', 'Аквариум|Aquarium'], ['scarf', 'Шарф|Wind Scarf'],
    ['ice', 'Лёд|Ice Footsteps'], ['tentacles', 'Щупальца|Tentacles'], ['core', 'Ядро|Energy Core'], ['legs', 'Лапы|Spider Legs'],
  ];
  const cosHideFilters = [
    ['hideCapes', 'Плащи|Capes'], ['hideWings', 'Крылья|Wings'], ['hideHats', 'Шляпы|Hats'],
    ['hidePets', 'Питомцы|Pets'], ['hideEffects', 'Эффекты|Effects'], ['hideAcc', 'Аксессуары|Accessories'], ['hideTrails', 'Трейлы|Trails'],
  ];
  const cosState = { tab: 0, yaw: 0.36, pitch: 0.08, spin: false, raf: 0 };

  function cosmeticsPanel(module) {
    const wrap = make('div', 'mp-cos');
    const val = (k, def = 0) => (state.values.cosmetics && state.values.cosmetics[k] !== undefined ? state.values.cosmetics[k] : def);
    const setVal = (k, v) => {
      state.values.cosmetics ||= {};
      state.values.cosmetics[k] = v;
      save();
    };
    const palIdx = Math.min(cosPalettes.length - 1, Math.max(0, Number(val('palette', 0)) || 0));
    const [, accent, deep] = cosPalettes[palIdx];
    wrap.style.setProperty('--cos-accent', accent);
    wrap.style.setProperty('--cos-deep', deep);

    const stage = make('div', 'mp-cos-stage');
    const canvas = make('canvas', 'mp-cos-canvas');
    canvas.width = 480;
    canvas.height = 360;
    stage.append(canvas);

    const ctrls = make('div', 'mp-cos-controls');
    const mkCtrl = (label, active, fn) => {
      const b = button(label, 'mp-cos-pill' + (active ? ' is-on' : ''), fn);
      return b;
    };
    ctrls.append(
      mkCtrl('Front', false, () => { cosState.spin = false; cosState.yaw = 0.36; cosState.pitch = 0.08; }),
      mkCtrl('Back', false, () => { cosState.spin = false; cosState.yaw = Math.PI + 0.36; cosState.pitch = 0.08; }),
      mkCtrl('Spin', cosState.spin, () => { cosState.spin = !cosState.spin; renderDetail(); }),
    );
    stage.append(ctrls);
    stage.append(make('span', 'mp-cos-hint', tr('Тяни для вращения|Drag to rotate')));

    let dragging = false, lastX = 0, lastY = 0;
    canvas.addEventListener('pointerdown', e => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', e => {
      if (!dragging) return;
      cosState.yaw += (e.clientX - lastX) * 0.015;
      cosState.pitch = Math.max(-0.45, Math.min(0.45, cosState.pitch + (e.clientY - lastY) * 0.008));
      lastX = e.clientX;
      lastY = e.clientY;
    });
    const endDrag = () => { dragging = false; };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);

    const ctx2d = canvas.getContext('2d');
    const startTs = performance.now();
    let prevTs = startTs;
    const draw3d = (now) => {
      if (!canvas.isConnected) return;
      const dt = Math.min(0.1, (now - prevTs) / 1000);
      prevTs = now;
      const t = (now - startTs) / 1000;
      if (cosState.spin && !dragging) cosState.yaw += dt * 0.85;

      const curPal = Math.min(cosPalettes.length - 1, Math.max(0, Number(val('palette', 0)) || 0));
      const [, accHex, deepHex] = cosPalettes[curPal];
      const w = canvas.width, h = canvas.height;
      ctx2d.clearRect(0, 0, w, h);

      const grad = ctx2d.createRadialGradient(w * 0.5, h * 0.46, 12, w * 0.5, h * 0.46, h * 0.44);
      grad.addColorStop(0, accHex + '36');
      grad.addColorStop(1, accHex + '00');
      ctx2d.fillStyle = grad;
      ctx2d.fillRect(0, 0, w, h);

      ctx2d.save();
      ctx2d.beginPath();
      ctx2d.ellipse(w * 0.5, h * 0.88, 74, 14, 0, 0, Math.PI * 2);
      ctx2d.fillStyle = 'rgba(0,0,0,0.45)';
      ctx2d.fill();
      ctx2d.strokeStyle = accHex + '66';
      ctx2d.lineWidth = 1.5;
      ctx2d.stroke();
      ctx2d.restore();

      const yaw = cosState.yaw - 0.36;
      const pitch = cosState.pitch + 0.06;
      const sy = Math.sin(yaw), cy = Math.cos(yaw);
      const sp = Math.sin(pitch), cp = Math.cos(pitch);
      const scale = 8.4;
      const cx = w * 0.5, cy0 = h * 0.50 + Math.sin(t * 1.8) * 3.0;
      const proj = ([x, y, z]) => {
        const rx = x * cy + z * sy;
        const rz = z * cy - x * sy;
        const ry = (y - 16) * cp + rz * sp;
        const depth = rz * cp - (y - 16) * sp;
        return [cx + rx * scale, cy0 + ry * scale, depth];
      };
      const faces = [];
      const addBox = (center, size, col, shade = 1) => {
        const [x0, y0, z0] = center;
        const [hx, hy, hz] = size.map(s => s * 0.5);
        const pts = [];
        for (let i = 0; i < 8; i++) {
          pts.push(proj([
            x0 + (i & 1 ? hx : -hx),
            y0 + (i & 2 ? hy : -hy),
            z0 + (i & 4 ? hz : -hz),
          ]));
        }
        const quads = [
          [[4, 5, 7, 6], 1.0], [[1, 0, 2, 3], 0.88],
          [[0, 4, 6, 2], 0.78], [[5, 1, 3, 7], 0.84],
          [[0, 1, 5, 4], 1.06], [[6, 7, 3, 2], 0.68],
        ];
        for (const [idx, k] of quads) {
          const p = idx.map(i => pts[i]);
          const ax = p[1][0] - p[0][0], ay = p[1][1] - p[0][1];
          const bx = p[3][0] - p[0][0], by = p[3][1] - p[0][1];
          if (ax * by - ay * bx <= 0) continue;
          const depth = (p[0][2] + p[1][2] + p[2][2] + p[3][2]) * 0.25;
          faces.push({ depth, p, col, k: k * shade });
        }
      };

      addBox([0, 4, 0], [8, 8, 8], '#c99776');
      addBox([0, 1.1, 0], [8.3, 2.4, 8.3], '#3d281c');
      addBox([-2, 4.2, 4.1], [1.6, 1.0, 0.2], '#ffffff');
      addBox([-1.6, 4.2, 4.15], [0.8, 1.0, 0.2], '#4b3f8c');
      addBox([2, 4.2, 4.1], [1.6, 1.0, 0.2], '#ffffff');
      addBox([1.6, 4.2, 4.15], [0.8, 1.0, 0.2], '#4b3f8c');
      addBox([0, 14, 0], [8, 12, 4], '#2c9eb2');
      addBox([-6, 14, 0], [4, 12, 4], '#c99776');
      addBox([-6, 10.5, 0], [4.15, 5, 4.15], '#2c9eb2');
      addBox([6, 14, 0], [4, 12, 4], '#c99776');
      addBox([6, 10.5, 0], [4.15, 5, 4.15], '#2c9eb2');
      addBox([-2, 26, 0], [4, 12, 4], '#383e86');
      addBox([2, 26, 0], [4, 12, 4], '#383e86');
      addBox([-2, 30.8, 0], [4.1, 2.5, 4.1], '#4d4d54');
      addBox([2, 30.8, 0], [4.1, 2.5, 4.1], '#4d4d54');

      if (Number(val('cape', 1)) > 0) {
        const sway = Math.sin(t * 2.2) * 0.8;
        addBox([0, 16, -3.1 - sway * 0.3], [9.4, 15, 0.8], deepHex);
        addBox([0, 15.5, -3.55 - sway * 0.3], [6.2, 4.4, 0.3], accHex);
      }
      if (Number(val('wings', 0)) > 0) {
        const flap = Math.sin(t * 4.2) * 2.4;
        addBox([-9.5, 13 - flap * 0.5, -3.6 - flap * 0.4], [10, 7, 0.9], accHex);
        addBox([9.5, 13 - flap * 0.5, -3.6 - flap * 0.4], [10, 7, 0.9], accHex);
        addBox([-12.5, 11.5 - flap * 0.7, -4.2 - flap * 0.5], [5.5, 4.5, 0.8], deepHex);
        addBox([12.5, 11.5 - flap * 0.7, -4.2 - flap * 0.5], [5.5, 4.5, 0.8], deepHex);
      }
      const hat = Number(val('hat', 0));
      if (hat === 1) {
        addBox([0, -0.5, 0], [9.2, 1.8, 9.2], accHex);
        addBox([-3.2, -2.0, 4.1], [1.6, 1.8, 1.0], accHex);
        addBox([0, -2.2, 4.1], [1.8, 2.2, 1.0], '#fff2b2');
        addBox([3.2, -2.0, 4.1], [1.6, 1.8, 1.0], accHex);
      } else if (hat === 2) {
        addBox([-4.8, -0.5, 0], [2.4, 3.6, 2.4], accHex);
        addBox([4.8, -0.5, 0], [2.4, 3.6, 2.4], accHex);
      } else if (hat === 3) {
        addBox([-3.0, -1.2, 0.5], [2.6, 2.8, 1.6], accHex);
        addBox([3.0, -1.2, 0.5], [2.6, 2.8, 1.6], accHex);
      } else if (hat === 4) {
        addBox([0, -0.2, 0], [13.5, 1.0, 13.5], deepHex);
        addBox([0, -2.5, 0], [8.0, 4.0, 8.0], deepHex);
        addBox([0, -5.2, -0.8], [4.5, 3.0, 4.5], accHex);
      } else if (hat === 5) {
        addBox([0, -0.4, 0], [16.0, 1.2, 16.0], deepHex);
        addBox([0, -1.8, 0], [10.0, 1.6, 10.0], accHex);
      }
      if (Number(val('pet', 0)) > 0) {
        const bob = Math.sin(t * 3.1) * 1.4;
        addBox([11.5, 7 + bob, 2.2], [4.2, 3.6, 4.8], accHex);
        addBox([11.5, 5.2 + bob, 4.0], [2.4, 1.4, 1.8], '#ffffff');
      }
      if (Number(val('effect', 0)) > 0) {
        for (let i = 0; i < 8; i++) {
          const a = t * 1.8 + (i * Math.PI * 2) / 8;
          addBox([Math.cos(a) * 11, 14 + Math.sin(a * 2) * 4, Math.sin(a) * 11], [1.2, 1.2, 1.2], accHex);
        }
      }
      if (val('katana', false)) {
        for (let i = -3; i <= 3; i++) {
          addBox([i * 1.6, 14 + i * 2.1, -2.8], [1.2, 2.2, 0.8], i < -1 ? deepHex : '#e6ebf5');
        }
      }
      if (val('aquarium', false)) {
        addBox([0, 13.5, -4.0], [7.2, 8.5, 3.6], '#4ec7f5');
      }
      if (val('core', false)) {
        addBox([0, 13.5, 2.2], [3.2, 3.2, 0.8], accHex);
      }

      faces.sort((a, b) => a.depth - b.depth);
      const shadeHex = (hex, k) => {
        const n = parseInt(hex.slice(1), 16);
        const r = Math.min(255, Math.round(((n >> 16) & 255) * k));
        const g = Math.min(255, Math.round(((n >> 8) & 255) * k));
        const b = Math.min(255, Math.round((n & 255) * k));
        return `rgb(${r},${g},${b})`;
      };
      for (const f of faces) {
        ctx2d.beginPath();
        ctx2d.moveTo(f.p[0][0], f.p[0][1]);
        ctx2d.lineTo(f.p[1][0], f.p[1][1]);
        ctx2d.lineTo(f.p[2][0], f.p[2][1]);
        ctx2d.lineTo(f.p[3][0], f.p[3][1]);
        ctx2d.closePath();
        ctx2d.fillStyle = shadeHex(f.col, f.k);
        ctx2d.fill();
      }
      cosState.raf = requestAnimationFrame(draw3d);
    };
    cancelAnimationFrame(cosState.raf);
    cosState.raf = requestAnimationFrame(draw3d);
    wrap.append(stage);

    const tabs = make('div', 'mp-cos-tabs');
    ['Outfit', 'Pets', 'Extras', 'Filter'].forEach((label, idx) => {
      tabs.append(button(label, 'mp-cos-tab' + (cosState.tab === idx ? ' is-on' : ''), () => {
        cosState.tab = idx;
        renderDetail();
      }));
    });
    wrap.append(tabs);

    const body = make('div', 'mp-cos-body');
    const secHead = (title, badge) => {
      const h = make('div', 'mp-cos-head');
      h.append(make('b', '', title));
      if (badge) h.append(make('span', '', badge));
      return h;
    };
    const addChips = (title, key, list, def = 0, disabled = false) => {
      const cur = Number(val(key, def)) || 0;
      body.append(secHead(title, list[cur] || list[0]));
      const row = make('div', 'mp-cos-chips' + (disabled ? ' is-dim' : ''));
      list.forEach((name, idx) => {
        const b = button(name, 'mp-cos-chip' + (cur === idx ? ' is-on' : ''), () => {
          if (disabled) return;
          setVal(key, idx);
          renderDetail();
        });
        b.disabled = disabled;
        row.append(b);
      });
      body.append(row);
    };
    const addToggleCard = (parent, label, active, disabled, onClick) => {
      const b = button('', 'mp-cos-card' + (active ? ' is-on' : ''), () => { if (!disabled) onClick(); });
      b.disabled = disabled;
      b.append(make('i', 'mp-cos-dot'), make('span', '', label));
      parent.append(b);
    };

    if (cosState.tab === 0) {
      body.append(secHead(tr('Цвет|Color'), cosPalettes[palIdx][0]));
      const palGrid = make('div', 'mp-cos-palettes');
      cosPalettes.forEach(([name, c1, c2], idx) => {
        const sw = button('', 'mp-cos-swatch' + (palIdx === idx ? ' is-on' : ''), () => {
          setVal('palette', idx);
          renderDetail();
        });
        sw.title = name;
        sw.style.background = `linear-gradient(180deg, ${c1} 0 68%, ${c2} 68% 100%)`;
        palGrid.append(sw);
      });
      body.append(palGrid);

      const capeIdx = Number(val('cape', 1)) || 0;
      body.append(secHead(tr('Плащ|Cape'), cosCapes[capeIdx]));
      const capeRow = make('div', 'mp-cos-stepper');
      capeRow.append(button('<', 'mp-cos-step', () => {
        setVal('cape', (capeIdx + cosCapes.length - 1) % cosCapes.length);
        renderDetail();
      }));
      const sel = make('select', 'mp-select mp-cos-select');
      cosCapes.forEach((n, i) => {
        const o = make('option', '', n);
        o.value = String(i);
        o.selected = i === capeIdx;
        sel.append(o);
      });
      sel.addEventListener('change', () => { setVal('cape', Number(sel.value)); renderDetail(); });
      capeRow.append(sel);
      capeRow.append(button('>', 'mp-cos-step', () => {
        setVal('cape', (capeIdx + 1) % cosCapes.length);
        renderDetail();
      }));
      body.append(capeRow);

      addChips(tr('Крылья|Wings'), 'wings', cosWings);
      addChips(tr('Шляпа|Hat'), 'hat', cosHats);
      addChips(tr('Эффект|Effect'), 'effect', cosEffects);
      addChips('Projectile Trail', 'trail', cosTrails);
    } else if (cosState.tab === 1) {
      const petIdx = Number(val('pet', 0)) || 0;
      addChips(tr('Питомец|Companion'), 'pet', cosPets);
      addChips(tr('Характер|Personality'), 'personality', cosPersonalities, 0, petIdx === 0);
      const pi = Boolean(val('petInteract', true));
      addToggleCard(body, tr('Взаимодействие питомцев с игроками|Pet interactions with nearby players'), pi, false, () => {
        setVal('petInteract', !pi);
        renderDetail();
      });
    } else if (cosState.tab === 2) {
      const activeCount = cosAccessories.filter(([k]) => Boolean(val(k, false))).length;
      body.append(secHead(tr('Аксессуары|Accessories'), `${activeCount}/${cosAccessories.length}`));
      const grid = make('div', 'mp-cos-grid');
      for (const [key, label] of cosAccessories) {
        const on = Boolean(val(key, false));
        addToggleCard(grid, tr(label), on, false, () => { setVal(key, !on); renderDetail(); });
      }
      body.append(grid);
    } else {
      const hideAll = Boolean(val('hideAll', false));
      const hideOthers = Boolean(val('hideOthers', false));
      body.append(secHead(tr('Видимость|Global visibility')));
      addToggleCard(body, tr('Скрыть всю косметику (свою и чужую)|Hide all cosmetics (own & others)'), hideAll, false, () => {
        setVal('hideAll', !hideAll);
        renderDetail();
      });
      addToggleCard(body, tr('Скрыть чужую косметику|Hide other players\' cosmetics'), hideOthers, hideAll, () => {
        setVal('hideOthers', !hideOthers);
        renderDetail();
      });
      const hiddenCount = cosHideFilters.filter(([k]) => Boolean(val(k, false))).length;
      body.append(secHead(tr('Скрыть отдельно|Hide specific'), `${hiddenCount} hidden`));
      const grid = make('div', 'mp-cos-grid' + (hideAll ? ' is-dim' : ''));
      for (const [key, label] of cosHideFilters) {
        const on = Boolean(val(key, false));
        addToggleCard(grid, tr(label), on, hideAll, () => { setVal(key, !on); renderDetail(); });
      }
      body.append(grid);
    }

    wrap.append(body);
    return wrap;
  }

  function updateSkinFields() {
    const skin = skinNames[get('gamepad_viewer', 'skin')];
    for (const row of detail.querySelectorAll('[data-preview-skin]')) {
      row.hidden = row.dataset.previewSkin !== skin;
    }
  }

  function persistProfiles() {
    try { localStorage.setItem(storageKey + '.profiles', JSON.stringify([...profiles])); } catch {}
  }

  function exportConfig(config, name) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' }));
    const link = make('a');
    link.href = url;
    link.download = name + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function renderConfigs() {
    detail.append(titleBlock('Game version 1.21.114', 'Browser preview configs'));
    const profilesList = make('div', 'mp-profile-list');
    const form = make('form', 'mp-config-actions');
    const nameField = make('input', 'mp-config-name');
    nameField.placeholder = 'config name';
    nameField.setAttribute('aria-label', 'Config name');
    nameField.maxLength = 60;
    const saveButton = make('button', 'mp-action', 'Save');
    saveButton.type = 'submit';
    form.append(nameField, saveButton);
    form.addEventListener('submit', event => {
      event.preventDefault();
      const name = nameField.value.trim() || 'Config ' + new Date().toLocaleString('en-GB');
      if (profiles.has(name) && !window.confirm('Overwrite "' + name + '"?')) return;
      profiles.set(name, cleanState(state));
      persistProfiles();
      renderDetail();
      announce('Config saved.');
    });
    if (!profiles.size) profilesList.append(make('p', '', 'no saved configs for this version yet'));
    for (const [name, config] of profiles) {
      const row = make('div', 'mp-config-actions');
      const nameNode = make('strong', '', name);
      const load = button('Load', 'mp-action', () => {
        state = cleanState(config);
        save();
        setAppearance();
        announce('Config loaded.');
      });
      const rename = button('Rename', 'mp-action', () => {
        const input = make('input', 'mp-config-name');
        input.value = name;
        input.maxLength = 60;
        input.setAttribute('aria-label', 'New config name');
        nameNode.replaceWith(input);
        input.select();
        input.addEventListener('keydown', event => {
          if (event.key === 'Escape') renderDetail();
          if (event.key !== 'Enter') return;
          const next = input.value.trim();
          if (!next || (next !== name && profiles.has(next))) { announce('Choose a unique config name.'); return; }
          profiles.delete(name);
          profiles.set(next, config);
          persistProfiles();
          renderDetail();
        });
      });
      const download = button('Export', 'mp-action', () => exportConfig(config, name));
      const remove = button('Delete', 'mp-action', () => {
        if (!window.confirm('Delete "' + name + '"?')) return;
        profiles.delete(name);
        persistProfiles();
        renderDetail();
      });
      row.append(nameNode, load, rename, download, remove);
      profilesList.append(row);
    }
    detail.append(profilesList, form);
    const actions = make('div', 'mp-config-actions');
    const input = make('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.hidden = true;
    const exportButton = button('Export current…', 'mp-action', () => exportConfig(state, 'controllin-menu-preview'));
    const importButton = button('Import file…', 'mp-action', () => input.click());
    input.addEventListener('change', async () => {
      const file = input.files[0];
      if (!file) return;
      try {
        if (file.size > 250000) throw new Error();
        const imported = JSON.parse(await file.text());
        if (imported?.version !== 1 || !imported.enabled || !imported.values) throw new Error();
        state = cleanState(imported);
        save();
        setAppearance();
        announce(tr('Конфиг загружен.|Config imported.'));
      } catch {
        announce(tr('Не удалось прочитать конфиг предпросмотра.|Could not read the preview config.'));
      } finally {
        input.value = '';
      }
    });
    const resetButton = button(tr('Сбросить настройки|Reset settings'), 'mp-action', () => {
      state = cleanState();
      save();
      setAppearance();
      announce(tr('Настройки сброшены.|Settings reset.'));
    });
    actions.append(exportButton, importButton, resetButton, input);
    detail.append(actions);
  }

  function demoKeys() {
    const id = 'keystrokes';
    const keys = make('div', 'mp-keyboard');
    keys.dataset.keyStyle = get(id, 'style');
    keys.classList.toggle('mp-mono', get(id, 'mono'));
    const rows = [['W'], ['A', 'S', 'D']];
    if (get(id, 'mouse')) rows.push(get(id, 'cps') ? ['LMB · 7', 'RMB · 0'] : ['LMB', 'RMB']);
    if (get(id, 'space')) rows.push(['Space']);
    for (const names of rows) {
      const row = make('div');
      for (const label of names) {
        const node = make('kbd', '', label);
        node.dataset.keycap = label.split(' ')[0];
        node.classList.toggle('is-pressed', pressedKeys.has(node.dataset.keycap));
        row.append(node);
      }
      keys.append(row);
    }
    keys.style.opacity = get(id, 'opacity');
    return keys;
  }

  function demoCrosshair() {
    const id = 'crosshair';
    const reticle = make('div', 'mp-crosshair');
    const shape = get(id, 'shape');
    const length = get(id, 'length');
    const thickness = get(id, 'thickness');
    const gap = get(id, 'gap');
    const dot = get(id, 'dot');
    reticle.style.color = get(id, 'color');
    reticle.style.opacity = get(id, 'opacity');
    reticle.classList.toggle('has-outline', get(id, 'outline'));
    const stroke = (width, height, x, y, ring = false) => {
      const part = make('i');
      Object.assign(part.style, { width: width + 'px', height: height + 'px', left: x + 'px', top: y + 'px' });
      if (ring) {
        part.style.border = thickness + 'px solid currentColor';
        part.style.borderRadius = '50%';
        part.style.background = 'transparent';
      }
      reticle.append(part);
    };
    if ([0, 2, 5].includes(shape)) {
      stroke(length, thickness, -gap - length, -thickness / 2);
      stroke(length, thickness, gap, -thickness / 2);
      if (shape !== 5) stroke(thickness, length, -thickness / 2, -gap - length);
      stroke(thickness, length, -thickness / 2, gap);
    }
    if (shape === 3 || shape === 4) stroke(length * 2, length * 2, -length, -length, true);
    if ([1, 2, 4].includes(shape)) stroke(dot, dot, -dot / 2, -dot / 2);
    if (shape === 6) {
      reticle.style.transform = 'rotate(45deg)';
      stroke(length * 2, thickness, -length, -thickness / 2);
      stroke(thickness, length * 2, -thickness / 2, -length);
    }
    return reticle;
  }

  function demoGamepad() {
    const canvas = make('canvas', 'mp-pad-canvas');
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'Gamepad Viewer');
    canvas.style.opacity = get('gamepad_viewer', 'opacity');
    sampleCanvas = canvas;
    return canvas;
  }

  function demoModuleList() {
    const id = 'module_list';
    const enabled = modules.filter(module => state.enabled[module.id] && !get(id, 'hide_' + module.id));
    enabled.sort(get(id, 'sort') ? (a, b) => a.name.localeCompare(b.name) : (a, b) => b.name.length - a.name.length);
    const listNode = make('div', 'mp-overlay-list');
    enabled.forEach((module, index) => {
      const line = make('span', '', module.name);
      line.style.color = ['var(--mp-accent)', get(id, 'color'), 'hsl(' + index * 48 % 360 + ' 80% 73%)'][get(id, 'colours')];
      if (get(id, 'background')) line.classList.add('has-bg');
      if (get(id, 'bar')) line.classList.add('has-bar');
      if (get(id, 'shadow')) line.style.textShadow = '0 1px 3px #000';
      listNode.append(line);
    });
    return listNode;
  }

  function demoMusicPlayer() {
    const card = make('div', 'mp-music-sample');
    const eq = make('div', 'mp-music-eq');
    for (const height of [42, 85, 60, 96, 52, 78, 38, 68]) {
      const bar = make('i');
      bar.style.height = height + '%';
      eq.append(bar);
    }
    const info = make('div', 'mp-music-info');
    info.append(make('b', '', 'Satie - Gymnopédie No. 1'));
    const notes = [];
    if (get('music_player', 'sky')) notes.push('sky lyrics');
    if (get('music_player', 'bass')) notes.push('bass ' + get('music_player', 'bassStrength') + '%');
    notes.push('vol ' + get('music_player', 'volume') + '%');
    info.append(make('span', '', notes.join(' · ')));
    card.append(eq, info);
    return card;
  }

  function demoPerfEngine() {
    const card = make('div', 'mp-perf-sample');
    const pills = make('div', 'mp-perf-pills');
    for (const [label, active] of [
      ['HUD Cache', get('perf_engine', 'hudCache')],
      ['Entity Culling', get('perf_engine', 'entityCulling')],
      ['Font & Nametags', true],
    ]) {
      const pill = make('span', 'mp-perf-pill', label);
      pill.classList.toggle('is-on', Boolean(active));
      pills.append(pill);
    }
    card.append(pills);
    return card;
  }

  function demoReplay() {
    const speeds = ['0.25×', '0.5×', '1×', '2×', '4×'];
    const card = make('div', 'mp-replay-sample');
    const top = make('div', 'mp-replay-top');
    const badge = make('span', 'mp-replay-badge', '● REC / PLAY');
    const speed = make('b', '', speeds[get('replay', 'speed')]);
    top.append(badge, speed);
    const track = make('div', 'mp-replay-track');
    track.classList.toggle('has-keys', Boolean(get('replay', 'keyframes')));
    const fill = make('i', 'mp-replay-fill');
    track.append(fill);
    if (get('replay', 'keyframes')) {
      for (const pos of [18, 44, 72]) {
        const key = make('span', 'mp-replay-key');
        key.style.left = pos + '%';
        track.append(key);
      }
    }
    const meta = ['01:14 / 03:40', 'FOV ' + get('replay', 'fov') + '°'];
    if (get('replay', 'freeCam')) meta.push('Free cam');
    card.append(top, track, make('span', 'mp-replay-meta', meta.join(' · ')));
    return card;
  }

  const sampleFor = {
    keystrokes: demoKeys,
    crosshair: demoCrosshair,
    gamepad_viewer: demoGamepad,
    fps_counter: () => make('b', 'mp-counter', ['144 FPS', '144 FPS · 6.94 ms', '144 FPS · 6.94 ms · 0.25 ms HUD'][get('fps_counter', 'mode')]),
    cps_counter: () => make('b', 'mp-counter', get('cps_counter', 'right') ? '7 | 0 CPS' : '7 CPS'),
    ping_counter: () => make('b', 'mp-counter', get('ping_counter', 'mode') ? '39 ms' : '42 ms'),
    gamepad_battery: () => make('b', 'mp-counter', [get('gamepad_battery', 'name') && 'V4 Pro', '▰▰▰▱', get('gamepad_battery', 'level') && '75%'].filter(Boolean).join(' ')),
    module_list: demoModuleList,
    java_debug: () => make('span', 'mp-counter', 'Minecraft 1.21.114 · XYZ: 128 / 64 / 256' + (get('java_debug', 'hardware') ? ' · 144 FPS' : '')),
    tab_list: () => make('span', 'mp-counter', 'Tab · Controllin  ▂▃▅'),
    controllin_tag: () => {
      const tag = make('span', 'mp-counter', get('controllin_tag', 'style') ? '◆ Controllin' : '[Controllin]');
      tag.style.color = get('controllin_tag', 'color');
      return tag;
    },
    custom_fog: () => {
      const fog = make('div', 'mp-fog');
      fog.style.background = get('custom_fog', 'custom') ? get('custom_fog', 'color') : '#a8b1a0';
      fog.style.opacity = get('custom_fog', 'intensity') / 220;
      return fog;
    },
    weather: () => {
      const rain = make('div', 'mp-weather');
      const mode = get('weather', 'mode');
      rain.dataset.weather = mode;
      rain.style.opacity = mode ? get('weather', 'rain') / 100 : 1;
      return rain;
    },
    low_hp: () => {
      const shade = make('div', 'mp-low-hp');
      shade.style.color = get('low_hp', 'color');
      shade.style.opacity = get('low_hp', 'intensity') / 100;
      shade.style.setProperty('--shade', (14 + get('low_hp', 'size') * .85) + 'px');
      return shade;
    },
    hit_color: () => {
      const target = make('div', 'mp-hit-sample');
      target.style.background = get('hit_color', 'color');
      target.style.opacity = get('hit_color', 'strength') / 100;
      return target;
    },
    music_player: demoMusicPlayer,
    perf_engine: demoPerfEngine,
    replay: demoReplay,
  };

  function refreshSample() {
    const sample = detail.querySelector('.mp-sample');
    if (!sample || !sampleFor[selected]) return;
    if (selected === 'gamepad_viewer' && sampleCanvas?.isConnected) {
      sampleCanvas.style.opacity = get(selected, 'opacity');
      sampleCanvas.style.width = Math.min(200, 94 * get(selected, 'size')) + 'px';
      return;
    }
    const item = sampleFor[selected]();
    if (selected !== 'low_hp' && selected !== 'controllin_tag' && selected !== 'gamepad_viewer' && selected !== 'music_player' && selected !== 'perf_engine' && selected !== 'replay') {
      item.style.fontSize = (get(selected, 'size') ?? 1) + 'em';
    }
    if (selected === 'gamepad_viewer') item.style.width = Math.min(200, 94 * get(selected, 'size')) + 'px';
    sample.replaceChildren(item);
  }

  function renderHud() {
    detail.append(titleBlock(tr('Редактор HUD|HUD editor'),
      tr('Перетаскивай включённые элементы или двигай их стрелками. Позиции сохраняются в браузере.|Drag enabled overlays or move them with the arrow keys. Positions are saved in this browser.')));
    const stage = make('div', 'mp-hud-stage');
    stage.setAttribute('aria-label', tr('Демонстрация HUD|HUD demonstration'));
    const cornerPositions = [[16, 16], [84, 16], [16, 82], [84, 82]];
    for (const [id, fallback] of Object.entries(defaultHud)) {
      if (!state.enabled[id]) continue;
      const module = modules.find(item => item.id === id);
      const tile = make('button', 'mp-hud-tile');
      tile.type = 'button';
      tile.setAttribute('aria-label', module.name);
      tile.append(sampleFor[id]());
      const start = state.hud[id] || (Object.hasOwn(state.values[id], 'corner') ? cornerPositions[get(id, 'corner')] : fallback);
      let [x, y] = start;
      const move = (left, top) => {
        x = clamp(left, 8, 92);
        y = clamp(top, 8, 92);
        tile.style.left = x + '%';
        tile.style.top = y + '%';
        state.hud[id] = [x, y];
      };
      tile.style.left = x + '%';
      tile.style.top = y + '%';
      tile.style.fontSize = (get(id, 'size') ?? 1) + 'em';
      let drag;
      tile.addEventListener('pointerdown', event => {
        if (event.button !== 0) return;
        const rect = stage.getBoundingClientRect();
        drag = { id: event.pointerId, x, y, px: event.clientX, py: event.clientY, rect };
        tile.setPointerCapture(event.pointerId);
      });
      tile.addEventListener('pointermove', event => {
        if (drag?.id !== event.pointerId) return;
        move(drag.x + (event.clientX - drag.px) / drag.rect.width * 100,
          drag.y + (event.clientY - drag.py) / drag.rect.height * 100);
      });
      tile.addEventListener('lostpointercapture', () => { drag = null; save(); });
      tile.addEventListener('keydown', event => {
        const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
        if (!delta) return;
        event.preventDefault();
        const step = event.shiftKey ? 5 : 1;
        move(x + delta[0] * step, y + delta[1] * step);
        save();
      });
      stage.append(tile);
    }
    if (!stage.childElementCount) stage.append(make('p', 'mp-empty', tr('Включи HUD-модуль, чтобы разместить его здесь.|Enable a HUD module to place it here.')));
    const reset = button(tr('Сбросить позиции|Reset positions'), 'mp-action', () => {
      state.hud = {};
      save();
      renderDetail();
      detail.querySelector('.mp-action').focus();
    });
    detail.append(stage, reset);
  }

  function render() {
    root.dataset.page = page;
    list.hidden = page !== 'modules';
    search.placeholder = tr('Найти модуль|Find a module');
    search.setAttribute('aria-label', search.placeholder);
    hudButton.textContent = tr('Редактор HUD|HUD editor');
    hudButton.setAttribute('aria-pressed', String(page === 'hud'));
    if (proPill) {
      proPill.classList.toggle('is-active', showPro);
      proPill.textContent = showPro ? 'PRO' : 'PRO · 267.67 ₽';
    }
    updateVisibility();
    renderCategories();
    if (page === 'modules') renderList();
    renderDetail();
    setAppearance();
    startPreview();
  }

  if (proPill) proPill.addEventListener('click', openPro);
  hudButton.addEventListener('click', () => changePage(page === 'hud' ? 'modules' : 'hud'));
  visibilityButton.addEventListener('click', () => demo.classList.contains('expanded') ? expandPreview(false) : toggleVisibility());
  root.querySelector('[data-preview-eject]').addEventListener('click', () => { if (!collapsed) toggleVisibility(); });
  const grip = root.querySelector('.mp-grip');
  let offset = [0, 0];
  let drag;
  grip.addEventListener('pointerdown', event => {
    if (event.button !== 0 || window.innerWidth <= 680) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, base: offset, rect: root.getBoundingClientRect() };
    grip.setPointerCapture(event.pointerId);
  });
  grip.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    const { rect, base } = drag;
    const limit = Math.max(0, (window.innerWidth - rect.width) / 2);
    offset = [clamp(base[0] + event.clientX - drag.x, -limit, limit), clamp(base[1] + event.clientY - drag.y, -26, 26)];
    root.style.setProperty('--mp-drag-x', offset[0] + 'px');
    root.style.setProperty('--mp-drag-y', offset[1] + 'px');
  });
  grip.addEventListener('lostpointercapture', () => { drag = null; });
  search.addEventListener('input', () => {
    if (collapsed) {
      toggleVisibility();
      search.focus();
    }
    page = 'modules';
    listContent.scrollTop = 0;
    render();
  });
  root.addEventListener('keydown', event => {
    if (capture) {
      if (event.key === 'Tab') { capture.cancel(); return; }
      event.preventDefault();
      if (event.key === 'Escape') capture.cancel();
      else capture.assign(['Delete', 'Backspace'].includes(event.key) ? '' : event.key);
      return;
    }
    if (event.target.matches('input, select, textarea') || event.altKey || event.metaKey || event.ctrlKey) return;
    if (!event.repeat && ['F12', 'Insert', get('menu_settings', 'key')].includes(event.key)) {
      event.preventDefault();
      toggleVisibility();
      return;
    }
    if (event.key === '/') {
      event.preventDefault();
      search.focus();
      return;
    }
    if (event.key === 'Tab' && event.target.matches('[data-module]')) {
      event.preventDefault();
      sectionStep(event.shiftKey ? -1 : 1);
      return;
    }
    const cards = [...listContent.querySelectorAll('[data-module]')];
    const direction = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (page === 'modules' && direction && cards.includes(event.target)) {
      const count = get('menu_settings', 'layout') && ['ArrowUp', 'ArrowDown'].includes(event.key)
        ? Math.max(1, getComputedStyle(listContent.querySelector('.mp-rows')).gridTemplateColumns.split(' ').length) : 1;
      const next = cards[clamp(cards.indexOf(event.target) + direction * count, 0, cards.length - 1)];
      event.preventDefault();
      next.focus();
      next.click();
      return;
    }
    if (page === 'modules' && event.key === 'Enter' && event.target.matches('[data-module]')) {
      const module = modules.find(item => item.id === event.target.dataset.module);
      if (module.access !== 'settings' && module.access !== 'soon') {
        event.preventDefault();
        toggleModule(module);
        return;
      }
    }
    if (event.key === ' ' && event.target.matches('.mp-sample')) event.preventDefault();
    markKey(event.key, true);
    if (event.repeat || (event.key === 'Enter' && event.target.matches('button')) || event.defaultPrevented) return;
    for (const module of modules) {
      if (state.binds[module.id]?.toLowerCase() === event.key.toLowerCase()) toggleModule(module);
    }
  });
  window.addEventListener('keyup', event => markKey(event.key, false));
  window.addEventListener('blur', () => {
    for (const key of pressedKeys) markKey(key, false);
  });

  function markKey(key, pressed) {
    if (!key) return;
    const name = key === ' ' ? 'Space' : key.length === 1 ? key.toUpperCase() : key;
    if (pressed) pressedKeys.add(name);
    else pressedKeys.delete(name);
    for (const cap of root.querySelectorAll('[data-keycap]')) {
      if (cap.dataset.keycap === name) cap.classList.toggle('is-pressed', pressed);
    }
  }

  let activeOnScreen = !('IntersectionObserver' in window);
  let openedOnScreen = false;
  function onScreen() {
    if (collapsed) return;
    if (!reducedMotion.matches && !motionBuffer && !motionLoading) {
      motionLoading = true;
      const load = location.protocol === 'file:' ? new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'menu-preview-motion.js';
        script.onload = () => {
          try {
            const bytes = atob(window.controllinMotion);
            const buffer = new Uint8Array(bytes.length);
            for (let i = 0; i < bytes.length; ++i) buffer[i] = bytes.charCodeAt(i);
            resolve(buffer.buffer);
          } catch (error) { reject(error); }
          finally { delete window.controllinMotion; script.remove(); }
        };
        script.onerror = reject;
        document.head.append(script);
      }) : fetch('menu-preview-121-motion.bin').then(res => {
        if (!res.ok) throw Error(String(res.status));
        return res.arrayBuffer();
      });
      load.then(buf => {
          motionBuffer = buf;
        })
        .catch(() => announce('Preview animations unavailable'))
        .finally(() => { motionLoading = false; });
    }
    if (openedOnScreen) return;
    openedOnScreen = true;
    startPreview();
  }
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      activeOnScreen = entry.isIntersecting;
      if (activeOnScreen) onScreen();
    }).observe(root);
  }
  reducedMotion.addEventListener('change', () => { if (activeOnScreen) onScreen(); });
  let previousPad = [];
  let lastStart = -Infinity;
  function frame(now) {
    if (activeOnScreen) {
      const pad = Array.from(navigator.getGamepads?.() || []).find(candidate => candidate?.mapping === 'standard');
      if (pad) {
        const down = index => !!pad.buttons[index]?.pressed;
        const hit = index => down(index) && !previousPad[index];
        if (hit(9)) {
          if (get('menu_settings', 'start') && now - lastStart < 450) {
            if (root.contains(document.activeElement) || collapsed) toggleVisibility();
            if (!collapsed) categoryNav.querySelector('[aria-pressed="true"]')?.focus();
            lastStart = -Infinity;
          } else lastStart = now;
        }
        if (root.contains(document.activeElement)) {
          if (hit(4)) sectionStep(-1);
          if (hit(5)) sectionStep(1);
          const focus = document.activeElement;
          const controls = [...root.querySelectorAll('button, input:not([type="file"]), select, summary')]
            .filter(node => node.getClientRects().length);
          const step = hit(12) || hit(14) ? -1 : hit(13) || hit(15) ? 1 : 0;
          if ((hit(14) || hit(15)) && focus.matches('input[type="range"], select')) {
            if (focus.type === 'range') {
              if (step > 0) focus.stepUp(); else focus.stepDown();
              focus.dispatchEvent(new Event('input'));
            } else {
              focus.selectedIndex = clamp(focus.selectedIndex + step, 0, focus.options.length - 1);
              focus.dispatchEvent(new Event('change'));
            }
          } else if (step && controls.length) {
            controls[clamp(controls.indexOf(focus) + step, 0, controls.length - 1)].focus();
          }
          if (hit(0) && focus.matches('button, input[type="checkbox"], summary')) focus.click();
          if (hit(1)) categoryNav.querySelector('[aria-pressed="true"]')?.focus();
          if (!collapsed && Math.abs(pad.axes[3]) > .25) {
            (detail.contains(focus) || page !== 'modules' ? detail : listContent).scrollTop += pad.axes[3] * 7;
          }
        }
        previousPad = pad.buttons.map(item => item.pressed);
      } else previousPad = [];
      if (!collapsed && sampleCanvas?.isConnected) {
        window.paintControllinGamepad?.(sampleCanvas, get('gamepad_viewer', 'skin'), now, state.values.gamepad_viewer);
      }
      if (!collapsed && page === 'modules') paintModuleMotion(now);
    }
    requestAnimationFrame(frame);
  }

  const demo = root.closest('.demo');
  const expand = demo.querySelector('.expand');
  function expandPreview(open) {
    demo.classList.toggle('expanded', open);
    expand.setAttribute('aria-expanded', String(open));
    if (open && collapsed) toggleVisibility();
    root.style.setProperty('--mp-drag-x', '0px');
    root.style.setProperty('--mp-drag-y', '0px');
    offset = [0, 0];
    if (!open && location.hash === '#menu-preview') history.replaceState(null, '', '#top');
  }
  expand.addEventListener('click', () => expandPreview(!demo.classList.contains('expanded')));
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !root.querySelector('dialog[open]')) expandPreview(false);
  });
  window.addEventListener('hashchange', () => expandPreview(location.hash === '#menu-preview'));
  root.querySelectorAll('.servers button').forEach(play => play.addEventListener('click', () => {
    const host = play.parentNode.querySelector('code').textContent;
    announce((document.documentElement.lang === 'ru' ? 'Демо · Адрес для подключения в Minecraft: ' : 'Demo · Connect in Minecraft: ') + host);
  }));
  root.querySelector('.diagnostics').addEventListener('toggle', event => {
    event.currentTarget.querySelector('output').textContent = 'Web preview · ' + modules.length + ' modules · ' + Object.values(state.enabled).filter(Boolean).length + ' enabled';
  });
  root.hidden = false;
  render();
  const openPreview = () => {
    if (['', '#top', '#menu-preview'].includes(location.hash) && collapsed) toggleVisibility();
  };
  window.addEventListener('hashchange', openPreview);
  document.querySelectorAll('a[href="#menu-preview"]').forEach(link => link.addEventListener('click', openPreview));
  openPreview();
  if (location.hash === '#menu-preview') expandPreview(true);
  if (activeOnScreen) onScreen();
  requestAnimationFrame(frame);
})();
