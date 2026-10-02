/* ═══════════════════════════════════════════════
   PAPIREI — Ciclo de Estudos Personalizado
   ═══════════════════════════════════════════════ */

import {
  S,
  persist,
  genId,
  getAllDisciplines,
  getConcursoById,
  resolveBlockDisciplines,
  getBlockDisciplineCount,
  getDisciplineById,
  getDisciplineCycleProgress,
  getBlockColor,
  getFinishedDisciplinesInList,
  isDisciplineAnywhereFinished,
} from "../state.js";
import { renderSidebar } from "./sidebar.js";
import { toast, openModal, closeModal } from "./modal.js";

function showFinishedDisciplinesBlockModal(finishedDiscs) {
  const names = finishedDiscs.map((d) => escHtml(d.name)).join(", ");
  openModal(`
    <div class="modal-title" style="display:flex;align-items:center;gap:8px;">
      <span>⚠️</span> Disciplina já Finalizada
    </div>
    <div class="modal-sub" style="margin-bottom:20px;line-height:1.5;">
      Não é possível iniciar o ciclo com disciplinas que já estão marcadas como <strong>Finalizadas</strong> no(s) bloco(s):<br><br>
      • <strong>${names}</strong><br><br>
      Para incluir esta(s) matéria(s) em um novo ciclo de estudos, acesse a aba <strong>Blocos de estudo</strong> e desmarque-a(s) para <strong>Em andamento</strong> antes de criar o ciclo.
    </div>
    <div class="modal-actions" style="gap:10px;">
      <button class="btn" data-modal-close onclick="window.__closeModal()">Fechar</button>
      <button class="btn btn-primary" onclick="window.__closeModal(); window.__openDisciplinasTab ? window.__openDisciplinasTab('blocos') : window.__nav('disciplinas');">Ir para Blocos</button>
    </div>
  `);
}

// ── Rich color palette ─ each discipline gets a unique color ──
const CHART_PALETTE = [
  {
    fill: "#8B5CF6",
    bg: "rgba(139,92,246,0.12)",
    border: "rgba(139,92,246,0.3)",
    text: "#C4B5FD",
  }, // Violet
  {
    fill: "#10B981",
    bg: "rgba(16,185,129,0.12)",
    border: "rgba(16,185,129,0.3)",
    text: "#6EE7B7",
  }, // Emerald
  {
    fill: "#F59E0B",
    bg: "rgba(245,158,11,0.12)",
    border: "rgba(245,158,11,0.3)",
    text: "#FCD34D",
  }, // Amber
  {
    fill: "#3B82F6",
    bg: "rgba(59,130,246,0.12)",
    border: "rgba(59,130,246,0.3)",
    text: "#93C5FD",
  }, // Blue
  {
    fill: "#EF4444",
    bg: "rgba(239,68,68,0.12)",
    border: "rgba(239,68,68,0.3)",
    text: "#FCA5A5",
  }, // Red
  {
    fill: "#06B6D4",
    bg: "rgba(6,182,212,0.12)",
    border: "rgba(6,182,212,0.3)",
    text: "#67E8F9",
  }, // Cyan
  {
    fill: "#EC4899",
    bg: "rgba(236,72,153,0.12)",
    border: "rgba(236,72,153,0.3)",
    text: "#F9A8D4",
  }, // Pink
  {
    fill: "#F97316",
    bg: "rgba(249,115,22,0.12)",
    border: "rgba(249,115,22,0.3)",
    text: "#FDBA74",
  }, // Orange
  {
    fill: "#A78BFA",
    bg: "rgba(167,139,250,0.12)",
    border: "rgba(167,139,250,0.3)",
    text: "#DDD6FE",
  }, // Lavender
  {
    fill: "#14B8A6",
    bg: "rgba(20,184,166,0.12)",
    border: "rgba(20,184,166,0.3)",
    text: "#5EEAD4",
  }, // Teal
  {
    fill: "#84CC16",
    bg: "rgba(132,204,22,0.12)",
    border: "rgba(132,204,22,0.3)",
    text: "#BEF264",
  }, // Lime
  {
    fill: "#E879F9",
    bg: "rgba(232,121,249,0.12)",
    border: "rgba(232,121,249,0.3)",
    text: "#F0ABFC",
  }, // Fuchsia
];

const BLOCK_CLS = ["b1", "b2", "b3", "b4"];

// ── Calendar pagination state (UI-only, not persisted) ──
let calPageOffset = 0;

function getDiscColor(disc, index) {
  const palette = CHART_PALETTE[index % CHART_PALETTE.length];
  const cls =
    disc.source === "block" && disc.blockIndex != null
      ? BLOCK_CLS[disc.blockIndex % 4]
      : null;
  return { fill: palette.fill, cls, custom: cls ? null : palette };
}

// ── Date helpers ──
function toKey(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
function fromKey(k) {
  const [y, m, d] = k.split("-");
  return new Date(+y, +m - 1, +d);
}
function addDays(d, n) {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
}
function isSunday(d) {
  return d.getDay() === 0;
}

// ── Lei Seca day checker ──
// Returns true if the given date should be a Lei Seca day based on alternation pattern segments.
function isLeiSecaDay(dateKey, cc) {
  if (!cc || !cc.leiSeca) return false;

  let segments = cc.leiSecaSegments;
  if (!segments || segments.length === 0) {
    if (!cc.leiSecaStartDate) return false;
    segments = [
      {
        startDate: cc.leiSecaStartDate,
        startsWithStudy: cc.leiSecaStartsWithStudy !== false,
      },
    ];
  }

  // Find applicable segment for dateKey (the latest segment with startDate <= dateKey)
  let currentSegment = null;
  for (let i = 0; i < segments.length; i++) {
    if (segments[i].startDate <= dateKey) {
      currentSegment = segments[i];
    } else {
      break;
    }
  }

  if (!currentSegment) return false; // dateKey is before any lei seca activation

  const ref = fromKey(currentSegment.startDate);
  const target = fromKey(dateKey);
  const diffMs = target.getTime() - ref.getTime();
  const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24));
  if (diffDays < 0) return false;

  const isEvenDay = diffDays % 2 === 0;
  if (currentSegment.startsWithStudy) {
    return !isEvenDay; // odd days are lei seca
  } else {
    return isEvenDay; // even days are lei seca
  }
}

// ── Helper to add/update a Lei Seca segment ──
function addLeiSecaSegment(cc, startDate, startsWithStudy) {
  if (!cc.leiSecaSegments) {
    cc.leiSecaSegments = [];
    if (cc.leiSecaStartDate) {
      cc.leiSecaSegments.push({
        startDate: cc.leiSecaStartDate,
        startsWithStudy: cc.leiSecaStartsWithStudy !== false,
      });
    }
  }
  // Remove existing segment with startDate >= this startDate to supersede future ones
  cc.leiSecaSegments = cc.leiSecaSegments.filter(
    (s) => s.startDate < startDate,
  );
  // Insert new segment
  cc.leiSecaSegments.push({ startDate, startsWithStudy });
  // Sort chronologically
  cc.leiSecaSegments.sort((a, b) => a.startDate.localeCompare(b.startDate));
  // Keep primary start date synced with earliest segment
  if (cc.leiSecaSegments.length > 0) {
    cc.leiSecaStartDate = cc.leiSecaSegments[0].startDate;
    cc.leiSecaStartsWithStudy = cc.leiSecaSegments[0].startsWithStudy;
  }
}

// Special discipline ID for lei seca log entries
const LEI_SECA_DISC_ID = "__lei_seca__";
// Special discipline ID for free study log entries (outside cycle curriculum)
const FREE_STUDY_DISC_ID = "__estudo_livre__";

// ── Short name helper (editable abbreviation for calendar) ──
function getShortName(disc) {
  return disc.shortName || disc.name.slice(0, 3).toUpperCase();
}

// ── Build the rotated order of disciplines based on startFromIndex ──
function getRotatedOrder(cc) {
  const N = cc.disciplines.length;
  const offset = cc.startFromIndex || 0;
  const order = [];
  for (let i = 0; i < N; i++) {
    order.push((offset + i) % N);
  }
  return order;
}

// ── Compute current cycle position ──
export function computeCycleState(targetCC) {
  const cc = targetCC || S.customCycle;
  if (!cc || !cc.active || !cc.disciplines || cc.disciplines.length === 0 || !cc.startDate) return null;

  const totalDays = cc.disciplines.reduce((s, d) => s + d.days, 0);
  const today = toKey(new Date());
  const order = getRotatedOrder(cc);

  // Count effective study days completed (studied only, excluding lei seca and free study days)
  const logDates = Object.keys(cc.log || {}).sort();
  let effectiveDaysCompleted = 0;
  logDates.forEach((dk) => {
    if (
      cc.log[dk]?.status === "studied" &&
      cc.log[dk]?.disciplineId !== LEI_SECA_DISC_ID &&
      cc.log[dk]?.disciplineId !== FREE_STUDY_DISC_ID
    )
      effectiveDaysCompleted++;
  });

  // Handle auto-repeat
  if (cc.autoRepeat && effectiveDaysCompleted >= totalDays) {
    effectiveDaysCompleted = effectiveDaysCompleted % totalDays;
  }

  // Find current discipline using the rotated order
  let acc = 0;
  let currentOrderPos = 0;
  let daysIntoCurrentDisc = 0;
  for (let i = 0; i < order.length; i++) {
    const discDays = cc.disciplines[order[i]].days;
    if (effectiveDaysCompleted < acc + discDays) {
      currentOrderPos = i;
      daysIntoCurrentDisc = effectiveDaysCompleted - acc;
      break;
    }
    acc += discDays;
    if (i === order.length - 1) {
      currentOrderPos = i;
      daysIntoCurrentDisc = cc.disciplines[order[i]].days;
    }
  }

  const currentDiscIndex = order[currentOrderPos];
  const finished = effectiveDaysCompleted >= totalDays && !cc.autoRepeat;
  const todayLogged = !!cc.log[today];
  const todayIsLeiSeca = isLeiSecaDay(today, cc);

  return {
    totalDays,
    effectiveDaysCompleted,
    currentDiscIndex,
    currentOrderPos,
    daysIntoCurrentDisc,
    currentDisc: cc.disciplines[currentDiscIndex],
    finished,
    todayLogged,
    todayIsLeiSeca,
    order,
  };
}

// ── Exported helper for cycle statistics (used in ciclo.js and sidebar.js) ──
export function getCustomCycleStats(cc = S.customCycle) {
  if (!cc) cc = S.customCycle || {};
  const hasDisciplines = Boolean(cc.disciplines && cc.disciplines.length > 0);
  const isActive = Boolean(hasDisciplines && cc.active);
  const state = hasDisciplines ? computeCycleState(cc) : null;

  let totalDisciplineDays = 0;
  let totalCycleDays = 0;
  let totalLeiSecaDays = 0;
  let loggedLeiSecaCount = 0;
  let loggedFreeStudyCount = 0;
  let effectiveDaysCompleted = 0;
  let studiedCycleDays = 0;
  let totalStudiedDays = 0;
  let pct = 0;
  let currentDisc = null;
  let finished = false;
  let daysIntoCurrentDisc = 0;

  if (hasDisciplines) {
    totalDisciplineDays = cc.disciplines.reduce((s, d) => s + (d.days || 0), 0);
    const projection = projectCycleDays(cc);
    const cycleLogKeys = Object.keys(cc.log || {}).filter(
      (k) => !cc.startDate || k >= cc.startDate,
    );
    loggedLeiSecaCount = cycleLogKeys.filter(
      (k) =>
        cc.log[k]?.disciplineId === LEI_SECA_DISC_ID ||
        cc.log[k]?.status === "studied_lei_seca",
    ).length;
    loggedFreeStudyCount = cycleLogKeys.filter(
      (k) =>
        cc.log[k]?.disciplineId === FREE_STUDY_DISC_ID ||
        cc.log[k]?.status === "studied_free",
    ).length;
    const remainingLeiSecaDays = projection.filter((p) => p.leiSeca).length;
    totalLeiSecaDays = loggedLeiSecaCount + remainingLeiSecaDays;
    totalCycleDays = cc.leiSeca
      ? totalDisciplineDays + totalLeiSecaDays
      : totalDisciplineDays;

    if (state) {
      effectiveDaysCompleted = state.effectiveDaysCompleted;
      currentDisc = state.currentDisc;
      finished = state.finished;
      daysIntoCurrentDisc = state.daysIntoCurrentDisc;
    } else {
      currentDisc = cc.disciplines[0];
    }

    studiedCycleDays = cc.leiSeca
      ? effectiveDaysCompleted + loggedLeiSecaCount
      : effectiveDaysCompleted;

    totalStudiedDays =
      effectiveDaysCompleted +
      (cc.leiSeca || loggedLeiSecaCount > 0 ? loggedLeiSecaCount : 0) +
      loggedFreeStudyCount;

    pct = totalCycleDays > 0 ? Math.min(100, Math.round((studiedCycleDays / totalCycleDays) * 100)) : 0;
  }

  return {
    hasDisciplines,
    isActive,
    totalDisciplineDays,
    totalCycleDays,
    totalLeiSecaDays,
    loggedLeiSecaCount,
    loggedFreeStudyCount,
    effectiveDaysCompleted,
    studiedCycleDays,
    totalStudiedDays,
    pct,
    finished,
    currentDisc,
    daysIntoCurrentDisc,
    state,
  };
}

// ── View State: 'hub' | 'create' | 'edit' | 'active' | 'startPicker' ──
let currentCycleView = "hub";

let createCycleDraft = {
  name: "",
  disciplines: [],
  includeSundays: true,
  autoRepeat: false,
  leiSeca: false,
};

window.createCycleDraft = createCycleDraft;

function resetCreateCycleDraft() {
  createCycleDraft = {
    name: "",
    disciplines: [],
    includeSundays: S.customCycle?.includeSundays ?? true,
    autoRepeat: S.customCycle?.autoRepeat ?? false,
    leiSeca: false,
  };
  window.createCycleDraft = createCycleDraft;
}

window.__setCycleView = (view) => {
  currentCycleView = view;
};

// ── Render ──
export function renderCiclo() {
  const container = document.getElementById("page-ciclo");
  if (!container) return;

  const cc = S.customCycle || {};

  if (cc._showStartPicker || currentCycleView === "startPicker") {
    renderStartPicker(container);
  } else if (currentCycleView === "create") {
    renderCreateCycle(container);
  } else if (currentCycleView === "edit") {
    renderEditCycle(container);
  } else if (currentCycleView === "active") {
    if (cc.active && cc.disciplines && cc.disciplines.length > 0) {
      renderActiveCycle(container);
    } else {
      currentCycleView = "hub";
      renderHub(container);
    }
  } else {
    // Default: renderHub
    renderHub(container);
  }
}

// ── Helper to format breakdown of studied days by modality ──
function formatStudiedBreakdown(
  effectiveDaysCompleted,
  loggedLeiSecaCount,
  loggedFreeStudyCount,
  isLeiSecaActive,
) {
  const parts = [`${effectiveDaysCompleted}d matérias`];
  if (isLeiSecaActive || loggedLeiSecaCount > 0) {
    parts.push(`${loggedLeiSecaCount}d Lei Seca`);
  }
  parts.push(`${loggedFreeStudyCount}d Estudo Livre`);
  return parts.join(" + ");
}

// ═══ HUB VIEW (TELA INICIAL DE CICLOS) ═══
function renderHub(container) {
  const cc = S.customCycle || {};
  const stats = getCustomCycleStats(cc);
  const {
    hasDisciplines,
    isActive,
    totalDisciplineDays,
    totalCycleDays,
    totalLeiSecaDays,
    loggedLeiSecaCount,
    loggedFreeStudyCount,
    effectiveDaysCompleted,
    studiedCycleDays,
    totalStudiedDays,
    pct,
    finished,
    currentDisc,
    daysIntoCurrentDisc,
  } = stats;

  let statusBadge = "";
  if (finished) {
    statusBadge = '<span class="pill pill-done" style="font-weight:700;">✓ Concluído</span>';
  } else if (isActive) {
    statusBadge = '<span class="pill pill-active" style="display:inline-flex;align-items:center;gap:5px;font-weight:700;"><span style="display:inline-block;width:6px;height:6px;border-radius:50%;background:#10B981;"></span> Em andamento</span>';
  } else if (hasDisciplines) {
    statusBadge = '<span class="pill pill-pending" style="font-weight:700;">⏸ Não iniciado</span>';
  }

  // Preview badges of disciplines
  const discBadgesHTML = (cc.disciplines || [])
    .map((d, i) => {
      const color = getDiscColor(d, i);
      const isCur = Boolean(isActive && stats.state && stats.state.currentDiscIndex === i);
      const prog = getDisciplineCycleProgress(d.disciplineId || d.id);
      const isDone = Boolean(prog && prog.isFinished);
      const isLast = i === cc.disciplines.length - 1;

      const arrowHTML = !isLast
        ? `<span class="cycle-prog-arrow" style="color:rgba(255,255,255,0.2);display:inline-flex;align-items:center;justify-content:center;user-select:none;margin-left:2px;">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M5 12h14M12 5l7 7-7 7"/>
            </svg>
          </span>`
        : cc.autoRepeat
          ? `<span class="cycle-prog-arrow" title="Reinicia o ciclo no início (Loop)" style="color:rgba(16,185,129,0.7);display:inline-flex;align-items:center;justify-content:center;gap:5px;font-size:11px;font-weight:700;user-select:none;background:rgba(16,185,129,0.08);border:1px dashed rgba(16,185,129,0.3);padding:4px 9px;border-radius:var(--radius-pill);margin-left:2px;">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"/>
              </svg>
              <span>Reinicia D1</span>
            </span>`
          : "";

      const itemBg = isCur
        ? "rgba(212,148,60,0.08)"
        : isDone
          ? "rgba(16,185,129,0.06)"
          : "rgba(255,255,255,0.02)";
      const itemBorder = isCur
        ? "1px solid rgba(212,148,60,0.35)"
        : isDone
          ? "1px solid rgba(16,185,129,0.22)"
          : "1px solid rgba(255,255,255,0.07)";
      const itemShadow = isCur
        ? "0 2px 6px rgba(212,148,60,0.12)"
        : "none";

      return `
      <div style="display:inline-flex;align-items:center;gap:8px;">
        <div style="display:inline-flex;align-items:center;gap:8px;padding:7px 14px;border-radius:var(--radius-pill);background:${itemBg};border:${itemBorder};box-shadow:${itemShadow};transition:border-color var(--anim-fast), background var(--anim-fast);">
          <span style="font-size:11.5px;font-weight:800;color:${color.fill};font-family:var(--font-heading);">D${i + 1}</span>
          <span style="font-size:12.5px;font-weight:600;color:var(--text);">${escHtml(d.name)}</span>
          <span style="font-size:11.5px;font-weight:700;color:#ffffff;font-family:var(--font-mono);background:rgba(255,255,255,0.12);border:1px solid rgba(255,255,255,0.18);padding:2px 8px;border-radius:var(--radius-pill);letter-spacing:0.02em;">${d.days}d</span>
          ${isDone ? '<span style="font-size:11px;color:#10B981;font-weight:800;">✓</span>' : ""}
        </div>
        ${arrowHTML}
      </div>`;
    })
    .join("");

  const formatKeyDate = (k) => {
    if (!k) return "";
    const [y, m, d] = k.split("-");
    return `${d}/${m}/${y}`;
  };

  const cycleDisplayName = cc.name || "Ciclo de Estudo Personalizado";

  const cycleCardHTML = hasDisciplines
    ? `
    <div class="card" style="border:1px solid rgba(212,148,60,0.3);background:linear-gradient(145deg, rgba(255,255,255,0.02) 0%, rgba(212,148,60,0.04) 100%);border-radius:var(--radius-3xl);">
      <div style="padding:22px 26px;border-bottom:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;">
        <div style="display:flex;align-items:center;gap:16px;">
          <div style="width:48px;height:48px;border-radius:var(--radius-xl);background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.3);display:flex;align-items:center;justify-content:center;color:#10B981;flex-shrink:0;">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/>
              <path d="M3 3v5h5"/>
              <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/>
              <path d="M16 21h5v-5"/>
            </svg>
          </div>
          <div style="display:flex;flex-direction:column;gap:6px;">
            <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
              <span style="font-size:17.5px;font-weight:700;color:var(--text);font-family:var(--font-heading);">Ciclo: ${escHtml(cycleDisplayName)}</span>
              ${statusBadge}
            </div>
            <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;font-size:13px;color:var(--text-2);">
              <span style="display:inline-flex;align-items:center;gap:5px;">
                <span style="color:var(--text-3);">Início:</span>
                <strong style="color:#ffffff;font-weight:600;">${cc.startDate ? formatKeyDate(cc.startDate) : "Não iniciado"}</strong>
              </span>
              <span style="color:rgba(255,255,255,0.18);">•</span>
              <span style="display:inline-flex;align-items:center;gap:5px;">
                <span style="color:var(--text-3);">Disciplinas:</span>
                <strong style="color:#ffffff;font-weight:600;">${cc.disciplines.length} matérias</strong>
              </span>
              <span style="color:rgba(255,255,255,0.18);">•</span>
              <span style="display:inline-flex;align-items:center;gap:5px;">
                <span style="color:var(--text-3);">Duração total:</span>
                <strong style="color:#3B82F6;font-weight:700;">${totalCycleDays} dias</strong>
                ${cc.leiSeca ? `<span style="color:rgba(255,255,255,0.7);font-size:12px;font-weight:500;">(${totalDisciplineDays}d matérias + ${totalLeiSecaDays}d Lei Seca)</span>` : ""}
              </span>
            </div>
          </div>
        </div>
        <div class="flex gap8">
          <button class="btn btn-primary" onclick="window.__cycleOpenActive()" style="display:inline-flex;align-items:center;gap:8px;font-weight:700;padding:9px 20px;">
            ${isActive ? "▶ Acessar Ciclo" : "🚀 Iniciar Ciclo"}
          </button>
          <button class="btn btn-ghost" onclick="window.__cycleOpenEdit()" title="Editar ciclo e disciplinas" style="display:inline-flex;align-items:center;gap:7px;">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="4" y1="21" x2="4" y2="14"></line>
              <line x1="4" y1="10" x2="4" y2="3"></line>
              <line x1="12" y1="21" x2="12" y2="12"></line>
              <line x1="12" y1="8" x2="12" y2="3"></line>
              <line x1="20" y1="21" x2="20" y2="16"></line>
              <line x1="20" y1="12" x2="20" y2="3"></line>
              <line x1="1" y1="14" x2="7" y2="14"></line>
              <line x1="9" y1="8" x2="15" y2="8"></line>
              <line x1="17" y1="16" x2="23" y2="16"></line>
            </svg>
            <span>Editar</span>
          </button>
        </div>
      </div>

      <div class="card-body" style="padding:22px 24px;">
        <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(210px, 1fr));gap:14px;margin-bottom:22px;">
          <!-- Box 1: Progresso de Estudo -->
          <div style="background:rgba(255,255,255,0.025);border:1px solid rgba(255,255,255,0.08);border-radius:var(--radius-2xl);padding:16px 18px;display:flex;flex-direction:column;justify-content:space-between;">
            <div>
              <div style="font-size:11.5px;text-transform:uppercase;font-weight:700;letter-spacing:0.04em;color:var(--text-3);margin-bottom:6px;">Progresso de Estudo</div>
              <div style="font-size:19px;font-weight:700;color:var(--text);font-family:var(--font-heading);">
                ${studiedCycleDays}/${totalCycleDays} dias <span style="font-size:13px;color:var(--text-2);font-weight:500;">(${pct}%)</span>
              </div>
              <div class="progress-bar" style="margin-top:10px;height:6px;border-radius:var(--radius-pill);">
                <div class="progress-fill" style="width:${pct}%;background:#10B981;border-radius:var(--radius-pill);"></div>
              </div>
            </div>
            <div style="font-size:13px;color:#ffffff;font-weight:700;margin-top:10px;line-height:1.35;">
              ${cc.leiSeca ? `${totalDisciplineDays}d matérias + ${totalLeiSecaDays}d Lei Seca` : "Total do ciclo em andamento"}
            </div>
          </div>

          <!-- Box 2: Quantidade de Dias Estudados -->
          <div style="background:rgba(255,255,255,0.025);border:1px solid rgba(255,255,255,0.08);border-radius:var(--radius-2xl);padding:16px 18px;display:flex;flex-direction:column;justify-content:space-between;">
            <div>
              <div style="font-size:11.5px;text-transform:uppercase;font-weight:700;letter-spacing:0.04em;color:var(--text-3);margin-bottom:6px;">Dias Estudados</div>
              <div style="font-size:19px;font-weight:700;color:#10B981;font-family:var(--font-heading);">
                ${totalStudiedDays} <span style="font-size:13px;color:var(--text-2);font-weight:500;">dia${totalStudiedDays !== 1 ? "s" : ""}</span>
              </div>
            </div>
            <div style="font-size:13px;color:#ffffff;font-weight:700;margin-top:10px;line-height:1.35;" title="${formatStudiedBreakdown(effectiveDaysCompleted, loggedLeiSecaCount, loggedFreeStudyCount, cc.leiSeca)}">
              ${formatStudiedBreakdown(effectiveDaysCompleted, loggedLeiSecaCount, loggedFreeStudyCount, cc.leiSeca)}
            </div>
          </div>

          <!-- Box 3: Disciplina em Foco -->
          <div style="background:rgba(255,255,255,0.025);border:1px solid rgba(255,255,255,0.08);border-radius:var(--radius-2xl);padding:16px 18px;display:flex;flex-direction:column;justify-content:space-between;">
            <div>
              <div style="font-size:11.5px;text-transform:uppercase;font-weight:700;letter-spacing:0.04em;color:var(--text-3);margin-bottom:6px;">Disciplina em Foco</div>
              <div style="font-size:16px;font-weight:700;color:var(--primary-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                ${currentDisc ? escHtml(currentDisc.name) : "—"}
              </div>
            </div>
            <div style="font-size:13px;color:#ffffff;font-weight:700;margin-top:10px;line-height:1.35;">
              ${isActive && currentDisc ? `Dia ${daysIntoCurrentDisc + 1} de ${currentDisc.days}` : "Aguardando início"}
            </div>
          </div>

          <!-- Box 4: Configuração -->
          <div style="background:rgba(255,255,255,0.025);border:1px solid rgba(255,255,255,0.08);border-radius:var(--radius-2xl);padding:16px 18px;display:flex;flex-direction:column;justify-content:space-between;">
            <div>
              <div style="font-size:11.5px;text-transform:uppercase;font-weight:700;letter-spacing:0.04em;color:var(--text-3);margin-bottom:6px;">Configuração</div>
              <div style="font-size:14px;font-weight:700;color:var(--text);margin-top:2px;">
                ${cc.autoRepeat ? "Repete automaticamente" : "1 Volta única"}
              </div>
            </div>
            <div style="font-size:13px;color:#ffffff;font-weight:700;margin-top:10px;line-height:1.35;">
              ${cc.leiSeca ? "Lei Seca Ativa" : "Estudo Contínuo"} · ${cc.includeSundays ? "Com Domingos" : "Domingos Livres"}
            </div>
          </div>
        </div>

        <div style="background:rgba(255,255,255,0.015);border:1px solid rgba(255,255,255,0.06);border-radius:var(--radius-2xl);padding:18px 20px;margin-bottom:20px;">
          <div style="font-size:13px;font-weight:700;color:var(--text);margin-bottom:14px;display:flex;align-items:center;gap:8px;">
            <span style="color:#10B981;display:inline-flex;">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/>
                <path d="M3 3v5h5"/>
                <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/>
                <path d="M16 21h5v-5"/>
              </svg>
            </span>
            <span>Sequência das Disciplinas no Ciclo:</span>
          </div>
          <div style="display:flex;gap:8px 10px;align-items:center;flex-wrap:wrap;">
            ${discBadgesHTML}
          </div>
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding-top:16px;border-top:1px solid rgba(255,255,255,0.04);flex-wrap:wrap;">
          <div class="flex gap8">
            <button class="btn btn-xs btn-ghost" onclick="window.__cycleRestart()" style="color:var(--text-2);">
              🔄 Reiniciar Ciclo
            </button>
            ${isActive ? `<button class="btn btn-xs btn-ghost" onclick="window.__cycleStop()" style="color:var(--text-3);">⏹ Pausar Ciclo</button>` : ""}
            <button class="btn btn-xs btn-ghost" onclick="window.__cycleConfirmDelete()" style="color:var(--red-text);">
              🗑 Excluir Ciclo
            </button>
          </div>
          <button class="btn btn-sm btn-primary" onclick="window.__cycleOpenActive()" style="font-weight:700;">
            ${isActive ? "Abrir Calendário & Registro ➔" : "Iniciar Ciclo de Estudos ➔"}
          </button>
        </div>
      </div>
    </div>`
    : `
    <div class="card" style="padding:48px 24px;text-align:center;border:1px dashed rgba(255,255,255,0.12);background:rgba(255,255,255,0.01);">
      <div style="width:64px;height:64px;border-radius:50%;background:rgba(212,148,60,0.1);border:1px solid rgba(212,148,60,0.25);display:flex;align-items:center;justify-content:center;font-size:28px;margin:0 auto 18px;">
        📜
      </div>
      <h3 style="font-size:18px;font-weight:700;color:var(--text);margin-bottom:8px;font-family:var(--font-heading);">
        Nenhum ciclo de estudos criado
      </h3>
      <p style="font-size:13.5px;color:var(--text-2);max-width:460px;margin:0 auto 24px;line-height:1.5;">
        Crie um ciclo de estudos para organizar a quantidade de dias dedicados a cada matéria em um calendário rotativo e intuitivo.
      </p>
      <div style="display:flex;gap:12px;justify-content:center;flex-wrap:wrap;">
        <button class="btn btn-primary" onclick="window.__cycleOpenImportModal()" style="display:inline-flex;align-items:center;gap:8px;font-weight:700;padding:10px 20px;">
          ⚡ Criar a partir de Grupo ou Bloco
        </button>
        <button class="btn" onclick="window.__cycleOpenCreate()" style="display:inline-flex;align-items:center;gap:8px;padding:10px 18px;">
          + Montar Ciclo do Zero
        </button>
      </div>
    </div>`;

  const headerActionsHTML = hasDisciplines
    ? `
    <div class="flex gap8" style="flex-wrap:wrap;">
      <button class="btn" onclick="window.__cycleOpenImportModal()" style="display:inline-flex;align-items:center;gap:6px;">
        ⚡ Criar a partir de Grupo / Bloco
      </button>
      <button class="btn btn-primary" onclick="window.__cycleOpenCreate()" style="display:inline-flex;align-items:center;gap:6px;">
        + Novo ciclo
      </button>
    </div>`
    : "";

  container.innerHTML = `
    <div class="animate-float-in">
      <div class="page-header" style="display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:24px;">
        <div>
          <div class="page-title">Ciclo de estudos</div>
          <div class="page-sub">Gerencie seus cronogramas de estudo, acompanhe o progresso e configure novos ciclos</div>
        </div>
        ${headerActionsHTML}
      </div>

      ${cycleCardHTML}
    </div>
  `;

  // Hub-level handlers
  window.__cycleGoToHub = () => {
    currentCycleView = "hub";
    renderCiclo();
  };

  window.__cycleOpenCreate = (clear = true) => {
    if (clear) resetCreateCycleDraft();
    currentCycleView = "create";
    renderCiclo();
  };

  window.__cycleOpenEdit = () => {
    currentCycleView = "edit";
    renderCiclo();
  };

  window.__cycleOpenActive = () => {
    if (!S.customCycle) S.customCycle = {};
    if (!S.customCycle.active && S.customCycle.disciplines && S.customCycle.disciplines.length >= 2) {
      S.customCycle._showStartPicker = true;
    }
    currentCycleView = "active";
    renderCiclo();
  };

  window.__cycleConfirmDelete = () => {
    openModal(`
      <div class="modal-title">🗑 Excluir Ciclo de Estudos</div>
      <div class="modal-sub" style="margin-bottom:20px">
        Tem certeza de que deseja excluir o ciclo de estudos atual? Todos os registros de dias deste ciclo serão apagados.
      </div>
      <div class="modal-actions">
        <button class="btn" data-modal-close onclick="window.__closeModal()">Cancelar</button>
        <button class="btn btn-danger" id="btn-delete-cycle-confirm">Excluir Ciclo</button>
      </div>
    `);

    document.getElementById("btn-delete-cycle-confirm").onclick = () => {
      closeModal();
      S.customCycle = {
        name: "Ciclo de Estudo Personalizado",
        active: false,
        disciplines: [],
        log: {},
        startDate: null,
        leiSeca: false,
        leiSecaStartDate: null,
        leiSecaStartsWithStudy: true,
        leiSecaSegments: [],
      };
      currentCycleView = "hub";
      persist();
      renderCiclo();
      renderSidebar();
      toast("Ciclo de estudos excluído");
    };
  };
}

// ═══ TELA: CRIAR CICLO DE ESTUDOS ═══
function renderCreateCycle(container) {
  const draft = createCycleDraft;
  const allDiscs = getAllDisciplines();

  // Options for dropdown — uses discipline and concurso IDs
  const options = allDiscs
    .map(
      (d) =>
        `<option value="${d.id}:::${d.concursoId}">${escHtml(d.concursoName)} → ${escHtml(d.name)}</option>`,
    )
    .join("");

  // Current disciplines list in creation draft
  const listHTML = (draft.disciplines || [])
    .map((d, i) => {
      const color = getDiscColor(d, i);
      const badgeCls = color.cls ? `disc-badge ${color.cls}` : "disc-badge";
      const badgeStyle = color.custom
        ? `background:${color.custom.bg};color:${color.custom.text};border:1px solid ${color.custom.border}`
        : "";
      return `
      <div class="cycle-disc-item">
        <div class="${badgeCls}" ${badgeStyle ? `style="${badgeStyle}"` : ""}>${i + 1}</div>
        <div style="flex:1">
          <div class="disc-name">${escHtml(d.name)}</div>
          <div class="disc-subject">${d.source === "block" ? "Do bloco" : "Do concurso"} · ${d.days} dia${d.days > 1 ? "s" : ""}</div>
        </div>
        <div class="flex gap4">
          <button class="btn btn-xs btn-ghost" onclick="window.__cycleCreateMoveDisc(${i},-1)" ${i === 0 ? 'disabled style="opacity:0.3"' : ""}>↑</button>
          <button class="btn btn-xs btn-ghost" onclick="window.__cycleCreateMoveDisc(${i},1)" ${i === draft.disciplines.length - 1 ? 'disabled style="opacity:0.3"' : ""}>↓</button>
          <button class="errata-delete" onclick="window.__cycleCreateRemoveDisc(${i})">✕</button>
        </div>
      </div>`;
    })
    .join("");

  const totalDays = (draft.disciplines || []).reduce((s, d) => s + d.days, 0);

  container.innerHTML = `
    <div class="animate-float-in">
    <button class="btn btn-sm btn-ghost mb16" onclick="window.__cycleGoToHub()" style="display:inline-flex;align-items:center;gap:6px;padding:6px 12px;font-weight:600;">
      ← Voltar para Ciclos
    </button>
    <div class="page-header">
      <div class="page-title">Criar Ciclo de estudos</div>
      <div class="page-sub">Configure o nome, monte as disciplinas e defina os dias de estudo para cada uma</div>
    </div>

    <!-- Edição do Nome do Ciclo -->
    <div class="card mb16" style="background:rgba(255,255,255,0.02);border:1px solid var(--border);">
      <div class="card-body" style="padding:16px 20px;">
        <label class="form-label" style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:var(--text-2);margin-bottom:8px;display:block;">
          Nome do Ciclo de Estudos
        </label>
        <div style="display:flex;gap:10px;align-items:center;">
          <input type="text" class="form-input" id="cycle-create-name-input"
            value="${escHtml(draft.name)}"
            placeholder="Ex: TJ SP - Ciclo Pré-Edital"
            oninput="window.createCycleDraft.name = this.value"
            onkeydown="if(event.key==='Enter'){event.preventDefault();window.__cycleCreateSaveName(this.value, 'cycle-create-name-save-btn');}"
            style="font-size:14px;font-weight:600;flex:1;">
          <button class="btn btn-sm btn-ghost btn-save-name" id="cycle-create-name-save-btn" data-original-text="Salvar Nome" onclick="window.__cycleCreateSaveName(document.getElementById('cycle-create-name-input').value, 'cycle-create-name-save-btn')" style="border:1px solid var(--border);font-weight:600;white-space:nowrap;">
            Salvar Nome
          </button>
        </div>
      </div>
    </div>

    <!-- Banner de Criação Rápida a partir de Grupo ou Bloco -->
    <div class="card mb16" style="background:linear-gradient(135deg, rgba(212,148,60,0.09) 0%, rgba(139,92,246,0.09) 100%);border:1px solid rgba(212,148,60,0.3);">
      <div class="card-body" style="display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;padding:16px 20px;">
        <div style="flex:1;min-width:240px;">
          <div style="font-size:14.5px;font-weight:700;color:var(--text);display:flex;align-items:center;gap:8px;margin-bottom:4px;">
            <span>⚡</span> Criar ciclo a partir de Grupo ou Bloco existente
          </div>
          <div style="font-size:12px;color:var(--text-2);line-height:1.4;">
            Importe todas as disciplinas de um grupo ou bloco de uma só vez e defina a quantidade de dias para cada uma.
          </div>
        </div>
        <button class="btn btn-primary" onclick="window.__cycleOpenImportModal()" style="display:inline-flex;align-items:center;gap:8px;font-weight:700;padding:10px 18px;">
          ⚡ Criar a partir de Grupo / Bloco
        </button>
      </div>
    </div>

    <!-- Adicionar disciplina ao ciclo -->
    <div class="card mb16">
      <div class="card-header"><span>📚</span> Adicionar disciplina avulsa ao ciclo</div>
      <div class="card-body">
        <div class="form-row">
          <div class="form-group" style="flex:1;">
            <label class="form-label">Disciplina do concurso</label>
            <select class="form-input" id="cycle-create-disc-select">
              <option value="">Selecionar disciplina...</option>
              ${options}
            </select>
          </div>
          <div class="form-group" style="max-width:100px;">
            <label class="form-label">Dias</label>
            <input class="form-input" type="number" id="cycle-create-disc-days" min="1" value="3" style="text-align:center;">
          </div>
          <button class="btn btn-primary" onclick="window.__cycleCreateAddDisc()" style="align-self:flex-end;">Adicionar</button>
        </div>
      </div>
    </div>

    <!-- Opções do ciclo -->
    <div class="card mb16">
      <div class="card-header"><span>⚙</span> Opções do ciclo</div>
      <div class="card-body">
        <label class="cycle-option-row" onclick="window.__cycleCreateToggleSunday()">
          <div class="switch ${draft.includeSundays ? "on" : ""}" id="cycle-create-sw-sunday"></div>
          <div>
            <div class="fs13 fw500">Incluir domingos</div>
            <div class="fs11 text-3">Se desativado, domingos são reservados para Redação e não contam no ciclo</div>
          </div>
        </label>
        <label class="cycle-option-row" onclick="window.__cycleCreateToggleRepeat()">
          <div class="switch ${draft.autoRepeat ? "on" : ""}" id="cycle-create-sw-repeat"></div>
          <div>
            <div class="fs13 fw500">Repetir ciclo automaticamente</div>
            <div class="fs11 text-3">Ao finalizar todas as disciplinas, o ciclo reinicia do começo</div>
          </div>
        </label>
        <label class="cycle-option-row" onclick="window.__cycleCreateToggleLeiSeca()">
          <div class="switch ${draft.leiSeca ? "on" : ""}" id="cycle-create-sw-leiseca"></div>
          <div>
            <div class="fs13 fw500">📜 Habilitar Modo Lei Seca</div>
            <div class="fs11 text-3">Alterna dias de estudo da disciplina com dias de Lei Seca</div>
          </div>
        </label>
      </div>
    </div>

    <!-- Disciplinas no ciclo -->
    <div class="card mb16">
      <div class="card-header">
        <span>📋</span> Disciplinas no ciclo 
        <span class="pill ${draft.disciplines && draft.disciplines.length > 0 ? "pill-active" : "pill-pending"} ml-auto" style="font-weight:700;">${totalDays} DIAS</span>
      </div>
      ${
        draft.disciplines && draft.disciplines.length > 0
          ? `<div class="cycle-disc-list">${listHTML}</div>`
          : `
          <div class="card-body" style="padding:28px 20px;text-align:center;color:var(--text-3);font-size:13px;">
            Nenhuma disciplina adicionada ao novo ciclo ainda.<br>
            Selecione uma disciplina acima ou importe de um Grupo/Bloco existente.
          </div>`
      }
    </div>

    ${
      draft.disciplines && draft.disciplines.length >= 2
        ? `
      <button class="btn btn-primary w100" onclick="window.__cycleCreateStart()" style="padding:14px;font-size:15px;font-weight:700;">
        🚀 Iniciar ciclo de estudos
      </button>
    `
        : `
      <div class="anki-bar" style="justify-content:center;color:var(--text-3)">
        Adicione pelo menos 2 disciplinas para iniciar o ciclo
      </div>
    `
    }
    </div>
  `;
}

// ═══ TELA: EDITAR CICLO DE ESTUDO ═══
function renderEditCycle(container) {
  const cc = S.customCycle || {};

  // Current disciplines list in cycle
  const listHTML = (cc.disciplines || [])
    .map((d, i) => {
      const color = getDiscColor(d, i);
      const badgeCls = color.cls ? `disc-badge ${color.cls}` : "disc-badge";
      const badgeStyle = color.custom
        ? `background:${color.custom.bg};color:${color.custom.text};border:1px solid ${color.custom.border}`
        : "";
      return `
      <div class="cycle-disc-item">
        <div class="${badgeCls}" ${badgeStyle ? `style="${badgeStyle}"` : ""}>${i + 1}</div>
        <div style="flex:1">
          <div class="disc-name">${escHtml(d.name)}</div>
          <div class="disc-subject">${d.source === "block" ? "Do bloco" : "Avulsa"} · ${d.days} dia${d.days > 1 ? "s" : ""}</div>
        </div>
        <div class="flex gap4">
          <button class="btn btn-xs btn-ghost" onclick="window.__cycleMoveDisc(${i},-1)" ${i === 0 ? 'disabled style="opacity:0.3"' : ""}>↑</button>
          <button class="btn btn-xs btn-ghost" onclick="window.__cycleMoveDisc(${i},1)" ${i === cc.disciplines.length - 1 ? 'disabled style="opacity:0.3"' : ""}>↓</button>
          <button class="errata-delete" onclick="window.__cycleRemoveDisc(${i})">✕</button>
        </div>
      </div>`;
    })
    .join("");

  const totalDays = (cc.disciplines || []).reduce((s, d) => s + d.days, 0);

  container.innerHTML = `
    <div class="animate-float-in">
    <button class="btn btn-sm btn-ghost mb16" onclick="window.__cycleGoToHub()" style="display:inline-flex;align-items:center;gap:6px;padding:6px 12px;font-weight:600;">
      ← Voltar para Ciclos
    </button>
    <div class="page-header">
      <div class="page-title">Editar Ciclo de estudo</div>
      <div class="page-sub">Configure o nome, organize as disciplinas e defina as opções do seu ciclo</div>
    </div>

    <!-- Edição do Nome do Ciclo -->
    <div class="card mb16" style="background:rgba(255,255,255,0.02);border:1px solid var(--border);">
      <div class="card-body" style="padding:16px 20px;">
        <label class="form-label" style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:var(--text-2);margin-bottom:8px;display:block;">
          Nome do Ciclo de Estudos
        </label>
        <div style="display:flex;gap:10px;align-items:center;">
          <input type="text" class="form-input" id="cycle-name-input"
            value="${escHtml(cc.name || "Ciclo de Estudo Personalizado")}"
            placeholder="Ex: TJ SP - Ciclo Pré-Edital"
            onkeydown="if(event.key==='Enter'){event.preventDefault();window.__cycleSaveName(this.value, 'cycle-name-save-btn');}"
            style="font-size:14px;font-weight:600;flex:1;">
          <button class="btn btn-sm btn-ghost btn-save-name" id="cycle-name-save-btn" data-original-text="Salvar Nome" onclick="window.__cycleSaveName(document.getElementById('cycle-name-input').value, 'cycle-name-save-btn')" style="border:1px solid var(--border);font-weight:600;white-space:nowrap;">
            Salvar Nome
          </button>
        </div>
      </div>
    </div>

    <!-- Opções do Ciclo -->
    <div class="card mb16">
      <div class="card-header"><span>⚙</span> Opções do ciclo</div>
      <div class="card-body">
        <label class="cycle-option-row" onclick="window.__cycleToggleSunday()">
          <div class="switch ${cc.includeSundays ? "on" : ""}" id="cycle-sw-sunday"></div>
          <div>
            <div class="fs13 fw500">Incluir domingos</div>
            <div class="fs11 text-3">Se desativado, domingos são reservados para Redação e não contam no ciclo</div>
          </div>
        </label>
        <label class="cycle-option-row" onclick="window.__cycleToggleRepeat()">
          <div class="switch ${cc.autoRepeat ? "on" : ""}" id="cycle-sw-repeat"></div>
          <div>
            <div class="fs13 fw500">Repetir ciclo automaticamente</div>
            <div class="fs11 text-3">Ao finalizar todas as disciplinas, o ciclo reinicia do começo</div>
          </div>
        </label>
        <label class="cycle-option-row" onclick="window.__cycleToggleLeiSeca()">
          <div class="switch ${cc.leiSeca ? "on" : ""}" id="cycle-sw-leiseca"></div>
          <div>
            <div class="fs13 fw500">📜 Habilitar Modo Lei Seca</div>
            <div class="fs11 text-3">Alterna dias de estudo da disciplina com dias de Lei Seca</div>
          </div>
        </label>
      </div>
    </div>

    <!-- Lista de Disciplinas no Ciclo -->
    <div class="card mb16">
      <div class="card-header">
        <span>📋</span> Disciplinas no ciclo 
        <span class="pill pill-active ml-auto" style="font-weight:700;">${totalDays} DIAS</span>
      </div>
      ${
        cc.disciplines && cc.disciplines.length > 0
          ? `<div class="cycle-disc-list">${listHTML}</div>`
          : `
          <div class="card-body" style="padding:30px 20px;text-align:center;color:var(--text-3);">
            Nenhuma disciplina configurada neste ciclo.
          </div>`
      }
    </div>

    <div style="display:flex;gap:12px;justify-content:flex-end;flex-wrap:wrap;margin-top:20px;">
      <button class="btn btn-ghost" onclick="window.__cycleGoToHub()" style="border:1px solid var(--border);">
        ← Voltar para Ciclos
      </button>
      ${
        cc.active
          ? `
        <button class="btn btn-primary" onclick="window.__cycleOpenActive()" style="display:inline-flex;align-items:center;gap:8px;font-weight:700;">
          ▶ Acessar Calendário do Ciclo
        </button>`
          : cc.disciplines && cc.disciplines.length >= 2
            ? `
        <button class="btn btn-primary" onclick="window.__cycleStart()" style="display:inline-flex;align-items:center;gap:8px;font-weight:700;">
          🚀 Iniciar ciclo de estudos
        </button>`
            : ""
      }
    </div>
    </div>
  `;
}

// ── Handlers for Create Cycle Screen ──
window.__cycleCreateSaveName = (newName, btnId = "cycle-create-name-save-btn") => {
  const val = (newName || "").trim();
  createCycleDraft.name = val;

  const btn = document.getElementById(btnId);
  if (btn) {
    btn.classList.add("saved");
    const originalText = btn.dataset.originalText || "Salvar Nome";
    btn.innerHTML = `<span>✓</span> Salvo`;
    setTimeout(() => {
      btn.classList.remove("saved");
      btn.innerHTML = originalText;
    }, 1800);
  }
  toast(`Nome definido: "${val || "Ciclo de Estudo Personalizado"}"`);
};

window.__cycleCreateAddDisc = () => {
  const allDiscs = getAllDisciplines();
  const sel = document.getElementById("cycle-create-disc-select");
  const daysEl = document.getElementById("cycle-create-disc-days");
  if (!sel || !sel.value) {
    toast("Selecione uma disciplina");
    return;
  }
  const rawVal = sel.value;
  const [discId, concursoId] = rawVal.includes(":::") ? rawVal.split(":::") : rawVal.split("_").slice(1);
  const disc = allDiscs.find(
    (d) => d.id === discId && (!concursoId || d.concursoId === concursoId),
  );
  if (!disc) return;
  const days = Math.max(1, parseInt(daysEl?.value) || 3);

  if (!createCycleDraft.disciplines) createCycleDraft.disciplines = [];
  createCycleDraft.disciplines.push({
    id: genId(),
    name: disc.name,
    days,
    source: "block",
    disciplineId: discId,
    concursoId: concursoId,
  });
  renderCiclo();
  toast(`${disc.name} adicionada (${days} dias)`);
};

window.__cycleCreateRemoveDisc = (i) => {
  createCycleDraft.disciplines.splice(i, 1);
  renderCiclo();
};

window.__cycleCreateMoveDisc = (i, dir) => {
  const arr = createCycleDraft.disciplines;
  const ni = i + dir;
  if (ni < 0 || ni >= arr.length) return;
  [arr[i], arr[ni]] = [arr[ni], arr[i]];
  renderCiclo();
};

window.__cycleCreateToggleSunday = () => {
  createCycleDraft.includeSundays = !createCycleDraft.includeSundays;
  renderCiclo();
};

window.__cycleCreateToggleRepeat = () => {
  createCycleDraft.autoRepeat = !createCycleDraft.autoRepeat;
  renderCiclo();
};

window.__cycleCreateToggleLeiSeca = () => {
  createCycleDraft.leiSeca = !createCycleDraft.leiSeca;
  renderCiclo();
};

window.__cycleCreateStart = () => {
  if (!createCycleDraft.disciplines || createCycleDraft.disciplines.length < 2) {
    toast("Adicione pelo menos 2 disciplinas para iniciar o ciclo");
    return;
  }

  const finishedDiscs = getFinishedDisciplinesInList(createCycleDraft.disciplines);
  if (finishedDiscs.length > 0) {
    showFinishedDisciplinesBlockModal(finishedDiscs);
    return;
  }

  if (!S.customCycle) S.customCycle = {};
  S.customCycle.name = createCycleDraft.name.trim() || "Ciclo de Estudo Personalizado";
  S.customCycle.disciplines = createCycleDraft.disciplines.map((d) => ({ ...d }));
  S.customCycle.includeSundays = createCycleDraft.includeSundays ?? true;
  S.customCycle.autoRepeat = createCycleDraft.autoRepeat ?? false;
  S.customCycle.leiSeca = createCycleDraft.leiSeca ?? false;
  S.customCycle.log = {};
  S.customCycle.active = false;
  S.customCycle.startDate = null;
  S.customCycle._showStartPicker = true;

  persist();
  renderCiclo();
};

// ── Handlers for Edit Cycle Screen / Hub ──
window.__cycleSaveName = (newName, btnId = "cycle-name-save-btn") => {
  if (!S.customCycle) S.customCycle = {};
  const val = (newName || "").trim() || "Ciclo de Estudo Personalizado";
  S.customCycle.name = val;
  persist();
  renderSidebar();

  const btn = document.getElementById(btnId);
  if (btn) {
    btn.classList.add("saved");
    const originalText = btn.dataset.originalText || "Salvar Nome";
    btn.innerHTML = `<span>✓</span> Salvo`;
    setTimeout(() => {
      btn.classList.remove("saved");
      btn.innerHTML = originalText;
    }, 1800);
  }
  toast(`Nome do ciclo salvo: "${val}"`);
};

window.__cycleAddFromBlock = () => {
  const allDiscs = getAllDisciplines();
  const sel = document.getElementById("cycle-disc-select");
  const daysEl = document.getElementById("cycle-disc-days");
  if (!sel || !sel.value) {
    toast("Selecione uma disciplina");
    return;
  }
  const rawVal = sel.value;
  const [discId, concursoId] = rawVal.includes(":::") ? rawVal.split(":::") : rawVal.split("_").slice(1);
  const disc = allDiscs.find(
    (d) => d.id === discId && (!concursoId || d.concursoId === concursoId),
  );
  if (!disc) return;
  const days = Math.max(1, parseInt(daysEl.value) || 3);

  if (!S.customCycle.disciplines) S.customCycle.disciplines = [];
  S.customCycle.disciplines.push({
    id: genId(),
    name: disc.name,
    days,
    source: "block",
    disciplineId: discId,
    concursoId: concursoId,
  });
  persist();
  renderCiclo();
  toast(`${disc.name} adicionada (${days} dias)`);
};

window.__cycleAddCustom = () => {
  const nameEl = document.getElementById("cycle-custom-name");
  const daysEl = document.getElementById("cycle-custom-days");
  const name = (nameEl.value || "").trim();
  if (!name) {
    toast("Digite o nome da disciplina");
    return;
  }
  const days = Math.max(1, parseInt(daysEl.value) || 3);

  if (!S.customCycle.disciplines) S.customCycle.disciplines = [];
  S.customCycle.disciplines.push({
    id: genId(),
    name,
    days,
    source: "custom",
  });
  persist();
  renderCiclo();
  toast(`${name} adicionada (${days} dias)`);
};

window.__cycleRemoveDisc = (i) => {
  S.customCycle.disciplines.splice(i, 1);
  persist();
  renderCiclo();
};

window.__cycleMoveDisc = (i, dir) => {
  const arr = S.customCycle.disciplines;
  const ni = i + dir;
  if (ni < 0 || ni >= arr.length) return;
  [arr[i], arr[ni]] = [arr[ni], arr[i]];
  persist();
  renderCiclo();
};

window.__cycleToggleSunday = () => {
  S.customCycle.includeSundays = !S.customCycle.includeSundays;
  persist();
  renderCiclo();
};

window.__cycleToggleRepeat = () => {
  S.customCycle.autoRepeat = !S.customCycle.autoRepeat;
  persist();
  renderCiclo();
};

window.__cycleToggleLeiSeca = () => {
  S.customCycle.leiSeca = !S.customCycle.leiSeca;
  persist();
  renderCiclo();
};

window.__cycleStart = () => {
  if (S.customCycle.disciplines.length < 2) {
    toast("Adicione pelo menos 2 disciplinas");
    return;
  }

  // Bloqueio se alguma matéria já estiver finalizada
  const finishedDiscs = getFinishedDisciplinesInList(S.customCycle.disciplines);
  if (finishedDiscs.length > 0) {
    showFinishedDisciplinesBlockModal(finishedDiscs);
    return;
  }

  // Show the start picker screen instead of starting immediately
  S.customCycle._showStartPicker = true;
  persist();
  renderCiclo();
};

// ══════════════════════════════════════════════
// MODAL CRIAR A PARTIR DE GRUPO OU BLOCO (ETAPA 1 & 2)
// ══════════════════════════════════════════════

window.__cycleOpenImportModal = () => {
    const activeConcs = S.concursos || [];
    const blocks = S.blocks || [];

    if (activeConcs.length === 0 && blocks.length === 0) {
      toast("Nenhum grupo ou bloco cadastrado para importar");
      return;
    }

    let selectedSourceType = activeConcs.length > 0 ? "group" : "block";
    let selectedGroupId = activeConcs.length > 0 ? activeConcs[0].id : "";
    let selectedBlockIndex = blocks.length > 0 ? 0 : 0;

    const groupsOptions = activeConcs
      .map((c) => {
        const discCount = (c.disciplines || []).length;
        return `<option value="${c.id}">${escHtml(c.name)} (${discCount} disciplina${discCount !== 1 ? "s" : ""})</option>`;
      })
      .join("");

    const blocksOptions = blocks
      .map((b, idx) => {
        const discCount = getBlockDisciplineCount(b);
        return `<option value="${idx}">${escHtml(b.name)} (${discCount} disciplina${discCount !== 1 ? "s" : ""})</option>`;
      })
      .join("");

    const isGroupActive = selectedSourceType === "group";

    openModal(`
      <div class="modal-title">⚡ Criar Ciclo a partir de Grupo ou Bloco</div>
      <div class="modal-sub" style="margin-bottom:18px;">
        Escolha se deseja importar as disciplinas de um <strong>Grupo de Estudos</strong> ou de um <strong>Bloco</strong>:
      </div>

      <div class="form-group mb20">
        <!-- Opção 1: Grupo de Estudos -->
        <label class="import-option-card" id="import-card-group" onclick="window.__selectImportSource('group')"
          style="cursor:pointer;background:${isGroupActive ? "rgba(212,148,60,0.08)" : "rgba(255,255,255,0.03)"};border:${isGroupActive ? "2px solid var(--primary)" : "1px solid var(--border)"};border-radius:var(--radius-lg);padding:14px 18px;display:block;margin-bottom:12px;transition:all 0.2s;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
            <span style="font-weight:700;font-size:14px;color:${isGroupActive ? "var(--primary-text)" : "var(--text)"};display:flex;align-items:center;gap:8px;">
              <input type="radio" name="cycle-source-type" value="group" ${isGroupActive ? "checked" : ""} style="accent-color:var(--primary);">
              🎯 Grupo de Estudos
            </span>
            <span class="pill pill-pending" style="font-size:10px;">${activeConcs.length} disponível${activeConcs.length !== 1 ? "is" : ""}</span>
          </div>
          <div style="font-size:12px;color:var(--text-2);margin-bottom:10px;line-height:1.4;">
            Carrega todas as matérias cadastradas no grupo de estudo selecionado.
          </div>
          <select class="form-input" id="import-select-group" onchange="window.__changeSelectedGroup(this.value)" onclick="event.stopPropagation()">
            ${groupsOptions || '<option value="">Nenhum grupo cadastrado</option>'}
          </select>
        </label>

        <!-- Opção 2: Bloco de Estudos -->
        <label class="import-option-card" id="import-card-block" onclick="window.__selectImportSource('block')"
          style="cursor:pointer;background:${!isGroupActive ? "rgba(212,148,60,0.08)" : "rgba(255,255,255,0.03)"};border:${!isGroupActive ? "2px solid var(--primary)" : "1px solid var(--border)"};border-radius:var(--radius-lg);padding:14px 18px;display:block;transition:all 0.2s;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
            <span style="font-weight:700;font-size:14px;color:${!isGroupActive ? "var(--primary-text)" : "var(--text)"};display:flex;align-items:center;gap:8px;">
              <input type="radio" name="cycle-source-type" value="block" ${!isGroupActive ? "checked" : ""} style="accent-color:var(--primary);">
              📋 Bloco de Estudos
            </span>
            <span class="pill pill-pending" style="font-size:10px;">${blocks.length} disponível${blocks.length !== 1 ? "is" : ""}</span>
          </div>
          <div style="font-size:12px;color:var(--text-2);margin-bottom:10px;line-height:1.4;">
            Carrega as disciplinas e ordem vinculadas ao bloco selecionado.
          </div>
          <select class="form-input" id="import-select-block" onchange="window.__changeSelectedBlock(this.value)" onclick="event.stopPropagation()">
            ${blocksOptions || '<option value="">Nenhum bloco cadastrado</option>'}
          </select>
        </label>
      </div>

      <div class="modal-actions">
        <button class="btn" data-modal-close onclick="window.__closeModal()">Cancelar</button>
        <button class="btn btn-primary" id="btn-import-advance" onclick="window.__advanceImportStep()">Avançar ➔</button>
      </div>
    `);

    window.__selectImportSource = (type) => {
      selectedSourceType = type;
      const cardGroup = document.getElementById("import-card-group");
      const cardBlock = document.getElementById("import-card-block");
      const radioGroup = cardGroup?.querySelector('input[type="radio"]');
      const radioBlock = cardBlock?.querySelector('input[type="radio"]');
      const titleGroup = cardGroup?.querySelector("span");
      const titleBlock = cardBlock?.querySelector("span");

      if (type === "group") {
        if (cardGroup) {
          cardGroup.style.border = "2px solid var(--primary)";
          cardGroup.style.background = "rgba(212,148,60,0.08)";
        }
        if (cardBlock) {
          cardBlock.style.border = "1px solid var(--border)";
          cardBlock.style.background = "rgba(255,255,255,0.03)";
        }
        if (radioGroup) radioGroup.checked = true;
        if (radioBlock) radioBlock.checked = false;
        if (titleGroup) titleGroup.style.color = "var(--primary-text)";
        if (titleBlock) titleBlock.style.color = "var(--text)";
      } else {
        if (cardBlock) {
          cardBlock.style.border = "2px solid var(--primary)";
          cardBlock.style.background = "rgba(212,148,60,0.08)";
        }
        if (cardGroup) {
          cardGroup.style.border = "1px solid var(--border)";
          cardGroup.style.background = "rgba(255,255,255,0.03)";
        }
        if (radioBlock) radioBlock.checked = true;
        if (radioGroup) radioGroup.checked = false;
        if (titleBlock) titleBlock.style.color = "var(--primary-text)";
        if (titleGroup) titleGroup.style.color = "var(--text)";
      }
    };

    window.__changeSelectedGroup = (val) => {
      selectedGroupId = val;
      window.__selectImportSource("group");
    };

    window.__changeSelectedBlock = (val) => {
      selectedBlockIndex = parseInt(val, 10);
      window.__selectImportSource("block");
    };

    window.__advanceImportStep = () => {
      if (selectedSourceType === "group") {
        const gId = document.getElementById("import-select-group")?.value || selectedGroupId;
        const group = getConcursoById(gId);
        if (!group) {
          toast("Selecione um grupo válido");
          return;
        }
        if (!group.disciplines || group.disciplines.length === 0) {
          toast(`O grupo "${group.name}" não possui disciplinas`);
          return;
        }
        window.__cycleOpenDaysConfigModal("group", gId);
      } else {
        const bIdxStr = document.getElementById("import-select-block")?.value;
        const bIdx = bIdxStr !== undefined && bIdxStr !== "" ? parseInt(bIdxStr, 10) : selectedBlockIndex;
        const block = S.blocks[bIdx];
        if (!block) {
          toast("Selecione um bloco válido");
          return;
        }
        const count = getBlockDisciplineCount(block);
        if (count === 0) {
          toast(`O bloco "${block.name}" não possui disciplinas`);
          return;
        }
        window.__cycleOpenDaysConfigModal("block", bIdx);
      }
    };
  };

  window.__cycleOpenDaysConfigModal = (sourceType, sourceId) => {
    let sourceName = "";
    let rawDisciplines = []; // [{ disciplineId, concursoId, name, concursoName }]

    if (sourceType === "group") {
      const group = getConcursoById(sourceId);
      if (!group) return;
      sourceName = group.name;
      rawDisciplines = (group.disciplines || []).map((d) => ({
        disciplineId: d.id,
        concursoId: group.id,
        name: d.name,
        concursoName: group.name,
      }));
    } else {
      const block = S.blocks[sourceId];
      if (!block) return;
      sourceName = block.name;
      const resolved = resolveBlockDisciplines(block);
      rawDisciplines = resolved.map((d) => ({
        disciplineId: d.id,
        concursoId: d.concursoId,
        name: d.name,
        concursoName: d.concursoName,
      }));
    }

    // Bloqueio se alguma matéria já estiver finalizada
    const finishedDiscs = getFinishedDisciplinesInList(rawDisciplines);
    if (finishedDiscs.length > 0) {
      showFinishedDisciplinesBlockModal(finishedDiscs);
      return;
    }

    if (rawDisciplines.length === 0) {
      toast("Nenhuma disciplina encontrada");
      return;
    }

    // Initial days per discipline (default: 3)
    const defaultDays = 3;
    const daysMap = new Map();
    rawDisciplines.forEach((d, idx) => {
      daysMap.set(idx, defaultDays);
    });

    function renderDaysModal() {
      let totalDays = 0;
      daysMap.forEach((v) => (totalDays += v));

      const rowsHTML = rawDisciplines
        .map((d, idx) => {
          const currentDays = daysMap.get(idx) || defaultDays;
          return `
          <div class="disc-config-row" style="display:flex;align-items:center;gap:12px;padding:10px 14px;background:rgba(255,255,255,0.03);border:1px solid var(--border);border-radius:var(--radius-md);margin-bottom:8px;">
            <div class="disc-badge" style="width:28px;height:28px;font-size:12px;font-weight:700;border-radius:8px;background:rgba(212,148,60,0.15);color:var(--primary-text);border:1px solid rgba(212,148,60,0.3);display:flex;align-items:center;justify-content:center;">D${idx + 1}</div>
            <div style="flex:1;min-width:0;">
              <div class="fw600" style="font-size:13.5px;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escHtml(d.name)}</div>
              ${sourceType === "block" && d.concursoName ? `<div class="fs11 text-3">${escHtml(d.concursoName)}</div>` : ""}
            </div>
            <div style="display:flex;align-items:center;gap:6px;">
              <button class="btn btn-xs btn-ghost" onclick="window.__adjustImportDiscDays(${idx}, -1)" style="width:28px;height:28px;padding:0;font-size:16px;font-weight:700;justify-content:center;">−</button>
              <input type="number" min="1" max="99" value="${currentDays}" id="import-days-input-${idx}"
                onchange="window.__setImportDiscDays(${idx}, this.value)"
                style="width:52px;height:28px;text-align:center;font-size:13px;font-weight:700;background:rgba(255,255,255,0.06);border:1px solid var(--border);border-radius:var(--radius-sm);color:var(--text);">
              <button class="btn btn-xs btn-ghost" onclick="window.__adjustImportDiscDays(${idx}, 1)" style="width:28px;height:28px;padding:0;font-size:16px;font-weight:700;justify-content:center;">+</button>
              <span class="fs11 text-3" id="import-days-label-${idx}" style="min-width:24px;">dia${currentDays > 1 ? "s" : ""}</span>
            </div>
          </div>`;
        })
        .join("");

      openModal(`
        <div class="modal-title">📅 Definir Dias por Disciplina</div>
        <div class="modal-sub" style="margin-bottom:14px;">
          Origem: <strong>${escHtml(sourceName)}</strong> (${sourceType === "group" ? "Grupo" : "Bloco"}) · Defina os dias de estudo de cada matéria:
        </div>

        <div class="import-disc-scroll" style="max-height:360px;overflow-y:auto;padding-right:4px;margin-bottom:14px;">
          ${rowsHTML}
        </div>

        <!-- Resumo do Ciclo -->
        <div style="background:rgba(212,148,60,0.08);border:1px solid rgba(212,148,60,0.25);border-radius:var(--radius-md);padding:10px 14px;display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;">
          <span class="fs12 text-2">Resumo do novo ciclo:</span>
          <span style="font-weight:700;font-size:13.5px;color:var(--primary-text);font-family:var(--font-heading);" id="import-total-summary">
            ${rawDisciplines.length} disciplinas · ${totalDays} dias
          </span>
        </div>

        <div class="modal-actions">
          <button class="btn btn-ghost" onclick="window.__cycleOpenImportModal()">← Voltar</button>
          <button class="btn btn-primary" onclick="window.__cycleConfirmCreateFromSource('${sourceType}', '${sourceId}')">🚀 Definir Ciclo</button>
        </div>
      `);
    }

    window.__adjustImportDiscDays = (idx, delta) => {
      const current = daysMap.get(idx) || defaultDays;
      const nextVal = Math.max(1, current + delta);
      daysMap.set(idx, nextVal);
      const inp = document.getElementById(`import-days-input-${idx}`);
      if (inp) inp.value = nextVal;
      const lbl = document.getElementById(`import-days-label-${idx}`);
      if (lbl) lbl.innerText = nextVal > 1 ? "dias" : "dia";

      let total = 0;
      daysMap.forEach((v) => (total += v));
      const sumEl = document.getElementById("import-total-summary");
      if (sumEl) sumEl.innerText = `${rawDisciplines.length} disciplinas · ${total} dias`;
    };

    window.__setImportDiscDays = (idx, val) => {
      const num = Math.max(1, parseInt(val, 10) || 1);
      daysMap.set(idx, num);
      const inp = document.getElementById(`import-days-input-${idx}`);
      if (inp) inp.value = num;
      const lbl = document.getElementById(`import-days-label-${idx}`);
      if (lbl) lbl.innerText = num > 1 ? "dias" : "dia";

      let total = 0;
      daysMap.forEach((v) => (total += v));
      const sumEl = document.getElementById("import-total-summary");
      if (sumEl) sumEl.innerText = `${rawDisciplines.length} disciplinas · ${total} dias`;
    };

    window.__cycleConfirmCreateFromSource = (sTyp, sId) => {
      closeModal();

      const importedDiscs = rawDisciplines.map((d, idx) => ({
        id: genId(),
        name: d.name,
        days: daysMap.get(idx) || defaultDays,
        source: sTyp === "block" ? "block" : "group",
        disciplineId: d.disciplineId,
        concursoId: d.concursoId,
      }));

      if (currentCycleView === "create") {
        createCycleDraft.disciplines = importedDiscs;
        if (!createCycleDraft.name) {
          createCycleDraft.name = `Ciclo ${sourceName}`;
        }
        renderCiclo();
        toast(`Disciplinas de "${sourceName}" importadas para o novo ciclo!`);
      } else {
        if (!S.customCycle) S.customCycle = {};
        S.customCycle.name = `Ciclo ${sourceName}`;
        S.customCycle.disciplines = importedDiscs;
        S.customCycle.log = {};
        S.customCycle.active = false;
        S.customCycle.startDate = null;
        S.customCycle._showStartPicker = true;

        persist();
        renderCiclo();
        renderSidebar();
        toast(`Ciclo criado a partir de "${sourceName}"! Escolha por qual disciplina deseja iniciar 🚀`);
      }
    };

    renderDaysModal();
  };

// ═══ START PICKER VIEW ═══
function renderStartPicker(container) {
  const cc = S.customCycle;
  const discs = cc.disciplines;

  const optionsHTML = discs
    .map((d, i) => {
      const color = getDiscColor(d, i);
      const badgeCls = color.cls ? `disc-badge ${color.cls}` : "disc-badge";
      const badgeStyle = color.custom
        ? `style="background:${color.custom.bg};color:${color.custom.text};border:1px solid ${color.custom.border}"`
        : "";
      return `
      <button class="cycle-pick-option" onclick="window.__cycleConfirmStart(${i})">
        <div class="${badgeCls}" ${badgeStyle}>${i + 1}</div>
        <div style="flex:1;text-align:left">
          <div class="disc-name">${d.name}</div>
          <div class="disc-subject">${d.days} dia${d.days > 1 ? "s" : ""} de estudo</div>
        </div>
        <span class="pill pill-pending">Selecionar</span>
      </button>`;
    })
    .join("");

  container.innerHTML = `
    <div class="animate-float-in">
    <button class="btn btn-sm btn-ghost mb16" onclick="window.__cycleGoToHub()" style="display:inline-flex;align-items:center;gap:6px;padding:6px 12px;font-weight:600;">
      ← Voltar para Ciclos
    </button>
    <div class="page-header">
      <div class="page-title">Ciclo de estudo</div>
      <div class="page-sub">Escolha por qual disciplina deseja iniciar o ciclo</div>
    </div>

    <div class="card mb16">
      <div class="card-header"><span>🎯</span> Por qual disciplina deseja começar?</div>
      <div class="card-body">
        <p class="fs12 text-2 mb16">O ciclo seguirá a ordem das disciplinas a partir da sua escolha. Ao terminar a última, volta para a primeira.</p>
        <div class="cycle-pick-list">
          ${optionsHTML}
        </div>
      </div>
    </div>

    <button class="btn" onclick="window.__cycleBackToBuilder()">
      ← Voltar para montagem
    </button>
    </div>
  `;

  window.__cycleConfirmStart = (index) => {
    cc._showStartPicker = false;
    cc.active = true;
    cc.startDate = toKey(new Date());
    cc.startFromIndex = index;
    cc.log = {};
    // Save original days for each discipline so we can restore them on restart
    cc.disciplines.forEach((d) => {
      if (d.originalDays == null) d.originalDays = d.days;
    });
    // If lei seca was enabled in builder, set the start date and default to study first
    if (cc.leiSeca) {
      cc.leiSecaStartDate = cc.startDate;
      cc.leiSecaStartsWithStudy = true;
      cc.leiSecaSegments = [{ startDate: cc.startDate, startsWithStudy: true }];
    }
    persist();
    renderCiclo();
    toast(`Ciclo iniciado a partir de ${discs[index].name}! Bons estudos 🚀`);
  };

  window.__cycleBackToBuilder = () => {
    cc._showStartPicker = false;
    persist();
    renderCiclo();
  };
}

// ═══ ACTIVE CYCLE VIEW ═══
function renderActiveCycle(container) {
  const cc = S.customCycle;

  // Migration: ensure originalDays is saved for existing cycles started before this feature
  let migrated = false;
  cc.disciplines.forEach((d) => {
    if (d.originalDays == null) {
      d.originalDays = d.days;
      migrated = true;
    }
  });
  if (migrated) persist();

  const state = computeCycleState();
  if (!state) {
    currentCycleView = "hub";
    renderHub(container);
    return;
  }

  const {
    totalDays,
    effectiveDaysCompleted,
    currentDiscIndex,
    daysIntoCurrentDisc,
    currentDisc,
    finished,
    todayLogged,
    todayIsLeiSeca,
  } = state;
  const progress = Math.round((effectiveDaysCompleted / totalDays) * 100);
  const today = toKey(new Date());

  // ── Status panel ──
  let statusHTML;
  if (finished) {
    statusHTML = `
      <div class="card mb16 cycle-status-card cycle-finished">
        <div class="card-body" style="text-align:center;padding:32px">
          <div style="font-size:48px;margin-bottom:12px">🎉</div>
          <div class="page-title" style="font-size:20px;margin-bottom:8px">Ciclo concluído!</div>
          <div class="fs13 text-2 mb16">Você completou ${totalDays} dias de estudo.</div>
          <div class="flex gap8" style="justify-content:center">
            <button class="btn btn-primary" onclick="window.__cycleRestart()">🔄 Reiniciar ciclo</button>
            <button class="btn" onclick="window.__cycleReset()">📝 Montar novo ciclo</button>
          </div>
        </div>
      </div>`;
  } else {
    const discColor = getDiscColor(currentDisc, currentDiscIndex);
    const badgeCls = discColor.cls
      ? `disc-badge ${discColor.cls}`
      : "disc-badge";
    const badgeStyle = discColor.custom
      ? `style="background:${discColor.custom.bg};color:${discColor.custom.text};border:1px solid ${discColor.custom.border}"`
      : "";
    const remaining = currentDisc.days - daysIntoCurrentDisc;
    const canDecrease = remaining > 1;

    statusHTML = `
      <div class="card mb16 cycle-status-card">
        <div class="card-header"><span>📖</span> Disciplina atual</div>
        <div class="card-body">
          <div class="flex items-center gap12 mb16">
            <div class="${badgeCls}" ${badgeStyle} style="width:40px;height:40px;font-size:16px;border-radius:12px">${currentDiscIndex + 1}</div>
            <div style="flex:1">
              <div style="font-size:18px;font-weight:700;color:var(--text)">${currentDisc.name}</div>
              <div class="fs12 text-2">${remaining} dia${remaining !== 1 ? "s" : ""} restante${remaining !== 1 ? "s" : ""} · ${daysIntoCurrentDisc}/${currentDisc.days} concluído${daysIntoCurrentDisc !== 1 ? "s" : ""}</div>
            </div>
            <div class="cycle-day-adjust">
              <button class="btn btn-xs cycle-adj-btn cycle-adj-minus ${canDecrease ? "" : "disabled"}" onclick="window.__cycleAdjustDays('minus')" title="Diminuir dias" ${canDecrease ? "" : "disabled"}>−</button>
              <button class="btn btn-xs cycle-adj-btn cycle-adj-plus" onclick="window.__cycleAdjustDays('plus')" title="Aumentar dias">+</button>
            </div>
          </div>

          <div class="progress-wrap mb16">
            <div class="progress-label">
              <span>Progresso geral</span>
              <span class="mono">${effectiveDaysCompleted}/${totalDays} dias (${progress}%)</span>
            </div>
            <div class="progress-bar">
              <div class="progress-fill fill-b1" style="width:${progress}%"></div>
            </div>
          </div>

          ${
            !todayLogged
              ? `
            ${
              todayIsLeiSeca
                ? `
              <div class="cycle-lei-seca-today">
                <div class="cycle-lei-seca-today-label">📜 Hoje é dia de Lei Seca</div>
              </div>
              <div class="cycle-actions">
                <button class="btn cycle-btn-skipped" onclick="window.__cycleLogDay('skipped')">
                  <span style="font-size:18px">✗</span> Não estudei Lei Seca hoje
                </button>
                <button class="btn cycle-btn-lei-seca" onclick="window.__cycleLogDay('studied_lei_seca')">
                  <span style="font-size:18px">📜</span> Estudei Lei Seca hoje
                </button>
              </div>
            `
                : `
              <div class="cycle-actions">
                <button class="btn cycle-btn-skipped" onclick="window.__cycleLogDay('skipped')">
                  <span style="font-size:18px">✗</span> Não estudei hoje
                </button>
                <button class="btn cycle-btn-studied" onclick="window.__cycleLogDay('studied')">
                  <span style="font-size:18px">✓</span> Estudei hoje
                </button>
                <button class="btn cycle-btn-complete" onclick="window.__cycleEarlyComplete()">
                  <span style="font-size:18px">🔄</span> Concluir disciplina
                </button>
                <button class="btn cycle-btn-rotate" onclick="window.__cycleRotate()">
                  <span style="font-size:18px">⏭</span> Rodar ciclo
                </button>
              </div>
            `
            }
          `
              : `
            <div class="anki-bar" style="justify-content:center;gap:12px;flex-wrap:wrap">
              ${
                cc.log[today]?.disciplineId === FREE_STUDY_DISC_ID ||
                cc.log[today]?.status === "studied_free"
                  ? '<span class="pill pill-free-study">📖 Dia de Estudo Livre</span>'
                  : cc.log[today]?.disciplineId === LEI_SECA_DISC_ID
                    ? cc.log[today]?.status === "studied_lei_seca"
                      ? '<span class="pill pill-lei-seca">📜 Lei Seca estudada hoje</span>'
                      : '<span class="pill pill-red">✗ Dia de Lei Seca não estudado</span>'
                    : cc.log[today]?.status === "studied"
                      ? '<span class="pill pill-done">✓ Dia registrado como estudado</span>'
                      : '<span class="pill pill-red">✗ Dia registrado como não estudado</span>'
              }
              <button class="btn btn-sm btn-ghost cycle-undo-btn" onclick="window.__cycleUndoLog()" title="Desfazer registro de hoje">
                ↩ Desfazer
              </button>
            </div>
          `
          }
        </div>
      </div>`;
  }

  // ── Calendar ──
  const calendarHTML = buildCalendar(cc, state);

  // ── Donut chart ──
  const donutId = "cycle-donut-canvas";

  // ── Legend (disciplines with days > 0 or skippedDebt) ──
  const activeTotalDays = cc.disciplines.reduce((s, d) => {
    if (d.skippedDebt) return s + 1;
    return s + (d.days > 0 ? d.days : 0);
  }, 0);
  const legendHTML = cc.disciplines
    .map((d, i) => {
      if (d.days <= 0 && !d.skippedDebt) return "";
      const color = getDiscColor(d, i);
      const fillColor = color.fill;
      const displayDays = d.skippedDebt ? 1 : d.days;
      const pct =
        activeTotalDays > 0
          ? Math.round((displayDays / activeTotalDays) * 100)
          : 0;
      const debtWarning = d.skippedDebt
        ? ' <span title="Disciplina pulada no ciclo — ainda não foi estudada nenhum dia" style="cursor:help">⚠️</span>'
        : "";

      // Resolve live name from concurso catalog if available
      const liveDisc = d.disciplineId
        ? getDisciplineById(d.disciplineId)?.discipline
        : null;
      const displayName = liveDisc?.name || d.name;

      const prog = getDisciplineCycleProgress(d.disciplineId || d.id);
      const isDone = prog.isFinished;

      return `
      <div class="cycle-legend-item ${isDone ? "is-legend-done" : ""}" data-disc-index="${i}">
        <div class="cycle-legend-swatch" style="background:${fillColor}"></div>
        <span class="fs12 fw500" style="flex:1;display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          <span>${escHtml(displayName)}${debtWarning}</span>
          ${isDone ? '<span class="pill pill-done" style="font-size:9px;padding:1px 6px;font-weight:700;text-transform:uppercase;letter-spacing:0.02em;">✓ Concluída</span>' : ""}
        </span>
        <span class="fs11 mono text-2">${prog.completedDays}/${displayDays}d · ${pct}%</span>
      </div>`;
    })
    .join("");

  // ── Cycle summary metrics ──
  const projection = projectCycleDays(cc);
  const totalDisciplineDays = activeTotalDays;
  const cycleLogKeys = Object.keys(cc.log).filter(
    (k) => !cc.startDate || k >= cc.startDate,
  );
  const loggedLeiSecaCount = cycleLogKeys.filter(
    (k) =>
      cc.log[k].disciplineId === LEI_SECA_DISC_ID ||
      cc.log[k].status === "studied_lei_seca",
  ).length;
  const loggedFreeStudyCount = cycleLogKeys.filter(
    (k) =>
      cc.log[k].disciplineId === FREE_STUDY_DISC_ID ||
      cc.log[k].status === "studied_free",
  ).length;
  const remainingTotalDays = projection.length;
  const remainingDiscDays = projection.filter((p) => !p.leiSeca).length;
  const remainingLeiSecaDays = projection.filter((p) => p.leiSeca).length;
  const totalLeiSecaDays = loggedLeiSecaCount + remainingLeiSecaDays;
  const totalCycleDays = cc.leiSeca
    ? totalDisciplineDays + totalLeiSecaDays
    : totalDisciplineDays;
  const studiedCycleDays = cc.leiSeca
    ? effectiveDaysCompleted + loggedLeiSecaCount
    : effectiveDaysCompleted;
  const totalStudiedDays =
    effectiveDaysCompleted +
    (cc.leiSeca || loggedLeiSecaCount > 0 ? loggedLeiSecaCount : 0) +
    loggedFreeStudyCount;
  const currentDiscDays = currentDisc
    ? currentDisc.skippedDebt
      ? 1
      : currentDisc.days
    : 0;
  const currentDiscStudied = daysIntoCurrentDisc;
  const currentDiscRemaining = Math.max(
    0,
    currentDiscDays - currentDiscStudied,
  );

  container.innerHTML = `
    <div class="animate-float-in">
    <button class="btn btn-sm btn-ghost mb16" onclick="window.__cycleGoToHub()" style="display:inline-flex;align-items:center;gap:6px;padding:6px 12px;font-weight:600;">
      ← Voltar para Ciclos
    </button>
    <div class="page-header">
      <div class="page-title">${escHtml(cc.name || "Ciclo de estudo")}</div>
      <div class="page-sub">Acompanhe seu progresso diário e mantenha a consistência</div>
    </div>

    ${statusHTML}

    <div class="card mb16">
      <div class="card-header" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <span>📅</span> Calendário do ciclo
        ${cc.leiSeca ? '<span class="pill pill-lei-seca" style="margin-left:auto;font-size:10px">📜 Lei Seca Ativo</span>' : ""}
      </div>
      <div class="card-body">
        <div class="cycle-cal-wrap">${calendarHTML}</div>
        <div class="flex mt16 gap8" style="justify-content:center;flex-wrap:wrap">
          <button class="btn btn-sm btn-ghost" onclick="window.__cyclePromptRestart()" style="border: 1px solid var(--border);">🔄 Recomeçar/Reiniciar Ciclo</button>
          ${
            !finished
              ? cc.leiSeca
                ? '<button class="btn btn-sm cycle-btn-lei-seca-toggle cycle-btn-lei-seca-off" onclick="window.__cycleDeactivateLeiSeca()">❌ Desativar Modo Lei Seca</button>'
                : '<button class="btn btn-sm cycle-btn-lei-seca-toggle cycle-btn-lei-seca-on" onclick="window.__cycleActivateLeiSeca()">📜 Ativar Modo Lei Seca</button>'
              : ""
          }
        </div>
      </div>
    </div>

    <div class="card mb16">
      <div class="card-header"><span>📊</span> Distribuição do ciclo</div>
      <div class="card-body">
        <div class="cycle-donut-wrap">
          <canvas id="${donutId}" width="220" height="220"></canvas>
          <div class="cycle-legend">${legendHTML}</div>
        </div>

        <div class="cycle-summary-section">
          <div class="cycle-summary-header">
            <span>⚡ Situação atual do ciclo</span>
            ${cc.leiSeca ? '<span class="pill pill-lei-seca">📜 Modo Lei Seca Ativo</span>' : ""}
          </div>
          <div class="cycle-summary-grid">
            <div class="cycle-stat-box">
              <div class="cycle-stat-label">
                Duração total do ciclo
              </div>
              <div class="cycle-stat-val">
                <span style="color:#3B82F6;font-weight:700;">${totalCycleDays}</span> <span class="cycle-stat-unit">dia${totalCycleDays !== 1 ? "s" : ""}</span>
              </div>
              <div class="cycle-stat-sub" title="${totalDisciplineDays}d de matérias${cc.leiSeca ? ` + ${totalLeiSecaDays}d de Lei Seca` : ""}">
                ${cc.leiSeca ? `${totalDisciplineDays}d matérias + ${totalLeiSecaDays}d Lei Seca` : "Quantidade total de dias do ciclo"}
              </div>
            </div>

            <div class="cycle-stat-box">
              <div class="cycle-stat-label">
                Quantidade de dias estudados
              </div>
              <div class="cycle-stat-val">
                <span style="color:#10B981;font-weight:700;">${totalStudiedDays}</span> <span class="cycle-stat-unit">dia${totalStudiedDays !== 1 ? "s" : ""}</span>
              </div>
              <div class="cycle-stat-sub" title="${formatStudiedBreakdown(effectiveDaysCompleted, loggedLeiSecaCount, loggedFreeStudyCount, cc.leiSeca)}">
                ${formatStudiedBreakdown(effectiveDaysCompleted, loggedLeiSecaCount, loggedFreeStudyCount, cc.leiSeca)}
              </div>
            </div>

            <div class="cycle-stat-box">
              <div class="cycle-stat-label">
                Dias restantes no ciclo
              </div>
              <div class="cycle-stat-val">
                <span style="color:#F59E0B;font-weight:700;">${remainingTotalDays}</span> <span class="cycle-stat-unit">dia${remainingTotalDays !== 1 ? "s" : ""}</span>
              </div>
              <div class="cycle-stat-sub" title="${finished ? "Ciclo finalizado" : `${remainingDiscDays}d matérias${cc.leiSeca ? ` + ${remainingLeiSecaDays}d Lei Seca` : " restantes"}`}">
                ${finished ? "Ciclo finalizado" : `${remainingDiscDays}d matérias${cc.leiSeca ? ` + ${remainingLeiSecaDays}d Lei Seca` : " restantes"}`}
              </div>
            </div>

            <div class="cycle-stat-box">
              <div class="cycle-stat-label">
                Disciplina atual
              </div>
              <div class="cycle-stat-val">
                ${currentDiscStudied} <span class="cycle-stat-unit">/ ${currentDiscDays} dia${currentDiscDays !== 1 ? "s" : ""}</span>
              </div>
              <div class="cycle-stat-sub" title="${finished ? "Todas concluídas" : `${currentDisc ? currentDisc.name : "-"} · ${currentDiscRemaining}d restante${currentDiscRemaining !== 1 ? "s" : ""}`}">
                ${finished ? "Todas concluídas" : `${currentDisc ? currentDisc.name : "-"} · ${currentDiscRemaining}d restante${currentDiscRemaining !== 1 ? "s" : ""}`}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="flex gap8" style="justify-content:flex-end;flex-wrap:wrap;">
      <button class="btn btn-sm" onclick="window.__cycleOpenImportModal()">⚡ Criar a partir de Grupo / Bloco</button>
      <button class="btn btn-sm" onclick="window.__cycleReset()">📝 Montar novo ciclo</button>
      ${!finished ? `<button class="btn btn-sm btn-danger" onclick="window.__cycleStop()">⏹ Parar ciclo</button>` : ""}
    </div>
    </div>
  `;

  // Draw donut after DOM is ready (disciplines with days > 0 or skippedDebt)
  const donutDiscs = cc.disciplines.map((d) =>
    d.skippedDebt ? { ...d, days: 1 } : d,
  );
  requestAnimationFrame(() => setupDonutInteraction(donutId, donutDiscs));

  function notifyCycleChange() {
    persist();
    renderSidebar();
    window.dispatchEvent(new CustomEvent("papirei:blocks-changed"));
  }

  // ── Handlers ──
  window.__cycleLogDay = (status) => {
    const key = toKey(new Date());
    if (cc.log[key]) return;
    const st = computeCycleState();
    if (!st) return;
    if (status === "studied_free") {
      cc.log[key] = { status: "studied_free", disciplineId: FREE_STUDY_DISC_ID };
      notifyCycleChange();
      renderCiclo();
      toast("📖 Dia de Estudo Livre registrado ✓");
      return;
    }
    if (st.todayIsLeiSeca && status === "skipped") {
      window.__cycleLeiSecaAction(key);
      return;
    }
    if (status === "studied_lei_seca") {
      // Lei seca day — use special discipline ID
      cc.log[key] = { status, disciplineId: LEI_SECA_DISC_ID };
      addLeiSecaSegment(cc, key, false);
      notifyCycleChange();
      renderCiclo();
      toast("📜 Lei Seca registrada ✓");
    } else {
      if (status === "studied" && cc.leiSeca) {
        addLeiSecaSegment(cc, key, true);
      }
      cc.log[key] = { status, disciplineId: st.currentDisc.id };
      notifyCycleChange();
      renderCiclo();
      toast(
        status === "studied"
          ? "Dia registrado como estudado ✓"
          : "Dia registrado como não estudado ✗",
      );
    }
  };

  window.__cyclePromptLogDate = (dateKey) => {
    const st = computeCycleState();
    if (!st) return;

    const [y, m, d] = dateKey.split("-");
    const formattedDate = `${d}/${m}/${y}`;
    const existingLog = cc.log[dateKey];

    openModal(`
      <div class="modal-title">📅 Registrar dia (${formattedDate})</div>
      <div class="modal-sub" style="margin-bottom:20px">
        Como você deseja registrar o seu estudo para o dia <strong>${formattedDate}</strong>?
      </div>
      <div class="modal-actions" style="display:flex;flex-direction:column;gap:10px">
        <button class="btn cycle-btn-studied" id="btn-date-studied" style="width:100%;text-align:center">
          <span style="font-size:18px">✓</span> Estudei neste dia
        </button>
        <button class="btn cycle-btn-skipped" id="btn-date-skipped" style="width:100%;text-align:center;flex:unset">
          <span style="font-size:18px">✗</span> Não estudei neste dia
        </button>
        <button class="btn cycle-btn-free-study" id="btn-date-free" style="width:100%;text-align:center">
          <span style="font-size:18px">📖</span> Dia de Estudo Livre
        </button>
        ${
          existingLog
            ? `
          <button class="btn btn-ghost" id="btn-date-undo" style="width:100%;text-align:center;color:var(--red-text)">
            ↩ Desfazer registro deste dia
          </button>
        `
            : ""
        }
        <button class="btn btn-ghost" id="btn-date-cancel" data-modal-close style="width:100%;text-align:center">
          Cancelar
        </button>
      </div>
    `);

    document.getElementById("btn-date-cancel").onclick = () => closeModal();

    function showLeiSecaStudyChoice(dk, fDate, cycleState) {
      const discName = cycleState.currentDisc
        ? cycleState.currentDisc.name
        : "Disciplina";

      openModal(`
        <div class="modal-title">📜 Modo Lei Seca Ativado</div>
        <div class="modal-sub" style="margin-bottom:20px">
          O modo lei seca está ativado. Escolha o que você estudou nesse dia.
        </div>
        <div class="modal-actions" style="display:flex;flex-direction:column;gap:10px">
          <button class="btn cycle-btn-lei-seca" id="btn-choice-lei-seca" style="width:100%;text-align:center;justify-content:center">
            <span style="font-size:18px">📜</span> Estudei lei seca
          </button>
          <button class="btn cycle-btn-studied" id="btn-choice-disc" style="width:100%;text-align:center;justify-content:center">
            <span style="font-size:18px">✓</span> Estudei ${discName}
          </button>
          <button class="btn cycle-btn-free-study" id="btn-choice-free" style="width:100%;text-align:center;justify-content:center">
            <span style="font-size:18px">📖</span> Dia de Estudo Livre
          </button>
          <button class="btn btn-ghost" id="btn-choice-back" style="width:100%;text-align:center;margin-top:4px">
            ← Voltar
          </button>
        </div>
      `);

      document.getElementById("btn-choice-back").onclick = () => {
        window.__cyclePromptLogDate(dk);
      };

      document.getElementById("btn-choice-lei-seca").onclick = () => {
        closeModal();
        cc.log[dk] = {
          status: "studied_lei_seca",
          disciplineId: LEI_SECA_DISC_ID,
        };
        if (!cc.startDate || dk < cc.startDate) {
          cc.startDate = dk;
        }
        if (!cc.leiSecaStartDate || dk < cc.leiSecaStartDate) {
          cc.leiSecaStartDate = dk;
        }
        addLeiSecaSegment(cc, dk, false);
        notifyCycleChange();
        renderCiclo();
        toast(`📜 Dia ${fDate} registrado como Lei Seca estudada ✓`);
      };

      document.getElementById("btn-choice-disc").onclick = () => {
        closeModal();
        cc.log[dk] = {
          status: "studied",
          disciplineId: cycleState.currentDisc.id,
        };
        if (!cc.startDate || dk < cc.startDate) {
          cc.startDate = dk;
        }
        if (!cc.leiSecaStartDate || dk < cc.leiSecaStartDate) {
          cc.leiSecaStartDate = dk;
        }
        addLeiSecaSegment(cc, dk, true);
        notifyCycleChange();
        renderCiclo();
        toast(`Dia ${fDate} registrado como ${discName} estudada ✓`);
      };

      document.getElementById("btn-choice-free").onclick = () => {
        closeModal();
        cc.log[dk] = {
          status: "studied_free",
          disciplineId: FREE_STUDY_DISC_ID,
        };
        if (!cc.startDate || dk < cc.startDate) {
          cc.startDate = dk;
        }
        notifyCycleChange();
        renderCiclo();
        toast(`📖 Dia ${fDate} registrado como Estudo Livre ✓`);
      };
    }

    document.getElementById("btn-date-studied").onclick = () => {
      if (cc.leiSeca) {
        showLeiSecaStudyChoice(dateKey, formattedDate, st);
        return;
      }
      closeModal();
      cc.log[dateKey] = { status: "studied", disciplineId: st.currentDisc.id };
      if (!cc.startDate || dateKey < cc.startDate) {
        cc.startDate = dateKey;
      }
      notifyCycleChange();
      renderCiclo();
      toast(`Dia ${formattedDate} registrado como estudado ✓`);
    };

    document.getElementById("btn-date-skipped").onclick = () => {
      closeModal();
      cc.log[dateKey] = { status: "skipped", disciplineId: st.currentDisc.id };
      if (!cc.startDate || dateKey < cc.startDate) {
        cc.startDate = dateKey;
      }
      notifyCycleChange();
      renderCiclo();
      toast(`Dia ${formattedDate} registrado como não estudado ✗`);
    };

    document.getElementById("btn-date-free").onclick = () => {
      closeModal();
      cc.log[dateKey] = {
        status: "studied_free",
        disciplineId: FREE_STUDY_DISC_ID,
      };
      if (!cc.startDate || dateKey < cc.startDate) {
        cc.startDate = dateKey;
      }
      notifyCycleChange();
      renderCiclo();
      toast(`📖 Dia ${formattedDate} registrado como Estudo Livre ✓`);
    };

    if (existingLog) {
      document.getElementById("btn-date-undo").onclick = () => {
        closeModal();
        delete cc.log[dateKey];
        notifyCycleChange();
        renderCiclo();
        toast(`Registro do dia ${formattedDate} removido ↩`);
      };
    }
  };

  window.__cycleUndoLog = () => {
    const key = toKey(new Date());
    if (!cc.log[key]) return;
    delete cc.log[key];
    notifyCycleChange();
    renderCiclo();
    toast("Registro de hoje desfeito ↩");
  };

  window.__cycleRestart = () => {
    cc.log = {};
    cc.startDate = toKey(new Date());
    cc.disciplines.forEach((d) => {
      delete d.skippedDebt;
    });
    // Reset lei seca start date and segments if active
    if (cc.leiSeca) {
      cc.leiSecaStartDate = cc.startDate;
      cc.leiSecaStartsWithStudy = true;
      cc.leiSecaSegments = [{ startDate: cc.startDate, startsWithStudy: true }];
    }
    calPageOffset = 0;
    persist();
    renderCiclo();
    toast("Ciclo reiniciado!");
  };

  window.__cycleReset = () => {
    cc.active = false;
    cc.disciplines = [];
    cc.log = {};
    cc.startDate = null;
    cc.leiSeca = false;
    cc.leiSecaStartDate = null;
    cc.leiSecaStartsWithStudy = true;
    cc.leiSecaSegments = [];
    calPageOffset = 0;
    currentCycleView = "create";
    persist();
    renderCiclo();
  };

  window.__cycleStop = () => {
    cc.active = false;
    calPageOffset = 0;
    persist();
    renderCiclo();
    toast("Ciclo parado");
  };

  window.__cyclePromptRestart = () => {
    openModal(`
      <div class="modal-title">🔄 Recomeçar ciclo</div>
      <div class="modal-sub" style="margin-bottom: 20px;">Como deseja reiniciar o seu ciclo de estudos?</div>
      <div class="modal-actions" style="display: flex; flex-direction: column; gap: 10px;">
        <button class="btn btn-primary" id="btn-restart-same" style="width: 100%; text-align: center;">Repetir o mesmo ciclo</button>
        <button class="btn" id="btn-restart-choose" style="width: 100%; text-align: center;">Começar de outra disciplina</button>
        <button class="btn btn-ghost" id="btn-restart-cancel" data-modal-close style="width: 100%; text-align: center;">Cancelar</button>
      </div>
    `);

    document.getElementById("btn-restart-same").onclick = () => {
      closeModal();
      cc.log = {};
      cc.startDate = toKey(new Date());
      cc.startFromIndex = 0;
      // Restore original days for disciplines that were early-completed or skipped
      cc.disciplines.forEach((d) => {
        if (d.originalDays != null) {
          d.days = d.originalDays;
        }
        delete d.skippedDebt;
      });
      // Reset lei seca start date if active
      if (cc.leiSeca) {
        cc.leiSecaStartDate = cc.startDate;
        cc.leiSecaStartsWithStudy = true;
        cc.leiSecaSegments = [
          { startDate: cc.startDate, startsWithStudy: true },
        ];
      }
      calPageOffset = 0;
      persist();
      renderCiclo();
      toast("Ciclo reiniciado com as mesmas configurações!");
    };

    document.getElementById("btn-restart-choose").onclick = () => {
      closeModal();
      cc.log = {};
      cc.startDate = toKey(new Date());
      // Restore original days for disciplines that were early-completed or skipped
      cc.disciplines.forEach((d) => {
        if (d.originalDays != null) {
          d.days = d.originalDays;
        }
        delete d.skippedDebt;
      });
      // Reset lei seca start date if active
      if (cc.leiSeca) {
        cc.leiSecaStartDate = cc.startDate;
        cc.leiSecaStartsWithStudy = true;
        cc.leiSecaSegments = [
          { startDate: cc.startDate, startsWithStudy: true },
        ];
      }
      cc._showStartPicker = true;
      calPageOffset = 0;
      persist();
      renderCiclo();
    };

    document.getElementById("btn-restart-cancel").onclick = () => {
      closeModal();
    };
  };

  window.__cycleDiscAction = (discIndex, dateKey) => {
    if (discIndex < 0 || discIndex >= cc.disciplines.length) return;
    const disc = cc.disciplines[discIndex];
    const currentShort = getShortName(disc);
    const todayKey = toKey(new Date());
    const existingLog = dateKey ? cc.log[dateKey] : null;
    const isToday = dateKey === todayKey && !existingLog;

    const studyButtonsHTML = isToday
      ? `
      <button class="btn cycle-btn-studied" id="disc-act-studied" style="width:100%;text-align:center">
        <span style="font-size:18px">✓</span> Estudei hoje
      </button>
      <button class="btn cycle-btn-skipped" id="disc-act-skipped" style="width:100%;text-align:center;flex:unset">
        <span style="font-size:18px">✗</span> Não estudei hoje
      </button>
      <button class="btn cycle-btn-free-study" id="disc-act-free" style="width:100%;text-align:center">
        <span style="font-size:18px">📖</span> Dia de Estudo Livre
      </button>
    `
      : "";

    const undoButtonHTML = existingLog
      ? `
      <button class="btn btn-ghost" id="disc-act-undo" style="width:100%;text-align:center;color:var(--red-text)">
        ↩ Desfazer registro deste dia
      </button>
    `
      : "";

    openModal(`
      <div class="modal-title">📋 ${disc.name}</div>
      <div class="modal-sub" style="margin-bottom:16px">Sigla atual: <strong>${currentShort}</strong> · ${disc.days} dia${disc.days !== 1 ? "s" : ""} no ciclo</div>
      <div class="modal-actions" style="display:flex;flex-direction:column;gap:10px">
        ${studyButtonsHTML}
        <button class="btn btn-primary" id="disc-act-add" style="width:100%;text-align:center">
          ➕ Adicionar dias para ${disc.name}
        </button>
        <button class="btn" id="disc-act-remove" style="width:100%;text-align:center">
          ➖ Remover dias de ${disc.name}
        </button>
        <button class="btn" id="disc-act-rename" style="width:100%;text-align:center">
          ✏️ Renomear sigla da disciplina
        </button>
        ${undoButtonHTML}
        <button class="btn btn-ghost" id="disc-act-cancel" data-modal-close style="width:100%;text-align:center">Cancelar</button>
      </div>
    `);

    document.getElementById("disc-act-cancel").onclick = () => closeModal();

    if (existingLog) {
      document.getElementById("disc-act-undo").onclick = () => {
        closeModal();
        delete cc.log[dateKey];
        persist();
        renderCiclo();
        const [y, m, d] = dateKey.split("-");
        const formattedDate = `${d}/${m}/${y}`;
        toast(`Registro do dia ${formattedDate} removido ↩`);
      };
    }

    if (isToday) {
      function showTodayLeiSecaStudyChoice() {
        const discName = disc.name;

        openModal(`
          <div class="modal-title">📜 Modo Lei Seca Ativado</div>
          <div class="modal-sub" style="margin-bottom:20px">
            O modo lei seca está ativado. Escolha o que você estudou nesse dia.
          </div>
          <div class="modal-actions" style="display:flex;flex-direction:column;gap:10px">
            <button class="btn cycle-btn-lei-seca" id="btn-choice-lei-seca" style="width:100%;text-align:center;justify-content:center">
              <span style="font-size:18px">📜</span> Estudei lei seca
            </button>
            <button class="btn cycle-btn-studied" id="btn-choice-disc" style="width:100%;text-align:center;justify-content:center">
              <span style="font-size:18px">✓</span> Estudei ${discName}
            </button>
            <button class="btn cycle-btn-free-study" id="btn-choice-free" style="width:100%;text-align:center;justify-content:center">
              <span style="font-size:18px">📖</span> Dia de Estudo Livre
            </button>
            <button class="btn btn-ghost" id="btn-choice-back" style="width:100%;text-align:center;margin-top:4px">
              ← Voltar
            </button>
          </div>
        `);

        document.getElementById("btn-choice-back").onclick = () => {
          window.__cycleDiscAction(discIndex, dateKey);
        };

        document.getElementById("btn-choice-lei-seca").onclick = () => {
          closeModal();
          cc.log[todayKey] = {
            status: "studied_lei_seca",
            disciplineId: LEI_SECA_DISC_ID,
          };
          addLeiSecaSegment(cc, todayKey, false);
          notifyCycleChange();
          renderCiclo();
          toast("📜 Dia registrado como Lei Seca estudada ✓");
        };

        document.getElementById("btn-choice-disc").onclick = () => {
          closeModal();
          cc.log[todayKey] = {
            status: "studied",
            disciplineId: disc.id,
          };
          addLeiSecaSegment(cc, todayKey, true);
          notifyCycleChange();
          renderCiclo();
          toast(`Dia registrado como ${discName} estudada ✓`);
        };

        document.getElementById("btn-choice-free").onclick = () => {
          closeModal();
          cc.log[todayKey] = {
            status: "studied_free",
            disciplineId: FREE_STUDY_DISC_ID,
          };
          notifyCycleChange();
          renderCiclo();
          toast("📖 Dia de Estudo Livre registrado hoje ✓");
        };
      }

      document.getElementById("disc-act-studied").onclick = () => {
        if (cc.leiSeca) {
          showTodayLeiSecaStudyChoice();
          return;
        }
        closeModal();
        window.__cycleLogDay("studied");
      };
      document.getElementById("disc-act-skipped").onclick = () => {
        closeModal();
        window.__cycleLogDay("skipped");
      };
      document.getElementById("disc-act-free").onclick = () => {
        closeModal();
        cc.log[todayKey] = {
          status: "studied_free",
          disciplineId: FREE_STUDY_DISC_ID,
        };
        notifyCycleChange();
        renderCiclo();
        toast("📖 Dia de Estudo Livre registrado hoje ✓");
      };
    }

    // ── Add days ──
    document.getElementById("disc-act-add").onclick = () => {
      closeModal();
      openModal(`
        <div class="modal-title">➕ Adicionar dias</div>
        <div class="modal-sub" style="margin-bottom:16px">Quantos dias deseja <strong>adicionar</strong> a <strong>${disc.name}</strong>?</div>
        <div class="form-group mb16">
          <input class="form-input" type="number" id="disc-add-input" min="1" value="1" style="text-align:center;font-size:18px;font-weight:700;">
        </div>
        <div class="modal-actions">
          <button class="btn" id="disc-add-cancel" data-modal-close>Cancelar</button>
          <button class="btn btn-primary" id="disc-add-confirm">Adicionar</button>
        </div>
      `);
      const inp = document.getElementById("disc-add-input");
      inp.focus();
      inp.select();
      document.getElementById("disc-add-cancel").onclick = () => closeModal();
      document.getElementById("disc-add-confirm").onclick = () => {
        const val = Math.max(1, parseInt(inp.value) || 1);
        disc.days += val;
        closeModal();
        persist();
        renderCiclo();
        toast(
          `+${val} dia${val > 1 ? "s" : ""} adicionado${val > 1 ? "s" : ""} a ${disc.name}. Total: ${disc.days} dias.`,
        );
      };
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Enter")
          document.getElementById("disc-add-confirm").click();
      });
    };

    // ── Remove days ──
    document.getElementById("disc-act-remove").onclick = () => {
      closeModal();
      // Calculate how many days can be removed (must keep at least 1)
      const st = computeCycleState();
      const daysUsed =
        st && st.currentDiscIndex === discIndex ? st.daysIntoCurrentDisc : 0;
      const maxRemove = disc.days - Math.max(1, daysUsed + 1);

      if (maxRemove <= 0) {
        toast("Não é possível remover mais dias desta disciplina.");
        return;
      }

      openModal(`
        <div class="modal-title">➖ Remover dias</div>
        <div class="modal-sub" style="margin-bottom:16px">Quantos dias deseja <strong>remover</strong> de <strong>${disc.name}</strong>?<br><span class="fs11 text-3">Máximo: ${maxRemove} dia${maxRemove !== 1 ? "s" : ""} (precisa restar ao menos 1 dia)</span></div>
        <div class="form-group mb16">
          <input class="form-input" type="number" id="disc-rem-input" min="1" max="${maxRemove}" value="1" style="text-align:center;font-size:18px;font-weight:700;">
        </div>
        <div class="modal-actions">
          <button class="btn" id="disc-rem-cancel" data-modal-close>Cancelar</button>
          <button class="btn btn-primary" id="disc-rem-confirm">Remover</button>
        </div>
      `);
      const inp = document.getElementById("disc-rem-input");
      inp.focus();
      inp.select();
      document.getElementById("disc-rem-cancel").onclick = () => closeModal();
      document.getElementById("disc-rem-confirm").onclick = () => {
        const val = Math.min(Math.max(1, parseInt(inp.value) || 1), maxRemove);
        disc.days -= val;
        closeModal();
        persist();
        renderCiclo();
        toast(
          `−${val} dia${val > 1 ? "s" : ""} removido${val > 1 ? "s" : ""} de ${disc.name}. Total: ${disc.days} dias.`,
        );
      };
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Enter")
          document.getElementById("disc-rem-confirm").click();
      });
    };

    // ── Rename abbreviation ──
    document.getElementById("disc-act-rename").onclick = () => {
      closeModal();
      openModal(`
        <div class="modal-title">✏️ Renomear sigla</div>
        <div class="modal-sub" style="margin-bottom:16px">Nova sigla para <strong>${disc.name}</strong> (2 a 6 caracteres):</div>
        <div class="form-group mb16">
          <input class="form-input" type="text" id="disc-rename-input" value="${currentShort}" maxlength="6" style="text-align:center;font-size:18px;font-weight:700;text-transform:uppercase;">
        </div>
        <div class="modal-actions">
          <button class="btn" id="disc-rename-cancel" data-modal-close>Cancelar</button>
          <button class="btn btn-primary" id="disc-rename-confirm">Salvar</button>
        </div>
      `);
      const inp = document.getElementById("disc-rename-input");
      inp.focus();
      inp.select();
      document.getElementById("disc-rename-cancel").onclick = () =>
        closeModal();
      document.getElementById("disc-rename-confirm").onclick = () => {
        const cleaned = (inp.value || "").trim().toUpperCase();
        if (cleaned.length < 2 || cleaned.length > 6) {
          toast("A sigla deve conter entre 2 e 6 caracteres.");
          return;
        }
        disc.shortName = cleaned;
        closeModal();
        persist();
        renderCiclo();
        toast(`Sigla de "${disc.name}" alterada para "${cleaned}"!`);
      };
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Enter")
          document.getElementById("disc-rename-confirm").click();
      });
    };
  };

  window.__cycleAdjustDays = (mode) => {
    const st = computeCycleState();
    if (!st || st.finished) return;
    const disc = st.currentDisc;
    const remaining = disc.days - st.daysIntoCurrentDisc;

    if (mode === "minus" && remaining <= 1) return;

    const isPlus = mode === "plus";
    const title = isPlus ? "➕ Aumentar dias" : "➖ Diminuir dias";
    const question = isPlus
      ? `Em quantos dias você deseja <strong>aumentar</strong> o ciclo de <strong>${disc.name}</strong>?`
      : `Em quantos dias você deseja <strong>diminuir</strong> o ciclo de <strong>${disc.name}</strong>?<br><span class="fs11 text-3">Máximo para diminuir: ${remaining - 1} dia${remaining - 1 !== 1 ? "s" : ""} (precisa restar ao menos 1 dia)</span>`;

    openModal(`
      <div class="modal-title">${title}</div>
      <div class="modal-sub" style="margin-bottom:16px">${question}</div>
      <div class="form-group mb16">
        <input class="form-input" type="number" id="cycle-adj-input" min="1" value="1" style="text-align:center;font-size:18px;font-weight:700;">
      </div>
      <div class="modal-actions">
        <button class="btn" id="cycle-adj-cancel" data-modal-close>Cancelar</button>
        <button class="btn btn-primary" id="cycle-adj-confirm">Definir</button>
      </div>
    `);

    const inp = document.getElementById("cycle-adj-input");
    inp.focus();
    inp.select();

    document.getElementById("cycle-adj-cancel").onclick = () => closeModal();
    document.getElementById("cycle-adj-confirm").onclick = () => {
      const val = Math.max(1, parseInt(inp.value) || 1);

      if (isPlus) {
        disc.days += val;
        closeModal();
        persist();
        renderCiclo();
        toast(
          `+${val} dia${val > 1 ? "s" : ""} adicionado${val > 1 ? "s" : ""} a ${disc.name}. Total: ${disc.days} dias.`,
        );
      } else {
        const maxRemove = remaining - 1;
        const toRemove = Math.min(val, maxRemove);
        if (toRemove <= 0) {
          closeModal();
          toast(
            "Não é possível diminuir mais. É preciso restar ao menos 1 dia.",
          );
          return;
        }
        disc.days -= toRemove;
        closeModal();
        persist();
        renderCiclo();
        toast(
          `−${toRemove} dia${toRemove > 1 ? "s" : ""} removido${toRemove > 1 ? "s" : ""} de ${disc.name}. Total: ${disc.days} dias.`,
        );
      }
    };

    // Allow Enter key to confirm
    inp.addEventListener("keydown", (e) => {
      if (e.key === "Enter")
        document.getElementById("cycle-adj-confirm").click();
    });
  };

  window.__cycleEarlyComplete = () => {
    const st = computeCycleState();
    if (!st || st.finished) return;
    const disc = st.currentDisc;
    const remaining = disc.days - st.daysIntoCurrentDisc;

    // Find the next discipline name for context
    const nextOrderPos = (st.currentOrderPos + 1) % st.order.length;
    const nextDiscIndex = st.order[nextOrderPos];
    const nextDisc = cc.disciplines[nextDiscIndex];

    openModal(`
      <div class="modal-title">🔄 Concluir disciplina antecipadamente</div>
      <div class="modal-sub" style="margin-bottom:20px">
        Você está prestes a concluir antecipadamente a disciplina de <strong>${disc.name}</strong>.
        ${remaining > 0 ? `<br><span class="fs11 text-3">Restam ${remaining} dia${remaining !== 1 ? "s" : ""} de estudo que serão removidos do calendário.</span>` : ""}
        <br><br>Tem certeza?
      </div>
      <div class="modal-actions" style="display:flex;flex-direction:column;gap:10px">
        <button class="btn btn-primary" id="btn-complete-studied" style="width:100%;text-align:center">
          ✓ Estudei hoje e quero concluir
        </button>
        <button class="btn cycle-btn-skipped" id="btn-complete-skipped" style="width:100%;text-align:center;flex:unset">
          ✗ Não estudei hoje e quero concluir mesmo assim
        </button>
        <button class="btn btn-ghost" id="btn-complete-cancel" data-modal-close style="width:100%;text-align:center">
          Cancelar
        </button>
      </div>
    `);

    document.getElementById("btn-complete-cancel").onclick = () => closeModal();

    const handleComplete = (status) => {
      closeModal();
      const todayKey = toKey(new Date());

      // Log today with chosen status if not already logged
      if (!cc.log[todayKey]) {
        cc.log[todayKey] = { status, disciplineId: disc.id };
      } else {
        // Update today's log status to match the chosen option
        cc.log[todayKey].status = status;
      }

      // Set the discipline's days to exactly the number of studied days completed
      // (daysIntoCurrentDisc counts studied days only; +1 if today was marked studied)
      // Using 0 for skipped-only completions makes computeCycleState skip the discipline
      const completedSoFar =
        st.daysIntoCurrentDisc + (status === "studied" ? 1 : 0);
      disc.days = completedSoFar;

      notifyCycleChange();
      renderCiclo();
      toast(
        `Disciplina "${disc.name}" concluída antecipadamente! Próxima: ${nextDisc.name} 🚀`,
      );
    };

    document.getElementById("btn-complete-studied").onclick = () =>
      handleComplete("studied");
    document.getElementById("btn-complete-skipped").onclick = () =>
      handleComplete("skipped");
  };

  window.__cycleRotate = () => {
    const st = computeCycleState();
    if (!st || st.finished) return;
    const disc = st.currentDisc;
    const remaining = disc.days - st.daysIntoCurrentDisc;

    // Find next discipline
    const nextOrderPos = (st.currentOrderPos + 1) % st.order.length;
    const nextDiscIndex = st.order[nextOrderPos];
    const nextDisc = cc.disciplines[nextDiscIndex];

    openModal(`
      <div class="modal-title">⏭ Rodar ciclo</div>
      <div class="modal-sub" style="margin-bottom:20px">
        A disciplina <strong>${disc.name}</strong> será encerrada e a disciplina <strong>${nextDisc.name}</strong> assumirá a partir de <strong>hoje</strong>.
        ${remaining > 0 ? `<br><span class="fs11 text-3">${remaining} dia${remaining !== 1 ? "s" : ""} restante${remaining !== 1 ? "s" : ""} de ${disc.name} serão removidos do calendário.</span>` : ""}
        <br><br><span class="fs12 text-2">Diferente de "Concluir disciplina", o dia de hoje já será contabilizado para a próxima disciplina.</span>
      </div>
      <div class="modal-actions">
        <button class="btn" id="btn-rotate-cancel" data-modal-close>Cancelar</button>
        <button class="btn btn-primary" id="btn-rotate-confirm">Confirmar</button>
      </div>
    `);

    document.getElementById("btn-rotate-cancel").onclick = () => closeModal();
    document.getElementById("btn-rotate-confirm").onclick = () => {
      closeModal();
      if (st.daysIntoCurrentDisc === 0) {
        // No days studied — mark as debt (1d placeholder at cycle end)
        disc.days = 0;
        disc.skippedDebt = true;
      } else {
        // Truncate to exactly the studied days so far
        disc.days = st.daysIntoCurrentDisc;
      }
      // Don't log today — it stays open for the NEW discipline
      notifyCycleChange();
      renderCiclo();
      toast(`Ciclo rodado! ${nextDisc.name} começa hoje ⏭`);
    };
  };

  // ── Lei Seca activation/deactivation ──
  window.__cycleActivateLeiSeca = () => {
    const st = computeCycleState();
    if (!st || st.finished) return;
    const discName = st.currentDisc.name;
    const todayKey = toKey(new Date());
    const todayLog = cc.log[todayKey];
    const isTodaySkipped = todayLog && todayLog.status === "skipped";

    if (isTodaySkipped) {
      let nextDay = addDays(fromKey(todayKey), 1);
      if (!cc.includeSundays && isSunday(nextDay)) {
        nextDay = addDays(nextDay, 1);
      }
      const nextKey = toKey(nextDay);
      const [ny, nm, nd] = nextKey.split("-");
      const nextFormattedDate = `${nd}/${nm}/${ny}`;

      openModal(`
        <div class="modal-title">📜 Ativar Modo Lei Seca</div>
        <div class="modal-sub" style="margin-bottom:20px">
          O dia de hoje já está registrado como <strong>não estudado</strong>.
          <br><br>Como deseja ativar o Modo Lei Seca?
        </div>
        <div class="modal-actions" style="display:flex;flex-direction:column;gap:10px">
          <button class="btn btn-primary" id="btn-ls-next-study" style="width:100%;text-align:center;justify-content:center">
            📖 Ativar a partir de ${discName}
          </button>
          <button class="btn cycle-btn-lei-seca" id="btn-ls-next-leiseca" style="width:100%;text-align:center;justify-content:center">
            📜 Ativar a partir de Lei Seca
          </button>
          <button class="btn" id="btn-ls-today-study" style="width:100%;text-align:center;justify-content:center;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.15)">
            🔄 Desfazer registro e estudar ${discName} hoje
          </button>
          <button class="btn" id="btn-ls-today-leiseca" style="width:100%;text-align:center;justify-content:center;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.15)">
            🔄 Desfazer registro e estudar Lei Seca hoje
          </button>
          <button class="btn btn-ghost" id="btn-ls-cancel" data-modal-close style="width:100%;text-align:center;margin-top:4px">
            Cancelar
          </button>
        </div>
      `);

      document.getElementById("btn-ls-cancel").onclick = () => closeModal();

      // Botão Novo 1: Ativar a partir da disciplina no dia seguinte
      document.getElementById("btn-ls-next-study").onclick = () => {
        closeModal();
        cc.leiSeca = true;
        cc.leiSecaStartDate = nextKey;
        cc.leiSecaStartsWithStudy = true;
        cc.leiSecaSegments = [{ startDate: nextKey, startsWithStudy: true }];
        persist();
        renderCiclo();
        toast(
          `📜 Modo Lei Seca ativado a partir de ${nextFormattedDate} (${discName})!`,
        );
      };

      // Botão Novo 2: Ativar a partir de Lei Seca no dia seguinte
      document.getElementById("btn-ls-next-leiseca").onclick = () => {
        closeModal();
        cc.leiSeca = true;
        cc.leiSecaStartDate = nextKey;
        cc.leiSecaStartsWithStudy = false;
        cc.leiSecaSegments = [{ startDate: nextKey, startsWithStudy: false }];
        persist();
        renderCiclo();
        toast(
          `📜 Modo Lei Seca ativado a partir de ${nextFormattedDate} (Lei Seca)!`,
        );
      };

      // Botão 3: Hoje é dia de estudo da disciplina (com confirmação para desfazer registro)
      document.getElementById("btn-ls-today-study").onclick = () => {
        openModal(`
          <div class="modal-title">📖 Ativar Lei Seca Hoje</div>
          <div class="modal-sub" style="margin-bottom:20px">
            <div class="cycle-lei-seca-today" style="background:rgba(239,68,68,0.1);border-color:rgba(239,68,68,0.3);color:var(--red-text);text-align:left">
              Você já registrou o dia de hoje como não estudado.<br><br>
              Deseja desfazer esse registro e prosseguir com o registro de estudo de <strong>${discName}</strong> no dia de hoje?
            </div>
          </div>
          <div class="modal-actions" style="display:flex;gap:10px">
            <button class="btn btn-ghost" id="btn-undo-study-cancel" style="flex:1">← Voltar</button>
            <button class="btn btn-primary" id="btn-undo-study-confirm" style="flex:1">Confirmar</button>
          </div>
        `);

        document.getElementById("btn-undo-study-cancel").onclick = () =>
          window.__cycleActivateLeiSeca();
        document.getElementById("btn-undo-study-confirm").onclick = () => {
          closeModal();
          delete cc.log[todayKey];
          cc.leiSeca = true;
          cc.leiSecaStartDate = todayKey;
          cc.leiSecaStartsWithStudy = true;
          cc.leiSecaSegments = [{ startDate: todayKey, startsWithStudy: true }];
          persist();
          renderCiclo();
          toast(
            `📜 Modo Lei Seca ativado! Registro anterior desfeito. Hoje é dia de ${discName}.`,
          );
        };
      };

      // Botão 4: Hoje é dia de estudo de Lei Seca (com confirmação para desfazer registro)
      document.getElementById("btn-ls-today-leiseca").onclick = () => {
        openModal(`
          <div class="modal-title">📜 Ativar Lei Seca Hoje</div>
          <div class="modal-sub" style="margin-bottom:20px">
            <div class="cycle-lei-seca-today" style="background:rgba(239,68,68,0.1);border-color:rgba(239,68,68,0.3);color:var(--red-text);text-align:left">
              Você já registrou o dia de hoje como não estudado.<br><br>
              Deseja desfazer esse registro e prosseguir com o registro de estudo de <strong>Lei Seca</strong> no dia de hoje?
            </div>
          </div>
          <div class="modal-actions" style="display:flex;gap:10px">
            <button class="btn btn-ghost" id="btn-undo-ls-cancel" style="flex:1">← Voltar</button>
            <button class="btn cycle-btn-lei-seca" id="btn-undo-ls-confirm" style="flex:1">Confirmar</button>
          </div>
        `);

        document.getElementById("btn-undo-ls-cancel").onclick = () =>
          window.__cycleActivateLeiSeca();
        document.getElementById("btn-undo-ls-confirm").onclick = () => {
          closeModal();
          delete cc.log[todayKey];
          cc.leiSeca = true;
          cc.leiSecaStartDate = todayKey;
          cc.leiSecaStartsWithStudy = false;
          cc.leiSecaSegments = [
            { startDate: todayKey, startsWithStudy: false },
          ];
          persist();
          renderCiclo();
          toast(
            "📜 Modo Lei Seca ativado! Registro anterior desfeito. Hoje é dia de Lei Seca.",
          );
        };
      };
    } else {
      openModal(`
        <div class="modal-title">📜 Ativar Modo Lei Seca</div>
        <div class="modal-sub" style="margin-bottom:20px">
          O calendário será reorganizado para alternar dias de estudo da disciplina com dias de Lei Seca, <strong>a partir de hoje</strong>.
          <br><br>Como deseja classificar o dia de hoje?
        </div>
        <div class="modal-actions" style="display:flex;flex-direction:column;gap:10px">
          <button class="btn btn-primary" id="btn-ls-study" style="width:100%;text-align:center;justify-content:center">
            📖 Hoje é dia de estudo de ${discName}
          </button>
          <button class="btn cycle-btn-lei-seca" id="btn-ls-leiseca" style="width:100%;text-align:center;justify-content:center">
            📜 Hoje é dia de estudo de Lei Seca
          </button>
          <button class="btn btn-ghost" id="btn-ls-cancel" data-modal-close style="width:100%;text-align:center">
            Cancelar
          </button>
        </div>
      `);

      document.getElementById("btn-ls-cancel").onclick = () => closeModal();

      document.getElementById("btn-ls-study").onclick = () => {
        closeModal();
        cc.leiSeca = true;
        cc.leiSecaStartDate = todayKey;
        cc.leiSecaStartsWithStudy = true;
        cc.leiSecaSegments = [{ startDate: todayKey, startsWithStudy: true }];
        persist();
        renderCiclo();
        toast("📜 Modo Lei Seca ativado! Hoje é dia de disciplina.");
      };

      document.getElementById("btn-ls-leiseca").onclick = () => {
        closeModal();
        cc.leiSeca = true;
        cc.leiSecaStartDate = todayKey;
        cc.leiSecaStartsWithStudy = false;
        cc.leiSecaSegments = [{ startDate: todayKey, startsWithStudy: false }];
        persist();
        renderCiclo();
        toast("📜 Modo Lei Seca ativado! Hoje é dia de Lei Seca.");
      };
    }
  };

  // ── Lei Seca modal options (Full vs Remaining days cancellation) ──
  function showDeactivateLeiSecaModal() {
    openModal(`
      <div class="modal-title">📜 Cancelar Modo Lei Seca</div>
      <div class="modal-sub" style="margin-bottom:20px">
        Escolha como deseja cancelar o Modo Lei Seca no seu ciclo:
      </div>

      <div class="modal-actions" style="display:flex;flex-direction:column;gap:12px">
        <button class="btn" id="btn-ls-opt-remaining" style="width:100%;text-align:center;padding:12px;background:rgba(245,158,11,0.08);border:1px solid rgba(245,158,11,0.3);color:#FCD34D;font-weight:600">
          📅 Cancelar dias restantes de Lei Seca
        </button>

        <button class="btn" id="btn-ls-opt-full" style="width:100%;text-align:center;padding:12px;background:rgba(239,68,68,0.08);border:1px solid rgba(239,68,68,0.3);color:var(--red-text);font-weight:600">
          🗑️ Cancelar modo Lei Seca por completo
        </button>

        <button class="btn btn-ghost" id="btn-ls-opt-close" data-modal-close style="width:100%;text-align:center;margin-top:4px">
          Cancelar
        </button>
      </div>
    `);

    document.getElementById("btn-ls-opt-close").onclick = () => closeModal();

    // Option 1: Cancel remaining days (keep past studied)
    document.getElementById("btn-ls-opt-remaining").onclick = () => {
      openModal(`
        <div class="modal-title">📅 Confirmar: Dias Restantes</div>
        <div class="modal-sub" style="margin-bottom:20px">
          <div class="cycle-lei-seca-today" style="background:rgba(245,158,11,0.1);border-color:rgba(245,158,11,0.3);color:#FCD34D;text-align:left">
            <strong>ℹ️ Aviso:</strong> O Modo Lei Seca será encerrado.<br><br>
            • Células já estudadas até agora: <strong>Mantidas no histórico</strong><br>
            • Dia atual (se for Lei Seca) e futuros: <strong>Convertidos para disciplinas</strong>
          </div>
        </div>
        <div class="modal-actions" style="display:flex;gap:10px">
          <button class="btn btn-ghost" id="btn-rem-cancel" style="flex:1">← Voltar</button>
          <button class="btn cycle-btn-lei-seca" id="btn-rem-confirm" style="flex:1">Confirmar</button>
        </div>
      `);

      document.getElementById("btn-rem-cancel").onclick = () =>
        showDeactivateLeiSecaModal();
      document.getElementById("btn-rem-confirm").onclick = () => {
        closeModal();
        const todayKey = toKey(new Date());
        cc.leiSeca = false;
        cc.leiSecaStartDate = null;
        cc.leiSecaStartsWithStudy = true;
        cc.leiSecaSegments = [];
        // Remove today's log if it was an unstudied or skipped lei seca log
        if (
          cc.log[todayKey] &&
          cc.log[todayKey].disciplineId === LEI_SECA_DISC_ID &&
          cc.log[todayKey].status !== "studied_lei_seca"
        ) {
          delete cc.log[todayKey];
        }
        persist();
        renderCiclo();
        toast(
          "Modo Lei Seca desativado. Células restantes removidas, histórico mantido 📅",
        );
      };
    };

    // Option 2: Cancel mode completely (wipe all, including past studied)
    document.getElementById("btn-ls-opt-full").onclick = () => {
      openModal(`
        <div class="modal-title">🗑️ Confirmar: Cancelamento Completo</div>
        <div class="modal-sub" style="margin-bottom:20px">
          <div class="cycle-lei-seca-today" style="background:rgba(239,68,68,0.1);border-color:rgba(239,68,68,0.3);color:var(--red-text);text-align:left">
            <strong>⚠️ Atenção:</strong> Esta ação apagará <strong>TODAS</strong> as células e registros de Lei Seca do seu calendário, inclusive os dias que você já estudou no passado.<br><br>
            O calendário retornará 100% ao fluxo normal de disciplinas.
          </div>
        </div>
        <div class="modal-actions" style="display:flex;gap:10px">
          <button class="btn btn-ghost" id="btn-full-cancel" style="flex:1">← Voltar</button>
          <button class="btn btn-primary" id="btn-full-confirm" style="flex:1;background:var(--red-text);border-color:var(--red-text)">Sim, cancelar tudo</button>
        </div>
      `);

      document.getElementById("btn-full-cancel").onclick = () =>
        showDeactivateLeiSecaModal();
      document.getElementById("btn-full-confirm").onclick = () => {
        closeModal();
        cc.leiSeca = false;
        cc.leiSecaStartDate = null;
        cc.leiSecaStartsWithStudy = true;
        cc.leiSecaSegments = [];
        // Wipe all Lei Seca logs from history
        Object.keys(cc.log).forEach((key) => {
          if (
            cc.log[key].disciplineId === LEI_SECA_DISC_ID ||
            cc.log[key].status === "studied_lei_seca"
          ) {
            delete cc.log[key];
          }
        });
        persist();
        renderCiclo();
        toast(
          "Modo Lei Seca cancelado por completo. Todas as células removidas 🗑️",
        );
      };
    };
  }

  window.__cycleDeactivateLeiSeca = () => {
    showDeactivateLeiSecaModal();
  };

  // ── Lei Seca day action (click on a lei seca day in calendar) ──
  window.__cycleLeiSecaAction = (dateKey) => {
    const [y, m, d] = dateKey.split("-");
    const formattedDate = `${d}/${m}/${y}`;
    const existingLog = cc.log[dateKey];
    const todayKey = toKey(new Date());

    // Determine the current discipline name for context
    const st = computeCycleState();
    const discName = st ? st.currentDisc.name : "disciplina";

    if (existingLog) {
      // Already logged lei seca day — show status + undo
      const statusText =
        existingLog.status === "studied_lei_seca"
          ? "📜 Lei Seca estudada neste dia"
          : "✗ Lei Seca não estudada neste dia";

      openModal(`
        <div class="modal-title">📜 Lei Seca — ${formattedDate}</div>
        <div class="modal-sub" style="margin-bottom:20px">
          <span class="pill pill-lei-seca">${statusText}</span>
        </div>
        <div class="modal-actions" style="display:flex;flex-direction:column;gap:10px">
          <button class="btn btn-ghost" id="btn-ls-day-undo" style="width:100%;text-align:center;color:var(--red-text)">
            ↩ Desfazer registro deste dia
          </button>
          <button class="btn btn-ghost" id="btn-ls-day-cancel" data-modal-close style="width:100%;text-align:center">
            Fechar
          </button>
        </div>
      `);

      document.getElementById("btn-ls-day-cancel").onclick = () => closeModal();
      document.getElementById("btn-ls-day-undo").onclick = () => {
        closeModal();
        delete cc.log[dateKey];
        persist();
        renderCiclo();
        toast(`Registro do dia ${formattedDate} removido ↩`);
      };
    } else {
      // Unlogged lei seca day — show study / skip / single-day cancel / cancel mode options
      openModal(`
        <div class="modal-title">📜 Lei Seca — ${formattedDate}</div>
        <div class="modal-sub" style="margin-bottom:20px">
          O que deseja fazer com este dia de Lei Seca?
        </div>
        <div class="modal-actions" style="display:flex;flex-direction:column;gap:10px">
          <button class="btn cycle-btn-lei-seca" id="btn-ls-day-studied" style="width:100%;text-align:center">
            📜 Estudei Lei Seca neste dia
          </button>
          <button class="btn cycle-btn-skipped" id="btn-ls-day-skipped" style="width:100%;text-align:center;flex:unset">
            ✗ Não estudei Lei Seca neste dia
          </button>
          <button class="btn cycle-btn-free-study" id="btn-ls-day-free" style="width:100%;text-align:center">
            <span style="font-size:18px">📖</span> Dia de Estudo Livre
          </button>
          <button class="btn" id="btn-ls-day-skip-ls" style="width:100%;text-align:center;background:rgba(139,92,246,0.1);border-color:rgba(139,92,246,0.3);color:#C4B5FD">
            ⏭ Converter apenas este dia em disciplina
          </button>
          <button class="btn" id="btn-ls-day-deact-mode" style="width:100%;text-align:center;background:rgba(239,68,68,0.08);border-color:rgba(239,68,68,0.25);color:var(--red-text)">
            ❌ Cancelar Modo Lei Seca...
          </button>
          <button class="btn btn-ghost" id="btn-ls-day-close" data-modal-close style="width:100%;text-align:center">
            Fechar
          </button>
        </div>
      `);

      document.getElementById("btn-ls-day-close").onclick = () => closeModal();

      document.getElementById("btn-ls-day-studied").onclick = () => {
        closeModal();
        cc.log[dateKey] = {
          status: "studied_lei_seca",
          disciplineId: LEI_SECA_DISC_ID,
        };
        persist();
        renderCiclo();
        toast(`📜 Lei Seca registrada em ${formattedDate} ✓`);
      };

      document.getElementById("btn-ls-day-free").onclick = () => {
        closeModal();
        cc.log[dateKey] = {
          status: "studied_free",
          disciplineId: FREE_STUDY_DISC_ID,
        };
        persist();
        renderCiclo();
        toast(`📖 Dia de Estudo Livre registrado em ${formattedDate} ✓`);
      };

      function showSkipLeiSecaOptions(dk, fDate) {
        openModal(`
          <div class="modal-title">📜 Lei Seca — ${fDate}</div>
          <div class="modal-sub" style="margin-bottom:20px">
            Como deseja registrar este dia de Lei Seca?
          </div>
          <div class="modal-actions" style="display:flex;flex-direction:column;gap:10px">
            <button class="btn cycle-btn-skipped" id="btn-ls-opt-keep" style="width:100%;text-align:center;justify-content:center">
              ✗ Registrar dia e não jogar pro dia seguinte
            </button>
            <button class="btn" id="btn-ls-opt-postpone" style="width:100%;text-align:center;justify-content:center;background:rgba(245,158,11,0.08);border:1px solid rgba(245,158,11,0.3);color:#FCD34D;font-weight:600">
              📜➡️ Registrar como não estudado e jogar pro dia seguinte
            </button>
            <button class="btn btn-ghost" id="btn-ls-opt-back" style="width:100%;text-align:center;margin-top:4px">
              ← Voltar
            </button>
          </div>
        `);

        document.getElementById("btn-ls-opt-back").onclick = () => {
          window.__cycleLeiSecaAction(dk);
        };

        // Opção 1: Submodal de confirmação (Registrar e não jogar pro dia seguinte)
        document.getElementById("btn-ls-opt-keep").onclick = () => {
          openModal(`
            <div class="modal-title">✗ Não Estudado (Sem Alterar Ciclo)</div>
            <div class="modal-sub" style="margin-bottom:20px">
              <div class="cycle-lei-seca-today" style="background:rgba(239,68,68,0.1);border-color:rgba(239,68,68,0.3);color:var(--red-text);text-align:left">
                <strong>ℹ️ Resumo:</strong><br><br>
                • Dia <strong>${fDate}</strong>: Registrado como <strong>Lei Seca não estudada (✗ LS)</strong>.<br>
                • Dia seguinte: Continua sendo a <strong>disciplina programada</strong> do ciclo.
              </div>
            </div>
            <div class="modal-actions" style="display:flex;gap:10px">
              <button class="btn btn-ghost" id="btn-keep-back" style="flex:1">← Voltar</button>
              <button class="btn btn-primary" id="btn-keep-confirm" style="flex:1;background:var(--red-text);border-color:var(--red-text)">Confirmar</button>
            </div>
          `);

          document.getElementById("btn-keep-back").onclick = () => {
            showSkipLeiSecaOptions(dk, fDate);
          };

          document.getElementById("btn-keep-confirm").onclick = () => {
            closeModal();
            cc.log[dk] = { status: "skipped", disciplineId: LEI_SECA_DISC_ID };
            persist();
            renderCiclo();
            toast(`Dia ${fDate} registrado como Lei Seca não estudada ✗`);
          };
        };

        // Opção 2: Submodal de confirmação (Registrar e jogar Lei Seca pro dia seguinte)
        document.getElementById("btn-ls-opt-postpone").onclick = () => {
          let nextDay = addDays(fromKey(dk), 1);
          if (!cc.includeSundays && isSunday(nextDay)) {
            nextDay = addDays(nextDay, 1);
          }
          const nextKey = toKey(nextDay);
          const [ny, nm, nd] = nextKey.split("-");
          const nextFormattedDate = `${nd}/${nm}/${ny}`;

          openModal(`
            <div class="modal-title">📜➡️ Mover Lei Seca pro Dia Seguinte</div>
            <div class="modal-sub" style="margin-bottom:20px">
              <div class="cycle-lei-seca-today" style="background:rgba(245,158,11,0.1);border-color:rgba(245,158,11,0.3);color:#FCD34D;text-align:left">
                <strong>ℹ️ Resumo:</strong><br><br>
                • Dia <strong>${fDate}</strong>: Registrado como <strong>não estudado (✗)</strong>.<br>
                • Dia <strong>${nextFormattedDate}</strong>: Receberá a <strong>Lei Seca (📜 LS)</strong>.<br>
                • O calendário será reorganizado para alternar a partir desta data.
              </div>
            </div>
            <div class="modal-actions" style="display:flex;gap:10px">
              <button class="btn btn-ghost" id="btn-postpone-back" style="flex:1">← Voltar</button>
              <button class="btn cycle-btn-lei-seca" id="btn-postpone-confirm" style="flex:1">Confirmar</button>
            </div>
          `);

          document.getElementById("btn-postpone-back").onclick = () => {
            showSkipLeiSecaOptions(dk, fDate);
          };

          document.getElementById("btn-postpone-confirm").onclick = () => {
            closeModal();
            // Ao jogar a Lei Seca pro dia seguinte, o dia atual dk fica registrado com o ✗ discreto comum
            cc.log[dk] = { status: "skipped", disciplineId: null };
            addLeiSecaSegment(cc, nextKey, false);
            persist();
            renderCiclo();
            toast(
              `Dia ${fDate} não estudado. Lei Seca movida para ${nextFormattedDate} 📜➡️`,
            );
          };
        };
      }

      document.getElementById("btn-ls-day-skipped").onclick = () => {
        showSkipLeiSecaOptions(dateKey, formattedDate);
      };

      document.getElementById("btn-ls-day-skip-ls").onclick = () => {
        closeModal();
        addLeiSecaSegment(cc, dateKey, true);
        persist();
        renderCiclo();
        toast(
          `Dia ${formattedDate} convertido para ${discName}. Calendário reorganizado ⏭`,
        );
      };

      document.getElementById("btn-ls-day-deact-mode").onclick = () => {
        showDeactivateLeiSecaModal();
      };
    }
  };

  // ── Free Study day action (click on a free study day in calendar) ──
  window.__cycleFreeStudyAction = (dateKey) => {
    const [y, m, d] = dateKey.split("-");
    const formattedDate = `${d}/${m}/${y}`;

    openModal(`
      <div class="modal-title">📖 Estudo Livre — ${formattedDate}</div>
      <div class="modal-sub" style="margin-bottom:20px">
        <div class="cycle-lei-seca-today" style="background:rgba(56,189,248,0.08);border:1px solid rgba(56,189,248,0.3);color:#38bdf8;text-align:left">
          <strong>ℹ️ Estudo Livre registrado:</strong><br><br>
          Você estudou conteúdo livre neste dia (fora da grade do ciclo). O andamento das disciplinas e da Lei Seca foi mantido intacto.
        </div>
      </div>
      <div class="modal-actions" style="display:flex;flex-direction:column;gap:10px">
        <button class="btn btn-ghost" id="btn-free-day-undo" style="width:100%;text-align:center;color:var(--red-text)">
          ↩ Desfazer registro deste dia
        </button>
        <button class="btn btn-ghost" id="btn-free-day-cancel" data-modal-close style="width:100%;text-align:center">
          Fechar
        </button>
      </div>
    `);

    document.getElementById("btn-free-day-cancel").onclick = () => closeModal();
    document.getElementById("btn-free-day-undo").onclick = () => {
      closeModal();
      delete cc.log[dateKey];
      notifyCycleChange();
      renderCiclo();
      toast(`Registro de Estudo Livre de ${formattedDate} removido ↩`);
    };
  };
}

// ═══ CALENDAR BUILDER (Paginated — month view) ═══
function buildCalendar(cc, state) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const startDate = cc.startDate ? fromKey(cc.startDate) : null;
  let earliestLogDate = null;
  const logKeys = Object.keys(cc.log || {});
  if (logKeys.length > 0) {
    logKeys.sort();
    earliestLogDate = fromKey(logKeys[0]);
  }
  const effectiveStartDate =
    startDate && earliestLogDate
      ? earliestLogDate < startDate
        ? earliestLogDate
        : startDate
      : startDate || earliestLogDate;

  // Compute the viewed month based on calPageOffset (month offset from today's month)
  const viewDate = new Date(
    today.getFullYear(),
    today.getMonth() + calPageOffset,
    1,
  );
  const viewMonth = viewDate.getMonth();
  const viewYear = viewDate.getFullYear();

  // First and last day of the viewed month
  const firstOfMonth = new Date(viewYear, viewMonth, 1);
  const lastOfMonth = new Date(viewYear, viewMonth + 1, 0);

  // Grid starts on Monday of the week containing the 1st
  const firstDow = firstOfMonth.getDay();
  const gridStart = addDays(firstOfMonth, -(firstDow === 0 ? 6 : firstDow - 1));

  // Grid ends on Sunday of the week containing the last day
  const lastDow = lastOfMonth.getDay();
  const gridEnd =
    lastDow === 0 ? lastOfMonth : addDays(lastOfMonth, 7 - lastDow);

  // Calculate total cells (always multiple of 7 → 5 or 6 rows)
  const totalCells =
    Math.round((gridEnd - gridStart) / (1000 * 60 * 60 * 24)) + 1;

  // Project the full cycle and build lookup map
  const projection = projectCycleDays(cc);
  const projMap = new Map();
  for (const p of projection) projMap.set(p.date, p);

  const dayNames = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
  const headerHTML = dayNames
    .map((d) => `<div class="cycle-cal-header">${d}</div>`)
    .join("");

  const monthNames = [
    "JAN",
    "FEV",
    "MAR",
    "ABR",
    "MAI",
    "JUN",
    "JUL",
    "AGO",
    "SET",
    "OUT",
    "NOV",
    "DEZ",
  ];
  const monthNamesFull = [
    "Janeiro",
    "Fevereiro",
    "Março",
    "Abril",
    "Maio",
    "Junho",
    "Julho",
    "Agosto",
    "Setembro",
    "Outubro",
    "Novembro",
    "Dezembro",
  ];

  const navLabel = `${monthNamesFull[viewMonth]} ${viewYear}`;
  const isHomePage = calPageOffset === 0;

  let cellsHTML = "";
  for (let i = 0; i < totalCells; i++) {
    const d = addDays(gridStart, i);
    const key = toKey(d);
    const isToday = key === toKey(today);
    const isSun = isSunday(d);
    const logEntry = cc.log[key];
    const projEntry = projMap.get(key);
    const monthLabel = monthNames[d.getMonth()];
    const isInViewMonth =
      d.getMonth() === viewMonth && d.getFullYear() === viewYear;

    let cls = "cycle-day";
    if (!isInViewMonth) cls += " cycle-day-other-month";
    if (isToday) cls += " cycle-day-today";

    if (logEntry) {
      const logDiscId = logEntry.disciplineId;
      const isLeiSecaLog = logDiscId === LEI_SECA_DISC_ID;
      const isFreeStudyLog =
        logDiscId === FREE_STUDY_DISC_ID ||
        logEntry.status === "studied_free";
      const logDiscIdx = isLeiSecaLog || isFreeStudyLog
        ? -1
        : cc.disciplines.findIndex((dd) => dd.id === logDiscId);
      const logPalette =
        logDiscIdx >= 0
          ? CHART_PALETTE[logDiscIdx % CHART_PALETTE.length]
          : null;
      const logShort =
        logDiscIdx >= 0 ? getShortName(cc.disciplines[logDiscIdx]) : "";

      if (isFreeStudyLog) {
        cellsHTML += `<div class="${cls} cycle-day-free-study cycle-day-clickable" title="Estudo Livre — ${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()} (clique para gerenciar)" onclick="window.__cycleFreeStudyAction('${key}')">
          <span class="cycle-day-month">${monthLabel}</span>
          <span class="cycle-day-num">${d.getDate()}</span>
          <span class="cycle-day-disc">✓ Livre</span>
        </div>`;
      } else if (isLeiSecaLog) {
        // Lei Seca log entry — clickable
        if (logEntry.status === "studied_lei_seca") {
          cellsHTML += `<div class="${cls} cycle-day-lei-seca cycle-day-lei-seca-studied cycle-day-clickable" title="Lei Seca — estudada (clique para gerenciar)" onclick="window.__cycleLeiSecaAction('${key}')">
            <span class="cycle-day-month">${monthLabel}</span>
            <span class="cycle-day-num">${d.getDate()}</span>
            <span class="cycle-day-disc">✓ LS</span>
          </div>`;
        } else {
          cellsHTML += `<div class="${cls} cycle-day-lei-seca cycle-day-lei-seca-skipped cycle-day-clickable" title="Lei Seca — não estudada (clique para gerenciar)" onclick="window.__cycleLeiSecaAction('${key}')">
            <span class="cycle-day-month">${monthLabel}</span>
            <span class="cycle-day-num">${d.getDate()}</span>
            <span class="cycle-day-disc">✗ LS</span>
          </div>`;
        }
      } else if (logEntry.status === "studied") {
        cellsHTML += `<div class="${cls} cycle-day-studied cycle-day-clickable" title="${logDiscIdx >= 0 ? cc.disciplines[logDiscIdx].name : ""} — estudada (clique para gerenciar)" onclick="window.__cycleDiscAction(${logDiscIdx}, '${key}')">
          <span class="cycle-day-month">${monthLabel}</span>
          <span class="cycle-day-num">${d.getDate()}</span>
          <span class="cycle-day-disc">✓ ${logShort}</span>
        </div>`;
      } else {
        cls += " cycle-day-skipped cycle-day-clickable";
        cellsHTML += `<div class="${cls}" title="Não estudado (clique para gerenciar)" onclick="window.__cyclePromptLogDate('${key}')">
          <span class="cycle-day-month">${monthLabel}</span>
          <span class="cycle-day-num">${d.getDate()}</span>
          <span class="cycle-day-disc">✗</span>
        </div>`;
      }
    } else if (projEntry && projEntry.debt) {
      const palette = CHART_PALETTE[projEntry.discIndex % CHART_PALETTE.length];
      const short = getShortName(projEntry.disc);
      cellsHTML += `<div class="${cls} cycle-day-projected cycle-day-debt" style="background:${palette.bg};color:${palette.text}" title="${projEntry.disc.name} — disciplina pulada no ciclo, ainda não foi estudada nenhum dia">
        <span class="cycle-day-month">${monthLabel}</span>
        <span class="cycle-day-num">${d.getDate()}</span>
        <span class="cycle-day-disc" style="color:${palette.text}">⚠️ ${short}</span>
      </div>`;
    } else if (projEntry && projEntry.leiSeca) {
      // Projected lei seca day — clickable
      cellsHTML += `<div class="${cls} cycle-day-lei-seca cycle-day-lei-seca-projected cycle-day-clickable" title="Lei Seca — clique para gerenciar" onclick="window.__cycleLeiSecaAction('${key}')">
        <span class="cycle-day-month">${monthLabel}</span>
        <span class="cycle-day-num">${d.getDate()}</span>
        <span class="cycle-day-disc">📜 LS</span>
      </div>`;
    } else if (projEntry) {
      const palette = CHART_PALETTE[projEntry.discIndex % CHART_PALETTE.length];
      const short = getShortName(projEntry.disc);
      cellsHTML += `<div class="${cls} cycle-day-projected cycle-day-clickable" style="background:${palette.bg};border-color:${palette.border};color:${palette.text}" title="${projEntry.disc.name} — clique para gerenciar" onclick="window.__cycleDiscAction(${projEntry.discIndex}, '${key}')">
        <span class="cycle-day-month">${monthLabel}</span>
        <span class="cycle-day-num">${d.getDate()}</span>
        <span class="cycle-day-disc" style="color:${palette.text}">${short}</span>
      </div>`;
    } else if (isSun && !cc.includeSundays) {
      cls += " cycle-day-sunday";
      cellsHTML += `<div class="${cls}" title="">
        <span class="cycle-day-month">${monthLabel}</span>
        <span class="cycle-day-num">${d.getDate()}</span>
        <span class="cycle-day-disc">Red.</span>
      </div>`;
    } else if (
      (!isInViewMonth && d > today) ||
      (effectiveStartDate &&
        d < effectiveStartDate &&
        viewDate <
          new Date(
            effectiveStartDate.getFullYear(),
            effectiveStartDate.getMonth(),
            1,
          ))
    ) {
      cls += " cycle-day-outside";
      cellsHTML += `<div class="${cls}">
        <span class="cycle-day-month">${monthLabel}</span>
        <span class="cycle-day-num">${d.getDate()}</span>
      </div>`;
    } else {
      cls += " cycle-day-clickable";
      cellsHTML += `<div class="${cls}" title="Clique para registrar este dia" onclick="window.__cyclePromptLogDate('${key}')">
        <span class="cycle-day-month">${monthLabel}</span>
        <span class="cycle-day-num">${d.getDate()}</span>
      </div>`;
    }
  }

  // Navigation bar (top)
  const navHTML = `
    <div class="cycle-cal-nav">
      <button class="cycle-cal-nav-btn" onclick="window.__calPage('start')" title="Ir para o mês de início do ciclo">«</button>
      <button class="cycle-cal-nav-btn" onclick="window.__calPage('prev')" title="Mês anterior">‹</button>
      <div class="cycle-cal-nav-label">
        <span>${navLabel}</span>
        ${!isHomePage ? `<button class="cycle-cal-reset-btn" onclick="window.__calPage('home')" title="Voltar para o mês atual">↺</button>` : ""}
      </div>
      <button class="cycle-cal-nav-btn" onclick="window.__calPage('next')" title="Próximo mês">›</button>
      <button class="cycle-cal-nav-btn" onclick="window.__calPage('end')" title="Ir para o mês de término do ciclo">»</button>
    </div>`;

  // Navigation bar (bottom — same controls)
  const bottomNavHTML = `
    <div class="cycle-cal-nav cycle-cal-nav-bottom">
      <button class="cycle-cal-nav-btn" onclick="window.__calPage('start')" title="Ir para o mês de início do ciclo">«</button>
      <button class="cycle-cal-nav-btn" onclick="window.__calPage('prev')" title="Mês anterior">‹</button>
      <div class="cycle-cal-nav-label">
        ${!isHomePage ? `<button class="cycle-cal-today-btn" onclick="window.__calPage('home')" title="Voltar para o mês atual">Voltar para Mês Atual</button>` : ""}
      </div>
      <button class="cycle-cal-nav-btn" onclick="window.__calPage('next')" title="Próximo mês">›</button>
      <button class="cycle-cal-nav-btn" onclick="window.__calPage('end')" title="Ir para o mês de término do ciclo">»</button>
    </div>`;

  return `${navHTML}<div class="cycle-calendar">${headerHTML}${cellsHTML}</div>${bottomNavHTML}`;
}

// Calendar page navigation handler
window.__calPage = (action) => {
  const cc = S.customCycle;
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  switch (action) {
    case "prev":
      calPageOffset--;
      break;
    case "next":
      calPageOffset++;
      break;
    case "home":
      calPageOffset = 0;
      break;
    case "start": {
      // Jump to the month the cycle started
      const startKey = cc.startDate || Object.keys(cc.log || {}).sort()[0];
      if (startKey) {
        const sd = fromKey(startKey);
        calPageOffset =
          (sd.getFullYear() - today.getFullYear()) * 12 +
          (sd.getMonth() - today.getMonth());
      }
      break;
    }
    case "end": {
      // Jump to the month the cycle is projected to end
      const proj = projectCycleDays(cc);
      if (proj.length > 0) {
        const lastDate = fromKey(proj[proj.length - 1].date);
        calPageOffset =
          (lastDate.getFullYear() - today.getFullYear()) * 12 +
          (lastDate.getMonth() - today.getMonth());
      }
      break;
    }
  }

  // Re-render only the calendar wrap to avoid full page re-render
  const state = computeCycleState();
  if (!state) return;
  const calBody = document.querySelector(".cycle-cal-wrap");
  if (calBody) {
    calBody.innerHTML = buildCalendar(cc, state);
  } else {
    renderCiclo();
  }
};

// Project which discipline each future day maps to
function projectCycleDays(cc) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const result = [];
  const totalDays = cc.disciplines.reduce((s, d) => s + d.days, 0);
  const hasDebt = cc.disciplines.some((d) => d.skippedDebt);

  // If no normal days and no debt, nothing to project
  if (totalDays === 0 && !hasDebt) return result;

  const order = getRotatedOrder(cc);

  // Normal projection (only if there are non-debt days to project)
  if (totalDays > 0) {
    // Count effective studied days from log (excluding lei seca and free study)
    const studiedCount = Object.values(cc.log).filter(
      (e) =>
        e.status === "studied" &&
        e.disciplineId !== LEI_SECA_DISC_ID &&
        e.disciplineId !== FREE_STUDY_DISC_ID,
    ).length;
    if (studiedCount < totalDays || cc.autoRepeat) {
      let effectiveCompleted = cc.autoRepeat
        ? studiedCount % totalDays
        : studiedCount;

      // Find starting position in the rotated order
      let acc = 0;
      let startOrderPos = 0;
      let daysLeftInDisc = 0;
      for (let i = 0; i < order.length; i++) {
        const discDays = cc.disciplines[order[i]].days;
        if (effectiveCompleted < acc + discDays) {
          startOrderPos = i;
          daysLeftInDisc = discDays - (effectiveCompleted - acc);
          break;
        }
        acc += discDays;
      }

      // Project from today onward
      let orderPos = startOrderPos;
      let daysLeft = daysLeftInDisc;
      let projected = 0;
      const maxProject =
        totalDays - (cc.autoRepeat ? studiedCount % totalDays : studiedCount);
      // Increase max offset to account for lei seca days doubling the calendar
      const maxOffset = cc.leiSeca ? 180 : 90;

      for (
        let offset = 0;
        projected < maxProject && offset < maxOffset;
        offset++
      ) {
        const d = addDays(today, offset);
        const key = toKey(d);

        // Skip if already logged
        if (cc.log[key]) continue;

        // Skip Sundays if not included
        if (!cc.includeSundays && isSunday(d)) continue;

        // Check if this is a lei seca day
        if (isLeiSecaDay(key, cc)) {
          // Lei seca day — emit special entry, don't advance discipline progress
          result.push({ date: key, leiSeca: true });
          continue;
        }

        const discIdx = order[orderPos];
        result.push({
          date: key,
          disc: cc.disciplines[discIdx],
          discIndex: discIdx,
        });
        daysLeft--;
        projected++;

        if (daysLeft <= 0) {
          orderPos = (orderPos + 1) % order.length;
          daysLeft = cc.disciplines[order[orderPos]].days;
        }
      }
    }
  }

  // Append debt days at the end of the cycle for skipped disciplines
  const debtDiscs = [];
  for (let i = 0; i < order.length; i++) {
    const discIdx = order[i];
    const disc = cc.disciplines[discIdx];
    if (disc.skippedDebt) {
      debtDiscs.push({ disc, discIndex: discIdx });
    }
  }

  if (debtDiscs.length > 0) {
    let lastDate =
      result.length > 0
        ? fromKey(result[result.length - 1].date)
        : addDays(today, -1);

    for (const { disc, discIndex } of debtDiscs) {
      let nextDay = addDays(lastDate, 1);
      // Skip Sundays if not included
      while (!cc.includeSundays && isSunday(nextDay)) {
        nextDay = addDays(nextDay, 1);
      }
      // Skip if already logged
      while (cc.log[toKey(nextDay)]) {
        nextDay = addDays(nextDay, 1);
        while (!cc.includeSundays && isSunday(nextDay)) {
          nextDay = addDays(nextDay, 1);
        }
      }
      result.push({ date: toKey(nextDay), disc, discIndex, debt: true });
      lastDate = nextDay;
    }
  }

  return result;
}

// ═══ PIE CHART (Interactive) ═══
const DONUT_SIZE = 240;
const DONUT_CX = DONUT_SIZE / 2;
const DONUT_CY = DONUT_SIZE / 2;
const DONUT_OUTER = 105;
const DONUT_INNER = 52;
const HOVER_PUSH = 8;
const HOVER_GROW = 5;

function drawDonut(canvasId, disciplines, hoveredIndex = -1) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return [];
  const ctx = canvas.getContext("2d");
  const dpr = window.devicePixelRatio || 1;
  canvas.width = DONUT_SIZE * dpr;
  canvas.height = DONUT_SIZE * dpr;
  canvas.style.width = DONUT_SIZE + "px";
  canvas.style.height = DONUT_SIZE + "px";
  ctx.scale(dpr, dpr);

  const total = disciplines.reduce((s, d) => s + d.days, 0);
  if (total === 0) return [];

  const gapAngle = 0.03;
  let startAngle = -Math.PI / 2;
  const slices = [];

  disciplines.forEach((d, i) => {
    const sweep = (d.days / total) * Math.PI * 2;
    const color = getDiscColor(d, i);
    const sStart = startAngle + gapAngle / 2;
    const sEnd = startAngle + sweep - gapAngle / 2;

    if (sEnd <= sStart) {
      startAngle += sweep;
      return;
    }

    slices.push({ rawStart: startAngle, rawEnd: startAngle + sweep, index: i });

    const isHov = i === hoveredIndex;
    const mid = (sStart + sEnd) / 2;
    const px = isHov ? Math.cos(mid) * HOVER_PUSH : 0;
    const py = isHov ? Math.sin(mid) * HOVER_PUSH : 0;
    const oR = isHov ? DONUT_OUTER + HOVER_GROW : DONUT_OUTER;

    ctx.save();
    ctx.globalAlpha = hoveredIndex >= 0 && !isHov ? 0.4 : 1;
    ctx.beginPath();
    ctx.arc(DONUT_CX + px, DONUT_CY + py, oR, sStart, sEnd);
    ctx.arc(DONUT_CX + px, DONUT_CY + py, DONUT_INNER, sEnd, sStart, true);
    ctx.closePath();
    ctx.fillStyle = color.fill;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(DONUT_CX + px, DONUT_CY + py, oR, sStart, sEnd);
    ctx.strokeStyle = isHov
      ? "rgba(255,255,255,0.35)"
      : "rgba(255,255,255,0.12)";
    ctx.lineWidth = isHov ? 2 : 1;
    ctx.stroke();
    ctx.restore();

    startAngle += sweep;
  });

  // Center circle
  ctx.beginPath();
  ctx.arc(DONUT_CX, DONUT_CY, DONUT_INNER - 1, 0, Math.PI * 2);
  ctx.fillStyle = "#0B0B0F";
  ctx.fill();

  // Center text
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (hoveredIndex >= 0 && hoveredIndex < disciplines.length) {
    const hd = disciplines[hoveredIndex];
    const dd = hd.skippedDebt ? 1 : hd.days;
    const pct = Math.round((dd / total) * 100);
    ctx.fillStyle = "#F0F0F5";
    ctx.font = "700 26px Inter, sans-serif";
    ctx.fillText(`${pct}%`, DONUT_CX, DONUT_CY - 6);
    ctx.fillStyle = "#8888A0";
    ctx.font = "500 10px Inter, sans-serif";
    ctx.fillText(`${dd} dia${dd !== 1 ? "s" : ""}`, DONUT_CX, DONUT_CY + 12);
  } else {
    ctx.fillStyle = "#F0F0F5";
    ctx.font = "700 30px Inter, sans-serif";
    ctx.fillText(total, DONUT_CX, DONUT_CY - 8);
    ctx.fillStyle = "#5D5E6E";
    ctx.font = "500 11px Inter, sans-serif";
    ctx.fillText("dias", DONUT_CX, DONUT_CY + 14);
  }

  return slices;
}

function setupDonutInteraction(canvasId, disciplines) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;
  let slices = drawDonut(canvasId, disciplines, -1);
  let hov = -1;

  function hitTest(mx, my) {
    const dx = mx - DONUT_CX,
      dy = my - DONUT_CY;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist < DONUT_INNER || dist > DONUT_OUTER + HOVER_GROW) return -1;
    const angle = Math.atan2(dy, dx);
    const TWO_PI = Math.PI * 2;
    const norm = (a) => ((a % TWO_PI) + TWO_PI) % TWO_PI;
    const na = norm(angle);
    for (const s of slices) {
      const ns = norm(s.rawStart),
        ne = norm(s.rawEnd);
      if (ns <= ne ? na >= ns && na < ne : na >= ns || na < ne) return s.index;
    }
    return -1;
  }

  function setHov(idx) {
    if (idx === hov) return;
    hov = idx;
    slices = drawDonut(canvasId, disciplines, idx);
    canvas.style.cursor = idx >= 0 ? "pointer" : "default";
    document
      .querySelectorAll(".cycle-legend-item[data-disc-index]")
      .forEach((el) => {
        const di = parseInt(el.dataset.discIndex);
        if (idx >= 0) {
          el.classList.toggle("cycle-legend-hover", di === idx);
          el.classList.toggle("cycle-legend-dimmed", di !== idx);
        } else {
          el.classList.remove("cycle-legend-hover", "cycle-legend-dimmed");
        }
      });
  }

  canvas.addEventListener("mousemove", (e) => {
    const r = canvas.getBoundingClientRect();
    setHov(
      hitTest(
        (e.clientX - r.left) * (DONUT_SIZE / r.width),
        (e.clientY - r.top) * (DONUT_SIZE / r.height),
      ),
    );
  });
  canvas.addEventListener("mouseleave", () => setHov(-1));

  // Legend → donut sync
  document
    .querySelectorAll(".cycle-legend-item[data-disc-index]")
    .forEach((el) => {
      const di = parseInt(el.dataset.discIndex);
      el.addEventListener("mouseenter", () => setHov(di));
      el.addEventListener("mouseleave", () => setHov(-1));
    });
}

function escHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

