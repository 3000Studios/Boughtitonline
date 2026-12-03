/* V3 Wallpaper — BoughtItOnline (procedural, self-authored, $0)
   Per-template canvas scenes behind store content. No external assets.
   - DPR capped at 1.5, pauses when tab hidden or canvas offscreen.
   - prefers-reduced-motion: draws one static frame, no animation loop.
   - Pointer gives gentle parallax (all scenes) and a studio glow (product). */
(function () {
  'use strict';
  var canvas = document.getElementById('v3-wallpaper-canvas');
  if (!canvas || !canvas.getContext) return;
  var scene = canvas.getAttribute('data-v3-scene') || 'page';
  var ctx = canvas.getContext('2d');
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var W = 0, H = 0, DPR = 1, raf = 0, running = false, t = 0;
  var pointer = { x: 0.5, y: 0.5, gx: 0.5, gy: 0.5 };

  var PALETTES = {
    index:      { a: 'rgba(13,148,136,',  b: 'rgba(217,119,6,' },
    collection: { a: 'rgba(219,39,119,',  b: 'rgba(202,138,4,' },
    product:    { a: 'rgba(180,120,20,',  b: 'rgba(146,104,52,' },
    cart:       { a: 'rgba(5,150,105,',   b: 'rgba(37,99,235,' },
    page:       { a: 'rgba(101,120,80,',  b: 'rgba(168,138,92,' },
    search:     { a: 'rgba(37,99,235,',   b: 'rgba(124,58,237,' }
  };
  var pal = PALETTES[scene] || PALETTES.page;

  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 1.5);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (reduced) draw(0);
  }

  function parcel(x, y, s, r, alpha) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(r);
    ctx.strokeStyle = pal.a + alpha + ')'; ctx.lineWidth = 1.4;
    ctx.strokeRect(-s / 2, -s / 2, s, s);
    ctx.beginPath(); ctx.moveTo(-s / 2, 0); ctx.lineTo(s / 2, 0);
    ctx.moveTo(0, -s / 2); ctx.lineTo(0, s / 2); ctx.stroke();
    ctx.restore();
  }
  function tag(x, y, s, r, alpha) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(r);
    ctx.strokeStyle = pal.b + alpha + ')'; ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(-s / 2, -s / 3); ctx.lineTo(s / 4, -s / 3); ctx.lineTo(s / 2, 0);
    ctx.lineTo(s / 4, s / 3); ctx.lineTo(-s / 2, s / 3); ctx.closePath(); ctx.stroke();
    ctx.beginPath(); ctx.arc(-s / 4, 0, s / 12, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }

  function draw(time) {
    t = time * 0.001;
    ctx.clearRect(0, 0, W, H);
    var px = (pointer.gx - 0.5) * 14, py = (pointer.gy - 0.5) * 10;
    var i, x, y;

    if (scene === 'index') {
      /* Delivery-route dotted paths */
      ctx.strokeStyle = pal.a + '0.28)'; ctx.lineWidth = 1.4; ctx.setLineDash([2, 9]);
      for (var rIdx = 0; rIdx < 3; rIdx++) {
        ctx.beginPath();
        var baseY = H * (0.22 + rIdx * 0.27);
        ctx.moveTo(-20, baseY);
        ctx.bezierCurveTo(W * 0.3, baseY - 70 + Math.sin(t * 0.3 + rIdx) * 12, W * 0.7, baseY + 70, W + 20, baseY - 20);
        ctx.lineDashOffset = -t * 22; ctx.stroke();
      }
      ctx.setLineDash([]);
      for (i = 0; i < 9; i++) {
        x = ((i * 173 + t * (6 + (i % 3) * 3)) % (W + 120)) - 60 + px * (0.4 + (i % 3) * 0.3);
        y = (i * 131) % Math.max(H, 1) + Math.sin(t * 0.6 + i) * 9 + py;
        parcel(x, y, 26 + (i % 4) * 9, Math.sin(t * 0.25 + i) * 0.35, 0.20);
      }
    } else if (scene === 'collection') {
      /* Product-grid light sweep + price-tag shapes */
      var sweepX = ((t * 60) % (W + 420)) - 210;
      var grad = ctx.createLinearGradient(sweepX - 180, 0, sweepX + 180, 0);
      grad.addColorStop(0, pal.a + '0)'); grad.addColorStop(0.5, pal.a + '0.07)'); grad.addColorStop(1, pal.a + '0)');
      ctx.fillStyle = grad; ctx.fillRect(sweepX - 180, 0, 360, H);
      ctx.strokeStyle = pal.a + '0.10)'; ctx.lineWidth = 1;
      for (x = 40; x < W; x += 120) { ctx.beginPath(); ctx.moveTo(x + px * 0.3, 0); ctx.lineTo(x + px * 0.3, H); ctx.stroke(); }
      for (i = 0; i < 8; i++) {
        tag((i * 211) % Math.max(W, 1) + px, (i * 157) % Math.max(H, 1) + Math.sin(t * 0.5 + i) * 7 + py, 30 + (i % 3) * 8, -0.5 + Math.sin(t * 0.3 + i) * 0.12, 0.22);
      }
    } else if (scene === 'product') {
      /* Soft studio showcase glow that follows the pointer */
      pointer.gx += (pointer.x - pointer.gx) * 0.045;
      pointer.gy += (pointer.y - pointer.gy) * 0.045;
      var gx = pointer.gx * W, gy = pointer.gy * H;
      var glow = ctx.createRadialGradient(gx, gy, 0, gx, gy, Math.max(W, H) * 0.45);
      glow.addColorStop(0, pal.a + '0.16)'); glow.addColorStop(0.5, pal.b + '0.05)'); glow.addColorStop(1, pal.a + '0)');
      ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = pal.b + '0.20)';
      for (i = 1; i <= 3; i++) {
        ctx.beginPath(); ctx.arc(gx, gy, i * 90 + Math.sin(t * 0.7 + i) * 6, 0, Math.PI * 2); ctx.stroke();
      }
    } else if (scene === 'cart') {
      /* Receipt / checkout lines, extra subtle, slow downward drift */
      ctx.lineWidth = 1.2;
      for (i = 0; i < 12; i++) {
        y = ((i * 74 + t * 9) % (H + 80)) - 40;
        var wLine = 120 + (i % 4) * 70;
        x = (i % 2 === 0) ? W * 0.08 : W * 0.92 - wLine;
        ctx.strokeStyle = pal.a + '0.16)';
        ctx.setLineDash(i % 3 === 0 ? [10, 6] : []);
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + wLine, y); ctx.stroke();
      }
      ctx.setLineDash([]);
    } else if (scene === 'search') {
      /* Calm drift + faint query rings */
      for (i = 0; i < 14; i++) {
        x = (i * 173) % Math.max(W, 1) + Math.sin(t * 0.22 + i * 1.7) * 16 + px;
        y = (i * 119) % Math.max(H, 1) + Math.cos(t * 0.18 + i) * 12 + py;
        ctx.fillStyle = pal.a + '0.20)'; ctx.beginPath(); ctx.arc(x, y, 2.2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.strokeStyle = pal.b + '0.16)';
      for (i = 1; i <= 3; i++) {
        ctx.beginPath(); ctx.arc(W * 0.82 + px, H * 0.24 + py, i * 46 + Math.sin(t * 0.4 + i) * 4, 0, Math.PI * 2); ctx.stroke();
      }
    } else {
      /* page / default: calm neutral drift */
      for (i = 0; i < 16; i++) {
        x = (i * 149) % Math.max(W, 1) + Math.sin(t * 0.2 + i * 2.1) * 18 + px;
        y = (i * 103) % Math.max(H, 1) + Math.cos(t * 0.16 + i) * 13 + py;
        ctx.fillStyle = (i % 2 ? pal.a : pal.b) + '0.18)';
        ctx.beginPath(); ctx.arc(x, y, 2 + (i % 3), 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  function loop(time) {
    if (!running) return;
    draw(time);
    raf = window.requestAnimationFrame(loop);
  }
  function start() {
    if (running || reduced) return;
    running = true; raf = window.requestAnimationFrame(loop);
  }
  function stop() { running = false; if (raf) window.cancelAnimationFrame(raf); }

  window.addEventListener('resize', resize, { passive: true });
  window.addEventListener('pointermove', function (e) {
    pointer.x = e.clientX / Math.max(W, 1); pointer.y = e.clientY / Math.max(H, 1);
    if (scene !== 'product') { pointer.gx = pointer.x; pointer.gy = pointer.y; }
    if (reduced) draw(0);
  }, { passive: true });
  document.addEventListener('visibilitychange', function () { document.hidden ? stop() : start(); });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) { entries[0].isIntersecting ? start() : stop(); }).observe(canvas);
  }
  resize();
  if (reduced) draw(0); else start();
})();
