/* ═══════════════════════════════════════════════
   PAPIREI — Sidebar
   ═══════════════════════════════════════════════ */

import {
  S,
  getDiscCompletedCount,
  getActiveConcursos,
  getBlockDisciplineCount,
} from "../state.js";
import { navigate } from "../router.js";

export function renderSidebar() {
  const sidebar = document.getElementById("sidebar");
  const now = new Date();
  const dateStr = now.toLocaleDateString("pt-BR", {
    weekday: "long",
    day: "numeric",
    month: "short",
  });

  const activeBlock = S.blocks[S.activeBlock];
  const currentCycle = activeBlock ? activeBlock.cycle : "—";
  const currentBlockNum = S.activeBlock + 1;

  // Compute cycle progress for footer
  let totalDisc = 0;
  let doneDisc = 0;
  S.blocks.forEach((block) => {
    totalDisc += getBlockDisciplineCount(block);
    doneDisc += getDiscCompletedCount(block);
  });
  const progressPct =
    totalDisc > 0 ? Math.round((doneDisc / totalDisc) * 100) : 0;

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

    <div class="sidebar-section">Visão geral</div>
    <button class="nav-item active" data-page="dashboard" onclick="window.__nav('dashboard')">
      <span class="nav-icon">⊞</span> Dashboard
    </button>

    <div class="sidebar-section">Atividades</div>
    <button class="nav-item" data-page="disciplinas" onclick="window.__nav('disciplinas')">
      <span class="nav-icon">📚</span> Disciplinas
    </button>
    <button class="nav-item" data-page="ciclo" onclick="window.__nav('ciclo')">
      <span class="nav-icon">🔁</span> Ciclo de estudo
    </button>
    <button class="nav-item" data-page="revisao" onclick="window.__nav('revisao')">
      <span class="nav-icon">🔄</span> Revisão ativa
    </button>
    <button class="nav-item" data-page="redacao" onclick="window.__nav('redacao')">
      <span class="nav-icon">✎</span> Redação
    </button>

    <div class="sidebar-section">Sistema</div>
    <button class="nav-item" data-page="config" onclick="window.__nav('config')">
      <span class="nav-icon">⚙</span> Configurações
    </button>

    <div class="sidebar-footer">
      <div class="sidebar-footer-card">
        <div class="footer-label">
          <span>Ciclo ${currentCycle} · Bloco ${S.blocks.length > 0 ? currentBlockNum : "—"}</span>
          <span>${progressPct}%</span>
        </div>
        <div class="footer-progress">
          <div class="footer-progress-fill" style="width:${progressPct}%"></div>
        </div>
      </div>
    </div>
  `;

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
  btn.innerHTML = "☰";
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
