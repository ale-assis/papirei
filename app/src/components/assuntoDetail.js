/* ═══════════════════════════════════════════════
   PAPIREI — Dashboard de Revisão do Assunto (Galeria FSRS & DSR Analytics)
   ═══════════════════════════════════════════════ */

import {
  S,
  persist,
  getConcursoById,
  recordManualStudySession,
  toggleSubjectFinishedState,
} from "../state.js";
import {
  computeRetrievabilityToday,
  forgettingCurve,
  RATING,
  STATE,
} from "../fsrs.js";
import { openModal, closeModal, toast } from "./modal.js";
import { renderDisciplineDetail } from "./disciplinaDetail.js";

let currentContext = {
  concId: null,
  discId: null,
  subId: null,
  fromSource: "disciplinas",
};
let activeSubjectTab = "params"; // 'params' | 'metrics'
let activeSlideIndex = 0; // 0: DSR Overview, 1: Forgetting Curve, 2: Stability Growth, 3: History Table

export function renderSubjectDetail(
  concId,
  discId,
  subId,
  fromSource = "disciplinas",
) {
  currentContext = { concId, discId, subId, fromSource };
  const container = document.getElementById("page-assunto-detail");
  if (!container) return;

  const conc = getConcursoById(concId);
  const disc = conc
    ? (conc.disciplines || []).find((d) => d.id === discId)
    : null;
  const sub = disc ? (disc.subjects || []).find((s) => s.id === subId) : null;

  if (!conc || !disc || !sub) {
    container.innerHTML = `
      <div class="card p32 text-center" style="margin-top:20px;">
        <p class="text-2 mb16 fs16">Assunto não encontrado.</p>
        <button class="btn btn-primary" onclick="window.__goBackFromSubject()">← Voltar</button>
      </div>
    `;
    return;
  }

  // Ensure default structures
  if (!sub.tags) sub.tags = [];
  if (!sub.fsrs) {
    sub.fsrs = {
      state: STATE.NEW,
      stability: 0,
      difficulty: 0,
      elapsedDays: 0,
      scheduledDays: 0,
      reps: 0,
      lapses: 0,
      lastReview: null,
      nextReview: null,
      retrievability: 1.0,
      history: [],
    };
  }
  if (!sub.fsrs.history) sub.fsrs.history = [];
  if (!sub.metrics) {
    sub.metrics = {
      totalQuestions: 0,
      correctQuestions: 0,
      errorRate: 0.0,
      lastStudiedType: "theory",
    };
  }

  const fsrs = sub.fsrs;
  const metrics = sub.metrics;
  const isFinished = Boolean(sub.finished);

  // Compute current retrievability
  const rVal =
    fsrs.stability > 0 && fsrs.lastReview
      ? computeRetrievabilityToday(fsrs)
      : fsrs.state === STATE.NEW
        ? 1.0
        : 0.0;
  const rPct = Math.round(rVal * 100);

  // Status text & colors
  let retStatusText = "Sem histórico de revisão";
  let retStatusColor = "var(--text-3)";
  if (fsrs.stability > 0) {
    if (rPct >= 90) {
      retStatusText = "Ótima (Memória Consolidada)";
      retStatusColor = "var(--green-text)";
    } else if (rPct >= 80) {
      retStatusText = "Zona Ideal de Revisão FSRS";
      retStatusColor = "var(--amber-text)";
    } else {
      retStatusText = "Crítica (Alto Risco de Esquecimento)";
      retStatusColor = "var(--red-text)";
    }
  }

  // Study Sessions history (1:N)
  const subjectSessions = (S.studySessions || []).filter(
    (s) => s.assuntoId === sub.id,
  );
  const totalSessionMinutes = subjectSessions.reduce(
    (acc, s) => acc + (Number(s.durationMinutes) || 0),
    0,
  );
  const totalMinutes = Math.max(
    Number(metrics.totalMinutes || 0),
    totalSessionMinutes,
  );
  const formattedTotalTime =
    totalMinutes >= 60
      ? `${Math.floor(totalMinutes / 60)}h ${Math.round(totalMinutes % 60)}min`
      : `${Math.round(totalMinutes)} min`;

  // Build Study Sessions Table Rows (1:N)
  const studySessionsRowsHTML = subjectSessions.map((s, idx) => {
    const typeLabels = {
      review: '<span class="pill pill-b1" style="font-size:11px;font-weight:700;">🔄 Revisão</span>',
      theory: '<span class="pill pill-pending" style="font-size:11px;font-weight:700;">📖 Teoria</span>',
      questions: '<span class="pill pill-done" style="font-size:11px;font-weight:700;">❓ Questões</span>',
    };
    const ratingLabels = {
      1: '<span class="pill pill-alert" style="font-size:11px;font-weight:700;">🔴 Errei</span>',
      2: '<span class="pill pill-pending" style="font-size:11px;font-weight:700;">🟠 Difícil</span>',
      3: '<span class="pill pill-done" style="font-size:11px;font-weight:700;">🟢 Bom</span>',
      4: '<span class="pill pill-b1" style="font-size:11px;font-weight:700;">🔵 Fácil</span>',
    };
    const dateFormatted = s.completedAt
      ? new Date(s.completedAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })
      : "—";
    const durFormatted = s.durationMinutes > 0 ? `${s.durationMinutes} min` : `${s.durationSeconds || 0}s`;
    const qSummary = s.questionsTotal > 0 ? `${s.questionsCorrect}/${s.questionsTotal} acertos` : "—";
    const errRateFormatted = s.questionsTotal > 0 ? `${Math.round((s.errorRate || 0) * 100)}%` : "—";

    return `
      <tr style="border-bottom:1px solid rgba(255,255,255,0.04);">
        <td class="fs13 text-3" style="padding:14px 18px;">${subjectSessions.length - idx}.</td>
        <td class="fw600 fs14" style="padding:14px 18px;">${dateFormatted}</td>
        <td style="padding:14px 18px;">${typeLabels[s.sessionType] || typeLabels.review}</td>
        <td class="fs14 font-mono fw700" style="padding:14px 18px;color:var(--primary-text);">⏱️ ${durFormatted}</td>
        <td class="fs14" style="padding:14px 18px;">${qSummary}</td>
        <td class="fs14 font-mono" style="padding:14px 18px;color:${(s.errorRate || 0) > 0.2 ? 'var(--red-text)' : 'var(--text-2)'};">${errRateFormatted}</td>
        <td style="padding:14px 18px;">${s.rating ? ratingLabels[s.rating] || "—" : "—"}</td>
      </tr>
    `;
  }).join("");

  // Questions stats
  const totalQ = metrics.totalQuestions || 0;
  const correctQ = metrics.correctQuestions || 0;
  const accPct = totalQ > 0 ? Math.round((correctQ / totalQ) * 100) : 0;
  const errPct = totalQ > 0 ? Math.round((1 - correctQ / totalQ) * 100) : 0;

  // Generate SVGs
  const curveSVG = generateForgettingCurveSVG(
    fsrs.stability,
    fsrs.lastReview,
    rVal,
  );
  const stabilityChartSVG = generateStabilityChartSVG(fsrs.history);

  // Build History Table Rows
  const historyRowsHTML = (fsrs.history || [])
    .slice()
    .reverse()
    .map((h, hi) => {
      const ratingLabels = {
        [RATING.AGAIN]:
          '<span class="pill pill-alert" style="font-weight:700;padding:4px 10px;">🔴 Errei</span>',
        [RATING.HARD]:
          '<span class="pill pill-pending" style="font-weight:700;padding:4px 10px;">🟠 Difícil</span>',
        [RATING.GOOD]:
          '<span class="pill pill-done" style="font-weight:700;padding:4px 10px;">🟢 Bom</span>',
        [RATING.EASY]:
          '<span class="pill pill-b1" style="font-weight:700;padding:4px 10px;">🔵 Fácil</span>',
      };

      const dateFormatted = h.date
        ? new Date(h.date + "T12:00:00").toLocaleDateString("pt-BR")
        : "—";
      const nextFormatted = h.nextReview
        ? new Date(h.nextReview + "T12:00:00").toLocaleDateString("pt-BR")
        : "—";

      return `
      <tr style="border-bottom:1px solid rgba(255,255,255,0.04);">
        <td class="fs13 text-3" style="padding:14px 18px;">${fsrs.history.length - hi}.</td>
        <td class="fw600 fs14" style="padding:14px 18px;">${dateFormatted}</td>
        <td style="padding:14px 18px;">${ratingLabels[h.rating] || "Revisão"}</td>
        <td class="fs14 font-mono fw700" style="padding:14px 18px;color:var(--primary-text);">${h.stability ? `${h.stability} dias` : "—"}</td>
        <td class="fs14 font-mono" style="padding:14px 18px;">${h.difficulty ? h.difficulty.toFixed(1) : "—"}</td>
        <td class="fs14" style="padding:14px 18px;">${h.scheduledDays ? `${h.scheduledDays} dia${h.scheduledDays !== 1 ? "s" : ""}` : "—"}</td>
        <td class="fs13 text-2" style="padding:14px 18px;">${nextFormatted}</td>
      </tr>
    `;
    })
    .join("");

  const isSubtopic = Boolean(sub.parentId || (sub.depth && sub.depth > 0));
  const parentSubject = isSubtopic
    ? disc.subjects?.find((s) => s.id === sub.parentId)
    : null;
  const entityName = isSubtopic ? "Subtópico" : "Assunto";

  const slideTitles = [
    "📊 1. Visão Geral & Métricas",
    "📈 2. Curva de Retenção",
    "⏳ 3. Evolução da Memória",
    "📋 4. Histórico de Sessões",
  ];

  const discTagsHTML =
    disc.tags && disc.tags.length > 0
      ? disc.tags
          .map(
            (t) =>
              `<span class="papirei-tag" title="Tag da disciplina">📖 ${escHtml(t)}</span>`,
          )
          .join("")
      : "";

  // Breadcrumb HTML
  const breadcrumbPathHTML = isSubtopic
    ? `<span>📁 ${escHtml(conc.name)}</span> <span style="opacity:0.4;">›</span> <span>📖 ${escHtml(disc.name)}</span> <span style="opacity:0.4;">›</span> <span>📑 ${escHtml(parentSubject?.name || "Assunto Principal")}</span> <span style="opacity:0.4;">›</span> <span>📄 <strong>${escHtml(sub.name)}</strong> <span class="pill pill-pending" style="font-size:10px;margin-left:4px;padding:2px 6px;">Subtópico</span></span>`
    : `<span>📁 ${escHtml(conc.name)}</span> <span style="opacity:0.4;">›</span> <span>📖 ${escHtml(disc.name)}</span> <span style="opacity:0.4;">›</span> <span>📑 <strong>${escHtml(sub.name)}</strong></span>`;

  const lastReviewDateValue = sub.fsrs?.lastReview
    ? String(sub.fsrs.lastReview).split("T")[0]
    : sub.studiedDates && sub.studiedDates.length > 0
      ? String(sub.studiedDates[sub.studiedDates.length - 1]).split("T")[0]
      : "";

  container.innerHTML = `
    <div class="detail-view-wrapper">
      <!-- Top Nav Bar -->
      <div class="detail-nav-bar">
        <button class="detail-back-btn" onclick="window.__goBackFromSubject()">
          <span style="font-size:14px;">←</span> Voltar
        </button>
        <div class="detail-breadcrumb-pill">
          ${breadcrumbPathHTML}
        </div>
      </div>

      <!-- Hero Identity Card (Bento Master) -->
      <div class="detail-hero-card ${isSubtopic ? "is-subtopic" : ""}">
        <div class="detail-hero-layout">
          <div class="detail-hero-content">
            <div class="detail-bento-label mb14">
              <div class="flex items-center gap12 flex-wrap">
                <span>${isSubtopic ? "Identificação do Subtópico" : "Identificação do Assunto"}</span>
                ${isSubtopic ? `<span class="pill pill-pending" style="font-size:11px;font-weight:700;text-transform:uppercase;padding:4px 12px;background:rgba(212,148,60,0.18);color:var(--primary-text);border:1px solid rgba(212,148,60,0.35);">📄 Subtópico</span>` : `<span class="pill pill-b1" style="font-size:11px;font-weight:700;text-transform:uppercase;padding:4px 12px;">📑 Assunto Principal</span>`}
              </div>
              <span class="pill ${isFinished ? "pill-done" : "pill-pending"}" style="font-size:11px;font-weight:700;text-transform:uppercase;padding:4px 12px;">
                ${isFinished ? "✓ Concluído no Edital" : "Em Aberto"}
              </span>
            </div>
            <input class="detail-title-input" id="subject-detail-name" value="${escHtml(sub.name)}"
              placeholder="Nome do ${entityName.toLowerCase()}"
              onchange="window.__saveSubjectName(this.value)">

            <!-- Tags do Assunto / Subtópico -->
            <div class="mt24">
              <div class="fs11 text-3 fw700 uppercase mb8" style="letter-spacing:0.09em;">🏷️ Tags do ${entityName}</div>
              <div class="tag-chips-container" id="sub-tag-chips-box" onclick="document.getElementById('sub-param-tags-input')?.focus()">
                ${(sub.tags || [])
                  .map(
                    (t, ti) => `
                  <span class="tag-chip tag-chip-subject">
                    🏷️ ${escHtml(t)}
                    <span class="tag-chip-remove" onclick="event.stopPropagation(); window.__removeSubjectTag(${ti})" title="Remover tag">✕</span>
                  </span>
                `,
                  )
                  .join("")}
                <input class="tag-chip-input" id="sub-param-tags-input"
                  placeholder="${(sub.tags || []).length === 0 ? `Adicionar tags ao ${entityName.toLowerCase()} (ex: Art. 5º, Doutrina, Jurisprudência - Enter)` : "Adicionar tag..."}"
                  onkeydown="window.__handleSubjectTagInputKey(event)">
              </div>
            </div>
          </div>

          <div class="detail-hero-actions">
            <button class="btn btn-primary" onclick="window.__saveSubjectAllParams()" style="padding:14px 28px;font-size:14px;font-weight:700;border-radius:var(--radius-pill);box-shadow:0 6px 20px rgba(212,148,60,0.35);white-space:nowrap;">
              💾 Salvar Parâmetros
            </button>
            <button class="btn ${isFinished ? "btn-ghost" : "btn-success"}" onclick="window.__toggleSubjectFinishedInDetail()" style="padding:14px 24px;font-size:14px;font-weight:700;border-radius:var(--radius-pill);white-space:nowrap;">
              ${isFinished ? "Desmarcar Conclusão" : "✓ Marcar Finalizado"}
            </button>
            <button class="btn btn-ghost" onclick="window.__openExecuteReviewModalFromDetail()" style="padding:14px 24px;font-size:14px;font-weight:700;border-radius:var(--radius-pill);white-space:nowrap;border:1px solid var(--border-strong);">
              ✍️ Revisar Agora
            </button>
          </div>
        </div>
      </div>

      <!-- Main Segmented Tabs Navigation -->
      <div class="flex items-center justify-between gap20 mb36 flex-wrap">
        <div class="detail-segmented-nav">
          <button class="detail-segmented-btn ${activeSubjectTab === "params" ? "active" : ""}"
            onclick="window.__setSubjectTab('params')">
            ⚙️ Parâmetros Estratégicos
          </button>
          <button class="detail-segmented-btn ${activeSubjectTab === "metrics" ? "active" : ""}"
            onclick="window.__setSubjectTab('metrics')">
            📊 Análise de Métricas
          </button>
        </div>
      </div>

      <!-- TAB 1: PARÂMETROS ESTRATÉGICOS -->
      <div id="sub-tab-params" style="display:${activeSubjectTab === "params" ? "block" : "none"};">
        <div class="detail-section-card">
          <div class="detail-section-title">
            <span>⚙️ Parâmetros Estratégicos do ${entityName}</span>
          </div>
          <p class="detail-section-sub">
            Calibre a data da última revisão prévia, relevância no edital e domínio deste ${entityName.toLowerCase()} para que o algoritmo Osíris e o FSRS ajustem as prioridades e intervalos com máxima precisão.
          </p>

          <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(340px, 1fr));gap:36px 32px;">
            <!-- 1. Data da Última Revisão / Estudo -->
            <div class="form-group mb0">
              <label class="form-label" style="font-weight:700;font-size:13.5px;color:var(--text);display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
                <span>🗓️ Última Revisão / Estudo Realizado</span>
                <span class="text-3 fw500 font-mono fs12">Data FSRS</span>
              </label>
              <input class="detail-input-field" type="date" id="sub-param-last-review"
                value="${lastReviewDateValue}" style="color-scheme:dark;">
              <span class="fs12 text-3 mt8 block" style="line-height:1.5;">
                Informe a data em que revisou pela última vez. Datas mais antigas aumentam o tempo sem contato e elevam a urgência no algoritmo.
              </span>
            </div>

            <!-- 2. Relevância / Incidência do Assunto ou Info de Modo Geral -->
            ${
              conc.mode === "general"
                ? `
              <div class="form-group mb0">
                <label class="form-label" style="font-weight:700;font-size:13.5px;color:var(--text);display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
                  <span>📚 Modo de Grupo: Geral / Livre</span>
                  <span class="pill pill-b1" style="font-size:11px;font-weight:700;">FSRS Biológico</span>
                </label>
                <div style="background:rgba(130,170,255,0.06);border:1px solid rgba(130,170,255,0.2);border-radius:var(--radius-lg);padding:14px 16px;color:var(--text-2);font-size:12px;line-height:1.5;">
                  Este grupo opera no <strong>Modo Geral</strong>. As prioridades são calculadas com foco 100% no motor FSRS (60% urgência + 40% dificuldade), sem necessidade de pesos de edital.
                </div>
              </div>
            `
                : `
              <div class="form-group mb0">
                <label class="form-label" style="font-weight:700;font-size:13.5px;color:var(--text);display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
                  <span>⚖️ Relevância no Edital / Banca (%)</span>
                  <span class="text-3 fw500 font-mono fs12">0 a 100%</span>
                </label>
                <input class="detail-input-field" type="number" id="sub-param-weight" min="0" max="100" step="1"
                  value="${sub.weight != null ? sub.weight : ""}" placeholder="Ex: 20 (alta relevância / cobrança frequente)">
                <span class="fs12 text-3 mt8 block" style="line-height:1.5;">
                  Proporção ou peso estimado deste tópico na prova. Tópicos de maior relevância ganham prioridade nas recomendações.
                </span>
              </div>
            `
            }

            <!-- 3. Afinidade Inicial / Domínio Prévio -->
            <div class="form-group mb0">
              <label class="form-label" style="font-weight:700;font-size:13.5px;color:var(--text);display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
                <span>🎯 Afinidade Inicial / Domínio Prévio</span>
                <span class="text-3 fw500 font-mono fs12">Dificuldade D₀</span>
              </label>
              <select class="detail-input-field" id="sub-param-difficulty">
                <option value="easy" ${sub.difficultyBaseline === "easy" ? "selected" : ""}>🟢 Alta Afinidade (Conteúdo Dominado / Fácil)</option>
                <option value="medium" ${!sub.difficultyBaseline || sub.difficultyBaseline === "medium" ? "selected" : ""}>🟡 Média Afinidade (Domínio Intermediário / Padrão)</option>
                <option value="hard" ${sub.difficultyBaseline === "hard" ? "selected" : ""}>🔴 Baixa Afinidade (Tópico Complexo / Difícil)</option>
              </select>
              <span class="fs12 text-3 mt8 block" style="line-height:1.5;">
                Ponto de partida da dificuldade no algoritmo antes de acumular histórico de questões.
              </span>
            </div>

            <!-- 4. Fila Prioritária de Revisão -->
            <div class="form-group mb0">
              <label class="form-label" style="font-weight:700;font-size:13.5px;color:var(--text);display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
                <span>⭐ Fila Prioritária de Revisão</span>
                <span class="pill ${sub.isPriority ? "pill-primary" : "pill-pending"}" style="font-size:10.5px;font-weight:700;">
                  ${sub.isPriority ? "Prioritário" : "Normal"}
                </span>
              </label>
              <div style="display:flex;align-items:center;gap:12px;background:rgba(255,255,255,0.03);border:1px solid var(--border);border-radius:var(--radius-lg);padding:14px 18px;">
                <input type="checkbox" id="sub-param-is-priority" ${sub.isPriority ? "checked" : ""} style="width:18px;height:18px;accent-color:var(--primary);cursor:pointer;">
                <label for="sub-param-is-priority" style="font-size:13px;color:var(--text);cursor:pointer;flex:1;">
                  Fixar este ${entityName.toLowerCase()} na <strong>Fila Prioritária</strong> de revisões diárias
                </label>
              </div>
              <span class="fs12 text-3 mt8 block" style="line-height:1.5;">
                Assuntos prioritários recebem atenção prioritária independente da temperatura global da matéria.
              </span>
            </div>

            <!-- 5. Histórico Prévio de Questões -->
            <div class="form-group mb0" style="grid-column:1 / -1;">
              <label class="form-label" style="font-weight:700;font-size:13.5px;color:var(--text);display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
                <span>📊 Histórico de Questões Externas (Opcional)</span>
                <span class="text-3 fw500 font-mono fs12">Bancos de Questões</span>
              </label>
              <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(220px, 1fr));gap:16px;">
                <div>
                  <div class="fs12 text-2 mb6">Total de Questões Feitas:</div>
                  <input class="detail-input-field" type="number" id="sub-param-total-q" min="0" step="1"
                    value="${metrics.totalQuestions || ""}" placeholder="Ex: 40">
                </div>
                <div>
                  <div class="fs12 text-2 mb6">Quantidade de Acertos:</div>
                  <input class="detail-input-field" type="number" id="sub-param-correct-q" min="0" step="1"
                    value="${metrics.correctQuestions || ""}" placeholder="Ex: 32">
                </div>
              </div>
              <span class="fs12 text-3 mt8 block" style="line-height:1.5;">
                Preencha caso já tenha resolvido questões deste assunto em bancos externos. O Osíris calculará a taxa de erro real imediatamente.
              </span>
            </div>

            <!-- 6. Tempo de Estudo & Histórico Retroativo -->
            <div class="form-group mb0" style="grid-column:1 / -1;">
              <label class="form-label" style="font-weight:700;font-size:13.5px;color:var(--text);display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
                <span>⏱️ Tempo Total Estudado (Minutos)</span>
                <span class="text-3 fw500 font-mono fs12">Cronômetro & Sessões</span>
              </label>
              <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(220px, 1fr));gap:16px;">
                <div>
                  <div class="fs12 text-2 mb6">Minutos Totais Dedicados:</div>
                  <input class="detail-input-field" type="number" id="sub-param-total-min" min="0" step="1"
                    value="${Math.round(totalMinutes) || ""}" placeholder="Ex: 60">
                </div>
                <div style="display:flex;align-items:flex-end;">
                  <button type="button" class="btn btn-ghost" onclick="window.__openAddManualSessionModal()" style="padding:11px 18px;font-size:13px;font-weight:600;border-radius:var(--radius-pill);width:100%;">
                    ➕ Lançar Sessão Passada
                  </button>
                </div>
              </div>
              <span class="fs12 text-3 mt8 block" style="line-height:1.5;">
                Tempo acumulado nas revisões com cronômetro. Você pode ajustar manualmente o total ou registrar sessões retroativas individuais.
              </span>
            </div>
          </div>

          <div class="mt36 pt24 flex items-center justify-end gap14 flex-wrap" style="border-top:1px solid rgba(255,255,255,0.06);">
            <button class="btn btn-primary" onclick="window.__saveSubjectAllParams()" style="padding:14px 32px;font-size:14.5px;font-weight:700;border-radius:var(--radius-pill);box-shadow:0 6px 20px rgba(212,148,60,0.35);">
              💾 Salvar Parâmetros do ${entityName}
            </button>
          </div>
        </div>
      </div>

      <!-- TAB 2: ANÁLISE DE MÉTRICAS (GALLERY 4 SLIDES) -->
      <div id="sub-tab-metrics" style="display:${activeSubjectTab === "metrics" ? "block" : "none"};">
        <!-- Floating Segmented Gallery Navigation -->
        <div class="flex items-center justify-between gap20 mb36 flex-wrap">
          <div class="detail-segmented-nav">
            ${slideTitles
              .map(
                (title, idx) => `
              <button class="detail-segmented-btn ${activeSlideIndex === idx ? "active" : ""}"
                onclick="window.__setSubjectGallerySlide(${idx})">
                ${title}
              </button>
            `,
              )
              .join("")}
          </div>

          <div class="flex items-center gap16 flex-shrink-0">
            <span class="fs12 text-3 fw700 font-mono">Slide ${activeSlideIndex + 1} / 4</span>
            <div class="flex items-center gap8">
              <button class="detail-back-btn" onclick="window.__prevSubjectGallerySlide()" title="Slide Anterior" style="padding:8px 14px;border-radius:var(--radius-pill);" ${activeSlideIndex === 0 ? 'disabled style="opacity:0.3"' : ""}>
                ◀
              </button>
              <button class="detail-back-btn" onclick="window.__nextSubjectGallerySlide()" title="Próximo Slide" style="padding:8px 14px;border-radius:var(--radius-pill);" ${activeSlideIndex === 3 ? 'disabled style="opacity:0.3"' : ""}>
                ▶
              </button>
            </div>
          </div>
        </div>

        <!-- SLIDE 0: VISÃO GERAL & MÉTRICAS FSRS -->
        <div id="gallery-slide-0" style="display:${activeSlideIndex === 0 ? "block" : "none"};">
          <!-- Bento 4-Quadrant Matrix -->
          <div class="detail-bento-grid">
            <!-- 1. Retenção Hoje -->
            <div class="detail-bento-card">
              <div class="detail-bento-label">
                <span>🧠 Retenção Hoje</span>
                <span class="pill" style="font-size:11px;background:rgba(255,255,255,0.06);color:${retStatusColor};font-weight:700;">${rPct}%</span>
              </div>
              <div>
                <div class="detail-bento-value" style="color:${retStatusColor};">${rPct}%</div>
                <div class="detail-bento-sub">${retStatusText}</div>
              </div>
              <div class="progress-bar mt16" style="height:6px;background:rgba(255,255,255,0.06);border-radius:99px;overflow:hidden;">
                <div style="width:${Math.min(rPct, 100)}%;height:100%;background:${retStatusColor};transition:width 0.3s var(--ease);"></div>
              </div>
            </div>

            <!-- 2. Estabilidade da Memória -->
            <div class="detail-bento-card">
              <div class="detail-bento-label">
                <span>⏳ Estabilidade da Memória</span>
                <span class="fs11 text-3 fw700 font-mono">FSRS</span>
              </div>
              <div>
                <div class="detail-bento-value" style="color:var(--primary-text);">${fsrs.stability > 0 ? `${fsrs.stability} dias` : "—"}</div>
                <div class="detail-bento-sub">Tempo estimado para a retenção permanecer acima de 90%</div>
              </div>
              <div class="progress-bar mt16" style="height:6px;background:rgba(255,255,255,0.06);border-radius:99px;overflow:hidden;">
                <div style="width:${Math.min((fsrs.stability || 0) * 3, 100)}%;height:100%;background:var(--primary);transition:width 0.3s var(--ease);"></div>
              </div>
            </div>

            <!-- 3. Dificuldade Estimada -->
            <div class="detail-bento-card">
              <div class="detail-bento-label">
                <span>⚡ Dificuldade Estimada</span>
                <span class="fs11 text-3 fw700 font-mono">1 a 10</span>
              </div>
              <div>
                <div class="detail-bento-value" style="color:var(--text);">${fsrs.difficulty > 0 ? `${fsrs.difficulty.toFixed(1)} <span style="font-size:18px;color:var(--text-3);font-weight:500;">/ 10</span>` : "—"}</div>
                <div class="detail-bento-sub">Ajustada a cada revisão de acordo com seus acertos</div>
              </div>
              <div class="progress-bar mt16" style="height:6px;background:rgba(255,255,255,0.06);border-radius:99px;overflow:hidden;">
                <div style="width:${(fsrs.difficulty || 0) * 10}%;height:100%;background:var(--amber);transition:width 0.3s var(--ease);"></div>
              </div>
            </div>

            <!-- 4. Próxima Revisão -->
            <div class="detail-bento-card">
              <div class="detail-bento-label">
                <span>📅 Próxima Revisão</span>
                <span class="fs11 text-3 fw700 font-mono">${fsrs.reps || 0} revs</span>
              </div>
              <div>
                <div class="detail-bento-value" style="color:var(--text);font-size:24px;">
                  ${fsrs.nextReview ? new Date(fsrs.nextReview + "T12:00:00").toLocaleDateString("pt-BR") : "Não agendada"}
                </div>
                <div class="detail-bento-sub">
                  ${fsrs.reps > 0 ? `${fsrs.reps} revisões realizadas · ${fsrs.lapses} erros registrados` : "Aguardando primeira sessão de revisão"}
                </div>
              </div>
              <div class="progress-bar mt16" style="height:6px;background:rgba(255,255,255,0.06);border-radius:99px;overflow:hidden;">
                <div style="width:${fsrs.reps > 0 ? 100 : 0}%;height:100%;background:var(--b1);transition:width 0.3s var(--ease);"></div>
              </div>
            </div>
          </div>

          <!-- Question Performance Bento Card -->
          <div class="detail-section-card">
            <div class="detail-section-title">
              <span>📊 Desempenho em Questões Deste ${entityName}</span>
            </div>
            <p class="detail-section-sub">
              Histórico consolidado de exercícios resolvidos especificamente neste tópico.
            </p>

            <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(260px, 1fr));gap:28px;">
              <!-- Total Resolvidas -->
              <div class="detail-bento-card" style="min-height:140px;padding:24px 28px;">
                <div class="detail-bento-label">
                  <span>Total de Questões</span>
                  <span class="fs12 text-3 font-mono fw600">Exercícios</span>
                </div>
                <div>
                  <div class="detail-bento-value">${totalQ} <span style="font-size:16px;color:var(--text-3);font-weight:500;">questões</span></div>
                  <div class="detail-bento-sub">Volume total praticado neste tópico</div>
                </div>
              </div>

              <!-- Taxa de Acertos -->
              <div class="detail-bento-card" style="min-height:140px;padding:24px 28px;">
                <div class="detail-bento-label">
                  <span>Taxa de Acertos</span>
                  <span class="pill ${accPct >= 80 ? "pill-done" : "pill-pending"}" style="font-size:11px;font-weight:700;">${accPct}%</span>
                </div>
                <div>
                  <div class="detail-bento-value" style="color:${accPct >= 80 ? "var(--green-text)" : totalQ === 0 ? "var(--text)" : "var(--amber-text)"};">${correctQ} <span style="font-size:16px;color:var(--text-3);font-weight:500;">acerto${correctQ !== 1 ? "s" : ""}</span></div>
                  <div class="detail-bento-sub">${totalQ > 0 ? `${accPct}% de aproveitamento geral` : "Nenhuma questão resolvida ainda"}</div>
                </div>
              </div>

              <!-- Taxa de Erro -->
              <div class="detail-bento-card" style="min-height:140px;padding:24px 28px;">
                <div class="detail-bento-label">
                  <span>Taxa de Erro Real</span>
                  <span class="fs12 ${errPct > 20 ? "text-red" : "text-3"} font-mono fw600">${errPct}%</span>
                </div>
                <div>
                  <div class="detail-bento-value" style="color:${errPct > 20 ? "var(--red-text)" : "var(--text)"};">${errPct}%</div>
                  <div class="detail-bento-sub">${errPct > 20 ? "Índice alto de erros — revisar teoria" : "Índice de erro controlado"}</div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- SLIDE 1: CURVA DE RETENÇÃO -->
        <div id="gallery-slide-1" style="display:${activeSlideIndex === 1 ? "block" : "none"};">
          <div class="detail-section-card">
            <div class="flex items-center justify-between mb28 flex-wrap gap16">
              <div>
                <div class="detail-section-title">📈 Curva de Retenção da Memória</div>
                <p class="detail-section-sub mb0">Probabilidade estimada de você lembrar deste conteúdo ao longo dos dias sem revisão.</p>
              </div>
              <span class="pill pill-b1" style="font-size:12px;font-weight:700;padding:6px 16px;border-radius:var(--radius-pill);">Algoritmo FSRS</span>
            </div>

            <div style="background:rgba(0,0,0,0.3);border:1px solid rgba(255,255,255,0.07);border-radius:var(--radius-xl);padding:36px 28px;margin-bottom:32px;box-shadow:inset 0 2px 12px rgba(0,0,0,0.5);">
              ${curveSVG}
            </div>

            <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(320px, 1fr));gap:24px;">
              <div class="p24" style="background:rgba(255,255,255,0.025);border:1px solid var(--border);border-radius:var(--radius-xl);">
                <div class="fs14 fw700" style="color:var(--green-text);">🎯 Limiar Ideal de 90% (Linha Tracejada)</div>
                <div class="fs13 text-2 mt8 leading-relaxed">O algoritmo recomenda a revisão no momento exato em que a probabilidade de acerto atinge 90%, garantindo máxima consolidação com o mínimo de esforço.</div>
              </div>
              <div class="p24" style="background:rgba(255,255,255,0.025);border:1px solid var(--border);border-radius:var(--radius-xl);">
                <div class="fs14 fw700" style="color:var(--primary-text);">📍 Probabilidade Estimada Hoje: ${rPct}%</div>
                <div class="fs13 text-2 mt8 leading-relaxed">Representa sua probabilidade estimada de responder corretamente a uma questão deste tópico hoje sem consultar anotações.</div>
              </div>
            </div>
          </div>
        </div>

        <!-- SLIDE 2: EVOLUÇÃO DA MEMÓRIA -->
        <div id="gallery-slide-2" style="display:${activeSlideIndex === 2 ? "block" : "none"};">
          <div class="detail-section-card">
            <div class="flex items-center justify-between mb28 flex-wrap gap16">
              <div>
                <div class="detail-section-title">⏳ Evolução da Memória ao Longo do Tempo</div>
                <p class="detail-section-sub mb0">Crescimento da durabilidade da memória a cada revisão concluída com sucesso.</p>
              </div>
              <span class="pill pill-active" style="font-size:12px;font-weight:700;padding:6px 16px;border-radius:var(--radius-pill);">${fsrs.history.length} Sessões</span>
            </div>

            <div style="background:rgba(0,0,0,0.3);border:1px solid rgba(255,255,255,0.07);border-radius:var(--radius-xl);padding:36px 28px;margin-bottom:32px;box-shadow:inset 0 2px 12px rgba(0,0,0,0.5);">
              ${stabilityChartSVG}
            </div>

            <div class="p24" style="background:rgba(255,255,255,0.025);border:1px solid var(--border);border-radius:var(--radius-xl);">
              <div class="fs13 text-2 leading-relaxed">
                A cada revisão bem-sucedida (🟢 Bom ou 🔵 Fácil), a estabilidade se multiplica e o intervalo até a próxima revisão aumenta. O conteúdo se consolida na memória de longo prazo.
              </div>
            </div>
          </div>
        </div>

        <!-- SLIDE 3: HISTÓRICO DE SESSÕES (TABELA DEDICADA 1:N) -->
        <div id="gallery-slide-3" style="display:${activeSlideIndex === 3 ? "block" : "none"};">
          <div class="detail-section-card">
            <div class="flex items-center justify-between mb28 flex-wrap gap16">
              <div>
                <div class="detail-section-title">⏱️ Histórico de Sessões de Estudo & Cronômetro</div>
                <p class="detail-section-sub mb0">Linhas individuais por sessão gravadas no banco de dados (${entityName.toLowerCase()})</p>
              </div>
              <div class="flex items-center gap12">
                <span class="pill pill-b1" style="font-size:12px;font-weight:700;padding:6px 14px;border-radius:var(--radius-pill);">
                  Total: ${formattedTotalTime}
                </span>
                <button class="btn btn-xs btn-primary" onclick="window.__openAddManualSessionModal()" style="border-radius:var(--radius-pill);padding:6px 14px;font-weight:600;">
                  ➕ Nova Sessão
                </button>
              </div>
            </div>

            <div style="overflow-x:auto;border:1px solid rgba(255,255,255,0.07);border-radius:var(--radius-xl);margin-bottom:36px;">
              <table class="table" style="width:100%;font-size:13.5px;border-collapse:collapse;">
                <thead>
                  <tr style="background:rgba(255,255,255,0.03);border-bottom:1px solid var(--border);text-align:left;color:var(--text-3);font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;">
                    <th style="padding:16px 20px;">#</th>
                    <th style="padding:16px 20px;">Data / Hora</th>
                    <th style="padding:16px 20px;">Tipo</th>
                    <th style="padding:16px 20px;">Duração</th>
                    <th style="padding:16px 20px;">Questões</th>
                    <th style="padding:16px 20px;">Taxa Erro</th>
                    <th style="padding:16px 20px;">Avaliação</th>
                  </tr>
                </thead>
                <tbody>
                  ${
                    studySessionsRowsHTML ||
                    `
                    <tr>
                      <td colspan="7" class="text-center text-3 p48 fs14">
                        Nenhuma sessão cronometrada gravada ainda para este ${entityName.toLowerCase()}.
                      </td>
                    </tr>
                  `
                  }
                </tbody>
              </table>
            </div>

            <!-- FSRS Mathematical Intervals History -->
            <div class="flex items-center justify-between mb20 flex-wrap gap16">
              <div>
                <div class="fs15 fw700 text-1">🧠 Registro de Intervalos e Estabilidade FSRS</div>
                <div class="fs12 text-3">Progressão matemática da curva biológica de retenção</div>
              </div>
              <span class="fs12 text-3 fw700 font-mono">${(fsrs.history || []).length} avaliações</span>
            </div>

            <div style="overflow-x:auto;border:1px solid rgba(255,255,255,0.07);border-radius:var(--radius-xl);">
              <table class="table" style="width:100%;font-size:13.5px;border-collapse:collapse;">
                <thead>
                  <tr style="background:rgba(255,255,255,0.03);border-bottom:1px solid var(--border);text-align:left;color:var(--text-3);font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;">
                    <th style="padding:16px 20px;">#</th>
                    <th style="padding:16px 20px;">Data</th>
                    <th style="padding:16px 20px;">Avaliação</th>
                    <th style="padding:16px 20px;">Estabilidade</th>
                    <th style="padding:16px 20px;">Dificuldade</th>
                    <th style="padding:16px 20px;">Intervalo</th>
                    <th style="padding:16px 20px;">Próxima</th>
                  </tr>
                </thead>
                <tbody>
                  ${
                    historyRowsHTML ||
                    `
                    <tr>
                      <td colspan="7" class="text-center text-3 p48 fs14">
                        Nenhuma avaliação FSRS registrada ainda.
                      </td>
                    </tr>
                  `
                  }
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  registerSubjectDetailHandlers();
}

function registerSubjectDetailHandlers() {
  window.__setSubjectTab = (tab) => {
    activeSubjectTab = tab;
    renderSubjectDetail(
      currentContext.concId,
      currentContext.discId,
      currentContext.subId,
      currentContext.fromSource,
    );
  };

  window.__setSubjectGallerySlide = (idx) => {
    activeSlideIndex = idx;
    renderSubjectDetail(
      currentContext.concId,
      currentContext.discId,
      currentContext.subId,
      currentContext.fromSource,
    );
  };

  window.__prevSubjectGallerySlide = () => {
    if (activeSlideIndex > 0) {
      activeSlideIndex--;
      renderSubjectDetail(
        currentContext.concId,
        currentContext.discId,
        currentContext.subId,
        currentContext.fromSource,
      );
    }
  };

  window.__nextSubjectGallerySlide = () => {
    if (activeSlideIndex < 3) {
      activeSlideIndex++;
      renderSubjectDetail(
        currentContext.concId,
        currentContext.discId,
        currentContext.subId,
        currentContext.fromSource,
      );
    }
  };

  window.__saveSubjectAllParams = () => {
    const conc = getConcursoById(currentContext.concId);
    if (!conc) return;
    const disc = (conc.disciplines || []).find(
      (d) => d.id === currentContext.discId,
    );
    if (!disc) return;
    const sub = (disc.subjects || []).find(
      (s) => s.id === currentContext.subId,
    );
    if (!sub) return;

    const isSubtopic = Boolean(sub.parentId || (sub.depth && sub.depth > 0));
    const entityName = isSubtopic ? "Subtópico" : "Assunto";

    // 1. Last review date
    const dateInput = document.getElementById("sub-param-last-review")?.value;
    if (dateInput) {
      if (!sub.fsrs) sub.fsrs = {};
      sub.fsrs.lastReview = dateInput;
      // If was new or has no stability, set initial stability so forgetting curve works
      if (!sub.fsrs.stability || sub.fsrs.stability === 0) {
        sub.fsrs.stability = 2.3; // Baseline Good stability
        sub.fsrs.difficulty = 4.0;
        sub.fsrs.state = STATE.REVIEW;
        sub.fsrs.reps = Math.max(sub.fsrs.reps || 0, 1);
      }
      if (!sub.studiedDates) sub.studiedDates = [];
      if (!sub.studiedDates.includes(dateInput)) {
        sub.studiedDates.push(dateInput);
        sub.studiedDates.sort();
      }
      // Recompute next review based on stability
      const nextDate = new Date(dateInput + "T12:00:00");
      nextDate.setDate(
        nextDate.getDate() + Math.round(sub.fsrs.stability || 1),
      );
      sub.fsrs.nextReview = nextDate.toISOString().slice(0, 10);
    }

    // 2. Weight / Relevance
    const weightVal = document.getElementById("sub-param-weight")?.value;
    sub.weight =
      weightVal !== ""
        ? Math.max(0, Math.min(100, parseFloat(weightVal)))
        : null;

    // 3. Difficulty baseline
    const diffVal = document.getElementById("sub-param-difficulty")?.value;
    if (diffVal) {
      sub.difficultyBaseline = diffVal;
      if (diffVal === "easy")
        sub.fsrs.difficulty = Math.min(sub.fsrs.difficulty || 4, 3.0);
      else if (diffVal === "hard")
        sub.fsrs.difficulty = Math.max(sub.fsrs.difficulty || 5, 7.0);
      else sub.fsrs.difficulty = sub.fsrs.difficulty || 4.5;
    }

    // 4. Priority
    const isPriority = Boolean(
      document.getElementById("sub-param-is-priority")?.checked,
    );
    sub.isPriority = isPriority;

    // 5. Questions history
    const totalQ =
      parseInt(document.getElementById("sub-param-total-q")?.value, 10) || 0;
    const correctQ =
      parseInt(document.getElementById("sub-param-correct-q")?.value, 10) || 0;
    const totalMin =
      parseFloat(document.getElementById("sub-param-total-min")?.value) || 0;

    if (!sub.metrics) sub.metrics = {};
    sub.metrics.totalQuestions = totalQ;
    sub.metrics.correctQuestions = Math.min(correctQ, totalQ);
    sub.metrics.errorRate =
      totalQ > 0 ? (totalQ - sub.metrics.correctQuestions) / totalQ : 0;
    sub.metrics.totalMinutes = Math.max(0, totalMin);

    persist();
    renderSubjectDetail(
      currentContext.concId,
      currentContext.discId,
      currentContext.subId,
      currentContext.fromSource,
    );
    renderSidebar();
    toast(
      `Parâmetros do ${entityName.toLowerCase()} salvos! Score Osíris e tempo recalculados.`,
    );
  };

  window.__openAddManualSessionModal = () => {
    const conc = getConcursoById(currentContext.concId);
    const disc = (conc?.disciplines || []).find((d) => d.id === currentContext.discId);
    const sub = (disc?.subjects || []).find((s) => s.id === currentContext.subId);
    if (!sub) return toast("Assunto não encontrado", "error");

    const todayYMD = new Date().toISOString().slice(0, 10);

    const modalHTML = `
      <div class="modal-header">
        <h3 class="modal-title">➕ Registrar Sessão de Estudo / Revisão</h3>
        <button class="modal-close" onclick="window.__closeModal()">✕</button>
      </div>
      <div class="modal-body" style="padding:20px 24px;">
        <p class="fs13 text-2 mb20">
          Registre uma sessão individual para <strong>${escHtml(sub.name)}</strong>. Esta sessão será salva como uma linha dedicada no banco de dados.
        </p>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:16px;">
          <div>
            <label class="form-label fs12">Tipo de Sessão:</label>
            <select class="form-input" id="manual-sess-type">
              <option value="review">🔄 Revisão</option>
              <option value="theory">📖 Teoria / Leitura</option>
              <option value="questions">❓ Bateria de Questões</option>
            </select>
          </div>
          <div>
            <label class="form-label fs12">Data da Sessão:</label>
            <input type="date" class="form-input" id="manual-sess-date" value="${todayYMD}">
          </div>
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:16px;margin-bottom:16px;">
          <div>
            <label class="form-label fs12">Duração (Minutos):</label>
            <input type="number" class="form-input" id="manual-sess-duration" min="1" step="1" value="30" placeholder="Ex: 30">
          </div>
          <div>
            <label class="form-label fs12">Total de Questões:</label>
            <input type="number" class="form-input" id="manual-sess-total-q" min="0" step="1" value="0" placeholder="Ex: 10">
          </div>
          <div>
            <label class="form-label fs12">Acertos:</label>
            <input type="number" class="form-input" id="manual-sess-correct-q" min="0" step="1" value="0" placeholder="Ex: 8">
          </div>
        </div>

        <div class="mb16">
          <label class="form-label fs12">Avaliação FSRS (Opcional):</label>
          <select class="form-input" id="manual-sess-rating">
            <option value="">Sem avaliação de retenção</option>
            <option value="4">🔵 Fácil</option>
            <option value="3" selected>🟢 Bom</option>
            <option value="2">🟠 Difícil</option>
            <option value="1">🔴 Errei</option>
          </select>
        </div>

        <div>
          <label class="form-label fs12">Anotações da Sessão (Opcional):</label>
          <textarea class="form-input" id="manual-sess-notes" rows="2" placeholder="Observações sobre o rendimento ou material utilizado..."></textarea>
        </div>
      </div>
      <div class="modal-footer" style="padding:16px 24px;display:flex;justify-content:flex-end;gap:12px;">
        <button class="btn btn-ghost" onclick="window.__closeModal()">Cancelar</button>
        <button class="btn btn-primary" onclick="window.__submitManualSessionModal()" style="border-radius:var(--radius-pill);padding:8px 22px;font-weight:700;">
          Salvar Sessão ✓
        </button>
      </div>
    `;

    openModal(modalHTML);
  };

  window.__submitManualSessionModal = () => {
    const duration = parseInt(document.getElementById("manual-sess-duration")?.value, 10) || 0;
    const type = document.getElementById("manual-sess-type")?.value || "review";
    const date = document.getElementById("manual-sess-date")?.value || new Date().toISOString().slice(0, 10);
    const totalQ = parseInt(document.getElementById("manual-sess-total-q")?.value, 10) || 0;
    const correctQ = parseInt(document.getElementById("manual-sess-correct-q")?.value, 10) || 0;
    const ratingVal = document.getElementById("manual-sess-rating")?.value;
    const notes = document.getElementById("manual-sess-notes")?.value || "";

    if (duration <= 0) {
      return toast("Informe uma duração válida em minutos", "error");
    }

    const sessionData = {
      sessionType: type,
      durationMinutes: duration,
      questionsTotal: totalQ,
      questionsCorrect: correctQ,
      rating: ratingVal ? parseInt(ratingVal, 10) : null,
      notes,
      completedAt: date ? new Date(date + "T12:00:00").toISOString() : new Date().toISOString(),
    };

    recordManualStudySession(
      currentContext.concId,
      currentContext.discId,
      currentContext.subId,
      sessionData,
    );

    closeModal();
    renderSubjectDetail(
      currentContext.concId,
      currentContext.discId,
      currentContext.subId,
      currentContext.fromSource,
    );
    renderSidebar();
    toast(`Sessão de ${duration} min registrada com sucesso no banco de dados!`);
  };

  window.__goBackFromSubject = () => {
    if (currentContext.fromSource === "discipline") {
      if (window.__openDisciplineDetail) {
        window.__openDisciplineDetail(
          currentContext.concId,
          currentContext.discId,
        );
      } else if (window.__nav) {
        window.__nav("disciplinas");
      }
    } else {
      if (window.__nav) {
        window.__nav("disciplinas");
      }
    }
  };

  window.__removeSubjectTag = (tagIndex) => {
    const conc = getConcursoById(currentContext.concId);
    if (!conc) return;
    const disc = (conc.disciplines || []).find(
      (d) => d.id === currentContext.discId,
    );
    if (!disc) return;
    const sub = (disc.subjects || []).find(
      (s) => s.id === currentContext.subId,
    );
    if (!sub || !sub.tags) return;

    sub.tags.splice(tagIndex, 1);
    persist();
    renderSubjectDetail(
      currentContext.concId,
      currentContext.discId,
      currentContext.subId,
      currentContext.fromSource,
    );
    renderSidebar();
  };

  window.__handleSubjectTagInputKey = (e) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      const input = e.target;
      const rawVal = input.value.trim().replace(/,/g, "");
      if (rawVal) {
        const conc = getConcursoById(currentContext.concId);
        if (!conc) return;
        const disc = (conc.disciplines || []).find(
          (d) => d.id === currentContext.discId,
        );
        if (!disc) return;
        const sub = (disc.subjects || []).find(
          (s) => s.id === currentContext.subId,
        );
        if (!sub) return;
        if (!sub.tags) sub.tags = [];

        if (!sub.tags.includes(rawVal)) {
          sub.tags.push(rawVal);
          persist();
          renderSubjectDetail(
            currentContext.concId,
            currentContext.discId,
            currentContext.subId,
            currentContext.fromSource,
          );
          renderSidebar();
        } else {
          input.value = "";
        }
      }
    }
  };

  window.__saveSubjectName = (newName) => {
    const conc = getConcursoById(currentContext.concId);
    if (!conc) return;
    const disc = (conc.disciplines || []).find(
      (d) => d.id === currentContext.discId,
    );
    if (!disc) return;
    const sub = (disc.subjects || []).find(
      (s) => s.id === currentContext.subId,
    );
    if (!sub) return;

    const isSubtopic = Boolean(sub.parentId || (sub.depth && sub.depth > 0));
    sub.name = newName.trim() || sub.name;
    persist();
    renderSidebar();
    toast(`Nome do ${isSubtopic ? "subtópico" : "assunto"} atualizado`);
  };

  window.__toggleSubjectFinishedInDetail = () => {
    const res = toggleSubjectFinishedState(
      currentContext.concId,
      currentContext.discId,
      currentContext.subId,
    );
    if (!res || !res.success) return;

    if (res.isFinished) {
      if (res.hasChildren) {
        toast(`"${res.subjectName}" e seus subtópicos finalizados e adicionados à fila de revisão! 🧠`);
      } else {
        toast(`"${res.subjectName}" marcado como finalizado e adicionado à fila de revisão! 🧠`);
      }
    } else {
      if (res.hasChildren) {
        toast("Finalização desmarcada — subtópicos removidos da fila de revisão");
      } else {
        toast("Finalização desmarcada — removido da fila de revisão");
      }
    }

    renderSubjectDetail(
      currentContext.concId,
      currentContext.discId,
      currentContext.subId,
      currentContext.fromSource,
    );
  };

  window.__openExecuteReviewModalFromDetail = () => {
    if (window.__openExecuteReviewModal) {
      window.__openExecuteReviewModal(
        currentContext.concId,
        currentContext.discId,
        currentContext.subId,
      );
    } else {
      toast("Abra a tela de Revisão Ativa para executar a sessão.");
    }
  };
}

// ══════════════════════════════════════════════
// SVG CHART GENERATORS (RESPONSIVE & HIGH DEFINITION)
// ══════════════════════════════════════════════

function generateForgettingCurveSVG(stability, lastReviewDate, currentR) {
  const S_val = stability > 0 ? stability : 1;
  const maxDays = Math.max(Math.ceil(S_val * 2.5), 14);
  const width = 840;
  const height = 260;
  const padding = { top: 30, right: 50, bottom: 45, left: 55 };

  const plotW = width - padding.left - padding.right;
  const plotH = height - padding.top - padding.bottom;

  // Calculate curve points
  const points = [];
  const totalSteps = 60;
  for (let i = 0; i <= totalSteps; i++) {
    const t = (i / totalSteps) * maxDays;
    const r =
      stability > 0 ? forgettingCurve(t, S_val) : 1.0 - (t / maxDays) * 0.8;
    const x = padding.left + (t / maxDays) * plotW;
    const y = padding.top + (1.0 - r) * plotH;
    points.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }

  const pathData = `M ${points.join(" L ")}`;

  // 90% threshold Y coordinate
  const y90 = padding.top + (1.0 - 0.9) * plotH;

  // Current day elapsed point
  let elapsedDays = 0;
  if (lastReviewDate) {
    const last = new Date(lastReviewDate);
    const today = new Date();
    elapsedDays = Math.max(
      0,
      Math.floor((today - last) / (1000 * 60 * 60 * 24)),
    );
  }
  const currentX = padding.left + Math.min(elapsedDays / maxDays, 1.0) * plotW;
  const currentY =
    padding.top + (1.0 - Math.min(Math.max(currentR, 0), 1.0)) * plotH;

  return `
    <svg viewBox="0 0 ${width} ${height}" style="width:100%;height:auto;max-height:300px;overflow:visible;">
      <!-- Grid Lines -->
      <line x1="${padding.left}" y1="${padding.top}" x2="${width - padding.right}" y2="${padding.top}" stroke="rgba(255,255,255,0.06)" />
      <line x1="${padding.left}" y1="${padding.top + plotH / 2}" x2="${width - padding.right}" y2="${padding.top + plotH / 2}" stroke="rgba(255,255,255,0.06)" />
      <line x1="${padding.left}" y1="${padding.top + plotH}" x2="${width - padding.right}" y2="${padding.top + plotH}" stroke="rgba(255,255,255,0.12)" />

      <!-- 90% Retention Target Line -->
      <line x1="${padding.left}" y1="${y90}" x2="${width - padding.right}" y2="${y90}" stroke="var(--green-text)" stroke-dasharray="5,5" stroke-width="1.5" opacity="0.75" />
      <text x="${width - padding.right + 8}" y="${y90 + 4}" fill="var(--green-text)" font-size="12" font-weight="700" font-family="monospace">90%</text>

      <!-- Y Axis Labels -->
      <text x="${padding.left - 10}" y="${padding.top + 4}" fill="var(--text-3)" font-size="11" text-anchor="end">100%</text>
      <text x="${padding.left - 10}" y="${padding.top + plotH / 2 + 4}" fill="var(--text-3)" font-size="11" text-anchor="end">50%</text>
      <text x="${padding.left - 10}" y="${padding.top + plotH + 4}" fill="var(--text-3)" font-size="11" text-anchor="end">0%</text>

      <!-- Curve Path Area Fill -->
      <path d="${pathData} L ${width - padding.right} ${padding.top + plotH} L ${padding.left} ${padding.top + plotH} Z" fill="url(#curve-grad-sub-spacious)" opacity="0.18" />

      <!-- Curve Line -->
      <path d="${pathData}" fill="none" stroke="var(--primary)" stroke-width="3.5" stroke-linecap="round" />

      <!-- Current Day Marker -->
      <circle cx="${currentX}" cy="${currentY}" r="7" fill="var(--primary-text)" stroke="#111" stroke-width="2.5" />
      <text x="${currentX}" y="${currentY - 14}" fill="var(--text)" font-size="12" font-weight="700" text-anchor="middle">Hoje (${Math.round(currentR * 100)}%)</text>

      <!-- X Axis Labels -->
      <text x="${padding.left}" y="${height - 12}" fill="var(--text-3)" font-size="11" text-anchor="start">Dia 0</text>
      <text x="${padding.left + plotW / 2}" y="${height - 12}" fill="var(--text-3)" font-size="11" text-anchor="middle">Dia ${Math.round(maxDays / 2)}</text>
      <text x="${width - padding.right}" y="${height - 12}" fill="var(--text-3)" font-size="11" text-anchor="end">Dia ${maxDays}</text>

      <defs>
        <linearGradient id="curve-grad-sub-spacious" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="var(--primary)" />
          <stop offset="100%" stop-color="transparent" />
        </linearGradient>
      </defs>
    </svg>
  `;
}

function generateStabilityChartSVG(history = []) {
  const width = 840;
  const height = 260;
  const padding = { top: 30, right: 50, bottom: 45, left: 55 };

  if (!history || history.length === 0) {
    return `
      <div class="text-center p48 text-3 fs14">
        <div class="fs32 mb12">⏳</div>
        Nenhuma revisão registrada ainda. A estabilidade aumentará conforme as sessões de revisão forem concluídas.
      </div>
    `;
  }

  const plotW = width - padding.left - padding.right;
  const plotH = height - padding.top - padding.bottom;

  const maxStability = Math.max(...history.map((h) => h.stability || 1), 10);
  const barWidth = Math.min(Math.max(plotW / (history.length * 2.2), 20), 56);

  const bars = history
    .map((h, i) => {
      const x =
        padding.left +
        (i / Math.max(history.length - 1, 1)) * (plotW - barWidth);
      const barH = ((h.stability || 0) / maxStability) * plotH;
      const y = padding.top + plotH - barH;

      const ratingColors = {
        [RATING.AGAIN]: "var(--red-text)",
        [RATING.HARD]: "var(--amber-text)",
        [RATING.GOOD]: "var(--green-text)",
        [RATING.EASY]: "var(--b1-text)",
      };
      const col = ratingColors[h.rating] || "var(--primary)";

      return `
      <rect x="${x}" y="${y}" width="${barWidth}" height="${Math.max(barH, 4)}" rx="5" fill="${col}" opacity="0.9" />
      <text x="${x + barWidth / 2}" y="${y - 10}" fill="var(--text)" font-size="12" font-weight="700" text-anchor="middle">${h.stability}d</text>
      <text x="${x + barWidth / 2}" y="${height - 12}" fill="var(--text-3)" font-size="11" text-anchor="middle">#${i + 1}</text>
    `;
    })
    .join("");

  return `
    <svg viewBox="0 0 ${width} ${height}" style="width:100%;height:auto;max-height:300px;overflow:visible;">
      <!-- Grid -->
      <line x1="${padding.left}" y1="${padding.top + plotH}" x2="${width - padding.right}" y2="${padding.top + plotH}" stroke="rgba(255,255,255,0.12)" />

      <!-- Y Axis Label -->
      <text x="${padding.left - 10}" y="${padding.top + 4}" fill="var(--text-3)" font-size="11" text-anchor="end">${maxStability}d</text>
      <text x="${padding.left - 10}" y="${padding.top + plotH + 4}" fill="var(--text-3)" font-size="11" text-anchor="end">0d</text>

      ${bars}
    </svg>
  `;
}

function escHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
