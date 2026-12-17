// Preserve the collapse stage, or the distance into the data once collapsed.
export function remapHeaderScroll(top, previous, next) {
  top = Math.max(0, top);
  if (top === 0) return 0;
  if (top >= previous.header) return next.header + top - previous.header;
  if (previous.tabs > 0 && top <= previous.tabs) return top / previous.tabs * next.tabs;
  return next.tabs + (top - previous.tabs) / (previous.header - previous.tabs)
    * (next.header - next.tabs);
}

export function syncHeaderLayout({ main, header, tabs, scroller, nativeTimeline }) {
  const measure = () => ({
    width: header.getBoundingClientRect().width,
    header: header.getBoundingClientRect().height,
    tabs: tabs.getBoundingClientRect().height,
  });
  let layout = measure();
  let top = Math.max(0, scroller.scrollTop);
  let refreshFrame = null;

  scroller.addEventListener("scroll", () => {
    const current = measure();
    // A rotation can clamp scrollTop before ResizeObserver runs.
    // Don't replace the pre-rotation position with that temporary value.
    if (current.width === layout.width && current.header === layout.header &&
      current.tabs === layout.tabs) {
      top = Math.max(0, scroller.scrollTop);
    }
  }, { passive: true });

  const observer = new ResizeObserver(() => {
    const next = measure();
    if (next.width === layout.width && next.header === layout.header &&
      next.tabs === layout.tabs) return;

    const target = remapHeaderScroll(top, layout, next);
    layout = next;
    scroller.scrollTo({ top: target, behavior: "instant" });
    top = Math.max(0, scroller.scrollTop);
    const offset = headerOffsets(top, next);
    main.style.setProperty("--header-offset", `${offset.header}px`);
    main.style.setProperty("--title-offset", `${offset.title}px`);

    if (nativeTimeline) {
      // Freeze at the correct position while Safari reattaches the timelines.
      // This runs only on geometry changes, never on ordinary scroll frames.
      cancelAnimationFrame(refreshFrame);
      main.classList.add("is-refreshing-header");
      void getComputedStyle(tabs).animationName;
      refreshFrame = requestAnimationFrame(() => {
        main.classList.remove("is-refreshing-header");
        refreshFrame = null;
      });
    }
  });
  observer.observe(header);
  observer.observe(tabs);
}
export function headerOffsets(top, { header, tabs }) {
  const offset = Math.max(0, Math.min(top, header));
  return { header: offset, title: Math.max(0, offset - tabs) };
}
