/* ═══════════════════════════════════════════════
   CRONOS — Semana Atual
   ═══════════════════════════════════════════════ */

import { S, getBlockColor, getActiveDiscIndex, persist } from '../state.js';

export function renderSemana() {
  const container = document.getElementById('page-semana');
  if (!container) return;

  const mode = S.weekMode;
  const days = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
  const today = new Date();
  const dow = today.getDay();
  const mondayOffset = (dow === 0 ? -6 : 1 - dow);
  const monday = new Date(today);
  monday.setDate(today.getDate() + mondayOffset);

  function dateStr(d) { return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }); }

  const block = S.blocks[S.activeBlock];
  if (!block || block.disciplines.length === 0) {
    container.innerHTML = `
      <div class="page-header">
        <div class="page-title">Semana atual</div>
        <div class="page-sub">Configure blocos e disciplinas para ver a semana</div>
      </div>
      <div class="card">
        <div class="empty-state">
          <div class="empty-icon">📅</div>
          <div class="empty-text">Nenhum bloco ou disciplina configurado.</div>
          <button class="btn btn-primary" onclick="window.__nav('config')">Configurar agora</button>
        </div>
      </div>
    `;
    return;
  }

  const arr = block.disciplines;
  const cycle = block.cycle;
  const cls = getBlockColor(S.activeBlock);

  function getDiscName(idx) {
    if (idx < 0 || idx >= arr.length) return null;
    return arr[idx].name.length > 24 ? arr[idx].name.slice(0, 22) + '…' : arr[idx].name;
  }

  const activeIdx = getActiveDiscIndex(block);

  let schedule;
  if (mode === '2por1') {
    const d0 = activeIdx;
    const d1 = d0 + 1 < arr.length ? d0 + 1 : -1;
    schedule = days.map((day, i) => {
      if (i === 6) return { day, slots: [{ type: 'redacao', disc: 'Redação', assunto: 'Teoria + prática' }] };
      const slots = [];
      if (d0 >= 0 && d0 < arr.length) slots.push({ type: cls, disc: getDiscName(d0), assunto: `Teoria + questões (assunto ${cycle})` });
      if (d1 >= 0 && d1 < arr.length) slots.push({ type: cls, disc: getDiscName(d1), assunto: `Teoria + questões (assunto ${cycle})` });
      return { day, slots: slots.length ? slots : [{ type: 'empty' }] };
    });
  } else if (mode === '1por1') {
    const d0 = activeIdx;
    schedule = days.map((day, i) => {
      if (i === 6) return { day, slots: [{ type: 'redacao', disc: 'Redação', assunto: 'Teoria + prática' }] };
      const dIdx = i % 2 === 0 ? d0 : (d0 + 1 < arr.length ? d0 + 1 : d0);
      const slots = [];
      if (dIdx >= 0 && dIdx < arr.length) slots.push({ type: cls, disc: getDiscName(dIdx), assunto: `Teoria + questões (assunto ${cycle})` });
      return { day, slots: slots.length ? slots : [{ type: 'empty' }] };
    });
  } else {
    // contínuo
    const d0 = activeIdx;
    schedule = days.map((day, i) => {
      if (i === 6) return { day, slots: [{ type: 'redacao', disc: 'Redação', assunto: 'Teoria + prática' }] };
      const slots = [];
      if (d0 >= 0 && d0 < arr.length) slots.push({ type: cls, disc: getDiscName(d0), assunto: `Contínuo — até finalizar assunto ${cycle}` });
      return { day, slots: slots.length ? slots : [{ type: 'empty' }] };
    });
  }

  const cfgT = S.cfgTeoria || 90;
  const cfgQ = S.cfgQuestoes || 90;

  const toggleHTML = `
    <div class="toggle-wrap" id="week-mode-toggle">
      <button class="toggle-opt ${mode === '2por1' ? 'active' : ''}" onclick="window.__setWeekMode('2por1')">2 disc./dia</button>
      <button class="toggle-opt ${mode === '1por1' ? 'active' : ''}" onclick="window.__setWeekMode('1por1')">1 disc./dia</button>
      <button class="toggle-opt ${mode === 'continuo' ? 'active' : ''}" onclick="window.__setWeekMode('continuo')">Contínuo</button>
    </div>
  `;

  const weekKey = monday.toISOString().slice(0, 10);

  const daysHTML = schedule.map((row, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const isToday = d.toDateString() === today.toDateString();

    const slotsHTML = row.slots.map((slot, si) => {
      if (slot.type === 'empty') return '<div class="slot-item empty">Sem sessão programada</div>';
      const sessionKey = weekKey + '_' + i + '_' + si;
      const checked = S.weekSessions[sessionKey];
      const checkType = slot.type === 'redacao' ? cls : slot.type;
      return `<div class="slot-item ${slot.type}">
        <div class="slot-check ${checkType}${checked ? ' checked' : ''}" onclick="window.__toggleSession('${sessionKey}')" title="Marcar como concluído">
          ${checked ? '✓' : ''}
        </div>
        <div style="flex:1">
          <div class="slot-disc">${slot.disc}</div>
          <div class="slot-assunto">${slot.assunto}</div>
        </div>
        <div class="slot-time">${slot.type === 'redacao' ? 'livre' : cfgT + 'min T + ' + cfgQ + 'min Q'}</div>
      </div>`;
    }).join('');

    return `<div class="day-block${isToday ? ' is-today' : ''}">
      <div class="day-header">
        <div class="day-name">${row.day}</div>
        <div class="day-date">${dateStr(d)}</div>
        ${isToday ? '<span class="pill pill-active ml-auto">hoje</span>' : ''}
        ${i === 6 ? '<span class="day-special redacao ml-auto">Redação fixa</span>' : ''}
      </div>
      <div class="day-slots">${slotsHTML}</div>
    </div>`;
  }).join('');

  container.innerHTML = `
    <div class="page-header">
      <div class="page-title">Semana atual</div>
      <div class="page-sub">Marque as sessões concluídas e acompanhe o dia a dia</div>
    </div>
    ${toggleHTML}
    <div id="week-grid">${daysHTML}</div>
  `;

  // Global handlers
  window.__setWeekMode = (m) => {
    S.weekMode = m;
    persist();
    renderSemana();
  };

  window.__toggleSession = (key) => {
    S.weekSessions[key] = !S.weekSessions[key];
    persist();
    // Re-render the specific check instead of whole page
    renderSemana();
  };
}
