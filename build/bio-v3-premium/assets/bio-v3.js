/* Bought It Online — V3 Living Store engine (UWS-4.0). Original work, 3000 Studios.
   Motion + sound controls, living wallpaper, reveals, tilt, hero/card video, anthem player. */
(() => {
  const doc = document.documentElement;
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } },
  };
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
  let motion = store.get('bio-motion', reduced.matches ? 'off' : 'on') === 'on';
  const cfg = window.BIO_V3 || {};

  function applyMotion() {
    doc.classList.toggle('bio-on', motion);
    doc.classList.toggle('bio-off', !motion);
    document.querySelectorAll('[data-bio-motion]').forEach((b) => b.setAttribute('aria-pressed', String(!motion)));
    document.dispatchEvent(new CustomEvent('bio:motion', { detail: { motion } }));
  }
  doc.classList.add('bio-js');
  applyMotion();

  /* ---------------- sound: the Bought It Online Dot Com anthem ---------------- */
  const audio = new Audio();
  audio.preload = 'none';
  audio.loop = true;
  audio.src = cfg.song || '';
  let soundOn = false;
  let ctx = null;
  let analyser = null;
  function setupAnalyser() {
    if (analyser || !window.AudioContext) return;
    try { if (new URL(audio.src, location.href).origin !== location.origin) return; } catch (e) { return; }
    try {
      ctx = new AudioContext();
      const src = ctx.createMediaElementSource(audio);
      analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      src.connect(analyser);
      analyser.connect(ctx.destination);
    } catch (e) { analyser = null; }
  }
  function syncSoundUi() {
    doc.classList.toggle('bio-sound-on', soundOn);
    document.querySelectorAll('[data-bio-sound]').forEach((b) => {
      b.setAttribute('aria-pressed', String(soundOn));
      b.setAttribute('aria-label', soundOn ? 'Pause the Bought It Online anthem' : 'Play the Bought It Online anthem');
    });
    document.querySelectorAll('.bio-anthem').forEach((a) => a.classList.toggle('is-playing', soundOn));
    document.querySelectorAll('[data-bio-anthem-play]').forEach((b) => {
      b.querySelector('[data-label]') && (b.querySelector('[data-label]').textContent = soundOn ? 'Pause' : 'Play the anthem');
    });
  }
  async function play() {
    if (!audio.src) return;
    setupAnalyser();
    if (ctx && ctx.state === 'suspended') await ctx.resume().catch(() => {});
    const t = parseFloat(store.get('bio-song-t', '0')) || 0;
    if (audio.currentTime === 0 && t > 0) audio.currentTime = t;
    audio.volume = 0.6;
    await audio.play().then(() => { soundOn = true; store.set('bio-sound', 'on'); }).catch(() => { soundOn = false; });
    syncSoundUi();
  }
  function pause() {
    audio.pause();
    soundOn = false;
    store.set('bio-sound', 'off');
    syncSoundUi();
  }
  audio.addEventListener('timeupdate', () => {
    store.set('bio-song-t', String(audio.currentTime));
    const pct = audio.duration ? (audio.currentTime / audio.duration) * 100 : 0;
    document.querySelectorAll('.bio-anthem__bar').forEach((b) => b.style.setProperty('--p', pct + '%'));
    const fmt = (s) => (isFinite(s) ? Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0') : '0:00');
    document.querySelectorAll('[data-bio-cur]').forEach((n) => (n.textContent = fmt(audio.currentTime)));
    document.querySelectorAll('[data-bio-dur]').forEach((n) => (n.textContent = fmt(audio.duration)));
  });
  document.addEventListener('click', (e) => {
    const nx = e.target.closest('[data-bio-next]');
    if (nx) {
      const sec = nx.closest('.shopify-section');
      const target = sec && sec.nextElementSibling;
      if (target) { e.preventDefault(); target.scrollIntoView({ behavior: motion ? 'smooth' : 'auto', block: 'start' }); }
      return;
    }
    const s = e.target.closest('[data-bio-sound], [data-bio-anthem-play]');
    if (s) { e.preventDefault(); soundOn ? pause() : play(); return; }
    const m = e.target.closest('[data-bio-motion]');
    if (m) { motion = !motion; store.set('bio-motion', motion ? 'on' : 'off'); applyMotion(); return; }
    const bar = e.target.closest('.bio-anthem__bar');
    if (bar && audio.duration) {
      const r = bar.getBoundingClientRect();
      audio.currentTime = ((e.clientX - r.left) / r.width) * audio.duration;
    }
  });
  /* Resume across pages only if the visitor turned sound on; browsers may still require a tap. */
  if (store.get('bio-sound', 'off') === 'on') {
    const resume = () => { play(); window.removeEventListener('pointerdown', resume); window.removeEventListener('keydown', resume); };
    audio.preload = 'auto';
    play().then(() => { if (!soundOn) { window.addEventListener('pointerdown', resume, { once: true }); window.addEventListener('keydown', resume, { once: true }); } });
  }
  syncSoundUi();

  /* ---------------- living wallpaper ---------------- */
  const canvas = document.querySelector('.bio-wallpaper');
  if (canvas && canvas.getContext) {
    const g = canvas.getContext('2d');
    let w = 0, h = 0, dpr = 1, parts = [], raf = 0, mx = -1e4, my = -1e4;
    const style = getComputedStyle(doc);
    const colA = () => getComputedStyle(document.body).getPropertyValue('--bio-a').trim() || '#ffd24a';
    const colB = () => getComputedStyle(document.body).getPropertyValue('--bio-b').trim() || '#29e7ff';
    let ca = colA(), cb = colB();
    function size() {
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      w = canvas.clientWidth; h = canvas.clientHeight;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.round(Math.min(110, (w * h) / 16000));
      parts = Array.from({ length: n }, () => ({ x: Math.random() * w, y: Math.random() * h, vx: (Math.random() - .5) * .25, vy: -.1 - Math.random() * .3, r: .6 + Math.random() * 1.8, a: Math.random() < .5 }));
    }
    function frame() {
      g.clearRect(0, 0, w, h);
      for (const p of parts) {
        const dx = p.x - mx, dy = p.y - my, d2 = dx * dx + dy * dy;
        if (d2 < 22000) { const f = (22000 - d2) / 22000; p.vx += (dx / Math.sqrt(d2 + 1)) * f * .35; p.vy += (dy / Math.sqrt(d2 + 1)) * f * .35; }
        p.vx *= .96; p.vy = p.vy * .96 - .012;
        p.x += p.vx; p.y += p.vy;
        if (p.y < -10) { p.y = h + 10; p.x = Math.random() * w; }
        if (p.x < -10) p.x = w + 10; if (p.x > w + 10) p.x = -10;
        g.beginPath(); g.fillStyle = p.a ? ca : cb; g.globalAlpha = .55; g.arc(p.x, p.y, p.r, 0, 6.283); g.fill();
      }
      g.globalAlpha = 1;
      raf = requestAnimationFrame(frame);
    }
    const start = () => { if (!raf && motion && !document.hidden) raf = requestAnimationFrame(frame); };
    const stop = () => { cancelAnimationFrame(raf); raf = 0; };
    size(); start();
    let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(size, 200); }, { passive: true });
    document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
    document.addEventListener('bio:motion', (e) => { if (e.detail.motion) start(); else { stop(); g.clearRect(0, 0, w, h); } });
    window.addEventListener('pointermove', (e) => { mx = e.clientX; my = e.clientY; }, { passive: true });
    setTimeout(() => { ca = colA(); cb = colB(); }, 300);
    void style;
  }

  /* ---------------- cursor light (fine pointers only) ---------------- */
  const light = document.querySelector('.bio-cursor-light');
  if (light && finePointer.matches) {
    let lx = 0, ly = 0, pending = false;
    window.addEventListener('pointermove', (e) => {
      lx = e.clientX; ly = e.clientY;
      if (!pending) { pending = true; requestAnimationFrame(() => { light.style.setProperty('--bio-mx', lx + 'px'); light.style.setProperty('--bio-my', ly + 'px'); pending = false; }); }
    }, { passive: true });
  }

  /* ---------------- scroll state: header glass + hero parallax ---------------- */
  let ticking = false;
  const heroes = () => document.querySelectorAll('.bio-hero__media');
  function onScroll() {
    const y = window.scrollY;
    doc.classList.toggle('bio-scrolled', y > 24);
    if (motion) heroes().forEach((m) => m.style.setProperty('--bio-parallax', Math.min(y * 0.25, 220) + 'px'));
    ticking = false;
  }
  window.addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
  onScroll();

  /* ---------------- hero title split + videos that only run in view ---------------- */
  document.querySelectorAll('[data-bio-split]').forEach((el) => {
    const text = el.textContent.trim();
    el.setAttribute('aria-label', text);
    el.textContent = '';
    [...text].forEach((ch, i) => {
      const s = document.createElement('span');
      s.className = 'bio-ch'; s.style.setProperty('--i', i); s.setAttribute('aria-hidden', 'true'); s.textContent = ch;
      el.appendChild(s);
    });
    const shine = document.createElement('span');
    shine.className = 'bio-shine'; shine.setAttribute('aria-hidden', 'true'); shine.textContent = text;
    el.appendChild(shine);
  });

  const vidIO = 'IntersectionObserver' in window ? new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      const v = en.target;
      if (en.isIntersecting && motion) {
        if (!v.src && v.dataset.src) v.src = v.dataset.src;
        v.play().then(() => v.classList.add('is-playing')).catch(() => {});
      } else { v.pause(); }
    });
  }, { threshold: 0.15 }) : null;
  document.querySelectorAll('video[data-bio-autoplay]').forEach((v) => vidIO && vidIO.observe(v));
  document.addEventListener('bio:motion', (e) => {
    document.querySelectorAll('video[data-bio-autoplay]').forEach((v) => { if (!e.detail.motion) v.pause(); else if (vidIO) { vidIO.unobserve(v); vidIO.observe(v); } });
  });

  /* ---------------- category cards: video preview on hover / in view on touch ---------------- */
  document.querySelectorAll('.bio-card').forEach((card) => {
    const v = card.querySelector('video');
    const on = () => {
      if (!motion || !v) return;
      if (!v.src && v.dataset.src) v.src = v.dataset.src;
      v.play().then(() => card.classList.add('is-live')).catch(() => {});
    };
    const off = () => { if (v) { v.pause(); card.classList.remove('is-live'); } card.style.setProperty('--rx', '0deg'); card.style.setProperty('--ry', '0deg'); };
    card.addEventListener('pointerenter', on);
    card.addEventListener('focus', on);
    card.addEventListener('pointerleave', off);
    card.addEventListener('blur', off);
    card.addEventListener('pointermove', (e) => {
      if (!motion || e.pointerType !== 'mouse') return;
      const r = card.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
      card.style.setProperty('--ry', ((px - .5) * 12).toFixed(2) + 'deg');
      card.style.setProperty('--rx', ((.5 - py) * 10).toFixed(2) + 'deg');
      card.style.setProperty('--gx', (px * 100).toFixed(1) + '%');
      card.style.setProperty('--gy', (py * 100).toFixed(1) + '%');
    });
  });

  /* ---------------- product card tilt + glare (event delegation, mouse only) ---------------- */
  let tiltCard = null;
  document.addEventListener('pointermove', (e) => {
    if (!motion || e.pointerType !== 'mouse') return;
    const c = e.target.closest && e.target.closest('product-card');
    if (tiltCard && tiltCard !== c) { tiltCard.classList.remove('is-tilt'); tiltCard = null; }
    if (!c) return;
    tiltCard = c; c.classList.add('is-tilt');
    const r = c.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
    c.style.setProperty('--ry', ((px - .5) * 9).toFixed(2) + 'deg');
    c.style.setProperty('--rx', ((.5 - py) * 7).toFixed(2) + 'deg');
    c.style.setProperty('--gx', (px * 100).toFixed(1) + '%');
    c.style.setProperty('--gy', (py * 100).toFixed(1) + '%');
  }, { passive: true });

  /* ---------------- scroll reveals ---------------- */
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('is-in'); io.unobserve(en.target); } }), { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    const mark = () => document.querySelectorAll('main h2, main .bio-card, main product-card, main .bio-anthem__wrap, main .collection-card').forEach((el, i) => {
      if (el.classList.contains('bio-reveal') || el.closest('.bio-hero')) return;
      el.classList.add('bio-reveal');
      el.style.transitionDelay = (i % 4) * 70 + 'ms';
      io.observe(el);
    });
    mark();
    new MutationObserver(() => mark()).observe(document.querySelector('main') || document.body, { childList: true, subtree: true });
  }

  /* ---------------- anthem visualizer ---------------- */
  document.querySelectorAll('.bio-anthem__viz').forEach((cv) => {
    const g = cv.getContext('2d');
    let raf = 0;
    const draw = () => {
      const w = cv.clientWidth, h = cv.clientHeight, d = Math.min(window.devicePixelRatio || 1, 1.5);
      if (cv.width !== Math.round(w * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); }
      g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h);
      const n = 48, bw = w / n, t = performance.now() / 1000;
      let data = null;
      if (analyser && soundOn) { data = new Uint8Array(analyser.frequencyBinCount); analyser.getByteFrequencyData(data); }
      for (let i = 0; i < n; i++) {
        const v = data ? data[Math.floor((i / n) * data.length * .8)] / 255 : (.18 + .12 * Math.sin(t * 1.6 + i * .45) * Math.sin(t * .7 + i * .13));
        const bh = 8 + v * h * .7;
        const grd = g.createLinearGradient(0, h, 0, h - bh);
        grd.addColorStop(0, 'rgba(255,210,74,.55)'); grd.addColorStop(.6, 'rgba(41,231,255,.45)'); grd.addColorStop(1, 'rgba(255,79,216,.35)');
        g.fillStyle = grd; g.fillRect(i * bw + 2, h - bh, bw - 4, bh);
      }
      raf = motion && !document.hidden ? requestAnimationFrame(draw) : 0;
    };
    const vio = new IntersectionObserver((en) => { if (en[0].isIntersecting) { if (!raf) raf = requestAnimationFrame(draw); } else { cancelAnimationFrame(raf); raf = 0; } });
    vio.observe(cv);
    document.addEventListener('bio:motion', () => { if (!raf) raf = requestAnimationFrame(draw); });
  });
})();
