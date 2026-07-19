/* ═══════════════════════════════════════════════
   PAPIREI — Main Entry Point
   ═══════════════════════════════════════════════ */

import './styles/index.css';
import './styles/sidebar.css';
import './styles/cards.css';
import './styles/forms.css';
import './styles/responsive.css';

import { S, setBackupNotifier } from './state.js';
import { initBackup, notifyChange as backupNotify } from './backup.js';
import { registerPage, navigate } from './router.js';
import { renderSidebar, initMobileMenu } from './components/sidebar.js';
import { renderDashboard } from './components/dashboard.js';
import { renderSemana } from './components/semana.js';
import { createBlocoRenderer } from './components/bloco.js';
import { renderRedacao } from './components/redacao.js';
import { renderRevisao } from './components/revisao.js';
import { renderErros } from './components/erros.js';
import { renderCiclo } from './components/ciclo.js';
import { renderConfig } from './components/config.js';
import { initModal } from './components/modal.js';

// ── Build page containers ──
function buildPageContainers() {
  const main = document.getElementById('main-content');
  
  // Core pages
  const pages = ['dashboard', 'semana', 'revisao', 'redacao', 'ciclo', 'erros', 'config'];
  
  // Collect existing page IDs
  const existing = new Set();
  main.querySelectorAll('.page').forEach(p => existing.add(p.id));
  
  // Remove old bloco pages that no longer exist
  main.querySelectorAll('.page').forEach(p => {
    if (p.id.startsWith('page-bloco') && !pages.includes(p.id.replace('page-', ''))) {
      // Check if this block index still exists
      const idx = parseInt(p.id.replace('page-bloco', ''));
      if (isNaN(idx) || idx >= S.blocks.length) {
        p.remove();
      }
    }
  });
  
  // Create core pages
  pages.forEach(name => {
    const id = 'page-' + name;
    if (!existing.has(id)) {
      const section = document.createElement('section');
      section.className = 'page';
      section.id = id;
      main.appendChild(section);
    }
  });
  
  // Create block pages
  S.blocks.forEach((block, i) => {
    const id = `page-bloco${i}`;
    if (!document.getElementById(id)) {
      const section = document.createElement('section');
      section.className = 'page';
      section.id = id;
      main.appendChild(section);
    }
  });
}

// ── Register all page renderers ──
function registerPages() {
  registerPage('dashboard', renderDashboard);
  registerPage('semana', renderSemana);
  registerPage('redacao', renderRedacao);
  registerPage('revisao', renderRevisao);
  registerPage('erros', renderErros);
  registerPage('ciclo', renderCiclo);
  registerPage('config', renderConfig);
  
  // Dynamic block pages
  S.blocks.forEach((block, i) => {
    registerPage(`bloco${i}`, createBlocoRenderer(i));
  });
}

// ── Initialize pages (called from config on block add/remove) ──
export function initPages() {
  buildPageContainers();
  registerPages();
}

// ── Boot ──
function init() {
  initModal();
  initMobileMenu();
  initPages();
  renderSidebar();
  navigate('dashboard');

  // Initialize backup system
  setBackupNotifier(backupNotify);
  initBackup(() => S).catch(e => console.warn('[Backup] Init failed:', e));

  // Listen for blocks-changed from config (avoids circular import)
  window.addEventListener('papirei:blocks-changed', () => {
    initPages();
  });
}

// Wait for DOM
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
