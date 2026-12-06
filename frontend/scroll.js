export function getScrollTop() {
  return document.querySelector(".view-content").scrollTop;
}

export function scrollContentTo(options) {
  document.querySelector(".view-content").scrollTo(options);
}
