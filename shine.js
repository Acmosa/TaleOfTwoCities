// The stamps are foil: the light moves with the pointer, or with the page as it scrolls.
(() => {
  const foils = [...document.querySelectorAll(".foil")];
  if (!foils.length || matchMedia("(prefers-reduced-motion:reduce)").matches) return;
  let px = innerWidth * 0.6, py = innerHeight * 0.3, queued = false;
  const paint = () => { queued = false;
    for (const f of foils) { const r = f.getBoundingClientRect(); if (r.bottom < -50 || r.top > innerHeight + 50) continue;
      f.style.setProperty("--x", ((px - r.left - r.width / 2) / innerWidth * 100).toFixed(1));
      f.style.setProperty("--y", ((py - r.top - r.height / 2) / innerHeight * 100).toFixed(1)); } };
  const ask = () => { if (!queued) { queued = true; requestAnimationFrame(paint); } };
  addEventListener("pointermove", (e) => { px = e.clientX; py = e.clientY; ask(); }, { passive: true });
  addEventListener("scroll", ask, { passive: true }); ask();
})();
