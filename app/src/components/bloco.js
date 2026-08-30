/* ═══════════════════════════════════════════════
   PAPIREI — Bloco (discipline management per block)
   ═══════════════════════════════════════════════ */

import {
  S,
  getBlockColor,
  getActiveDiscIndex,
  getDiscCompletedCount,
  getBlockDisciplineCount,
  resolveBlockDisciplines,
  getDisciplineById,
  toggleBlockDisciplineFinished,
  isDisciplineInActiveCycle,
  persist,
  genId,
} from "../state.js";
import { renderSidebar } from "./sidebar.js";
import { toast, confirmDialog, openModal } from "./modal.js";

export function renderBloco(blockIndex) {
  // Determine which block index based on page name
  const block = S.blocks[blockIndex];
  const containerId = `page-bloco${blockIndex}`;
  const container = document.getElementById(containerId);
  if (!container || !block) return;

  const cls = getBlockColor(blockIndex);
  const cycle = block.cycle;
  const resolved = resolveBlockDisciplines(block);
  const done = getDiscCompletedCount(block);
  const total = resolved.length;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;

  // Check if block has mixed concursos
  const concursoIds = new Set(
    (block.disciplineRefs || []).map((r) => r.concursoId).filter(Boolean),
  );
  const isMixed = concursoIds.size > 1;

  const rows = resolved
    .map((d, i) => {
      const subjects = d.subjects || [];
      // Get the subject for the current cycle (by index)
      const curSubject = subjects[cycle - 1]?.name || "";
      const isFinished = Boolean(d.isFinished);
      const concLabel = isMixed
        ? ` <span class="fs11 text-3">(${d.concursoName})</span>`
        : "";

      return `<div class="disc-row" style="flex-direction:column;align-items:stretch;gap:10px;padding:14px 20px;border-bottom:1px solid rgba(255,255,255,0.04);">
      <div style="display:flex;align-items:center;gap:12px;">
        <div class="disc-badge ${cls}">D${i + 1}</div>
        <div class="disc-name fw600" style="flex:1;transition:color 0.2s;">${d.name}${concLabel}</div>
        <button class="btn btn-xs btn-block-status ${isFinished ? "status-done" : "status-pending"}"
          onclick="window.__toggleCycleDone(${blockIndex},${i})"
          title="${isFinished ? "Disciplina finalizada (clique para alternar para em andamento)" : "Clique para marcar disciplina como finalizada"}"
        >
          ${isFinished ? "✓ FINALIZADA" : "EM ANDAMENTO"}
        </button>
      </div>
      <div style="display:flex;gap:8px;align-items:center;">
        <input class="assunto-input" placeholder="Assunto ${cycle} (ex: Princípios constitucionais)"
          value="${escHtml(curSubject)}"
          onchange="window.__saveSubject(${blockIndex},${i},this.value)" style="flex:1;">
      </div>
    </div>`;
    })
    .join("");

  container.innerHTML = `
    <div class="animate-float-in">
    <button class="btn btn-sm btn-ghost mb16" onclick="window.__nav('disciplinas')" style="display:inline-flex;align-items:center;gap:6px;padding:6px 12px;">
      ← Voltar para Disciplinas
    </button>
    <div class="page-header">
      <div class="page-title">${escHtml(block.name)}</div>
      <div class="page-sub">Gerencie disciplinas, assuntos e progresso do ciclo atual</div>
    </div>
    <div class="cycle-indicator">
      <div class="cycle-dot ${cls}"></div>
      <div class="cycle-text">Bloco: <strong>${escHtml(block.name)}</strong> em andamento</div>
    </div>
    <div class="card">
      <div style="padding:16px 24px;border-bottom:1px solid var(--border);">
        <div class="progress-label"><span>Progresso do bloco</span><span style="font-family:var(--font-heading);font-weight:600;">${done}/${total} finalizadas</span></div>
        <div class="progress-bar"><div class="progress-fill fill-${cls}" style="width:${pct}%"></div></div>
      </div>
      ${rows || '<div class="empty-state"><div class="empty-icon">📚</div><div class="empty-text">Nenhuma disciplina neste bloco.<br>Adicione em Disciplinas.</div></div>'}
    </div>
    </div>
  `;

  // Global handlers for this block
  window.__saveSubject = (bi, di, value) => {
    const b = S.blocks[bi];
    if (!b || !b.disciplineRefs) return;
    const ref = b.disciplineRefs[di];
    if (!ref) return;
    // Save the subject to the discipline in the concurso catalog
    const result = getDisciplineById(ref.disciplineId);
    if (!result) return;
    const disc = result.discipline;
    if (!disc.subjects) disc.subjects = [];
    // Ensure the subject at cycle index exists
    while (disc.subjects.length < b.cycle) {
      disc.subjects.push({
        id: genId(),
        name: "",
        order: disc.subjects.length,
        studiedDates: [],
        depth: 0,
        parentId: null,
        editalRef: null,
        metadata: {},
      });
    }
    disc.subjects[b.cycle - 1].name = value;
    persist();
  };

  window.__toggleCycleDone = (bi, di) => {
    const block = S.blocks[bi];
    if (!block) return;
    const ref = block.disciplineRefs ? block.disciplineRefs[di] : null;
    const resolved = resolveBlockDisciplines(block);
    const name = resolved[di]?.name || ref?.name || "Disciplina";
    const discId = ref ? ref.disciplineId : resolved[di]?.id;

    if (isDisciplineInActiveCycle(discId, name)) {
      openModal(`
        <div class="modal-title" style="display:flex;align-items:center;gap:8px;">
          <span>⚠️</span> Disciplina Vinculada ao Ciclo
        </div>
        <div class="modal-sub" style="margin-bottom:20px;line-height:1.5;">
          A disciplina <strong>${escHtml(name)}</strong> está vinculada ao <strong>Ciclo de Estudos em andamento</strong>.<br><br>
          Quando um ciclo está ativo, o status de finalização das matérias é <strong>gerenciado automaticamente pelo cumprimento dos dias no calendário do ciclo</strong>.<br><br>
          Para alterar manualmente o status desta matéria, pause ou encerre o ciclo de estudos primeiro.
        </div>
        <div class="modal-actions">
          <button class="btn btn-primary" data-modal-close onclick="window.__closeModal()">Entendi</button>
        </div>
      `);
      return;
    }

    const newStatus = toggleBlockDisciplineFinished(bi, di);
    renderBloco(bi);
    renderSidebar();
    toast(newStatus ? `"${name}" finalizada! ✓` : `"${name}" em andamento`);
  };
}

function escHtml(str) {
  if (!str) return "";
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Factory to create render function for a specific block index
export function createBlocoRenderer(blockIndex) {
  return () => renderBloco(blockIndex);
}
