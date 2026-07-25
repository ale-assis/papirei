/* ═══════════════════════════════════════════════
   PAPIREI — Bloco (discipline management per block)
   ═══════════════════════════════════════════════ */

import { S, getBlockColor, getActiveDiscIndex, getDiscCompletedCount, persist } from '../state.js';
import { renderSidebar } from './sidebar.js';
import { toast, confirmDialog } from './modal.js';

export function renderBloco(blockIndex) {
  // Determine which block index based on page name
  const block = S.blocks[blockIndex];
  const containerId = `page-bloco${blockIndex}`;
  const container = document.getElementById(containerId);
  if (!container || !block) return;

  const cls = getBlockColor(blockIndex);
  const cycle = block.cycle;
  const arr = block.disciplines;
  const done = getDiscCompletedCount(block);
  const total = arr.length;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;

  const rows = arr.map((d, i) => {
    const subjects = d.subjects || [];
    const curSubject = subjects[cycle - 1] || '';
    const cycleDone = d.cycleDone && d.cycleDone[cycle - 1];

    return `<div class="disc-row" style="flex-direction:column;align-items:stretch;gap:10px;padding:14px 20px;">
      <div style="display:flex;align-items:center;gap:12px;">
        <div class="disc-badge ${cls}">D${i + 1}</div>
        <div class="disc-name fw600">${d.name}</div>
        ${cycleDone
        ? '<span class="pill pill-done ml-auto">assunto finalizado</span>'
        : '<span class="pill pill-pending ml-auto">em andamento</span>'
      }
      </div>
      <div style="display:flex;gap:8px;align-items:center;">
        <input class="assunto-input" placeholder="Assunto ${cycle} (ex: Princípios constitucionais)"
          value="${curSubject}"
          onchange="window.__saveSubject(${blockIndex},${i},this.value)" style="flex:1;">
        ${cycleDone
        ? `<button class="btn btn-sm btn-success" onclick="window.__toggleCycleDone(${blockIndex},${i},false)">✓ Feito</button>`
        : `<button class="btn btn-sm btn-primary" onclick="window.__toggleCycleDone(${blockIndex},${i},true)">Finalizar</button>`
      }
      </div>
    </div>`;
  }).join('');

  container.innerHTML = `
    <div class="animate-float-in">
    <div class="page-header">
      <div class="page-title">${block.name}</div>
      <div class="page-sub">Gerencie disciplinas, assuntos e progresso do ciclo atual</div>
    </div>
    <div class="cycle-indicator">
      <div class="cycle-dot ${cls}"></div>
      <div class="cycle-text">Ciclo <strong>${cycle}</strong> em andamento</div>
      <div class="ml-auto">
        <button class="btn btn-sm" onclick="window.__advanceCycle(${blockIndex})">Avançar ciclo →</button>
      </div>
    </div>
    <div class="card">
      <div style="padding:16px 24px;border-bottom:1px solid var(--border);">
        <div class="progress-label"><span>Progresso do ciclo ${cycle}</span><span style="font-family:var(--font-heading);font-weight:600;">${done}/${total} assuntos</span></div>
        <div class="progress-bar"><div class="progress-fill fill-${cls}" style="width:${pct}%"></div></div>
      </div>
      ${rows || '<div class="empty-state"><div class="empty-icon">📚</div><div class="empty-text">Nenhuma disciplina neste bloco.<br>Adicione em Configurações.</div></div>'}
    </div>
    </div>
  `;

  // Global handlers for this block
  window.__saveSubject = (bi, di, value) => {
    const b = S.blocks[bi];
    if (!b) return;
    const disc = b.disciplines[di];
    if (!disc) return;
    if (!disc.subjects) disc.subjects = [];
    disc.subjects[b.cycle - 1] = value;
    persist();
  };

  window.__toggleCycleDone = (bi, di, val) => {
    const b = S.blocks[bi];
    if (!b) return;
    const disc = b.disciplines[di];
    if (!disc) return;
    if (!disc.cycleDone) disc.cycleDone = [];
    disc.cycleDone[b.cycle - 1] = val;
    persist();
    renderBloco(bi);
    renderSidebar();
    if (val) toast(`"${disc.name}" finalizado neste ciclo!`);
  };

  window.__advanceCycle = async (bi) => {
    const b = S.blocks[bi];
    if (!b) return;
    const allDone = b.disciplines.every(d => d.cycleDone && d.cycleDone[b.cycle - 1]);
    if (!allDone) {
      const ok = await confirmDialog(
        'Avançar ciclo?',
        'Nem todos os assuntos foram finalizados. Deseja avançar mesmo assim?'
      );
      if (!ok) return;
    }
    b.cycle++;
    persist();
    renderBloco(bi);
    renderSidebar();
    toast(`Ciclo ${b.cycle} iniciado no ${b.name}!`);
  };
}

// Factory to create render function for a specific block index
export function createBlocoRenderer(blockIndex) {
  return () => renderBloco(blockIndex);
}
