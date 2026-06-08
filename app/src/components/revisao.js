/* ═══════════════════════════════════════════════
   CRONOS — Revisão (Interleaving Temperature System)
   ═══════════════════════════════════════════════ */

import { S, persist, getBlockColor, computeTemperatureKanban, computeReviewPriority } from '../state.js';
import { toast } from './modal.js';
import { renderSidebar } from './sidebar.js';

export function renderRevisao() {
  const container = document.getElementById('page-revisao');
  if (!container) return;

  const activeBlock = S.blocks[S.activeBlock];

  // No blocks configured
  if (!activeBlock || activeBlock.disciplines.length === 0) {
    container.innerHTML = `
      <div class="page-header">
        <div class="page-title">Revisão</div>
        <div class="page-sub">Sistema de interleaving por temperatura</div>
      </div>
      <div class="card">
        <div class="card-body" style="text-align:center;padding:48px 20px;">
          <div style="font-size:48px;margin-bottom:16px;">🔄</div>
          <h2 style="font-size:20px;font-weight:600;margin-bottom:8px;color:var(--text);">Configure suas disciplinas</h2>
          <p style="font-size:14px;color:var(--text-2);margin-bottom:24px;max-width:400px;margin-left:auto;margin-right:auto;">
            Adicione disciplinas ao bloco ativo para usar o sistema de revisão por temperatura.
          </p>
          <button class="btn btn-primary" onclick="window.__nav('config')">⚙ Ir para Configurações</button>
        </div>
      </div>
    `;
    return;
  }

  const blockName = activeBlock.name;
  const disciplines = activeBlock.disciplines;
  const T = S.interleaving.activeTheoryIndex;
  const hasSelection = T !== null && T !== undefined && T >= 0 && T < disciplines.length;

  // Build theory selector options
  const options = disciplines.map((d, i) => {
    const selected = hasSelection && i === T ? 'selected' : '';
    return `<option value="${i}" ${selected}>${i + 1} - ${d.name}</option>`;
  }).join('');

  // Compute kanban
  const kanban = computeTemperatureKanban(S.activeBlock);
  const reviewPriority = computeReviewPriority(S.activeBlock);

  // Build kanban columns
  const hotCards = buildCards(kanban.hot, 'hot');
  const warmCards = buildCards(kanban.warm, 'warm');
  const coldCards = buildCards(kanban.cold, 'cold');

  // Today panel
  let todayHTML = '';
  if (hasSelection) {
    const theoryDisc = disciplines[T];
    const firstCold = reviewPriority.length > 0 ? reviewPriority[0] : null;
    todayHTML = `
      <div class="review-today">
        <div class="review-today-header">📋 Sessão de Hoje</div>
        <div class="review-today-body">
          <div class="review-today-row">
            <div class="review-today-label">Teoria</div>
            <div class="review-today-value">
              <span class="pill temp-hot-pill">${T + 1} - ${theoryDisc.name}</span>
            </div>
          </div>
          ${firstCold ? `
            <div class="review-today-row">
              <div class="review-today-label">Revisão sugerida</div>
              <div class="review-today-value">
                <span class="pill temp-cold-pill">${firstCold.index + 1} - ${firstCold.name}</span>
              </div>
            </div>
          ` : ''}
        </div>
      </div>
    `;
  }

  // Review priority list
  let priorityHTML = '';
  if (reviewPriority.length > 0) {
    const rows = reviewPriority.map((item, i) => `
      <div class="review-prio-row">
        <div class="review-prio-rank">${i + 1}</div>
        <div class="review-prio-name">${item.index + 1} - ${item.name}</div>
        <div class="review-prio-label">${item.label}</div>
      </div>
    `).join('');

    priorityHTML = `
      <div class="card mt16">
        <div class="card-header" style="background:var(--temp-cold-bg);color:var(--temp-cold-text);border-bottom-color:var(--temp-cold-border);">
          <span>📊</span> Prioridade de revisão
        </div>
        ${rows}
      </div>
    `;
  }

  // Empty state for kanban
  const kanbanEmptyHTML = !hasSelection ? `
    <div class="kanban-empty">
      <div class="kanban-empty-icon">🎯</div>
      <div class="kanban-empty-text">Selecione a disciplina de teoria ativa para visualizar o Kanban de temperaturas</div>
    </div>
  ` : '';

  // Kanban board
  const kanbanHTML = hasSelection ? `
    <div class="kanban-board">
      <div class="kanban-column temp-hot">
        <div class="kanban-column-header temp-hot-header">
          <span class="kanban-temp-icon">🔥</span> QUENTE
        </div>
        <div class="kanban-column-body">
          ${hotCards || '<div class="kanban-empty-col">—</div>'}
        </div>
      </div>
      <div class="kanban-column temp-warm">
        <div class="kanban-column-header temp-warm-header">
          <span class="kanban-temp-icon">🟡</span> MORNA
        </div>
        <div class="kanban-column-body">
          ${warmCards || '<div class="kanban-empty-col">—</div>'}
        </div>
      </div>
      <div class="kanban-column temp-cold">
        <div class="kanban-column-header temp-cold-header">
          <span class="kanban-temp-icon">🔵</span> FRIA
        </div>
        <div class="kanban-column-body">
          ${coldCards || '<div class="kanban-empty-col">—</div>'}
        </div>
      </div>
    </div>
  ` : '';

  container.innerHTML = `
    <div class="page-header">
      <div class="page-title">Revisão</div>
      <div class="page-sub">Sistema de interleaving por temperatura · ${blockName}</div>
    </div>

    ${todayHTML}

    <div class="card mb16">
      <div class="card-header">
        <span>📚</span> Disciplina de Teoria Ativa
      </div>
      <div class="card-body">
        <div class="theory-selector-wrap">
          <select class="form-input" id="theory-select" onchange="window.__setTheoryDisc(this.value)">
            <option value="-1" ${!hasSelection ? 'selected' : ''}>Selecione a disciplina...</option>
            ${options}
          </select>
          <p class="fs12 text-2 mt8">
            Selecione qual disciplina você está estudando atualmente na teoria. O Kanban de temperaturas será calculado automaticamente.
          </p>
        </div>
      </div>
    </div>

    ${kanbanEmptyHTML}
    ${kanbanHTML}
    ${priorityHTML}

    <div class="anki-bar mt16">
      <span class="pill temp-cold-pill">FSRS</span>
      <span>O algoritmo FSRS agenda as revisões — o Kanban define a <strong>prioridade</strong> quando múltiplas disciplinas caem no mesmo dia.</span>
    </div>
  `;

  // Handler: set theory discipline
  window.__setTheoryDisc = (val) => {
    const idx = parseInt(val);
    if (idx < 0 || isNaN(idx)) {
      S.interleaving.activeTheoryIndex = null;
    } else {
      S.interleaving.activeTheoryIndex = idx;
    }
    persist();
    renderRevisao();
    renderSidebar();
    if (idx >= 0 && disciplines[idx]) {
      toast(`Teoria ativa: ${disciplines[idx].name}`);
    }
  };
}

function buildCards(items, tempClass) {
  if (!items || items.length === 0) return '';
  return items.map(item => `
    <div class="kanban-card kanban-card-${tempClass}">
      <div class="kanban-card-title">${item.index + 1} - ${item.name}</div>
      <div class="kanban-card-label">${item.label}</div>
    </div>
  `).join('');
}
