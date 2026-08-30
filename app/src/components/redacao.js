/* ═══════════════════════════════════════════════
   PAPIREI — Redação
   ═══════════════════════════════════════════════ */

import { S, persist, genId } from "../state.js";
import { openModal, closeModal, toast, confirmDialog } from "./modal.js";

export function renderRedacao() {
  const container = document.getElementById("page-redacao");
  if (!container) return;

  const sessions = S.redacaoSessions || [];
  const total = sessions.length;

  function getRelativeDate(dateStr) {
    if (!dateStr) return "—";
    const d = new Date(dateStr + "T12:00:00");
    const diff = Math.floor((new Date() - d) / (1000 * 60 * 60 * 24));
    if (diff === 0) return "hoje";
    if (diff === 1) return "ontem";
    if (diff < 7) return diff + "d atrás";
    return Math.floor(diff / 7) + "sem atrás";
  }

  function getNextSunday() {
    const d = new Date();
    const dow = d.getDay();
    if (dow === 0) return "hoje!";
    const diff = 7 - dow;
    const next = new Date(d);
    next.setDate(d.getDate() + diff);
    return next.toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
    });
  }

  const lastSession = total > 0 ? sessions[sessions.length - 1] : null;

  const statsHTML = `
    <div class="stat-card">
      <div class="stat-label">total</div>
      <div class="stat-value">${total}</div>
      <div class="stat-sub">sessões registradas</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">última sessão</div>
      <div class="stat-value">${lastSession ? getRelativeDate(lastSession.date) : "—"}</div>
      <div class="stat-sub">${lastSession ? lastSession.date : "nenhuma ainda"}</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">próxima sessão</div>
      <div class="stat-value">${getNextSunday()}</div>
      <div class="stat-sub">domingo</div>
    </div>
  `;

  let listHTML;
  if (!sessions.length) {
    listHTML =
      '<div class="empty-state"><div class="empty-icon">✍</div><div class="empty-text">Nenhuma sessão de redação registrada.</div></div>';
  } else {
    listHTML = [...sessions]
      .reverse()
      .map((s, i) => {
        const origIdx = sessions.length - 1 - i;
        const themeText = s.tema || s.theme || "(sem tema registrado)";
        const scoreText = s.nota ? "nota: " + s.nota : (s.score !== null && s.score !== undefined ? "nota: " + s.score : "sem nota");
        const hasScore = Boolean(s.nota || (s.score !== null && s.score !== undefined));
        return `<div class="disc-row">
        <span class="pill pill-red">Dom</span>
        <div style="flex:1">
          <div class="disc-name">${s.date}</div>
          <div class="disc-subject">${escHtml(themeText)}</div>
        </div>
        <span class="pill ${hasScore ? "pill-active" : "pill-pending"}">${escHtml(scoreText)}</span>
        <button class="errata-delete" onclick="window.__deleteRedacao(${origIdx})" title="Remover">✕</button>
      </div>`;
      })
      .join("");
  }

  container.innerHTML = `
    <div class="animate-float-in">
    <div class="page-header">
      <div class="page-title">Redação</div>
      <div class="page-sub">Registro semanal fixo — todo domingo</div>
    </div>
    <div class="grid3">${statsHTML}</div>
    <div class="card">
      <div class="card-header" style="background:var(--red-bg);color:var(--red-text);border-bottom-color:var(--red-border);">
        ✎ Sessões registradas
      </div>
      ${listHTML}
      <div class="card-body" style="border-top:1px solid var(--border);">
        <button class="btn btn-primary" onclick="window.__openRedacaoModal()">+ Registrar sessão</button>
      </div>
    </div>
    </div>
  `;

  window.__openRedacaoModal = () => {
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    openModal(`
      <div class="modal-title">Registrar sessão de redação</div>
      <div class="modal-sub">Domingo — sessão fixa de redação</div>
      <div class="form-group">
        <label class="form-label">Data</label>
        <input class="form-input" id="r-date" type="date" value="${today}">
      </div>
      <div class="form-group">
        <label class="form-label">Tema / proposta</label>
        <input class="form-input" id="r-tema" placeholder="ex: Desafios da educação inclusiva no Brasil">
      </div>
      <div class="form-group">
        <label class="form-label">Nota (opcional)</label>
        <input class="form-input" id="r-nota" placeholder="ex: 8.5" type="number" step="0.1" min="0" max="10" style="width:120px;">
      </div>
      <div class="modal-actions">
        <button class="btn" data-modal-close onclick="window.__closeModal()">Cancelar</button>
        <button class="btn btn-primary" onclick="window.__saveRedacao()">Salvar</button>
      </div>
    `);
  };

  window.__closeModal = closeModal;

  window.__saveRedacao = () => {
    const date = document.getElementById("r-date")?.value;
    const tema = document.getElementById("r-tema")?.value?.trim();
    const nota = document.getElementById("r-nota")?.value?.trim();
    if (!date) return;
    if (!S.redacaoSessions) S.redacaoSessions = [];
    S.redacaoSessions.push({
      id: genId(),
      date,
      tema: tema || "",
      theme: tema || "",
      nota: nota || "",
      score: nota ? parseFloat(nota) : null,
    });
    persist();
    closeModal();
    renderRedacao();
    toast("Sessão de redação registrada!");
  };

  window.__deleteRedacao = async (idx) => {
    const ok = await confirmDialog(
      "Remover sessão?",
      "Esta ação não pode ser desfeita.",
    );
    if (!ok) return;
    S.redacaoSessions.splice(idx, 1);
    persist();
    renderRedacao();
  };
}

function escHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

