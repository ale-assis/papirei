/* ═══════════════════════════════════════════════
   CRONOS — Modal
   ═══════════════════════════════════════════════ */

export function openModal(html) {
  document.getElementById('modal-body').innerHTML = html;
  document.getElementById('modal').classList.add('open');
}

export function closeModal() {
  document.getElementById('modal').classList.remove('open');
}

export function initModal() {
  document.getElementById('modal').addEventListener('click', function (e) {
    if (e.target === this) closeModal();
  });

  // Close on Escape
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
  });
}

// ── Toast notifications ──
export function toast(message, type = 'success') {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `<span>${message}</span>`;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(8px)';
    el.style.transition = 'all 0.3s ease';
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
        <button class="btn" id="modal-cancel">Cancelar</button>
        <button class="btn btn-danger" id="modal-confirm">Confirmar</button>
      </div>
    `);
    document.getElementById('modal-cancel').onclick = () => { closeModal(); resolve(false); };
    document.getElementById('modal-confirm').onclick = () => { closeModal(); resolve(true); };
  });
}
