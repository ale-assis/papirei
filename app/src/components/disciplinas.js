/* ═══════════════════════════════════════════════
   PAPIREI — Disciplinas (Grupos, Disciplinas, Assuntos & Blocos)
   ═══════════════════════════════════════════════ */

import {
  S,
  persist,
  genId,
  getBlockColor,
  getActiveConcursos,
  getConcursoById,
  getDisciplineById,
  getDisciplineInConcurso,
  resolveBlockDisciplines,
  getBlockDisciplineCount,
  getDiscCompletedCount,
  toggleBlockDisciplineFinished,
  isDisciplineInActiveCycle,
  getBlocksContainingDiscipline,
  isGroupDisciplineFinished,
  toggleGroupDisciplineFinished,
  toggleSubjectFinishedState,
  markSubjectStudied,
  unmarkSubjectStudied,
  getAllTags,
} from "../state.js";
import { renderSidebar } from "./sidebar.js";
import { openModal, closeModal, toast, confirmDialog } from "./modal.js";

// Active tab in Disciplinas ('concursos' | 'blocos')
let activeDisciplinasTab = "concursos";

// Active Tag Filter
let activeTagFilter = null;

// Track open/closed state (UI-only)
let openAccordions = new Set();
let closedConcursos = new Set();
let closedBlocos = new Set();
let closedSubjects = new Set();

// ══════════════════════════════════════════════
// MAIN RENDER
// ══════════════════════════════════════════════

export function renderDisciplinas() {
  const container = document.getElementById("page-disciplinas");
  if (!container) return;

  const concursos = S.concursos || [];
  const blocks = S.blocks || [];
  const allTags = getAllTags();

  // Content for Grupos Tab
  const concursosHTML = concursos
    .map((conc, ci) => buildConcursoCard(conc, ci))
    .filter(Boolean)
    .join("");

  // Content for Blocos Tab
  const blocosHTML = buildBlocosSection();

  // Tag filter bar
  const tagFilterBarHTML =
    allTags.length > 0
      ? `
    <div class="tag-filter-bar">
      <span class="fs12 text-3 fw600 uppercase flex items-center gap4" style="margin-right:4px;white-space:nowrap;">
        🏷️ Filtro por Tag:
      </span>
      <button class="tag-filter-pill ${activeTagFilter === null ? "active" : ""}" onclick="window.__filterByTag(null)">
        Todas as tags <span class="tag-filter-count">${allTags.length}</span>
      </button>
      ${allTags
        .map(
          (tagObj) => `
        <button class="tag-filter-pill ${activeTagFilter === tagObj.name ? "active" : ""}" onclick="window.__filterByTag('${escHtml(tagObj.name)}')">
          🏷️ ${escHtml(tagObj.name)} <span class="tag-filter-count">${tagObj.totalCount}</span>
        </button>
      `,
        )
        .join("")}
      ${
        activeTagFilter
          ? `
        <button class="btn btn-xs btn-ghost text-3" onclick="window.__filterByTag(null)" title="Limpar filtro" style="padding:4px 10px;margin-left:auto;">
          ✕ Limpar filtro
        </button>
      `
          : ""
      }
    </div>
  `
      : "";

  let bodyContent = "";
  if (activeDisciplinasTab === "concursos") {
    bodyContent = `
      <div class="flex items-center justify-between mb16 flex-wrap gap10">
        <button class="btn btn-primary" onclick="window.__discAddConcurso()">+ Novo Grupo</button>
        ${
          activeTagFilter
            ? `
          <div class="fs13 text-2">
            Filtrando por tag: <span class="papirei-tag">🏷️ ${escHtml(activeTagFilter)}</span>
          </div>
        `
            : ""
        }
      </div>

      ${
        concursosHTML ||
        (activeTagFilter
          ? `
        <div class="card">
          <div class="card-body" style="text-align:center;padding:48px 20px;">
            <div style="font-size:48px;margin-bottom:16px;">🏷️</div>
            <h2 style="font-size:18px;font-weight:600;margin-bottom:8px;color:var(--text);">Nenhuma disciplina ou assunto encontrado</h2>
            <p style="font-size:14px;color:var(--text-2);margin-bottom:20px;">
              Não há itens cadastrados com a tag "<strong>${escHtml(activeTagFilter)}</strong>".
            </p>
            <button class="btn btn-sm btn-ghost" onclick="window.__filterByTag(null)">Limpar filtro</button>
          </div>
        </div>
      `
          : `
        <div class="card">
          <div class="card-body" style="text-align:center;padding:48px 20px;">
            <div style="font-size:48px;margin-bottom:16px;">📁</div>
            <h2 style="font-size:20px;font-weight:600;margin-bottom:8px;color:var(--text);">Nenhum grupo cadastrado</h2>
            <p style="font-size:14px;color:var(--text-2);margin-bottom:24px;max-width:440px;margin-left:auto;margin-right:auto;">
              Comece criando um grupo para organizar suas disciplinas (concurso, vestibular, tech, idiomas, etc.).
            </p>
            <button class="btn btn-primary" onclick="window.__discAddConcurso()">+ Criar primeiro grupo</button>
          </div>
        </div>
      `)
      }
    `;
  } else {
    bodyContent = `
      <div class="flex items-center justify-between mb16 flex-wrap gap10">
        <button class="btn btn-primary" onclick="window.__discAddBlock()">+ Novo Bloco</button>
      </div>

      ${blocosHTML}
    `;
  }

  container.innerHTML = `
    <div class="animate-float-in">
    <div class="page-header">
      <div class="page-title">Disciplinas</div>
      <div class="page-sub">Gerencie seus grupos, disciplinas, assuntos e blocos de estudo</div>
    </div>

    <!-- Abas Segmentadas de Navegação (Grupos / Blocos de estudo) -->
    <div class="mb20" id="disciplinas-tabs">
      <div class="detail-segmented-nav" style="margin-bottom:0;">
        <button class="detail-segmented-btn ${activeDisciplinasTab === "concursos" ? "active" : ""}" onclick="window.__setDisciplinasTab('concursos')">
          📁 Grupos (${concursos.length})
        </button>
        <button class="detail-segmented-btn ${activeDisciplinasTab === "blocos" ? "active" : ""}" onclick="window.__setDisciplinasTab('blocos')">
          ◆ Blocos de estudo (${blocks.length})
        </button>
      </div>
    </div>

    ${tagFilterBarHTML}

    ${bodyContent}
    </div>
  `;

  // ── Register all handlers ──
  registerTabHandlers();
  registerConcursoHandlers();
  registerDisciplineHandlers();
  registerSubjectHandlers();
  registerBlockHandlers();
}

// ══════════════════════════════════════════════
// TAB HANDLERS
// ══════════════════════════════════════════════

// Global helper to switch tab and navigate to Disciplinas page
window.__openDisciplinasTab = (tab) => {
  activeDisciplinasTab = tab;
  if (window.__nav) {
    window.__nav("disciplinas");
  }
};

function registerTabHandlers() {
  window.__setDisciplinasTab = (tab) => {
    activeDisciplinasTab = tab;
    renderDisciplinas();
  };
  window.__openDisciplinasTab = (tab) => {
    activeDisciplinasTab = tab;
    if (window.__nav) {
      window.__nav("disciplinas");
    }
  };
  window.__filterByTag = (tag) => {
    activeTagFilter = activeTagFilter === tag ? null : tag;
    renderDisciplinas();
  };
}

// ══════════════════════════════════════════════
// GRUPO CARD (COLLAPSIBLE)
// ══════════════════════════════════════════════

function buildConcursoCard(conc, ci) {
  const isOpen = activeTagFilter ? true : !closedConcursos.has(conc.id);
  const discCount = conc.disciplines.length;
  const sourceBadge =
    conc.source === "pdf"
      ? '<span class="pill pill-active" style="font-size:10px;">importado do PDF</span>'
      : "";

  // Disciplines accordion list
  let sortedDiscs = [...conc.disciplines].sort(
    (a, b) => (a.order ?? 0) - (b.order ?? 0),
  );

  const isConcMatchingTag = activeTagFilter && (conc.tags || []).includes(activeTagFilter);

  if (activeTagFilter && !isConcMatchingTag) {
    sortedDiscs = sortedDiscs.filter(
      (d) =>
        (d.tags || []).includes(activeTagFilter) ||
        (d.subjects || []).some((s) =>
          (s.tags || []).includes(activeTagFilter),
        ),
    );
    if (sortedDiscs.length === 0) return "";
  }

  const concTagsHTML =
    conc.tags && conc.tags.length > 0
      ? `<div class="papirei-tag-list" onclick="event.stopPropagation()">
        ${conc.tags.map((t) => `<span class="papirei-tag ${activeTagFilter === t ? "active" : ""}" onclick="window.__filterByTag('${escHtml(t)}')" title="Filtrar por tag '${escHtml(t)}'">🏷️ ${escHtml(t)}</span>`).join("")}
       </div>`
      : "";

  const discsHTML = sortedDiscs
    .map((disc, di) =>
      buildDisciplineAccordion(conc, disc, di, sortedDiscs.length),
    )
    .join("");

  return `
    <div class="concurso-card card mb16" id="concurso-${conc.id}">
      <div class="concurso-header" onclick="window.__discToggleConcursoCard('${conc.id}')" style="cursor:pointer;">
        <div class="concurso-header-left">
          <span class="concurso-arrow ${isOpen ? "open" : ""}">▶</span>
          <span class="concurso-icon">📁</span>
          <span class="concurso-name-text"
            onclick="event.stopPropagation(); window.__openGroupDetail('${conc.id}')"
            title="Clique para gerenciar o grupo ${escHtml(conc.name)}">
            ${escHtml(conc.name)}
          </span>
          ${concTagsHTML}
        </div>
        <div class="concurso-header-right" onclick="event.stopPropagation()">
          <button class="btn btn-xs btn-ghost" onclick="window.__openGroupDetail('${conc.id}')" title="Gerenciar grupo, tags e modo" style="font-size:11px;padding:3px 8px;font-weight:600;color:var(--primary-text);border:1px solid var(--border);border-radius:var(--radius-sm);">
            ⚙️ Gerenciar
          </button>
          ${
            conc.mode === "general"
              ? `<button class="btn btn-xs btn-ghost" onclick="window.__discOpenEditModeModal('${conc.id}')" title="Modo Geral / Livre — Clique para alterar" style="border:1px solid rgba(130,170,255,0.35);color:var(--b1-text);padding:3px 9px;border-radius:var(--radius-pill);font-size:11px;font-weight:700;">📚 Geral</button>`
              : `<button class="btn btn-xs btn-ghost" onclick="window.__discOpenEditModeModal('${conc.id}')" title="Modo Concurso / Vestibular — Clique para alterar" style="border:1px solid rgba(212,148,60,0.35);color:var(--primary-text);padding:3px 9px;border-radius:var(--radius-pill);font-size:11px;font-weight:700;">🎯 Concurso</button>`
          }
          <button class="btn btn-xs ${conc.active ? "btn-success" : "btn-ghost"}"
            onclick="window.__discToggleConcurso('${conc.id}')"
            title="${conc.active ? "Desativar grupo" : "Ativar grupo"}">${conc.active ? "● Ativo" : "○ Inativo"}</button>
          <button class="errata-delete" onclick="window.__discRemoveConcurso('${conc.id}')" title="Remover grupo">✕</button>
        </div>
      </div>
      <div class="concurso-meta" onclick="window.__discToggleConcursoCard('${conc.id}')" style="cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:12px;">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <button class="btn btn-xs btn-primary" onclick="event.stopPropagation(); window.__discAddDiscipline('${conc.id}')" style="padding:4px 10px;font-size:12px;">
            + Adicionar disciplina
          </button>
          <button class="btn btn-xs btn-secondary" onclick="event.stopPropagation(); window.__discCreateBlockFromGroup('${conc.id}')" style="padding:4px 10px;font-size:12px;" title="Criar bloco de estudos com todas as disciplinas deste grupo">
            ◆ Criar bloco
          </button>
          <button class="btn btn-xs btn-ghost" onclick="event.stopPropagation(); window.__openGroupDetail('${conc.id}')" style="padding:4px 10px;font-size:12px;border:1px solid var(--border);" title="Gerenciar grupo e modo de estudo">
            ⚙️ Modo: ${conc.mode === "general" ? "Geral / Livre" : "Concurso / Vestibular"}
          </button>
          <span style="margin-left:4px;">${discCount} disciplina${discCount !== 1 ? "s" : ""} ${sourceBadge}</span>
        </div>
        <span class="fs11 text-3">${isOpen ? "clique para recolher" : "clique para expandir"}</span>
      </div>
      <div class="concurso-body ${isOpen ? "open" : ""}" id="concurso-body-${conc.id}">
        ${discsHTML}
      </div>
    </div>
  `;
}

// ══════════════════════════════════════════════
// DISCIPLINE ACCORDION
// ══════════════════════════════════════════════

function buildDisciplineAccordion(conc, disc, displayIndex, totalDiscs) {
  const isDiscMatchingTag =
    activeTagFilter && (disc.tags || []).includes(activeTagFilter);
  const isSubjectMatchingTag =
    activeTagFilter &&
    (disc.subjects || []).some((s) => (s.tags || []).includes(activeTagFilter));
  const isOpen =
    (activeTagFilter && (isDiscMatchingTag || isSubjectMatchingTag)) ||
    openAccordions.has(disc.id);
  const subjectCount = (disc.subjects || []).length;
  const arrowClass = isOpen
    ? "disc-accordion-arrow open"
    : "disc-accordion-arrow";
  const bodyClass = isOpen ? "disc-accordion-body open" : "disc-accordion-body";

  // Build hierarchical subjects list
  const allSubjects = disc.subjects || [];
  const rootSubjects = [];
  const childrenMap = new Map();

  allSubjects.forEach((sub) => {
    if (sub.parentId && allSubjects.some((s) => s.id === sub.parentId)) {
      if (!childrenMap.has(sub.parentId)) {
        childrenMap.set(sub.parentId, []);
      }
      childrenMap.get(sub.parentId).push(sub);
    } else {
      rootSubjects.push(sub);
    }
  });

  // Sort root subjects by order
  rootSubjects.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  // Sort children of each root
  childrenMap.forEach((children) => {
    children.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  });

  // Render hierarchical items
  const subjectsHTMLList = [];
  rootSubjects.forEach((rootSub, rootIdx) => {
    const rawChildren = childrenMap.get(rootSub.id) || [];

    // Tag filter handling
    const isRootMatch =
      !activeTagFilter ||
      (rootSub.tags || []).includes(activeTagFilter) ||
      isDiscMatchingTag;
    let filteredChildren = rawChildren;
    if (activeTagFilter && !isDiscMatchingTag) {
      filteredChildren = rawChildren.filter((c) =>
        (c.tags || []).includes(activeTagFilter),
      );
      if (!isRootMatch && filteredChildren.length === 0) {
        return; // skip root if neither it nor children match
      }
    }

    const hasChildren = rawChildren.length > 0;
    const isChildrenClosed = closedSubjects.has(rootSub.id) && !activeTagFilter;

    // Render root subject
    subjectsHTMLList.push(
      buildRootSubjectItem(
        conc,
        disc,
        rootSub,
        rootIdx,
        rootSubjects.length,
        hasChildren,
        isChildrenClosed,
      ),
    );

    // Render children subtopics if not closed
    if (hasChildren && !isChildrenClosed) {
      filteredChildren.forEach((childSub, childIdx) => {
        subjectsHTMLList.push(
          buildSubtopicItem(
            conc,
            disc,
            rootSub,
            childSub,
            rootIdx,
            childIdx,
            filteredChildren.length,
          ),
        );
      });
    }
  });

  const subjectsHTML = subjectsHTMLList.join("");

  // Weight badge
  const weightBadge =
    disc.weight != null
      ? `<span class="pill pill-pending" style="font-size:10px;">${disc.weight}%</span>`
      : "";

  // Tags pill list for discipline
  const discTagsHTML =
    disc.tags && disc.tags.length > 0
      ? `<div class="papirei-tag-list" onclick="event.stopPropagation()">
        ${disc.tags.map((t) => `<span class="papirei-tag ${activeTagFilter === t ? "active" : ""}" onclick="window.__filterByTag('${escHtml(t)}')" title="Filtrar por tag '${escHtml(t)}'">🏷️ ${escHtml(t)}</span>`).join("")}
       </div>`
      : "";

  return `
    <div class="disc-accordion" id="disc-accordion-${disc.id}">
      <div class="disc-accordion-header" onclick="window.__discToggleAccordion('${disc.id}')">
        <div class="disc-accordion-left">
          <span class="${arrowClass}">▶</span>
          <span class="disc-accordion-icon">📖</span>
          <span class="disc-accordion-name"
            onclick="event.stopPropagation(); window.__openDisciplineDetail('${conc.id}', '${disc.id}')"
            title="Clique para gerenciar a disciplina ${escHtml(disc.name)}">
            ${escHtml(disc.name)}
          </span>
          ${discTagsHTML}
        </div>
        <div class="disc-accordion-spacer" style="flex:1;min-width:12px;"></div>
        <div class="disc-accordion-right" onclick="event.stopPropagation()">
          <button class="btn btn-xs btn-ghost disc-manage-btn" onclick="window.__openDisciplineDetail('${conc.id}', '${disc.id}')" title="Gerenciar disciplina e parâmetros FSRS" style="font-size:11px;padding:3px 8px;font-weight:600;color:var(--primary-text);border:1px solid var(--border);border-radius:var(--radius-sm);">
            ⚙️ Gerenciar
          </button>
          <span class="disc-accordion-count">${subjectCount} assunto${subjectCount !== 1 ? "s" : ""}</span>
          ${weightBadge}
          <div class="disc-accordion-actions">
            <button class="btn btn-xs btn-ghost" onclick="window.__discMoveDiscipline('${conc.id}', '${disc.id}', -1)" title="Mover para cima" ${displayIndex === 0 ? 'disabled style="opacity:0.3"' : ""}>↑</button>
            <button class="btn btn-xs btn-ghost" onclick="window.__discMoveDiscipline('${conc.id}', '${disc.id}', 1)" title="Mover para baixo" ${displayIndex === totalDiscs - 1 ? 'disabled style="opacity:0.3"' : ""}>↓</button>
            <button class="errata-delete" onclick="window.__discRemoveDiscipline('${conc.id}', '${disc.id}')" title="Remover disciplina">✕</button>
          </div>
        </div>
      </div>
      <div class="${bodyClass}" id="disc-body-${disc.id}">
        <div class="disc-accordion-content">
          ${subjectsHTML || '<div class="subject-empty">Nenhum assunto cadastrado</div>'}
          <div class="subject-add-row">
            <button class="btn btn-xs" onclick="window.__discAddSubject('${conc.id}', '${disc.id}', null)">+ Adicionar assunto</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

function buildRootSubjectItem(
  conc,
  disc,
  sub,
  displayIndex,
  totalRoots,
  hasChildren,
  isChildrenClosed,
) {
  const isFinished = Boolean(sub.finished);

  const subTagsHTML =
    sub.tags && sub.tags.length > 0
      ? `<div class="papirei-tag-list" style="margin-left:4px;" onclick="event.stopPropagation()">
        ${sub.tags.map((t) => `<span class="papirei-tag-subject ${activeTagFilter === t ? "active" : ""}" onclick="window.__filterByTag('${escHtml(t)}')" title="Filtrar por tag '${escHtml(t)}'">🏷️ ${escHtml(t)}</span>`).join("")}
       </div>`
      : "";

  const toggleArrowHTML = hasChildren
    ? `<span class="subject-toggle-arrow ${isChildrenClosed ? "" : "open"}"
         onclick="event.stopPropagation(); window.__discToggleSubjectCollapse('${sub.id}')"
         title="${isChildrenClosed ? "Expandir subtópicos" : "Recolher subtópicos"}">▶</span>`
    : `<span class="subject-toggle-placeholder"></span>`;

  const rowClickHandler = hasChildren
    ? `onclick="window.__discToggleSubjectCollapse('${sub.id}')"`
    : "";

  return `
    <div class="subject-item is-parent-row ${isFinished ? "is-finished" : ""}" id="subject-row-${sub.id}" ${rowClickHandler}
      title="${hasChildren ? (isChildrenClosed ? "Clique na linha para expandir subtópicos" : "Clique na linha para recolher subtópicos") : ""}">
      <div class="subject-item-left">
        ${toggleArrowHTML}
        <span class="subject-number">${displayIndex + 1}.</span>
        <span class="subject-name-text"
          onclick="event.stopPropagation(); window.__openSubjectDetail('${conc.id}', '${disc.id}', '${sub.id}', 'disciplinas')"
          title="Abrir Dashboard de Revisão FSRS de '${escHtml(sub.name || "Assunto")}">
          ${escHtml(sub.name || "Assunto sem nome")}
        </span>
        <button class="btn-add-subtopic"
          onclick="event.stopPropagation(); window.__discAddSubject('${conc.id}', '${disc.id}', '${sub.id}')"
          title="Adicionar subtópico para este assunto">
          +
        </button>
        ${subTagsHTML}
      </div>
      <div style="flex:1;min-width:12px;"></div>
      <div class="subject-actions" onclick="event.stopPropagation()">
        <button class="btn btn-xs ${isFinished ? "btn-success" : "btn-ghost"} btn-finish-subject"
          onclick="window.__discToggleSubjectFinished('${conc.id}', '${disc.id}', '${sub.id}')"
          title="${isFinished ? "Assunto finalizado (clique para reabrir)" : "Marcar assunto como finalizado"}"
          style="font-size:11px;padding:3px 10px;font-weight:600;letter-spacing:0.02em;border-radius:var(--radius-sm);${isFinished ? "" : "border:1px solid var(--border);color:var(--text-2);"}">
          ${isFinished ? "✓ Finalizado" : "Finalizar"}
        </button>
        <div class="subject-edit-btns">
          <button class="btn btn-xs btn-ghost" onclick="window.__discMoveSubject('${conc.id}', '${disc.id}', '${sub.id}', -1)" title="Mover para cima" ${displayIndex === 0 ? 'disabled style="opacity:0.3"' : ""}>↑</button>
          <button class="btn btn-xs btn-ghost" onclick="window.__discMoveSubject('${conc.id}', '${disc.id}', '${sub.id}', 1)" title="Mover para baixo" ${displayIndex === totalRoots - 1 ? 'disabled style="opacity:0.3"' : ""}>↓</button>
          <button class="errata-delete" onclick="window.__discRemoveSubject('${conc.id}', '${disc.id}', '${sub.id}')" title="Remover assunto">✕</button>
        </div>
      </div>
    </div>
  `;
}

function buildSubtopicItem(
  conc,
  disc,
  parentSub,
  sub,
  rootIdx,
  childIdx,
  totalChildren,
) {
  const isFinished = Boolean(sub.finished);

  const subTagsHTML =
    sub.tags && sub.tags.length > 0
      ? `<div class="papirei-tag-list" style="margin-left:4px;" onclick="event.stopPropagation()">
        ${sub.tags.map((t) => `<span class="papirei-tag-subject ${activeTagFilter === t ? "active" : ""}" onclick="window.__filterByTag('${escHtml(t)}')" title="Filtrar por tag '${escHtml(t)}'">🏷️ ${escHtml(t)}</span>`).join("")}
       </div>`
      : "";

  return `
    <div class="subject-item is-subtopic-row ${isFinished ? "is-finished" : ""}" id="subject-row-${sub.id}"
      onclick="event.stopPropagation()">
      <div class="subject-item-left" style="padding-left:32px;">
        <span class="subtopic-branch-icon">↳</span>
        <span class="subtopic-number">${rootIdx + 1}.${childIdx + 1}</span>
        <span class="subject-name-text subtopic-name"
          onclick="event.stopPropagation(); window.__openSubjectDetail('${conc.id}', '${disc.id}', '${sub.id}', 'disciplinas')"
          title="Abrir Dashboard de Revisão FSRS de '${escHtml(sub.name || "Subtópico")}">
          ${escHtml(sub.name || "Subtópico sem nome")}
        </span>
        ${subTagsHTML}
      </div>
      <div style="flex:1;min-width:12px;"></div>
      <div class="subject-actions" onclick="event.stopPropagation()">
        <button class="btn btn-xs ${isFinished ? "btn-success" : "btn-ghost"} btn-finish-subject"
          onclick="window.__discToggleSubjectFinished('${conc.id}', '${disc.id}', '${sub.id}')"
          title="${isFinished ? "Subtópico finalizado (clique para reabrir)" : "Marcar subtópico como finalizado"}"
          style="font-size:11px;padding:3px 10px;font-weight:600;letter-spacing:0.02em;border-radius:var(--radius-sm);${isFinished ? "" : "border:1px solid var(--border);color:var(--text-2);"}">
          ${isFinished ? "✓ Finalizado" : "Finalizar"}
        </button>
        <div class="subject-edit-btns">
          <button class="btn btn-xs btn-ghost" onclick="window.__discMoveSubject('${conc.id}', '${disc.id}', '${sub.id}', -1)" title="Mover para cima" ${childIdx === 0 ? 'disabled style="opacity:0.3"' : ""}>↑</button>
          <button class="btn btn-xs btn-ghost" onclick="window.__discMoveSubject('${conc.id}', '${disc.id}', '${sub.id}', 1)" title="Mover para baixo" ${childIdx === totalChildren - 1 ? 'disabled style="opacity:0.3"' : ""}>↓</button>
          <button class="errata-delete" onclick="window.__discRemoveSubject('${conc.id}', '${disc.id}', '${sub.id}')" title="Remover subtópico">✕</button>
        </div>
      </div>
    </div>
  `;
}

// ══════════════════════════════════════════════
// ══════════════════════════════════════════════
// BLOCOS DE ESTUDO SECTION (COLLAPSIBLE)
// ══════════════════════════════════════════════

function buildBlocosSection() {
  if (S.blocks.length === 0) {
    return `
      <div class="card mb16">
        <div class="card-body" style="text-align:center;padding:48px 20px;">
          <div style="font-size:48px;margin-bottom:16px;">📋</div>
          <h2 style="font-size:20px;font-weight:600;margin-bottom:8px;color:var(--text);">Nenhum bloco criado</h2>
          <p style="font-size:14px;color:var(--text-2);margin-bottom:24px;max-width:400px;margin-left:auto;margin-right:auto;">
            Crie blocos para organizar suas disciplinas e definir a ordem do ciclo de estudos.
          </p>
          <button class="btn btn-primary" onclick="window.__discAddBlock()">+ Criar primeiro bloco</button>
        </div>
      </div>
    `;
  }

  return S.blocks
    .map((block, bi) => {
      const isBlockOpen = !closedBlocos.has(bi);
      const cls = getBlockColor(bi);
      const resolved = resolveBlockDisciplines(block);
      const total = resolved.length;
      const done = getDiscCompletedCount(block);
      const pct = total > 0 ? Math.round((done / total) * 100) : 0;

      const discRows = resolved
        .map((disc, di) => {
          const concName = disc.concursoName || "?";
          const isMixed = hasMixedConcursos(block);
          const concLabel = isMixed
            ? ` <span class="fs11 text-3">(${concName})</span>`
            : "";
          const discTagsHTML =
            disc.tags && disc.tags.length > 0
              ? `<div class="papirei-tag-list" style="margin:0 6px;">${disc.tags.map((t) => `<span class="papirei-tag">🏷️ ${escHtml(t)}</span>`).join("")}</div>`
              : "";

          const isFinished = Boolean(disc.isFinished);

          return `
        <div class="disc-block-card-item">
          <div class="disc-badge ${cls}">D${di + 1}</div>
          <div class="disc-name fw600" style="flex:1;display:flex;align-items:center;gap:6px;flex-wrap:wrap;transition:color 0.2s;">
            <span>${escHtml(disc.name)}${concLabel}</span>
            ${discTagsHTML}
          </div>
          <button class="btn btn-xs btn-block-status ${isFinished ? "status-done" : "status-pending"}"
            onclick="window.__discToggleBlockDiscFinished(${bi}, ${di})"
            title="${isFinished ? "Disciplina finalizada (clique para alternar para em andamento)" : "Clique para marcar disciplina como finalizada"}"
          >
            ${isFinished ? "✓ FINALIZADA" : "EM ANDAMENTO"}
          </button>
          <button class="errata-delete" onclick="window.__discRemoveFromBlock(${bi}, ${di})" title="Remover do bloco">✕</button>
        </div>
      `;
        })
        .join("");

      const isActive = S.activeBlock === bi || block.active === true;

      return `
      <div class="card mb16" id="block-card-${bi}">
        <div class="card-header" style="background:var(--${cls}-bg);color:var(--${cls}-text);border-bottom-color:var(--${cls}-border);cursor:pointer;user-select:none;display:flex;align-items:center;gap:8px;"
          onclick="window.__discToggleBlockCard(${bi})">
          <span class="concurso-arrow ${isBlockOpen ? "open" : ""}" style="color:inherit;">▶</span>
          <span class="fs12" style="color:var(--text-3);white-space:nowrap;font-weight:500;">Nome do bloco:</span>
          <input class="assunto-input" value="${escHtml(block.name)}"
            onclick="event.stopPropagation()"
            onchange="window.__discRenameBlock(${bi}, this.value)"
            placeholder="Nome do bloco"
            style="background:transparent;border:none;color:inherit;font-weight:600;font-size:13px;padding:0;flex:1;">
          <span class="nav-badge ${cls}" style="margin-right:4px;">${done}/${total}</span>
          <button class="btn btn-xs ${isActive ? "btn-success" : "btn-ghost"}"
            onclick="event.stopPropagation(); window.__discToggleBlockActive(${bi})"
            title="${isActive ? "Bloco ativo no ciclo" : "Definir como bloco ativo"}"
            style="margin-right:4px;">
            ${isActive ? "● Ativo" : "○ Inativo"}
          </button>
          <button class="btn btn-xs btn-ghost" onclick="event.stopPropagation(); window.__openBlockCycle(${bi})" title="Acessar calendário do ciclo deste bloco" style="color:inherit;margin-right:4px;font-weight:600;">Ver Ciclo ↗</button>
          <button class="errata-delete" onclick="event.stopPropagation(); window.__discRemoveBlock(${bi})" title="Remover bloco" style="color:inherit;">✕</button>
        </div>
        <div class="block-body ${isBlockOpen ? "open" : ""}" id="block-body-${bi}">
          <!-- Barra de Progresso do Bloco -->
          <div style="padding:14px 20px 10px;border-bottom:1px solid var(--border);">
            <div class="progress-label" style="display:flex;justify-content:space-between;margin-bottom:6px;font-size:12px;color:var(--text-2);">
              <span>Progresso do bloco</span>
              <span style="font-weight:600;color:var(--text);font-family:var(--font-heading);">${done}/${total} finalizadas</span>
            </div>
            <div class="progress-bar" style="height:6px;background:rgba(255,255,255,0.06);border-radius:4px;overflow:hidden;">
              <div class="progress-fill fill-${cls}" style="width:${pct}%;height:100%;transition:width 0.3s var(--ease);"></div>
            </div>
          </div>

          <div style="padding:4px 0;">
            ${discRows || '<div class="subject-empty">Nenhuma disciplina neste bloco</div>'}
          </div>

          <div class="card-body" style="border-top:1px solid var(--border);padding:12px 16px;">
            <button class="btn btn-sm" onclick="window.__discAddToBlock(${bi})">+ Adicionar disciplina ao bloco</button>
          </div>
        </div>
      </div>
    `;
    })
    .join("");
}

// ══════════════════════════════════════════════
// HANDLER REGISTRATION
// ══════════════════════════════════════════════

function registerConcursoHandlers() {
  window.__discToggleConcursoCard = (concId) => {
    if (closedConcursos.has(concId)) {
      closedConcursos.delete(concId);
    } else {
      closedConcursos.add(concId);
    }
    const card = document.getElementById(`concurso-${concId}`);
    const body = document.getElementById(`concurso-body-${concId}`);
    const arrow = card?.querySelector(".concurso-arrow");
    const metaHint = card?.querySelector(".concurso-meta span:last-child");
    if (body) body.classList.toggle("open");
    if (arrow) arrow.classList.toggle("open");
    if (metaHint) {
      metaHint.innerText = closedConcursos.has(concId)
        ? "clique para expandir"
        : "clique para recolher";
    }
  };

  window.__discAddConcurso = () => {
    let selectedMode = "exam";
    openModal(`
      <div class="modal-title">Novo Grupo de Estudo</div>
      <div class="modal-sub">Adicione um grupo para organizar suas matérias. Escolha a finalidade para calibrar o template de pesos e agendamentos.</div>

      <div class="form-group mb16">
        <label class="form-label" style="font-weight:700;">Nome do Grupo</label>
        <input class="form-input" id="new-concurso-name" placeholder="Ex: TJ SP - Escrevente, Medicina ENEM, Desenvolvimento Web, Inglês..." autofocus>
      </div>

      <div class="form-group mb20">
        <label class="form-label" style="font-weight:700;margin-bottom:10px;display:block;">Finalidade & Modo de Agendamento</label>
        
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;">
          <!-- Opção 1: Concurso / Vestibular -->
          <label class="mode-select-card active" id="mode-card-exam" onclick="window.__selectGroupMode('exam')" style="cursor:pointer;background:rgba(212,148,60,0.08);border:2px solid var(--primary);border-radius:var(--radius-lg);padding:14px 16px;display:block;transition:all 0.2s;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
              <span style="font-weight:700;font-size:13.5px;color:var(--primary-text);display:flex;align-items:center;gap:6px;">
                🎯 Concurso / Vestibular
              </span>
              <input type="radio" name="new-group-mode" value="exam" checked style="accent-color:var(--primary);">
            </div>
            <div style="font-size:11.5px;color:var(--text-2);line-height:1.4;">
              Aplica pesos de edital (%), questões de prova, matérias eliminatórias e ciclo de interleaving anti-horário.
            </div>
          </label>

          <!-- Opção 2: Geral / Livre -->
          <label class="mode-select-card" id="mode-card-general" onclick="window.__selectGroupMode('general')" style="cursor:pointer;background:rgba(255,255,255,0.03);border:1px solid var(--border);border-radius:var(--radius-lg);padding:14px 16px;display:block;transition:all 0.2s;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
              <span style="font-weight:700;font-size:13.5px;color:var(--text);display:flex;align-items:center;gap:6px;">
                📚 Geral / Livre
              </span>
              <input type="radio" name="new-group-mode" value="general" style="accent-color:var(--primary);">
            </div>
            <div style="font-size:11.5px;color:var(--text-2);line-height:1.4;">
              Foco 100% no FSRS biológico (urgência e dificuldade), ideal para faculdade, idiomas, livros e habilidades.
            </div>
          </label>
        </div>
      </div>

      <div class="modal-actions">
        <button class="btn" data-modal-close onclick="window.__closeModal()">Cancelar</button>
        <button class="btn btn-primary" onclick="window.__discSaveConcurso()">Criar Grupo</button>
      </div>
    `);

    window.__selectGroupMode = (mode) => {
      selectedMode = mode;
      const cardExam = document.getElementById("mode-card-exam");
      const cardGen = document.getElementById("mode-card-general");
      const radioExam = cardExam?.querySelector("input");
      const radioGen = cardGen?.querySelector("input");
      if (mode === "exam") {
        if (cardExam) {
          cardExam.style.border = "2px solid var(--primary)";
          cardExam.style.background = "rgba(212,148,60,0.08)";
        }
        if (cardGen) {
          cardGen.style.border = "1px solid var(--border)";
          cardGen.style.background = "rgba(255,255,255,0.03)";
        }
        if (radioExam) radioExam.checked = true;
        if (radioGen) radioGen.checked = false;
      } else {
        if (cardGen) {
          cardGen.style.border = "2px solid var(--primary)";
          cardGen.style.background = "rgba(212,148,60,0.08)";
        }
        if (cardExam) {
          cardExam.style.border = "1px solid var(--border)";
          cardExam.style.background = "rgba(255,255,255,0.03)";
        }
        if (radioGen) radioGen.checked = true;
        if (radioExam) radioExam.checked = false;
      }
      window.__selectedNewGroupMode = mode;
    };
    window.__selectedNewGroupMode = "exam";
    setTimeout(
      () => document.getElementById("new-concurso-name")?.focus(),
      100,
    );
  };

  window.__discSaveConcurso = () => {
    const name = document.getElementById("new-concurso-name")?.value?.trim();
    if (!name) {
      toast("Informe o nome do grupo");
      return;
    }
    const mode = window.__selectedNewGroupMode || "exam";

    if (!S.concursos) S.concursos = [];
    S.concursos.push({
      id: genId(),
      name,
      mode,
      tipo: mode === "general" ? "geral" : "concurso",
      active: true,
      createdAt: new Date().toISOString().slice(0, 10),
      source: "manual",
      editalPdf: null,
      metadata: {},
      disciplines: [],
    });
    persist();
    closeModal();
    renderDisciplinas();
    renderSidebar();
    toast(
      `Grupo "${name}" (${mode === "general" ? "Modo Geral" : "Modo Concurso"}) criado!`,
    );
  };

  window.__discOpenEditModeModal = (concId) => {
    const conc = getConcursoById(concId);
    if (!conc) return;
    let selectedMode = conc.mode || "exam";

    openModal(`
      <div class="modal-title">⚙️ Configurar Modo do Grupo: ${escHtml(conc.name)}</div>
      <div class="modal-sub">Alterne o modo do grupo para calibrar como o algoritmo Osíris e o FSRS calculam as prioridades das matérias e assuntos.</div>

      <div class="form-group mb20">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;">
          <!-- Opção 1: Concurso / Vestibular -->
          <label class="mode-select-card" id="edit-mode-card-exam" onclick="window.__selectEditGroupMode('exam')"
            style="cursor:pointer;background:${selectedMode === "exam" ? "rgba(212,148,60,0.08)" : "rgba(255,255,255,0.03)"};border:${selectedMode === "exam" ? "2px solid var(--primary)" : "1px solid var(--border)"};border-radius:var(--radius-lg);padding:14px 16px;display:block;transition:all 0.2s;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
              <span style="font-weight:700;font-size:13.5px;color:${selectedMode === "exam" ? "var(--primary-text)" : "var(--text)"};display:flex;align-items:center;gap:6px;">
                🎯 Concurso / Vestibular
              </span>
              <input type="radio" name="edit-group-mode" value="exam" ${selectedMode === "exam" ? "checked" : ""} style="accent-color:var(--primary);">
            </div>
            <div style="font-size:11.5px;color:var(--text-2);line-height:1.4;">
              Template estratégico com pesos de edital (%), questões estimadas na prova, critérios eliminatórios e ciclo de interleaving.
            </div>
          </label>

          <!-- Opção 2: Geral / Livre -->
          <label class="mode-select-card" id="edit-mode-card-general" onclick="window.__selectEditGroupMode('general')"
            style="cursor:pointer;background:${selectedMode === "general" ? "rgba(212,148,60,0.08)" : "rgba(255,255,255,0.03)"};border:${selectedMode === "general" ? "2px solid var(--primary)" : "1px solid var(--border)"};border-radius:var(--radius-lg);padding:14px 16px;display:block;transition:all 0.2s;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
              <span style="font-weight:700;font-size:13.5px;color:${selectedMode === "general" ? "var(--primary-text)" : "var(--text)"};display:flex;align-items:center;gap:6px;">
                📚 Geral / Livre
              </span>
              <input type="radio" name="edit-group-mode" value="general" ${selectedMode === "general" ? "checked" : ""} style="accent-color:var(--primary);">
            </div>
            <div style="font-size:11.5px;color:var(--text-2);line-height:1.4;">
              Template focado 100% na biologia da memória FSRS (urgência e dificuldade), ideal para faculdade, idiomas, leituras e habilidades.
            </div>
          </label>
        </div>
      </div>

      <!-- Aviso Explicativo da Mudança -->
      <div style="background:rgba(212,148,60,0.08);border:1px solid rgba(212,148,60,0.25);border-radius:var(--radius-lg);padding:14px 18px;margin-bottom:20px;">
        <div style="font-size:12.5px;font-weight:700;color:var(--primary-text);margin-bottom:4px;display:flex;align-items:center;gap:6px;">
          ℹ️ Impacto da alteração nos assuntos:
        </div>
        <div style="font-size:12px;color:var(--text-2);line-height:1.5;">
          Ao alternar o modo, todos os assuntos e subtópicos vinculados a este grupo terão seu algoritmo de recomendação recalculado imediatamente. Os parâmetros específicos do modo anterior permanecerão preservados no banco de dados.
        </div>
      </div>

      <div class="modal-actions">
        <button class="btn" data-modal-close onclick="window.__closeModal()">Cancelar</button>
        <button class="btn btn-primary" onclick="window.__discSaveConcursoMode('${concId}')">Salvar Alteração</button>
      </div>
    `);

    window.__selectEditGroupMode = (mode) => {
      selectedMode = mode;
      const cardExam = document.getElementById("edit-mode-card-exam");
      const cardGen = document.getElementById("edit-mode-card-general");
      const radioExam = cardExam?.querySelector("input");
      const radioGen = cardGen?.querySelector("input");
      if (mode === "exam") {
        if (cardExam) {
          cardExam.style.border = "2px solid var(--primary)";
          cardExam.style.background = "rgba(212,148,60,0.08)";
        }
        if (cardGen) {
          cardGen.style.border = "1px solid var(--border)";
          cardGen.style.background = "rgba(255,255,255,0.03)";
        }
        if (radioExam) radioExam.checked = true;
        if (radioGen) radioGen.checked = false;
      } else {
        if (cardGen) {
          cardGen.style.border = "2px solid var(--primary)";
          cardGen.style.background = "rgba(212,148,60,0.08)";
        }
        if (cardExam) {
          cardExam.style.border = "1px solid var(--border)";
          cardExam.style.background = "rgba(255,255,255,0.03)";
        }
        if (radioGen) radioGen.checked = true;
        if (radioExam) radioExam.checked = false;
      }
      window.__selectedEditGroupMode = mode;
    };
    window.__selectedEditGroupMode = selectedMode;
  };

  window.__discSaveConcursoMode = (concId) => {
    const conc = getConcursoById(concId);
    if (!conc) return;
    const newMode = window.__selectedEditGroupMode || "exam";
    conc.mode = newMode;
    conc.tipo = newMode === "general" ? "geral" : "concurso";
    persist();
    closeModal();
    renderDisciplinas();
    renderSidebar();
    toast(
      `Modo do grupo "${conc.name}" alterado para ${newMode === "general" ? "Geral / Livre" : "Concurso / Vestibular"}!`,
    );
  };

  window.__discRenameConcurso = (concId, newName) => {
    const conc = getConcursoById(concId);
    if (!conc) return;
    conc.name = newName.trim() || conc.name;
    persist();
    renderSidebar();
  };

  window.__discToggleConcurso = (concId) => {
    const conc = getConcursoById(concId);
    if (!conc) return;
    conc.active = !conc.active;
    conc.status = conc.active ? "active" : "inactive";
    persist();
    renderDisciplinas();
    renderSidebar();
    toast(conc.active ? `"${conc.name}" ativado` : `"${conc.name}" desativado`);
  };

  window.__discRemoveConcurso = async (concId) => {
    const conc = getConcursoById(concId);
    if (!conc) return;
    const ok = await confirmDialog(
      `Remover "${conc.name}"?`,
      "Todas as disciplinas e assuntos deste grupo serão perdidos. Blocos que usam essas disciplinas serão afetados.",
    );
    if (!ok) return;

    // Remove refs to this concurso's disciplines from blocks
    S.blocks.forEach((block) => {
      if (block.disciplineRefs) {
        block.disciplineRefs = block.disciplineRefs.filter(
          (r) => r.concursoId !== concId,
        );
      }
    });

    S.concursos = S.concursos.filter((c) => c.id !== concId);
    persist();
    renderDisciplinas();
    renderSidebar();
    emitBlocksChanged();
    toast(`"${conc.name}" removido`);
  };

  window.__discCreateBlockFromGroup = (concId) => {
    const conc = getConcursoById(concId);
    if (!conc) return;
    if (!conc.disciplines || conc.disciplines.length === 0) {
      toast("Adicione disciplinas ao grupo antes de criar um bloco.");
      return;
    }

    const defaultBlockName = conc.name || `Bloco ${S.blocks.length + 1}`;

    openModal(`
      <div class="modal-title">Criar Bloco de Estudos</div>
      <div class="modal-sub">Crie um bloco contendo as <strong>${conc.disciplines.length}</strong> disciplinas do grupo "<strong>${escHtml(conc.name)}</strong>"</div>
      <div class="form-group mt16">
        <label class="form-label">Nome do bloco</label>
        <input class="form-input" id="new-group-block-name" value="${escHtml(defaultBlockName)}" placeholder="Ex: ${escHtml(defaultBlockName)}" autofocus>
      </div>
      <div class="modal-actions">
        <button class="btn" data-modal-close onclick="window.__closeModal()">Cancelar</button>
        <button class="btn btn-primary" onclick="window.__discSaveBlockFromGroup('${conc.id}')">Criar Bloco</button>
      </div>
    `);
    setTimeout(() => {
      const input = document.getElementById("new-group-block-name");
      if (input) {
        input.focus();
        input.select();
      }
    }, 100);
  };

  window.__discSaveBlockFromGroup = (concId) => {
    const conc = getConcursoById(concId);
    if (!conc) return;

    const inputName = document
      .getElementById("new-group-block-name")
      ?.value?.trim();
    const blockName = inputName || conc.name || `Bloco ${S.blocks.length + 1}`;

    const sortedDiscs = [...conc.disciplines].sort(
      (a, b) => (a.order ?? 0) - (b.order ?? 0),
    );

    const newBlock = {
      id: genId(),
      name: blockName,
      cycle: 1,
      disciplineRefs: sortedDiscs.map((d) => ({
        disciplineId: d.id,
        concursoId: conc.id,
        cycleDone: [],
      })),
    };

    if (!S.blocks) S.blocks = [];
    S.blocks.push(newBlock);
    if (S.blocks.length === 1 || S.activeBlock < 0) {
      S.activeBlock = S.blocks.length - 1;
    }

    // Switch to 'blocos' tab
    activeDisciplinasTab = "blocos";

    persist();
    closeModal();
    renderDisciplinas();
    renderSidebar();
    emitBlocksChanged();
    toast(`Bloco "${blockName}" criado com ${sortedDiscs.length} disciplinas!`);
  };
}

function registerDisciplineHandlers() {
  window.__discToggleAccordion = (discId) => {
    if (openAccordions.has(discId)) {
      openAccordions.delete(discId);
    } else {
      openAccordions.add(discId);
    }
    const body = document.getElementById(`disc-body-${discId}`);
    const header = body?.previousElementSibling;
    const arrow = header?.querySelector(".disc-accordion-arrow");
    if (body) body.classList.toggle("open");
    if (arrow) arrow.classList.toggle("open");
  };

  window.__discAddDiscipline = (concId) => {
    const conc = getConcursoById(concId);
    if (!conc) return;
    const order = conc.disciplines.length;
    const newDisc = {
      id: genId(),
      name: `Disciplina ${order + 1}`,
      order,
      weight: null,
      questionCount: null,
      tags: [],
      metadata: {},
      subjects: [],
    };
    conc.disciplines.push(newDisc);
    closedConcursos.delete(concId);
    openAccordions.add(newDisc.id);
    persist();
    renderDisciplinas();
    renderSidebar();
    toast("Disciplina adicionada");
  };

  window.__discRenameDiscipline = (concId, discId, newName) => {
    const conc = getConcursoById(concId);
    if (!conc) return;
    const disc = conc.disciplines.find((d) => d.id === discId);
    if (!disc) return;
    disc.name = newName.trim() || disc.name;
    persist();
    renderSidebar();
  };

  window.__discMoveDiscipline = (concId, discId, direction) => {
    const conc = getConcursoById(concId);
    if (!conc) return;

    const sorted = [...conc.disciplines].sort(
      (a, b) => (a.order ?? 0) - (b.order ?? 0),
    );
    const idx = sorted.findIndex((d) => d.id === discId);
    const newIdx = idx + direction;
    if (newIdx < 0 || newIdx >= sorted.length) return;

    const tempOrder = sorted[idx].order;
    sorted[idx].order = sorted[newIdx].order;
    sorted[newIdx].order = tempOrder;

    persist();
    renderDisciplinas();
  };

  window.__discRemoveDiscipline = async (concId, discId) => {
    const conc = getConcursoById(concId);
    if (!conc) return;
    const disc = conc.disciplines.find((d) => d.id === discId);
    if (!disc) return;
    const ok = await confirmDialog(
      `Remover "${disc.name}"?`,
      "Os assuntos desta disciplina serão perdidos.",
    );
    if (!ok) return;

    conc.disciplines = conc.disciplines.filter((d) => d.id !== discId);
    S.blocks.forEach((block) => {
      if (block.disciplineRefs) {
        block.disciplineRefs = block.disciplineRefs.filter(
          (r) => r.disciplineId !== discId,
        );
      }
    });
    openAccordions.delete(discId);
    persist();
    renderDisciplinas();
    renderSidebar();
    emitBlocksChanged();
  };
}

function registerSubjectHandlers() {
  window.__discToggleSubjectCollapse = (subId) => {
    if (closedSubjects.has(subId)) {
      closedSubjects.delete(subId);
    } else {
      closedSubjects.add(subId);
    }
    renderDisciplinas();
  };

  window.__discAddSubject = (concId, discId, parentId = null) => {
    const conc = getConcursoById(concId);
    if (!conc) return;
    const disc = conc.disciplines.find((d) => d.id === discId);
    if (!disc) return;

    const parentSubject = parentId
      ? disc.subjects?.find((s) => s.id === parentId)
      : null;
    const isSubtopic = Boolean(parentSubject);

    openModal(`
      <div class="modal-title">${isSubtopic ? "➕ Novo Subtópico" : "➕ Novo Assunto"}</div>
      <div class="modal-sub">
        ${
          isSubtopic
            ? `Adicionar subtópico ao assunto "<strong>${escHtml(parentSubject.name || "Assunto")}</strong>" (${escHtml(disc.name)})`
            : `Adicionar novo assunto à disciplina "<strong>${escHtml(disc.name)}</strong>"`
        }
      </div>
      <div class="form-group mt16">
        <label class="form-label">${isSubtopic ? "Nome do Subtópico" : "Nome do Assunto"}</label>
        <input class="form-input" id="new-subject-modal-name"
          placeholder="${isSubtopic ? "Ex: Art. 5º, incisos I a X" : "Ex: Direitos e Garantias Fundamentais"}"
          autofocus
          onkeydown="if(event.key === 'Enter') window.__discConfirmAddSubject('${conc.id}', '${disc.id}', ${parentId ? `'${parentId}'` : "null"})">
      </div>
      <div class="modal-actions">
        <button class="btn" data-modal-close onclick="window.__closeModal()">Cancelar</button>
        <button class="btn btn-primary" onclick="window.__discConfirmAddSubject('${conc.id}', '${disc.id}', ${parentId ? `'${parentId}'` : "null"})">
          ${isSubtopic ? "Adicionar Subtópico" : "Adicionar Assunto"}
        </button>
      </div>
    `);

    setTimeout(() => {
      document.getElementById("new-subject-modal-name")?.focus();
    }, 80);
  };

  window.__discConfirmAddSubject = (concId, discId, parentId = null) => {
    const name = document
      .getElementById("new-subject-modal-name")
      ?.value?.trim();
    if (!name) {
      toast("Informe o nome do " + (parentId ? "subtópico" : "assunto"));
      return;
    }

    const conc = getConcursoById(concId);
    if (!conc) return;
    const disc = conc.disciplines.find((d) => d.id === discId);
    if (!disc) return;
    if (!disc.subjects) disc.subjects = [];

    const depth = parentId ? 1 : 0;
    const order = disc.subjects.length;

    const newSub = {
      id: genId(),
      name,
      order,
      studiedDates: [],
      depth,
      parentId: parentId || null,
      tags: [],
      editalRef: null,
      metadata: {},
    };

    disc.subjects.push(newSub);
    openAccordions.add(discId);
    if (parentId) {
      closedSubjects.delete(parentId); // auto-expand parent to show new subtopic
    }
    persist();
    closeModal();
    renderDisciplinas();
    renderSidebar();
    toast(`${parentId ? "Subtópico" : "Assunto"} "${name}" adicionado!`);
  };

  window.__discRenameSubject = (concId, discId, subId, newName) => {
    const conc = getConcursoById(concId);
    if (!conc) return;
    const disc = conc.disciplines.find((d) => d.id === discId);
    if (!disc) return;
    const sub = disc.subjects.find((s) => s.id === subId);
    if (!sub) return;
    sub.name = newName;
    persist();
  };

  window.__discToggleSubjectFinished = (concId, discId, subId) => {
    const res = toggleSubjectFinishedState(concId, discId, subId);
    if (!res || !res.success) return;

    if (res.isFinished) {
      if (res.hasChildren) {
        toast(`"${res.subjectName || "Assunto"}" e seus subtópicos finalizados e adicionados à fila de revisão! 🧠`);
      } else {
        toast(`"${res.subjectName || (res.isSubtopic ? "Subtópico" : "Assunto")}" finalizado e adicionado à fila de revisão! 🧠`);
      }
    } else {
      if (res.hasChildren) {
        toast("Finalização desmarcada — subtópicos removidos da fila de revisão");
      } else {
        toast("Finalização desmarcada — removido da fila de revisão");
      }
    }

    renderDisciplinas();
  };

  window.__discMoveSubject = (concId, discId, subId, direction) => {
    const conc = getConcursoById(concId);
    if (!conc) return;
    const disc = conc.disciplines.find((d) => d.id === discId);
    if (!disc || !disc.subjects) return;

    const targetSub = disc.subjects.find((s) => s.id === subId);
    if (!targetSub) return;

    // Sibling items under the same parent (or all root items)
    const siblings = disc.subjects
      .filter((s) => (s.parentId || null) === (targetSub.parentId || null))
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

    const idx = siblings.findIndex((s) => s.id === subId);
    const newIdx = idx + direction;
    if (newIdx < 0 || newIdx >= siblings.length) return;

    const tempOrder = siblings[idx].order;
    siblings[idx].order = siblings[newIdx].order;
    siblings[newIdx].order = tempOrder;

    persist();
    renderDisciplinas();
  };

  window.__discRemoveSubject = async (concId, discId, subId) => {
    const conc = getConcursoById(concId);
    if (!conc) return;
    const disc = conc.disciplines.find((d) => d.id === discId);
    if (!disc) return;

    const targetSub = disc.subjects?.find((s) => s.id === subId);
    const isSubtopic = Boolean(targetSub?.parentId);

    const ok = await confirmDialog(
      `Remover "${targetSub?.name || (isSubtopic ? "subtópico" : "assunto")}"?`,
      isSubtopic
        ? "O subtópico será removido."
        : "O assunto e todos os seus subtópicos vinculados serão removidos permanentemente.",
    );
    if (!ok) return;

    const toRemove = new Set([subId]);
    let changed = true;
    while (changed) {
      changed = false;
      disc.subjects.forEach((s) => {
        if (s.parentId && toRemove.has(s.parentId) && !toRemove.has(s.id)) {
          toRemove.add(s.id);
          changed = true;
        }
      });
    }

    disc.subjects = disc.subjects.filter((s) => !toRemove.has(s.id));
    toRemove.forEach((id) => closedSubjects.delete(id));
    persist();
    renderDisciplinas();
    renderSidebar();
    toast(`"${targetSub?.name || "Item"}" removido`);
  };
}

function registerBlockHandlers() {
  window.__discToggleBlockCard = (bi) => {
    if (closedBlocos.has(bi)) {
      closedBlocos.delete(bi);
    } else {
      closedBlocos.add(bi);
    }
    const card = document.getElementById(`block-card-${bi}`);
    const body = document.getElementById(`block-body-${bi}`);
    const arrow = card?.querySelector(".concurso-arrow");
    if (body) body.classList.toggle("open");
    if (arrow) arrow.classList.toggle("open");
  };

  window.__discAddBlock = () => {
    const newIndex = S.blocks.length;
    S.blocks.push({
      id: "blk_" + genId(),
      name: `Bloco ${newIndex + 1}`,
      cycle: 1,
      disciplineRefs: [],
    });
    if (S.blocks.length === 1) S.activeBlock = 0;
    activeDisciplinasTab = "blocos"; // Switch to blocos tab automatically
    persist();
    renderDisciplinas();
    renderSidebar();
    emitBlocksChanged();
    toast(`Bloco ${newIndex + 1} criado!`);
  };

  window.__discRenameBlock = (bi, newName) => {
    if (!S.blocks[bi]) return;
    S.blocks[bi].name = newName.trim() || S.blocks[bi].name;
    persist();
    renderSidebar();
  };

  window.__discRemoveBlock = async (bi) => {
    const block = S.blocks[bi];
    if (!block) return;
    const ok = await confirmDialog(
      `Remover "${block.name}"?`,
      "O progresso de ciclos deste bloco será perdido.",
    );
    if (!ok) return;
    S.blocks.splice(bi, 1);
    if (S.activeBlock >= S.blocks.length)
      S.activeBlock = Math.max(0, S.blocks.length - 1);
    persist();
    renderDisciplinas();
    renderSidebar();
    emitBlocksChanged();
  };

  window.__discAddToBlock = (bi) => {
    const block = S.blocks[bi];
    if (!block) return;

    const allDiscs = [];
    (S.concursos || []).forEach((conc) => {
      if (!conc.active) return;
      conc.disciplines.forEach((disc) => {
        const alreadyInBlock = (block.disciplineRefs || []).some(
          (r) => r.disciplineId === disc.id,
        );
        allDiscs.push({
          ...disc,
          concursoId: conc.id,
          concursoName: conc.name,
          alreadyInBlock,
        });
      });
    });

    if (allDiscs.length === 0) {
      toast(
        "Nenhuma disciplina disponível. Crie um grupo e adicione disciplinas primeiro.",
      );
      return;
    }

    const checkboxes = allDiscs
      .map(
        (d) => `
      <label class="micro-check-item" style="${d.alreadyInBlock ? "opacity:0.4" : ""}">
        <input type="checkbox" class="micro-checkbox disc-block-check"
          value="${d.id}" data-conc="${d.concursoId}"
          ${d.alreadyInBlock ? "disabled checked" : ""}>
        <span class="micro-name">${escHtml(d.name)}</span>
        <span class="fs11 text-3" style="margin-left:auto">${d.concursoName}</span>
      </label>
    `,
      )
      .join("");

    openModal(`
      <div class="modal-title">Adicionar disciplinas ao ${block.name}</div>
      <div class="modal-sub">Selecione disciplinas de qualquer grupo ativo</div>
      <div class="micro-check-list" style="max-height:300px;overflow-y:auto;">
        ${checkboxes}
      </div>
      <div class="modal-actions">
        <button class="btn" data-modal-close onclick="window.__closeModal()">Cancelar</button>
        <button class="btn btn-primary" onclick="window.__discSaveToBlock(${bi})">Adicionar</button>
      </div>
    `);
  };

  window.__discSaveToBlock = (bi) => {
    const block = S.blocks[bi];
    if (!block) return;
    if (!block.disciplineRefs) block.disciplineRefs = [];

    const checkboxes = document.querySelectorAll(
      ".disc-block-check:checked:not(:disabled)",
    );
    let added = 0;

    checkboxes.forEach((cb) => {
      const discId = cb.value;
      const concId = cb.dataset.conc;
      if (block.disciplineRefs.some((r) => r.disciplineId === discId)) return;

      block.disciplineRefs.push({
        disciplineId: discId,
        concursoId: concId,
        cycleDone: [],
      });
      added++;
    });

    persist();
    closeModal();
    renderDisciplinas();
    renderSidebar();
    emitBlocksChanged();
    if (added > 0)
      toast(
        `${added} disciplina${added > 1 ? "s" : ""} adicionada${added > 1 ? "s" : ""} ao ${block.name}`,
      );
  };

  window.__discRemoveFromBlock = async (bi, di) => {
    const block = S.blocks[bi];
    if (!block || !block.disciplineRefs) return;
    const ref = block.disciplineRefs[di];
    if (!ref) return;

    const result = getDisciplineById(ref.disciplineId);
    const name = result?.discipline?.name || "Disciplina";

    block.disciplineRefs.splice(di, 1);
    persist();
    renderDisciplinas();
    renderSidebar();
    emitBlocksChanged();
    toast(`"${name}" removida do ${block.name}`);
  };

  window.__discToggleGroupDiscFinished = (concId, discId) => {
    const disc =
      getDisciplineInConcurso(concId, discId) ||
      getDisciplineById(discId)?.discipline;
    const discName = disc?.name || "Disciplina";

    // 1. Bloqueio se estiver em ciclo de estudos ativo
    if (isDisciplineInActiveCycle(discId)) {
      openModal(`
        <div class="modal-title" style="display:flex;align-items:center;gap:8px;">
          <span>⚠️</span> Disciplina Vinculada ao Ciclo
        </div>
        <div class="modal-sub" style="margin-bottom:20px;line-height:1.5;">
          A disciplina <strong>${escHtml(discName)}</strong> está vinculada ao <strong>Ciclo de Estudos em andamento</strong>.<br><br>
          Quando um ciclo está ativo, o status de finalização das matérias é <strong>gerenciado automaticamente pelo cumprimento dos dias no calendário do ciclo</strong>.<br><br>
          Para alterar manualmente o status desta matéria, pause ou encerre o ciclo de estudos primeiro.
        </div>
        <div class="modal-actions">
          <button class="btn btn-primary" data-modal-close onclick="window.__closeModal()">Entendi</button>
        </div>
      `);
      return;
    }

    const isCurrentlyDone = isGroupDisciplineFinished(concId, discId);

    if (!isCurrentlyDone) {
      // Marcando como Finalizada: verificar se está em algum bloco
      const linkedBlocks = getBlocksContainingDiscipline(discId);
      if (linkedBlocks.length > 0) {
        const blockNames = linkedBlocks
          .map((b) => escHtml(b.block.name))
          .join(", ");
        openModal(`
          <div class="modal-title" style="display:flex;align-items:center;gap:8px;">
            <span>🔄</span> Sincronizar com Bloco de Estudos
          </div>
          <div class="modal-sub" style="margin-bottom:20px;line-height:1.5;">
            A disciplina <strong>${escHtml(discName)}</strong> também está presente no(s) bloco(s): <strong>${blockNames}</strong>.<br><br>
            Deseja marcá-la como <strong>finalizada</strong> no(s) bloco(s) também?
          </div>
          <div class="modal-actions" style="flex-direction:column;gap:8px;">
            <button class="btn btn-primary" id="btn-sync-finish-both" style="width:100%;font-weight:700;">
              ✓ Sim, finalizar no(s) bloco(s) também
            </button>
            <button class="btn" id="btn-sync-finish-group-only" style="width:100%;">
              Não, finalizar apenas no grupo
            </button>
            <button class="btn btn-ghost" data-modal-close onclick="window.__closeModal()" style="width:100%;">
              Cancelar
            </button>
          </div>
        `);

        document.getElementById("btn-sync-finish-both").onclick = () => {
          closeModal();
          toggleGroupDisciplineFinished(concId, discId, true);
          linkedBlocks.forEach((lb) =>
            toggleBlockDisciplineFinished(lb.blockIndex, lb.discIndex, true),
          );
          renderDisciplinas();
          renderSidebar();
          emitBlocksChanged();
          toast(`"${discName}" finalizada no grupo e no(s) bloco(s)! ✓`);
        };

        document.getElementById("btn-sync-finish-group-only").onclick = () => {
          closeModal();
          toggleGroupDisciplineFinished(concId, discId, true);
          renderDisciplinas();
          renderSidebar();
          emitBlocksChanged();
          toast(`"${discName}" finalizada apenas no grupo! ✓`);
        };
        return;
      }

      // Se não estiver em blocos
      toggleGroupDisciplineFinished(concId, discId, true);
      renderDisciplinas();
      renderSidebar();
      emitBlocksChanged();
      toast(`"${discName}" marcada como finalizada! ✓`);
    } else {
      // Desmarcando (voltando para em andamento)
      toggleGroupDisciplineFinished(concId, discId, false);
      const linkedBlocks = getBlocksContainingDiscipline(discId);
      linkedBlocks.forEach((lb) =>
        toggleBlockDisciplineFinished(lb.blockIndex, lb.discIndex, false),
      );
      renderDisciplinas();
      renderSidebar();
      emitBlocksChanged();
      toast(`"${discName}" marcada como em andamento`);
    }
  };

  window.__discToggleBlockDiscFinished = (bi, di) => {
    const block = S.blocks[bi];
    if (!block) return;
    const ref = block.disciplineRefs ? block.disciplineRefs[di] : null;
    const resolved = resolveBlockDisciplines(block);
    const discName = resolved[di]?.name || ref?.name || "Disciplina";
    const discId = ref ? ref.disciplineId : resolved[di]?.id;

    // 1. Bloqueio se estiver em ciclo de estudos ativo (por ID ou nome)
    if (isDisciplineInActiveCycle(discId, discName)) {
      openModal(`
        <div class="modal-title" style="display:flex;align-items:center;gap:8px;">
          <span>⚠️</span> Disciplina Vinculada ao Ciclo
        </div>
        <div class="modal-sub" style="margin-bottom:20px;line-height:1.5;">
          A disciplina <strong>${escHtml(discName)}</strong> está vinculada ao <strong>Ciclo de Estudos em andamento</strong>.<br><br>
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

    renderDisciplinas();
    renderSidebar();
    emitBlocksChanged();

    toast(
      newStatus
        ? `"${discName}" marcada como finalizada! ✓`
        : `"${discName}" marcada como em andamento`,
    );
  };

  window.__openBlockCycle = (bi) => {
    const block = S.blocks[bi];
    if (!block) return;
    const resolved = resolveBlockDisciplines(block);

    S.activeBlock = bi;

    // If customCycle is not active or has no disciplines, populate from block
    if (!S.customCycle) S.customCycle = {};
    if (
      !S.customCycle.disciplines ||
      S.customCycle.disciplines.length === 0 ||
      !S.customCycle.active
    ) {
      S.customCycle.disciplines = resolved.map((d, idx) => ({
        id: genId(),
        name: d.name,
        days: 3,
        source: "block",
        disciplineId: d.id,
        concursoId: d.concursoId,
      }));
      persist();
    }

    if (window.__setCycleView) {
      window.__setCycleView("active");
    }
    window.__nav("ciclo");
  };

  window.__discToggleBlockActive = (bi) => {
    const block = S.blocks[bi];
    if (!block) return;
    const wasActive = S.activeBlock === bi;
    if (wasActive) {
      block.active = false;
      S.activeBlock = -1;
      toast(`Bloco "${block.name}" desativado`);
    } else {
      S.activeBlock = bi;
      S.blocks.forEach((b, i) => {
        b.active = i === bi;
      });
      toast(`Bloco "${block.name}" ativado no ciclo!`);
    }
    persist();
    renderDisciplinas();
    renderSidebar();
    emitBlocksChanged();
  };
}

// ══════════════════════════════════════════════
// UTILITY FUNCTIONS
// ══════════════════════════════════════════════

function hasMixedConcursos(block) {
  if (!block.disciplineRefs || block.disciplineRefs.length <= 1) return false;
  const concIds = new Set(block.disciplineRefs.map((r) => r.concursoId));
  return concIds.size > 1;
}

function escHtml(str) {
  if (!str) return "";
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function emitBlocksChanged() {
  window.dispatchEvent(new CustomEvent("papirei:blocks-changed"));
}
