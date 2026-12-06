const toggle = document.getElementById("theme-toggle");

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  toggle.setAttribute("aria-pressed", String(theme === "dark"));
  document.dispatchEvent(new Event("theme-change"));
}

applyTheme(document.documentElement.dataset.theme ?? "light");

toggle.addEventListener("click", () => {
  const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  applyTheme(theme);
  try {
    localStorage.setItem("theme", theme);
  } catch {
    // The theme still works when browser storage is unavailable.
  }
});

window.addEventListener("storage", (event) => {
  if (event.key === "theme" || event.key === null) {
    applyTheme(event.newValue === "dark" ? "dark" : "light");
  }
});
