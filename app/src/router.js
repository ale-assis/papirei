/* ═══════════════════════════════════════════════
   CRONOS / PAPIREI — Router (SPA Navigation & History)
   ═══════════════════════════════════════════════ */

let currentPage = "dashboard";
let currentParams = null;
let pageRenderers = {};
let onNavigate = null;

// Navigation history stack
let historyStack = [];
let historyIndex = -1;

function isEqualParams(a, b) {
  if (a === b) return true;
  if (!a || !b) return !a && !b;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (a[key] !== b[key]) return false;
  }
  return true;
}

export function registerPage(name, renderer) {
  pageRenderers[name] = renderer;
}

export function setOnNavigate(callback) {
  onNavigate = callback;
}

export function navigate(page, params = null, options = {}) {
  const { replace = false, skipHistory = false } = options;

  // Prevent duplicate history pushes if exact same page and params
  if (
    historyIndex >= 0 &&
    currentPage === page &&
    isEqualParams(currentParams, params) &&
    !replace &&
    !skipHistory
  ) {
    // Just ensure container and active states
    renderActiveRoute(page, params);
    return;
  }

  // Manage history stack
  if (!skipHistory) {
    const entry = { page, params: params ? { ...params } : null };
    if (historyStack.length === 0) {
      // First page loaded
      historyStack = [entry];
      historyIndex = 0;
      if (typeof window !== "undefined" && window.history) {
        try {
          window.history.replaceState(
            { index: 0, page, params },
            "",
            "#" + page
          );
        } catch (e) {
          /* ignore security errors in sandboxes */
        }
      }
    } else if (replace) {
      // Replace current state
      historyStack[historyIndex] = entry;
      if (typeof window !== "undefined" && window.history) {
        try {
          window.history.replaceState(
            { index: historyIndex, page, params },
            "",
            "#" + page
          );
        } catch (e) {
          /* ignore */
        }
      }
    } else {
      // Push new state, truncate any forward history
      historyStack = historyStack.slice(0, historyIndex + 1);
      historyStack.push(entry);
      historyIndex = historyStack.length - 1;
      if (typeof window !== "undefined" && window.history) {
        try {
          window.history.pushState(
            { index: historyIndex, page, params },
            "",
            "#" + page
          );
        } catch (e) {
          /* ignore */
        }
      }
    }
  }

  currentPage = page;
  currentParams = params ? { ...params } : null;

  renderActiveRoute(page, currentParams);

  // Global Callback
  if (onNavigate) onNavigate(page, currentParams);
}

function renderActiveRoute(page, params) {
  const target = document.getElementById("page-" + page);
  const wasActive = target?.classList.contains("active");

  if (!wasActive) {
    // Hide all pages only when actually switching page
    document
      .querySelectorAll(".page")
      .forEach((p) => p.classList.remove("active"));

    // Show target page
    if (target) {
      target.classList.add("active");
    }
  }

  // Update nav active states
  document
    .querySelectorAll(".nav-item")
    .forEach((n) => n.classList.remove("active"));
  const navBtn = document.querySelector(`[data-page="${page}"]`);
  if (navBtn) navBtn.classList.add("active");

  // Render page content with params
  if (pageRenderers[page]) {
    pageRenderers[page](params);
  }

  // Close mobile sidebar
  document.getElementById("sidebar")?.classList.remove("open");
  document.getElementById("sidebar-overlay")?.classList.remove("open");
}

export function canGoBack() {
  return historyIndex > 0;
}

export function goBack(fallbackPage = null, fallbackParams = null) {
  if (canGoBack()) {
    // If we have history entries in the current session, use browser history back
    if (typeof window !== "undefined" && window.history) {
      window.history.back();
      return;
    }
    // Fallback if window.history is unavailable
    historyIndex--;
    const prev = historyStack[historyIndex];
    if (prev) {
      navigate(prev.page, prev.params, { skipHistory: true });
      return;
    }
  }

  // Contextual fallback when no history in stack (e.g. refreshed directly on detail page)
  if (fallbackPage) {
    navigate(fallbackPage, fallbackParams, { replace: true });
    return;
  }

  if (currentPage === "assunto-detail") {
    if (
      window.__currentSubjectContext?.concId &&
      window.__currentSubjectContext?.discId
    ) {
      navigate(
        "disciplina-detail",
        {
          concId: window.__currentSubjectContext.concId,
          discId: window.__currentSubjectContext.discId,
        },
        { replace: true }
      );
    } else {
      navigate("disciplinas", null, { replace: true });
    }
  } else if (
    currentPage === "disciplina-detail" ||
    currentPage === "grupo-detail"
  ) {
    navigate("disciplinas", null, { replace: true });
  } else {
    navigate("dashboard", null, { replace: true });
  }
}

// Popstate listener to sync with browser back / forward buttons
if (typeof window !== "undefined") {
  window.addEventListener("popstate", (event) => {
    const state = event.state;
    if (state && typeof state.index === "number") {
      const targetEntry = historyStack[state.index];
      if (targetEntry) {
        historyIndex = state.index;
        currentPage = targetEntry.page;
        currentParams = targetEntry.params;
        renderActiveRoute(targetEntry.page, targetEntry.params);
        if (onNavigate) onNavigate(targetEntry.page, targetEntry.params);
        return;
      }
    }

    // Fallback if state is missing
    if (historyIndex > 0) {
      historyIndex--;
      const prev = historyStack[historyIndex];
      if (prev) {
        currentPage = prev.page;
        currentParams = prev.params;
        renderActiveRoute(prev.page, prev.params);
        if (onNavigate) onNavigate(prev.page, prev.params);
      }
    }
  });
}

export function getCurrentPage() {
  return currentPage;
}

export function getCurrentParams() {
  return currentParams;
}

export function getHistoryStack() {
  return historyStack;
}

