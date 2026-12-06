// Only the inner data container should scroll. iOS can nevertheless move the
// outer page when restoring a standalone app's portrait viewport.
export function resetOuterPageScroll(win = window, doc = document) {
  win.scrollTo({ left: 0, top: 0, behavior: "instant" });
  for (const root of new Set([doc.scrollingElement, doc.documentElement, doc.body])) {
    if (!root) continue;
    if (root.scrollTop !== 0) root.scrollTop = 0;
    if (root.scrollLeft !== 0) root.scrollLeft = 0;
  }
}

export function watchStandaloneViewport() {
  let frame = null;
  const schedule = () => {
    if (frame !== null) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      resetOuterPageScroll();
    });
  };
  window.addEventListener("resize", schedule);
  window.addEventListener("orientationchange", schedule);
  window.addEventListener("pageshow", schedule);
  screen.orientation?.addEventListener("change", schedule);
  window.visualViewport?.addEventListener("resize", schedule);
  // Catch a delayed outer-page shift without reacting to data-container scroll.
  window.addEventListener("scroll", () => {
    if (window.scrollX !== 0 || window.scrollY !== 0) schedule();
  }, { passive: true });
  schedule();
}
