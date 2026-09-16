/* ═══════════════════════════════════════════════
   PAPIREI — Gerenciamento de Disciplina & Parâmetros FSRS
   ═══════════════════════════════════════════════ */

import {
  S,
  persist,
  genId,
  getConcursoById,
  getDisciplineById,
  getRevisaoTemplates,
  getTemplateForDiscipline,
  setActiveRevisaoTemplate,
} from "../state.js";
import { computeRetrievabilityToday } from "../fsrs.js";
import { renderSidebar } from "./sidebar.js";
import { openModal, closeModal, toast } from "./modal.js";

let activeDiscTab = "params"; // 'params' | 'subjects'
let currentContext = { concId: null, discId: null };

export function renderDisciplineDetail(concId, discId) {
  currentContext = { concId, discId };
  const container = document.getElementById("page-disciplina-detail");
  if (!container) return;

  const conc = getConcursoById(concId);
  const disc = conc
    ? (conc.disciplines || []).find((d) => d.id === discId)
    : null;

  if (!conc || !disc) {
    container.innerHTML = `
      <div class="card p32 text-center" style="margin-top:20px;">
        <p class="text-2 mb16 fs16">Disciplina não encontrada.</p>
        <button class="btn btn-primary" onclick="window.__goBackFromDiscipline()">← Voltar</button>
      </div>
    `;
    return;
  }

  // Ensure default metadata and parameters exist
  if (disc.weight == null) disc.weight = "";
  if (disc.questionCount == null) disc.questionCount = "";
  if (disc.isEliminatory == null) disc.isEliminatory = false;
  if (disc.difficultyBaseline == null) disc.difficultyBaseline = "medium";
  if (disc.theoryTimeMin == null) disc.theoryTimeMin = 90;
  if (disc.questionsTimeMin == null) disc.questionsTimeMin = 90;
  if (!disc.tags) disc.tags = [];
  if (!disc.subjects) disc.subjects = [];

  const allTemplates = getRevisaoTemplates();
  const discTemplate = getTemplateForDiscipline(disc);

  const subjects = disc.subjects;
  const totalSubjects = subjects.length;
  const finishedSubjects = subjects.filter((s) => s.finished).length;
  const finishedPct =
    totalSubjects > 0
      ? Math.round((finishedSubjects / totalSubjects) * 100)
      : 0;

  // Aggregate questions and FSRS retention
  let totalQuestions = 0;
  let correctQuestions = 0;
  let retentionSum = 0;
  let activeFSRSSubjects = 0;

  subjects.forEach((sub) => {
    if (sub.metrics) {
      totalQuestions += sub.metrics.totalQuestions || 0;
      correctQuestions += sub.metrics.correctQuestions || 0;
    }
    if (sub.fsrs && sub.fsrs.stability > 0) {
      const r = computeRetrievabilityToday(sub.fsrs);
      retentionSum += r;
      activeFSRSSubjects++;
    }
  });

  const avgRetention =
    activeFSRSSubjects > 0
      ? Math.round((retentionSum / activeFSRSSubjects) * 100)
      : null;
  const accuracyRate =
    totalQuestions > 0
      ? Math.round((correctQuestions / totalQuestions) * 100)
      : null;

  // Hierarchical Subjects List HTML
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

  rootSubjects.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  childrenMap.forEach((children) => {
    children.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  });

  const subjectsRows = [];
  rootSubjects.forEach((rootSub, rootIdx) => {
    subjectsRows.push(
      buildSubjectRowInDiscDetail(
        conc,
        disc,
        rootSub,
        `${rootIdx + 1}.`,
        false,
      ),
    );
    const children = childrenMap.get(rootSub.id) || [];
    children.forEach((childSub, childIdx) => {
      subjectsRows.push(
        buildSubjectRowInDiscDetail(
          conc,
          disc,
          childSub,
          `${rootIdx + 1}.${childIdx + 1}`,
          true,
        ),
      );
    });
  });

  const subjectsListHTML = subjectsRows.join("");

  const discTagsHeaderHTML =
    disc.tags && disc.tags.length > 0
      ? `<div class="papirei-tag-list mt10">
        ${disc.tags.map((tag) => `<span class="papirei-tag">🏷️ ${escHtml(tag)}</span>`).join("")}
       </div>`
      : "";

  container.innerHTML = `
    <div class="detail-view-wrapper">
      <!-- Top Nav Bar -->
      <div class="detail-nav-bar">
        <button class="detail-back-btn" onclick="window.__goBackFromDiscipline()" title="Voltar para a página anterior">
          <span style="font-size:14px;">←</span> Voltar
        </button>
        <div class="detail-breadcrumb-pill">
          <span>📁 ${escHtml(conc.name)}</span>
          <span style="opacity:0.4;">›</span>
          <span>📖 <strong>${escHtml(disc.name)}</strong></span>
        </div>
      </div>

      <!-- Hero Identity Card (Bento Master) -->
      <div class="detail-hero-card">
        <div class="detail-hero-layout">
          <div class="detail-hero-content">
            <div class="detail-bento-label mb12">
              <span>Identificação da Disciplina</span>
              <span class="pill pill-b1" style="font-size:11px;font-weight:700;text-transform:uppercase;padding:4px 12px;">
                ${totalSubjects} Assunto${totalSubjects !== 1 ? "s" : ""} no Edital
              </span>
            </div>
            <input class="detail-title-input" id="disc-detail-name" value="${escHtml(disc.name)}"
              placeholder="Ex: Direito Constitucional"
              onchange="window.__saveDisciplineField('name', this.value)">
            ${discTagsHeaderHTML ? `<div class="mt16">${discTagsHeaderHTML}</div>` : ""}
          </div>
          <div class="detail-hero-actions">
            <button class="btn btn-primary" onclick="window.__saveDisciplineAllParams()" style="padding:14px 32px;font-size:14.5px;font-weight:700;border-radius:var(--radius-pill);white-space:nowrap;">
              💾 Salvar Alterações
            </button>
          </div>
        </div>

        <!-- Template de Revisão (Região destacada no Hero Card) -->
        <div class="detail-hero-template-row">
          <div class="detail-hero-template-controls">
            <span class="detail-hero-template-label">
              <span>⚡ Template de Revisão:</span>
            </span>
            <select class="detail-hero-template-select" id="disc-param-template" onchange="window.__updateDiscTemplatePreview(this.value); window.__saveDisciplineTemplateDirect(this.value)">
              ${allTemplates
                .map(
                  (t) => `
                <option value="${t.id}" ${t.id === (disc.revisaoTemplateId || "default") ? "selected" : ""}>
                  ${escHtml(t.name)}${t.isDefault ? " [Padrão]" : ""}
                </option>
              `,
                )
                .join("")}
            </select>
            <div id="disc-template-preview-badge" class="detail-hero-template-pills">
              <span class="pill pill-primary" style="font-size:11px;font-weight:700;">
                🎯 ${Math.round((discTemplate.requestRetention || 0.9) * 100)}% Ret. Alvo
              </span>
              <span class="pill pill-pending" style="font-size:11px;font-weight:700;">
                ⏳ Máx: ${discTemplate.maxInterval || 365} dias
              </span>
              <span class="pill pill-b1" style="font-size:11px;font-weight:700;">
                ⏱️ ${discTemplate.slotMinutes || 40} min sessão
              </span>
            </div>
          </div>
          <div class="detail-hero-template-actions">
            <button type="button" class="btn btn-xs btn-ghost" onclick="window.__goToRevisaoTemplate(document.getElementById('disc-param-template')?.value || '${discTemplate.id}')" style="border:1px solid rgba(212,148,60,0.35);color:var(--primary-text);font-weight:700;padding:6px 14px;border-radius:var(--radius-pill);display:inline-flex;align-items:center;gap:6px;" title="Abrir configurações e calibração no Hórus">
              <span>⚙️ Gerenciar Templates no Hórus →</span>
            </button>
          </div>
        </div>
      </div>

      <!-- Bento Metrics Executive Quadrant -->
      <div class="detail-bento-grid">
        <!-- 1. Assuntos no Edital -->
        <div class="detail-bento-card">
          <div class="detail-bento-label">
            <span>Progresso no Edital</span>
            <span class="pill ${finishedPct === 100 ? "pill-done" : "pill-pending"}" style="font-size:11px;font-weight:700;">${finishedPct}%</span>
          </div>
          <div>
            <div class="detail-bento-value">${finishedSubjects} <span style="font-size:18px;color:var(--text-3);font-weight:500;">/ ${totalSubjects}</span></div>
            <div class="detail-bento-sub">${finishedSubjects === totalSubjects && totalSubjects > 0 ? "Todos os assuntos finalizados" : `${totalSubjects - finishedSubjects} restantes para concluir o ciclo`}</div>
          </div>
          <div class="progress-bar mt16" style="height:6px;background:rgba(255,255,255,0.06);border-radius:99px;overflow:hidden;">
            <div style="width:${finishedPct}%;height:100%;background:var(--primary);transition:width 0.3s var(--ease);"></div>
          </div>
        </div>

        <!-- 2. Retenção FSRS -->
        <div class="detail-bento-card">
          <div class="detail-bento-label">
            <span>Retenção Estimada (FSRS)</span>
            ${avgRetention != null ? '<span class="dot-pulse"></span>' : ""}
          </div>
          <div>
            <div class="detail-bento-value" style="color:${avgRetention != null ? (avgRetention >= 85 ? "var(--green-text)" : "var(--amber-text)") : "var(--text-3)"};">
              ${avgRetention != null ? `${avgRetention}%` : "—"}
            </div>
            <div class="detail-bento-sub">${avgRetention != null ? (avgRetention >= 85 ? "Memória biológica consolidada" : "Revisões recomendadas em breve") : "Aguardando sessões de revisão"}</div>
          </div>
          <div class="progress-bar mt16" style="height:6px;background:rgba(255,255,255,0.06);border-radius:99px;overflow:hidden;">
            <div style="width:${avgRetention || 0}%;height:100%;background:${avgRetention && avgRetention >= 85 ? "var(--green)" : "var(--amber)"};transition:width 0.3s var(--ease);"></div>
          </div>
        </div>

        <!-- 3. Taxa de Acertos -->
        <div class="detail-bento-card">
          <div class="detail-bento-label">
            <span>Desempenho em Questões</span>
            <span class="fs11 text-3 fw700 font-mono">${totalQuestions} Qs</span>
          </div>
          <div>
            <div class="detail-bento-value" style="color:${accuracyRate != null ? (accuracyRate >= 80 ? "var(--green-text)" : "var(--amber-text)") : "var(--text-3)"};">
              ${accuracyRate != null ? `${accuracyRate}%` : "—"}
            </div>
            <div class="detail-bento-sub">${correctQuestions} acertos de ${totalQuestions} resolvidas</div>
          </div>
          <div class="progress-bar mt16" style="height:6px;background:rgba(255,255,255,0.06);border-radius:99px;overflow:hidden;">
            <div style="width:${accuracyRate || 0}%;height:100%;background:${accuracyRate && accuracyRate >= 80 ? "var(--green)" : "var(--amber)"};transition:width 0.3s var(--ease);"></div>
          </div>
        </div>

        <!-- 4. Peso no Edital ou Modo Geral -->
        <div class="detail-bento-card">
          ${
            conc.mode === "general"
              ? `
            <div class="detail-bento-label">
              <span>Modo do Grupo</span>
              <span class="pill pill-b1" style="font-size:10.5px;font-weight:700;text-transform:uppercase;">
                Geral / Livre
              </span>
            </div>
            <div>
              <div class="detail-bento-value" style="color:var(--b1-text);font-size:22px;">
                FSRS Biológico
              </div>
              <div class="detail-bento-sub">Prioridades baseadas em esquecimento e desempenho real</div>
            </div>
            <div class="progress-bar mt16" style="height:6px;background:rgba(255,255,255,0.06);border-radius:99px;overflow:hidden;">
              <div style="width:100%;height:100%;background:var(--b1);transition:width 0.3s var(--ease);"></div>
            </div>
          `
              : `
            <div class="detail-bento-label">
              <span>Peso Estratégico</span>
              <span class="pill ${disc.isEliminatory ? "pill-alert" : "pill-pending"}" style="font-size:10.5px;font-weight:700;text-transform:uppercase;">
                ${disc.isEliminatory ? "Eliminatória" : "Classificatória"}
              </span>
            </div>
            <div>
              <div class="detail-bento-value" style="color:var(--primary-text);">
                ${disc.weight ? `${disc.weight}%` : "—"}
              </div>
              <div class="detail-bento-sub">${disc.questionCount ? `Previstas: ~${disc.questionCount} questões na prova` : "Defina o peso para calibrar o score"}</div>
            </div>
            <div class="progress-bar mt16" style="height:6px;background:rgba(255,255,255,0.06);border-radius:99px;overflow:hidden;">
              <div style="width:${Math.min(Number(disc.weight) || 0, 100)}%;height:100%;background:var(--primary-text);transition:width 0.3s var(--ease);"></div>
            </div>
          `
          }
        </div>
      </div>

      <!-- Floating Segmented Controls -->
      <div class="flex items-center justify-between gap20 mb36 flex-wrap">
        <div class="detail-segmented-nav">
          <button class="detail-segmented-btn ${activeDiscTab === "params" ? "active" : ""}"
            onclick="window.__setDisciplineTab('params')">
            ⚙️ Parâmetros Estratégicos
          </button>
          <button class="detail-segmented-btn ${activeDiscTab === "subjects" ? "active" : ""}"
            onclick="window.__setDisciplineTab('subjects')">
            📑 Assuntos e Subtópicos (${totalSubjects})
          </button>
        </div>
      </div>

      <!-- TAB 1: PARÂMETROS ESTRATÉGICOS -->
      <div id="disc-tab-params" style="display:${activeDiscTab === "params" ? "block" : "none"};">
        <div class="detail-section-card">
          <div class="detail-section-title">
            <span>⚙️ Parâmetros Estratégicos de Estudo & Revisão</span>
          </div>
          <p class="detail-section-sub">
            Calibre os pesos e metas desta disciplina para que o algoritmo recomende as revisões nos dias e horários mais estratégicos da sua rotina.
          </p>

          <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(360px, 1fr));gap:36px 32px;">
            <!-- Peso na Prova e Quantidade de Questões (Apenas em Modo Concurso) -->
            ${
              conc.mode === "general"
                ? `
              <div class="form-group mb0" style="grid-column:1 / -1;">
                <div style="background:rgba(130,170,255,0.06);border:1px solid rgba(130,170,255,0.2);border-radius:var(--radius-lg);padding:16px 20px;display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;">
                  <div>
                    <div style="font-weight:700;font-size:13.5px;color:var(--b1-text);margin-bottom:4px;">
                      📚 Grupo em Modo Geral / Livre (Sem Edital)
                    </div>
                    <div style="font-size:12px;color:var(--text-2);line-height:1.4;">
                      Neste modo, o Osíris calcula o score de revisão combinando 60% de urgência biológica FSRS e 40% de dificuldade. Pesos e estimativas de prova não são exigidos.
                    </div>
                  </div>
                  <button class="btn btn-xs btn-ghost" onclick="window.__discOpenEditModeModal('${conc.id}')" style="border:1px solid rgba(130,170,255,0.35);color:var(--b1-text);padding:5px 12px;border-radius:var(--radius-pill);font-weight:700;">
                    ⚙️ Alterar Modo do Grupo
                  </button>
                </div>
              </div>
            `
                : `
              <!-- Peso na Prova -->
              <div class="form-group mb0">
                <label class="form-label" style="font-weight:700;font-size:13.5px;color:var(--text);display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
                  <span>⚖️ Peso na Prova / Edital (%)</span>
                  <span class="text-3 fw500 font-mono fs12">0 a 100%</span>
                </label>
                <input class="detail-input-field" type="number" id="disc-param-weight" min="0" max="100" step="0.5"
                  value="${disc.weight}" placeholder="Ex: 15 (representa 15% dos pontos)">
                <span class="fs12 text-3 mt8 block" style="line-height:1.5;">Proporção estimada da pontuação total que esta matéria representa no edital.</span>
              </div>

              <!-- Quantidade Prevista de Questões -->
              <div class="form-group mb0">
                <label class="form-label" style="font-weight:700;font-size:13.5px;color:var(--text);display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
                  <span>🔢 Quantidade Prevista de Questões</span>
                  <span class="text-3 fw500 font-mono fs12">Estimativa</span>
                </label>
                <input class="detail-input-field" type="number" id="disc-param-qcount" min="0" step="1"
                  value="${disc.questionCount}" placeholder="Ex: 20 questões na prova">
                <span class="fs12 text-3 mt8 block" style="line-height:1.5;">Número esperado de itens desta matéria na prova do seu concurso.</span>
              </div>
            `
            }

            <!-- Afinidade Inicial -->
            <div class="form-group mb0">
              <label class="form-label" style="font-weight:700;font-size:13.5px;color:var(--text);margin-bottom:10px;display:block;">
                🎯 Afinidade Inicial / Domínio Prévio
              </label>
              <select class="detail-input-field" id="disc-param-difficulty">
                <option value="easy" ${disc.difficultyBaseline === "easy" ? "selected" : ""}>🟢 Fácil (Boa base teórica / alta facilidade)</option>
                <option value="medium" ${disc.difficultyBaseline === "medium" || !disc.difficultyBaseline ? "selected" : ""}>🟡 Média (Domínio intermediário)</option>
                <option value="hard" ${disc.difficultyBaseline === "hard" ? "selected" : ""}>🟠 Difícil (Conteúdo complexo / pouca base)</option>
                <option value="very_hard" ${disc.difficultyBaseline === "very_hard" ? "selected" : ""}>🔴 Muito Difícil (Ponto fraco crítico)</option>
              </select>
              <span class="fs12 text-3 mt8 block" style="line-height:1.5;">Ponto de partida da dificuldade no algoritmo antes de acumular questões.</span>
            </div>

            <!-- Tags da Disciplina -->
            <div class="form-group mb0">
              <label class="form-label" style="font-weight:700;font-size:13.5px;color:var(--text);margin-bottom:10px;display:block;">
                🏷️ Tags da Disciplina
              </label>
              <div class="tag-chips-container" id="disc-param-tags-box" onclick="document.getElementById('disc-param-tags-input')?.focus()">
                ${(disc.tags || [])
                  .map(
                    (t, ti) => `
                  <span class="tag-chip">
                    🏷️ ${escHtml(t)}
                    <span class="tag-chip-remove" onclick="event.stopPropagation(); window.__removeDisciplineTag(${ti})" title="Remover tag">✕</span>
                  </span>
                `,
                  )
                  .join("")}
                <input class="tag-chip-input" id="disc-param-tags-input"
                  placeholder="${(disc.tags || []).length === 0 ? "Adicione tags (ex: Jurídica, Básica) e tecle Enter" : "Adicionar tag..."}"
                  onkeydown="window.__handleDisciplineTagInputKey(event)">
              </div>
              <span class="fs12 text-3 mt8 block" style="line-height:1.5;">Palavras-chave para organizar suas disciplinas no painel e na revisão.</span>
            </div>

            <!-- Meta de Teoria -->
            <div class="form-group mb0">
              <label class="form-label" style="font-weight:700;font-size:13.5px;color:var(--text);display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
                <span>⏱️ Tempo Sugerido de Teoria (minutos)</span>
                <span class="text-3 fw500 font-mono fs12">Padrão 90 min</span>
              </label>
              <input class="detail-input-field" type="number" id="disc-param-theory-time" min="10" max="180" step="5"
                value="${disc.theoryTimeMin || 90}">
              <span class="fs12 text-3 mt8 block" style="line-height:1.5;">Carga horária recomendada por sessão para estudo teórico desta matéria.</span>
            </div>

            <!-- Meta de Questões -->
            <div class="form-group mb0">
              <label class="form-label" style="font-weight:700;font-size:13.5px;color:var(--text);display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
                <span>⏱️ Tempo Sugerido de Questões (minutos)</span>
                <span class="text-3 fw500 font-mono fs12">Padrão 90 min</span>
              </label>
              <input class="detail-input-field" type="number" id="disc-param-questions-time" min="10" max="180" step="5"
                value="${disc.questionsTimeMin || 90}">
              <span class="fs12 text-3 mt8 block" style="line-height:1.5;">Carga horária recomendada por sessão para resolução prática de exercícios.</span>
            </div>
          </div>

          <!-- Modern Eliminatory Switch Card -->
          <div class="detail-toggle-card">
            <div class="flex items-center justify-between gap20 flex-wrap">
              <div style="flex:1;min-width:260px;">
                <div class="flex items-center gap10">
                  <span class="fs18">⚠️</span>
                  <strong class="fs16" style="color:var(--text);">Matéria com Nota de Corte / Caráter Eliminatório</strong>
                </div>
                <div class="fs13 text-3 mt6" style="line-height:1.5;padding-left:28px;">
                  Aplica uma priorização estratégica adicional no algoritmo para blindar seu desempenho contra o risco de corte na prova.
                </div>
              </div>
              <label class="custom-switch-label">
                <input type="checkbox" id="disc-param-eliminatory" ${disc.isEliminatory ? "checked" : ""} class="custom-switch-input">
                <span class="custom-switch-slider"></span>
              </label>
            </div>
          </div>

          <!-- Dedicated Save Action Row -->
          <div class="mt36 pt16 flex justify-end" style="width:100%;">
            <button class="btn btn-primary" onclick="window.__saveDisciplineAllParams()" style="padding:15px 36px;font-weight:700;font-size:14.5px;border-radius:var(--radius-pill);box-shadow:0 6px 20px rgba(212,148,60,0.35);">
              💾 Salvar Parâmetros
            </button>
          </div>
        </div>
      </div>

      <!-- TAB 2: LISTA HIERÁRQUICA DE ASSUNTOS -->
      <div id="disc-tab-subjects" style="display:${activeDiscTab === "subjects" ? "block" : "none"};">
        <div class="detail-section-card">
          <div class="flex items-center justify-between gap20 flex-wrap mb36 pb20" style="border-bottom: 1px solid rgba(255,255,255,0.07);">
            <div>
              <div class="detail-section-title" style="font-size:18px;">📑 Assuntos e Subtópicos Cadastrados</div>
              <p class="detail-section-sub mb0 fs13">Clique em qualquer item para inspecionar gráficos de retenção e métricas de memória.</p>
            </div>
            <button class="btn btn-primary" onclick="window.__discAddSubjectToCurrentDiscipline()" style="font-size:13px;font-weight:600;padding:8px 18px;border-radius:var(--radius-pill);box-shadow:0 2px 10px rgba(212,148,60,0.25);flex-shrink:0;">
              + Adicionar Assunto
            </button>
          </div>

          <div class="disc-detail-subjects-container">
            ${
              subjectsListHTML ||
              `
              <div class="text-center p48 text-3">
                <div class="fs40 mb14">📑</div>
                <p class="fs16 mb16 font-semibold" style="color:var(--text);">Nenhum assunto cadastrado nesta disciplina.</p>
                <p class="fs14 mb20 text-2">Adicione os tópicos do edital para acompanhar o progresso e as revisões.</p>
                <button class="btn btn-primary" onclick="window.__discAddSubjectToCurrentDiscipline()" style="font-size:13px;font-weight:600;padding:9px 20px;border-radius:var(--radius-pill);">
                  + Cadastrar Primeiro Assunto
                </button>
              </div>
            `
            }
          </div>
        </div>
      </div>
    </div>
  `;

  registerDisciplineDetailHandlers();
}

function registerDisciplineDetailHandlers() {
  window.__setDisciplineTab = (tab) => {
    activeDiscTab = tab;
    renderDisciplineDetail(currentContext.concId, currentContext.discId);
  };

  window.__goBackFromDiscipline = () => {
    if (window.__goBack) {
      window.__goBack("disciplinas");
    } else if (window.__nav) {
      window.__nav("disciplinas");
    }
  };

  window.__removeDisciplineTag = (tagIndex) => {
    const conc = getConcursoById(currentContext.concId);
    if (!conc) return;
    const disc = conc.disciplines?.find((d) => d.id === currentContext.discId);
    if (!disc || !disc.tags) return;
    disc.tags.splice(tagIndex, 1);
    persist();
    renderDisciplineDetail(currentContext.concId, currentContext.discId);
    renderSidebar();
  };

  window.__handleDisciplineTagInputKey = (e) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      const input = e.target;
      const rawVal = input.value.trim().replace(/,/g, "");
      if (rawVal) {
        const conc = getConcursoById(currentContext.concId);
        if (!conc) return;
        const disc = conc.disciplines?.find(
          (d) => d.id === currentContext.discId,
        );
        if (!disc) return;
        if (!disc.tags) disc.tags = [];
        if (!disc.tags.includes(rawVal)) {
          disc.tags.push(rawVal);
          persist();
          renderDisciplineDetail(currentContext.concId, currentContext.discId);
          renderSidebar();
        } else {
          input.value = "";
        }
      }
    }
  };

  window.__saveDisciplineField = (field, value) => {
    const conc = getConcursoById(currentContext.concId);
    if (!conc) return;
    const disc = conc.disciplines?.find((d) => d.id === currentContext.discId);
    if (!disc) return;
    disc[field] = value;
    persist();
    renderSidebar();
  };

  window.__saveDisciplineAllParams = () => {
    const conc = getConcursoById(currentContext.concId);
    if (!conc) return;
    const disc = conc.disciplines?.find((d) => d.id === currentContext.discId);
    if (!disc) return;

    const nameVal = document.getElementById("disc-detail-name")?.value?.trim();
    if (nameVal) disc.name = nameVal;

    const weightVal = parseFloat(
      document.getElementById("disc-param-weight")?.value,
    );
    disc.weight = !isNaN(weightVal) ? weightVal : null;

    const qCountVal = parseInt(
      document.getElementById("disc-param-qcount")?.value,
      10,
    );
    disc.questionCount = !isNaN(qCountVal) ? qCountVal : null;

    disc.difficultyBaseline =
      document.getElementById("disc-param-difficulty")?.value || "medium";

    const remainingTag = document
      .getElementById("disc-param-tags-input")
      ?.value?.trim()
      .replace(/,/g, "");
    if (remainingTag && !disc.tags.includes(remainingTag)) {
      disc.tags.push(remainingTag);
    }

    disc.theoryTimeMin =
      parseInt(document.getElementById("disc-param-theory-time")?.value, 10) ||
      90;
    disc.questionsTimeMin =
      parseInt(
        document.getElementById("disc-param-questions-time")?.value,
        10,
      ) || 90;
    disc.isEliminatory = Boolean(
      document.getElementById("disc-param-eliminatory")?.checked,
    );

    const templateVal = document.getElementById("disc-param-template")?.value;
    if (templateVal) {
      disc.revisaoTemplateId = templateVal;
    }

    persist();
    renderDisciplineDetail(currentContext.concId, currentContext.discId);
    renderSidebar();
    toast(`Configurações de "${disc.name}" salvas com sucesso!`);
  };

  window.__saveDisciplineTemplateDirect = (tplId) => {
    const conc = getConcursoById(currentContext.concId);
    if (!conc) return;
    const disc = conc.disciplines?.find((d) => d.id === currentContext.discId);
    if (!disc) return;
    disc.revisaoTemplateId = tplId;
    persist();
    const tpl = getTemplateForDiscipline(disc);
    toast(`Template "${tpl.name}" aplicado a "${disc.name}"!`);
  };

  window.__updateDiscTemplatePreview = (tplId) => {
    const tpl = getTemplateForDiscipline({ revisaoTemplateId: tplId });
    const badgeBox = document.getElementById("disc-template-preview-badge");
    if (badgeBox && tpl) {
      badgeBox.innerHTML = `
        <span class="pill pill-primary" style="font-size:11px;font-weight:700;">
          🎯 ${Math.round((tpl.requestRetention || 0.9) * 100)}% Retenção Alvo
        </span>
        <span class="pill pill-pending" style="font-size:11px;font-weight:700;">
          ⏳ Máx: ${tpl.maxInterval || 365} dias
        </span>
        <span class="pill pill-b1" style="font-size:11px;font-weight:700;">
          ⏱️ ${tpl.slotMinutes || 40} min sessão
        </span>
      `;
    }
  };

  window.__goToRevisaoTemplate = (tplId) => {
    if (tplId) {
      setActiveRevisaoTemplate(tplId);
    }
    window.__nav("revisao");
    setTimeout(() => {
      if (typeof window.__openRevisaoConfig === "function") {
        window.__openRevisaoConfig();
      }
    }, 50);
  };

  window.__discAddSubjectToCurrentDiscipline = () => {
    const conc = getConcursoById(currentContext.concId);
    if (!conc) return;
    const disc = conc.disciplines?.find((d) => d.id === currentContext.discId);
    if (!disc) return;
    if (!disc.subjects) disc.subjects = [];

    const order = disc.subjects.length;
    const newSub = {
      id: genId(),
      name: `Novo Assunto ${order + 1}`,
      order,
      studiedDates: [],
      depth: 0,
      parentId: null,
      finished: false,
      fsrs: {
        state: 0,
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
      },
      metrics: {
        totalQuestions: 0,
        correctQuestions: 0,
        errorRate: 0.0,
        lastStudiedType: "theory",
      },
    };

    disc.subjects.push(newSub);
    persist();
    renderDisciplineDetail(currentContext.concId, currentContext.discId);
    toast("Assunto adicionado");
  };
}

function buildSubjectRowInDiscDetail(conc, disc, sub, numberLabel, isSubtopic) {
  const isFinished = Boolean(sub.finished);
  const rVal =
    sub.fsrs && sub.fsrs.stability > 0
      ? Math.round(computeRetrievabilityToday(sub.fsrs) * 100)
      : null;
  const rBadge =
    rVal != null
      ? `<span class="pill ${rVal >= 90 ? "pill-done" : rVal >= 80 ? "pill-pending" : "pill-alert"}" style="font-size:11px;font-weight:700;padding:4px 10px;">🧠 Retenção: ${rVal}%</span>`
      : `<span class="pill" style="font-size:11px;color:var(--text-3);padding:4px 10px;">Sem revisões</span>`;

  const subTagsHTML =
    sub.tags && sub.tags.length > 0
      ? `<div class="papirei-tag-list mt4">
        ${sub.tags.map((t) => `<span class="papirei-tag-subject">🏷️ ${escHtml(t)}</span>`).join("")}
       </div>`
      : "";

  return `
    <div class="disc-detail-subject-row" onclick="window.__openSubjectDetail('${conc.id}', '${disc.id}', '${sub.id}', 'discipline')"
      style="padding:14px 20px;margin-bottom:10px;display:flex;align-items:center;justify-content:space-between;border-radius:var(--radius);background:rgba(255,255,255,${isSubtopic ? "0.015" : "0.025"});border:1px solid var(--border);cursor:pointer;transition:all 0.15s ease;${isSubtopic ? "margin-left:28px;" : ""}">
      <div class="flex items-center gap14" style="flex:1;min-width:0;">
        ${isSubtopic ? '<span style="color:var(--text-3);font-size:13px;">↳</span>' : ""}
        <span class="fs13 text-3 fw700" style="font-family:var(--font-mono);min-width:32px;">${numberLabel}</span>
        <div style="flex:1;min-width:0;">
          <div class="flex items-center gap8">
            <span class="fs15 fw600 text-truncate" style="color:var(--text);">${escHtml(sub.name || "Assunto sem nome")}</span>
            ${isSubtopic ? '<span class="pill pill-pending" style="font-size:10px;padding:2px 6px;">Subtópico</span>' : ""}
          </div>
          ${subTagsHTML}
        </div>
      </div>
      <div class="flex items-center gap12 flex-shrink-0" onclick="event.stopPropagation()">
        ${rBadge}
        <span class="pill ${isFinished ? "pill-done" : "pill-pending"}" style="font-size:11px;text-transform:uppercase;font-weight:700;padding:4px 10px;">
          ${isFinished ? "✓ Finalizado" : "Em Aberto"}
        </span>
        <button class="btn btn-xs btn-ghost" onclick="window.__openSubjectDetail('${conc.id}', '${disc.id}', '${sub.id}', 'discipline')" title="Ver dashboard deste item" style="font-weight:600;color:var(--primary-text);padding:5px 12px;border:1px solid var(--border);border-radius:var(--radius-sm);">
          Dashboard ↗
        </button>
      </div>
    </div>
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
