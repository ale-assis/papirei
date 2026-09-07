/* ═══════════════════════════════════════════════
   PAPIREI — Main Entry Point
   ═══════════════════════════════════════════════ */

import './styles/index.css';
import './styles/sidebar.css';
import './styles/cards.css';
import './styles/forms.css';
import './styles/responsive.css';
import './styles/auth.css';

import { S, setBackupNotifier, persist, saveState } from './state.js';
import { initBackup, notifyChange as backupNotify } from './backup.js';
import { registerPage, navigate } from './router.js';
import { renderSidebar, initMobileMenu } from './components/sidebar.js';
import { renderDashboard } from './components/dashboard.js';
import { createBlocoRenderer } from './components/bloco.js';
import { renderDisciplinas } from './components/disciplinas.js';
import { renderDisciplineDetail } from './components/disciplinaDetail.js';
import { renderGroupDetail } from './components/grupoDetail.js';
import { renderSubjectDetail } from './components/assuntoDetail.js';
import { renderRedacao } from './components/redacao.js';
import { renderRevisao } from './components/revisao.js';
import { renderCiclo } from './components/ciclo.js';
import { renderConfig } from './components/config.js';
import { initModal } from './components/modal.js';
import { initAuth, getCurrentUser, isGuestMode, onAuthChange } from './services/authService.js';
import { showAuthModal } from './components/authModal.js';
import { loadStateFromCloud, applyCloudDataToState, syncStateToCloud } from './services/cloudStorageService.js';

// Global navigation contexts
window.__currentGroupContext = { concId: null };
window.__currentDisciplineContext = { concId: null, discId: null };
window.__currentSubjectContext = { concId: null, discId: null, subId: null, fromSource: 'disciplinas' };

window.__openGroupDetail = (concId) => {
  window.__currentGroupContext = { concId };
  renderGroupDetail(concId);
  navigate('grupo-detail');
};

window.__goBackFromGroup = () => {
  navigate('disciplinas');
};

window.__openDisciplineDetail = (concId, discId) => {
  window.__currentDisciplineContext = { concId, discId };
  renderDisciplineDetail(concId, discId);
  navigate('disciplina-detail');
};

window.__openSubjectDetail = (concId, discId, subId, fromSource = 'disciplinas') => {
  window.__currentSubjectContext = { concId, discId, subId, fromSource };
  renderSubjectDetail(concId, discId, subId, fromSource);
  navigate('assunto-detail');
};

// ── Build page containers ──
function buildPageContainers() {
  const main = document.getElementById('main-content');

  // Core pages
  const pages = ['dashboard', 'disciplinas', 'grupo-detail', 'disciplina-detail', 'assunto-detail', 'revisao', 'redacao', 'ciclo', 'config'];

  // Collect existing page IDs
  const existing = new Set();
  main.querySelectorAll('.page').forEach(p => existing.add(p.id));

  // Remove old pages that no longer exist (e.g. semana, erros)
  main.querySelectorAll('.page').forEach(p => {
    const pageName = p.id.replace('page-', '');
    if (!pages.includes(pageName) && !pageName.startsWith('bloco')) {
      p.remove();
    }
  });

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
  registerPage('disciplinas', renderDisciplinas);
  registerPage('grupo-detail', () => {
    if (window.__currentGroupContext?.concId) {
      renderGroupDetail(window.__currentGroupContext.concId);
    } else {
      renderDisciplinas();
    }
  });
  registerPage('disciplina-detail', () => {
    if (window.__currentDisciplineContext?.concId && window.__currentDisciplineContext?.discId) {
      renderDisciplineDetail(window.__currentDisciplineContext.concId, window.__currentDisciplineContext.discId);
    } else {
      renderDisciplinas();
    }
  });
  registerPage('assunto-detail', () => {
    if (window.__currentSubjectContext?.concId && window.__currentSubjectContext?.discId && window.__currentSubjectContext?.subId) {
      renderSubjectDetail(
        window.__currentSubjectContext.concId,
        window.__currentSubjectContext.discId,
        window.__currentSubjectContext.subId,
        window.__currentSubjectContext.fromSource
      );
    } else {
      renderDisciplinas();
    }
  });
  registerPage('redacao', renderRedacao);
  registerPage('revisao', renderRevisao);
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
async function init() {
  initModal();
  initMobileMenu();
  initPages();
  renderSidebar();
  navigate('dashboard');

  // Initialize backup system
  setBackupNotifier(backupNotify);
  initBackup(
    () => S,
    null,
    (state) => saveState(state || S),
  ).catch((e) => console.warn("[Backup] Init failed:", e));

  // Listen for blocks-changed from config (avoids circular import)
  window.addEventListener('papirei:blocks-changed', () => {
    initPages();
  });

  // Initialize Supabase Auth and Guest State
  try {
    const { user, isGuest } = await initAuth();
    if (user) {
      console.log('[Papirei] Usuário logado na nuvem:', user.email);
      const cloudData = await loadStateFromCloud(user.id);
      if (cloudData) {
        const cloudHasDisciplines = (cloudData.concursos || []).some((c) => (c.disciplines || []).length > 0);
        const localHasDisciplines = (S.concursos || []).some((c) => (c.disciplines || []).length > 0);

        if (cloudHasDisciplines) {
          applyCloudDataToState(cloudData, S);
        } else if (localHasDisciplines) {
          console.log('[Papirei] Supabase sem disciplinas salvas, preservando e sincronizando dados locais...');
          await syncStateToCloud(user, S);
        } else if (cloudData.concursos && cloudData.concursos.length > 0) {
          applyCloudDataToState(cloudData, S);
        }
        persist();
        initPages();
        navigate('dashboard');
      }
    } else if (!isGuest) {
      // First visit or not logged in: show the Auth / Guest Modal
      showAuthModal('login');
    }
    renderSidebar();
  } catch (err) {
    console.error('[Papirei] Falha no fluxo de inicialização de autenticação:', err);
  }

  // Subscribe to auth state changes to update sidebar and active views
  onAuthChange(() => {
    renderSidebar();
    const activeNav = document.querySelector('.nav-item.active');
    const currentPage = activeNav?.getAttribute('data-page');
    if (currentPage === 'config') {
      renderConfig();
    }
  });
}

// Wait for DOM
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
