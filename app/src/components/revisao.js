/* ═══════════════════════════════════════════════
   PAPIREI — Revisão Inteligente & Algoritmo FSRS
   Recomendação estratégica diária de revisão com modelagem biológica de memória (DSR)
   ═══════════════════════════════════════════════ */

import {
  S, persist, getBlockColor,
  getActiveConcursos, getConcursoById, getDisciplineById,
  computePapireiScores, getTodayRecommendations,
  recordSubjectReview, previewIntervals, RATING, STATE,
} from '../state.js';
import { openModal, closeModal, toast, confirmDialog } from './modal.js';
import { renderSidebar } from './sidebar.js';

// Internal UI state
let activeTimer = null;
let timerSecondsRemaining = 0;
let timerRunning = false;
let showSecondRecommendation = false;

// ══════════════════════════════════════════════
// MAIN RENDER
// ══════════════════════════════════════════════

export function renderRevisao() {
  const container = document.getElementById('page-revisao');
  if (!container) return;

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
  const selectedConcId = S.revisaoConfig?.selectedConcursoId || concursos[0].id;
  const currentConcurso = getConcursoById(selectedConcId) || concursos[0];

  // If no disciplines in selected concurso
  if (!currentConcurso.disciplines || currentConcurso.disciplines.length === 0) {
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

  // Compute recommendations
  const recommendations = getTodayRecommendations(currentConcurso.id);
  const primary = recommendations.primary;
  const secondary = recommendations.secondary;
  const allCandidates = recommendations.all;
  const cfg = S.revisaoConfig || { slotMinutes: 40, maxDaysPerDiscipline: 7, requestRetention: 0.90 };

  // ── Build HTML sections ──
  const selectorHTML = buildConcursoSelector(concursos, currentConcurso.id);
  const heroHTML = buildHeroSection(primary, secondary, cfg);
  const queueHTML = buildQueueSection(allCandidates);

  container.innerHTML = `
    <div class="animate-float-in">
      <div class="flex items-center justify-between gap16 mb16 flex-wrap">
        <div>
          <div class="page-title" style="margin-bottom:4px;">Revisão Ativa</div>
          <div class="page-sub">Recomendação estratégica diária guiada pelo algoritmo FSRS e análise de desempenho</div>
        </div>
        <div class="flex items-center gap8">
          <button class="btn btn-sm btn-ghost" onclick="window.__openRevisaoConfigModal()" title="Configurações do Algoritmo FSRS">
            ⚙️ Parâmetros & Pesos
          </button>
        </div>
      </div>

      ${selectorHTML}
      ${heroHTML}
      ${queueHTML}
    </div>
  `;

  registerGlobalHandlers();
}

// ══════════════════════════════════════════════
// CONCURSO SELECTOR BAR
// ══════════════════════════════════════════════

function buildConcursoSelector(concursos, selectedId) {
  const options = concursos.map(c => `
    <option value="${c.id}" ${c.id === selectedId ? 'selected' : ''}>
      📁 ${escHtml(c.name)} (${c.disciplines?.length || 0} disc.)
    </option>
  `).join('');

  const cfg = S.revisaoConfig || {};
  const slotMin = cfg.slotMinutes || 40;
  const maxDays = cfg.maxDaysPerDiscipline || 7;
  const retention = Math.round((cfg.requestRetention || 0.90) * 100);

  return `
    <div class="rev-filter-bar card mb20">
      <div class="rev-filter-inner">
        <div class="rev-filter-label">Grupo Ativo:</div>
        <select class="form-input rev-filter-select" onchange="window.__selectRevisaoConcurso(this.value)">
          ${options}
        </select>
        <div class="rev-filter-badges">
          <span class="pill pill-active" title="Tempo diário da sessão de revisão">⏱️ ${slotMin} min/dia</span>
          <span class="pill pill-pending" title="Tempo máximo de molho sem revisão">⏳ Molho: máx ${maxDays}d</span>
          <span class="pill temp-cold-pill" title="Retenção biológica alvo FSRS">🧠 Alvo: ${retention}%</span>
        </div>
      </div>
    </div>
  `;
}

// ══════════════════════════════════════════════
// HERO SECTION (TODAY'S 40 MIN RECOMMENDATION)
// ══════════════════════════════════════════════

function buildHeroSection(primary, secondary, cfg) {
  if (!primary) {
    return `
      <div class="card mb20">
        <div class="card-body" style="text-align:center;padding:32px 20px;">
          <div style="font-size:36px;margin-bottom:12px;">🎉</div>
          <h3 style="font-size:16px;font-weight:600;color:var(--text);margin-bottom:6px;">Nenhuma revisão pendente para hoje</h3>
          <p style="font-size:13px;color:var(--text-2);">Todos os assuntos estão com a retenção FSRS em dia!</p>
        </div>
      </div>
    `;
  }

  const slotMinutes = cfg.slotMinutes || 40;
  const tempClass = primary.temperature === 'hot' ? 'hot' : primary.temperature === 'warm' ? 'warm' : 'cold';
  const tempIcon = primary.temperature === 'hot' ? '🔥' : primary.temperature === 'warm' ? '🟡' : '🔵';
  const tempName = primary.temperature === 'hot' ? 'Quente' : primary.temperature === 'warm' ? 'Morna' : 'Fria';

  const retPercent = Math.round(primary.retrievability * 100);
  const retColor = retPercent < 80 ? 'var(--danger)' : retPercent < 90 ? 'var(--warning)' : 'var(--success)';
  const errorPercent = Math.round(primary.difficulty * 100);
  const weightPercent = primary.disciplineWeight != null ? `${primary.disciplineWeight}%` : `${Math.round(primary.relevance * 100)}% rel.`;

  const deltaText = primary.deltaDays === 0
    ? 'Hoje / Recente'
    : `${primary.deltaDays} dia${primary.deltaDays !== 1 ? 's' : ''} atrás`;

  // Secondary card HTML
  let secondaryHTML = '';
  if (secondary && showSecondRecommendation) {
    const sTempClass = secondary.temperature === 'hot' ? 'hot' : secondary.temperature === 'warm' ? 'warm' : 'cold';
    const sRetPercent = Math.round(secondary.retrievability * 100);
    const sRetColor = sRetPercent < 80 ? 'var(--danger)' : sRetPercent < 90 ? 'var(--warning)' : 'var(--success)';

    secondaryHTML = `
      <div class="rev-secondary-card card mt16 animate-float-in">
        <div class="card-header flex items-center justify-between" style="background:var(--surface-2);">
          <span>⭐ 2º Assunto Recomendado (Extensão de Sessão)</span>
          <button class="btn btn-xs btn-ghost" onclick="window.__toggleSecondRecommendation()">✕ Ocultar</button>
        </div>
        <div class="card-body">
          <div class="rev-hero-header">
            <div class="rev-hero-disc">${escHtml(secondary.disciplineName)}</div>
            <div class="rev-hero-title">${escHtml(secondary.subjectName)}</div>
          </div>
          <div class="rev-metrics-grid">
            <div class="rev-metric-pill temp-${sTempClass}-pill">
              <span class="rev-metric-label">Temperatura:</span>
              <strong>${secondary.temperature.toUpperCase()}</strong>
            </div>
            <div class="rev-metric-pill">
              <span class="rev-metric-label">Retenção FSRS:</span>
              <strong style="color:${sRetColor}">${sRetPercent}%</strong>
            </div>
            <div class="rev-metric-pill">
              <span class="rev-metric-label">Taxa de Erro:</span>
              <strong>${Math.round(secondary.difficulty * 100)}%</strong>
            </div>
            <div class="rev-metric-pill">
              <span class="rev-metric-label">Score Papirei:</span>
              <strong style="color:var(--primary-text);">${secondary.score} pts</strong>
            </div>
          </div>
          <div class="flex gap10 mt16 flex-wrap">
            <button class="btn btn-sm btn-primary" onclick="window.__openExecuteReviewModal('${secondary.concursoId}', '${secondary.disciplineId}', '${secondary.subjectId}')">
              ✍️ Revisar 2º Assunto
            </button>
          </div>
        </div>
      </div>
    `;
  }

  return `
    <div class="rev-hero-card card mb20">
      <div class="rev-hero-banner">
        <div class="rev-hero-banner-left">
          <span class="rev-hero-tag">🎯 RECOMENDAÇÃO DO DIA</span>
          <span class="rev-hero-slot">Sessão sugerida: ${slotMinutes} minutos</span>
        </div>
        <div class="rev-hero-banner-right">
          <span class="rev-score-badge">Score: <strong>${primary.score}</strong></span>
        </div>
      </div>

      <div class="card-body">
        <div class="rev-hero-header">
          <div class="rev-hero-concurso">📁 ${escHtml(primary.concursoName)}</div>
          <div class="flex items-center gap8 flex-wrap">
            <div class="rev-hero-disc">${escHtml(primary.disciplineName)}</div>
            ${(primary.disciplineTags || []).map(t => `<span class="papirei-tag">🏷️ ${escHtml(t)}</span>`).join('')}
          </div>
          <div class="flex items-center gap10 flex-wrap mt4">
            <h2 class="rev-hero-title" style="margin:0;">${escHtml(primary.subjectName)}</h2>
            ${(primary.subjectTags || []).map(t => `<span class="papirei-tag-subject">🏷️ ${escHtml(t)}</span>`).join('')}
          </div>
        </div>

        <div class="rev-metrics-grid mb20">
          <div class="rev-metric-card temp-${tempClass}-card">
            <div class="rev-metric-icon">${tempIcon}</div>
            <div class="rev-metric-info">
              <div class="rev-metric-caption">Temperatura</div>
              <div class="rev-metric-val">${tempName}</div>
              <div class="rev-metric-sub">Fator F = ${primary.temperatureFactor}</div>
            </div>
          </div>

          <div class="rev-metric-card">
            <div class="rev-metric-icon">🧠</div>
            <div class="rev-metric-info">
              <div class="rev-metric-caption">Retenção FSRS</div>
              <div class="rev-metric-val" style="color:${retColor}">${retPercent}%</div>
              <div class="rev-metric-sub">${primary.isDue ? '⚠️ Vencida / Crítica' : 'Estável'}</div>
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
              <div class="rev-metric-sub">Último: ${deltaText}</div>
            </div>
          </div>
        </div>

        <div class="flex items-center gap12 flex-wrap">
          <button class="btn btn-primary" onclick="window.__startReviewTimer('${primary.concursoId}', '${primary.disciplineId}', '${primary.subjectId}', ${slotMinutes})">
            ⏱️ Iniciar Timer (${slotMinutes} min)
          </button>
          <button class="btn btn-success" onclick="window.__openExecuteReviewModal('${primary.concursoId}', '${primary.disciplineId}', '${primary.subjectId}')">
            ✓ Concluir & Avaliar FSRS
          </button>
          ${secondary && !showSecondRecommendation ? `
            <button class="btn btn-ghost ml-auto" onclick="window.__toggleSecondRecommendation()">
              ➕ Revisar 2º Assunto (${escHtml(secondary.subjectName)})
            </button>
          ` : ''}
        </div>

        ${secondaryHTML}
      </div>
    </div>
  `;
}

// ══════════════════════════════════════════════
// QUEUE SECTION (RANKING COMPLETO DOS ASSUNTOS)
// ══════════════════════════════════════════════

function buildQueueSection(candidates) {
  if (!candidates || candidates.length === 0) return '';

  const rows = candidates.map((item, idx) => {
    const rank = idx + 1;
    const tempClass = item.temperature === 'hot' ? 'hot' : item.temperature === 'warm' ? 'warm' : 'cold';
    const retPercent = Math.round(item.retrievability * 100);
    const retColor = retPercent < 80 ? 'var(--danger)' : retPercent < 90 ? 'var(--warning)' : 'var(--success)';
    const errorPercent = Math.round(item.difficulty * 100);

    const statusBadge = item.isDue
      ? `<span class="pill pill-danger" style="font-size:10px;">Vencida</span>`
      : `<span class="pill pill-active" style="font-size:10px;">Em dia</span>`;

    return `
      <div class="rev-queue-row">
        <div class="rev-queue-rank">${rank}</div>
        <div class="rev-queue-temp">
          <span class="pill temp-${tempClass}-pill" style="font-size:10px;">${item.temperature[0].toUpperCase()}</span>
        </div>
        <div class="rev-queue-main">
          <div class="flex items-center gap6 flex-wrap">
            <div class="rev-queue-title">${escHtml(item.subjectName)}</div>
            ${(item.subjectTags || []).map(t => `<span class="papirei-tag-subject" style="font-size:9.5px;padding:0 5px;">🏷️ ${escHtml(t)}</span>`).join('')}
          </div>
          <div class="rev-queue-sub flex items-center gap6 flex-wrap">
            <span>${escHtml(item.disciplineName)} · ${item.concursoName}</span>
            ${(item.disciplineTags || []).map(t => `<span class="papirei-tag" style="font-size:9.5px;padding:0 5px;">🏷️ ${escHtml(t)}</span>`).join('')}
          </div>
        </div>
        <div class="rev-queue-metric" title="Retenção biológica estimada">
          <span class="fs11 text-3">Retenção</span>
          <strong style="color:${retColor};font-size:13px;">${retPercent}%</strong>
        </div>
        <div class="rev-queue-metric" title="Taxa de erro nas questões">
          <span class="fs11 text-3">Erro</span>
          <strong style="font-size:13px;">${errorPercent}%</strong>
        </div>
        <div class="rev-queue-score" title="Score final do algoritmo Papirei">
          <span class="fs11 text-3">Score</span>
          <strong style="color:var(--primary-text);font-size:14px;">${item.score}</strong>
        </div>
        <div class="rev-queue-status">
          ${statusBadge}
        </div>
        <div class="rev-queue-actions">
          <button class="btn btn-xs btn-ghost" onclick="window.__openExecuteReviewModal('${item.concursoId}', '${item.disciplineId}', '${item.subjectId}')">
            Revisar
          </button>
        </div>
      </div>
    `;
  }).join('');

  return `
    <div class="card mb20">
      <div class="card-header flex items-center justify-between">
        <span style="display:flex;align-items:center;gap:8px;">
          <span>📋</span> Fila Geral de Prioridade de Revisão (${candidates.length} assuntos)
        </span>
      </div>
      <div class="rev-queue-list">
        ${rows}
      </div>
    </div>
  `;
}

// ══════════════════════════════════════════════
// MODALS (EXECUÇÃO DE REVISÃO E AVALIAÇÃO FSRS)
// ══════════════════════════════════════════════

function openExecuteReviewModal(concursoId, disciplineId, subjectId) {
  const conc = getConcursoById(concursoId);
  if (!conc) return toast('Grupo não encontrado', 'error');

  const disc = (conc.disciplines || []).find(d => d.id === disciplineId);
  if (!disc) return toast('Disciplina não encontrada', 'error');

  const subject = (disc.subjects || []).find(s => s.id === subjectId);
  if (!subject) return toast('Assunto não encontrado', 'error');

  const reqRet = S.revisaoConfig?.requestRetention || 0.90;
  const intervals = previewIntervals(subject.fsrs, reqRet);

  const againDays = intervals[RATING.AGAIN].interval;
  const hardDays = intervals[RATING.HARD].interval;
  const goodDays = intervals[RATING.GOOD].interval;
  const easyDays = intervals[RATING.EASY].interval;

  openModal(`
    <div class="modal-title" style="font-size:16px;">Sessão de Revisão & Avaliação FSRS</div>
    <div class="modal-sub" style="margin-bottom:12px;font-size:12px;">
      <strong style="color:var(--primary-text);">${escHtml(disc.name)}</strong> · ${escHtml(subject.name)} <span class="fs11 text-3">(${escHtml(conc.name)})</span>
    </div>

    <!-- Timer Widget inside Modal -->
    <div class="rev-modal-timer-box mb12">
      <div class="rev-modal-timer-digits" id="modal-timer-display">40:00</div>
      <div class="flex gap6 justify-center">
        <button class="btn btn-xs btn-primary" id="btn-timer-toggle" onclick="window.__toggleModalTimer()">▶ Iniciar Timer</button>
        <button class="btn btn-xs btn-ghost" onclick="window.__addModalTimer(5)">+5 min</button>
        <button class="btn btn-xs btn-ghost" onclick="window.__addModalTimer(10)">+10 min</button>
        <button class="btn btn-xs btn-ghost" onclick="window.__resetModalTimer(40)">Reset</button>
      </div>
    </div>

    <!-- Questions stats -->
    <div class="card mb12" style="background:var(--surface-2);">
      <div class="card-body" style="padding:10px 12px;">
        <div class="fs11 font-semibold text-1 mb6">📊 Questões Resolvidas (Opcional)</div>
        <div class="grid2 gap8 mb4">
          <div>
            <label class="form-label fs10" style="margin-bottom:2px;">Total Questões</label>
            <input type="number" id="rev-stat-total" min="0" placeholder="Ex: 10" class="form-input" style="margin-bottom:0;padding:6px 10px;font-size:12px;"
              oninput="window.__calcRevErrorRate()">
          </div>
          <div>
            <label class="form-label fs10" style="margin-bottom:2px;">Acertos</label>
            <input type="number" id="rev-stat-correct" min="0" placeholder="Ex: 8" class="form-input" style="margin-bottom:0;padding:6px 10px;font-size:12px;"
              oninput="window.__calcRevErrorRate()">
          </div>
        </div>
        <div class="fs10 text-3" id="rev-stat-calc-feedback">
          Informe para alimentar o índice de dificuldade real.
        </div>
      </div>
    </div>

    <!-- FSRS Evaluation Buttons -->
    <div class="fs12 font-semibold text-1 mb4">🧠 Como foi sua fixação desse conteúdo?</div>
    <p class="fs10 text-3 mb8">Selecione para atualizar a estabilidade e o agendamento no FSRS:</p>

    <div class="rev-rating-grid mb12">
      <button class="rev-rating-btn rev-rating-again" onclick="window.__submitReviewRating('${concursoId}', '${disciplineId}', '${subjectId}', ${RATING.AGAIN})">
        <div class="rev-rating-top">🔴 Errei</div>
        <div class="rev-rating-desc">Não lembrei</div>
        <div class="rev-rating-interval">em ${againDays}d</div>
      </button>

      <button class="rev-rating-btn rev-rating-hard" onclick="window.__submitReviewRating('${concursoId}', '${disciplineId}', '${subjectId}', ${RATING.HARD})">
        <div class="rev-rating-top">🟠 Difícil</div>
        <div class="rev-rating-desc">Com esforço</div>
        <div class="rev-rating-interval">em ${hardDays}d</div>
      </button>

      <button class="rev-rating-btn rev-rating-good" onclick="window.__submitReviewRating('${concursoId}', '${disciplineId}', '${subjectId}', ${RATING.GOOD})">
        <div class="rev-rating-top">🟢 Bom</div>
        <div class="rev-rating-desc">Com facilidade</div>
        <div class="rev-rating-interval">em ${goodDays}d</div>
      </button>

      <button class="rev-rating-btn rev-rating-easy" onclick="window.__submitReviewRating('${concursoId}', '${disciplineId}', '${subjectId}', ${RATING.EASY})">
        <div class="rev-rating-top">🔵 Fácil</div>
        <div class="rev-rating-desc">Domínio total</div>
        <div class="rev-rating-interval">em ${easyDays}d</div>
      </button>
    </div>

    <!-- Caderno de erros quick add -->
    <details class="rev-error-details mb12">
      <summary class="fs11 text-2 pointer">📝 Registrar Erro no Caderno de Erros (Opcional)</summary>
      <div class="pt8">
        <div class="form-group mb6">
          <input class="form-input" id="rev-error-title" placeholder="Descrição do erro (ex: Pegadinha de prazo do recurso)" style="padding:6px 10px;font-size:12px;margin-bottom:0;">
        </div>
        <div class="form-group mb0">
          <input class="form-input" id="rev-error-obs" placeholder="Observação/Fundamento (ex: Art. 1.003 do CPC)" style="padding:6px 10px;font-size:12px;margin-bottom:0;">
        </div>
      </div>
    </details>

    <div class="modal-actions" style="margin-top:12px;">
      <button class="btn btn-sm" data-modal-close onclick="window.__closeModal()">Fechar</button>
    </div>
  `);

  // Initialize timer for modal
  initModalTimer(S.revisaoConfig?.slotMinutes || 40);
}

// ══════════════════════════════════════════════
// MODAL: CONFIGURAÇÕES DO ALGORITMO & PESOS
// ══════════════════════════════════════════════

function openRevisaoConfigModal() {
  const cfg = S.revisaoConfig || {};
  const slotMinutes = cfg.slotMinutes || 40;
  const maxDays = cfg.maxDaysPerDiscipline || 7;
  const retention = Math.round((cfg.requestRetention || 0.90) * 100);
  const w = cfg.weights || { urgency: 0.50, difficulty: 0.30, relevance: 0.20 };

  openModal(`
    <div class="modal-title">Configurações do Algoritmo de Revisão</div>
    <div class="modal-sub">Calibre o tempo diário, travas de molho e pesos do Papirei Score</div>

    <div class="form-group">
      <label class="form-label">Tempo Diário da Sessão de Revisão (minutos)</label>
      <input type="number" class="form-input" id="cfg-slot-minutes" min="10" max="180" value="${slotMinutes}">
      <span class="fs11 text-3">Tempo recomendado: 40 minutos diários (1 a 2 assuntos).</span>
    </div>

    <div class="form-group">
      <label class="form-label">Teto Máximo de Dias sem Revisar (Tempo de Molho)</label>
      <input type="number" class="form-input" id="cfg-max-days" min="3" max="30" value="${maxDays}">
      <span class="fs11 text-3">Limite recomendado: 7 dias (mais agressivo) a 15 dias para evitar desconexão de memória.</span>
    </div>

    <div class="form-group">
      <label class="form-label">Retenção Biológica Alvo FSRS</label>
      <select class="form-input" id="cfg-retention">
        <option value="0.80" ${retention === 80 ? 'selected' : ''}>80% (Intervalos mais longos)</option>
        <option value="0.85" ${retention === 85 ? 'selected' : ''}>85% (Moderado)</option>
        <option value="0.90" ${retention === 90 ? 'selected' : ''}>90% (Padrão Recomendado)</option>
        <option value="0.95" ${retention === 95 ? 'selected' : ''}>95% (Super-retenção, mais revisões)</option>
      </select>
    </div>

    <div class="sep my16"></div>

    <div class="fs13 font-semibold text-1 mb8">⚖️ Pesos do Algoritmo de Ranqueamento (Papirei Score)</div>
    <p class="fs11 text-3 mb12">Ajuste o balanceamento entre os critérios estratégicos (Soma recomendada = 100%):</p>

    <div class="form-group">
      <div class="flex justify-between fs12 mb4">
        <span>Urgência Temporal & Esquecimento FSRS (w3):</span>
        <strong id="val-w3">${Math.round((w.urgency ?? 0.50) * 100)}%</strong>
      </div>
      <input type="range" class="form-range" id="cfg-w3" min="10" max="80" step="5" value="${Math.round((w.urgency ?? 0.50) * 100)}"
        oninput="document.getElementById('val-w3').innerText = this.value + '%'">
    </div>

    <div class="form-group">
      <div class="flex justify-between fs12 mb4">
        <span>Dificuldade & Taxa de Erros em Questões (w2):</span>
        <strong id="val-w2">${Math.round((w.difficulty ?? 0.30) * 100)}%</strong>
      </div>
      <input type="range" class="form-range" id="cfg-w2" min="10" max="80" step="5" value="${Math.round((w.difficulty ?? 0.30) * 100)}"
        oninput="document.getElementById('val-w2').innerText = this.value + '%'">
    </div>

    <div class="form-group">
      <div class="flex justify-between fs12 mb4">
        <span>Peso & Relevância no Edital (w1):</span>
        <strong id="val-w1">${Math.round((w.relevance ?? 0.20) * 100)}%</strong>
      </div>
      <input type="range" class="form-range" id="cfg-w1" min="5" max="60" step="5" value="${Math.round((w.relevance ?? 0.20) * 100)}"
        oninput="document.getElementById('val-w1').innerText = this.value + '%'">
    </div>

    <div class="modal-actions">
      <button class="btn" data-modal-close onclick="window.__closeModal()">Cancelar</button>
      <button class="btn btn-primary" onclick="window.__saveRevisaoConfig()">Salvar Configurações</button>
    </div>
  `);
}

// ══════════════════════════════════════════════
// TIMER HELPERS
// ══════════════════════════════════════════════

function initModalTimer(minutes) {
  if (activeTimer) clearInterval(activeTimer);
  timerSecondsRemaining = minutes * 60;
  timerRunning = false;
  updateModalTimerDisplay();
}

function updateModalTimerDisplay() {
  const el = document.getElementById('modal-timer-display');
  if (!el) return;
  const m = Math.floor(timerSecondsRemaining / 60);
  const s = timerSecondsRemaining % 60;
  el.innerText = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

// ══════════════════════════════════════════════
// GLOBAL HANDLER REGISTRATIONS
// ══════════════════════════════════════════════

function registerGlobalHandlers() {
  window.__selectRevisaoConcurso = (concId) => {
    if (!S.revisaoConfig) S.revisaoConfig = {};
    S.revisaoConfig.selectedConcursoId = concId;
    persist();
    renderRevisao();
    renderSidebar();
  };

  window.__openRevisaoConfigModal = () => {
    openRevisaoConfigModal();
  };

  window.__saveRevisaoConfig = () => {
    const slotMinutes = parseInt(document.getElementById('cfg-slot-minutes')?.value, 10) || 40;
    const maxDays = parseInt(document.getElementById('cfg-max-days')?.value, 10) || 7;
    const requestRetention = parseFloat(document.getElementById('cfg-retention')?.value) || 0.90;
    const w3 = (parseInt(document.getElementById('cfg-w3')?.value, 10) || 50) / 100;
    const w2 = (parseInt(document.getElementById('cfg-w2')?.value, 10) || 30) / 100;
    const w1 = (parseInt(document.getElementById('cfg-w1')?.value, 10) || 20) / 100;

    if (!S.revisaoConfig) S.revisaoConfig = {};
    S.revisaoConfig.slotMinutes = slotMinutes;
    S.revisaoConfig.maxDaysPerDiscipline = maxDays;
    S.revisaoConfig.requestRetention = requestRetention;
    S.revisaoConfig.weights = { urgency: w3, difficulty: w2, relevance: w1 };

    persist();
    closeModal();
    renderRevisao();
    toast('Configurações de revisão salvas com sucesso!');
  };

  window.__openExecuteReviewModal = (concId, discId, subId) => {
    openExecuteReviewModal(concId, discId, subId);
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
    const btn = document.getElementById('btn-timer-toggle');
    if (timerRunning) {
      clearInterval(activeTimer);
      timerRunning = false;
      if (btn) btn.innerText = '▶ Continuar';
    } else {
      timerRunning = true;
      if (btn) btn.innerText = '⏸ Pausar';
      activeTimer = setInterval(() => {
        if (timerSecondsRemaining > 0) {
          timerSecondsRemaining--;
          updateModalTimerDisplay();
        } else {
          clearInterval(activeTimer);
          timerRunning = false;
          toast('⏱️ Tempo de revisão concluído! Avalie seu desempenho.');
          if (btn) btn.innerText = '✓ Finalizado';
        }
      }, 1000);
    }
  };

  window.__addModalTimer = (mins) => {
    timerSecondsRemaining += mins * 60;
    updateModalTimerDisplay();
  };

  window.__resetModalTimer = (mins) => {
    if (activeTimer) clearInterval(activeTimer);
    timerSecondsRemaining = (mins || 40) * 60;
    timerRunning = false;
    const btn = document.getElementById('btn-timer-toggle');
    if (btn) btn.innerText = '▶ Iniciar Timer';
    updateModalTimerDisplay();
  };

  window.__calcRevErrorRate = () => {
    const total = parseInt(document.getElementById('rev-stat-total')?.value, 10) || 0;
    const correct = parseInt(document.getElementById('rev-stat-correct')?.value, 10) || 0;
    const feedback = document.getElementById('rev-stat-calc-feedback');
    if (!feedback) return;

    if (total > 0) {
      const err = Math.max(0, total - correct);
      const rate = Math.round((err / total) * 100);
      const accRate = Math.round((correct / total) * 100);
      feedback.innerHTML = `Taxa de acertos: <strong style="color:var(--success);">${accRate}%</strong> (${correct}/${total}) · Erros: <strong style="color:var(--danger);">${rate}%</strong> (${err})`;
    } else {
      feedback.innerHTML = 'Informe os valores para atualizar a taxa de erro real no algoritmo.';
    }
  };

  window.__submitReviewRating = (concId, discId, subId, rating) => {
    const totalQ = parseInt(document.getElementById('rev-stat-total')?.value, 10) || 0;
    const correctQ = parseInt(document.getElementById('rev-stat-correct')?.value, 10) || 0;
    const errTitle = document.getElementById('rev-error-title')?.value?.trim();
    const errObs = document.getElementById('rev-error-obs')?.value?.trim();

    const questionStats = totalQ > 0 ? {
      total: totalQ,
      correct: Math.min(correctQ, totalQ),
      errors: errTitle ? [{ titulo: errTitle, obs: errObs }] : []
    } : (errTitle ? { total: 0, correct: 0, errors: [{ titulo: errTitle, obs: errObs }] } : null);

    const result = recordSubjectReview(concId, discId, subId, rating, questionStats);

    if (activeTimer) clearInterval(activeTimer);
    timerRunning = false;

    closeModal();
    renderRevisao();
    renderSidebar();

    const ratingNames = { [RATING.AGAIN]: 'Errei', [RATING.HARD]: 'Difícil', [RATING.GOOD]: 'Bom', [RATING.EASY]: 'Fácil' };
    const nextDays = result.fsrs?.scheduledDays || 1;
    toast(`Revisão salva (${ratingNames[rating]}) · Próxima em ${nextDays} dia${nextDays !== 1 ? 's' : ''}!`);
  };
}

function escHtml(str) {
  if (!str) return '';
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
