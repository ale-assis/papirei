/* ═══════════════════════════════════════════════
   PAPIREI — Revisão Ativa (FSRS & Osíris)
   Recomendação estratégica diária de revisão com modelagem biológica de memória (DSR)
   ═══════════════════════════════════════════════ */

import {
  S,
  persist,
  getBlockColor,
  getActiveConcursos,
  getConcursoById,
  getDisciplineById,
  computePapireiScores,
  getTodayRecommendations,
  getSubjectsReviewedToday,
  recordSubjectReview,
  undoSubjectReview,
  previewIntervals,
  RATING,
  STATE,
  getQueueCounts,
  batchSetSubjectsPriority,
  setSubjectPriority,
  isTodayLeiSeca,
  DEFAULT_FSRS_WEIGHTS,
  exportRevlogCSV,
  extractTrainingDataset,
  computeLoss,
  optimizeParameters,
  getConfidenceLevel,
  getMonthlyRecalibrationStatus,
  formatCalibrationDate,
  getRevisaoTemplates,
  getDefaultRevisaoTemplate,
  getRevisaoTemplateById,
  getActiveRevisaoTemplate,
  setActiveRevisaoTemplate,
  saveRevisaoTemplate,
  cloneRevisaoTemplate,
  deleteRevisaoTemplate,
  applyTemplateToGrupoDisciplines,
  applyTemplateToDisciplines,
  getDisciplinesUsingTemplate,
  getTemplateForDiscipline,
  getTemplateForSubject,
  getStudyDateISO,
} from "../state.js";
import { openModal, closeModal, toast, confirmDialog } from "./modal.js";
import { renderSidebar } from "./sidebar.js";
import { renderSubjectDetail } from "./assuntoDetail.js";
import { icon } from "../utils/icons.js";

// Internal UI state
let currentTab = "normal"; // 'normal' | 'priority'
let viewMode = "main"; // 'main' | 'banco' | 'settings'
let bancoSearchQuery = "";
let bancoFilter = "all"; // 'all' | 'due' | 'future'
let modalTimer = {
  mode: "stopwatch", // 'stopwatch' | 'countdown' | 'manual'
  running: false,
  startedAt: null,
  accumulatedMs: 0,
  countdownInitialSec: 40 * 60,
  userEngaged: false,
  manualMinutes: null,
  intervalId: null,
};
let originalDocTitle = null;
let modalSavedQuestionStats = null;
let showSecondRecommendation = false;
let currentReviewSnapshot = null;
let modalReviewContext = {
  isSuggestedPrimary: false,
  subjectId: null,
  disciplineId: null,
  concursoId: null,
};

// Queue sub-tabs & Anki summary state (both normal and priority queues)
let queueSubTabMap = { normal: "resumo", priority: "resumo" };
let queueSummaryExpanded = false;
let expandedCategories = { atrasados: true, devidos: true, novos: true };
let expandedDeckDisciplines = new Set();

const TEMP_LABELS = { hot: "🔥 Quente", warm: "🟡 Morna", cold: "🔵 Fria" };

// ══════════════════════════════════════════════
// MAIN RENDER
// ══════════════════════════════════════════════

export function renderRevisao() {
  const container = document.getElementById("page-revisao");
  if (!container) return;

  try {
    const concursos = getActiveConcursos();

    // No concursos available
    if (!concursos || concursos.length === 0) {
      container.innerHTML = `
        <div class="page-header">
          <div class="page-title">Revisão Ativa</div>
          <div class="page-sub">Sistema de recomendação com FSRS e análise multicritério</div>
        </div>
        <div class="card">
          <div class="card-body" style="text-align:center;padding:48px 20px;">
            <div style="font-size:48px;margin-bottom:16px;">📁</div>
            <h2 style="font-size:20px;font-weight:600;margin-bottom:8px;color:var(--text);">Nenhum grupo ativo</h2>
            <p style="font-size:14px;color:var(--text-2);margin-bottom:24px;max-width:440px;margin-left:auto;margin-right:auto;">
              Cadastre ao menos um grupo e suas disciplinas para que o algoritmo FSRS possa calcular as recomendações de revisão.
            </p>
            <button class="btn btn-primary" onclick="window.__nav('disciplinas')">Gerenciar Grupos</button>
          </div>
        </div>
      `;
      return;
    }

    // Selected concurso
    const selectedConcId =
      S.revisaoConfig?.selectedConcursoId || concursos[0].id;
    const currentConcurso = getConcursoById(selectedConcId) || concursos[0];

    // If no disciplines in selected concurso
    if (
      !currentConcurso.disciplines ||
      currentConcurso.disciplines.length === 0
    ) {
      container.innerHTML = `
        <div class="page-header">
          <div class="page-title">Revisão Ativa</div>
          <div class="page-sub">Sistema de recomendação com FSRS e análise multicritério</div>
        </div>
        ${buildConcursoSelector(concursos, currentConcurso.id)}
        <div class="card mt16">
          <div class="card-body" style="text-align:center;padding:48px 20px;">
            <div style="font-size:48px;margin-bottom:16px;">📖</div>
            <h2 style="font-size:20px;font-weight:600;margin-bottom:8px;color:var(--text);">Nenhuma disciplina cadastrada</h2>
            <p style="font-size:14px;color:var(--text-2);margin-bottom:24px;max-width:440px;margin-left:auto;margin-right:auto;">
              Adicione disciplinas e assuntos ao grupo "${escHtml(currentConcurso.name)}" para ativar o cálculo de retenção.
            </p>
            <button class="btn btn-primary" onclick="window.__nav('disciplinas')">Gerenciar Disciplinas</button>
          </div>
        </div>
      `;
      registerGlobalHandlers();
      return;
    }

    // Queue counts
    const counts = getQueueCounts(currentConcurso.id) || {
      normal: 0,
      priority: 0,
      total: 0,
    };

    // Compute recommendations for the active tab
    const recommendations =
      getTodayRecommendations(currentConcurso.id, currentTab) || {};
    const primary = recommendations.primary || null;
    const secondary = recommendations.secondary || null;
    const todayCandidates = recommendations.todayCandidates || [];
    const futureCandidates = recommendations.futureCandidates || [];
    const allCandidates = recommendations.all || [];
    const cfg = S.revisaoConfig || {
      slotMinutes: 40,
      requestRetention: 0.9,
    };

    // ── ROUTE VIEW MODES: BANCO DE ASSUNTOS vs. TELA DE CONFIGURAÇÕES vs. TELA PRINCIPAL ──
    if (viewMode === "banco") {
      container.innerHTML = buildBancoAssuntosScreen(
        currentConcurso,
        currentTab,
        allCandidates,
        todayCandidates,
        futureCandidates,
      );
      registerGlobalHandlers();
      return;
    }

    if (viewMode === "settings") {
      container.innerHTML = buildFSRSSettingsScreen();
      registerGlobalHandlers();
      return;
    }

    // Check if today is a Lei Seca day
    const todayIsLeiSeca = isTodayLeiSeca();

    // ── Build HTML sections ──
    const selectorHTML = buildConcursoSelector(concursos, currentConcurso.id);

    // Tabs navigation HTML (matching Disciplinas screen style)
    const tabsHTML = `
      <div class="mb20" id="revisao-tabs">
        <div class="detail-segmented-nav" style="margin-bottom:0;">
          <button class="detail-segmented-btn ${currentTab === "normal" ? "active" : ""}" onclick="window.__setRevisaoTab('normal')">
            📋 Fila Normal (${counts.normal})
          </button>
          <button class="detail-segmented-btn ${currentTab === "priority" ? "active" : ""}" onclick="window.__setRevisaoTab('priority')">
            ⭐ Modo Prioridade (${counts.priority})
          </button>
        </div>
      </div>
    `;

    // Lei Seca notification banner (shown on Normal Queue when active)
    let leiSecaBannerHTML = "";
    if (currentTab === "normal" && todayIsLeiSeca) {
      leiSecaBannerHTML = `
        <div class="rev-lei-seca-banner">
          <div class="rev-lei-seca-banner-content">
            <span class="rev-lei-seca-banner-icon">📜</span>
            <div>
              <div class="rev-lei-seca-banner-title">Hoje é dia de estudo de Lei Seca no seu Ciclo</div>
              <div class="rev-lei-seca-banner-sub">
                Sugerimos revisar os assuntos da sua <strong>Fila Prioritária</strong> de hoje, ou continuar normalmente por aqui.
              </div>
            </div>
          </div>
          <button class="btn btn-xs btn-primary" onclick="window.__setRevisaoTab('priority')">
            ⭐ Ir para Modo Prioridade →
          </button>
        </div>
      `;
    }

    // Total priority subjects configured by user (whether finished or not)
    let totalPriorityConfigured = 0;
    (currentConcurso.disciplines || []).forEach((d) => {
      const subjects = d.subjects || [];
      const parentIds = new Set(subjects.map((s) => s.parentId).filter(Boolean));
      subjects.forEach((s) => {
        if (!parentIds.has(s.id) && s.isPriority) totalPriorityConfigured++;
      });
    });
    const pendingPriorityCount = Math.max(0, totalPriorityConfigured - counts.priority);

    // Priority tab management header
    let priorityTabHeaderHTML = "";
    if (currentTab === "priority") {
      priorityTabHeaderHTML = `
        <div class="flex items-center justify-between mb16 flex-wrap gap10">
          <div class="fs13 text-2">
            ⭐ <strong>Fila Prioritária:</strong> ${counts.priority} assunto${counts.priority !== 1 ? "s" : ""} ativo${counts.priority !== 1 ? "s" : ""} na fila${pendingPriorityCount > 0 ? ` <span class="fs12 text-3">(${pendingPriorityCount} aguardando finalização no grupo)</span>` : ""}
          </div>
          <button class="btn btn-sm btn-primary" onclick="window.__openPriorityPickerModal()">
            ⚙️ Gerenciar Assuntos Prioritários
          </button>
        </div>
      `;
    }

    // Content body per tab
    let bodyContentHTML = "";
    if (currentTab === "priority" && counts.priority === 0) {
      if (pendingPriorityCount > 0) {
        bodyContentHTML = `
          <div class="card mb20">
            <div class="card-body" style="text-align:center;padding:44px 20px;">
              <div style="font-size:44px;margin-bottom:12px;">⏳</div>
              <h3 style="font-size:18px;font-weight:700;color:var(--text);margin-bottom:6px;">Assuntos Prioritários aguardando finalização</h3>
              <p style="font-size:13px;color:var(--text-2);max-width:480px;margin:0 auto 20px;line-height:1.5;">
                Você possui <strong>${pendingPriorityCount} assunto${pendingPriorityCount !== 1 ? "s" : ""}</strong> marcado${pendingPriorityCount !== 1 ? "s" : ""} como prioritário${pendingPriorityCount !== 1 ? "s" : ""} na janela de gerenciamento que ainda está${pendingPriorityCount !== 1 ? "o" : ""} em andamento. Para que entrem na fila de revisão ativa, marque-os como <strong>Finalizar</strong> no Grupo.
              </p>
              <div class="flex items-center justify-center gap10 flex-wrap">
                <button class="btn btn-primary" onclick="window.__nav('disciplinas')">
                  📁 Ir para Grupos / Disciplinas
                </button>
                <button class="btn btn-ghost" onclick="window.__openPriorityPickerModal()">
                  ⚙️ Gerenciar Assuntos Prioritários
                </button>
              </div>
            </div>
          </div>
        `;
      } else {
        bodyContentHTML = `
          <div class="card mb20">
            <div class="card-body" style="text-align:center;padding:44px 20px;">
              <div style="font-size:44px;margin-bottom:12px;">⭐</div>
              <h3 style="font-size:18px;font-weight:700;color:var(--text);margin-bottom:6px;">Nenhum assunto na Fila Prioritária</h3>
              <p style="font-size:13px;color:var(--text-2);max-width:440px;margin:0 auto 20px;">
                Selecione assuntos de qualquer disciplina deste grupo para serem acompanhados com destaque e prioridade pelo algoritmo FSRS e Osíris.
              </p>
              <button class="btn btn-primary" onclick="window.__openPriorityPickerModal()">
                ⭐ Selecionar Assuntos Prioritários
              </button>
            </div>
          </div>
        `;
      }
    } else if (allCandidates.length === 0) {
      const isPriority = currentTab === "priority";
      const totalFinished = counts.total;

      if (totalFinished === 0) {
        bodyContentHTML = `
          <div class="card mb20">
            <div class="card-body" style="text-align:center;padding:48px 20px;">
              <div style="font-size:44px;margin-bottom:12px;">🎯</div>
              <h3 style="font-size:18px;font-weight:700;color:var(--text);margin-bottom:8px;">Nenhum assunto finalizado para revisão</h3>
              <p style="font-size:14px;color:var(--text-2);max-width:480px;margin:0 auto 24px;line-height:1.6;">
                Para que o algoritmo FSRS recomende revisões no momento biológico ideal, marque os assuntos ou subtópicos que você concluiu como <strong>Finalizar</strong> na seção do Grupo.
              </p>
              <button class="btn btn-primary" onclick="window.__nav('disciplinas')" style="padding:10px 22px;border-radius:var(--radius-pill);font-weight:600;">
                📁 Ir para Gerenciador de Grupos
              </button>
            </div>
          </div>
        `;
      } else {
        bodyContentHTML = `
          <div class="card mb20">
            <div class="card-body" style="text-align:center;padding:40px 20px;">
              <div style="font-size:36px;margin-bottom:10px;">✓</div>
              <h3 style="font-size:16px;font-weight:600;color:var(--text);margin-bottom:4px;">Nenhum assunto nesta fila</h3>
              <p style="font-size:13px;color:var(--text-2);">Todos os ${totalFinished} assunto(s) finalizado(s) estão distribuídos na outra fila.</p>
            </div>
          </div>
        `;
      }
    } else {
      const todayStr = getStudyDateISO();
      const allReviewedToday = getSubjectsReviewedToday(
        currentConcurso.id,
        todayStr,
      );
      const reviewedTodayInQueue = allReviewedToday.filter((s) =>
        currentTab === "priority" ? s.isPriority : !s.isPriority,
      );

      let completedDaily = getCompletedDailyReview(
        currentConcurso.id,
        currentTab,
        todayStr,
      );

      // Auto-reconhecimento e restauração se a recomendação diária principal foi revisada hoje mas não constava no completedDailyReviews
      if (!completedDaily && reviewedTodayInQueue.length > 0) {
        const existingEntry =
          S.revisaoConfig?.completedDailyReviews?.[currentConcurso.id]?.[
            currentTab
          ];
        let targetSub = null;
        if (
          existingEntry &&
          reviewedTodayInQueue.some((s) => s.subjectId === existingEntry.subjectId)
        ) {
          targetSub = reviewedTodayInQueue.find(
            (s) => s.subjectId === existingEntry.subjectId,
          );
        } else if (existingEntry?.subjectName) {
          targetSub = reviewedTodayInQueue.find(
            (s) => s.subjectName === existingEntry.subjectName,
          );
        } else {
          targetSub = reviewedTodayInQueue[0];
        }

        if (targetSub) {
          const disc = (currentConcurso.disciplines || []).find(
            (d) => d.id === targetSub.disciplineId,
          );
          const sub = (disc?.subjects || []).find(
            (s) => s.id === targetSub.subjectId,
          );
          if (disc && sub) {
            const parentSub = sub.parentId
              ? (disc.subjects || []).find((s) => s.id === sub.parentId)
              : null;

            const session = (S.studySessions || []).find(
              (sess) =>
                sess.assuntoId === sub.id &&
                sess.completedAt &&
                getStudyDateISO(new Date(sess.completedAt)) === todayStr,
            );

            let formattedTime = "Não cronometrado";
            const durSec = session?.durationSeconds || 0;
            if (durSec >= 3600) {
              const h = Math.floor(durSec / 3600);
              const m = Math.floor((durSec % 3600) / 60);
              formattedTime = `${h}h ${m} min`;
            } else if (durSec >= 60) {
              const m = Math.floor(durSec / 60);
              formattedTime = `${m} min`;
            } else if (durSec > 0) {
              formattedTime = `${durSec} segundos`;
            }

            let formattedDate = "Em breve";
            let weekday = "";
            if (sub.fsrs?.nextReview) {
              const cleanDateStr = String(sub.fsrs.nextReview).split("T")[0];
              const parts = cleanDateStr.split("-");
              if (parts.length === 3) {
                const d = new Date(
                  parseInt(parts[0], 10),
                  parseInt(parts[1], 10) - 1,
                  parseInt(parts[2], 10),
                );
                formattedDate = `${parts[2]}/${parts[1]}/${parts[0]}`;
                const daysOfWeek = [
                  "Domingo",
                  "Segunda-feira",
                  "Terça-feira",
                  "Quarta-feira",
                  "Quinta-feira",
                  "Sexta-feira",
                  "Sábado",
                ];
                weekday = daysOfWeek[d.getDay()];
              }
            }

            completedDaily = {
              date: todayStr,
              subjectId: sub.id,
              subjectName: sub.name,
              disciplineId: disc.id,
              disciplineName: disc.name,
              parentSubjectName: parentSub ? parentSub.name : null,
              disciplineTags: disc.tags || [],
              subjectTags: sub.tags || [],
              concursoName: currentConcurso.name || "",
              concursoId: currentConcurso.id,
              nextReviewFormatted: formattedDate,
              weekday,
              scheduledDays: sub.fsrs?.scheduledDays || 1,
              stabilityDays: (sub.fsrs?.stability || 0).toFixed(1),
              retrievability: Math.round((sub.fsrs?.retrievability ?? 1) * 100),
              formattedTime,
              reviewedAt: session?.completedAt || new Date().toISOString(),
            };
            setCompletedDailyReview(
              currentConcurso.id,
              currentTab,
              completedDaily,
            );
            persist();
          }
        }
      }

      const heroHTML = buildHeroSection(
        primary,
        secondary,
        cfg,
        currentTab,
        completedDaily,
        todayCandidates,
        reviewedTodayInQueue,
      );
      const queueHTML = buildTodayQueueSection(
        todayCandidates,
        currentTab,
        allCandidates.length,
      );
      bodyContentHTML = `${heroHTML}${queueHTML}`;
    }

    container.innerHTML = `
      <div class="animate-float-in">
        <!-- Fixed Header Structure -->
        <div class="rev-header-top">
          <div>
            <div class="page-title" style="margin-bottom:0;">Revisão Ativa</div>
          </div>
          <button class="btn btn-sm btn-ghost" onclick="window.__openRevisaoConfigModal()" title="Configurações do Algoritmo FSRS" style="display:inline-flex;align-items:center;gap:6px;">
            ${icon('config', { size: 14 })} Configurações
          </button>
        </div>

        <!-- Segmented Tabs Navigation -->
        ${tabsHTML}

        <!-- Concurso Filter Bar -->
        ${selectorHTML}

        <!-- Optional Lei Seca Notice -->
        ${leiSecaBannerHTML}

        <!-- Priority Action Bar if active -->
        ${priorityTabHeaderHTML}

        <!-- Queue Content -->
        ${bodyContentHTML}
      </div>
    `;

    registerGlobalHandlers();
  } catch (err) {
    console.error("[Papirei Revisao Error]", err);
    container.innerHTML = `
      <div class="page-header">
        <div class="page-title">Revisão Ativa</div>
        <div class="page-sub">Erro ao renderizar a tela de revisão.</div>
      </div>
      <div class="card">
        <div class="card-body" style="padding:24px;">
          <div class="fs14 font-semibold text-danger mb8">Ocorreu um erro inesperado:</div>
          <pre style="background:var(--surface-2);padding:12px;border-radius:8px;font-size:12px;color:var(--danger);white-space:pre-wrap;">${escHtml(err?.message || String(err))}\n${escHtml(err?.stack || "")}</pre>
          <button class="btn btn-primary mt16" onclick="window.__setRevisaoTab('normal')">Recarregar Revisão Ativa</button>
        </div>
      </div>
    `;
    registerGlobalHandlers();
  }
}

// ══════════════════════════════════════════════
// CONCURSO SELECTOR BAR
// ══════════════════════════════════════════════

function buildConcursoSelector(concursos, selectedId) {
  const options = concursos
    .map(
      (c) => `
    <option value="${c.id}" ${c.id === selectedId ? "selected" : ""}>
      📁 ${escHtml(c.name)} (${c.disciplines?.length || 0} disc.)
    </option>
  `,
    )
    .join("");

  const cfg = S.revisaoConfig || {};
  const slotMin = cfg.slotMinutes || 40;
  const retention = Math.round((cfg.requestRetention || 0.9) * 100);

  return `
    <div class="rev-filter-bar card mb20">
      <div class="rev-filter-inner">
        <div class="rev-filter-label">Grupo Ativo:</div>
        <select class="form-input rev-filter-select" onchange="window.__selectRevisaoConcurso(this.value)">
          ${options}
        </select>
        <div class="rev-filter-badges">
          <span class="pill pill-active" title="Tempo diário da sessão de revisão">⏱️ ${slotMin} min/dia</span>
          <span class="pill temp-cold-pill" title="Retenção biológica alvo FSRS">🧠 Retenção FSRS: ${retention}%</span>
        </div>
      </div>
    </div>
  `;
}

// ══════════════════════════════════════════════
// COMPLETED DAILY REVIEW STORAGE HELPERS
// ══════════════════════════════════════════════

function getCompletedDailyReview(
  concursoId,
  queueType,
  todayStr = getStudyDateISO(),
) {
  const reviews = S.revisaoConfig?.completedDailyReviews;
  if (!reviews) return null;
  const entry = reviews[concursoId]?.[queueType];
  if (!entry) return null;

  // 1. Correspondência direta com a data de estudo de hoje
  if (entry.date === todayStr) {
    return entry;
  }

  // 2. Validação por reviewedAt considerando a data de estudo efetiva (auto-cura de divergência de fuso UTC)
  if (entry.reviewedAt) {
    try {
      const reviewedStudyDate = getStudyDateISO(new Date(entry.reviewedAt));
      if (reviewedStudyDate === todayStr) {
        entry.date = todayStr;
        return entry;
      }
    } catch (e) {}
  }

  // 3. Validação via histórico de studySessions realizadas hoje para o mesmo assunto
  if (entry.subjectId && Array.isArray(S.studySessions)) {
    const sessionToday = S.studySessions.find((sess) => {
      if (sess.assuntoId !== entry.subjectId) return false;
      const sessDate = sess.completedAt || sess.created_at;
      return sessDate && getStudyDateISO(new Date(sessDate)) === todayStr;
    });
    if (sessionToday) {
      entry.date = todayStr;
      return entry;
    }
  }

  return null;
}

function setCompletedDailyReview(concursoId, queueType, data) {
  if (!S.revisaoConfig) S.revisaoConfig = {};
  if (!S.revisaoConfig.completedDailyReviews) {
    S.revisaoConfig.completedDailyReviews = {};
  }
  if (!S.revisaoConfig.completedDailyReviews[concursoId]) {
    S.revisaoConfig.completedDailyReviews[concursoId] = {};
  }
  S.revisaoConfig.completedDailyReviews[concursoId][queueType] = data;
}

function clearCompletedDailyReview(concursoId, queueType, subjectId) {
  if (
    S.revisaoConfig?.completedDailyReviews?.[concursoId]?.[queueType]
      ?.subjectId === subjectId
  ) {
    delete S.revisaoConfig.completedDailyReviews[concursoId][queueType];
  }
}

// ══════════════════════════════════════════════
// SESSÃO INFERIOR: ASSUNTOS REVISADOS HOJE
// ══════════════════════════════════════════════

function buildReviewedTodayLowerSection(
  reviewedSubjects,
  isConcludedHero = false,
) {
  if (!reviewedSubjects || reviewedSubjects.length === 0) return "";

  const titleText = isConcludedHero
    ? `Outros assuntos revisados hoje (${reviewedSubjects.length})`
    : `Assuntos revisados hoje (${reviewedSubjects.length})`;

  const chipsHTML = reviewedSubjects
    .map(
      (item) => `
    <div class="rev-hero-reviewed-chip" onclick="window.__openSubjectDetail('${item.concursoId}', '${item.disciplineId}', '${item.subjectId}', 'revisao')" title="Clique para gerenciar ${escHtml(item.subjectName)}">
      <span class="chip-check" style="color:#10b981;font-weight:800;">✓</span>
      <span class="chip-disc">${escHtml(item.disciplineName)}:</span>
      <span class="chip-name">${escHtml(item.subjectName)}</span>
      ${item.parentSubjectName ? `<span style="font-size:10.5px;color:var(--text-3);font-weight:400;margin-left:2px;">(${escHtml(item.parentSubjectName)})</span>` : ""}
    </div>
  `,
    )
    .join("");

  return `
    <div class="rev-hero-reviewed-section">
      <div class="rev-hero-reviewed-header">
        <div class="rev-hero-reviewed-title">
          <span class="check-icon">✓</span>
          <span>${titleText}</span>
        </div>
        <span class="rev-hero-reviewed-sub">
          ${isConcludedHero ? "Revisões adicionais finalizadas no dia" : "Revisões concluídas hoje fora da recomendação principal"}
        </span>
      </div>
      <div class="rev-hero-reviewed-chips-grid">
        ${chipsHTML}
      </div>
    </div>
  `;
}

// ══════════════════════════════════════════════
// HERO SECTION: VISUALIZAÇÃO DE REVISÃO CONCLUÍDA
// ══════════════════════════════════════════════

function buildHeroConcludedSection(
  completed,
  nextCandidate,
  cfg,
  queueType = "normal",
  reviewedToday = [],
) {
  const slotMin = cfg.slotMinutes || 40;
  const queueBadge =
    queueType === "priority"
      ? `<span class="pill pill-primary" style="font-size:10.5px;">Modo Prioridade</span>`
      : "";

  const otherReviewed = (reviewedToday || []).filter(
    (s) => s.subjectId !== completed.subjectId,
  );
  const reviewedLowerHTML = buildReviewedTodayLowerSection(otherReviewed, true);

  return `
    <div class="rev-hero-card rev-hero-card-concluded card mb20 animate-float-in">
      <div class="rev-hero-banner rev-hero-banner-concluded">
        <div class="rev-hero-banner-left">
          <span class="rev-hero-tag rev-hero-tag-concluded">✓ REVISÃO SUGERIDA FINALIZADA</span>
          <span class="rev-hero-slot">Meta diária cumprida (${slotMin} min)</span>
          ${queueBadge}
        </div>
        <div class="rev-hero-banner-right">
          <span class="rev-score-badge rev-score-badge-concluded">Estabilidade FSRS Renovada</span>
        </div>
      </div>

      <div class="card-body" style="padding: 20px 24px;">
        <div class="rev-hero-header" style="margin-bottom: 16px;">
          <div class="rev-hero-concurso">${escHtml(completed.concursoName || "")}</div>
          <div class="flex items-center gap8 flex-wrap">
            <div class="rev-hero-disc rev-clickable-link" onclick="window.__openDisciplineDetail('${completed.concursoId}', '${completed.disciplineId}')" title="Gerenciar disciplina ${escHtml(completed.disciplineName)}">
              ${escHtml(completed.disciplineName)}
            </div>
            ${
              completed.disciplineTags && completed.disciplineTags.length > 0
                ? `<div class="papirei-tag-list" style="margin-left:6px;">
                  ${completed.disciplineTags.map((t) => `<span class="papirei-tag">${escHtml(t)}</span>`).join("")}
                 </div>`
                : ""
            }
          </div>
          <div class="flex items-center gap8 flex-wrap mt4">
            <h2 class="rev-hero-title rev-clickable-link" onclick="window.__openSubjectDetail('${completed.concursoId}', '${completed.disciplineId}', '${completed.subjectId}', 'revisao')" title="Gerenciar assunto ${escHtml(completed.subjectName)}" style="margin:0;display:flex;align-items:center;gap:8px;">
              <span style="color:#10b981;font-weight:800;">✓</span>
              <span>${escHtml(completed.subjectName)}</span>
              ${completed.parentSubjectName ? `<span style="font-size:15px;color:var(--text-3);font-weight:400;margin-left:6px;">(${escHtml(completed.parentSubjectName)})</span>` : ""}
            </h2>
            ${
              completed.subjectTags && completed.subjectTags.length > 0
                ? `<div class="papirei-tag-list" style="margin-left:6px;">
                  ${completed.subjectTags.map((t) => `<span class="papirei-tag-subject">${escHtml(t)}</span>`).join("")}
                 </div>`
                : ""
            }
          </div>
        </div>

        <div class="rev-metrics-grid mb16">
          <div class="rev-metric-card" style="border-left: 3px solid #10b981;">
            <div class="rev-metric-info">
              <div class="rev-metric-caption">Status do Dia</div>
              <div class="rev-metric-val" style="color: #34d399; font-size: 15px;">Concluído</div>
              <div class="rev-metric-sub">Revisado hoje com sucesso</div>
            </div>
          </div>

          <div class="rev-metric-card">
            <div class="rev-metric-info">
              <div class="rev-metric-caption">Próxima Revisão</div>
              <div class="rev-metric-val" style="font-size: 14px; color: var(--text);">
                ${escHtml(completed.nextReviewFormatted || "Em dia")}
              </div>
              <div class="rev-metric-sub">${completed.weekday ? `${escHtml(completed.weekday)} · ` : ""}em ${completed.scheduledDays || 1}d</div>
            </div>
          </div>

          <div class="rev-metric-card">
            <div class="rev-metric-info">
              <div class="rev-metric-caption">Estabilidade FSRS</div>
              <div class="rev-metric-val" style="color: var(--primary-text);">${completed.stabilityDays || 1}d</div>
              <div class="rev-metric-sub">Retenção: ${completed.retrievability || 100}%</div>
            </div>
          </div>

          <div class="rev-metric-card">
            <div class="rev-metric-info">
              <div class="rev-metric-caption">Tempo de Estudo</div>
              <div class="rev-metric-val" style="font-size: 14px;">${escHtml(completed.formattedTime || "Não cronometrado")}</div>
              <div class="rev-metric-sub">${completed.formattedTime && completed.formattedTime !== "Não cronometrado" ? "Sessão contabilizada" : "Sem medição de tempo"}</div>
            </div>
          </div>
        </div>

        <!-- Gancho discreto no canto inferior direito para o próximo assunto da fila -->
        <div class="rev-hero-concluded-footer flex items-center justify-between flex-wrap gap12 pt16" style="border-top: 1px solid rgba(255,255,255,0.06);">
          <div class="fs12 text-3">
            Sua recomendação principal foi finalizada. Continue no seu ritmo!
          </div>
          <div>
            ${
              nextCandidate
                ? `<button class="rev-hero-hook-btn" onclick="window.__openExecuteReviewModal('${nextCandidate.concursoId}', '${nextCandidate.disciplineId}', '${nextCandidate.subjectId}')" title="Revisar próximo assunto da fila (${escHtml(nextCandidate.subjectName)})">
                     <span>Revisar próximo da fila: <strong>${escHtml(nextCandidate.subjectName)}</strong> →</span>
                   </button>`
                : `<button class="rev-hero-hook-btn" onclick="window.__openBancoAssuntos()" title="Acessar acervo completo do Banco de Assuntos">
                     <span>Fila de hoje 100% em dia · Banco de assuntos →</span>
                   </button>`
            }
          </div>
        </div>

        ${reviewedLowerHTML}
      </div>
    </div>
  `;
}

// ══════════════════════════════════════════════
// HERO SECTION (TODAY'S 40 MIN RECOMMENDATION)
// ══════════════════════════════════════════════

function buildHeroSection(
  primary,
  secondary,
  cfg,
  queueType = "normal",
  completedDaily = null,
  todayCandidates = [],
  reviewedToday = [],
) {
  if (completedDaily) {
    const nextCandidate =
      todayCandidates && todayCandidates.length > 0
        ? todayCandidates.find((c) => !c.isNew && c.tipo !== "novo") || null
        : null;
    return buildHeroConcludedSection(
      completedDaily,
      nextCandidate,
      cfg,
      queueType,
      reviewedToday,
    );
  }

  if (!primary || (todayCandidates.length === 0 && !completedDaily)) {
    const hasNovos = todayCandidates.some((c) => c.tipo === "novo" || c.isNew);
    const reviewedLowerHTML = buildReviewedTodayLowerSection(reviewedToday, false);
    return `
      <div class="card mb20">
        <div class="card-body" style="text-align:center;padding:36px 20px;">
          <div style="font-size:36px;margin-bottom:8px;">✓</div>
          <h3 style="font-size:16px;font-weight:600;color:var(--text);margin-bottom:4px;">Nenhuma revisão pendente para hoje</h3>
          <p style="font-size:13px;color:var(--text-2);">
            ${
              hasNovos
                ? "Seus assuntos em repetição espaçada estão em dia! Você possui assuntos novos na lista abaixo prontos para a 1ª revisão."
                : "Seus assuntos estão com a retenção biológica em dia!"
            }
          </p>
          ${reviewedLowerHTML}
        </div>
      </div>
    `;
  }

  const slotMin = cfg.slotMinutes || 40;
  const tempLabels = { hot: "Quente", warm: "Morna", cold: "Fria" };
  const tempClass =
    primary.temperature === "hot"
      ? "temp-hot-card"
      : primary.temperature === "warm"
        ? "temp-warm-card"
        : "temp-cold-card";

  const retPercent = Math.round(primary.retrievability * 100);
  const errorPercent = Math.round(primary.difficulty * 100);
  const weightPercent =
    primary.disciplineWeight != null ? `${primary.disciplineWeight}%` : "Igual";

  let secondaryHTML = "";
  if (cfg.allowExtend && secondary) {
    const secParentLabel = secondary.parentSubjectName
      ? ` (${secondary.parentSubjectName})`
      : "";
    if (!showSecondRecommendation) {
      secondaryHTML = `
        <div class="mt16 pt16" style="border-top: 1px solid var(--border); display:flex; justify-content:flex-end;">
          <button class="btn btn-sm btn-ghost" onclick="window.__toggleSecondRecommendation()">
            ➕ Revisar 2º Assunto (${escHtml(secondary.disciplineName)} - ${escHtml(secondary.subjectName)}${escHtml(secParentLabel)})
          </button>
        </div>
      `;
    } else {
      const secRetPercent = Math.round(secondary.retrievability * 100);
      const secErrorPercent = Math.round(secondary.difficulty * 100);
      secondaryHTML = `
        <div class="mt20 pt16 animate-float-in" style="border-top: 1px solid var(--border-strong);">
          <div class="flex items-center justify-between gap12 mb12">
            <span class="fs12 font-semibold text-1" style="display:flex;align-items:center;gap:6px;">
              <span>⭐</span> 2º Assunto Recomendado (Extensão de Sessão)
            </span>
            <button class="btn btn-xs btn-ghost" onclick="window.__toggleSecondRecommendation()">Ocultar 2º Assunto</button>
          </div>
          <div class="rev-secondary-card card">
            <div class="card-body" style="padding:16px 20px;">
              <div class="flex items-center justify-between gap16 flex-wrap mb12">
                <div>
                  <div class="fs11 text-3 mb2 rev-clickable-link" onclick="window.__openDisciplineDetail('${secondary.concursoId}', '${secondary.disciplineId}')" title="Clique para gerenciar a disciplina ${escHtml(secondary.disciplineName)}">${escHtml(secondary.disciplineName)}</div>
                  <div class="fs15 font-semibold text-1 rev-clickable-link" onclick="window.__openSubjectDetail('${secondary.concursoId}', '${secondary.disciplineId}', '${secondary.subjectId}', 'revisao')" title="Clique para gerenciar o assunto ${escHtml(secondary.subjectName)}">
                    ${escHtml(secondary.subjectName)}
                    ${secondary.parentSubjectName ? `<span style="font-size:13px;color:var(--text-3);font-weight:400;margin-left:6px;">(${escHtml(secondary.parentSubjectName)})</span>` : ""}
                  </div>
                </div>
                <div class="flex items-center gap12">
                  <span class="rev-metric-pill fs11">🧠 Retenção: <strong>${secRetPercent}%</strong></span>
                  <span class="rev-metric-pill fs11">📊 Erro: <strong>${secErrorPercent}%</strong></span>
                  <span class="pill pill-active fs11">⭐ Score: ${secondary.score}</span>
                </div>
              </div>
              <div class="flex justify-end gap8">
                <button class="btn btn-sm btn-primary" onclick="window.__openExecuteReviewModal('${secondary.concursoId}', '${secondary.disciplineId}', '${secondary.subjectId}')">
                  Revisar este 2º Assunto
                </button>
              </div>
            </div>
          </div>
        </div>
      `;
    }
  }

  const queueBadge =
    queueType === "priority"
      ? `<span class="pill pill-primary" style="font-size:10.5px;">⭐ Fila Prioritária</span>`
      : "";

  return `
    <div class="rev-hero-card card mb20">
      <div class="rev-hero-banner">
        <div class="rev-hero-banner-left">
          <span class="rev-hero-tag">🎯 RECOMENDAÇÃO PRINCIPAL</span>
          <span class="rev-hero-slot">Slot Diário: <strong>${slotMin} min</strong></span>
          ${queueBadge}
        </div>
        <div class="rev-hero-banner-right">
          <span class="rev-score-badge">Score Osíris: <strong>${primary.score} pts</strong></span>
        </div>
      </div>

      <div class="card-body">
        <div class="rev-hero-header">
          <div class="rev-hero-concurso">📁 ${escHtml(primary.concursoName)}</div>
          <div class="flex items-center gap8 flex-wrap">
            <div class="rev-hero-disc rev-clickable-link" onclick="window.__openDisciplineDetail('${primary.concursoId}', '${primary.disciplineId}')" title="Clique para gerenciar a disciplina ${escHtml(primary.disciplineName)}">${escHtml(primary.disciplineName)}</div>
            ${
              primary.disciplineTags && primary.disciplineTags.length > 0
                ? `<div class="papirei-tag-list" style="margin-left:6px;">
                  ${primary.disciplineTags.map((t) => `<span class="papirei-tag">🏷️ ${escHtml(t)}</span>`).join("")}
                 </div>`
                : ""
            }
          </div>
          <div class="flex items-center gap8 flex-wrap mt4">
            <h2 class="rev-hero-title rev-clickable-link" onclick="window.__openSubjectDetail('${primary.concursoId}', '${primary.disciplineId}', '${primary.subjectId}', 'revisao')" title="Clique para gerenciar o assunto ${escHtml(primary.subjectName)}" style="margin:0;">
              ${escHtml(primary.subjectName)}
              ${primary.parentSubjectName ? `<span style="font-size:15px;color:var(--text-3);font-weight:400;margin-left:6px;">(${escHtml(primary.parentSubjectName)})</span>` : ""}
            </h2>
            ${
              primary.subjectTags && primary.subjectTags.length > 0
                ? `<div class="papirei-tag-list" style="margin-left:6px;">
                  ${primary.subjectTags.map((t) => `<span class="papirei-tag-subject">🏷️ ${escHtml(t)}</span>`).join("")}
                 </div>`
                : ""
            }
          </div>
        </div>

        <div class="rev-metrics-grid mb20">
          <div class="rev-metric-card ${tempClass}">
            <div class="rev-metric-icon">🌡️</div>
            <div class="rev-metric-info">
              <div class="rev-metric-caption">Temperatura</div>
              <div class="rev-metric-val">${TEMP_LABELS[primary.temperature] || "Fria"}</div>
              <div class="rev-metric-sub">Fator F = ${primary.temperatureFactor}</div>
            </div>
          </div>

          <div class="rev-metric-card">
            <div class="rev-metric-icon">🧠</div>
            <div class="rev-metric-info">
              <div class="rev-metric-caption">Retenção FSRS</div>
              <div class="rev-metric-val" style="color: ${retPercent < 80 ? "var(--danger)" : retPercent < 90 ? "var(--warning)" : "var(--success)"};">
                ${retPercent}%
              </div>
              <div class="rev-metric-sub">${
                primary.tipo === "novo"
                  ? "Novo / Pronto p/ revisão"
                  : primary.tipo === "atrasado"
                    ? "Atrasada p/ revisão"
                    : primary.isDue
                      ? "Em dia p/ revisão"
                      : "Estável"
              }</div>
            </div>
          </div>

          <div class="rev-metric-card">
            <div class="rev-metric-icon">📊</div>
            <div class="rev-metric-info">
              <div class="rev-metric-caption">Taxa de Erro</div>
              <div class="rev-metric-val">${errorPercent}%</div>
              <div class="rev-metric-sub">Dificuldade D = ${Math.round(primary.difficulty * 10)}/10</div>
            </div>
          </div>

          <div class="rev-metric-card">
            <div class="rev-metric-icon">⚖️</div>
            <div class="rev-metric-info">
              <div class="rev-metric-caption">Peso no Edital</div>
              <div class="rev-metric-val">${weightPercent}</div>
              <div class="rev-metric-sub">Próxima: ${escHtml(primary.nextReviewFormatted || "Em dia")}</div>
            </div>
          </div>
        </div>

        <div class="flex items-center gap12 flex-wrap">
          <button class="btn btn-primary" onclick="window.__openExecuteReviewModal('${primary.concursoId}', '${primary.disciplineId}', '${primary.subjectId}', true)" style="padding:10px 24px;font-size:14px;font-weight:700;">
            Revisar
          </button>
        </div>

        ${secondaryHTML}
        ${buildReviewedTodayLowerSection(reviewedToday, false)}
      </div>
    </div>
  `;
}

// ══════════════════════════════════════════════
// RENDERIZAÇÃO DE LINHA INDIVIDUAL DA FILA
// ══════════════════════════════════════════════

function renderQueueSubjectRow(item, rank = null, showType = true) {
  const tempClass =
    item.temperature === "hot"
      ? "hot"
      : item.temperature === "warm"
        ? "warm"
        : "cold";
  const retPercent = Math.round(item.retrievability * 100);
  const retColor =
    retPercent < 80
      ? "var(--danger)"
      : retPercent < 90
        ? "var(--warning)"
        : "var(--success)";
  const errorPercent = Math.round(item.difficulty * 100);

  let tipoBadge = "";
  if (item.tipo === "novo") {
    tipoBadge = `<span class="pill pill-novo">Novo</span>`;
  } else if (item.tipo === "atrasado") {
    tipoBadge = `<span class="pill pill-atrasado">Atrasado</span>`;
  } else {
    tipoBadge = `<span class="pill pill-em-revisao">Em revisão</span>`;
  }

  return `
    <div class="rev-queue-row">
      ${rank !== null ? `<div class="rev-queue-rank">${rank}</div>` : ""}
      <div class="rev-queue-btn-col">
        <button class="btn btn-xs btn-primary rev-btn-revisar" onclick="window.__openExecuteReviewModal('${item.concursoId}', '${item.disciplineId}', '${item.subjectId}')" title="Revisar agora e recalcular FSRS">
          Revisar
        </button>
      </div>
      <div class="rev-queue-main">
        <div class="flex items-center gap8 flex-wrap">
          <div class="rev-queue-title rev-clickable-link" onclick="window.__openSubjectDetail('${item.concursoId}', '${item.disciplineId}', '${item.subjectId}', 'revisao')" title="Clique para gerenciar o assunto ${escHtml(item.subjectName)}">
            ${escHtml(item.subjectName)}
            ${item.parentSubjectName ? `<span class="fs11 text-3" style="font-weight:400;margin-left:5px;">(${escHtml(item.parentSubjectName)})</span>` : ""}
          </div>
          ${
            item.subjectTags && item.subjectTags.length > 0
              ? `<div class="papirei-tag-list" style="margin-left:6px;">
                ${item.subjectTags.map((t) => `<span class="papirei-tag-subject">🏷️ ${escHtml(t)}</span>`).join("")}
               </div>`
              : ""
          }
        </div>
        <div class="rev-queue-sub flex items-center gap6 flex-wrap">
          <span class="rev-sub-discipline rev-clickable-link" onclick="window.__openDisciplineDetail('${item.concursoId}', '${item.disciplineId}')" title="Clique para gerenciar a disciplina ${escHtml(item.disciplineName)}">
            ${escHtml(item.disciplineName)}
          </span>
          <span class="rev-sub-dot">·</span>
          <span class="rev-sub-group">📁 ${escHtml(item.concursoName)}</span>
          ${
            item.disciplineTags && item.disciplineTags.length > 0
              ? `<div class="papirei-tag-list" style="margin-left:6px;">
                ${item.disciplineTags.map((t) => `<span class="papirei-tag">🏷️ ${escHtml(t)}</span>`).join("")}
               </div>`
              : ""
          }
        </div>
      </div>
      ${
        showType
          ? `<div class="rev-queue-metric rev-queue-type-metric" title="Classificação do assunto no fluxo de repetição espaçada">
              <span class="fs11 text-3">Tipo</span>
              ${tipoBadge}
            </div>`
          : ""
      }
      <div class="rev-queue-metric" title="Retenção biológica estimada">
        <span class="fs11 text-3">Retenção</span>
        <strong style="color:${retColor};font-size:13px;">${retPercent}%</strong>
      </div>
      <div class="rev-queue-metric" title="Taxa de erro nas questões">
        <span class="fs11 text-3">Erro</span>
        <strong style="font-size:13px;">${errorPercent}%</strong>
      </div>
      <div class="rev-queue-score" title="Score final do algoritmo Osíris">
        <span class="fs11 text-3">Score</span>
        <strong style="color:var(--primary-text);font-size:14px;">${item.tipo === "novo" || item.isNew || !item.score ? "—" : item.score}</strong>
      </div>
      <div class="rev-queue-metric rev-queue-temp-metric" title="Temperatura no Ciclo de Estudos">
        <span class="fs11 text-3">Temperatura</span>
        <span class="rev-temp-badge temp-${tempClass}-badge">${TEMP_LABELS[item.temperature] || "🔵 Fria"}</span>
      </div>
    </div>
  `;
}

// ══════════════════════════════════════════════
// PAINEL RESUMIDO (ESTILO ANKI)
// ══════════════════════════════════════════════

function buildAnkiSummarySection(todayCandidates, queueType = "normal") {
  const novosList = todayCandidates.filter((c) => c.tipo === "novo");
  const atrasadosList = todayCandidates.filter((c) => c.tipo === "atrasado");
  const devidosList = todayCandidates.filter(
    (c) => c.tipo !== "novo" && c.tipo !== "atrasado",
  );

  // Agrupamento por disciplina (estilo Decks Anki)
  const discMap = new Map();
  todayCandidates.forEach((item) => {
    if (!discMap.has(item.disciplineId)) {
      discMap.set(item.disciplineId, {
        id: item.disciplineId,
        name: item.disciplineName,
        concursoId: item.concursoId,
        concursoName: item.concursoName,
        novos: [],
        devidos: [],
        atrasados: [],
        all: [],
      });
    }
    const entry = discMap.get(item.disciplineId);
    entry.all.push(item);
    if (item.tipo === "novo") entry.novos.push(item);
    else if (item.tipo === "atrasado") entry.atrasados.push(item);
    else entry.devidos.push(item);
  });

  const discEntries = Array.from(discMap.values());

  // 1. CARDS DE ESTATÍSTICA (ANKI)
  const cardsHTML = `
    <div class="rev-anki-cards-grid">
      <!-- NOVOS -->
      <div class="rev-anki-card rev-anki-card-novo" onclick="window.__focusQueueCategory('novos')" title="Clique para ver os assuntos novos">
        <div class="rev-anki-card-top">
          <span class="rev-anki-card-count novo">${novosList.length}</span>
          <span class="rev-anki-card-badge novo">Novos</span>
        </div>
        <div class="rev-anki-card-label">Assuntos Novos</div>
        <div class="rev-anki-card-sub">Prontos para 1ª revisão no FSRS</div>
      </div>

      <!-- DEVIDOS HOJE -->
      <div class="rev-anki-card rev-anki-card-due" onclick="window.__focusQueueCategory('devidos')" title="Clique para ver os assuntos devidos hoje">
        <div class="rev-anki-card-top">
          <span class="rev-anki-card-count due">${devidosList.length}</span>
          <span class="rev-anki-card-badge due">Devidos Hoje</span>
        </div>
        <div class="rev-anki-card-label">Devidos para Hoje</div>
        <div class="rev-anki-card-sub">Agendados no prazo biológico</div>
      </div>

      <!-- ATRASADOS -->
      <div class="rev-anki-card rev-anki-card-delayed" onclick="window.__focusQueueCategory('atrasados')" title="Clique para ver os assuntos atrasados">
        <div class="rev-anki-card-top">
          <span class="rev-anki-card-count delayed">${atrasadosList.length}</span>
          <span class="rev-anki-card-badge delayed">Atrasados</span>
        </div>
        <div class="rev-anki-card-label">Assuntos Atrasados</div>
        <div class="rev-anki-card-sub">Vencidos no calendário de retenção</div>
      </div>
    </div>
  `;

  // 2. TABELA DE DECKS POR DISCIPLINA (ANKI STYLE)
  let deckRowsHTML = "";
  discEntries.forEach((entry) => {
    const isExpanded = expandedDeckDisciplines.has(entry.id);
    const toggleIcon = isExpanded ? "▾" : "▸";

    deckRowsHTML += `
      <tr class="rev-anki-deck-row" onclick="window.__toggleAnkiDiscipline('${entry.id}')" title="Clique na linha para ${isExpanded ? 'recolher' : 'expandir'} os assuntos">
        <td>
          <button class="rev-deck-toggle-btn" onclick="event.stopPropagation(); window.__toggleAnkiDiscipline('${entry.id}')" title="${isExpanded ? 'Recolher assuntos' : 'Expandir assuntos'}">
            ${toggleIcon}
          </button>
          <span class="rev-clickable-link" onclick="event.stopPropagation(); window.__openDisciplineDetail('${entry.concursoId}', '${entry.id}')" title="Clique para gerenciar a disciplina ${escHtml(entry.name)}">
            ${escHtml(entry.name)}
          </span>
        </td>
        <td>
          <span class="${entry.novos.length > 0 ? 'anki-num-new' : 'anki-num-zero'}">${entry.novos.length}</span>
        </td>
        <td>
          <span class="${entry.atrasados.length > 0 ? 'anki-num-delayed' : 'anki-num-zero'}">${entry.atrasados.length}</span>
        </td>
        <td>
          <span class="${entry.devidos.length > 0 ? 'anki-num-due' : 'anki-num-zero'}">${entry.devidos.length}</span>
        </td>
        <td>
          <strong>${entry.all.length}</strong>
        </td>
      </tr>
    `;

    if (isExpanded) {
      deckRowsHTML += `
        <tr style="background:rgba(0,0,0,0.22);">
          <td colspan="5" style="padding:0;text-align:left;">
            <div style="border-left:3px solid var(--primary);margin:4px 0 8px 16px;background:rgba(255,255,255,0.015);border-radius:0 8px 8px 0;">
              ${entry.all.map((item, idx) => renderQueueSubjectRow(item, idx + 1)).join("")}
            </div>
          </td>
        </tr>
      `;
    }
  });

  const deckTableHTML = `
    <div class="rev-anki-deck-section">
      <div class="rev-anki-deck-container">
        <table class="rev-anki-deck-table">
          <thead>
            <tr>
              <th>Disciplina</th>
              <th title="Assuntos novos aguardando primeira revisão">Novos</th>
              <th title="Assuntos com data de revisão atrasada">Atrasados</th>
              <th title="Assuntos com data para revisão hoje">Devidos</th>
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            ${deckRowsHTML}
            <tr class="rev-anki-deck-row deck-row-total">
              <td>Total Geral</td>
              <td><span class="${novosList.length > 0 ? 'anki-num-new' : 'anki-num-zero'}">${novosList.length}</span></td>
              <td><span class="${atrasadosList.length > 0 ? 'anki-num-delayed' : 'anki-num-zero'}">${atrasadosList.length}</span></td>
              <td><span class="${devidosList.length > 0 ? 'anki-num-due' : 'anki-num-zero'}">${devidosList.length}</span></td>
              <td><strong>${todayCandidates.length}</strong></td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  `;

  // 3. BARRA DE CONTROLE DE EXPANSÃO
  const expandBarHTML = `
    <div class="rev-anki-expand-bar">
      <div class="fs12 text-2">
        ${
          queueSummaryExpanded
            ? `Mostrando assuntos organizados por categoria. Escolha qualquer assunto para revisar.`
            : `Exibindo síntese do dia. Expanda para escolher um assunto específico para revisar.`
        }
      </div>
      <button class="rev-anki-expand-btn" onclick="window.__toggleQueueSummaryExpand()">
        <span>${queueSummaryExpanded ? "Recolher Assuntos" : "Expandir Assuntos por Categoria"}</span>
      </button>
    </div>
  `;

  // 4. SEÇÕES DE CATEGORIAS EXPANDIDAS (ATRASADOS / DEVIDOS / NOVOS)
  let categoriesHTML = "";
  if (queueSummaryExpanded) {
    let atrasadosBlock = "";
    if (atrasadosList.length > 0) {
      const isOpen = expandedCategories.atrasados !== false;
      atrasadosBlock = `
        <div class="rev-anki-cat-block" id="anki-cat-atrasados">
          <div class="rev-anki-cat-header" onclick="window.__toggleQueueCategory('atrasados')">
            <div class="rev-anki-cat-title">
              <span class="anki-cat-dot dot-delayed"></span>
              <span>Assuntos Atrasados (${atrasadosList.length})</span>
              <span class="fs11 text-3" style="font-weight:400;margin-left:6px;">— data de revisão vencida</span>
            </div>
            <span class="rev-anki-cat-arrow ${isOpen ? 'open' : ''}">▼</span>
          </div>
          ${isOpen ? `<div class="rev-anki-cat-items">${atrasadosList.map((item, idx) => renderQueueSubjectRow(item, idx + 1)).join("")}</div>` : ""}
        </div>
      `;
    }

    let devidosBlock = "";
    if (devidosList.length > 0) {
      const isOpen = expandedCategories.devidos !== false;
      devidosBlock = `
        <div class="rev-anki-cat-block" id="anki-cat-devidos">
          <div class="rev-anki-cat-header" onclick="window.__toggleQueueCategory('devidos')">
            <div class="rev-anki-cat-title">
              <span class="anki-cat-dot dot-due"></span>
              <span>Assuntos Devidos para Hoje (${devidosList.length})</span>
              <span class="fs11 text-3" style="font-weight:400;margin-left:6px;">— agendados para hoje</span>
            </div>
            <span class="rev-anki-cat-arrow ${isOpen ? 'open' : ''}">▼</span>
          </div>
          ${isOpen ? `<div class="rev-anki-cat-items">${devidosList.map((item, idx) => renderQueueSubjectRow(item, idx + 1)).join("")}</div>` : ""}
        </div>
      `;
    }

    let novosBlock = "";
    if (novosList.length > 0) {
      const isOpen = expandedCategories.novos !== false;
      novosBlock = `
        <div class="rev-anki-cat-block" id="anki-cat-novos">
          <div class="rev-anki-cat-header" onclick="window.__toggleQueueCategory('novos')">
            <div class="rev-anki-cat-title">
              <span class="anki-cat-dot dot-novo"></span>
              <span>Assuntos Novos (${novosList.length})</span>
              <span class="fs11 text-3" style="font-weight:400;margin-left:6px;">— prontos para a 1ª revisão</span>
            </div>
            <span class="rev-anki-cat-arrow ${isOpen ? 'open' : ''}">▼</span>
          </div>
          ${isOpen ? `<div class="rev-anki-cat-items">${novosList.map((item, idx) => renderQueueSubjectRow(item, idx + 1)).join("")}</div>` : ""}
        </div>
      `;
    }

    categoriesHTML = `
      <div class="rev-anki-categories-wrapper">
        ${atrasadosBlock}
        ${devidosBlock}
        ${novosBlock}
      </div>
    `;
  }

  return `
    <div class="rev-anki-summary-container">
      ${cardsHTML}
      ${deckTableHTML}
      ${expandBarHTML}
      ${categoriesHTML}
    </div>
  `;
}

// ══════════════════════════════════════════════
// TODAY'S QUEUE SECTION (APENAS ASSUNTOS PARA HOJE)
// ══════════════════════════════════════════════

function buildTodayQueueSection(
  todayCandidates,
  queueType = "normal",
  totalAcervoCount = 0,
) {
  const queueTitle =
    queueType === "priority"
      ? "Fila Prioritária de Hoje"
      : "Fila Normal de Hoje";

  const subTab = queueSubTabMap[queueType] || "resumo";

  let bodyHTML = "";

  if (!todayCandidates || todayCandidates.length === 0) {
    bodyHTML = `
      <div style="text-align:center;padding:36px 16px;color:var(--text-2);">
        <div class="fs14 font-semibold text-1 mb4">Nenhum assunto pendente para revisão hoje!</div>
        <div class="fs12 text-3 mb16">Todos os assuntos desta fila estão com a retenção biológica em dia e agendados para datas futuras.</div>
        <button class="btn-banco-assuntos" onclick="window.__openBancoAssuntos()" title="Acessar acervo completo do Banco de Assuntos">
          Banco de assuntos
        </button>
      </div>
    `;
  } else if (subTab === "resumo") {
    bodyHTML = buildAnkiSummarySection(todayCandidates, queueType);
  } else {
    // Tabela completa da fila
    const rows = todayCandidates
      .map((item, idx) => renderQueueSubjectRow(item, idx + 1))
      .join("");

    bodyHTML = `
      <div class="rev-queue-list">
        ${rows}
      </div>
    `;
  }

  return `
    <div class="card mb20">
      <div class="card-header flex items-center justify-between flex-wrap gap10">
        <div class="flex items-center gap12 flex-wrap">
          <span style="font-weight:700;font-size:14px;color:var(--text);">
            ${queueTitle} (${todayCandidates.length})
          </span>
          <div class="rev-queue-nav-tabs">
            <button class="rev-queue-tab-btn ${subTab === "resumo" ? "active" : ""}" onclick="window.__setQueueSubTab('${queueType}', 'resumo')" title="Visão sintética estilo Anki">
              Resumo
            </button>
            <button class="rev-queue-tab-btn ${subTab === "tabela" ? "active" : ""}" onclick="window.__setQueueSubTab('${queueType}', 'tabela')" title="Tabela completa com todos os assuntos agendados">
              Tabela da Fila
            </button>
          </div>
        </div>
        <button class="btn-banco-assuntos" onclick="window.__openBancoAssuntos()" title="Acessar acervo completo do Banco de Assuntos">
          Banco de assuntos
        </button>
      </div>
      ${bodyHTML}
    </div>
  `;
}

// ══════════════════════════════════════════════
// TELA: BANCO DE ASSUNTOS COMPLETO
// ══════════════════════════════════════════════

function buildBancoAssuntosScreen(
  concurso,
  currentTab,
  allCandidates,
  todayCandidates,
  futureCandidates,
) {
  const isPriority = currentTab === "priority";
  const q = bancoSearchQuery.toLowerCase().trim();

  let filtered = allCandidates;
  if (bancoFilter === "due") {
    filtered = todayCandidates;
  } else if (bancoFilter === "future") {
    filtered = futureCandidates;
  }

  if (q) {
    filtered = filtered.filter(
      (item) =>
        item.subjectName.toLowerCase().includes(q) ||
        item.disciplineName.toLowerCase().includes(q) ||
        item.concursoName.toLowerCase().includes(q) ||
        (item.subjectTags || []).some((t) => t.toLowerCase().includes(q)) ||
        (item.disciplineTags || []).some((t) => t.toLowerCase().includes(q)),
    );
  }

  const rows = filtered
    .map((item, idx) => {
      const rank = idx + 1;
      const tempClass =
        item.temperature === "hot"
          ? "hot"
          : item.temperature === "warm"
            ? "warm"
            : "cold";
      const retPercent = Math.round(item.retrievability * 100);
      const retColor =
        retPercent < 80
          ? "var(--danger)"
          : retPercent < 90
            ? "var(--warning)"
            : "var(--success)";
      const errorPercent = Math.round(item.difficulty * 100);

      let dateBadge = "";
      if (item.nextReview) {
        const diff = item.daysUntilNextReview;
        if (diff !== null && diff < 0) {
          dateBadge = `<span class="rev-date-pill rev-date-pill-due">⚠️ ${item.nextReviewFormatted}</span>`;
        } else if (diff === 0) {
          dateBadge = `<span class="rev-date-pill rev-date-pill-today">🔥 ${item.nextReviewFormatted}</span>`;
        } else {
          dateBadge = `<span class="rev-date-pill rev-date-pill-future">🗓️ ${item.nextReviewFormatted}</span>`;
        }
      } else if (item.lastDate || (item.fsrs?.reps || 0) > 0) {
        dateBadge = `<span class="rev-date-pill rev-date-pill-due">⚠️ Pendente de agendamento</span>`;
      } else {
        dateBadge = `<span class="rev-date-pill rev-date-pill-new">Novo / Não revisado</span>`;
      }

      let tipoBadge = "";
      if (item.tipo === "novo") {
        tipoBadge = `<span class="pill pill-novo">Novo</span>`;
      } else if (item.tipo === "atrasado") {
        tipoBadge = `<span class="pill pill-atrasado">Atrasado</span>`;
      } else {
        tipoBadge = `<span class="pill pill-em-revisao">Em revisão</span>`;
      }

      return `
      <div class="rev-queue-row">
        <div class="rev-queue-rank">${rank}</div>
        <div class="rev-queue-btn-col">
          <button class="btn btn-xs btn-primary rev-btn-revisar" onclick="window.__openExecuteReviewModal('${item.concursoId}', '${item.disciplineId}', '${item.subjectId}')" title="Revisar agora e recalcular FSRS">
            Revisar
          </button>
        </div>
        <div class="rev-queue-main">
          <div class="flex items-center gap8 flex-wrap">
            <div class="rev-queue-title rev-clickable-link" onclick="window.__openSubjectDetail('${item.concursoId}', '${item.disciplineId}', '${item.subjectId}', 'revisao')" title="Clique para gerenciar o assunto ${escHtml(item.subjectName)}">
              ${escHtml(item.subjectName)}
              ${item.parentSubjectName ? `<span class="fs11 text-3" style="font-weight:400;margin-left:5px;">(${escHtml(item.parentSubjectName)})</span>` : ""}
            </div>
            ${
              item.subjectTags && item.subjectTags.length > 0
                ? `<div class="papirei-tag-list" style="margin-left:6px;">
                  ${item.subjectTags.map((t) => `<span class="papirei-tag-subject">🏷️ ${escHtml(t)}</span>`).join("")}
                 </div>`
                : ""
            }
          </div>
          <div class="rev-queue-sub flex items-center gap6 flex-wrap">
            <span class="rev-sub-discipline rev-clickable-link" onclick="window.__openDisciplineDetail('${item.concursoId}', '${item.disciplineId}')" title="Clique para gerenciar a disciplina ${escHtml(item.disciplineName)}">
              ${escHtml(item.disciplineName)}
            </span>
            <span class="rev-sub-dot">·</span>
            <span class="rev-sub-group">📁 ${escHtml(item.concursoName)}</span>
            ${
              item.disciplineTags && item.disciplineTags.length > 0
                ? `<div class="papirei-tag-list" style="margin-left:6px;">
                  ${item.disciplineTags.map((t) => `<span class="papirei-tag">🏷️ ${escHtml(t)}</span>`).join("")}
                 </div>`
                : ""
            }
          </div>
        </div>
        <div class="rev-queue-metric rev-queue-type-metric" title="Classificação do assunto no fluxo de repetição espaçada">
          <span class="fs11 text-3">Tipo</span>
          ${tipoBadge}
        </div>
        <div class="rev-queue-metric" title="Próxima data de revisão agendada no FSRS">
          <span class="fs11 text-3">Próxima Revisão</span>
          ${dateBadge}
        </div>
        <div class="rev-queue-metric" title="Retenção biológica estimada">
          <span class="fs11 text-3">Retenção</span>
          <strong style="color:${retColor};font-size:13px;">${retPercent}%</strong>
        </div>
        <div class="rev-queue-metric" title="Taxa de erro nas questões">
          <span class="fs11 text-3">Erro</span>
          <strong style="font-size:13px;">${errorPercent}%</strong>
        </div>
        <div class="rev-queue-score" title="Score final do algoritmo Osíris">
          <span class="fs11 text-3">Score</span>
          <strong style="color:var(--primary-text);font-size:14px;">${item.tipo === "novo" || item.isNew || !item.score ? "—" : item.score}</strong>
        </div>
        <div class="rev-queue-metric rev-queue-temp-metric" title="Temperatura no Ciclo de Estudos">
          <span class="fs11 text-3">Temperatura</span>
          <span class="rev-temp-badge temp-${tempClass}-badge">${TEMP_LABELS[item.temperature] || "🔵 Fria"}</span>
        </div>
      </div>
    `;
    })
    .join("");

  const titleText = isPriority
    ? "⭐ Banco de Assuntos — Modo Prioridade"
    : "📚 Banco de Assuntos — Fila Normal";

  return `
    <div class="animate-float-in">
      <div class="rev-banco-hero">
        <div>
          <button class="btn btn-sm btn-ghost mb8" onclick="window.__closeBancoAssuntos()" style="padding-left:0;">
            ← Voltar para Revisão Ativa
          </button>
          <div class="page-title" style="margin-bottom:4px;">${titleText}</div>
          <div class="page-sub">
            Acervo completo de <strong>${allCandidates.length} assuntos</strong> em <strong>${escHtml(concurso.name)}</strong>. Revise qualquer assunto antecipadamente para recalcular o FSRS.
          </div>
        </div>
        <div class="flex items-center gap8">
          <button class="btn btn-sm btn-ghost" onclick="window.__openRevisaoConfigModal()" style="display:inline-flex;align-items:center;gap:6px;">
            ${icon('config', { size: 14 })} Configurações
          </button>
        </div>
      </div>

      <div class="card mb20">
        <div class="card-body" style="padding:16px 20px;">
          <div class="flex items-center justify-between gap12 flex-wrap">
            <input type="text" class="form-input" id="banco-search-input" placeholder="🔍 Buscar assunto, disciplina ou tag..."
              value="${escHtml(bancoSearchQuery)}" style="margin-bottom:0;flex:1;min-width:240px;"
              oninput="window.__searchBancoAssuntos(this.value)">

            <div class="flex items-center gap6 flex-wrap">
              <button class="btn btn-xs ${bancoFilter === "all" ? "btn-primary" : "btn-ghost"}" onclick="window.__setBancoFilter('all')" style="border-radius:var(--radius-full);">
                Todos (${allCandidates.length})
              </button>
              <button class="btn btn-xs ${bancoFilter === "due" ? "btn-primary" : "btn-ghost"}" onclick="window.__setBancoFilter('due')" style="border-radius:var(--radius-full);">
                Pendentes/Hoje (${todayCandidates.length})
              </button>
              <button class="btn btn-xs ${bancoFilter === "future" ? "btn-primary" : "btn-ghost"}" onclick="window.__setBancoFilter('future')" style="border-radius:var(--radius-full);">
                Agendados Futuros (${futureCandidates.length})
              </button>
            </div>
          </div>
        </div>
      </div>

      <div class="card mb20">
        <div class="card-header flex items-center justify-between">
          <span style="display:flex;align-items:center;gap:8px;">
            <span>📋</span> Listagem do Acervo (${filtered.length} ${filtered.length === 1 ? "assunto" : "assuntos"})
          </span>
          <span class="fs12 text-3">Clique em <strong>Revisar</strong> para atualizar a retenção a partir de hoje</span>
        </div>
        <div class="rev-queue-list">
          ${rows || '<div class="empty-state">Nenhum assunto encontrado para os filtros selecionados.</div>'}
        </div>
      </div>
    </div>
  `;
}

// ══════════════════════════════════════════════
// MODALS (EXECUÇÃO DE REVISÃO E AVALIAÇÃO FSRS)
// ══════════════════════════════════════════════

function openExecuteReviewModal(concursoId, disciplineId, subjectId, isHero = false) {
  const conc = getConcursoById(concursoId);
  if (!conc) return toast("Grupo não encontrado", "error");

  const disc = (conc.disciplines || []).find((d) => d.id === disciplineId);
  if (!disc) return toast("Disciplina não encontrada", "error");

  const subject = (disc.subjects || []).find((s) => s.id === subjectId);
  if (!subject) return toast("Assunto não encontrado", "error");

  // Captura se o assunto sendo aberto é a recomendação principal do Card Hero
  const currentRecs = getTodayRecommendations(concursoId, currentTab);
  const isPrimary = Boolean(
    isHero || (currentRecs?.primary && currentRecs.primary.subjectId === subjectId),
  );
  modalReviewContext = {
    isSuggestedPrimary: isPrimary,
    subjectId,
    disciplineId,
    concursoId,
  };

  const discTemplate = getTemplateForDiscipline(disc);
  const reqRet = discTemplate.requestRetention || 0.9;
  const maxInterval = discTemplate.maxInterval || 365;
  const fsrsWeights = discTemplate.fsrsWeights || DEFAULT_FSRS_WEIGHTS;
  const intervals = previewIntervals(subject.fsrs, reqRet, maxInterval, undefined, fsrsWeights);

  const againDays = intervals[RATING.AGAIN].interval;
  const hardDays = intervals[RATING.HARD].interval;
  const goodDays = intervals[RATING.GOOD].interval;
  const easyDays = intervals[RATING.EASY].interval;

  const parentSub = subject.parentId
    ? (disc.subjects || []).find((s) => s.id === subject.parentId)
    : null;
  const discTags = (disc.tags || [])
    .map((t) => `<span class="rev-modal-tag-light">🏷️ ${escHtml(t)}</span>`)
    .join("");
  const subTags = (subject.tags || [])
    .map((t) => `<span class="rev-modal-tag-light">🏷️ ${escHtml(t)}</span>`)
    .join("");

  openModal(
    `
    <div class="modal-title" style="font-size:16px;text-align:center;margin-bottom:14px;">Sessão de Revisão Ativa</div>

    <!-- Flashcard: Destaque Principal do Assunto com Caminho no Canto Superior Esquerdo (~50% Modal) -->
    <div class="rev-modal-flashcard" id="rev-modal-flashcard">
      <div class="rev-flashcard-breadcrumb">
        <span class="rev-breadcrumb-group">📁 ${escHtml(conc.name)}</span>
        <span class="rev-breadcrumb-slash">/</span>
        <span class="rev-breadcrumb-disc">${escHtml(disc.name)}</span>
        ${parentSub ? `<span class="rev-breadcrumb-slash">/</span><span class="rev-breadcrumb-disc" style="color:#64748b;font-weight:600;">${escHtml(parentSub.name)}</span>` : ""}
        ${discTags ? `<span class="rev-breadcrumb-tags">${discTags}</span>` : ""}
      </div>
      <div class="rev-flashcard-center">
        <h2 class="rev-modal-flashcard-title">${escHtml(subject.name)}</h2>
        ${subTags ? `<div class="flex items-center justify-center gap6 flex-wrap mt8">${subTags}</div>` : ""}
      </div>
    </div>

    <!-- Zona de Ação da Avaliação -->
    <div class="rev-modal-action-zone" id="rev-modal-action-zone">
      <!-- 1. Botão Inicial Azul: Avaliar assunto -->
      <div id="rev-modal-initial-btn">
        <button class="btn-avaliar-assunto" onclick="window.__revealEvaluationButtons()">
          <span>📝</span> Avaliar assunto
        </button>
      </div>

      <!-- 2. Botões de Avaliação FSRS (Estilo Reservado RemNote / Cores Foscas) -->
      <div id="rev-modal-ratings-container" style="display:none;" class="animate-float-in">
        <div class="fs11 font-bold text-3 mb8" style="text-align:center;letter-spacing:0.04em;text-transform:uppercase;">
          Como foi sua fixação desse conteúdo?
        </div>
        <div class="rev-rating-grid">
          <button class="rev-rating-btn rev-rating-again" onclick="window.__submitReviewRating('${concursoId}', '${disciplineId}', '${subjectId}', ${RATING.AGAIN})">
            <span class="rev-rating-icon">✕</span>
            <div class="rev-rating-top">Errei</div>
            <div class="rev-rating-interval">${againDays}d</div>
          </button>

          <button class="rev-rating-btn rev-rating-hard" onclick="window.__submitReviewRating('${concursoId}', '${disciplineId}', '${subjectId}', ${RATING.HARD})">
            <span class="rev-rating-icon">◐</span>
            <div class="rev-rating-top">Difícil</div>
            <div class="rev-rating-interval">${hardDays}d</div>
          </button>

          <button class="rev-rating-btn rev-rating-good" onclick="window.__submitReviewRating('${concursoId}', '${disciplineId}', '${subjectId}', ${RATING.GOOD})">
            <span class="rev-rating-icon">✦</span>
            <div class="rev-rating-top">Bom</div>
            <div class="rev-rating-interval">${goodDays}d</div>
          </button>

          <button class="rev-rating-btn rev-rating-easy" onclick="window.__submitReviewRating('${concursoId}', '${disciplineId}', '${subjectId}', ${RATING.EASY})">
            <span class="rev-rating-icon">◎</span>
            <div class="rev-rating-top">Fácil</div>
            <div class="rev-rating-interval">${easyDays}d</div>
          </button>
        </div>
      </div>

      <!-- 3. Controles Pós-Avaliação (Desfazer / Concluir) -->
      <div id="rev-modal-concluded-actions" style="display:none;"></div>
    </div>

    <!-- Janelas Inferiores Lado a Lado (Frente do Cartão) -->
    <div class="rev-modal-lower-panels" id="rev-modal-lower-panels">
      <!-- Janela Esquerda: Cronômetro de Sessão Aprimorado (Livre / Slot / Manual) -->
      <div class="rev-modal-timer-box" id="rev-modal-timer-box">
        <div class="flex items-center justify-between gap4 mb4" style="border-bottom:1px solid rgba(255,255,255,0.05);padding-bottom:6px;">
          <span class="fs11 font-semibold text-2 flex items-center gap4">⏱️ <span>Cronômetro</span></span>
          <div class="rev-timer-mode-pills">
            <button type="button" class="rev-timer-pill active" id="btn-timer-mode-stopwatch" onclick="window.__switchModalTimerMode('stopwatch')" title="Cronômetro livre progressivo (estilo Toggl, 00:00 ➔ ...)">▲ Livre</button>
            <button type="button" class="rev-timer-pill" id="btn-timer-mode-countdown" onclick="window.__switchModalTimerMode('countdown')" title="Temporizador de slot Pomodoro (contagem regressiva)">▼ Slot</button>
            <button type="button" class="rev-timer-pill" id="btn-timer-mode-manual" onclick="window.__switchModalTimerMode('manual')" title="Digitar tempo manualmente (ex: 65 min do Toggl)">✏️ Manual</button>
          </div>
        </div>

        <!-- Visualização Digital (Stopwatch ou Countdown) -->
        <div id="rev-timer-digits-view">
          <div class="rev-modal-timer-digits" id="modal-timer-display">00:00</div>
          <div class="fs10 text-3 text-center mb6" id="modal-timer-sublabel">Não iniciado · opcional</div>
          
          <div class="flex gap4 justify-center flex-wrap" id="rev-timer-controls-stopwatch">
            <button type="button" class="btn btn-xs btn-primary" id="btn-timer-toggle" onclick="window.__toggleModalTimer()">▶ Iniciar</button>
            <button type="button" class="btn btn-xs btn-secondary" id="btn-timer-save-sw" onclick="window.__saveModalTimer()" style="font-weight:700;display:none;">✓ Salvar Tempo</button>
            <button type="button" class="btn btn-xs btn-ghost" onclick="window.__resetModalTimer()">Reset</button>
          </div>

          <div class="flex gap4 justify-center flex-wrap" id="rev-timer-controls-countdown" style="display:none;">
            <button type="button" class="btn btn-xs btn-primary" id="btn-timer-toggle-cd" onclick="window.__toggleModalTimer()">▶ Iniciar</button>
            <button type="button" class="btn btn-xs btn-secondary" id="btn-timer-save-cd" onclick="window.__saveModalTimer()" style="font-weight:700;display:none;">✓ Salvar Tempo</button>
            <button type="button" class="btn btn-xs btn-ghost" onclick="window.__addModalTimer(5)">+5m</button>
            <button type="button" class="btn btn-xs btn-ghost" onclick="window.__addModalTimer(10)">+10m</button>
            <button type="button" class="btn btn-xs btn-ghost" onclick="window.__resetModalTimer()">Reset</button>
          </div>
        </div>

        <!-- Visualização de Tempo Salvo / Confirmado (Estilo Questões Salvas) -->
        <div id="rev-timer-saved-view" style="display:none;" class="animate-float-in">
          <div class="fs11 font-bold mb4" style="color:var(--success);display:flex;align-items:center;justify-content:center;gap:4px;">
            <span>✓ Tempo salvo com sucesso!</span>
          </div>
          <div class="fs15 font-mono fw700 text-center mb4" id="rev-timer-saved-summary" style="color:var(--primary-text);">
            0 min
          </div>
          <div class="fs10 text-3 text-center mb6">
            Pronto para ser registrado na finalização
          </div>
          <div class="flex gap4 justify-center">
            <button type="button" class="btn btn-xs btn-ghost" onclick="window.__editModalTimer()" style="padding:2px 8px;font-size:10.5px;">
              ✏️ Continuar / Ajustar
            </button>
          </div>
        </div>

        <!-- Visualização de Entrada Manual -->
        <div id="rev-timer-manual-view" style="display:none;">
          <div class="flex items-center gap6 my8 justify-center">
            <input type="number" id="rev-manual-timer-input" min="0" max="999" placeholder="Ex: 65" class="form-input" style="width:75px;text-align:center;font-weight:700;font-size:15px;font-family:var(--mono);padding:4px 6px;margin-bottom:0;">
            <span class="fs12 fw600 text-2">minutos</span>
          </div>
          <div class="flex gap4 justify-center">
            <button type="button" class="btn btn-xs btn-secondary" onclick="window.__confirmModalManualTimer()" style="font-weight:700;padding:3px 10px;">✓ Salvar Tempo</button>
            <button type="button" class="btn btn-xs btn-ghost" onclick="window.__switchModalTimerMode('stopwatch')">Voltar</button>
          </div>
          <div class="fs10 text-3 text-center mt6" id="rev-manual-timer-status">Informe o tempo se você cronometrou no Toggl ou celular.</div>
        </div>
      </div>

      <!-- Janela Direita: Questões Resolvidas Compacta -->
      <div class="rev-modal-question-box" id="rev-modal-question-box">
        <div class="fs11 font-semibold text-1 mb4 flex items-center justify-between">
          <span>📊 Questões (Opcional)</span>
        </div>

        <div id="rev-questions-form">
          <div style="margin-bottom:4px;">
            <label class="form-label fs10" style="margin-bottom:2px;">Total Questões</label>
            <input type="number" id="rev-stat-total" min="0" placeholder="Ex: 10" class="form-input" style="padding:4px 8px;font-size:12px;margin-bottom:0;" oninput="window.__calcRevErrorRate()">
          </div>
          <div style="margin-bottom:6px;">
            <label class="form-label fs10" style="margin-bottom:2px;">Acertos</label>
            <input type="number" id="rev-stat-correct" min="0" placeholder="Ex: 8" class="form-input" style="padding:4px 8px;font-size:12px;margin-bottom:0;" oninput="window.__calcRevErrorRate()">
          </div>
          <button type="button" id="btn-save-questions" class="btn btn-xs btn-secondary" onclick="window.__confirmModalQuestions()" style="width:100%;font-weight:700;padding:4px 8px;">
            ✓ Confirmar Questões
          </button>
        </div>

        <div id="rev-questions-saved-view" style="display:none;" class="animate-float-in">
          <div class="fs11 font-bold mb4" style="color:var(--success);display:flex;align-items:center;gap:4px;">
            <span>✓ Informações salvas com sucesso!</span>
          </div>
          <div class="fs11 text-2 mb6" id="rev-questions-saved-summary">
            0 questões
          </div>
          <button type="button" class="btn btn-xs btn-ghost" onclick="window.__editModalQuestions()" style="padding:2px 8px;font-size:10.5px;">
            ✏️ Editar questões
          </button>
        </div>
      </div>
    </div>

    <!-- Painel de Resumo da Sessão (Verso do Cartão - Substitui as Janelas Inferiores) -->
    <div id="rev-modal-session-summary-panel" style="display:none;"></div>

    <div class="modal-actions" style="margin-top:12px;">
      <button class="btn btn-sm" data-modal-close onclick="window.__closeModal()">Fechar</button>
    </div>
  `,
    { className: "modal-revisao" },
  );

  // Initialize timer and session for modal
  modalSavedQuestionStats = null;
  initModalTimer(discTemplate.slotMinutes || 40);
}

// ══════════════════════════════════════════════
// MODAL: SELETOR DE ASSUNTOS PRIORITÁRIOS
// ══════════════════════════════════════════════

function openPriorityPickerModal() {
  const selectedConcId =
    S.revisaoConfig?.selectedConcursoId || (S.concursos && S.concursos[0]?.id);
  const conc = getConcursoById(selectedConcId);
  if (!conc) return toast("Grupo não encontrado", "error");

  const disciplines = conc.disciplines || [];

  // Temporary selected set in window com todos os assuntos marcados como prioridade pelo usuário
  window.__tempPrioritySet = new Set();
  disciplines.forEach((d) => {
    (d.subjects || []).forEach((s) => {
      if (s.isPriority) window.__tempPrioritySet.add(s.id);
    });
  });

  function renderPickerBody(searchQuery = "") {
    const q = searchQuery.toLowerCase().trim();

    const discCards = disciplines
      .map((disc) => {
        const subjects = disc.subjects || [];
        const parentIds = new Set(
          subjects.map((s) => s.parentId).filter(Boolean),
        );
        const subjectMap = new Map(subjects.map((s) => [s.id, s]));

        // Todos os assuntos agendáveis da disciplina (folhas: subtópicos ou assuntos sem subtópicos)
        const schedulableSubjects = subjects.filter(
          (s) => !parentIds.has(s.id),
        );

        const filteredSubjects = schedulableSubjects.filter((s) => {
          if (!q) return true;
          const parentName =
            s.parentId && subjectMap.get(s.parentId)
              ? subjectMap.get(s.parentId).name
              : "";
          return (
            s.name.toLowerCase().includes(q) ||
            disc.name.toLowerCase().includes(q) ||
            parentName.toLowerCase().includes(q)
          );
        });

        if (filteredSubjects.length === 0) return "";

        const allChecked =
          filteredSubjects.length > 0 &&
          filteredSubjects.every((s) => window.__tempPrioritySet.has(s.id));

        const subRows = filteredSubjects
          .map((sub) => {
            const checked = window.__tempPrioritySet.has(sub.id)
              ? "checked"
              : "";
            const parentSub = sub.parentId
              ? subjectMap.get(sub.parentId)
              : null;
            const isFinished = Boolean(sub.finished);
            const statusBadge = isFinished
              ? `<span class="pill pill-done" style="font-size:10px;padding:2px 7px;font-weight:600;" title="Finalizado — ativo na Fila Prioritária de revisão">✓ Finalizado</span>`
              : `<span class="pill pill-pending" style="font-size:10px;padding:2px 7px;font-weight:600;" title="Em andamento — entrará na Fila Prioritária assim que for finalizado no grupo">⏳ Em andamento</span>`;

            return `
          <label class="rev-priority-sub-item">
            <input type="checkbox" data-sub-id="${sub.id}" ${checked} onchange="window.__toggleTempPriority('${sub.id}', this.checked)">
            <span style="font-size:13px;color:var(--text);flex:1;">
              <strong>${escHtml(sub.name)}</strong>
              ${parentSub ? `<span class="fs11 text-3" style="margin-left:5px;font-weight:400;">(${escHtml(parentSub.name)})</span>` : ""}
            </span>
            ${statusBadge}
            ${
              sub.tags && sub.tags.length > 0
                ? `<div class="papirei-tag-list" style="margin-left:6px;">
                  ${sub.tags.map((t) => `<span class="papirei-tag-subject">🏷️ ${escHtml(t)}</span>`).join("")}
                 </div>`
                : ""
            }
          </label>
        `;
          })
          .join("");

        return `
        <div class="rev-priority-disc-box">
          <div class="rev-priority-disc-header">
            <span style="font-weight:600;font-size:13px;color:var(--primary-text);">${escHtml(disc.name)}</span>
            <div class="flex items-center gap8">
              <button type="button" class="btn btn-xs btn-ghost" onclick="window.__toggleDiscAllPriority('${disc.id}', ${!allChecked})">
                ${allChecked ? "Desmarcar Todos" : "Marcar Todos"}
              </button>
            </div>
          </div>
          <div>
            ${subRows}
          </div>
        </div>
      `;
      })
      .filter(Boolean)
      .join("");

    let activeInQueue = 0;
    disciplines.forEach((d) => {
      (d.subjects || []).forEach((s) => {
        if (window.__tempPrioritySet.has(s.id) && s.finished) activeInQueue++;
      });
    });
    const totalSelected = window.__tempPrioritySet.size;
    const countBadge = `<span class="pill pill-primary">${activeInQueue} ativo${activeInQueue !== 1 ? "s" : ""} na fila (${totalSelected} selecionado${totalSelected !== 1 ? "s" : ""})</span>`;

    return `
      <div class="modal-title">⭐ Gerenciar Fila Prioritária</div>
      <div class="modal-sub" style="line-height:1.5;">
        Selecione os assuntos de <strong>${escHtml(conc.name)}</strong> que devem compor a Fila Prioritária.<br>
        <span style="font-size:12px;color:var(--text-3);">💡 Somente assuntos marcados como <strong>✓ Finalizado</strong> aparecerão na fila de revisão ativa. Assuntos em andamento entrarão automaticamente assim que você finalizá-los.</span>
      </div>

      <div class="flex items-center justify-between gap12 mb12 flex-wrap">
        <input type="text" id="priority-search-input" class="form-input" placeholder="🔍 Filtrar disciplinas ou assuntos..."
          value="${escHtml(searchQuery)}" style="margin-bottom:0;flex:1;min-width:200px;"
          oninput="window.__filterPriorityPicker(this.value)">
        <div id="priority-picker-count-box">${countBadge}</div>
      </div>

      <div style="max-height: 48vh; overflow-y: auto; padding-right: 4px; margin-bottom: 16px;">
        ${discCards || '<div class="empty-state" style="padding:32px 16px;text-align:center;color:var(--text-3);font-size:13px;">Nenhum assunto encontrado para a busca.</div>'}
      </div>

      <div class="modal-actions">
        <button class="btn" data-modal-close onclick="window.__closeModal()">Cancelar</button>
        <button class="btn btn-primary" onclick="window.__savePrioritySelection('${conc.id}')">
          Salvar Fila Prioritária
        </button>
      </div>
    `;
  }

  window.__toggleTempPriority = (subId, isChecked) => {
    if (isChecked) window.__tempPrioritySet.add(subId);
    else window.__tempPrioritySet.delete(subId);
    const countBox = document.getElementById("priority-picker-count-box");
    if (countBox) {
      let activeInQueue = 0;
      disciplines.forEach((d) => {
        (d.subjects || []).forEach((s) => {
          if (window.__tempPrioritySet.has(s.id) && s.finished) activeInQueue++;
        });
      });
      const totalSelected = window.__tempPrioritySet.size;
      countBox.innerHTML = `<span class="pill pill-primary">${activeInQueue} ativo${activeInQueue !== 1 ? "s" : ""} na fila (${totalSelected} selecionado${totalSelected !== 1 ? "s" : ""})</span>`;
    }
  };

  window.__toggleDiscAllPriority = (discId, selectAll) => {
    const disc = disciplines.find((d) => d.id === discId);
    if (!disc) return;
    const parentIds = new Set(
      (disc.subjects || []).map((s) => s.parentId).filter(Boolean),
    );
    (disc.subjects || []).forEach((s) => {
      if (parentIds.has(s.id)) return;
      if (selectAll) window.__tempPrioritySet.add(s.id);
      else window.__tempPrioritySet.delete(s.id);
    });
    const searchVal =
      document.getElementById("priority-search-input")?.value || "";
    openModal(renderPickerBody(searchVal));
  };

  window.__filterPriorityPicker = (val) => {
    openModal(renderPickerBody(val));
    const input = document.getElementById("priority-search-input");
    if (input) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  };

  window.__savePrioritySelection = (concId) => {
    batchSetSubjectsPriority(concId, window.__tempPrioritySet);
    closeModal();
    renderRevisao();
    renderSidebar();
    let activeInQueue = 0;
    disciplines.forEach((d) => {
      (d.subjects || []).forEach((s) => {
        if (window.__tempPrioritySet.has(s.id) && s.finished) activeInQueue++;
      });
    });
    toast(
      `Fila Prioritária atualizada: ${activeInQueue} assunto(s) finalizado(s) ativo(s) na fila!`,
    );
  };

  openModal(renderPickerBody(""));
}

// ══════════════════════════════════════════════
// TELA DEDICADA: CONFIGURAÇÕES DO FSRS & OSÍRIS
// ══════════════════════════════════════════════

function buildFSRSSettingsScreen() {
  const templates = getRevisaoTemplates();
  const activeTpl = getActiveRevisaoTemplate();
  const slotMinutes = Number(activeTpl.slotMinutes) || 40;
  const requestRetention = Number(activeTpl.requestRetention) || 0.9;
  const maxInterval = Number(activeTpl.maxInterval) || 365;
  const fsrsWeights =
    Array.isArray(activeTpl.fsrsWeights) && activeTpl.fsrsWeights.length === 21
      ? activeTpl.fsrsWeights
      : DEFAULT_FSRS_WEIGHTS;
  const w = activeTpl.weights || { urgency: 0.5, difficulty: 0.3, relevance: 0.2 };

  const retPercent = Math.round(requestRetention * 100);
  const w3Percent = Math.round((w.urgency ?? 0.5) * 100);
  const w2Percent = Math.round((w.difficulty ?? 0.3) * 100);
  const w1Percent = Math.round((w.relevance ?? 0.2) * 100);
  const sumWeights = w1Percent + w2Percent + w3Percent;

  // Obter assuntos vinculados ao template atual para calibração e métricas
  const subjectIds = new Set();
  (S.concursos || []).forEach((c) => {
    (c.disciplines || []).forEach((d) => {
      const dTemplateId = d.revisaoTemplateId || "default";
      if (dTemplateId === activeTpl.id) {
        (d.subjects || []).forEach((s) => subjectIds.add(s.id));
      }
    });
  });

  const dataset = extractTrainingDataset(S, subjectIds);
  const recalibrationStatus = getMonthlyRecalibrationStatus(
    activeTpl.optimizedAt,
    dataset.totalReviews,
    activeTpl.optimizerStats?.reviewsAtCalibration || 0,
    dataset.predictionPairs,
  );

  return `
    <div class="animate-float-in rev-settings-container">
      <!-- Top Navigation & Header -->
      <div class="rev-banco-hero mb24" style="border-bottom:1px solid rgba(255,255,255,0.08);padding-bottom:20px;">
        <div>
          <button class="btn btn-sm btn-ghost mb8" onclick="window.__closeRevisaoConfig()" style="padding-left:0;color:var(--primary-text);font-weight:600;">
            ← Voltar para Revisão Ativa
          </button>
          <div class="page-title" style="margin-bottom:4px;font-size:24px;">Hórus — Sistema Integrado de Revisão</div>
          <div class="page-sub" style="font-size:13.5px;color:var(--text-2);">
            Ajuste os parâmetros matemáticos do algoritmo FSRS, calibração multicritério do ranking de estudos e otimização de pesos por template.
          </div>
        </div>
        <div class="flex items-center gap10 flex-wrap">
          <button class="btn btn-sm btn-ghost" onclick="window.__resetFSRSSettings()" title="Restaurar configurações recomendadas de fábrica para este template" style="border:1px solid rgba(239, 68, 68, 0.35);color:#fca5a5;">
            Restaurar Padrões
          </button>
          <button class="btn btn-sm btn-primary" onclick="window.__saveFSRSSettings()" style="box-shadow:0 4px 14px rgba(212,148,60,0.35);font-weight:700;">
            Salvar Configurações
          </button>
        </div>
      </div>

      <!-- BARRA DE GESTÃO DE TEMPLATES / PRESETS (ESTILO ANKI) -->
      <div class="rev-template-bar">
        <div class="rev-template-selector-wrap">
          <span class="rev-template-label">
            <span>⚙️ Template Ativo:</span>
          </span>
          <select id="rev-active-template-select" class="rev-template-select" onchange="window.__switchRevisaoTemplate(this.value)">
            ${templates
              .map((t) => {
                const u = getDisciplinesUsingTemplate(t.id);
                const uLabel = u.count === 1 ? "1 disciplina" : `${u.count} disciplinas`;
                return `
                <option value="${t.id}" ${t.id === activeTpl.id ? "selected" : ""}>
                  ${escHtml(t.name)} (utilizado por ${uLabel})${t.isDefault ? " [Padrão]" : ""}
                </option>
              `;
              })
              .join("")}
          </select>
        </div>

        <div class="rev-template-actions-group">
          <button type="button" class="btn btn-sm btn-primary" onclick="window.__saveFSRSSettings()" style="font-weight:700;box-shadow:0 4px 14px rgba(212,148,60,0.35);">
            💾 Salvar
          </button>
          <div style="position:relative;">
            <button type="button" id="rev-template-menu-btn" class="btn btn-sm btn-ghost" onclick="window.__toggleTemplateMenu(event)" style="border:1px solid rgba(255,255,255,0.14);font-weight:700;display:inline-flex;align-items:center;gap:4px;" title="Opções e gerenciamento do template">
              Opções ▾
            </button>
            <div id="rev-template-dropdown-menu" class="rev-template-dropdown-menu">
              <button type="button" class="rev-template-menu-item" onclick="window.__openNewTemplateModal()">
                <span>➕</span> <span>Adicionar Template</span>
              </button>
              <button type="button" class="rev-template-menu-item" onclick="window.__openCloneTemplateModal()">
                <span>📋</span> <span>Clonar Template</span>
              </button>
              <button type="button" class="rev-template-menu-item" onclick="window.__openRenameTemplateModal()">
                <span>✏️</span> <span>Renomear Template</span>
              </button>
              ${
                !activeTpl.isDefault
                  ? `
                <button type="button" class="rev-template-menu-item danger" onclick="window.__deleteCurrentTemplate()">
                  <span>🗑️</span> <span>Excluir Template</span>
                </button>
              `
                  : `
                <button type="button" class="rev-template-menu-item" style="opacity:0.4;cursor:not-allowed;" title="O Template Padrão é protegido contra exclusão" disabled>
                  <span>🔒</span> <span>Excluir Template (Protegido)</span>
                </button>
              `
              }
              <div class="rev-template-menu-divider"></div>
              <button type="button" class="rev-template-menu-item" onclick="window.__openApplyToGrupoModal()">
                <span>📚</span> <span>Aplicar a todas do Grupo...</span>
              </button>
              <button type="button" class="rev-template-menu-item" onclick="window.__openApplyToDisciplinesModal()">
                <span>🎯</span> <span>Aplicar a Disciplinas...</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- CARD 1: TARGET RETENTION -->
      <div class="rev-settings-section">
        <div class="rev-settings-title">
          <span>Target Retention (Retenção Alvo)</span>
          <span class="pill pill-primary" id="fsrs-retention-badge" style="font-size:12px;font-weight:700;">${retPercent}% Retenção</span>
        </div>
        <div class="rev-settings-desc">
          À medida que o tempo passa, a chance de você se lembrar de um assunto (<strong>retrievability</strong>) cai a uma taxa dependente da dificuldade do assunto e de há quanto tempo ele foi revisado. O Papirei colocará o assunto na sua fila de prática quando calcular que a probabilidade de retenção diminuiu até essa porcentagem.
          <br><br>
          Uma retenção alvo menor (ex: 80%) significa que você gastará menos tempo revisando, mas esquecerá mais assuntos. Valores recomendados devem ficar entre <strong>70%</strong> e <strong>97%</strong> — valores menores fariam você despender mais tempo reaprendendo tópicos esquecidos do que o tempo economizado revisando menos, e valores superiores exigiriam um volume de revisões diárias impraticável.
        </div>
        <div class="rev-settings-input-group">
          <input type="number" id="fsrs-cfg-retention" class="form-input" min="70" max="97" step="1" value="${retPercent}"
            style="width:110px;font-size:18px;font-weight:700;text-align:center;font-family:var(--mono);"
            oninput="window.__syncRetentionSlider(this.value)">
          <span class="fs16 fw700 text-2">%</span>
          <input type="range" class="form-range" id="fsrs-slider-retention" min="70" max="97" step="1" value="${retPercent}"
            style="flex:1;max-width:340px;"
            oninput="window.__syncRetentionInput(this.value)">
        </div>
      </div>

      <!-- CARD 2: MAXIMUM INTERVAL -->
      <div class="rev-settings-section">
        <div class="rev-settings-title">
          <span>Maximum Interval (Intervalo Máximo)</span>
          <span class="pill pill-pending" style="font-size:12px;font-weight:700;" id="fsrs-max-interval-badge">${maxInterval} dias</span>
        </div>
        <div class="rev-settings-desc">
          Se o intervalo calculado pelo FSRS para um assunto exceder este número de dias, ele será limitado a esse valor teto. Por exemplo, se você inserir <strong>365</strong>, todo assunto será revisado pelo menos uma vez por ano. Se você inserir <strong>45</strong>, nenhuma matéria ficará mais de 45 dias sem reciclagem ativa.
          <br><br>
          <em>Dica:</em> Quanto maior for a taxa de retenção desejada, mais repetições e estabilidade serão necessárias para que um assunto alcance o intervalo máximo configurado.
        </div>
        <div class="rev-settings-input-group">
          <input type="number" id="fsrs-cfg-max-interval" class="form-input" min="1" max="3650" step="1" value="${maxInterval}"
            style="width:130px;font-size:18px;font-weight:700;text-align:center;font-family:var(--mono);"
            oninput="document.getElementById('fsrs-max-interval-badge').innerText = (this.value || 365) + ' dias'">
          <span class="fs14 fw600 text-2">dias (days)</span>
        </div>
      </div>

      <!-- CARD 3: FSRS PARAMETER WEIGHTS & OPTIMIZATION -->
      <div class="rev-settings-section">
        <div class="rev-settings-title">
          <span>Pesos Matemáticos do FSRS v6 (DSR)</span>
          <div class="flex items-center gap6">
            <span class="pill pill-primary" style="font-size:11px;font-weight:700;">Motor FSRS v6</span>
            <span class="pill pill-done" style="font-size:11px;font-weight:700;" id="fsrs-weights-badge">21 Coeficientes DSR</span>
          </div>
        </div>
        <div class="rev-settings-desc">
          Estes parâmetros controlam quanto tempo o FSRS aguarda antes de mostrar os assuntos novamente neste template. Eles governam a curva de estabilidade inicial, o decaimento exponencial da memória, a resposta da dificuldade ($D$) e a recuperação após falhas. Podem ser otimizados pelo motor Hórus com base no histórico real dos assuntos que utilizam este template.
        </div>
        <textarea id="fsrs-cfg-weights" class="rev-settings-mono-box" rows="3" spellcheck="false"
          oninput="window.__validateFSRSWeights(this.value)">${JSON.stringify(fsrsWeights)}</textarea>

        <!-- PAINEL DE TELEMETRIA: ÚLTIMA CALIBRAÇÃO & DUPLO GATILHO -->
        <div class="rev-calibration-meta-panel" style="margin-top:14px;padding:14px 16px;background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.07);border-radius:var(--radius-lg);">
          <!-- Topo do Painel: Data do Último Ajuste e Status -->
          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:12px;padding-bottom:10px;border-bottom:1px solid rgba(255,255,255,0.05);">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span class="fs12 text-3">Última Calibração:</span>
              <strong class="fs12 font-mono text-1">${recalibrationStatus.formattedOptimizedAt ? recalibrationStatus.formattedOptimizedAt : 'Nunca realizada'}</strong>
              ${recalibrationStatus.daysSince !== null ? `<span class="fs11 text-3">(há ${recalibrationStatus.daysSince} dia${recalibrationStatus.daysSince === 1 ? '' : 's'} · base de ${recalibrationStatus.reviewsAtCalibration} revisões)</span>` : `<span class="fs11 text-3">(utilizando coeficientes padrão)</span>`}
            </div>
            <span class="pill ${recalibrationStatus.badgeClass}" style="font-size:11px;font-weight:700;">
              ${recalibrationStatus.badgeText}
            </span>
          </div>

          <!-- Duplo Gatilho de Recalibração (Temporal vs Volumétrico) -->
          <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(260px, 1fr));gap:12px;">
            <!-- Gatilho Temporal -->
            <div style="background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.05);border-radius:var(--radius-sm);padding:10px 12px;">
              <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;">
                <span class="fs11 fw700 text-2">Gatilho Temporal (Sazonal)</span>
                <span class="fs11 font-mono fw700 ${recalibrationStatus.daysSince !== null && recalibrationStatus.daysSince >= 30 ? 'text-primary' : 'text-1'}">
                  ${recalibrationStatus.daysSince !== null ? `${recalibrationStatus.daysSince}/30 dias` : '--/30 dias'}
                </span>
              </div>
              <div style="width:100%;height:4px;background:rgba(255,255,255,0.06);border-radius:99px;overflow:hidden;margin-bottom:6px;">
                <div style="width:${Math.min(100, Math.round(((recalibrationStatus.daysSince || 0) / 30) * 100))}%;height:100%;background:var(--primary);border-radius:99px;"></div>
              </div>
              <div class="fs11 text-3" style="line-height:1.35;">
                ${recalibrationStatus.daysSince !== null
                  ? (recalibrationStatus.daysSince >= 30
                      ? 'Ciclo mensal de 30 dias atingido. Recalibração recomendada para ritmo contínuo.'
                      : `Restam ~${recalibrationStatus.daysRemaining} dias para o ciclo de 30 dias (ritmo regular de estudo).`)
                  : 'Aguardando a 1ª calibração do template.'}
              </div>
            </div>

            <!-- Gatilho Volumétrico -->
            <div style="background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.05);border-radius:var(--radius-sm);padding:10px 12px;">
              <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;">
                <span class="fs11 fw700 text-2">Gatilho Volumétrico (Ritmo)</span>
                <span class="fs11 font-mono fw700 ${recalibrationStatus.reviewsSince >= 20 ? 'text-primary' : 'text-1'}">
                  ${recalibrationStatus.daysSince !== null ? `+${recalibrationStatus.reviewsSince}/20 revisões` : `${dataset.totalReviews}/30 mín.`}
                </span>
              </div>
              <div style="width:100%;height:4px;background:rgba(255,255,255,0.06);border-radius:99px;overflow:hidden;margin-bottom:6px;">
                <div style="width:${Math.min(100, Math.round(((recalibrationStatus.reviewsSince || 0) / 20) * 100))}%;height:100%;background:#10b981;border-radius:99px;"></div>
              </div>
              <div class="fs11 text-3" style="line-height:1.35;">
                ${recalibrationStatus.daysSince !== null
                  ? (recalibrationStatus.reviewsSince >= 20
                      ? '+20 revisões acumuladas em curto período. Pronto para recalibrar sem esperar 30 dias!'
                      : `Mais +${recalibrationStatus.reviewsRemaining} revisões sugerem recalibração antecipada (estudo intensivo).`)
                  : 'Necessárias 30 revisões para a 1ª calibração pessoal.'}
              </div>
            </div>
          </div>

          <!-- Rodapé com explicação e ações -->
          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-top:12px;padding-top:10px;border-top:1px solid rgba(255,255,255,0.04);">
            <div class="fs11 text-3" style="flex:1;min-width:240px;line-height:1.4;">
              O Hórus sugere recalibrar quando qualquer um dos gatilhos for atingido (a cada 30 dias ou +20 revisões). Você também tem total autonomia para recalibrar a qualquer momento.
            </div>
            <div class="flex items-center gap8 flex-wrap">
              <button type="button" class="btn btn-xs btn-ghost" onclick="window.__resetFSRSWeights()" style="border:1px solid var(--border);">
                Restaurar Padrões FSRS
              </button>
              <button type="button" class="btn btn-xs btn-ghost" onclick="window.__downloadRevlogCSV()" style="background:rgba(16,185,129,0.12);color:#6ee7b7;border:1px solid rgba(16,185,129,0.3);font-weight:600;">
                Download revlog.csv
              </button>
              <button type="button" class="btn btn-xs btn-primary" onclick="window.__openHorusOptimizerModal()" style="font-weight:700;display:inline-flex;align-items:center;gap:6px;">
                ${icon('optimizer', { size: 14 })} Otimizar Pesos com Hórus
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- CARD 4: OSÍRIS MULTI-CRITERIA CALIBRATION -->
      <div class="rev-settings-section">
        <div class="rev-settings-title">
          <span>Calibração de Pesos do Ranking Osíris</span>
          <span class="pill ${sumWeights === 100 ? "pill-primary" : "pill-alert"}" id="val-weights-sum" style="font-size:11.5px;font-weight:700;">
            Soma: ${sumWeights}% ${sumWeights === 100 ? "(Balanceado)" : "(Atenção: totalize 100%)"}
          </span>
        </div>
        <div class="rev-settings-desc">
          O Osíris pondera o risco biológico de esquecimento FSRS ($w_3$) com o seu ponto fraco em questões ($w_2$) e os pesos estratégicos de edital ($w_1$) para compor a prioridade final da fila diária das disciplinas deste template.
        </div>

        <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(280px, 1fr));gap:20px;margin-top:16px;">
          <!-- w3: Urgência FSRS -->
          <div style="background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.06);border-radius:var(--radius-lg);padding:16px 20px;">
            <div class="flex items-center justify-between mb6">
              <span class="fs13 fw700 text-1">Urgência Temporal e FSRS (w3)</span>
              <strong id="val-w3" class="fs14 font-mono text-primary">${w3Percent}%</strong>
            </div>
            <input type="range" class="form-range" id="cfg-w3" min="10" max="80" step="5" value="${w3Percent}"
              oninput="document.getElementById('val-w3').innerText = this.value + '%'; window.__updateWeightsSum();">
            <span class="fs11 text-3 block mt6">Probabilidade de esquecimento calculada pelo FSRS.</span>
          </div>

          <!-- w2: Dificuldade & Erro -->
          <div style="background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.06);border-radius:var(--radius-lg);padding:16px 20px;">
            <div class="flex items-center justify-between mb6">
              <span class="fs13 fw700 text-1">Dificuldade e Taxa de Erro (w2)</span>
              <strong id="val-w2" class="fs14 font-mono text-primary">${w2Percent}%</strong>
            </div>
            <input type="range" class="form-range" id="cfg-w2" min="10" max="60" step="5" value="${w2Percent}"
              oninput="document.getElementById('val-w2').innerText = this.value + '%'; window.__updateWeightsSum();">
            <span class="fs11 text-3 block mt6">Histórico real de erros e pontos fracos em questões.</span>
          </div>

          <!-- w1: Relevância de Edital -->
          <div style="background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.06);border-radius:var(--radius-lg);padding:16px 20px;">
            <div class="flex items-center justify-between mb6">
              <span class="fs13 fw700 text-1">Peso no Edital / Banca (w1)</span>
              <strong id="val-w1" class="fs14 font-mono text-primary">${w1Percent}%</strong>
            </div>
            <input type="range" class="form-range" id="cfg-w1" min="5" max="60" step="5" value="${w1Percent}"
              oninput="document.getElementById('val-w1').innerText = this.value + '%'; window.__updateWeightsSum();">
            <span class="fs11 text-3 block mt6">Pontuação estimada da matéria e critérios eliminatórios.</span>
          </div>
        </div>
      </div>

      <!-- CARD 5: CRONÔMETRO DE SESSÃO -->
      <div class="rev-settings-section">
        <div class="rev-settings-title">
          <span>Duração Padrão da Sessão Diária (Minutos)</span>
        </div>
        <div class="rev-settings-desc">
          Tempo padrão pré-carregado no cronômetro da ficha de revisão ao iniciar uma sessão de estudo para disciplinas vinculadas a este template.
        </div>
        <div class="rev-settings-input-group">
          <input type="number" class="form-input" id="cfg-slot-minutes" min="10" max="180" step="5" value="${slotMinutes}"
            style="width:110px;font-size:18px;font-weight:700;text-align:center;font-family:var(--mono);">
          <span class="fs14 fw600 text-2">minutos</span>
        </div>
      </div>

      <!-- CARD 6: RESET DEFAULTS -->
      <div class="rev-settings-section" style="border-color:rgba(239,68,68,0.25);background:rgba(239,68,68,0.03);">
        <div class="rev-settings-title" style="color:#fca5a5;">
          <span>Restaurar Padrões de "${escHtml(activeTpl.name)}"</span>
        </div>
        <div class="rev-settings-desc">
          Restaura os parâmetros matemáticos deste template para os valores recomendados de fábrica (retenção de 90%, intervalo máximo de 365 dias, 40 min de cronômetro, 21 coeficientes padrão do FSRS e pesos equilibrados do Osíris).
        </div>
        <button type="button" class="btn btn-sm btn-ghost" onclick="window.__resetFSRSSettings()" style="color:#fca5a5;border:1px solid rgba(239,68,68,0.4);font-weight:600;">
          Restaurar Padrões deste Template
        </button>
      </div>

      <!-- STICKY BOTTOM BAR -->
      <div class="rev-settings-bottom-bar animate-scale-in">
        <button class="btn btn-ghost" onclick="window.__closeRevisaoConfig()" style="font-weight:600;">
          ← Voltar
        </button>
        <div class="flex items-center gap12">
          <button class="btn btn-primary" onclick="window.__saveFSRSSettings()" style="padding:10px 28px;font-size:14px;font-weight:700;box-shadow:0 4px 16px rgba(212,148,60,0.4);">
            Salvar Configurações de "${escHtml(activeTpl.name)}"
          </button>
        </div>
      </div>
    </div>
  `;
}

// ══════════════════════════════════════════════
// TIMER HELPERS (TIMESTAMP BASED - IMUNE A BACKGROUND TABS)
// ══════════════════════════════════════════════

function restoreDocTitle() {
  if (originalDocTitle) {
    document.title = originalDocTitle;
  }
}

function stopModalTimerTicker() {
  if (modalTimer.intervalId) {
    clearInterval(modalTimer.intervalId);
    modalTimer.intervalId = null;
  }
}

function startModalTimerTicker() {
  stopModalTimerTicker();
  modalTimer.intervalId = setInterval(() => {
    updateModalTimerDisplay();
  }, 1000);
}

function freezeModalTimer() {
  if (modalTimer.mode === "manual" && modalTimer.manualMinutes === null) {
    const inputVal = parseInt(document.getElementById("rev-manual-timer-input")?.value, 10);
    if (!isNaN(inputVal) && inputVal > 0) {
      modalTimer.manualMinutes = inputVal;
      modalTimer.userEngaged = true;
    }
  }
  if (modalTimer.startedAt) {
    modalTimer.accumulatedMs += Date.now() - modalTimer.startedAt;
    modalTimer.startedAt = null;
  }
  modalTimer.running = false;
  stopModalTimerTicker();
  restoreDocTitle();
}

function initModalTimer(slotMinutes = 40) {
  stopModalTimerTicker();
  restoreDocTitle();

  modalTimer = {
    mode: "stopwatch",
    running: false,
    startedAt: null,
    accumulatedMs: 0,
    countdownInitialSec: Math.max(5, slotMinutes || 40) * 60,
    userEngaged: false,
    manualMinutes: null,
    intervalId: null,
  };

  const digitsView = document.getElementById("rev-timer-digits-view");
  const savedView = document.getElementById("rev-timer-saved-view");
  const manualView = document.getElementById("rev-timer-manual-view");
  if (digitsView) digitsView.style.display = "block";
  if (savedView) savedView.style.display = "none";
  if (manualView) manualView.style.display = "none";

  updateModalTimerDisplay();
}

function getModalTimerElapsedSeconds() {
  if (modalTimer.mode === "manual" && modalTimer.manualMinutes !== null) {
    return Math.max(0, Math.round(modalTimer.manualMinutes * 60));
  }
  if (!modalTimer.userEngaged) {
    return 0;
  }
  let ms = modalTimer.accumulatedMs;
  if (modalTimer.startedAt) {
    ms += Date.now() - modalTimer.startedAt;
  }
  return Math.max(0, Math.floor(ms / 1000));
}

function formatSecondsToDigital(totalSec) {
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function formatSecondsToHuman(totalSec) {
  if (totalSec <= 0) return "0s";
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) {
    return s > 0 ? `${h}h ${m}m ${s}s` : `${h}h ${m}m`;
  }
  if (m > 0) {
    return s > 0 ? `${m}m ${s}s` : `${m}m`;
  }
  return `${s}s`;
}

function updateModalTimerDisplay() {
  const el = document.getElementById("modal-timer-display");
  const sublabel = document.getElementById("modal-timer-sublabel");
  const btnSw = document.getElementById("btn-timer-toggle");
  const btnCd = document.getElementById("btn-timer-toggle-cd");
  const btnSaveSw = document.getElementById("btn-timer-save-sw");
  const btnSaveCd = document.getElementById("btn-timer-save-cd");

  const elapsedSec = getModalTimerElapsedSeconds();
  const humanElapsed = formatSecondsToHuman(elapsedSec);

  let displayStr = "00:00";
  let isOvertime = false;

  if (modalTimer.mode === "countdown") {
    const remainingSec = modalTimer.countdownInitialSec - elapsedSec;
    if (remainingSec >= 0) {
      displayStr = formatSecondsToDigital(remainingSec);
    } else {
      isOvertime = true;
      displayStr = `+ ${formatSecondsToDigital(Math.abs(remainingSec))}`;
    }
  } else {
    displayStr = formatSecondsToDigital(elapsedSec);
  }

  if (el) {
    el.innerText = displayStr;
    el.className = `rev-modal-timer-digits ${modalTimer.running ? "running" : ""} ${isOvertime ? "overtime" : ""}`;
  }

  if (sublabel) {
    if (!modalTimer.userEngaged || elapsedSec === 0) {
      sublabel.innerText = "Não iniciado · opcional";
      sublabel.style.color = "var(--text-3)";
    } else if (modalTimer.running) {
      if (isOvertime) {
        sublabel.innerText = `⚠️ Tempo excedente · ${humanElapsed} estudados`;
        sublabel.style.color = "var(--warning, #f59e0b)";
      } else {
        sublabel.innerText = modalTimer.mode === "countdown"
          ? `⏱️ Contagem ativa · ${humanElapsed} estudados`
          : `⏱️ Cronômetro ativo · ${humanElapsed} estudados`;
        sublabel.style.color = "var(--primary-light, #38bdf8)";
      }
    } else {
      sublabel.innerText = `✓ Pausado · ${humanElapsed} prontos para salvar`;
      sublabel.style.color = "var(--success, #10b981)";
    }
  }

  const toggleText = modalTimer.running
    ? "⏸ Pausar"
    : modalTimer.userEngaged
      ? "▶ Continuar"
      : "▶ Iniciar";
  if (btnSw) btnSw.innerText = toggleText;
  if (btnCd) btnCd.innerText = toggleText;

  if (btnSaveSw) btnSaveSw.style.display = elapsedSec > 0 ? "inline-flex" : "none";
  if (btnSaveCd) btnSaveCd.style.display = elapsedSec > 0 ? "inline-flex" : "none";

  // Atualiza título da aba do navegador para visibilidade durante estudo em outra guia (ex: TEC)
  if (modalTimer.running) {
    if (!originalDocTitle) originalDocTitle = document.title || "Papirei";
    document.title = `⏱️ ${displayStr} · Papirei`;
  } else {
    restoreDocTitle();
  }
}

// ══════════════════════════════════════════════
// MODAL DO OTIMIZADOR HÓRUS (FSRS v6 OPTIMIZER)
// ══════════════════════════════════════════════

let horusOptimizerSession = null;

function openHorusOptimizerModal() {
  const activeTpl = getActiveRevisaoTemplate(S);
  const { count: discCount, disciplines: discsUsing } = getDisciplinesUsingTemplate(activeTpl.id);

  let allowedSubjectIds = new Set();
  if (discsUsing.length > 0) {
    discsUsing.forEach((d) => {
      // Find full discipline in state to get subject ids
      let discObj = null;
      for (const c of S.concursos || []) {
        const found = (c.disciplines || []).find((disc) => disc.id === d.id);
        if (found) {
          discObj = found;
          break;
        }
      }
      if (discObj && discObj.subjects) {
        discObj.subjects.forEach((sub) => allowedSubjectIds.add(sub.id));
      }
    });
  }

  const dataset = extractTrainingDataset(S, allowedSubjectIds);
  const currentW = Array.isArray(activeTpl.fsrsWeights) && activeTpl.fsrsWeights.length === 21
    ? activeTpl.fsrsWeights
    : DEFAULT_FSRS_WEIGHTS;

  const currentLossInfo = computeLoss(currentW, dataset);
  const confidence = dataset.confidence || getConfidenceLevel(dataset.totalReviews, dataset.predictionPairs);
  const recalibrationStatus = getMonthlyRecalibrationStatus(
    activeTpl.optimizedAt,
    dataset.totalReviews,
    activeTpl.optimizerStats?.reviewsAtCalibration || 0,
    dataset.predictionPairs,
  );

  const confidenceBadgeClass = {
    insufficient: "pill-alert",
    moderate: "pill-pending",
    high: "pill-primary",
    maximum: "pill-done",
  }[confidence.level] || "pill-pending";

  const isReady = confidence.isReady;

  horusOptimizerSession = {
    templateId: activeTpl.id,
    dataset,
    currentW,
    optimizedW: null,
    lossBefore: currentLossInfo.logLoss,
    lossAfter: null,
    improvementPercent: 0,
    running: false,
    optimizedAt: null,
  };

  const modalHTML = `
    <div class="horus-modal-container">
      <!-- Top Header (com espaçamento reservado à direita para o botão X) -->
      <div class="horus-modal-header" style="display:flex;align-items:flex-start;justify-content:space-between;margin-bottom:18px;padding-bottom:14px;border-bottom:1px solid rgba(255,255,255,0.08);gap:14px;padding-right:42px;">
        <div style="flex:1;min-width:0;">
          <div style="font-size:18px;font-weight:700;letter-spacing:-0.02em;color:var(--text);margin-bottom:4px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span>Otimizador Hórus</span>
            <span class="pill pill-primary" style="font-size:11px;font-weight:600;padding:2px 8px;">${escHtml(activeTpl.name)}</span>
          </div>
          <div style="font-size:12.5px;color:var(--text-2);line-height:1.45;">
            Calibração dos 21 parâmetros DSR para o template <strong>"${escHtml(activeTpl.name)}"</strong> (${discCount} disciplina${discCount === 1 ? "" : "s"} associada${discCount === 1 ? "" : "s"}).
          </div>
        </div>
        <div style="display:flex;flex-direction:column;align-items:flex-end;gap:5px;flex-shrink:0;">
          <span class="pill ${confidenceBadgeClass} horus-header-pill" style="font-size:11px;font-weight:700;">
            ${confidence.label}
          </span>
          <span class="pill ${recalibrationStatus.badgeClass} horus-header-pill" style="font-size:10.5px;font-weight:700;">
            ${recalibrationStatus.badgeText}
          </span>
        </div>
      </div>

      <!-- Metrics Bento (4 Colunas) com aceleração e hover tátil fluido -->
      <div class="horus-bento-grid">
        <div class="horus-bento-card" title="Total de revisões acumuladas no seu histórico">
          <div class="horus-bento-label">Revisões</div>
          <div class="horus-bento-val">${dataset.totalReviews}${!isReady ? ' / 30' : ''}</div>
        </div>
        <div class="horus-bento-card highlight" title="Pares de revisões consecutivas do mesmo assunto para cálculo de retrievability">
          <div class="horus-bento-label">Pares</div>
          <div class="horus-bento-val" style="color:var(--primary);">${dataset.predictionPairs}</div>
        </div>
        <div class="horus-bento-card" title="Log-Loss (entropia cruzada): quanto menor o valor, mais calibrado é o agendamento">
          <div class="horus-bento-label">Log-Loss</div>
          <div class="horus-bento-val">${currentLossInfo.logLoss > 0 ? currentLossInfo.logLoss.toFixed(4) : '--'}</div>
        </div>
        <div class="horus-bento-card" title="Intervalo desde a última calibração matemática de pesos">
          <div class="horus-bento-label">Ciclo</div>
          <div class="horus-bento-val" style="font-size:14px;">${recalibrationStatus.daysSince !== null ? `${recalibrationStatus.daysSince}d atrás` : '1ª calibração'}</div>
        </div>
      </div>

      <!-- Telemetria de Recalibração: Registro Anterior & Duplo Gatilho -->
      <div class="horus-info-card" style="margin-bottom:14px;background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.06);border-radius:var(--radius-lg);padding:12px 14px;">
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:10px;padding-bottom:8px;border-bottom:1px solid rgba(255,255,255,0.05);">
          <div style="font-size:12px;color:var(--text-2);">
            Última Calibração: <strong style="color:var(--text);font-family:var(--mono);">${recalibrationStatus.formattedOptimizedAt || 'Nunca realizada'}</strong>
            ${recalibrationStatus.daysSince !== null ? `<span style="color:var(--text-3);font-size:11px;">(há ${recalibrationStatus.daysSince} dia${recalibrationStatus.daysSince === 1 ? '' : 's'} · base de ${recalibrationStatus.reviewsAtCalibration} revisões)</span>` : '<span style="color:var(--text-3);font-size:11px;">(utilizando coeficientes padrão)</span>'}
          </div>
          <span class="pill ${recalibrationStatus.badgeClass}" style="font-size:10.5px;font-weight:700;">
            ${recalibrationStatus.badgeText}
          </span>
        </div>

        <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(220px, 1fr));gap:10px;">
          <!-- Gatilho Temporal -->
          <div style="background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.04);border-radius:var(--radius-sm);padding:8px 10px;">
            <div style="display:flex;justify-content:space-between;align-items:center;font-size:11px;margin-bottom:4px;">
              <span style="font-weight:700;color:var(--text-2);">Gatilho Temporal (Sazonal)</span>
              <span style="font-family:var(--mono);font-weight:700;color:${recalibrationStatus.daysSince !== null && recalibrationStatus.daysSince >= 30 ? 'var(--primary)' : 'var(--text)'};">
                ${recalibrationStatus.daysSince !== null ? `${recalibrationStatus.daysSince}/30 dias` : '--/30 dias'}
              </span>
            </div>
            <div style="width:100%;height:4px;background:rgba(255,255,255,0.06);border-radius:99px;overflow:hidden;margin-bottom:4px;">
              <div style="width:${Math.min(100, Math.round(((recalibrationStatus.daysSince || 0) / 30) * 100))}%;height:100%;background:var(--primary);border-radius:99px;"></div>
            </div>
            <div style="font-size:10.5px;color:var(--text-3);line-height:1.3;">
              ${recalibrationStatus.daysSince !== null
                ? (recalibrationStatus.daysSince >= 30 ? 'Ciclo mensal de 30 dias alcançado (ritmo regular).' : `Restam ~${recalibrationStatus.daysRemaining} dias para o ciclo sazonal.`)
                : 'Aguardando 1ª calibração do template.'}
            </div>
          </div>

          <!-- Gatilho Volumétrico -->
          <div style="background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.04);border-radius:var(--radius-sm);padding:8px 10px;">
            <div style="display:flex;justify-content:space-between;align-items:center;font-size:11px;margin-bottom:4px;">
              <span style="font-weight:700;color:var(--text-2);">Gatilho Volumétrico (Ritmo)</span>
              <span style="font-family:var(--mono);font-weight:700;color:${recalibrationStatus.reviewsSince >= 20 ? '#10b981' : 'var(--text)'};">
                ${recalibrationStatus.daysSince !== null ? `+${recalibrationStatus.reviewsSince}/20 revs` : `${dataset.totalReviews}/30 mín.`}
              </span>
            </div>
            <div style="width:100%;height:4px;background:rgba(255,255,255,0.06);border-radius:99px;overflow:hidden;margin-bottom:4px;">
              <div style="width:${Math.min(100, Math.round(((recalibrationStatus.reviewsSince || 0) / 20) * 100))}%;height:100%;background:#10b981;border-radius:99px;"></div>
            </div>
            <div style="font-size:10.5px;color:var(--text-3);line-height:1.3;">
              ${recalibrationStatus.daysSince !== null
                ? (recalibrationStatus.reviewsSince >= 20 ? '+20 novas revisões! Recalibração antecipada liberada.' : `Mais +${recalibrationStatus.reviewsRemaining} revisões antecipam o ciclo (estudo intensivo).`)
                : 'Requer base mínima de 30 revisões.'}
            </div>
          </div>
        </div>
      </div>

      <!-- Barra de Progresso para Amostra Mínima (se insuficiente) -->
      ${!isReady ? `
        <div class="horus-info-card">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;font-size:12px;">
            <span style="font-weight:600;color:var(--text);">Progresso da Amostra Mínima</span>
            <span style="font-family:var(--mono);font-weight:700;color:var(--text-2);">${dataset.totalReviews} de 30 (${confidence.remaining} restantes)</span>
          </div>
          <div style="width:100%;height:6px;background:rgba(255,255,255,0.08);border-radius:99px;overflow:hidden;">
            <div style="width:${Math.min(100, Math.round((dataset.totalReviews / 30) * 100))}%;height:100%;background:var(--primary);border-radius:99px;transition:width 0.25s cubic-bezier(0.16, 1, 0.3, 1);"></div>
          </div>
        </div>
      ` : ''}

      <!-- Explanatory Notice -->
      <div class="horus-notice-box">
        ${isReady
          ? `<strong>${confidence.label}:</strong> ${confidence.description} O Hórus monitora dois caminhos inteligentes de recalibração: o ciclo sazonal a cada 30 dias (recomendado para ritmo contínuo) ou o acúmulo de +20 revisões em curto período (ideal para ritmo acelerado). O algoritmo minimiza a entropia cruzada binária (Log-Loss) via Adam com ancoragem bayesiana (λ=${confidence.lambda}), e você tem total liberdade para calibrar quando desejar.`
          : `<strong>Amostra Preliminar em Andamento:</strong> ${confidence.description} No formato do Papirei (fichas abrangentes por assunto com resolução de questões), 30 revisões acumuladas garantem a significância estatística necessária para calcular o decaimento exponencial da memória sem risco de sobreajuste.`
        }
      </div>

      <!-- Progress Container (initially hidden) -->
      <div id="horus-opt-progress-box" class="horus-info-card" style="display:none;margin-bottom:18px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <span id="horus-opt-progress-label" style="font-size:12px;font-weight:600;color:var(--text);">Calibrando parâmetros...</span>
          <span id="horus-opt-progress-pct" style="font-size:12px;font-family:var(--mono);font-weight:700;color:var(--primary);">0%</span>
        </div>
        <div style="width:100%;height:6px;background:rgba(255,255,255,0.08);border-radius:99px;overflow:hidden;">
          <div id="horus-opt-progress-bar" style="width:0%;height:100%;background:var(--primary);border-radius:99px;transition:width 0.15s cubic-bezier(0.16, 1, 0.3, 1);"></div>
        </div>
        <div id="horus-opt-progress-sub" style="font-size:11px;font-family:var(--mono);color:var(--text-3);margin-top:8px;">Iniciando épocas do Adam...</div>
      </div>

      <!-- Result Box (revealed when done) -->
      <div id="horus-opt-result-box" class="horus-info-card" style="display:none;margin-bottom:18px;background:rgba(16,185,129,0.05);border-color:rgba(16,185,129,0.25);">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
          <span style="font-size:13px;font-weight:700;color:#6ee7b7;">Calibração Concluída com Sucesso</span>
          <span id="horus-opt-result-badge" class="pill pill-done" style="font-size:11px;font-weight:700;">Melhoria: +0%</span>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">
          <div style="font-size:12px;color:var(--text-2);">
            Log-Loss Anterior: <strong id="horus-opt-loss-before" style="font-family:var(--mono);color:var(--text);">0.0000</strong>
          </div>
          <div style="font-size:12px;color:var(--text-2);">
            Log-Loss Otimizado: <strong id="horus-opt-loss-after" style="font-family:var(--mono);color:#6ee7b7;">0.0000</strong>
          </div>
        </div>
        <div style="font-size:11.5px;color:var(--text-3);line-height:1.4;">
          Os novos 21 coeficientes reduzem o erro de predição do modelo DSR para a sua curva individual de retenção.
        </div>
      </div>

      <!-- Action Footer -->
      <div style="display:flex;justify-content:flex-end;align-items:center;gap:10px;padding-top:14px;border-top:1px solid rgba(255,255,255,0.08);">
        <button type="button" class="btn btn-sm btn-ghost" onclick="window.closeModal()" style="font-weight:600;">
          Fechar
        </button>
        ${isReady ? `
          <button type="button" id="btn-run-horus-opt" class="btn btn-sm btn-primary" onclick="window.__runHorusOptimization()" style="font-weight:700;padding:8px 20px;">
            Iniciar Calibração
          </button>
          <button type="button" id="btn-apply-horus-opt" class="btn btn-sm btn-primary" onclick="window.__applyHorusOptimization()" style="display:none;font-weight:700;padding:8px 20px;background:#10b981;border-color:#10b981;">
            Aplicar Novos Pesos
          </button>
        ` : `
          <button type="button" class="btn btn-sm btn-ghost" disabled style="opacity:0.5;cursor:not-allowed;">
            ${dataset.totalReviews < 30 ? `Amostra Insuficiente (${dataset.totalReviews}/30)` : 'Aguardando 2ª Revisão'}
          </button>
        `}
      </div>
    </div>
  `;

  openModal(modalHTML, { className: "modal-md" });
}

// ══════════════════════════════════════════════
// GLOBAL HANDLER REGISTRATIONS
// ══════════════════════════════════════════════

function registerGlobalHandlers() {
  window.__setRevisaoTab = (tab) => {
    currentTab = tab;
    renderRevisao();
  };

  window.__openBancoAssuntos = () => {
    viewMode = "banco";
    bancoSearchQuery = "";
    bancoFilter = "all";
    renderRevisao();
  };

  window.__closeBancoAssuntos = () => {
    viewMode = "main";
    renderRevisao();
  };

  window.__setBancoFilter = (f) => {
    bancoFilter = f;
    renderRevisao();
  };

  window.__searchBancoAssuntos = (q) => {
    bancoSearchQuery = q;
    renderRevisao();
    const input = document.getElementById("banco-search-input");
    if (input) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  };

  window.__openPriorityPickerModal = () => {
    openPriorityPickerModal();
  };

  window.__setQueueSubTab = (queueType, tab) => {
    queueSubTabMap[queueType] = tab;
    renderRevisao();
  };

  window.__toggleQueueSummaryExpand = () => {
    queueSummaryExpanded = !queueSummaryExpanded;
    renderRevisao();
  };

  window.__toggleQueueCategory = (category) => {
    expandedCategories[category] = !expandedCategories[category];
    renderRevisao();
  };

  window.__focusQueueCategory = (category) => {
    queueSummaryExpanded = true;
    expandedCategories[category] = true;
    renderRevisao();
    setTimeout(() => {
      const el = document.getElementById(`anki-cat-${category}`);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, 60);
  };

  window.__toggleAnkiDiscipline = (discId) => {
    if (expandedDeckDisciplines.has(discId)) {
      expandedDeckDisciplines.delete(discId);
    } else {
      expandedDeckDisciplines.add(discId);
    }
    renderRevisao();
  };

  window.__selectRevisaoConcurso = (concId) => {
    if (!S.revisaoConfig) S.revisaoConfig = {};
    S.revisaoConfig.selectedConcursoId = concId;
    persist();
    renderRevisao();
    renderSidebar();
  };

  window.__openRevisaoConfig = () => {
    viewMode = "settings";
    renderRevisao();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  window.__openRevisaoConfigModal = () => {
    window.__openRevisaoConfig();
  };

  window.__closeRevisaoConfig = () => {
    viewMode = "main";
    renderRevisao();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  window.__syncRetentionSlider = (val) => {
    const num = Math.min(97, Math.max(70, parseInt(val, 10) || 90));
    const slider = document.getElementById("fsrs-slider-retention");
    const badge = document.getElementById("fsrs-retention-badge");
    if (slider) slider.value = num;
    if (badge) badge.innerText = `${num}% Retenção`;
  };

  window.__syncRetentionInput = (val) => {
    const num = Math.min(97, Math.max(70, parseInt(val, 10) || 90));
    const input = document.getElementById("fsrs-cfg-retention");
    const badge = document.getElementById("fsrs-retention-badge");
    if (input) input.value = num;
    if (badge) badge.innerText = `${num}% Retenção`;
  };

  window.__validateFSRSWeights = (raw) => {
    const statusEl = document.getElementById("fsrs-weights-status");
    const badgeEl = document.getElementById("fsrs-weights-badge");
    if (!statusEl) return;
    try {
      const parsed = JSON.parse(raw);
      if (
        Array.isArray(parsed) &&
        parsed.length === 21 &&
        parsed.every((n) => typeof n === "number" && !isNaN(n))
      ) {
        statusEl.innerHTML = `<span style="color:#6ee7b7;">Pesos FSRS válidos (21 parâmetros)</span>`;
        if (badgeEl) badgeEl.className = "pill pill-done";
      } else {
        statusEl.innerHTML = `<span style="color:#fca5a5;">Array deve conter exatamente 21 números</span>`;
        if (badgeEl) badgeEl.className = "pill pill-alert";
      }
    } catch (e) {
      statusEl.innerHTML = `<span style="color:#fca5a5;">Formato JSON inválido</span>`;
      if (badgeEl) badgeEl.className = "pill pill-alert";
    }
  };

  window.__resetFSRSWeights = () => {
    const box = document.getElementById("fsrs-cfg-weights");
    if (box) {
      box.value = JSON.stringify(DEFAULT_FSRS_WEIGHTS);
      window.__validateFSRSWeights(box.value);
      toast("Pesos FSRS restaurados para o padrão oficial.");
    }
  };

  window.__openHorusOptimizerModal = () => {
    openHorusOptimizerModal();
  };

  window.__runHorusOptimization = async () => {
    if (!horusOptimizerSession || horusOptimizerSession.running) return;
    horusOptimizerSession.running = true;

    const btnRun = document.getElementById("btn-run-horus-opt");
    const progressBox = document.getElementById("horus-opt-progress-box");
    const progressBar = document.getElementById("horus-opt-progress-bar");
    const progressPct = document.getElementById("horus-opt-progress-pct");
    const progressSub = document.getElementById("horus-opt-progress-sub");
    const resultBox = document.getElementById("horus-opt-result-box");

    if (btnRun) {
      btnRun.disabled = true;
      btnRun.innerText = "Calibrando...";
    }
    if (progressBox) progressBox.style.display = "block";
    if (resultBox) resultBox.style.display = "none";

    try {
      const result = await optimizeParameters(horusOptimizerSession.dataset, {
        epochs: 45,
        lr: 0.04,
        initialWeights: horusOptimizerSession.currentW,
        onProgress: (p) => {
          if (progressBar) progressBar.style.width = `${p.progressPercent}%`;
          if (progressPct) progressPct.innerText = `${p.progressPercent}%`;
          if (progressSub) {
            progressSub.innerText = `Época ${p.epoch}/${p.totalEpochs} · Log-Loss: ${p.currentLogLoss.toFixed(4)}`;
          }
        },
      });

      if (!result.success) {
        toast(result.message || "Não foi possível calibrar os parâmetros", "warning");
        if (progressBox) progressBox.style.display = "none";
        if (btnRun) {
          btnRun.disabled = false;
          btnRun.innerText = "Iniciar Calibração";
        }
        horusOptimizerSession.running = false;
        return;
      }

      horusOptimizerSession.optimizedW = result.optimizedWeights;
      horusOptimizerSession.lossBefore = result.lossBefore;
      horusOptimizerSession.lossAfter = result.lossAfter;
      horusOptimizerSession.improvementPercent = result.improvementPercent;
      horusOptimizerSession.optimizedAt = result.optimizedAt;

      if (progressBox) progressBox.style.display = "none";
      if (resultBox) resultBox.style.display = "block";

      const lossBeforeEl = document.getElementById("horus-opt-loss-before");
      const lossAfterEl = document.getElementById("horus-opt-loss-after");
      const resultBadge = document.getElementById("horus-opt-result-badge");
      const btnApply = document.getElementById("btn-apply-horus-opt");

      if (lossBeforeEl) lossBeforeEl.innerText = result.lossBefore.toFixed(4);
      if (lossAfterEl) lossAfterEl.innerText = result.lossAfter.toFixed(4);
      if (resultBadge) resultBadge.innerText = `Melhoria: +${result.improvementPercent}%`;

      if (btnRun) btnRun.style.display = "none";
      if (btnApply) btnApply.style.display = "inline-flex";
    } catch (err) {
      console.error("[Horus Optimizer] Erro na calibração:", err);
      toast("Ocorreu um erro durante a calibração", "error");
      if (progressBox) progressBox.style.display = "none";
      if (btnRun) {
        btnRun.disabled = false;
        btnRun.innerText = "Iniciar Calibração";
      }
    } finally {
      horusOptimizerSession.running = false;
    }
  };

  window.__applyHorusOptimization = () => {
    if (!horusOptimizerSession || !horusOptimizerSession.optimizedW) return;

    const tpl = getRevisaoTemplateById(horusOptimizerSession.templateId) || getActiveRevisaoTemplate(S);
    const updatedTpl = {
      ...tpl,
      fsrsWeights: [...horusOptimizerSession.optimizedW],
      optimizedAt: horusOptimizerSession.optimizedAt,
      optimizerStats: {
        lossBefore: horusOptimizerSession.lossBefore,
        lossAfter: horusOptimizerSession.lossAfter,
        improvementPercent: horusOptimizerSession.improvementPercent,
        totalReviews: horusOptimizerSession.dataset.totalReviews,
        predictionPairs: horusOptimizerSession.dataset.predictionPairs,
        reviewsAtCalibration: horusOptimizerSession.dataset.totalReviews,
        confidenceLevel: horusOptimizerSession.dataset.confidence?.level || "moderate",
      },
    };

    saveRevisaoTemplate(updatedTpl);
    persist();

    const weightsBox = document.getElementById("fsrs-cfg-weights");
    if (weightsBox) {
      weightsBox.value = JSON.stringify(horusOptimizerSession.optimizedW);
      window.__validateFSRSWeights(weightsBox.value);
    }

    closeModal();
    toast(`Novos parâmetros FSRS calibrados e salvos no template "${escHtml(updatedTpl.name)}"!`);
    renderRevisao();
  };

  window.__downloadRevlogCSV = () => {
    try {
      exportRevlogCSV();
      toast("Download do revlog.csv gerado com sucesso!");
    } catch (e) {
      console.error(e);
      toast("Erro ao gerar revlog.csv", "error");
    }
  };

  window.__updateWeightsSum = () => {
    const w3 = parseInt(document.getElementById("cfg-w3")?.value, 10) || 50;
    const w2 = parseInt(document.getElementById("cfg-w2")?.value, 10) || 30;
    const w1 = parseInt(document.getElementById("cfg-w1")?.value, 10) || 20;
    const sum = w1 + w2 + w3;
    const sumEl = document.getElementById("val-weights-sum");
    if (sumEl) {
      if (sum === 100) {
        sumEl.className = "pill pill-primary";
        sumEl.innerText = `Soma: 100% (Balanceado)`;
      } else {
        sumEl.className = "pill pill-alert";
        sumEl.innerText = `Soma: ${sum}% (Atenção: totalize 100%)`;
      }
    }
  };

  window.__saveFSRSSettings = () => {
    const activeTpl = getActiveRevisaoTemplate(S);
    const slotMinutes =
      parseInt(document.getElementById("cfg-slot-minutes")?.value, 10) || 40;
    const retInput =
      parseInt(document.getElementById("fsrs-cfg-retention")?.value, 10) || 90;
    const clampedRet = Math.min(97, Math.max(70, retInput));
    const requestRetention = parseFloat((clampedRet / 100).toFixed(2));

    const maxIntervalInput =
      parseInt(document.getElementById("fsrs-cfg-max-interval")?.value, 10) || 365;
    const maxInterval = Math.max(1, Math.min(3650, maxIntervalInput));

    // Parse FSRS weights textarea
    let fsrsWeights = Array.isArray(activeTpl.fsrsWeights) && activeTpl.fsrsWeights.length === 21
      ? [...activeTpl.fsrsWeights]
      : [...DEFAULT_FSRS_WEIGHTS];
    const weightsRaw = document.getElementById("fsrs-cfg-weights")?.value?.trim();
    if (weightsRaw) {
      try {
        const parsed = JSON.parse(weightsRaw);
        if (
          Array.isArray(parsed) &&
          parsed.length === 21 &&
          parsed.every((n) => typeof n === "number" && !isNaN(n))
        ) {
          fsrsWeights = parsed;
        } else {
          toast(
            "Atenção: Os pesos FSRS devem conter exatamente 21 números. Mantido padrão.",
            "warning",
          );
        }
      } catch (e) {
        toast(
          "Erro ao processar JSON dos pesos FSRS. Verifique o formato.",
          "error",
        );
        return;
      }
    }

    const w3 =
      (parseInt(document.getElementById("cfg-w3")?.value, 10) || 50) / 100;
    const w2 =
      (parseInt(document.getElementById("cfg-w2")?.value, 10) || 30) / 100;
    const w1 =
      (parseInt(document.getElementById("cfg-w1")?.value, 10) || 20) / 100;

    const updatedTpl = {
      ...activeTpl,
      slotMinutes,
      requestRetention,
      maxInterval,
      fsrsWeights,
      weights: { urgency: w3, difficulty: w2, relevance: w1 },
    };

    saveRevisaoTemplate(updatedTpl);
    persist();
    toast(`Configurações do template "${escHtml(updatedTpl.name)}" salvas com sucesso!`);
    const currentScrollY = window.scrollY;
    renderRevisao();
    window.scrollTo({ top: currentScrollY, behavior: "instant" });
  };

  window.__resetFSRSSettings = () => {
    const activeTpl = getActiveRevisaoTemplate(S);
    confirmDialog(
      `Restaurar Padrões no Template "${escHtml(activeTpl.name)}"`,
      `Deseja restaurar todas as configurações de retenção (90%), intervalo máximo (365d), coeficientes FSRS e pesos do Osíris no template "${escHtml(activeTpl.name)}" para os valores recomendados de fábrica?`,
      () => {
        const updatedTpl = {
          ...activeTpl,
          slotMinutes: 40,
          requestRetention: 0.9,
          maxInterval: 365,
          fsrsWeights: [...DEFAULT_FSRS_WEIGHTS],
          weights: {
            urgency: 0.5,
            difficulty: 0.3,
            relevance: 0.2,
          },
        };

        saveRevisaoTemplate(updatedTpl);
        persist();
        toast(`Template "${escHtml(activeTpl.name)}" restaurado para os padrões recomendados!`);
        renderRevisao();
      },
    );
  };

  // ══════════════════════════════════════════════
  // TEMPLATE MANAGEMENT HANDLERS (ANKI-STYLE)
  // ══════════════════════════════════════════════

  window.__switchRevisaoTemplate = (tplId) => {
    setActiveRevisaoTemplate(tplId);
    renderRevisao();
  };

  window.__toggleTemplateMenu = (e) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    const menu = document.getElementById("rev-template-dropdown-menu");
    if (menu) {
      menu.classList.toggle("show");
    }
  };

  window.__openNewTemplateModal = () => {
    const menu = document.getElementById("rev-template-dropdown-menu");
    if (menu) menu.classList.remove("show");

    const modalHTML = `
      <div style="padding:4px 0;">
        <div style="font-size:17px;font-weight:700;color:var(--text);margin-bottom:6px;">
          Novo Template de Revisão
        </div>
        <div style="font-size:12.5px;color:var(--text-2);margin-bottom:18px;line-height:1.45;">
          Crie um novo template com parâmetros de retenção, limites e pesos FSRS específicos para determinados grupos ou disciplinas.
        </div>
        <div class="form-group" style="margin-bottom:20px;">
          <label class="form-label" for="new-tpl-name" style="font-weight:600;font-size:12px;margin-bottom:6px;display:block;">Nome do Template</label>
          <input type="text" id="new-tpl-name" class="form-input" placeholder="Ex: Reta Final / Exatas / Alta Dificuldade" autofocus style="width:100%;" />
        </div>
        <div style="display:flex;justify-content:flex-end;gap:10px;">
          <button type="button" class="btn btn-sm btn-ghost" onclick="window.closeModal()">Cancelar</button>
          <button type="button" class="btn btn-sm btn-primary" onclick="window.__confirmCreateTemplate()" style="font-weight:700;">Criar Template</button>
        </div>
      </div>
    `;
    openModal(modalHTML, { className: "modal-sm" });
    setTimeout(() => {
      const inp = document.getElementById("new-tpl-name");
      if (inp) inp.focus();
    }, 100);
  };

  window.__confirmCreateTemplate = () => {
    const inp = document.getElementById("new-tpl-name");
    const name = inp?.value?.trim();
    if (!name) {
      toast("Informe um nome para o template.", "warning");
      return;
    }
    const newTpl = {
      id: "tpl_" + Date.now() + "_" + Math.random().toString(36).substring(2, 6),
      name,
      isDefault: false,
      slotMinutes: 40,
      requestRetention: 0.9,
      maxInterval: 365,
      fsrsWeights: [...DEFAULT_FSRS_WEIGHTS],
      weights: { urgency: 0.5, difficulty: 0.3, relevance: 0.2 },
    };
    saveRevisaoTemplate(newTpl);
    setActiveRevisaoTemplate(newTpl.id);
    closeModal();
    toast(`Template "${escHtml(name)}" criado com sucesso!`);
    renderRevisao();
  };

  window.__openCloneTemplateModal = () => {
    const menu = document.getElementById("rev-template-dropdown-menu");
    if (menu) menu.classList.remove("show");

    const activeTpl = getActiveRevisaoTemplate(S);
    const suggestedName = `${activeTpl.name} (Cópia)`;

    const modalHTML = `
      <div style="padding:4px 0;">
        <div style="font-size:17px;font-weight:700;color:var(--text);margin-bottom:6px;">
          Clonar Template
        </div>
        <div style="font-size:12.5px;color:var(--text-2);margin-bottom:18px;line-height:1.45;">
          Criar uma cópia idêntica de <strong>"${escHtml(activeTpl.name)}"</strong> com todos os seus coeficientes FSRS e parâmetros calibrados.
        </div>
        <div class="form-group" style="margin-bottom:20px;">
          <label class="form-label" for="clone-tpl-name" style="font-weight:600;font-size:12px;margin-bottom:6px;display:block;">Nome do Novo Template</label>
          <input type="text" id="clone-tpl-name" class="form-input" value="${escHtml(suggestedName)}" autofocus style="width:100%;" />
        </div>
        <div style="display:flex;justify-content:flex-end;gap:10px;">
          <button type="button" class="btn btn-sm btn-ghost" onclick="window.closeModal()">Cancelar</button>
          <button type="button" class="btn btn-sm btn-primary" onclick="window.__confirmCloneTemplate('${activeTpl.id}')" style="font-weight:700;">Clonar</button>
        </div>
      </div>
    `;
    openModal(modalHTML, { className: "modal-sm" });
    setTimeout(() => {
      const inp = document.getElementById("clone-tpl-name");
      if (inp) {
        inp.focus();
        inp.select();
      }
    }, 100);
  };

  window.__confirmCloneTemplate = (sourceId) => {
    const inp = document.getElementById("clone-tpl-name");
    const name = inp?.value?.trim();
    if (!name) {
      toast("Informe um nome para o novo template.", "warning");
      return;
    }
    const cloned = cloneRevisaoTemplate(sourceId, name);
    if (cloned) {
      setActiveRevisaoTemplate(cloned.id);
      closeModal();
      toast(`Template "${escHtml(name)}" clonado com sucesso!`);
      renderRevisao();
    } else {
      toast("Erro ao clonar template.", "error");
    }
  };

  window.__openRenameTemplateModal = () => {
    const menu = document.getElementById("rev-template-dropdown-menu");
    if (menu) menu.classList.remove("show");

    const activeTpl = getActiveRevisaoTemplate(S);
    if (activeTpl.isDefault) {
      toast("O Template Padrão não pode ser renomeado.", "info");
      return;
    }

    const modalHTML = `
      <div style="padding:4px 0;">
        <div style="font-size:17px;font-weight:700;color:var(--text);margin-bottom:6px;">
          Renomear Template
        </div>
        <div style="font-size:12.5px;color:var(--text-2);margin-bottom:18px;line-height:1.45;">
          Altere o nome identificador do template.
        </div>
        <div class="form-group" style="margin-bottom:20px;">
          <label class="form-label" for="rename-tpl-name" style="font-weight:600;font-size:12px;margin-bottom:6px;display:block;">Nome</label>
          <input type="text" id="rename-tpl-name" class="form-input" value="${escHtml(activeTpl.name)}" autofocus style="width:100%;" />
        </div>
        <div style="display:flex;justify-content:flex-end;gap:10px;">
          <button type="button" class="btn btn-sm btn-ghost" onclick="window.closeModal()">Cancelar</button>
          <button type="button" class="btn btn-sm btn-primary" onclick="window.__confirmRenameTemplate('${activeTpl.id}')" style="font-weight:700;">Salvar</button>
        </div>
      </div>
    `;
    openModal(modalHTML, { className: "modal-sm" });
    setTimeout(() => {
      const inp = document.getElementById("rename-tpl-name");
      if (inp) {
        inp.focus();
        inp.select();
      }
    }, 100);
  };

  window.__confirmRenameTemplate = (tplId) => {
    const inp = document.getElementById("rename-tpl-name");
    const name = inp?.value?.trim();
    if (!name) {
      toast("Informe um nome válido.", "warning");
      return;
    }
    const tpl = getRevisaoTemplateById(tplId);
    if (tpl) {
      saveRevisaoTemplate({ ...tpl, name });
      closeModal();
      toast(`Template renomeado para "${escHtml(name)}"!`);
      renderRevisao();
    }
  };

  window.__deleteCurrentTemplate = () => {
    const menu = document.getElementById("rev-template-dropdown-menu");
    if (menu) menu.classList.remove("show");

    const activeTpl = getActiveRevisaoTemplate(S);
    if (activeTpl.isDefault) {
      toast("O Template Padrão não pode ser excluído.", "warning");
      return;
    }

    const { count } = getDisciplinesUsingTemplate(activeTpl.id);
    const warningDiscText = count > 0
      ? ` As ${count} disciplina${count === 1 ? "" : "s"} associada${count === 1 ? "" : "s"} passarão automaticamente a utilizar o Template Padrão.`
      : "";

    confirmDialog(
      `Excluir Template "${escHtml(activeTpl.name)}"`,
      `Tem certeza que deseja excluir o template "${escHtml(activeTpl.name)}"?${warningDiscText}`,
      () => {
        deleteRevisaoTemplate(activeTpl.id);
        toast(`Template "${escHtml(activeTpl.name)}" excluído.`);
        renderRevisao();
      },
    );
  };

  window.__openApplyToGrupoModal = () => {
    const menu = document.getElementById("rev-template-dropdown-menu");
    if (menu) menu.classList.remove("show");

    const activeTpl = getActiveRevisaoTemplate(S);
    const concursos = S.concursos || [];

    const rowsHTML = concursos.length === 0
      ? `<div style="text-align:center;padding:24px;color:var(--text-3);font-size:13px;">Nenhum grupo (concurso) cadastrado.</div>`
      : concursos.map((c) => {
          const discCount = (c.disciplines || []).length;
          const usingCount = (c.disciplines || []).filter((d) => (d.revisaoTemplateId || "default") === activeTpl.id).length;
          return `
            <div style="display:flex;align-items:center;justify-content:space-between;padding:12px 14px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.07);border-radius:var(--radius);gap:12px;margin-bottom:8px;">
              <div style="min-width:0;flex:1;">
                <div style="font-weight:600;font-size:13.5px;color:var(--text);">${escHtml(c.name || "Sem Nome")}</div>
                <div style="font-size:11.5px;color:var(--text-2);margin-top:2px;">
                  ${discCount} disciplina${discCount === 1 ? "" : "s"} · ${usingCount} já utiliza${usingCount === 1 ? "" : "m"} este template
                </div>
              </div>
              <button type="button" class="btn btn-sm btn-ghost" onclick="window.__confirmApplyToGrupo('${c.id}')" style="font-size:12px;font-weight:600;white-space:nowrap;padding:6px 14px;border:1px solid rgba(255,255,255,0.12);">
                Aplicar a Todas
              </button>
            </div>
          `;
        }).join("");

    const modalHTML = `
      <div style="padding:4px 0;">
        <div style="font-size:17px;font-weight:700;color:var(--text);margin-bottom:6px;">
          Aplicar Template a um Grupo
        </div>
        <div style="font-size:12.5px;color:var(--text-2);margin-bottom:18px;line-height:1.45;">
          Escolha um grupo abaixo para aplicar o template <strong>"${escHtml(activeTpl.name)}"</strong> a <strong>todas</strong> as suas disciplinas de uma só vez.
        </div>
        <div style="max-height:360px;overflow-y:auto;padding-right:4px;">
          ${rowsHTML}
        </div>
        <div style="display:flex;justify-content:flex-end;margin-top:16px;padding-top:12px;border-top:1px solid rgba(255,255,255,0.08);">
          <button type="button" class="btn btn-sm btn-ghost" onclick="window.closeModal()">Fechar</button>
        </div>
      </div>
    `;
    openModal(modalHTML, { className: "modal-md" });
  };

  window.__confirmApplyToGrupo = (grupoId) => {
    const activeTpl = getActiveRevisaoTemplate(S);
    const res = applyTemplateToGrupoDisciplines(activeTpl.id, grupoId);
    closeModal();
    if (res.success) {
      toast(`Template "${escHtml(activeTpl.name)}" aplicado a ${res.count} disciplina${res.count === 1 ? "" : "s"} do grupo!`);
    } else {
      toast(res.message || "Erro ao aplicar template ao grupo.", "error");
    }
    renderRevisao();
  };

  window.__openApplyToDisciplinesModal = () => {
    const menu = document.getElementById("rev-template-dropdown-menu");
    if (menu) menu.classList.remove("show");

    const activeTpl = getActiveRevisaoTemplate(S);
    const concursos = S.concursos || [];
    const allTemplates = getRevisaoTemplates();
    const tplMap = Object.fromEntries(allTemplates.map((t) => [t.id, t.name]));

    let totalChecked = 0;
    const groupsHtml = concursos.map((c) => {
      const discs = c.disciplines || [];
      if (discs.length === 0) return "";

      const discRows = discs.map((d) => {
        const isChecked = (d.revisaoTemplateId || "default") === activeTpl.id;
        if (isChecked) totalChecked++;
        const currentTplName = tplMap[d.revisaoTemplateId || "default"] || "Padrão";

        return `
          <label class="rev-disc-item" data-disc-id="${d.id}" data-search="${escHtml((d.name + ' ' + (c.name || '')).toLowerCase())}" style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;border-radius:var(--radius-sm);cursor:pointer;user-select:none;margin-bottom:2px;">
            <div style="display:flex;align-items:center;gap:10px;min-width:0;flex:1;">
              <input type="checkbox" class="rev-disc-checkbox" data-grupo-id="${c.id}" value="${d.id}" ${isChecked ? "checked" : ""} onchange="window.__toggleSingleDiscSelection()" style="width:16px;height:16px;accent-color:var(--primary);cursor:pointer;" />
              <div style="min-width:0;flex:1;">
                <div style="font-size:13px;font-weight:600;color:var(--text);">${escHtml(d.name)}</div>
              </div>
            </div>
            <span class="pill ${isChecked ? "pill-primary" : "pill-pending"}" style="font-size:10px;font-weight:600;margin-left:8px;white-space:nowrap;">
              ${isChecked ? "Ativo" : escHtml(currentTplName)}
            </span>
          </label>
        `;
      }).join("");

      return `
        <div class="rev-picker-group" data-grupo-id="${c.id}" style="margin-bottom:14px;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;padding:4px 8px;background:rgba(255,255,255,0.02);border-radius:var(--radius-xs);">
            <div style="font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:var(--text-3);">
              ${escHtml(c.name || "Grupo")}
            </div>
            <button type="button" class="btn-text" onclick="window.__toggleGroupDiscSelection('${c.id}')" style="font-size:11px;color:var(--primary);cursor:pointer;background:none;border:none;padding:0;">
              Alternar Grupo
            </button>
          </div>
          <div style="display:flex;flex-direction:column;gap:1px;">
            ${discRows}
          </div>
        </div>
      `;
    }).join("");

    const modalHTML = `
      <div style="padding:4px 0;">
        <div style="font-size:17px;font-weight:700;color:var(--text);margin-bottom:6px;">
          Atribuir Template a Disciplinas
        </div>
        <div style="font-size:12.5px;color:var(--text-2);margin-bottom:14px;line-height:1.45;">
          Selecione as disciplinas que devem utilizar o template <strong>"${escHtml(activeTpl.name)}"</strong>. Todos os assuntos dessas disciplinas passarão a seguir estes parâmetros.
        </div>

        <!-- Barra de busca rápida de disciplinas -->
        <div style="margin-bottom:12px;">
          <input type="text" id="disc-picker-search" class="form-input" placeholder="🔍 Filtrar disciplina..." oninput="window.__filterDiscPicker(this.value)" style="width:100%;font-size:12.5px;padding:8px 12px;" />
        </div>

        <div id="disc-picker-list" style="max-height:340px;overflow-y:auto;padding-right:4px;border:1px solid rgba(255,255,255,0.06);border-radius:var(--radius);padding:8px;">
          ${groupsHtml || '<div style="text-align:center;padding:20px;color:var(--text-3);font-size:13px;">Nenhuma disciplina cadastrada.</div>'}
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:16px;padding-top:12px;border-top:1px solid rgba(255,255,255,0.08);">
          <span id="disc-picker-counter" style="font-size:12px;color:var(--text-2);font-weight:600;">
            ${totalChecked} disciplina${totalChecked === 1 ? "" : "s"} selecionada${totalChecked === 1 ? "" : "s"}
          </span>
          <div style="display:flex;gap:10px;">
            <button type="button" class="btn btn-sm btn-ghost" onclick="window.closeModal()">Cancelar</button>
            <button type="button" id="btn-save-disc-picker" class="btn btn-sm btn-primary" onclick="window.__confirmApplyToDisciplines('${activeTpl.id}')" style="font-weight:700;">
              Salvar Atribuições
            </button>
          </div>
        </div>
      </div>
    `;
    openModal(modalHTML, { className: "modal-md" });
  };

  window.__filterDiscPicker = (query) => {
    const q = (query || "").trim().toLowerCase();
    const items = document.querySelectorAll(".rev-disc-item");
    items.forEach((item) => {
      const txt = item.getAttribute("data-search") || "";
      if (!q || txt.includes(q)) {
        item.style.display = "flex";
      } else {
        item.style.display = "none";
      }
    });
  };

  window.__toggleSingleDiscSelection = () => {
    const checkboxes = document.querySelectorAll(".rev-disc-checkbox:checked");
    const count = checkboxes.length;
    const counterEl = document.getElementById("disc-picker-counter");
    if (counterEl) {
      counterEl.innerText = `${count} disciplina${count === 1 ? "" : "s"} selecionada${count === 1 ? "" : "s"}`;
    }
  };

  window.__toggleGroupDiscSelection = (grupoId) => {
    const cbs = Array.from(document.querySelectorAll(`.rev-disc-checkbox[data-grupo-id="${grupoId}"]`));
    if (cbs.length === 0) return;
    const allChecked = cbs.every((cb) => cb.checked);
    cbs.forEach((cb) => (cb.checked = !allChecked));
    window.__toggleSingleDiscSelection();
  };

  window.__confirmApplyToDisciplines = (tplId) => {
    const cbs = document.querySelectorAll(".rev-disc-checkbox:checked");
    const selectedDiscIds = Array.from(cbs).map((cb) => cb.value);
    const activeTpl = getRevisaoTemplateById(tplId) || getActiveRevisaoTemplate(S);

    applyTemplateToDisciplines(tplId, selectedDiscIds);
    closeModal();
    toast(`Template "${escHtml(activeTpl.name)}" atribuído a ${selectedDiscIds.length} disciplina${selectedDiscIds.length === 1 ? "" : "s"}!`);
    renderRevisao();
  };

  window.__saveRevisaoConfig = () => {
    window.__saveFSRSSettings();
  };

  window.__openExecuteReviewModal = (concId, discId, subId, isHero = false) => {
    openExecuteReviewModal(concId, discId, subId, isHero);
  };

  window.__toggleSecondRecommendation = () => {
    showSecondRecommendation = !showSecondRecommendation;
    renderRevisao();
  };

  window.__startReviewTimer = (concId, discId, subId, slotMinutes) => {
    openExecuteReviewModal(concId, discId, subId);
    setTimeout(() => {
      window.__toggleModalTimer();
    }, 200);
  };

  window.__toggleModalTimer = () => {
    if (modalTimer.running) {
      // Pause
      if (modalTimer.startedAt) {
        modalTimer.accumulatedMs += Date.now() - modalTimer.startedAt;
      }
      modalTimer.startedAt = null;
      modalTimer.running = false;
      stopModalTimerTicker();
      restoreDocTitle();
    } else {
      // Start / Resume
      modalTimer.userEngaged = true;
      modalTimer.running = true;
      modalTimer.startedAt = Date.now();
      startModalTimerTicker();
    }
    updateModalTimerDisplay();
  };

  window.__addModalTimer = (mins) => {
    modalTimer.countdownInitialSec += mins * 60;
    updateModalTimerDisplay();
  };

  window.__resetModalTimer = () => {
    stopModalTimerTicker();
    restoreDocTitle();
    const defaultSlot = S.revisaoConfig?.slotMinutes || 40;
    modalTimer.running = false;
    modalTimer.startedAt = null;
    modalTimer.accumulatedMs = 0;
    modalTimer.userEngaged = false;
    modalTimer.manualMinutes = null;
    modalTimer.countdownInitialSec = defaultSlot * 60;

    const digitsView = document.getElementById("rev-timer-digits-view");
    const savedView = document.getElementById("rev-timer-saved-view");
    const manualView = document.getElementById("rev-timer-manual-view");
    if (digitsView) digitsView.style.display = "block";
    if (savedView) savedView.style.display = "none";
    if (manualView) manualView.style.display = "none";

    updateModalTimerDisplay();
  };

  window.__switchModalTimerMode = (mode) => {
    modalTimer.mode = mode;
    ["stopwatch", "countdown", "manual"].forEach((m) => {
      const btn = document.getElementById(`btn-timer-mode-${m}`);
      if (btn) {
        if (m === mode) btn.classList.add("active");
        else btn.classList.remove("active");
      }
    });

    const digitsView = document.getElementById("rev-timer-digits-view");
    const savedView = document.getElementById("rev-timer-saved-view");
    const manualView = document.getElementById("rev-timer-manual-view");
    const swControls = document.getElementById("rev-timer-controls-stopwatch");
    const cdControls = document.getElementById("rev-timer-controls-countdown");

    if (savedView) savedView.style.display = "none";

    if (mode === "manual") {
      if (digitsView) digitsView.style.display = "none";
      if (manualView) manualView.style.display = "block";
      const input = document.getElementById("rev-manual-timer-input");
      if (input && modalTimer.manualMinutes !== null) {
        input.value = modalTimer.manualMinutes;
      }
    } else {
      if (digitsView) digitsView.style.display = "block";
      if (manualView) manualView.style.display = "none";
      if (swControls) swControls.style.display = mode === "stopwatch" ? "flex" : "none";
      if (cdControls) cdControls.style.display = mode === "countdown" ? "flex" : "none";
    }
    updateModalTimerDisplay();
  };

  window.__saveModalTimer = () => {
    freezeModalTimer();
    const elapsedSec = getModalTimerElapsedSeconds();
    if (elapsedSec <= 0) {
      toast("Inicie o cronômetro antes de salvar o tempo.", "error");
      return;
    }
    const digitsView = document.getElementById("rev-timer-digits-view");
    const savedView = document.getElementById("rev-timer-saved-view");
    const savedSummary = document.getElementById("rev-timer-saved-summary");

    if (digitsView) digitsView.style.display = "none";
    if (savedView) savedView.style.display = "block";
    if (savedSummary) savedSummary.innerText = `${formatSecondsToHuman(elapsedSec)} (${formatSecondsToDigital(elapsedSec)})`;

    toast(`Tempo salvo com sucesso! (${formatSecondsToHuman(elapsedSec)})`);
  };

  window.__editModalTimer = () => {
    const digitsView = document.getElementById("rev-timer-digits-view");
    const savedView = document.getElementById("rev-timer-saved-view");
    if (digitsView) digitsView.style.display = "block";
    if (savedView) savedView.style.display = "none";
    updateModalTimerDisplay();
  };

  window.__confirmModalManualTimer = () => {
    const input = document.getElementById("rev-manual-timer-input");
    const val = parseInt(input?.value, 10);
    if (isNaN(val) || val < 0) {
      toast("Informe um valor válido em minutos.", "error");
      return;
    }
    modalTimer.manualMinutes = val;
    modalTimer.userEngaged = val > 0;
    const status = document.getElementById("rev-manual-timer-status");
    if (status) {
      if (val > 0) {
        status.innerHTML = `<span style="color:var(--success);font-weight:700;">✓ ${val} minutos registrados para esta revisão!</span>`;
      } else {
        status.innerHTML = `<span style="color:var(--text-3);">Tempo zerado (não cronometrado).</span>`;
      }
    }
    toast(`Tempo definido: ${val} min`);
  };

  window.__confirmModalQuestions = () => {
    const total =
      parseInt(document.getElementById("rev-stat-total")?.value, 10) || 0;
    let correct =
      parseInt(document.getElementById("rev-stat-correct")?.value, 10) || 0;
    if (correct > total) correct = total;

    if (total <= 0) {
      toast("Informe o total de questões para confirmar.", "error");
      return;
    }

    modalSavedQuestionStats = {
      total,
      correct,
      errors: [],
    };

    const errors = total - correct;
    const accRate = Math.round((correct / total) * 100);

    const formBox = document.getElementById("rev-questions-form");
    const savedBox = document.getElementById("rev-questions-saved-view");
    const summaryText = document.getElementById("rev-questions-saved-summary");
    if (formBox) formBox.style.display = "none";
    if (savedBox) savedBox.style.display = "block";
    if (summaryText) {
      summaryText.innerHTML = `<strong>${total} questões</strong> (${correct} acertos / ${errors} erros · <strong>${accRate}%</strong>)`;
    }
    toast("Informações salvas com sucesso!");
  };

  window.__editModalQuestions = () => {
    const formBox = document.getElementById("rev-questions-form");
    const savedBox = document.getElementById("rev-questions-saved-view");
    if (formBox) formBox.style.display = "block";
    if (savedBox) savedBox.style.display = "none";
  };

  window.__calcRevErrorRate = () => {
    const total =
      parseInt(document.getElementById("rev-stat-total")?.value, 10) || 0;
    const correct =
      parseInt(document.getElementById("rev-stat-correct")?.value, 10) || 0;
    const feedback = document.getElementById("rev-stat-calc-feedback");
    if (!feedback) return;

    if (total > 0) {
      const err = Math.max(0, total - correct);
      const rate = Math.round((err / total) * 100);
      const accRate = Math.round((correct / total) * 100);
      feedback.innerHTML = `Taxa de acertos: <strong style="color:var(--success);">${accRate}%</strong> (${correct}/${total}) · Erros: <strong style="color:var(--danger);">${rate}%</strong> (${err})`;
    } else {
      feedback.innerHTML =
        "Informe os valores para atualizar a taxa de erro real no algoritmo.";
    }
  };

  window.__revealEvaluationButtons = () => {
    const initBtn = document.getElementById("rev-modal-initial-btn");
    const ratingsBox = document.getElementById("rev-modal-ratings-container");
    if (initBtn) initBtn.style.display = "none";
    if (ratingsBox) {
      ratingsBox.style.display = "block";
      ratingsBox.classList.add("animate-float-in");
    }
  };

  window.__submitReviewRating = (concId, discId, subId, rating) => {
    const conc = getConcursoById(concId);
    const disc = (conc?.disciplines || []).find((d) => d.id === discId);
    const subject = (disc?.subjects || []).find((s) => s.id === subId);
    if (!subject) return toast("Assunto não encontrado", "error");

    // Save snapshot for Undo
    currentReviewSnapshot = {
      concId,
      discId,
      subId,
      fsrs: JSON.parse(JSON.stringify(subject.fsrs || {})),
      metrics: subject.metrics
        ? JSON.parse(JSON.stringify(subject.metrics))
        : null,
      studiedDates: subject.studiedDates ? [...subject.studiedDates] : [],
      savedQuestions: modalSavedQuestionStats
        ? { ...modalSavedQuestionStats }
        : null,
    };

    // If questions were entered in input fields even without clicking confirm button, capture them
    const totalInput =
      parseInt(document.getElementById("rev-stat-total")?.value, 10) || 0;
    const correctInput =
      parseInt(document.getElementById("rev-stat-correct")?.value, 10) || 0;
    const totalQ = modalSavedQuestionStats
      ? modalSavedQuestionStats.total
      : totalInput;
    const correctQ = modalSavedQuestionStats
      ? modalSavedQuestionStats.correct
      : Math.min(correctInput, totalInput);

    const questionStats =
      totalQ > 0
        ? {
            total: totalQ,
            correct: correctQ,
            errors: [],
          }
        : null;

    // Freeze and capture timer immediately (accumulates any ongoing running time)
    freezeModalTimer();

    const totalTimeSeconds = getModalTimerElapsedSeconds();

    // Captura se este assunto era a recomendação principal do Card Hero ANTES do recalculo do FSRS
    const recsBeforeReview = getTodayRecommendations(concId, currentTab);
    const isSuggestedPrimary = Boolean(
      (modalReviewContext.subjectId === subId && modalReviewContext.isSuggestedPrimary) ||
      (recsBeforeReview?.primary && recsBeforeReview.primary.subjectId === subId)
    );

    const result = recordSubjectReview(
      concId,
      discId,
      subId,
      rating,
      questionStats,
      getStudyDateISO(),
      totalTimeSeconds,
    );

    if (currentReviewSnapshot && result.session) {
      currentReviewSnapshot.sessionId = result.session.id;
    }

    let formattedTime = "Não cronometrado";
    let timeSub = "Tempo de revisão não registrado (opcional)";
    if (totalTimeSeconds >= 3600) {
      const h = Math.floor(totalTimeSeconds / 3600);
      const m = Math.floor((totalTimeSeconds % 3600) / 60);
      const s = totalTimeSeconds % 60;
      formattedTime = s > 0 ? `${h}h ${m} min e ${s}s` : `${h}h ${m} min`;
      timeSub = "Sessão aprofundada no assunto";
    } else if (totalTimeSeconds >= 60) {
      const m = Math.floor(totalTimeSeconds / 60);
      const s = totalTimeSeconds % 60;
      formattedTime = s > 0 ? `${m} min e ${s}s` : `${m} min`;
      timeSub = "Foco dedicado no assunto";
    } else if (totalTimeSeconds > 0) {
      formattedTime = `${totalTimeSeconds} segundos`;
      timeSub = "Revisão relâmpago";
    }

    // Parse newly calculated next review date
    let formattedDate = "Em breve";
    let weekday = "";
    if (result.fsrs?.nextReview) {
      const cleanDateStr = String(result.fsrs.nextReview).split("T")[0];
      const parts = cleanDateStr.split("-");
      if (parts.length === 3) {
        const d = new Date(
          parseInt(parts[0], 10),
          parseInt(parts[1], 10) - 1,
          parseInt(parts[2], 10),
        );
        formattedDate = `${parts[2]}/${parts[1]}/${parts[0]}`;
        const daysOfWeek = [
          "Domingo",
          "Segunda-feira",
          "Terça-feira",
          "Quarta-feira",
          "Quinta-feira",
          "Sexta-feira",
          "Sábado",
        ];
        weekday = daysOfWeek[d.getDay()];
      }
    }
    const scheduledDays = result.fsrs?.scheduledDays || 1;
    const daysLabel =
      scheduledDays === 1 ? "em 1 dia" : `em ${scheduledDays} dias`;

    // Grava metadados da revisão diária concluída para o Card Hero SOMENTE se o assunto revisado era a recomendação principal do Card Hero
    // e ainda não existe uma recomendação concluída registrada para hoje
    const hasExistingCompletedDaily = Boolean(
      getCompletedDailyReview(concId, currentTab),
    );

    if (isSuggestedPrimary && !hasExistingCompletedDaily) {
      const parentSub = subject?.parentId
        ? (disc?.subjects || []).find((s) => s.id === subject.parentId)
        : null;

      setCompletedDailyReview(concId, currentTab, {
        date: getStudyDateISO(),
        subjectId: subId,
        subjectName: subject?.name || "",
        disciplineId: discId,
        disciplineName: disc?.name || "",
        parentSubjectName: parentSub ? parentSub.name : null,
        disciplineTags: disc?.tags || [],
        subjectTags: subject?.tags || [],
        concursoName: conc?.name || "",
        concursoId: concId,
        nextReviewFormatted: formattedDate,
        weekday,
        scheduledDays,
        stabilityDays: (result.fsrs?.stability || 0).toFixed(1),
        retrievability: Math.round((result.fsrs?.retrievability ?? 1) * 100),
        formattedTime,
        reviewedAt: new Date().toISOString(),
      });
      persist();
    }

    modalReviewContext = {
      isSuggestedPrimary: false,
      subjectId: null,
      disciplineId: null,
      concursoId: null,
    };

    // Transform flashcard into concluded state
    const cardEl = document.getElementById("rev-modal-flashcard");
    if (cardEl) {
      cardEl.innerHTML = `
        <div class="rev-modal-concluded-box animate-scale-in">
          <div class="rev-modal-concluded-icon">🎉</div>
          <div class="rev-modal-concluded-title">Assunto revisado com sucesso!</div>
          <div class="rev-modal-concluded-desc">
            Você irá ver este assunto novamente no dia:
          </div>
          <div class="rev-modal-concluded-date">
            🗓️ ${formattedDate} ${weekday ? `(${weekday})` : ""} <span class="rev-modal-concluded-days">· ${daysLabel}</span>
          </div>
          <div class="rev-modal-concluded-stats">
            Estabilidade FSRS: <strong>${(result.fsrs?.stability || 0).toFixed(1)} dias</strong> · Retenção estimada: <strong>${Math.round((result.fsrs?.retrievability ?? 1) * 100)}%</strong>
          </div>
        </div>
      `;
    }

    // Hide rating buttons and show Undo / Close actions
    const ratingsBox = document.getElementById("rev-modal-ratings-container");
    if (ratingsBox) ratingsBox.style.display = "none";

    const initialBtn = document.getElementById("rev-modal-initial-btn");
    if (initialBtn) initialBtn.style.display = "none";

    const concludedActions = document.getElementById(
      "rev-modal-concluded-actions",
    );
    if (concludedActions) {
      concludedActions.style.display = "block";
      concludedActions.innerHTML = `
        <div class="flex items-center justify-center gap12 flex-wrap animate-float-in">
          <button class="btn btn-sm btn-ghost rev-btn-undo" onclick="window.__undoReview('${concId}', '${discId}', '${subId}')">
            ↩️ Desfazer revisão
          </button>
          <button class="btn btn-sm btn-primary" onclick="window.__closeModal(); window.__refreshRevisao();" style="border-radius:var(--radius-pill);padding:8px 24px;font-weight:700;">
            Concluir & Fechar ✓
          </button>
        </div>
      `;
    }

    // HIDE lower timer & question panels and SHOW session summary panel
    const lowerPanels = document.getElementById("rev-modal-lower-panels");
    if (lowerPanels) lowerPanels.style.display = "none";

    const summaryPanel = document.getElementById(
      "rev-modal-session-summary-panel",
    );
    if (summaryPanel) {
      summaryPanel.style.display = "block";
      const errQ = Math.max(0, totalQ - correctQ);
      const accRate = totalQ > 0 ? Math.round((correctQ / totalQ) * 100) : 0;

      const questionsCardHtml =
        totalQ > 0
          ? `
        <div class="rev-summary-card-value mb4" style="font-size:14px;">${totalQ} questões feitas</div>
        <div class="rev-summary-metrics-stack mb6">
          <div>🟢 Acertos: <strong style="color:var(--success);font-size:14px;">${correctQ}</strong></div>
          <div>🔴 Erros: <strong style="color:var(--danger);font-size:14px;">${errQ}</strong></div>
          <div>Aproveitamento: <strong style="color:var(--primary-text);font-size:14px;">${accRate}%</strong></div>
        </div>
        <div class="rev-summary-card-note mt4">
          Os dados de resolução foram incorporados aos agendamentos futuros.
        </div>
      `
          : `
        <div class="rev-summary-card-value" style="font-size:13px;color:var(--text-3);">Sem questões registradas</div>
        <div class="rev-summary-card-sub" style="font-size:11.5px;margin-bottom:6px;">Revisão teórica / flashcard puro</div>
        <div class="rev-summary-card-note mt4">
          Os agendamentos futuros serão calculados com base na fixação.
        </div>
      `;

      summaryPanel.innerHTML = `
        <div class="rev-modal-summary-panel animate-scale-in">
          <div class="rev-summary-header">
            <span>📋 Resumo de Desempenho da Sessão</span>
          </div>
          <div class="rev-summary-grid">
            <div class="rev-summary-card">
              <div class="rev-summary-card-icon">⏱️</div>
              <div class="rev-summary-card-label">Tempo de Revisão</div>
              <div class="rev-summary-card-value" style="font-size:16px;margin:4px 0;">${formattedTime}</div>
              <div class="rev-summary-card-sub" style="font-size:12px;margin-bottom:6px;">${totalTimeSeconds > 0 ? `Você dedicou ${formattedTime} a esta revisão.` : "Esta revisão foi concluída sem cronômetro ativo."}</div>
              <div class="rev-summary-card-note mt4">
                ${totalTimeSeconds > 0 ? "Sessão registrada no seu histórico de estudos." : "Revisão concluída com sucesso sem contagem de tempo."}
              </div>
            </div>
            <div class="rev-summary-card">
              <div class="rev-summary-card-icon">📊</div>
              <div class="rev-summary-card-label">Questões Resolvidas</div>
              ${questionsCardHtml}
            </div>
          </div>
        </div>
      `;
    }

    // Update background data
    renderRevisao();
    renderSidebar();

    const ratingNames = {
      [RATING.AGAIN]: "Errei",
      [RATING.HARD]: "Difícil",
      [RATING.GOOD]: "Bom",
      [RATING.EASY]: "Fácil",
    };
    toast(
      `Revisão registrada (${ratingNames[rating]}) · Agendado para ${formattedDate}!`,
    );
  };

  window.__undoReview = (concId, discId, subId) => {
    if (currentReviewSnapshot) {
      undoSubjectReview(concId, discId, subId, currentReviewSnapshot);
      currentReviewSnapshot = null;
      clearCompletedDailyReview(concId, currentTab, subId);
      persist();
      toast("Avaliação desfeita! Escolha uma nova nota.");
      openExecuteReviewModal(concId, discId, subId);
      setTimeout(() => {
        window.__revealEvaluationButtons();
      }, 80);
      renderRevisao();
      renderSidebar();
    }
  };

  window.__refreshRevisao = () => {
    renderRevisao();
    renderSidebar();
    const detailContainer = document.getElementById("page-assunto-detail");
    if (detailContainer && detailContainer.classList.contains("active") && window.__currentSubjectContext) {
      renderSubjectDetail(
        window.__currentSubjectContext.concId,
        window.__currentSubjectContext.discId,
        window.__currentSubjectContext.subId,
        window.__currentSubjectContext.fromSource,
      );
    }
  };

  window.__onModalClose = () => {
    stopModalTimerTicker();
    restoreDocTitle();
  };

  if (typeof document !== "undefined" && !window.__revTabVisibilityRegistered) {
    window.__revTabVisibilityRegistered = true;
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && modalTimer && modalTimer.running) {
        updateModalTimerDisplay();
      }
    });
    window.addEventListener("focus", () => {
      if (modalTimer && modalTimer.running) {
        updateModalTimerDisplay();
      }
    });
    document.addEventListener("click", (e) => {
      const menu = document.getElementById("rev-template-dropdown-menu");
      const btn = document.getElementById("rev-template-menu-btn");
      if (menu && menu.classList.contains("show")) {
        if (btn && btn.contains(e.target)) return;
        if (!menu.contains(e.target)) {
          menu.classList.remove("show");
        }
      }
    });
  }
}

function escHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
