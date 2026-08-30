/* ═══════════════════════════════════════════════
   CRONOS — Router (SPA Navigation)
   ═══════════════════════════════════════════════ */

let currentPage = "dashboard";
let pageRenderers = {};
let onNavigate = null;

export function registerPage(name, renderer) {
  pageRenderers[name] = renderer;
}

export function setOnNavigate(callback) {
  onNavigate = callback;
}

export function navigate(page) {
  currentPage = page;

  // Hide all pages
  document
    .querySelectorAll(".page")
    .forEach((p) => p.classList.remove("active"));

  // Show target page
  const target = document.getElementById("page-" + page);
  if (target) {
    target.classList.add("active");
  }

  // Update nav active states
  document
    .querySelectorAll(".nav-item")
    .forEach((n) => n.classList.remove("active"));
  const navBtn = document.querySelector(`[data-page="${page}"]`);
  if (navBtn) navBtn.classList.add("active");

  // Render page content
  if (pageRenderers[page]) {
    pageRenderers[page]();
  }

  // Close mobile sidebar
  document.getElementById("sidebar")?.classList.remove("open");
  document.getElementById("sidebar-overlay")?.classList.remove("open");

  // Callback
  if (onNavigate) onNavigate(page);
}

export function getCurrentPage() {
  return currentPage;
}
