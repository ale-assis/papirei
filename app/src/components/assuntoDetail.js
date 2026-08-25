/* ═══════════════════════════════════════════════
   PAPIREI — Dashboard de Revisão do Assunto (Galeria FSRS & DSR Analytics)
   ═══════════════════════════════════════════════ */

import {
  S, persist,
  getConcursoById,
} from '../state.js';
import {
  computeRetrievabilityToday,
  forgettingCurve,
  RATING, STATE,
} from '../fsrs.js';
import { openModal, closeModal, toast } from './modal.js';
import { renderDisciplineDetail } from './disciplinaDetail.js';

let currentContext = { concId: null, discId: null, subId: null, fromSource: 'disciplinas' };
let activeSlideIndex = 0; // 0: DSR Overview, 1: Forgetting Curve, 2: Stability Growth, 3: History Table

export function renderSubjectDetail(concId, discId, subId, fromSource = 'disciplinas') {
  currentContext = { concId, discId, subId, fromSource };
  const container = document.getElementById('page-assunto-detail');
  if (!container) return;

  const conc = getConcursoById(concId);
  const disc = conc ? (conc.disciplines || []).find(d => d.id === discId) : null;
  const sub = disc ? (disc.subjects || []).find(s => s.id === subId) : null;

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
    sub.metrics = { totalQuestions: 0, correctQuestions: 0, errorRate: 0.0, lastStudiedType: 'theory' };
  }

  const fsrs = sub.fsrs;
  const metrics = sub.metrics;
  const isFinished = Boolean(sub.finished);

  // Compute current retrievability
  const rVal = fsrs.stability > 0 && fsrs.lastReview
    ? computeRetrievabilityToday(fsrs)
    : (fsrs.state === STATE.NEW ? 1.0 : 0.0);
  const rPct = Math.round(rVal * 100);

  // Status text & colors
  let retStatusText = 'Sem histórico de revisão';
  let retStatusColor = 'var(--text-3)';
  if (fsrs.stability > 0) {
    if (rPct >= 90) {
      retStatusText = 'Ótima (Memória Consolidada)';
      retStatusColor = 'var(--green-text)';
    } else if (rPct >= 80) {
      retStatusText = 'Zona Ideal de Revisão FSRS';
      retStatusColor = 'var(--amber-text)';
    } else {
      retStatusText = 'Crítica (Alto Risco de Esquecimento)';
      retStatusColor = 'var(--red-text)';
    }
  }

  // Questions stats
  const totalQ = metrics.totalQuestions || 0;
  const correctQ = metrics.correctQuestions || 0;
  const accPct = totalQ > 0 ? Math.round((correctQ / totalQ) * 100) : 0;
  const errPct = totalQ > 0 ? Math.round((1 - correctQ / totalQ) * 100) : 0;

  // Generate SVGs
  const curveSVG = generateForgettingCurveSVG(fsrs.stability, fsrs.lastReview, rVal);
  const stabilityChartSVG = generateStabilityChartSVG(fsrs.history);

  // Build History Table Rows
  const historyRowsHTML = (fsrs.history || []).slice().reverse().map((h, hi) => {
    const ratingLabels = {
      [RATING.AGAIN]: '<span class="pill pill-alert" style="font-weight:700;padding:4px 10px;">🔴 Errei</span>',
      [RATING.HARD]: '<span class="pill pill-pending" style="font-weight:700;padding:4px 10px;">🟠 Difícil</span>',
      [RATING.GOOD]: '<span class="pill pill-done" style="font-weight:700;padding:4px 10px;">🟢 Bom</span>',
      [RATING.EASY]: '<span class="pill pill-b1" style="font-weight:700;padding:4px 10px;">🔵 Fácil</span>',
    };

    const dateFormatted = h.date ? new Date(h.date + 'T12:00:00').toLocaleDateString('pt-BR') : '—';
    const nextFormatted = h.nextReview ? new Date(h.nextReview + 'T12:00:00').toLocaleDateString('pt-BR') : '—';

    return `
      <tr style="border-bottom:1px solid rgba(255,255,255,0.04);">
        <td class="fs13 text-3" style="padding:14px 18px;">${(fsrs.history.length - hi)}.</td>
        <td class="fw600 fs14" style="padding:14px 18px;">${dateFormatted}</td>
        <td style="padding:14px 18px;">${ratingLabels[h.rating] || 'Revisão'}</td>
        <td class="fs14 font-mono fw700" style="padding:14px 18px;color:var(--primary-text);">${h.stability ? `${h.stability} dias` : '—'}</td>
        <td class="fs14 font-mono" style="padding:14px 18px;">${h.difficulty ? h.difficulty.toFixed(1) : '—'}</td>
        <td class="fs14" style="padding:14px 18px;">${h.scheduledDays ? `${h.scheduledDays} dia${h.scheduledDays !== 1 ? 's' : ''}` : '—'}</td>
        <td class="fs13 text-2" style="padding:14px 18px;">${nextFormatted}</td>
      </tr>
    `;
  }).join('');

  const slideTitles = [
    '📊 1. Visão Geral & Métricas FSRS',
    '📈 2. Curva de Retenção',
    '⏳ 3. Evolução da Memória',
    '📋 4. Histórico de Sessões',
  ];

  const discTagsHTML = (disc.tags && disc.tags.length > 0)
    ? disc.tags.map(t => `<span class="papirei-tag" title="Tag da disciplina">📖 ${escHtml(t)}</span>`).join('')
    : '';

  container.innerHTML = `
    <div class="animate-float-in" style="width:100%;">
      <!-- Breadcrumb & Top Action -->
      <div class="flex items-center justify-between mb24 flex-wrap gap16">
        <button class="btn btn-sm btn-ghost" onclick="window.__goBackFromSubject()" style="font-weight:600;padding:8px 16px;">
          ← Voltar
        </button>
        <div class="fs13 text-3" style="background:rgba(255,255,255,0.03);padding:8px 18px;border-radius:var(--radius-full);border:1px solid var(--border);">
          📁 ${escHtml(conc.name)} &nbsp;›&nbsp; 📖 ${escHtml(disc.name)} &nbsp;›&nbsp; 📑 <strong style="color:var(--text);">${escHtml(sub.name)}</strong>
        </div>
      </div>

      <!-- Main Subject Card -->
      <div class="card mb28 p28" style="border-left: 5px solid var(--b1);">
        <div class="flex items-center justify-between gap20 flex-wrap">
          <div style="flex:1;min-width:320px;">
            <div class="flex items-center gap12 mb8 flex-wrap">
              <span class="fs12 text-3 fw600 uppercase" style="letter-spacing:0.06em;">Nome do Assunto</span>
              <span class="pill ${isFinished ? 'pill-done' : 'pill-pending'}" style="font-size:11px;font-weight:700;text-transform:uppercase;padding:4px 10px;">
                ${isFinished ? '✓ Finalizado no Edital' : 'Em Aberto'}
              </span>
              ${discTagsHTML}
            </div>
            <input class="form-input" id="subject-detail-name" value="${escHtml(sub.name)}"
              placeholder="Nome do assunto"
              style="font-size:22px;font-weight:700;font-family:var(--font-heading);background:rgba(255,255,255,0.04);padding:12px 18px;width:100%;"
              onchange="window.__saveSubjectName(this.value)">

            <!-- Tags do Assunto (Edição Rápida) -->
            <div class="mt16">
              <div class="fs12 text-3 fw600 uppercase mb6" style="letter-spacing:0.05em;">🏷️ Tags do Assunto</div>
              <div class="tag-chips-container" id="sub-tag-chips-box" onclick="document.getElementById('sub-param-tags-input')?.focus()">
                ${(sub.tags || []).map((t, ti) => `
                  <span class="tag-chip tag-chip-subject">
                    🏷️ ${escHtml(t)}
                    <span class="tag-chip-remove" onclick="event.stopPropagation(); window.__removeSubjectTag(${ti})" title="Remover tag">✕</span>
                  </span>
                `).join('')}
                <input class="tag-chip-input" id="sub-param-tags-input"
                  placeholder="${(sub.tags || []).length === 0 ? 'Adicionar tag (ex: Art. 5º, Doutrina, Súmulas - tecle Enter)' : 'Adicionar tag...'}"
                  onkeydown="window.__handleSubjectTagInputKey(event)">
              </div>
            </div>
          </div>

          <div class="flex items-center gap14 flex-wrap">
            <button class="btn ${isFinished ? 'btn-ghost' : 'btn-success'}" onclick="window.__toggleSubjectFinishedInDetail()" style="padding:12px 22px;font-size:14px;font-weight:700;">
              ${isFinished ? 'Desmarcar Finalização' : '✓ Marcar como Finalizado'}
            </button>
            <button class="btn btn-primary" onclick="window.__openExecuteReviewModalFromDetail()" style="padding:12px 24px;font-size:14px;font-weight:700;">
              ✍️ Registrar Revisão / Questões
            </button>
          </div>
        </div>
      </div>

      <!-- GALLERY CONTROLS & SLIDE SELECTOR -->
      <div class="card p16 mb28" style="background:rgba(255,255,255,0.02);border:1px solid var(--border);">
        <div class="flex items-center justify-between flex-wrap gap16">
          <!-- Gallery Pills -->
          <div class="flex items-center gap10 flex-wrap">
            ${slideTitles.map((title, idx) => `
              <button class="btn ${activeSlideIndex === idx ? 'btn-primary' : 'btn-ghost'}"
                onclick="window.__setSubjectGallerySlide(${idx})"
                style="border-radius:var(--radius-full);padding:8px 20px;font-size:13px;font-weight:600;">
                ${title}
              </button>
            `).join('')}
          </div>

          <!-- Carousel Controls -->
          <div class="flex items-center gap14 flex-shrink-0">
            <span class="fs13 text-3 fw700">Slide ${activeSlideIndex + 1} de 4</span>
            <div class="flex items-center gap8">
              <button class="btn btn-sm btn-ghost" onclick="window.__prevSubjectGallerySlide()" title="Slide Anterior" style="padding:6px 14px;" ${activeSlideIndex === 0 ? 'disabled style="opacity:0.3"' : ''}>
                ◀ Anterior
              </button>
              <button class="btn btn-sm btn-ghost" onclick="window.__nextSubjectGallerySlide()" title="Próximo Slide" style="padding:6px 14px;" ${activeSlideIndex === 3 ? 'disabled style="opacity:0.3"' : ''}>
                Próximo ▶
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- GALLERY SLIDES CONTAINER -->

      <!-- SLIDE 0: VISÃO GERAL & MÉTRICAS DSR -->
      <div id="gallery-slide-0" style="display:${activeSlideIndex === 0 ? 'block' : 'none'};">
        <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(240px, 1fr));gap:20px;margin-bottom:28px;">
          <!-- Retrievability -->
          <div class="card p24" style="background:rgba(255,255,255,0.02);border:1px solid var(--border);">
            <div class="flex items-center justify-between mb8">
              <span class="fs12 text-3 fw600 uppercase">🧠 Retenção Hoje</span>
              <span class="pill" style="font-size:12px;background:rgba(255,255,255,0.06);color:${retStatusColor};font-weight:700;padding:3px 8px;">${rPct}%</span>
            </div>
            <div class="fs32 fw700 mt4" style="color:${retStatusColor};">${rPct}%</div>
            <div class="fs13 mt6" style="color:var(--text-2);">${retStatusText}</div>
            <div class="progress-bar mt16" style="height:6px;background:rgba(255,255,255,0.06);border-radius:3px;overflow:hidden;">
              <div style="width:${Math.min(rPct, 100)}%;height:100%;background:${retStatusColor};transition:width 0.3s var(--ease);"></div>
            </div>
          </div>

          <!-- Stability -->
          <div class="card p24" style="background:rgba(255,255,255,0.02);border:1px solid var(--border);">
            <div class="fs12 text-3 fw600 uppercase mb8">⏳ Estabilidade Biológica</div>
            <div class="fs32 fw700 mt4" style="color:var(--primary-text);">${fsrs.stability > 0 ? `${fsrs.stability} dias` : '—'}</div>
            <div class="fs13 mt6 text-2">Tempo que a retenção permanece acima de 90%</div>
          </div>

          <!-- Difficulty -->
          <div class="card p24" style="background:rgba(255,255,255,0.02);border:1px solid var(--border);">
            <div class="fs12 text-3 fw600 uppercase mb8">⚡ Dificuldade FSRS</div>
            <div class="fs32 fw700 mt4" style="color:var(--text);">${fsrs.difficulty > 0 ? `${fsrs.difficulty.toFixed(1)} / 10` : '—'}</div>
            <div class="fs13 mt6 text-2">Calibrada a cada resposta no algoritmo</div>
          </div>

          <!-- Next Review -->
          <div class="card p24" style="background:rgba(255,255,255,0.02);border:1px solid var(--border);">
            <div class="fs12 text-3 fw600 uppercase mb8">📅 Próxima Revisão</div>
            <div class="fs26 fw700 mt4" style="color:var(--text);">
              ${fsrs.nextReview ? new Date(fsrs.nextReview + 'T12:00:00').toLocaleDateString('pt-BR') : 'Não agendada'}
            </div>
            <div class="fs13 mt6 text-2">
              ${fsrs.reps > 0 ? `${fsrs.reps} revisões · ${fsrs.lapses} falhas` : 'Aguardando primeira sessão'}
            </div>
          </div>
        </div>

        <!-- Question Stats Card in Slide 0 -->
        <div class="card p28 mb32">
          <h3 class="fs18 fw700 mb20" style="color:var(--text);">Desempenho em Questões Deste Assunto</h3>
          <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(240px, 1fr));gap:20px;">
            <div class="p20" style="background:rgba(255,255,255,0.02);border:1px solid var(--border);border-radius:var(--radius);">
              <div class="fs13 text-3">Total Resolvidas</div>
              <div class="fs26 fw700 mt6" style="color:var(--text);">${totalQ}</div>
            </div>
            <div class="p20" style="background:rgba(255,255,255,0.02);border:1px solid var(--border);border-radius:var(--radius);">
              <div class="fs13 text-3">Acertos</div>
              <div class="fs26 fw700 mt6" style="color:var(--green-text);">${correctQ} (${accPct}%)</div>
            </div>
            <div class="p20" style="background:rgba(255,255,255,0.02);border:1px solid var(--border);border-radius:var(--radius);">
              <div class="fs13 text-3">Taxa de Erro Real</div>
              <div class="fs26 fw700 mt6" style="color:${errPct > 20 ? 'var(--red-text)' : 'var(--text-3)'};">${errPct}%</div>
            </div>
          </div>
        </div>
      </div>

      <!-- SLIDE 1: CURVA DE RETENÇÃO FSRS -->
      <div id="gallery-slide-1" style="display:${activeSlideIndex === 1 ? 'block' : 'none'};">
        <div class="card p32 mb32">
          <div class="flex items-center justify-between mb20 flex-wrap gap16">
            <div>
              <h3 class="fs18 fw700" style="color:var(--text);">Curva de Retenção Biológica da Memória</h3>
              <p class="fs14 text-2 mt4">Decaimento da probabilidade de lembrança ao longo dos dias desde a última revisão</p>
            </div>
            <span class="pill pill-b1" style="font-size:13px;font-weight:700;padding:6px 14px;">Modelo FSRS 5.0</span>
          </div>

          <div style="background:rgba(0,0,0,0.25);border:1px solid var(--border);border-radius:var(--radius);padding:28px 20px;margin-bottom:20px;">
            ${curveSVG}
          </div>

          <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(300px, 1fr));gap:20px;margin-top:20px;">
            <div class="p18" style="background:rgba(255,255,255,0.02);border:1px solid var(--border);border-radius:var(--radius-sm);">
              <div class="fs13 fw700" style="color:var(--green-text);">🎯 Limiar de 90% (Linha Tracejada)</div>
              <div class="fs13 text-3 mt6 leading-relaxed">O algoritmo recomenda a revisão quando a retenção atinge 90%, momento ideal para reforçar a memória sem desperdício de tempo.</div>
            </div>
            <div class="p18" style="background:rgba(255,255,255,0.02);border:1px solid var(--border);border-radius:var(--radius-sm);">
              <div class="fs13 fw700" style="color:var(--primary-text);">📍 Ponto Hoje: ${rPct}%</div>
              <div class="fs13 text-3 mt6 leading-relaxed">Representa sua probabilidade estimada de responder corretamente a uma questão deste assunto hoje.</div>
            </div>
          </div>
        </div>
      </div>

      <!-- SLIDE 2: EVOLUÇÃO DA ESTABILIDADE -->
      <div id="gallery-slide-2" style="display:${activeSlideIndex === 2 ? 'block' : 'none'};">
        <div class="card p32 mb32">
          <div class="flex items-center justify-between mb20 flex-wrap gap16">
            <div>
              <h3 class="fs18 fw700" style="color:var(--text);">Evolução da Estabilidade ($S$)</h3>
              <p class="fs14 text-2 mt4">Crescimento do intervalo de retenção a cada sessão de revisão realizada</p>
            </div>
            <span class="pill pill-active" style="font-size:13px;font-weight:700;padding:6px 14px;">${fsrs.history.length} Sessões</span>
          </div>

          <div style="background:rgba(0,0,0,0.25);border:1px solid var(--border);border-radius:var(--radius);padding:28px 20px;margin-bottom:20px;">
            ${stabilityChartSVG}
          </div>

          <div class="p18" style="background:rgba(255,255,255,0.02);border:1px solid var(--border);border-radius:var(--radius-sm);">
            <div class="fs14 text-2 leading-relaxed">
              A cada revisão bem-sucedida (🟢 Bom / 🔵 Fácil), a estabilidade se multiplica e o intervalo até a próxima revisão aumenta exponencialmente.
            </div>
          </div>
        </div>
      </div>

      <!-- SLIDE 3: HISTÓRICO DE REVISÕES -->
      <div id="gallery-slide-3" style="display:${activeSlideIndex === 3 ? 'block' : 'none'};">
        <div class="card p32 mb32">
          <div class="flex items-center justify-between mb20 flex-wrap gap16">
            <div>
              <h3 class="fs18 fw700" style="color:var(--text);">Histórico Completo de Sessões</h3>
              <p class="fs14 text-2 mt4">Todas as repetições e notas registradas para este assunto</p>
            </div>
            <span class="fs13 text-3">${(fsrs.history || []).length} registros</span>
          </div>

          <div style="overflow-x:auto;border:1px solid var(--border);border-radius:var(--radius);">
            <table class="table" style="width:100%;font-size:14px;border-collapse:collapse;">
              <thead>
                <tr style="background:rgba(255,255,255,0.03);border-bottom:1px solid var(--border);text-align:left;color:var(--text-3);font-size:12px;text-transform:uppercase;">
                  <th style="padding:14px 18px;">#</th>
                  <th style="padding:14px 18px;">Data</th>
                  <th style="padding:14px 18px;">Avaliação</th>
                  <th style="padding:14px 18px;">Estabilidade</th>
                  <th style="padding:14px 18px;">Dificuldade</th>
                  <th style="padding:14px 18px;">Intervalo</th>
                  <th style="padding:14px 18px;">Próxima</th>
                </tr>
              </thead>
              <tbody>
                ${historyRowsHTML || `
                  <tr>
                    <td colspan="7" class="text-center text-3 p48 fs14">
                      Nenhuma sessão de revisão registrada ainda para este assunto.
                    </td>
                  </tr>
                `}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  `;

  registerSubjectDetailHandlers();
}

function registerSubjectDetailHandlers() {
  window.__setSubjectGallerySlide = (idx) => {
    activeSlideIndex = idx;
    renderSubjectDetail(currentContext.concId, currentContext.discId, currentContext.subId, currentContext.fromSource);
  };

  window.__prevSubjectGallerySlide = () => {
    if (activeSlideIndex > 0) {
      activeSlideIndex--;
      renderSubjectDetail(currentContext.concId, currentContext.discId, currentContext.subId, currentContext.fromSource);
    }
  };

  window.__nextSubjectGallerySlide = () => {
    if (activeSlideIndex < 3) {
      activeSlideIndex++;
      renderSubjectDetail(currentContext.concId, currentContext.discId, currentContext.subId, currentContext.fromSource);
    }
  };

  window.__goBackFromSubject = () => {
    if (currentContext.fromSource === 'discipline') {
      if (window.__openDisciplineDetail) {
        window.__openDisciplineDetail(currentContext.concId, currentContext.discId);
      } else if (window.__nav) {
        window.__nav('disciplinas');
      }
    } else {
      if (window.__nav) {
        window.__nav('disciplinas');
      }
    }
  };

  window.__removeSubjectTag = (tagIndex) => {
    const conc = getConcursoById(currentContext.concId);
    if (!conc) return;
    const disc = (conc.disciplines || []).find(d => d.id === currentContext.discId);
    if (!disc) return;
    const sub = (disc.subjects || []).find(s => s.id === currentContext.subId);
    if (!sub || !sub.tags) return;

    sub.tags.splice(tagIndex, 1);
    persist();
    renderSubjectDetail(currentContext.concId, currentContext.discId, currentContext.subId, currentContext.fromSource);
    renderSidebar();
  };

  window.__handleSubjectTagInputKey = (e) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      const input = e.target;
      const rawVal = input.value.trim().replace(/,/g, '');
      if (rawVal) {
        const conc = getConcursoById(currentContext.concId);
        if (!conc) return;
        const disc = (conc.disciplines || []).find(d => d.id === currentContext.discId);
        if (!disc) return;
        const sub = (disc.subjects || []).find(s => s.id === currentContext.subId);
        if (!sub) return;
        if (!sub.tags) sub.tags = [];

        if (!sub.tags.includes(rawVal)) {
          sub.tags.push(rawVal);
          persist();
          renderSubjectDetail(currentContext.concId, currentContext.discId, currentContext.subId, currentContext.fromSource);
          renderSidebar();
        } else {
          input.value = '';
        }
      }
    }
  };

  window.__saveSubjectName = (newName) => {
    const conc = getConcursoById(currentContext.concId);
    if (!conc) return;
    const disc = (conc.disciplines || []).find(d => d.id === currentContext.discId);
    if (!disc) return;
    const sub = (disc.subjects || []).find(s => s.id === currentContext.subId);
    if (!sub) return;

    sub.name = newName.trim() || sub.name;
    persist();
    renderSidebar();
    toast('Nome do assunto atualizado');
  };

  window.__toggleSubjectFinishedInDetail = () => {
    const conc = getConcursoById(currentContext.concId);
    if (!conc) return;
    const disc = (conc.disciplines || []).find(d => d.id === currentContext.discId);
    if (!disc) return;
    const sub = (disc.subjects || []).find(s => s.id === currentContext.subId);
    if (!sub) return;

    sub.finished = !sub.finished;
    if (sub.finished) {
      sub.finishedAt = new Date().toISOString();
      toast(`Assunto "${sub.name}" marcado como finalizado!`);
    } else {
      delete sub.finishedAt;
      toast('Finalização desmarcada');
    }

    persist();
    renderSubjectDetail(currentContext.concId, currentContext.discId, currentContext.subId, currentContext.fromSource);
  };

  window.__openExecuteReviewModalFromDetail = () => {
    if (window.__openExecuteReviewModal) {
      window.__openExecuteReviewModal(currentContext.concId, currentContext.discId, currentContext.subId);
    } else {
      toast('Abra a tela de Revisão Ativa para executar a sessão.');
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
    const r = stability > 0 ? forgettingCurve(t, S_val) : (1.0 - (t / maxDays) * 0.8);
    const x = padding.left + (t / maxDays) * plotW;
    const y = padding.top + (1.0 - r) * plotH;
    points.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }

  const pathData = `M ${points.join(' L ')}`;

  // 90% threshold Y coordinate
  const y90 = padding.top + (1.0 - 0.90) * plotH;

  // Current day elapsed point
  let elapsedDays = 0;
  if (lastReviewDate) {
    const last = new Date(lastReviewDate);
    const today = new Date();
    elapsedDays = Math.max(0, Math.floor((today - last) / (1000 * 60 * 60 * 24)));
  }
  const currentX = padding.left + Math.min(elapsedDays / maxDays, 1.0) * plotW;
  const currentY = padding.top + (1.0 - Math.min(Math.max(currentR, 0), 1.0)) * plotH;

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

  const maxStability = Math.max(...history.map(h => h.stability || 1), 10);
  const barWidth = Math.min(Math.max(plotW / (history.length * 2.2), 20), 56);

  const bars = history.map((h, i) => {
    const x = padding.left + (i / Math.max(history.length - 1, 1)) * (plotW - barWidth);
    const barH = ((h.stability || 0) / maxStability) * plotH;
    const y = padding.top + plotH - barH;

    const ratingColors = {
      [RATING.AGAIN]: 'var(--red-text)',
      [RATING.HARD]: 'var(--amber-text)',
      [RATING.GOOD]: 'var(--green-text)',
      [RATING.EASY]: 'var(--b1-text)',
    };
    const col = ratingColors[h.rating] || 'var(--primary)';

    return `
      <rect x="${x}" y="${y}" width="${barWidth}" height="${Math.max(barH, 4)}" rx="5" fill="${col}" opacity="0.9" />
      <text x="${x + barWidth / 2}" y="${y - 10}" fill="var(--text)" font-size="12" font-weight="700" text-anchor="middle">${h.stability}d</text>
      <text x="${x + barWidth / 2}" y="${height - 12}" fill="var(--text-3)" font-size="11" text-anchor="middle">#${i + 1}</text>
    `;
  }).join('');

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
  if (!str) return '';
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
