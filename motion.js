// motion.js: movement layer. Owned by the motion pass.
// 1. Arrival of the first screen  2. One-time scroll reveals
// 3. Card lean toward the pointer  4. Background / watermark parallax
(() => {
  // ---- Dials ----
  const STAGGER_MS = 65;      // gap between neighbours arriving together
  const STAGGER_CAP = 6;      // later items share the last delay
  const TILT_DEG = 1.8;       // keep at 3 or less (Labrinth brand spec)
  const PHOTO_PX = 9;         // background photo travel, moves against the pointer
  const MARK_PX = 3;          // watermark travel, moves with the pointer

  const REVEAL = '.section-head > *, .card, .about-portrait, .about-links > li, .contact-email';

  const root = document.documentElement;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');

  if (reduced.matches || !('IntersectionObserver' in window)) return;

  // =====================================================
  // Reveals. Only elements marked .mo-wait are ever hidden.
  // =====================================================
  const waiting = new Set();
  const small = window.matchMedia('(max-width: 760px)').matches;
  const stagger = small ? 40 : STAGGER_MS;

  const show = (el) => {             // no animation
    waiting.delete(el);
    observer.unobserve(el);
    el.classList.remove('mo-wait');
  };

  const play = (el, i) => {          // animate once, then clean up
    show(el);
    const delay = Math.min(i, STAGGER_CAP) * stagger;
    el.style.setProperty('--mo-delay', delay + 'ms');
    el.classList.add('mo-in');
    const done = () => {
      el.classList.remove('mo-in');
      el.style.removeProperty('--mo-delay');
      el.removeEventListener('animationend', onEnd);
      clearTimeout(timer);
    };
    const onEnd = (e) => {
      if (e.target === el && e.animationName.startsWith('mo-')) done();
    };
    const timer = setTimeout(done, delay + 1200);
    el.addEventListener('animationend', onEnd);
  };

  const showAll = () => [...waiting].forEach(show);

  let observerAlive = false;
  const observer = new IntersectionObserver((entries) => {
    observerAlive = true;
    let i = 0;
    entries.forEach((e) => {
      if (!waiting.has(e.target)) return;
      if (e.isIntersecting) play(e.target, i++);
      else if (e.boundingClientRect.bottom < 0) show(e.target); // already scrolled past
    });
  }, { rootMargin: '0px 0px -7% 0px' });

  // If the browser has already painted, hiding the first screen would flash.
  const painted = performance.getEntriesByType('paint').length > 0;
  const vh = window.innerHeight;
  const items = [...document.querySelectorAll(REVEAL)].map((el) => {
    const r = el.getBoundingClientRect();
    return { el, inView: r.top < vh && r.bottom > 0, above: r.bottom <= 0 };
  });

  root.classList.add('motion-ready');
  let first = 0;
  items.forEach(({ el, inView, above }) => {
    if (above) return;
    if (inView) {
      if (!painted) play(el, first++);
      return;
    }
    el.classList.add('mo-wait');
    waiting.add(el);
    observer.observe(el);
  });

  const photo = document.querySelector('.photo-bg');
  if (photo && !painted) {
    photo.classList.add('mo-settle');
    setTimeout(() => photo.classList.remove('mo-settle'), 1300);
  }

  // ---- Safety nets: nothing may stay hidden ----
  // The observer never reported: show everything.
  // Counted only while the page is visible: a tab opened in the background gets
  // no observer callbacks until it is looked at, and should still reveal then.
  const armNet = () => setTimeout(() => { if (!observerAlive) showAll(); }, 2000);
  if (document.visibilityState === 'visible') armNet();
  else {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      document.removeEventListener('visibilitychange', onVisible);
      armNet();
    };
    document.addEventListener('visibilitychange', onVisible);
  }
  // (No timed hard stop: it would cancel the reveals for anyone who reads the
  // first screen before scrolling. The checks above and below cover the failures.)
  // Once scrolling rests, reveal anything on screen the observer margin left out.
  let idle = 0;
  const sweep = () => {
    if (!waiting.size) { window.removeEventListener('scroll', onScroll); return; }
    let i = 0;
    [...waiting].forEach((el) => {
      if (el.getBoundingClientRect().top < window.innerHeight) play(el, i++);
    });
  };
  const onScroll = () => { clearTimeout(idle); idle = setTimeout(sweep, 160); };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('beforeprint', showAll);
  // Keyboard focus must never land on something invisible.
  document.addEventListener('focusin', (e) => {
    waiting.forEach((el) => { if (el.contains(e.target)) show(el); });
  });

  // =====================================================
  // Pointer depth: mouse only
  // =====================================================
  const pointerOn = () => finePointer.matches && !reduced.matches;
  const clamp = (n) => Math.max(-1, Math.min(1, n));

  // Card lean. One rect read per frame at most; CSS transitions smooth it.
  document.querySelectorAll('.card').forEach((card) => {
    let raf = 0, x = 0, y = 0;
    card.style.setProperty('--tilt-max', TILT_DEG + 'deg');
    card.classList.add('mo-tilt');
    card.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch' || !pointerOn()) return;
      x = e.clientX; y = e.clientY;
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const r = card.getBoundingClientRect();
        card.style.setProperty('--tilt-x', clamp((x - r.left) / r.width * 2 - 1).toFixed(3));
        card.style.setProperty('--tilt-y', clamp((y - r.top) / r.height * 2 - 1).toFixed(3));
      });
    }, { passive: true });
  });

  // Ambient parallax: photo and watermarks part slightly. The loop sleeps when settled.
  const marks = document.querySelector('.watermarks');
  let tx = 0, ty = 0, cx = 0, cy = 0, loop = 0;

  const place = () => {
    if (photo) photo.style.translate = `${(-cx * PHOTO_PX).toFixed(2)}px ${(-cy * PHOTO_PX).toFixed(2)}px`;
    if (marks) marks.style.translate = `${(cx * MARK_PX).toFixed(2)}px ${(cy * MARK_PX).toFixed(2)}px`;
  };
  const step = () => {
    cx += (tx - cx) * 0.06;
    cy += (ty - cy) * 0.06;
    const settled = Math.abs(tx - cx) + Math.abs(ty - cy) < 0.002;
    if (settled) { cx = tx; cy = ty; }
    place();
    loop = settled ? 0 : requestAnimationFrame(step);
  };
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch' || !pointerOn()) return;
    tx = clamp(e.clientX / window.innerWidth * 2 - 1);
    ty = clamp(e.clientY / window.innerHeight * 2 - 1);
    if (!loop) loop = requestAnimationFrame(step);
  }, { passive: true });

  // Reduced motion switched on mid-visit: show everything and stand still.
  reduced.addEventListener?.('change', () => {
    if (!reduced.matches) return;
    showAll();
    cancelAnimationFrame(loop);
    loop = tx = ty = cx = cy = 0;
    place();
  });
})();
