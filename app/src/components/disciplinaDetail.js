/* ═══════════════════════════════════════════════
   PAPIREI — Gerenciamento de Disciplina & Parâmetros FSRS
   ═══════════════════════════════════════════════ */

import {
  S, persist, genId,
  getConcursoById, getDisciplineById,
} from '../state.js';
import { computeRetrievabilityToday } from '../fsrs.js';
import { renderSidebar } from './sidebar.js';
import { openModal, closeModal, toast } from './modal.js';

let activeDiscTab = 'params'; // 'params' | 'subjects'
let currentContext = { concId: null, discId: null };

export function renderDisciplineDetail(concId, discId) {
  currentContext = { concId, discId };
  const container = document.getElementById('page-disciplina-detail');
  if (!container) return;

  const conc = getConcursoById(concId);
  const disc = conc ? (conc.disciplines || []).find(d => d.id === discId) : null;

  if (!conc || !disc) {
    container.innerHTML = `
      <div class="card p32 text-center" style="margin-top:20px;">
        <p class="text-2 mb16 fs16">Disciplina não encontrada.</p>
        <button class="btn btn-primary" onclick="window.__goBackFromDiscipline()">← Voltar para Disciplinas</button>
      </div>
    `;
    return;
  }

  // Ensure default metadata and parameters exist
  if (disc.weight == null) disc.weight = '';
  if (disc.questionCount == null) disc.questionCount = '';
  if (disc.isEliminatory == null) disc.isEliminatory = false;
  if (disc.difficultyBaseline == null) disc.difficultyBaseline = 'medium';
  if (disc.theoryTimeMin == null) disc.theoryTimeMin = 90;
  if (disc.questionsTimeMin == null) disc.questionsTimeMin = 90;
  if (!disc.tags) disc.tags = [];
  if (!disc.subjects) disc.subjects = [];

  const subjects = disc.subjects;
  const totalSubjects = subjects.length;
  const finishedSubjects = subjects.filter(s => s.finished).length;
  const finishedPct = totalSubjects > 0 ? Math.round((finishedSubjects / totalSubjects) * 100) : 0;

  // Aggregate questions and FSRS retention
  let totalQuestions = 0;
  let correctQuestions = 0;
  let retentionSum = 0;
  let activeFSRSSubjects = 0;

  subjects.forEach(sub => {
    if (sub.metrics) {
      totalQuestions += (sub.metrics.totalQuestions || 0);
      correctQuestions += (sub.metrics.correctQuestions || 0);
    }
    if (sub.fsrs && sub.fsrs.stability > 0) {
      const r = computeRetrievabilityToday(sub.fsrs);
      retentionSum += r;
      activeFSRSSubjects++;
    }
  });

  const avgRetention = activeFSRSSubjects > 0 ? Math.round((retentionSum / activeFSRSSubjects) * 100) : null;
  const accuracyRate = totalQuestions > 0 ? Math.round((correctQuestions / totalQuestions) * 100) : null;

  // Subjects List HTML
  const subjectsListHTML = subjects.map((sub, si) => {
    const isFinished = Boolean(sub.finished);
    const rVal = sub.fsrs && sub.fsrs.stability > 0 ? Math.round(computeRetrievabilityToday(sub.fsrs) * 100) : null;
    const rBadge = rVal != null
      ? `<span class="pill ${rVal >= 90 ? 'pill-done' : rVal >= 80 ? 'pill-pending' : 'pill-alert'}" style="font-size:11px;font-weight:700;padding:4px 10px;">🧠 Retenção: ${rVal}%</span>`
      : `<span class="pill" style="font-size:11px;color:var(--text-3);padding:4px 10px;">Sem revisões</span>`;

    const subTagsHTML = (sub.tags && sub.tags.length > 0)
      ? `<div class="papirei-tag-list mt4">
          ${sub.tags.map(t => `<span class="papirei-tag-subject">🏷️ ${escHtml(t)}</span>`).join('')}
         </div>`
      : '';

    return `
      <div class="disc-detail-subject-row" onclick="window.__openSubjectDetail('${conc.id}', '${disc.id}', '${sub.id}', 'discipline')"
        style="padding:14px 20px;margin-bottom:10px;display:flex;align-items:center;justify-content:space-between;border-radius:var(--radius);background:rgba(255,255,255,0.02);border:1px solid var(--border);cursor:pointer;transition:all 0.15s ease;">
        <div class="flex items-center gap14" style="flex:1;min-width:0;">
          <span class="fs13 text-3 fw600" style="font-family:var(--font-mono);min-width:28px;">${si + 1}.</span>
          <div style="flex:1;min-width:0;">
            <div class="fs15 fw600 text-truncate" style="color:var(--text);">${escHtml(sub.name || 'Assunto sem nome')}</div>
            ${subTagsHTML}
          </div>
        </div>
        <div class="flex items-center gap12 flex-shrink-0" onclick="event.stopPropagation()">
          ${rBadge}
          <span class="pill ${isFinished ? 'pill-done' : 'pill-pending'}" style="font-size:11px;text-transform:uppercase;font-weight:700;padding:4px 10px;">
            ${isFinished ? '✓ Finalizado' : 'Em Aberto'}
          </span>
          <button class="btn btn-xs btn-ghost" onclick="window.__openSubjectDetail('${conc.id}', '${disc.id}', '${sub.id}', 'discipline')" title="Ver dashboard deste assunto" style="font-weight:600;color:var(--primary-text);padding:4px 10px;">
            Dashboard ↗
          </button>
        </div>
      </div>
    `;
  }).join('');

  const discTagsHeaderHTML = (disc.tags && disc.tags.length > 0)
    ? `<div class="papirei-tag-list mt10">
        ${disc.tags.map(tag => `<span class="papirei-tag">🏷️ ${escHtml(tag)}</span>`).join('')}
       </div>`
    : '';

  container.innerHTML = `
    <div class="animate-float-in" style="width:100%;">
      <!-- Breadcrumb & Top Action -->
      <div class="flex items-center justify-between mb24 flex-wrap gap16">
        <button class="btn btn-sm btn-ghost" onclick="window.__goBackFromDiscipline()" style="font-weight:600;padding:8px 16px;">
          ← Voltar para Disciplinas
        </button>
        <div class="fs13 text-3" style="background:rgba(255,255,255,0.03);padding:8px 18px;border-radius:var(--radius-full);border:1px solid var(--border);">
          📁 ${escHtml(conc.name)} &nbsp;›&nbsp; 📖 <strong style="color:var(--text);">${escHtml(disc.name)}</strong>
        </div>
      </div>

      <!-- Page Header: Title & Save Button -->
      <div class="card mb28 p28" style="border-left: 5px solid var(--primary);">
        <div class="flex items-center justify-between gap20 flex-wrap mb24">
          <div style="flex:1;min-width:300px;">
            <div class="fs12 text-3 fw600 uppercase mb8" style="letter-spacing:0.06em;">Nome da Disciplina</div>
            <input class="form-input" id="disc-detail-name" value="${escHtml(disc.name)}"
              placeholder="Nome da disciplina"
              style="font-size:22px;font-weight:700;font-family:var(--font-heading);background:rgba(255,255,255,0.04);padding:12px 18px;width:100%;"
              onchange="window.__saveDisciplineField('name', this.value)">
            ${discTagsHeaderHTML}
          </div>
          <div class="flex items-center gap12 flex-wrap">
            <button class="btn btn-primary" onclick="window.__saveDisciplineAllParams()" style="padding:12px 24px;font-size:14px;font-weight:700;">
              💾 Salvar Alterações
            </button>
          </div>
        </div>

        <!-- Metric Mini Cards Grid -->
        <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(200px, 1fr));gap:16px;">
          <div class="p18" style="background:rgba(255,255,255,0.02);border:1px solid var(--border);border-radius:var(--radius);">
            <div class="fs11 text-3 fw600 uppercase">Assuntos no Edital</div>
            <div class="fs24 fw700 mt6" style="color:var(--text);">${finishedSubjects} / ${totalSubjects}</div>
            <div class="fs12 text-2 mt4">${finishedPct}% finalizados</div>
          </div>
          <div class="p18" style="background:rgba(255,255,255,0.02);border:1px solid var(--border);border-radius:var(--radius);">
            <div class="fs11 text-3 fw600 uppercase">Retenção FSRS</div>
            <div class="fs24 fw700 mt6" style="color:${avgRetention != null ? (avgRetention >= 85 ? 'var(--green-text)' : 'var(--amber-text)') : 'var(--text-3)'};">
              ${avgRetention != null ? `${avgRetention}%` : '—'}
            </div>
            <div class="fs12 text-2 mt4">Média biológica da matéria</div>
          </div>
          <div class="p18" style="background:rgba(255,255,255,0.02);border:1px solid var(--border);border-radius:var(--radius);">
            <div class="fs11 text-3 fw600 uppercase">Taxa de Acertos</div>
            <div class="fs24 fw700 mt6" style="color:${accuracyRate != null ? (accuracyRate >= 80 ? 'var(--green-text)' : 'var(--amber-text)') : 'var(--text-3)'};">
              ${accuracyRate != null ? `${accuracyRate}%` : '—'}
            </div>
            <div class="fs12 text-2 mt4">${correctQuestions} de ${totalQuestions} questões</div>
          </div>
          <div class="p18" style="background:rgba(255,255,255,0.02);border:1px solid var(--border);border-radius:var(--radius);">
            <div class="fs11 text-3 fw600 uppercase">Peso no Edital</div>
            <div class="fs24 fw700 mt6" style="color:var(--primary-text);">
              ${disc.weight ? `${disc.weight}%` : 'Não definido'}
            </div>
            <div class="fs12 text-2 mt4">${disc.isEliminatory ? '⚠️ Matéria Eliminatória' : 'Classificatória'}</div>
          </div>
        </div>
      </div>

      <!-- Navigation Tabs: Parâmetros / Assuntos -->
      <div class="flex items-center gap12 mb28 flex-wrap">
        <button class="btn ${activeDiscTab === 'params' ? 'btn-primary' : 'btn-ghost'}"
          onclick="window.__setDisciplineTab('params')"
          style="border-radius:var(--radius-full);padding:10px 24px;font-size:14px;font-weight:600;">
          ⚙️ Parâmetros do Sistema de Recomendação
        </button>
        <button class="btn ${activeDiscTab === 'subjects' ? 'btn-primary' : 'btn-ghost'}"
          onclick="window.__setDisciplineTab('subjects')"
          style="border-radius:var(--radius-full);padding:10px 24px;font-size:14px;font-weight:600;">
          📑 Assuntos Cadastrados (${totalSubjects})
        </button>
      </div>

      <!-- TAB 1: PARÂMETROS DE RECOMENDAÇÃO PAPIREI + FSRS -->
      <div id="disc-tab-params" style="display:${activeDiscTab === 'params' ? 'block' : 'none'};">
        <div class="card p32 mb32">
          <div class="mb24">
            <h3 class="fs18 fw700 mb6" style="color:var(--text);">Parâmetros Estratégicos de Revisão</h3>
            <p class="fs14 text-2" style="max-width:850px;line-height:1.6;">
              Estes parâmetros calibram o <strong>Score Papirei</strong> e a priorização do algoritmo FSRS, garantindo que matérias com maior peso na prova, maior risco de corte ou maior dificuldade recebam destaque nas revisões diárias.
            </p>
          </div>

          <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(340px, 1fr));gap:28px;">
            <div class="form-group">
              <label class="form-label" style="font-weight:600;font-size:14px;">
                ⚖️ Peso na Prova / Edital (%)
              </label>
              <input class="form-input mt8" type="number" id="disc-param-weight" min="0" max="100" step="0.5"
                value="${disc.weight}" placeholder="Ex: 15 (representa 15% dos pontos)" style="padding:10px 14px;">
              <span class="fs12 text-3 mt6 block">Proporção de pontuação ou relevância desta matéria na prova ou edital.</span>
            </div>

            <div class="form-group">
              <label class="form-label" style="font-weight:600;font-size:14px;">
                🔢 Quantidade Prevista de Questões
              </label>
              <input class="form-input mt8" type="number" id="disc-param-qcount" min="0" step="1"
                value="${disc.questionCount}" placeholder="Ex: 20 questões na prova" style="padding:10px 14px;">
              <span class="fs12 text-3 mt6 block">Número de questões esperadas na prova para esta disciplina.</span>
            </div>

            <div class="form-group">
              <label class="form-label" style="font-weight:600;font-size:14px;">
                🎯 Afinidade / Dificuldade Inicial (Baseline)
              </label>
              <select class="form-input mt8" id="disc-param-difficulty" style="padding:10px 14px;">
                <option value="easy" ${disc.difficultyBaseline === 'easy' ? 'selected' : ''}>🟢 Fácil (Tenho boa base / alta afinidade)</option>
                <option value="medium" ${disc.difficultyBaseline === 'medium' || !disc.difficultyBaseline ? 'selected' : ''}>🟡 Média (Domínio intermediário)</option>
                <option value="hard" ${disc.difficultyBaseline === 'hard' ? 'selected' : ''}>🟠 Difícil (Matéria complexa / baixa base)</option>
                <option value="very_hard" ${disc.difficultyBaseline === 'very_hard' ? 'selected' : ''}>🔴 Muito Difícil (Ponto fraco crítico)</option>
              </select>
              <span class="fs12 text-3 mt6 block">Define a dificuldade inicial antes de acumular histórico de questões.</span>
            </div>

            <div class="form-group">
              <label class="form-label" style="font-weight:600;font-size:14px;">
                🏷️ Tags / Categorização
              </label>
              <div class="tag-chips-container mt8" id="disc-param-tags-box" onclick="document.getElementById('disc-param-tags-input')?.focus()">
                ${(disc.tags || []).map((t, ti) => `
                  <span class="tag-chip">
                    🏷️ ${escHtml(t)}
                    <span class="tag-chip-remove" onclick="event.stopPropagation(); window.__removeDisciplineTag(${ti})" title="Remover tag">✕</span>
                  </span>
                `).join('')}
                <input class="tag-chip-input" id="disc-param-tags-input"
                  placeholder="${(disc.tags || []).length === 0 ? 'Ex: Jurídica, Específica, Básica, Exatas (Enter ou vírgula)' : 'Adicionar tag...'}"
                  onkeydown="window.__handleDisciplineTagInputKey(event)">
              </div>
              <span class="fs12 text-3 mt6 block">Separe por vírgulas ou tecle Enter para categorizar matérias.</span>
            </div>

            <div class="form-group">
              <label class="form-label" style="font-weight:600;font-size:14px;">
                ⏱️ Meta de Teoria por Sessão (min)
              </label>
              <input class="form-input mt8" type="number" id="disc-param-theory-time" min="10" max="180" step="5"
                value="${disc.theoryTimeMin || 90}" style="padding:10px 14px;">
              <span class="fs12 text-3 mt6 block">Tempo sugerido de estudo teórico (padrão 90 min).</span>
            </div>

            <div class="form-group">
              <label class="form-label" style="font-weight:600;font-size:14px;">
                ⏱️ Meta de Questões por Sessão (min)
              </label>
              <input class="form-input mt8" type="number" id="disc-param-questions-time" min="10" max="180" step="5"
                value="${disc.questionsTimeMin || 90}" style="padding:10px 14px;">
              <span class="fs12 text-3 mt6 block">Tempo sugerido de resolução de questões (padrão 90 min).</span>
            </div>
          </div>

          <div class="mt28 pt24" style="border-top:1px solid var(--border);">
            <label class="flex items-center gap14 cursor-pointer user-select-none">
              <input type="checkbox" id="disc-param-eliminatory" ${disc.isEliminatory ? 'checked' : ''}
                style="width:22px;height:22px;accent-color:var(--primary);">
              <div>
                <strong class="fs15" style="color:var(--text);">Matéria com Nota de Corte / Caráter Eliminatório</strong>
                <div class="fs13 text-3 mt2">Aplica um bônus de +20% no score de recomendação de revisão para evitar zerar ou ficar abaixo do mínimo.</div>
              </div>
            </label>
          </div>

          <div class="mt32 flex justify-end">
            <button class="btn btn-primary" onclick="window.__saveDisciplineAllParams()" style="padding:12px 28px;font-weight:700;font-size:14px;">
              💾 Salvar Parâmetros
            </button>
          </div>
        </div>
      </div>

      <!-- TAB 2: LISTA DE ASSUNTOS -->
      <div id="disc-tab-subjects" style="display:${activeDiscTab === 'subjects' ? 'block' : 'none'};">
        <div class="card p32 mb32">
          <div class="flex items-center justify-between mb24 flex-wrap gap16">
            <div>
              <h3 class="fs18 fw700" style="color:var(--text);">Assuntos Cadastrados</h3>
              <p class="fs13 text-3 mt4">Clique em qualquer assunto para abrir a galeria com o <strong>Dashboard de Revisão & Gráficos FSRS</strong>.</p>
            </div>
            <button class="btn btn-sm btn-primary" onclick="window.__discAddSubjectToCurrentDiscipline()" style="font-weight:600;padding:8px 18px;">
              + Adicionar Assunto
            </button>
          </div>

          <div class="disc-detail-subjects-container">
            ${subjectsListHTML || `
              <div class="text-center p48 text-3">
                <div class="fs36 mb12">📑</div>
                <p class="fs15 mb16">Nenhum assunto cadastrado nesta disciplina.</p>
                <button class="btn btn-sm btn-primary" onclick="window.__discAddSubjectToCurrentDiscipline()">
                  + Cadastrar Primeiro Assunto
                </button>
              </div>
            `}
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
    if (window.__nav) {
      window.__nav('disciplinas');
    }
  };

  window.__removeDisciplineTag = (tagIndex) => {
    const conc = getConcursoById(currentContext.concId);
    if (!conc) return;
    const disc = conc.disciplines?.find(d => d.id === currentContext.discId);
    if (!disc || !disc.tags) return;
    disc.tags.splice(tagIndex, 1);
    persist();
    renderDisciplineDetail(currentContext.concId, currentContext.discId);
    renderSidebar();
  };

  window.__handleDisciplineTagInputKey = (e) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      const input = e.target;
      const rawVal = input.value.trim().replace(/,/g, '');
      if (rawVal) {
        const conc = getConcursoById(currentContext.concId);
        if (!conc) return;
        const disc = conc.disciplines?.find(d => d.id === currentContext.discId);
        if (!disc) return;
        if (!disc.tags) disc.tags = [];
        if (!disc.tags.includes(rawVal)) {
          disc.tags.push(rawVal);
          persist();
          renderDisciplineDetail(currentContext.concId, currentContext.discId);
          renderSidebar();
        } else {
          input.value = '';
        }
      }
    }
  };

  window.__saveDisciplineField = (field, value) => {
    const conc = getConcursoById(currentContext.concId);
    if (!conc) return;
    const disc = conc.disciplines?.find(d => d.id === currentContext.discId);
    if (!disc) return;
    disc[field] = value;
    persist();
    renderSidebar();
  };

  window.__saveDisciplineAllParams = () => {
    const conc = getConcursoById(currentContext.concId);
    if (!conc) return;
    const disc = conc.disciplines?.find(d => d.id === currentContext.discId);
    if (!disc) return;

    const nameVal = document.getElementById('disc-detail-name')?.value?.trim();
    if (nameVal) disc.name = nameVal;

    const weightVal = parseFloat(document.getElementById('disc-param-weight')?.value);
    disc.weight = !isNaN(weightVal) ? weightVal : null;

    const qCountVal = parseInt(document.getElementById('disc-param-qcount')?.value, 10);
    disc.questionCount = !isNaN(qCountVal) ? qCountVal : null;

    disc.difficultyBaseline = document.getElementById('disc-param-difficulty')?.value || 'medium';

    const remainingTag = document.getElementById('disc-param-tags-input')?.value?.trim().replace(/,/g, '');
    if (remainingTag && !disc.tags.includes(remainingTag)) {
      disc.tags.push(remainingTag);
    }

    disc.theoryTimeMin = parseInt(document.getElementById('disc-param-theory-time')?.value, 10) || 90;
    disc.questionsTimeMin = parseInt(document.getElementById('disc-param-questions-time')?.value, 10) || 90;
    disc.isEliminatory = Boolean(document.getElementById('disc-param-eliminatory')?.checked);

    persist();
    renderDisciplineDetail(currentContext.concId, currentContext.discId);
    renderSidebar();
    toast(`Configurações de "${disc.name}" salvas com sucesso!`);
  };

  window.__discAddSubjectToCurrentDiscipline = () => {
    const conc = getConcursoById(currentContext.concId);
    if (!conc) return;
    const disc = conc.disciplines?.find(d => d.id === currentContext.discId);
    if (!disc) return;
    if (!disc.subjects) disc.subjects = [];

    const order = disc.subjects.length;
    const newSub = {
      id: 'sub_' + genId(),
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
        lastStudiedType: 'theory',
      },
    };

    disc.subjects.push(newSub);
    persist();
    renderDisciplineDetail(currentContext.concId, currentContext.discId);
    toast('Assunto adicionado');
  };
}

function escHtml(str) {
  if (!str) return '';
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
