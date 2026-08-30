/* ═══════════════════════════════════════════════
   PAPIREI — Semana Atual
   ═══════════════════════════════════════════════ */

import {
  S,
  getBlockColor,
  getActiveDiscIndex,
  getBlockDisciplineCount,
  getHotIndicesFromMode,
  resolveBlockDisciplines,
  persist,
} from "../state.js";
import { toast } from "./modal.js";

export function renderSemana() {
  const container = document.getElementById("page-semana");
  if (!container) return;

  const mode = S.weekMode;
  const days = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
  const today = new Date();
  const dow = today.getDay();
  const mondayOffset = dow === 0 ? -6 : 1 - dow;
  const monday = new Date(today);
  monday.setDate(today.getDate() + mondayOffset);

  function dateStr(d) {
    return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  }

  const block = S.blocks[S.activeBlock];
  if (!block || getBlockDisciplineCount(block) === 0) {
    container.innerHTML = `
      <div class="page-header">
        <div class="page-title">Semana atual</div>
        <div class="page-sub">Configure blocos e disciplinas para ver a semana</div>
      </div>
      <div class="card">
        <div class="empty-state">
          <div class="empty-icon">📅</div>
          <div class="empty-text">Nenhum bloco ou disciplina configurado.</div>
          <button class="btn btn-primary" onclick="window.__nav('disciplinas')">📚 Configurar agora</button>
        </div>
      </div>
    `;
    return;
  }

  const resolved = resolveBlockDisciplines(block);
  const cycle = block.cycle;
  const cls = getBlockColor(S.activeBlock);

  function getDiscName(idx) {
    if (idx < 0 || idx >= resolved.length) return null;
    return resolved[idx].name.length > 24
      ? resolved[idx].name.slice(0, 22) + "…"
      : resolved[idx].name;
  }

  const activeIdx = getActiveDiscIndex(block);

  // Build schedule based on mode
  let schedule;
  if (mode === "2por1") {
    const d0 = activeIdx;
    const d1 = d0 + 1 < resolved.length ? d0 + 1 : -1;
    schedule = days.map((day, i) => {
      if (i === 6)
        return {
          day,
          slots: [
            { type: "redacao", disc: "Redação", assunto: "Teoria + prática" },
          ],
        };
      const slots = [];
      if (d0 >= 0 && d0 < resolved.length)
        slots.push({
          type: cls,
          disc: getDiscName(d0),
          assunto: `Teoria + questões (assunto ${cycle})`,
        });
      if (d1 >= 0 && d1 < resolved.length)
        slots.push({
          type: cls,
          disc: getDiscName(d1),
          assunto: `Teoria + questões (assunto ${cycle})`,
        });
      return { day, slots: slots.length ? slots : [{ type: "empty" }] };
    });
  } else if (mode === "1por1") {
    const d0 = activeIdx;
    schedule = days.map((day, i) => {
      if (i === 6)
        return {
          day,
          slots: [
            { type: "redacao", disc: "Redação", assunto: "Teoria + prática" },
          ],
        };
      const dIdx = i % 2 === 0 ? d0 : d0 + 1 < resolved.length ? d0 + 1 : d0;
      const slots = [];
      if (dIdx >= 0 && dIdx < resolved.length)
        slots.push({
          type: cls,
          disc: getDiscName(dIdx),
          assunto: `Teoria + questões (assunto ${cycle})`,
        });
      return { day, slots: slots.length ? slots : [{ type: "empty" }] };
    });
  } else if (mode === "personalizado") {
    const microblock =
      S.customMicroblock && S.customMicroblock.length > 0
        ? S.customMicroblock.filter((i) => i >= 0 && i < resolved.length)
        : [];
    schedule = days.map((day, i) => {
      if (i === 6)
        return {
          day,
          slots: [
            { type: "redacao", disc: "Redação", assunto: "Teoria + prática" },
          ],
        };
      const slots = microblock.map((dIdx) => ({
        type: cls,
        disc: getDiscName(dIdx),
        assunto: `Teoria + questões (assunto ${cycle})`,
      }));
      return { day, slots: slots.length ? slots : [{ type: "empty" }] };
    });
  } else {
    // contínuo
    const d0 = activeIdx;
    schedule = days.map((day, i) => {
      if (i === 6)
        return {
          day,
          slots: [
            { type: "redacao", disc: "Redação", assunto: "Teoria + prática" },
          ],
        };
      const slots = [];
      if (d0 >= 0 && d0 < resolved.length)
        slots.push({
          type: cls,
          disc: getDiscName(d0),
          assunto: `Contínuo — até finalizar assunto ${cycle}`,
        });
      return { day, slots: slots.length ? slots : [{ type: "empty" }] };
    });
  }

  const cfgT = S.cfgTeoria || 90;
  const cfgQ = S.cfgQuestoes || 90;

  const toggleHTML = `
    <div class="toggle-wrap" id="week-mode-toggle">
      <button class="toggle-opt ${mode === "2por1" ? "active" : ""}" onclick="window.__setWeekMode('2por1')">2 disc./dia</button>
      <button class="toggle-opt ${mode === "1por1" ? "active" : ""}" onclick="window.__setWeekMode('1por1')">1 disc./dia</button>
      <button class="toggle-opt ${mode === "continuo" ? "active" : ""}" onclick="window.__setWeekMode('continuo')">Contínuo</button>
      <button class="toggle-opt ${mode === "personalizado" ? "active" : ""}" onclick="window.__setWeekMode('personalizado')">Personalizado</button>
    </div>
  `;

  // Microblock editor (only shown in 'personalizado' mode)
  let microblockHTML = "";
  if (mode === "personalizado") {
    const currentMicro = S.customMicroblock || [];
    const checkboxes = resolved
      .map((d, i) => {
        const checked = currentMicro.includes(i) ? "checked" : "";
        const name = d.name.length > 30 ? d.name.slice(0, 28) + "…" : d.name;
        return `
        <label class="micro-check-item" id="micro-check-${i}">
          <input type="checkbox" class="micro-checkbox" value="${i}" ${checked}
            onchange="window.__toggleMicroDisc(${i}, this.checked)">
          <span class="micro-badge ${cls}">D${i + 1}</span>
          <span class="micro-name">${name}</span>
        </label>`;
      })
      .join("");

    microblockHTML = `
      <div class="card mb16 microblock-editor">
        <div class="card-header">
          <span>🎯</span> Microbloco personalizado
        </div>
        <div class="card-body">
          <p class="fs12 text-2 mb12">Selecione as disciplinas que deseja estudar simultaneamente neste microbloco:</p>
          <div class="micro-check-list">
            ${checkboxes}
          </div>
          <div class="flex gap8 mt16">
            <button class="btn btn-primary" onclick="window.__applyMicroblock()">Definir microbloco</button>
            <button class="btn" onclick="window.__editMicroblock()">Editar microbloco</button>
          </div>
          ${
            currentMicro.length > 0
              ? `
            <div class="micro-current mt12">
              <span class="fs11 text-3">Ativo:</span>
              ${currentMicro
                .filter((i) => i >= 0 && i < resolved.length)
                .map(
                  (i) =>
                    `<span class="pill pill-active">${i + 1} - ${getDiscName(i)}</span>`,
                )
                .join(" ")}
            </div>
          `
              : ""
          }
        </div>
      </div>
    `;
  }

  const weekKey = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, "0")}-${String(monday.getDate()).padStart(2, "0")}`;

  const daysHTML = schedule
    .map((row, i) => {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      const isToday = d.toDateString() === today.toDateString();

      const slotsHTML = row.slots
        .map((slot, si) => {
          if (slot.type === "empty")
            return '<div class="slot-item empty">Sem sessão programada</div>';
          const sessionKey = weekKey + "_" + i + "_" + si;
          const checked = S.weekSessions[sessionKey];
          const checkType = slot.type === "redacao" ? cls : slot.type;
          return `<div class="slot-item ${slot.type}">
        <div class="slot-check ${checkType}${checked ? " checked" : ""}" onclick="window.__toggleSession('${sessionKey}')" title="Marcar como concluído">
          ${checked ? "✓" : ""}
        </div>
        <div style="flex:1">
          <div class="slot-disc">${slot.disc}</div>
          <div class="slot-assunto">${slot.assunto}</div>
        </div>
        <div class="slot-time">${slot.type === "redacao" ? "livre" : cfgT + "min T + " + cfgQ + "min Q"}</div>
      </div>`;
        })
        .join("");

      return `<div class="day-block${isToday ? " is-today" : ""}">
      <div class="day-header">
        <div class="day-name">${row.day}</div>
        <div class="day-date">${dateStr(d)}</div>
        ${isToday ? '<span class="pill pill-active ml-auto">hoje</span>' : ""}
        ${i === 6 ? '<span class="day-special redacao ml-auto">Redação fixa</span>' : ""}
      </div>
      <div class="day-slots">${slotsHTML}</div>
    </div>`;
    })
    .join("");

  container.innerHTML = `
    <div class="animate-float-in">
    <div class="page-header">
      <div class="page-title">Semana atual</div>
      <div class="page-sub">Marque as sessões concluídas e acompanhe o dia a dia</div>
    </div>
    ${toggleHTML}
    ${microblockHTML}
    <div id="week-grid">${daysHTML}</div>
    </div>
  `;

  // ── Global handlers ──

  window.__setWeekMode = (m) => {
    S.weekMode = m;
    // Auto-sync interleaving when changing mode
    syncInterleavingFromMode();
    persist();
    renderSemana();
  };

  window.__toggleSession = (key) => {
    S.weekSessions[key] = !S.weekSessions[key];
    persist();
    renderSemana();
  };

  // Microblock handlers
  window.__toggleMicroDisc = (idx, checked) => {
    if (!S.customMicroblock) S.customMicroblock = [];
    if (checked) {
      if (!S.customMicroblock.includes(idx)) {
        S.customMicroblock.push(idx);
        S.customMicroblock.sort((a, b) => a - b);
      }
    } else {
      S.customMicroblock = S.customMicroblock.filter((i) => i !== idx);
    }
    persist();
    // Don't re-render fully, just update checkbox state visually
  };

  window.__applyMicroblock = () => {
    if (!S.customMicroblock || S.customMicroblock.length === 0) {
      toast("Selecione ao menos uma disciplina");
      return;
    }
    // Sync to interleaving
    syncInterleavingFromMode();
    persist();
    renderSemana();
    toast(`Microbloco definido com ${S.customMicroblock.length} disciplina(s)`);
  };

  window.__editMicroblock = () => {
    // Just scroll up to the checkboxes — they're already visible in personalizado mode
    const editor = document.querySelector(".microblock-editor");
    if (editor) editor.scrollIntoView({ behavior: "smooth", block: "start" });
    toast('Selecione as disciplinas e clique em "Definir microbloco"');
  };
}

/**
 * Sync the interleaving hot indices from the current week mode.
 */
function syncInterleavingFromMode() {
  const hotIndices = getHotIndicesFromMode();
  S.interleaving.activeTheoryIndices = hotIndices;
}
