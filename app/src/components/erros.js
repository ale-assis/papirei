/* ═══════════════════════════════════════════════
   PAPIREI — Caderno de Erros
   ═══════════════════════════════════════════════ */

import { S, getAllDisciplines, persist } from "../state.js";
import { openModal, closeModal, toast, confirmDialog } from "./modal.js";

export function renderErros() {
  const container = document.getElementById("page-erros");
  if (!container) return;

  const erros = S.erros || [];
  const allDiscs = getAllDisciplines();

  // Get unique disciplines from errors + all configured disciplines
  const discNames = [
    ...new Set([...allDiscs.map((d) => d.name), ...erros.map((e) => e.disc)]),
  ].sort();

  // Current filter value
  const currentFilter = window.__erroFilter || "";

  const filterOptions = discNames
    .map(
      (n) =>
        `<option value="${n}" ${n === currentFilter ? "selected" : ""}>${n}</option>`,
    )
    .join("");

  const filtered = currentFilter
    ? erros.filter((e) => e.disc === currentFilter)
    : erros;

  let listHTML;
  if (!filtered.length) {
    listHTML = `<div class="empty-state">
      <div class="empty-icon">📝</div>
      <div class="empty-text">Nenhum erro registrado${currentFilter ? " para esta disciplina" : ""}.</div>
    </div>`;
  } else {
    listHTML = [...filtered]
      .reverse()
      .map((e, i) => {
        const origIdx = erros.indexOf(e);
        // Determine which concurso the discipline belongs to
        const discInfo = allDiscs.find((d) => d.name === e.disc);
        const concursoName = discInfo ? discInfo.concursoName : "?";
        // Use a generic color based on position
        const blockCls = "b1";

        return `<div class="errata-item">
        <div class="errata-tag"><span class="pill pill-${blockCls}">${escHtml(concursoName)}</span></div>
        <div class="errata-body">
          <div class="errata-title">${escHtml(e.titulo)}</div>
          <div class="errata-disc">${escHtml(e.disc)}${e.assunto ? " · " + escHtml(e.assunto) : ""} ${e.date ? "· " + e.date : ""}</div>
          ${e.obs ? `<div class="errata-disc" style="margin-top:4px;font-style:italic;color:var(--text-2);">${escHtml(e.obs)}</div>` : ""}
        </div>
        <button class="errata-delete" onclick="window.__deleteErro(${origIdx})" title="Remover">✕</button>
      </div>`;
      })
      .join("");
  }

  container.innerHTML = `
    <div class="animate-float-in">
    <div class="page-header">
      <div class="page-title">Caderno de erros</div>
      <div class="page-sub">Registre erros de questões para revisão pelo FSRS</div>
    </div>
    <div class="flex gap8 mb16 flex-wrap">
      <button class="btn btn-primary" onclick="window.__openErroModal()">+ Adicionar erro</button>
      <select id="erro-filter" class="form-input" style="width:auto;margin-bottom:0;" onchange="window.__filterErros(this.value)">
        <option value="">Todas as disciplinas</option>
        ${filterOptions}
      </select>
      ${erros.length > 0 ? `<span class="pill pill-pending ml-auto" style="align-self:center;">${filtered.length} erro${filtered.length !== 1 ? "s" : ""}</span>` : ""}
    </div>
    <div class="card">${listHTML}</div>
    </div>
  `;

  window.__filterErros = (val) => {
    window.__erroFilter = val;
    renderErros();
  };

  window.__openErroModal = () => {
    const opts = allDiscs
      .map(
        (d) =>
          `<option value="${escHtml(d.name)}">${escHtml(d.name)} (${escHtml(d.concursoName)})</option>`,
      )
      .join("");

    openModal(`
      <div class="modal-title">Adicionar ao caderno de erros</div>
      <div class="modal-sub">Registre o erro para revisão futura via FSRS</div>
      <div class="form-group">
        <label class="form-label">Disciplina</label>
        <select class="form-input" id="e-disc">
          ${opts || '<option value="">Nenhuma disciplina configurada</option>'}
        </select>
      </div>
      <div class="form-group">
        <label class="form-label">Assunto</label>
        <input class="form-input" id="e-assunto" placeholder="ex: Princípio da legalidade">
      </div>
      <div class="form-group">
        <label class="form-label">Descrição do erro</label>
        <input class="form-input" id="e-titulo" placeholder="ex: Confundi competência legislativa privativa e exclusiva">
      </div>
      <div class="form-group">
        <label class="form-label">Observação (opcional)</label>
        <input class="form-input" id="e-obs" placeholder="ex: Ver art. 22 vs art. 21 CF">
      </div>
      <div class="modal-actions">
        <button class="btn" data-modal-close onclick="window.__closeModal()">Cancelar</button>
        <button class="btn btn-primary" onclick="window.__saveErro()">Salvar</button>
      </div>
    `);
  };

  window.__saveErro = () => {
    const disc = document.getElementById("e-disc")?.value;
    const assunto = document.getElementById("e-assunto")?.value;
    const titulo = document.getElementById("e-titulo")?.value;
    const obs = document.getElementById("e-obs")?.value;
    if (!titulo) return toast("Informe a descrição do erro.", "error");
    const date = new Date().toLocaleDateString("pt-BR");
    S.erros.push({ disc, assunto, titulo, obs, date });
    persist();
    closeModal();
    renderErros();
    toast("Erro adicionado ao caderno!");
  };

  window.__deleteErro = async (idx) => {
    const ok = await confirmDialog(
      "Remover erro?",
      "Esta ação não pode ser desfeita.",
    );
    if (!ok) return;
    S.erros.splice(idx, 1);
    persist();
    renderErros();
  };
}

function escHtml(str) {
  if (!str) return "";
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
