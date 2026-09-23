/* ═══════════════════════════════════════════════
   PAPIREI — Main Entry Point
   ═══════════════════════════════════════════════ */

import './styles/index.css';
import './styles/sidebar.css';
import './styles/cards.css';
import './styles/forms.css';
import './styles/responsive.css';
import './styles/auth.css';

import { S, setBackupNotifier, persist, saveState, getStudyDateISO } from './state.js';
import { initBackup, notifyChange as backupNotify } from './backup.js';
import { registerPage, navigate, goBack, getCurrentPage } from './router.js';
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
import {
  loadStateFromCloud,
  applyCloudDataToState,
  isValidCloudPayload,
  flushPendingSync,
  syncStateToCloud,
} from './services/cloudStorageService.js';

// Global navigation contexts
window.__currentGroupContext = { concId: null };
window.__currentDisciplineContext = { concId: null, discId: null };
window.__currentSubjectContext = { concId: null, discId: null, subId: null, fromSource: 'disciplinas' };

// Global unified goBack function
window.__goBack = (fallbackPage = null, fallbackParams = null) => goBack(fallbackPage, fallbackParams);

window.__openGroupDetail = (concId) => {
  window.__currentGroupContext = { concId };
  navigate('grupo-detail', { concId });
};

window.__goBackFromGroup = () => {
  goBack('disciplinas');
};

window.__openDisciplineDetail = (concId, discId) => {
  window.__currentDisciplineContext = { concId, discId };
  navigate('disciplina-detail', { concId, discId });
};

window.__goBackFromDiscipline = () => {
  goBack('disciplinas');
};

window.__openSubjectDetail = (concId, discId, subId, fromSource = 'disciplinas') => {
  window.__currentSubjectContext = { concId, discId, subId, fromSource };
  navigate('assunto-detail', { concId, discId, subId, fromSource });
};

window.__goBackFromSubject = () => {
  goBack();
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
  registerPage('grupo-detail', (params) => {
    const concId = params?.concId || window.__currentGroupContext?.concId;
    if (concId) {
      window.__currentGroupContext = { concId };
      renderGroupDetail(concId);
    } else {
      renderDisciplinas();
    }
  });
  registerPage('disciplina-detail', (params) => {
    const concId = params?.concId || window.__currentDisciplineContext?.concId;
    const discId = params?.discId || window.__currentDisciplineContext?.discId;
    if (concId && discId) {
      window.__currentDisciplineContext = { concId, discId };
      renderDisciplineDetail(concId, discId);
    } else {
      renderDisciplinas();
    }
  });
  registerPage('assunto-detail', (params) => {
    const concId = params?.concId || window.__currentSubjectContext?.concId;
    const discId = params?.discId || window.__currentSubjectContext?.discId;
    const subId = params?.subId || window.__currentSubjectContext?.subId;
    const fromSource = params?.fromSource || window.__currentSubjectContext?.fromSource || 'disciplinas';
    if (concId && discId && subId) {
      window.__currentSubjectContext = { concId, discId, subId, fromSource };
      renderSubjectDetail(concId, discId, subId, fromSource);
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

  const initialHash = window.location.hash.replace('#', '');
  if (initialHash && ['dashboard', 'disciplinas', 'revisao', 'ciclo', 'redacao', 'config'].includes(initialHash)) {
    navigate(initialHash);
  } else {
    navigate('dashboard');
  }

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
      if (isValidCloudPayload(cloudData)) {
        const localModTime = S._lastLocalModifiedAt ? new Date(S._lastLocalModifiedAt).getTime() : 0;
        const serverModTime = cloudData.lastServerUpdatedAt ? new Date(cloudData.lastServerUpdatedAt).getTime() : 0;

        // Timestamp Guard: Se o estado local foi modificado offline mais recentemente que o servidor
        // (localModTime só é > 0 quando o usuário efetivamente registrou um estudo ou alteração local nesta máquina)
        if (localModTime > 0 && serverModTime > 0 && localModTime > serverModTime && ((S.studySessions && S.studySessions.length > 0) || (S.concursos && S.concursos.length > 0))) {
          console.log('[Papirei] Estado local possui modificações offline mais recentes que a nuvem. Enviando progresso local...');
          await syncStateToCloud(user, S);
        } else {
          // A nuvem é mais recente ou igual (ou local é cache inicial sem alterações): aplica os dados atualizados da nuvem
          applyCloudDataToState(cloudData, S, { replaceAll: true });
          saveState(S);
        }
        initPages();
        navigate(getCurrentPage() || 'dashboard');
      } else {
        console.warn('[Papirei] Dados da nuvem ausentes ou inválidos. Cache local preservado.');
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

  // Flush imediato no fechamento ou perda de visibilidade da aba (visibilitychange / pagehide)
  const handleUnloadOrHide = () => {
    const user = getCurrentUser();
    if (user) {
      flushPendingSync(user, S);
    }
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      handleUnloadOrHide();
    }
  });
  window.addEventListener('pagehide', handleUnloadOrHide);

  // Auto-retry e reconciliação automática ao restabelecer sinal de internet
  window.addEventListener('online', () => {
    const user = getCurrentUser();
    if (user) {
      console.log('[Papirei] Conexão restabelecida. Sincronizando com a nuvem...');
      syncStateToCloud(user, S);
    }
  });

  // Monitoramento de virada automática do dia de estudo (04:00 por padrão)
  let lastObservedStudyDate = getStudyDateISO();
  const checkDayRollover = () => {
    const currentStudyDate = getStudyDateISO();
    if (currentStudyDate !== lastObservedStudyDate) {
      console.log(`[Papirei] Virada do dia de estudo detectada: ${lastObservedStudyDate} ➔ ${currentStudyDate}`);
      lastObservedStudyDate = currentStudyDate;
      renderSidebar();
      const curr = getCurrentPage();
      if (curr === 'revisao') renderRevisao();
      else if (curr === 'dashboard') renderDashboard();
      else if (curr === 'ciclo') renderCiclo();
    }
  };
  setInterval(checkDayRollover, 30000); // Checa a cada 30 segundos
  window.addEventListener('focus', checkDayRollover);
  window.addEventListener('papirei:rollover-changed', () => {
    lastObservedStudyDate = getStudyDateISO();
    renderSidebar();
    const curr = getCurrentPage();
    if (curr === 'revisao') renderRevisao();
    else if (curr === 'dashboard') renderDashboard();
    else if (curr === 'ciclo') renderCiclo();
  });
}

// Wait for DOM
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
