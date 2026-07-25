/* ═══════════════════════════════════════════════
   PAPIREI — Revisão (Interleaving Temperature System)
   ═══════════════════════════════════════════════ */

import { S, persist, getBlockColor, getHotIndicesFromMode, computeTemperatureKanban, computeReviewPriority } from '../state.js';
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
  const hotIndices = S.interleaving.activeTheoryIndices || [];
  const hasSelection = hotIndices.length > 0 && hotIndices.some(i => i >= 0 && i < disciplines.length);

  // Auto-detected mode info
  const modeMap = { '2por1': '2 disc./dia', '1por1': '1 disc./dia', 'continuo': 'Contínuo', 'personalizado': 'Personalizado' };
  const currentModeName = modeMap[S.weekMode] || S.weekMode;
  const autoHot = getHotIndicesFromMode();
  const isUsingAuto = arraysEqual(hotIndices, autoHot);

  // Build multi-select for manual override
  const cls = getBlockColor(S.activeBlock);
  const checkboxes = disciplines.map((d, i) => {
    const checked = hotIndices.includes(i) ? 'checked' : '';
    const name = d.name.length > 28 ? d.name.slice(0, 26) + '…' : d.name;
    return `
      <label class="micro-check-item">
        <input type="checkbox" class="micro-checkbox" value="${i}" ${checked}
          onchange="window.__toggleRevisaoHot(${i}, this.checked)">
        <span class="micro-badge ${cls}">D${i + 1}</span>
        <span class="micro-name">${name}</span>
      </label>`;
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
    const hotNames = hotIndices
      .filter(i => i >= 0 && i < disciplines.length)
      .map(i => `<span class="pill temp-hot-pill">${i + 1} - ${disciplines[i].name}</span>`)
      .join(' ');
    const firstCold = reviewPriority.length > 0 ? reviewPriority[0] : null;
    todayHTML = `
      <div class="review-today">
        <div class="review-today-header">📋 Sessão de Hoje</div>
        <div class="review-today-body">
          <div class="review-today-row">
            <div class="review-today-label">Teoria</div>
            <div class="review-today-value">${hotNames}</div>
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
      <div class="kanban-empty-text">Defina as disciplinas ativas na "Semana atual" ou selecione manualmente abaixo para visualizar o Kanban de temperaturas</div>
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
    <div class="animate-float-in">
    <div class="page-header">
      <div class="page-title">Revisão</div>
      <div class="page-sub">Sistema de interleaving por temperatura · ${blockName}</div>
    </div>

    ${todayHTML}

    <div class="card mb16">
      <div class="card-header">
        <span>📚</span> Disciplinas de Teoria Ativas
        ${isUsingAuto ? `<span class="pill pill-active ml-auto">auto · ${currentModeName}</span>` : '<span class="pill pill-next ml-auto">manual</span>'}
      </div>
      <div class="card-body">
        <p class="fs12 text-2 mb12">
          ${isUsingAuto
            ? `Sincronizado automaticamente com o modo <strong>${currentModeName}</strong> da Semana atual. Você pode alterar manualmente abaixo.`
            : 'Seleção manual ativa. Clique em "Usar automático" para sincronizar com a Semana atual.'
          }
        </p>
        <div class="micro-check-list mb12">
          ${checkboxes}
        </div>
        <div class="flex gap8 flex-wrap">
          <button class="btn btn-primary btn-sm" onclick="window.__applyRevisaoHot()">Aplicar seleção</button>
          <button class="btn btn-sm" onclick="window.__syncFromMode()">🔄 Usar automático</button>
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
    </div>
  `;

  // ── Handlers ──

  // Track pending changes in a temporary array
  let pendingHot = [...hotIndices];

  window.__toggleRevisaoHot = (idx, checked) => {
    if (checked) {
      if (!pendingHot.includes(idx)) pendingHot.push(idx);
    } else {
      pendingHot = pendingHot.filter(i => i !== idx);
    }
    pendingHot.sort((a, b) => a - b);
  };

  window.__applyRevisaoHot = () => {
    if (pendingHot.length === 0) {
      toast('Selecione ao menos uma disciplina');
      return;
    }
    S.interleaving.activeTheoryIndices = [...pendingHot];
    persist();
    renderRevisao();
    renderSidebar();
    toast(`${pendingHot.length} disciplina(s) ativa(s) na teoria`);
  };

  window.__syncFromMode = () => {
    const auto = getHotIndicesFromMode();
    S.interleaving.activeTheoryIndices = [...auto];
    persist();
    renderRevisao();
    renderSidebar();
    toast(`Sincronizado com modo ${currentModeName}`);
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

function arraysEqual(a, b) {
  if (!a || !b) return false;
  if (a.length !== b.length) return false;
  const sa = [...a].sort((x, y) => x - y);
  const sb = [...b].sort((x, y) => x - y);
  return sa.every((v, i) => v === sb[i]);
}
