/* ═══════════════════════════════════════════════
   PAPIREI — Gerenciamento de Grupo / Concurso
   ═══════════════════════════════════════════════ */

import {
  S,
  persist,
  getConcursoById,
  setGroupTags,
} from "../state.js";
import { computeRetrievabilityToday } from "../fsrs.js";
import { renderSidebar } from "./sidebar.js";
import { toast } from "./modal.js";

let currentContext = { concId: null };
let selectedGroupMode = "exam"; // 'exam' | 'general'

function escHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export function renderGroupDetail(concId) {
  currentContext = { concId };
  const container = document.getElementById("page-grupo-detail");
  if (!container) return;

  const conc = getConcursoById(concId);

  if (!conc) {
    container.innerHTML = `
      <div class="card p32 text-center" style="margin-top:20px;">
        <p class="text-2 mb16 fs16">Grupo não encontrado.</p>
        <button class="btn btn-primary" onclick="window.__goBackFromGroup()">← Voltar</button>
      </div>
    `;
    return;
  }

  // Ensure default metadata exists
  if (!conc.tags) conc.tags = [];
  if (!conc.disciplines) conc.disciplines = [];
  if (!conc.mode) conc.mode = conc.tipo === "geral" ? "general" : "exam";
  selectedGroupMode = conc.mode;

  const disciplines = [...conc.disciplines].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const totalDisciplines = disciplines.length;

  // Flatten all subjects in the group
  const allSubjects = disciplines.flatMap((d) => d.subjects || []);
  const totalSubjects = allSubjects.length;
  const rootSubjects = allSubjects.filter((s) => !s.parentId && (!s.depth || s.depth === 0));
  const subtopics = allSubjects.filter((s) => s.parentId || (s.depth && s.depth > 0));
  const finishedSubjects = allSubjects.filter((s) => s.finished).length;
  const finishedPct = totalSubjects > 0 ? Math.round((finishedSubjects / totalSubjects) * 100) : 0;

  // Aggregate questions and FSRS retention
  let totalQuestions = 0;
  let correctQuestions = 0;
  let retentionSum = 0;
  let activeFSRSSubjects = 0;

  allSubjects.forEach((sub) => {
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

  const avgRetention = activeFSRSSubjects > 0 ? Math.round((retentionSum / activeFSRSSubjects) * 100) : null;
  const accuracyRate = totalQuestions > 0 ? Math.round((correctQuestions / totalQuestions) * 100) : null;

  // Disciplines Table Rows
  const disciplinesRowsHTML = disciplines.map((disc, di) => {
    const discSubjects = disc.subjects || [];
    const discTotal = discSubjects.length;
    const discFinished = discSubjects.filter((s) => s.finished).length;
    const discPct = discTotal > 0 ? Math.round((discFinished / discTotal) * 100) : 0;

    const discTagsHTML = (disc.tags || [])
      .map((t) => `<span class="papirei-tag" style="font-size:10.5px;padding:2px 7px;">🏷️ ${escHtml(t)}</span>`)
      .join("");

    return `
      <tr style="border-bottom:1px solid rgba(255,255,255,0.04);transition:background 0.15s ease;">
        <td class="fs12 text-3" style="padding:12px 14px;font-mono;width:40px;">${di + 1}.</td>
        <td class="fw600 fs13" style="padding:12px 14px;">
          <div class="flex items-center gap10">
            <span class="color-dot" style="background:${disc.color || '#3b82f6'};width:10px;height:10px;border-radius:50%;flex-shrink:0;"></span>
            <span class="table-subject-name-cell" style="max-width:240px;font-size:13.5px;" title="${escHtml(disc.name)}">
              ${escHtml(disc.name)}
            </span>
            ${discTagsHTML ? `<div class="flex items-center gap4 flex-wrap">${discTagsHTML}</div>` : ""}
          </div>
        </td>
        <td style="padding:12px 14px;">
          <span class="pill ${disc.weight ? "pill-primary" : "pill-pending"}" style="font-size:11px;font-weight:700;">
            ${disc.weight ? `${disc.weight}%` : "Livre"}
          </span>
        </td>
        <td style="padding:12px 14px;">
          <div class="flex items-center gap8">
            <div style="flex:1;max-width:90px;height:5px;background:rgba(255,255,255,0.08);border-radius:99px;overflow:hidden;">
              <div style="width:${discPct}%;height:100%;background:${discPct === 100 ? 'var(--green,#4ade80)' : 'var(--primary,#d4943c)'};"></div>
            </div>
            <span class="fs12 font-mono fw600" style="color:${discPct === 100 ? 'var(--green-text)' : 'var(--text)'};">
              ${discFinished}/${discTotal} (${discPct}%)
            </span>
          </div>
        </td>
        <td style="padding:8px 14px;text-align:right;white-space:nowrap;">
          <button class="btn btn-xs btn-ghost" onclick="window.__openDisciplineDetail('${conc.id}', '${disc.id}')" title="Abrir configurações e parâmetros da disciplina" style="font-size:11.5px;padding:4px 12px;font-weight:600;color:var(--primary-text);border:1px solid var(--border);border-radius:var(--radius-pill);">
            ⚙️ Gerenciar
          </button>
        </td>
      </tr>
    `;
  }).join("");

  container.innerHTML = `
    <div class="detail-view-wrapper">
      <!-- Top Nav Bar -->
      <div class="detail-nav-bar">
        <button class="detail-back-btn" onclick="window.__goBackFromGroup()" title="Voltar para a página anterior">
          <span style="font-size:14px;">←</span> Voltar
        </button>
        <div class="detail-breadcrumb-pill">
          <span>📁 Grupo</span>
          <span style="opacity:0.4;">›</span>
          <span><strong>${escHtml(conc.name)}</strong></span>
          <span class="pill ${conc.mode === "general" ? "pill-b1" : "pill-primary"}" style="font-size:10px;font-weight:700;margin-left:4px;">
            ${conc.mode === "general" ? "Modo Geral" : "Modo Concurso"}
          </span>
        </div>
      </div>

      <!-- Hero Identity Card (Bento Master) -->
      <div class="detail-hero-card">
        <!-- Top Bar com Rótulo e Pílulas alinhadas à direita -->
        <div class="detail-hero-topbar">
          <span class="detail-hero-label-text">Identificação do Grupo</span>
          <div class="flex items-center gap8 flex-wrap">
            <span class="pill ${conc.mode === "general" ? "pill-b1" : "pill-primary"}" id="group-mode-badge" style="font-size:10.5px;font-weight:700;text-transform:uppercase;padding:3px 10px;">
              ${conc.mode === "general" ? "📚 Modo Geral / Livre" : "🎯 Modo Concurso / Vestibular"}
            </span>
            <span class="pill ${conc.active ? "pill-done" : "pill-pending"}" style="font-size:10.5px;font-weight:700;padding:3px 10px;">
              ${conc.active ? "● Ativo" : "○ Inativo"}
            </span>
            <span class="pill pill-pending" style="font-size:10.5px;font-weight:700;padding:3px 10px;">
              ${totalDisciplines} Disciplina${totalDisciplines !== 1 ? "s" : ""}
            </span>
          </div>
        </div>

        <!-- Nome do Grupo ocupando toda a largura da linha -->
        <input class="detail-title-input" id="group-detail-name" value="${escHtml(conc.name)}"
          placeholder="Nome do grupo (ex: Bloco 1, Concurso Auditor, Tech, etc.)"
          onkeydown="if(event.key==='Enter') window.__saveGroupAllParams()">

        <!-- Tags do Grupo -->
        <div style="margin-top: 32px;">
          <div class="fs11 text-3 fw700 uppercase mb8" style="letter-spacing:0.08em;">🏷️ Tags do Grupo</div>
          <div class="tag-chips-container" id="group-tag-chips-box" onclick="document.getElementById('group-param-tags-input')?.focus()">
            ${(conc.tags || [])
              .map(
                (t, ti) => `
              <span class="tag-chip tag-chip-subject">
                🏷️ ${escHtml(t)}
                <span class="tag-chip-remove" onclick="event.stopPropagation(); window.__removeGroupTag(${ti})" title="Remover tag">✕</span>
              </span>
            `,
              )
              .join("")}
            <input class="tag-chip-input" id="group-param-tags-input"
              placeholder="${(conc.tags || []).length === 0 ? "Adicionar tags ao grupo (ex: 2026, Auditor, Edital Publicado - Enter)" : "Adicionar tag..."}"
              onkeydown="window.__handleGroupTagInputKey(event)">
          </div>
        </div>

        <!-- Seletor de Modo de Estudo do Grupo -->
        <div style="margin-top: 36px;">
          <div class="fs11 text-3 fw700 uppercase" style="letter-spacing:0.08em;margin-bottom:16px;">⚙️ Modo de Estudo & Recomendação</div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(280px, 1fr));gap:16px;">
            <!-- Card Concurso -->
            <div id="mode-card-exam" onclick="window.__setGroupModeInDetail('exam')"
              class="group-mode-card ${selectedGroupMode === "exam" ? "is-exam-selected" : ""}">
              <div class="flex items-center justify-between mb8">
                <span class="fw700 fs13 group-mode-card-title" style="color:${selectedGroupMode === "exam" ? "var(--primary-text)" : "var(--text)"};">🎯 Modo Concurso / Vestibular</span>
                <input type="radio" name="group-detail-mode-radio" ${selectedGroupMode === "exam" ? "checked" : ""} style="accent-color:var(--primary);cursor:pointer;" onclick="event.stopPropagation(); window.__setGroupModeInDetail('exam')">
              </div>
              <p class="fs12 text-2 mb0 leading-relaxed">
                Priorização estratégica com base em pesos de edital, probabilidade de cobrança em prova e urgência FSRS. Recomendado para concursos públicos e vestibulares.
              </p>
            </div>

            <!-- Card Geral -->
            <div id="mode-card-general" onclick="window.__setGroupModeInDetail('general')"
              class="group-mode-card ${selectedGroupMode === "general" ? "is-general-selected" : ""}">
              <div class="flex items-center justify-between mb8">
                <span class="fw700 fs13 group-mode-card-title" style="color:${selectedGroupMode === "general" ? "var(--b1-text)" : "var(--text)"};">📚 Modo Geral / Livre</span>
                <input type="radio" name="group-detail-mode-radio" ${selectedGroupMode === "general" ? "checked" : ""} style="accent-color:var(--b1);cursor:pointer;" onclick="event.stopPropagation(); window.__setGroupModeInDetail('general')">
              </div>
              <p class="fs12 text-2 mb0 leading-relaxed">
                Recomendação focada 100% na biologia da memória FSRS (60% esquecimento + 40% dificuldade D₀). Ideal para faculdade, programação, certificações e idiomas.
              </p>
            </div>
          </div>
        </div>

        <!-- Botões de Ação no Bottom da Sessão -->
        <div class="detail-hero-actions-bottom">
          <button class="btn ${conc.active ? "btn-ghost" : "btn-success"}" onclick="window.__toggleGroupActiveInDetail()" style="padding:8px 20px;font-size:13px;font-weight:600;border-radius:var(--radius-pill);border:1px solid rgba(255,255,255,0.12);white-space:nowrap;">
            ${conc.active ? "Desativar Grupo" : "Ativar Grupo"}
          </button>
          <button class="btn btn-primary" onclick="window.__saveGroupAllParams()" style="padding:8px 24px;font-size:13px;font-weight:700;border-radius:var(--radius-pill);white-space:nowrap;">
            💾 Salvar Alterações
          </button>
        </div>
      </div>

      <!-- Bento Metrics Executive Quadrant -->
      <div class="detail-bento-grid">
        <!-- 1. Progresso Geral no Edital -->
        <div class="detail-bento-card">
          <div class="detail-bento-label">
            <span>Progresso Geral do Grupo</span>
            <span class="pill ${finishedPct === 100 ? "pill-done" : "pill-pending"}" style="font-size:11px;font-weight:700;">${finishedPct}%</span>
          </div>
          <div>
            <div class="detail-bento-value">${finishedSubjects} <span style="font-size:16px;color:var(--text-3);font-weight:500;">/ ${totalSubjects} assuntos</span></div>
            <div class="detail-bento-sub">${finishedSubjects === totalSubjects && totalSubjects > 0 ? "Todos os assuntos finalizados no edital" : `${totalSubjects - finishedSubjects} restantes para concluir`}</div>
          </div>
          <div class="progress-bar mt14" style="height:6px;background:rgba(255,255,255,0.06);border-radius:99px;overflow:hidden;">
            <div style="width:${finishedPct}%;height:100%;background:var(--primary);transition:width 0.3s var(--ease);"></div>
          </div>
        </div>

        <!-- 2. Retenção FSRS Média -->
        <div class="detail-bento-card">
          <div class="detail-bento-label">
            <span>Retenção Média FSRS</span>
            ${avgRetention != null ? '<span class="dot-pulse"></span>' : ""}
          </div>
          <div>
            <div class="detail-bento-value" style="color:${avgRetention != null ? (avgRetention >= 85 ? "var(--green-text)" : "var(--amber-text)") : "var(--text-3)"};">
              ${avgRetention != null ? `${avgRetention}%` : "—"}
            </div>
            <div class="detail-bento-sub">${avgRetention != null ? (avgRetention >= 85 ? "Memória sólida em todo o grupo" : "Revisões pendentes para consolidação") : "Sem sessões ativas suficientes"}</div>
          </div>
          <div class="progress-bar mt14" style="height:6px;background:rgba(255,255,255,0.06);border-radius:99px;overflow:hidden;">
            <div style="width:${avgRetention || 0}%;height:100%;background:${avgRetention && avgRetention >= 85 ? "var(--green)" : "var(--amber)"};transition:width 0.3s var(--ease);"></div>
          </div>
        </div>

        <!-- 3. Desempenho em Questões -->
        <div class="detail-bento-card">
          <div class="detail-bento-label">
            <span>Questões do Grupo</span>
            <span class="fs11 text-3 fw700 font-mono">${totalQuestions} Qs</span>
          </div>
          <div>
            <div class="detail-bento-value" style="color:${accuracyRate != null ? (accuracyRate >= 80 ? "var(--green-text)" : "var(--amber-text)") : "var(--text-3)"};">
              ${accuracyRate != null ? `${accuracyRate}%` : "—"}
            </div>
            <div class="detail-bento-sub">${correctQuestions} acertos de ${totalQuestions} resolvidas</div>
          </div>
          <div class="progress-bar mt14" style="height:6px;background:rgba(255,255,255,0.06);border-radius:99px;overflow:hidden;">
            <div style="width:${accuracyRate || 0}%;height:100%;background:${accuracyRate && accuracyRate >= 80 ? "var(--green)" : "var(--amber)"};transition:width 0.3s var(--ease);"></div>
          </div>
        </div>

        <!-- 4. Estrutura Acadêmica -->
        <div class="detail-bento-card">
          <div class="detail-bento-label">
            <span>Composição do Grupo</span>
            <span class="pill pill-b1" style="font-size:10px;font-weight:700;">Estrutura</span>
          </div>
          <div>
            <div class="detail-bento-value" style="font-size:22px;">
              ${totalDisciplines} <span style="font-size:14px;color:var(--text-2);font-weight:500;">matérias</span>
            </div>
            <div class="detail-bento-sub">${rootSubjects.length} assuntos principais · ${subtopics.length} subtópicos</div>
          </div>
          <div class="progress-bar mt14" style="height:6px;background:rgba(255,255,255,0.06);border-radius:99px;overflow:hidden;">
            <div style="width:100%;height:100%;background:var(--b1);transition:width 0.3s var(--ease);"></div>
          </div>
        </div>
      </div>

      <!-- Seção com Tabela de Disciplinas Vinculadas -->
      <div class="detail-section-card">
        <div class="flex items-center justify-between mb16 flex-wrap gap12">
          <div>
            <div class="detail-section-title">📖 Disciplinas Cadastradas neste Grupo</div>
            <p class="detail-section-sub mb0">Gerencie matérias vinculadas, visualize pesos e acesse rapidamente o painel de cada disciplina.</p>
          </div>
          <button class="btn btn-primary" onclick="window.__addDisciplineFromGroupDetail()" style="border-radius:var(--radius-pill);padding:7px 16px;font-weight:700;font-size:12.5px;box-shadow:0 4px 14px rgba(212,148,60,0.3);">
            + Nova Disciplina
          </button>
        </div>

        <div style="overflow-x:auto;border:1px solid rgba(255,255,255,0.08);border-radius:var(--radius-xl);background:rgba(18,18,24,0.4);">
          <table class="table" style="width:100%;font-size:12.5px;border-collapse:collapse;min-width:680px;">
            <thead>
              <tr style="background:rgba(255,255,255,0.03);border-bottom:1px solid var(--border);text-align:left;color:var(--text-3);font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;">
                <th style="padding:10px 14px;width:40px;">#</th>
                <th style="padding:10px 14px;">Nome da Disciplina</th>
                <th style="padding:10px 14px;width:120px;">Peso / Relevância</th>
                <th style="padding:10px 14px;width:200px;">Progresso de Assuntos</th>
                <th style="padding:10px 14px;text-align:right;width:120px;">Ações</th>
              </tr>
            </thead>
            <tbody>
              ${disciplinesRowsHTML || `
                <tr>
                  <td colspan="5" class="text-center text-3 p32 fs13">
                    Nenhuma disciplina cadastrada ainda neste grupo.
                  </td>
                </tr>
              `}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  registerGroupDetailHandlers();
}

function registerGroupDetailHandlers() {
  window.__setGroupModeInDetail = (mode) => {
    selectedGroupMode = mode;
    const cardExam = document.getElementById("mode-card-exam");
    const cardGen = document.getElementById("mode-card-general");
    const radioExam = cardExam?.querySelector("input");
    const radioGen = cardGen?.querySelector("input");
    const badge = document.getElementById("group-mode-badge");

    if (mode === "exam") {
      if (cardExam) {
        cardExam.className = "group-mode-card is-exam-selected";
        const titleSpan = cardExam.querySelector(".group-mode-card-title");
        if (titleSpan) titleSpan.style.color = "var(--primary-text)";
      }
      if (cardGen) {
        cardGen.className = "group-mode-card";
        const titleSpan = cardGen.querySelector(".group-mode-card-title");
        if (titleSpan) titleSpan.style.color = "var(--text)";
      }
      if (radioExam) radioExam.checked = true;
      if (radioGen) radioGen.checked = false;
      if (badge) {
        badge.className = "pill pill-primary";
        badge.textContent = "🎯 Modo Concurso / Vestibular";
      }
    } else {
      if (cardGen) {
        cardGen.className = "group-mode-card is-general-selected";
        const titleSpan = cardGen.querySelector(".group-mode-card-title");
        if (titleSpan) titleSpan.style.color = "var(--b1-text)";
      }
      if (cardExam) {
        cardExam.className = "group-mode-card";
        const titleSpan = cardExam.querySelector(".group-mode-card-title");
        if (titleSpan) titleSpan.style.color = "var(--text)";
      }
      if (radioGen) radioGen.checked = true;
      if (radioExam) radioExam.checked = false;
      if (badge) {
        badge.className = "pill pill-b1";
        badge.textContent = "📚 Modo Geral / Livre";
      }
    }
  };

  window.__handleGroupTagInputKey = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const val = e.target.value.trim();
      if (!val) return;
      const conc = getConcursoById(currentContext.concId);
      if (!conc) return;
      if (!conc.tags) conc.tags = [];
      if (!conc.tags.includes(val)) {
        conc.tags.push(val);
        setGroupTags(currentContext.concId, conc.tags);
        renderGroupDetail(currentContext.concId);
        toast(`Tag "${val}" adicionada ao grupo!`);
      } else {
        toast("Esta tag já foi adicionada", "error");
      }
    }
  };

  window.__removeGroupTag = (index) => {
    const conc = getConcursoById(currentContext.concId);
    if (!conc || !conc.tags) return;
    conc.tags.splice(index, 1);
    setGroupTags(currentContext.concId, conc.tags);
    renderGroupDetail(currentContext.concId);
    toast("Tag removida do grupo");
  };

  window.__toggleGroupActiveInDetail = () => {
    const conc = getConcursoById(currentContext.concId);
    if (!conc) return;
    conc.active = !conc.active;
    conc.status = conc.active ? "active" : "inactive";
    persist();
    renderSidebar();
    renderGroupDetail(currentContext.concId);
    toast(conc.active ? `"${conc.name}" ativado!` : `"${conc.name}" desativado!`);
  };

  window.__saveGroupAllParams = () => {
    const conc = getConcursoById(currentContext.concId);
    if (!conc) return;

    const nameInput = document.getElementById("group-detail-name");
    if (nameInput) {
      const newName = nameInput.value.trim();
      if (newName) conc.name = newName;
    }

    conc.mode = selectedGroupMode || "exam";
    conc.tipo = selectedGroupMode === "general" ? "geral" : "concurso";

    persist();
    renderSidebar();
    renderGroupDetail(currentContext.concId);
    toast(`Grupo "${conc.name}" salvo com sucesso!`);
  };

  window.__addDisciplineFromGroupDetail = () => {
    if (window.__discAddDiscipline && currentContext.concId) {
      window.__discAddDiscipline(currentContext.concId);
    }
  };

  window.__goBackFromGroup = () => {
    if (window.__goBack) {
      window.__goBack("disciplinas");
    } else if (window.__nav) {
      window.__nav("disciplinas");
    }
  };
}
