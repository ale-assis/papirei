/* ═══════════════════════════════════════════════
   PAPIREI — Dashboard
   ═══════════════════════════════════════════════ */

import {
  S,
  getBlockColor,
  getActiveDiscIndex,
  getDiscCompletedCount,
  getBlockDisciplineCount,
  getHotIndicesFromMode,
  resolveBlockDisciplines,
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

  // Block discipline lists
  let blocksHTML = "";
  S.blocks.forEach((block, bi) => {
    const cls = getBlockColor(bi);
    const resolved = resolveBlockDisciplines(block);

    // Check if block has mixed concursos
    const concursoIds = new Set(
      (block.disciplineRefs || []).map((r) => r.concursoId).filter(Boolean),
    );
    const isMixed = concursoIds.size > 1;

    // Determine active discipline indices for this block
    let activeIndices;
    if (bi === S.activeBlock) {
      // Use interleaving active theory indices (synced from Semana/microblock)
      const interleavingIndices = S.interleaving.activeTheoryIndices;
      if (interleavingIndices && interleavingIndices.length > 0) {
        activeIndices = new Set(
          interleavingIndices.filter((i) => i >= 0 && i < resolved.length),
        );
      } else {
        // Fallback to mode-based detection
        const hotFromMode = getHotIndicesFromMode();
        activeIndices = new Set(
          hotFromMode.filter((i) => i >= 0 && i < resolved.length),
        );
      }
    } else {
      // Non-active blocks: use the simple single-index fallback
      const fallbackIdx = getActiveDiscIndex(block);
      activeIndices = new Set([fallbackIdx]);
    }

    // Determine the "next" discipline index
    const maxActiveIdx =
      activeIndices.size > 0 ? Math.max(...activeIndices) : -1;
    let nextIdx = -1;
    for (let i = maxActiveIdx + 1; i < resolved.length; i++) {
      const d = resolved[i];
      const cycleDone = Boolean(
        (d.cycleDone && d.cycleDone[block.cycle - 1]) ||
        (d.subjects &&
          d.subjects[block.cycle - 1]?.studiedDates &&
          d.subjects[block.cycle - 1].studiedDates.length > 0),
      );
      if (!cycleDone && !activeIndices.has(i)) {
        nextIdx = i;
        break;
      }
    }
    if (nextIdx === -1) {
      for (let i = 0; i <= maxActiveIdx; i++) {
        const d = resolved[i];
        const cycleDone = Boolean(
          (d.cycleDone && d.cycleDone[block.cycle - 1]) ||
          (d.subjects &&
            d.subjects[block.cycle - 1]?.studiedDates &&
            d.subjects[block.cycle - 1].studiedDates.length > 0),
        );
        if (!cycleDone && !activeIndices.has(i)) {
          nextIdx = i;
          break;
        }
      }
    }

    const rows = resolved
      .map((d, i) => {
        const cycleDone = Boolean(
          (d.cycleDone && d.cycleDone[block.cycle - 1]) ||
          (d.subjects &&
            d.subjects[block.cycle - 1]?.studiedDates &&
            d.subjects[block.cycle - 1].studiedDates.length > 0),
        );
        const curSub = (d.subjects && d.subjects[block.cycle - 1]?.name) || "";
        const concLabel = isMixed
          ? ` <span class="fs11 text-3">(${escHtml(d.concursoName)})</span>`
          : "";
        let statusPill;
        let badgeExtra = "";
        if (cycleDone) {
          statusPill = '<span class="pill pill-done">concluído</span>';
        } else if (activeIndices.has(i)) {
          statusPill = '<span class="pill pill-active">ativo</span>';
          badgeExtra = " badge-active";
        } else if (i === nextIdx) {
          statusPill = '<span class="pill pill-next">a seguir</span>';
        } else {
          statusPill = '<span class="pill pill-pending">pendente</span>';
        }
        return `<div class="disc-row">
        <div class="disc-badge ${cls}${badgeExtra}">D${i + 1}</div>
        <div style="flex:1;min-width:0">
          <div class="disc-name">${escHtml(d.name)}${concLabel}</div>
          ${curSub ? `<div class="disc-subject">${escHtml(curSub)}</div>` : ""}
        </div>
        ${statusPill}
      </div>`;
      })
      .join("");

    // Block accent colors for header border
    const borderCls =
      bi === 0
        ? "var(--b1-border)"
        : bi === 1
          ? "var(--b2-border)"
          : bi === 2
            ? "var(--b3-border)"
            : "var(--b4-border)";
    const textCls =
      bi === 0
        ? "var(--b1-text)"
        : bi === 1
          ? "var(--b2-text)"
          : bi === 2
            ? "var(--b3-text)"
            : "var(--b4-text)";

    blocksHTML += `
      <div class="card" style="border-color:${borderCls}">
        <div class="card-header" style="border-bottom-color:var(--border);">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" style="color:${textCls}"><path d="M12 2 22 12 12 22 2 12z"/></svg>
          <span style="color:${textCls}">${escHtml(block.name)}</span>
          <span style="font-size:12px;color:var(--text-2);font-family:var(--font);font-weight:400;">— ciclo ${block.cycle}</span>
        </div>
        ${rows || '<div class="empty-state"><div class="empty-text">Nenhuma disciplina adicionada</div></div>'}
      </div>`;
  });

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

      <div class="${S.blocks.length > 1 ? "grid2" : ""}">
        ${blocksHTML}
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
