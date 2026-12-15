/* latar animasi atom: titik bergerak pelan, saling terhubung bila berdekatan, sebagian punya elektron mengorbit */
(() => {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const make = (host, fixed, rgb, alpha) => {
    const cv = document.createElement("canvas");
    cv.className = "atoms" + (fixed ? " fixed" : "");
    cv.setAttribute("aria-hidden", "true");
    host.prepend(cv);
    const cx = cv.getContext("2d");
    let w = 0, h = 0, dpr = 1, nodes = [], last = 0, run = false;
    const size = () => {
      const r = host.getBoundingClientRect(); dpr = Math.min(devicePixelRatio || 1, 2);
      w = fixed ? innerWidth : r.width; h = fixed ? innerHeight : r.height;
      if (!w || !h) return false;
      cv.width = w * dpr; cv.height = h * dpr; cx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.max(14, Math.min(46, Math.round(w * h / 26000)));
      while (nodes.length < n) nodes.push({ x: Math.random() * w, y: Math.random() * h, vx: (Math.random() - .5) * .28, vy: (Math.random() - .5) * .28,
        r: 2 + Math.random() * 2.5, orb: Math.random() < .3 ? 10 + Math.random() * 10 : 0, a: Math.random() * 6.28, sp: (.6 + Math.random()) * (Math.random() < .5 ? -1 : 1) });
      nodes.length = n; return true;
    };
    const col = o => `rgba(${rgb},${o})`;
    const draw = dt => {
      cx.clearRect(0, 0, w, h);
      for (const p of nodes) {
        p.x += p.vx * dt * 60; p.y += p.vy * dt * 60; p.a += p.sp * dt;
        if (p.x < -30) p.x = w + 30; else if (p.x > w + 30) p.x = -30;
        if (p.y < -30) p.y = h + 30; else if (p.y > h + 30) p.y = -30;
      }
      cx.lineWidth = 1;
      for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i], b = nodes[j], d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d < 150) { cx.strokeStyle = col(alpha * .6 * (1 - d / 150)); cx.beginPath(); cx.moveTo(a.x, a.y); cx.lineTo(b.x, b.y); cx.stroke(); }
      }
      for (const p of nodes) {
        if (p.orb) {
          cx.strokeStyle = col(alpha * .5); cx.beginPath(); cx.arc(p.x, p.y, p.orb, 0, 6.283); cx.stroke();
          cx.fillStyle = col(alpha * 1.3); cx.beginPath(); cx.arc(p.x + Math.cos(p.a) * p.orb, p.y + Math.sin(p.a) * p.orb, 1.8, 0, 6.283); cx.fill();
        }
        cx.fillStyle = col(alpha); cx.beginPath(); cx.arc(p.x, p.y, p.r, 0, 6.283); cx.fill();
      }
    };
    const frame = t => {
      if (!run) return;
      requestAnimationFrame(frame);
      if (t - last < 33) return;                       // maksimal sekitar 30 fps
      const dt = Math.min((t - last) / 1000, .1); last = t; draw(dt);
    };
    const start = () => {
      if (run || still || document.hidden || !host.offsetParent && !fixed) return;
      run = true; last = performance.now(); requestAnimationFrame(frame);
    };
    const stop = () => { run = false; };
    if (size()) draw(0);
    addEventListener("resize", () => { if (size()) { if (!run) draw(0); } });
    document.addEventListener("visibilitychange", () => document.hidden ? stop() : start());
    // jalan hanya bila latarnya terlihat (login tersembunyi setelah masuk)
    new IntersectionObserver(e => { if (e[0].isIntersecting) { size(); start(); } else stop(); }).observe(fixed ? document.body : host);
  };
  const hero = document.querySelector("#login .hero");
  if (hero) make(hero, false, "255,255,255", .5);
  make(document.body, true, "0,120,176", .22);
})();
