/* ═══════════════════════════════════════════════
   PAPIREI — Dashboard
   ═══════════════════════════════════════════════ */

import {
  S,
  getDiscCompletedCount,
  getBlockDisciplineCount,
  getActiveConcursos,
} from "../state.js";

export function renderDashboard() {
  const container = document.getElementById("page-dashboard");
  if (!container) return;

  const activeBlock = S.blocks[S.activeBlock];
  const currentCycle = activeBlock ? activeBlock.cycle : 0;
  const redSessions = S.redacaoSessions.length;
  const activeConcursos = getActiveConcursos();

  // Stats
  let blocksProgressHTML = "";
  S.blocks.forEach((block, i) => {
    const done = getDiscCompletedCount(block);
    const total = getBlockDisciplineCount(block);
    blocksProgressHTML += `
      <div class="stat-card">
        <div class="stat-label">${escHtml(block.name)}</div>
        <div class="stat-value">${done}/${total}</div>
        <div class="stat-sub">ciclo ${block.cycle} · disciplinas</div>
      </div>`;
  });

  // If no blocks configured, show setup prompt
  if (S.blocks.length === 0) {
    container.innerHTML = `
      <div class="animate-float-in">
        <div class="page-header">
          <div class="page-title">Dashboard</div>
          <div class="page-sub">Bem-vindo ao Papirei!</div>
        </div>
        <div class="card">
          <div class="card-body" style="text-align:center;padding:60px 24px;">
            <div style="margin-bottom:20px;"><img src="/assets/scroll-icon-256.png" alt="Scroll" style="width:64px;height:64px;object-fit:contain;display:block;margin:0 auto;"></div>
            <h2 style="font-size:22px;font-weight:700;margin-bottom:10px;color:var(--text);font-family:var(--font-heading);">Configure seu cronograma</h2>
            <p style="font-size:14px;color:var(--text-2);margin-bottom:28px;max-width:400px;margin-left:auto;margin-right:auto;">
              Comece criando um concurso e adicionando as disciplinas do seu edital.
            </p>
            <button class="btn btn-primary" onclick="window.__nav('disciplinas')">📚 Ir para Disciplinas</button>
          </div>
        </div>
      </div>
    `;
    return;
  }

  // Active concurso name(s) for subtitle
  const concursoLabel =
    activeConcursos.length > 0
      ? activeConcursos.map((c) => c.name).join(" · ")
      : activeBlock
        ? activeBlock.name
        : "Papirei";

  const activeBlockName = activeBlock ? activeBlock.name : "Nenhum";
  const blockLinkHTML = activeBlock
    ? `<a href="javascript:void(0)" onclick="window.__openDisciplinasTab('blocos')" class="stat-link" title="Ir para aba Blocos de estudo em Disciplinas">${escHtml(activeBlockName)}</a>`
    : `<span class="text-3">Nenhum</span>`;

  const stats = `
    <div class="stat-card glow">
      <div class="stat-label">ciclo atual</div>
      <div class="stat-value tone-primary">${currentCycle}</div>
      <div class="stat-sub">Bloco: ${blockLinkHTML}</div>
    </div>
    ${blocksProgressHTML}
    <div class="stat-card">
      <div class="stat-label">redações</div>
      <div class="stat-value">${redSessions}</div>
      <div class="stat-sub">sessões registradas</div>
    </div>
  `;

  const dateStr = new Date().toLocaleDateString("pt-BR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  container.innerHTML = `
    <div class="animate-float-in">
      <div class="page-header" style="display:flex;flex-wrap:wrap;gap:24px;justify-content:space-between;align-items:flex-end;">
        <div>
          <div class="page-title">Dashboard</div>
          <div class="page-sub">${escHtml(concursoLabel)} · <span style="text-transform:capitalize">${dateStr}</span></div>
        </div>
      </div>

      <div class="grid4" style="grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));">
        ${stats}
      </div>
    </div>
  `;
}

function escHtml(str) {
  if (!str) return "";
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
