/* ═══════════════════════════════════════════════
   PAPIREI — Dashboard
   ═══════════════════════════════════════════════ */

import { S, getBlockColor, getActiveDiscIndex, getDiscCompletedCount, getHotIndicesFromMode } from '../state.js';

export function renderDashboard() {
  const container = document.getElementById('page-dashboard');
  if (!container) return;

  const activeBlock = S.blocks[S.activeBlock];
  const currentCycle = activeBlock ? activeBlock.cycle : 0;
  const totalErrors = S.erros.length;
  const redSessions = S.redacaoSessions.length;

  // Stats
  let blocksProgressHTML = '';
  S.blocks.forEach((block, i) => {
    const done = getDiscCompletedCount(block);
    const total = block.disciplines.length;
    blocksProgressHTML += `
      <div class="stat-card">
        <div class="stat-label">${block.name}</div>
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
              Comece criando seus blocos de estudo e adicionando as disciplinas do seu edital.
            </p>
            <button class="btn btn-primary" onclick="window.__nav('config')">⚙ Ir para Configurações</button>
          </div>
        </div>
      </div>
    `;
    return;
  }

  const stats = `
    <div class="stat-card glow">
      <div class="stat-label">ciclo atual</div>
      <div class="stat-value tone-primary">${currentCycle}</div>
      <div class="stat-sub">bloco ${S.activeBlock + 1} ativo</div>
    </div>
    ${blocksProgressHTML}
    <div class="stat-card">
      <div class="stat-label">redações</div>
      <div class="stat-value">${redSessions}</div>
      <div class="stat-sub">sessões registradas</div>
    </div>
  `;

  // Block discipline lists
  let blocksHTML = '';
  S.blocks.forEach((block, bi) => {
    const cls = getBlockColor(bi);

    // Determine active discipline indices for this block
    let activeIndices;
    if (bi === S.activeBlock) {
      // Use interleaving active theory indices (synced from Semana/microblock)
      const interleavingIndices = S.interleaving.activeTheoryIndices;
      if (interleavingIndices && interleavingIndices.length > 0) {
        activeIndices = new Set(interleavingIndices.filter(i => i >= 0 && i < block.disciplines.length));
      } else {
        // Fallback to mode-based detection
        const hotFromMode = getHotIndicesFromMode();
        activeIndices = new Set(hotFromMode.filter(i => i >= 0 && i < block.disciplines.length));
      }
    } else {
      // Non-active blocks: use the simple single-index fallback
      const fallbackIdx = getActiveDiscIndex(block);
      activeIndices = new Set([fallbackIdx]);
    }

    // Determine the "next" discipline index (first non-active, non-completed discipline after the last active)
    const maxActiveIdx = Math.max(...activeIndices);
    let nextIdx = -1;
    for (let i = maxActiveIdx + 1; i < block.disciplines.length; i++) {
      const d = block.disciplines[i];
      const cycleDone = d.cycleDone && d.cycleDone[block.cycle - 1];
      if (!cycleDone && !activeIndices.has(i)) {
        nextIdx = i;
        break;
      }
    }

    const rows = block.disciplines.map((d, i) => {
      const cycleDone = d.cycleDone && d.cycleDone[block.cycle - 1];
      const curSub = (d.subjects && d.subjects[block.cycle - 1]) || '';
      let statusPill;
      let badgeExtra = '';
      if (cycleDone) {
        statusPill = '<span class="pill pill-done">concluído</span>';
      } else if (activeIndices.has(i)) {
        statusPill = '<span class="pill pill-active">ativo</span>';
        badgeExtra = ' badge-active';
      } else if (i === nextIdx) {
        statusPill = '<span class="pill pill-next">a seguir</span>';
      } else {
        statusPill = '<span class="pill pill-pending">pendente</span>';
      }
      return `<div class="disc-row">
        <div class="disc-badge ${cls}${badgeExtra}">D${i + 1}</div>
        <div style="flex:1;min-width:0">
          <div class="disc-name">${d.name}</div>
          ${curSub ? `<div class="disc-subject">${curSub}</div>` : ''}
        </div>
        ${statusPill}
      </div>`;
    }).join('');

    // Block accent colors for header border
    const borderCls = bi === 0 ? 'var(--b1-border)' : (bi === 1 ? 'var(--b2-border)' : (bi === 2 ? 'var(--b3-border)' : 'var(--b4-border)'));
    const textCls = bi === 0 ? 'var(--b1-text)' : (bi === 1 ? 'var(--b2-text)' : (bi === 2 ? 'var(--b3-text)' : 'var(--b4-text)'));

    blocksHTML += `
      <div class="card" style="border-color:${borderCls}">
        <div class="card-header" style="border-bottom-color:var(--border);">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" style="color:${textCls}"><path d="M12 2 22 12 12 22 2 12z"/></svg>
          <span style="color:${textCls}">${block.name}</span>
          <span style="font-size:12px;color:var(--text-2);font-family:var(--font);font-weight:400;">— ciclo ${block.cycle}</span>
        </div>
        ${rows || '<div class="empty-state"><div class="empty-text">Nenhuma disciplina adicionada</div></div>'}
      </div>`;
  });

  const dateStr = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  container.innerHTML = `
    <div class="animate-float-in">
      <div class="page-header" style="display:flex;flex-wrap:wrap;gap:24px;justify-content:space-between;align-items:flex-end;">
        <div>
          <div class="page-title">Dashboard</div>
          <div class="page-sub">Bloco ${S.activeBlock + 1} ativo · <span style="text-transform:capitalize">${dateStr}</span></div>
        </div>
      </div>

      <div class="grid4" style="grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));">
        ${stats}
      </div>

      <div class="${S.blocks.length > 1 ? 'grid2' : ''}">
        ${blocksHTML}
      </div>

      <div class="anki-bar">
        <span class="pill pill-b1">FSRS</span>
        <span>Caderno de erros revisado diariamente pelo algoritmo — todas as disciplinas mantidas ativas na memória.</span>
      </div>
    </div>
  `;
}
