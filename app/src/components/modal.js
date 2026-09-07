/* ═══════════════════════════════════════════════
   PAPIREI — Modal & Feedback System
   ═══════════════════════════════════════════════ */

export function openModal(content, options = {}) {
  const modalEl = document.getElementById("modal");
  const modalBody = document.getElementById("modal-body");
  if (!modalEl || !modalBody) return;

  const showCloseX = options.hideCloseX !== true;
  const closeXHtml = showCloseX
    ? '<button type="button" class="modal-close-x" data-modal-close aria-label="Fechar modal" title="Fechar (Esc)">✕</button>'
    : "";

  modalBody.className =
    "modal" + (options.className ? " " + options.className : "");
  
  if (typeof content === "string") {
    modalBody.innerHTML = `${closeXHtml}${content}`;
  } else if (content instanceof HTMLElement) {
    modalBody.innerHTML = closeXHtml;
    modalBody.appendChild(content);
  }
  modalEl.classList.add("open");
  document.body.classList.add("modal-open");
}

export function closeModal() {
  const modalEl = document.getElementById("modal");
  if (modalEl) {
    modalEl.classList.remove("open");
  }
  document.body.classList.remove("modal-open");
  if (typeof window !== "undefined" && typeof window.__onModalClose === "function") {
    try {
      window.__onModalClose();
    } catch (e) {
      console.warn("Erro no callback __onModalClose:", e);
    }
  }
}

// Expose globally so inline onclick="window.__closeModal()" or onclick="closeModal()" always works
if (typeof window !== "undefined") {
  window.closeModal = closeModal;
  window.__closeModal = closeModal;
}

export function initModal() {
  const modalBackdrop = document.getElementById("modal");
  if (!modalBackdrop) return;

  // Delegated click listener for backdrop, close buttons, and elements with data-modal-close
  modalBackdrop.addEventListener("click", function (e) {
    // Click on backdrop
    if (e.target === this) {
      closeModal();
      return;
    }

    // Click on any element with data-modal-close, data-close or close classes
    const closeTrigger = e.target.closest(
      "[data-modal-close], [data-close], .modal-close-x, .modal-close-btn",
    );
    if (closeTrigger) {
      e.preventDefault();
      closeModal();
    }
  });

  // Close on Escape key
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && modalBackdrop.classList.contains("open")) {
      closeModal();
    }
  });

  window.closeModal = closeModal;
  window.__closeModal = closeModal;
}

// ── Toast notifications ──
export function toast(message, type = "success") {
  const container = document.getElementById("toast-container");
  if (!container) return;
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.innerHTML = `<span>${message}</span>`;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transform = "translateY(8px)";
    el.style.transition = "all 0.3s ease";
    setTimeout(() => el.remove(), 300);
  }, 3000);
}

// ── Confirm dialog ──
export function confirmDialog(title, message) {
  return new Promise((resolve) => {
    openModal(`
      <div class="modal-title">${title}</div>
      <div class="modal-sub">${message}</div>
      <div class="modal-actions">
        <button class="btn" id="modal-cancel" data-modal-close>Cancelar</button>
        <button class="btn btn-danger" id="modal-confirm">Confirmar</button>
      </div>
    `);
    document.getElementById("modal-cancel").onclick = () => {
      closeModal();
      resolve(false);
    };
    document.getElementById("modal-confirm").onclick = () => {
      closeModal();
      resolve(true);
    };
  });
}
