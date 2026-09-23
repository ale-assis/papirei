/* ═══════════════════════════════════════════════
   PAPIREI — Sidebar
   ═══════════════════════════════════════════════ */

import {
  S,
  getDiscCompletedCount,
  getActiveConcursos,
  getBlockDisciplineCount,
  getStudyDate,
} from "../state.js";
import { getCustomCycleStats } from "./ciclo.js";
import { navigate } from "../router.js";
import { getCurrentUser, isGuestMode, getUserDisplayName } from "../services/authService.js";
import { showAuthModal, showLogoutConfirmModal, showAccountModal } from "./authModal.js";
import { icon, getIcon } from "../utils/icons.js";

export function renderSidebar() {
  const sidebar = document.getElementById("sidebar");
  if (!sidebar) return;
  const now = getStudyDate();
  const dateStr = now.toLocaleDateString("pt-BR", {
    weekday: "long",
    day: "numeric",
    month: "short",
  });

  const progressMode = S.sidebarProgressMode || "cycle";
  let progressPct = 0;
  let tooltipText = "";
  let targetPage = "ciclo";

  if (progressMode === "block") {
    targetPage = "disciplinas";
    const activeBlock = S.blocks && S.blocks[S.activeBlock];
    const totalDisc = activeBlock ? getBlockDisciplineCount(activeBlock) : 0;
    const doneDisc = activeBlock ? getDiscCompletedCount(activeBlock) : 0;
    progressPct = totalDisc > 0 ? Math.round((doneDisc / totalDisc) * 100) : 0;
    const blockName = activeBlock ? (activeBlock.name || `Bloco ${S.activeBlock + 1}`) : "Nenhum bloco";
    tooltipText = `Progresso do Bloco (${blockName}): ${doneDisc}/${totalDisc} disciplinas finalizadas (${progressPct}%)`;
  } else {
    // Mode: cycle (Ciclo de Estudo)
    targetPage = "ciclo";
    const cycleStats = getCustomCycleStats();
    progressPct = cycleStats.pct || 0;
    if (cycleStats.hasDisciplines) {
      tooltipText = `Progresso do Ciclo: ${cycleStats.studiedCycleDays}/${cycleStats.totalCycleDays} dias (${progressPct}%)`;
    } else {
      tooltipText = "Nenhum ciclo de estudos configurado";
    }
  }

  const user = getCurrentUser();
  const guest = isGuestMode();
  const displayName = getUserDisplayName(user);

  sidebar.innerHTML = `
    <div class="sidebar-logo">
      <div class="logo-mark">
        <img src="/assets/scroll-icon-256.png" alt="Logo">
      </div>
      <div class="logo-text">
        <span class="logo-title">Papirei</span>
        <span class="logo-sub">${dateStr}</span>
      </div>
    </div>

    <div class="sidebar-auth-status">
      <div class="auth-status-row">
        <div class="auth-user-badge ${user ? 'cloud' : 'guest'}" id="sidebar-auth-user" style="cursor: pointer;" title="${user ? 'Gerenciar Conta: ' + escSidebar(displayName) + (user.email ? ' (' + escSidebar(user.email) + ')' : '') : 'Entrar / Criar Conta'}">
          <span class="auth-user-icon">${icon('user', { size: 15 })}</span>
          <span>
            ${escSidebar(displayName)}
          </span>
        </div>
        ${user ? `
          <button class="auth-action-link" id="sidebar-auth-logout" title="Sair da conta">Sair</button>
        ` : `
          <button class="auth-action-link" id="sidebar-auth-login" title="Entrar na conta">Entrar</button>
        `}
      </div>
    </div>

    <div class="sidebar-section">Visão geral</div>
    <button class="nav-item active" data-page="dashboard" onclick="window.__nav('dashboard')">
      <span class="nav-icon">${icon('dashboard')}</span> Dashboard
    </button>

    <div class="sidebar-section">Atividades</div>
    <button class="nav-item" data-page="disciplinas" onclick="window.__nav('disciplinas')">
      <span class="nav-icon">${icon('disciplinas')}</span> Disciplinas
    </button>
    <button class="nav-item" data-page="revisao" onclick="window.__nav('revisao')">
      <span class="nav-icon">${icon('revisao')}</span> Revisão ativa
    </button>
    <button class="nav-item" data-page="ciclo" onclick="window.__nav('ciclo')">
      <span class="nav-icon">${icon('ciclo')}</span> Ciclo de estudo
    </button>
    <button class="nav-item" data-page="redacao" onclick="window.__nav('redacao')">
      <span class="nav-icon">${icon('redacao')}</span> Redação
    </button>

    <div class="sidebar-section">Sistema</div>
    <button class="nav-item" data-page="config" onclick="window.__nav('config')">
      <span class="nav-icon">${icon('config')}</span> Configurações
    </button>

    <div class="sidebar-footer">
      <div class="sidebar-footer-card" title="${tooltipText}" style="cursor: pointer;" onclick="window.__nav('${targetPage}')">
        <div class="footer-label">
          <span>Progresso de estudos:</span>
          <span>${progressPct}%</span>
        </div>
        <div class="footer-progress">
          <div class="footer-progress-fill" style="width:${progressPct}%"></div>
        </div>
      </div>
    </div>
  `;

  // Attach auth listeners
  document.getElementById('sidebar-auth-user')?.addEventListener('click', () => {
    const u = getCurrentUser();
    if (u) {
      showAccountModal();
    } else {
      showAuthModal('login');
    }
  });

  document.getElementById('sidebar-auth-login')?.addEventListener('click', () => {
    showAuthModal('signup');
  });

  document.getElementById('sidebar-auth-logout')?.addEventListener('click', () => {
    showLogoutConfirmModal();
  });

  // Setup global nav function
  window.__nav = (page) => navigate(page);
}

function escSidebar(str) {
  if (!str) return "";
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function initMobileMenu() {
  // Create mobile menu button
  const btn = document.createElement("button");
  btn.className = "mobile-menu-btn";
  btn.id = "mobile-menu-btn";
  btn.innerHTML = icon('menu');
  btn.addEventListener("click", toggleMobileSidebar);
  document.body.appendChild(btn);

  // Overlay click closes sidebar
  document.getElementById("sidebar-overlay").addEventListener("click", () => {
    document.getElementById("sidebar").classList.remove("open");
    document.getElementById("sidebar-overlay").classList.remove("open");
  });
}

function toggleMobileSidebar() {
  const sidebar = document.getElementById("sidebar");
  const overlay = document.getElementById("sidebar-overlay");
  sidebar.classList.toggle("open");
  overlay.classList.toggle("open");
}
