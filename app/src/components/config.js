/* ═══════════════════════════════════════════════
   PAPIREI — Configurações
   ═══════════════════════════════════════════════ */

import { S, persist, resetState, replaceState, genId, getBlockColor, exportData, importData } from '../state.js';
import { renderSidebar } from './sidebar.js';
import { openModal, closeModal, toast, confirmDialog } from './modal.js';
import { navigate } from '../router.js';

// Emit event for main.js to re-init pages (avoids circular import)
function emitBlocksChanged() {
  window.dispatchEvent(new CustomEvent('papirei:blocks-changed'));
}

export function renderConfig() {
  const container = document.getElementById('page-config');
  if (!container) return;

  const modeMap = { '2por1': '2 disc./dia', '1por1': '1 disc./dia', 'continuo': 'Contínuo' };

  // Build blocks management UI
  let blocksHTML = '';
  S.blocks.forEach((block, bi) => {
    const cls = getBlockColor(bi);
    const discRows = block.disciplines.map((d, di) => `
      <div class="disc-row" style="padding:10px 16px;">
        <div class="disc-badge ${cls}">D${di + 1}</div>
        <div style="flex:1">
          <input class="assunto-input" value="${d.name}" 
            onchange="window.__renameDisc(${bi},${di},this.value)"
            placeholder="Nome da disciplina" style="font-weight:500;">
        </div>
        <button class="btn btn-xs btn-ghost" onclick="window.__moveDisc(${bi},${di},-1)" title="Mover para cima" ${di === 0 ? 'disabled style="opacity:0.3"' : ''}>↑</button>
        <button class="btn btn-xs btn-ghost" onclick="window.__moveDisc(${bi},${di},1)" title="Mover para baixo" ${di === block.disciplines.length - 1 ? 'disabled style="opacity:0.3"' : ''}>↓</button>
        <button class="errata-delete" onclick="window.__removeDisc(${bi},${di})" title="Remover disciplina">✕</button>
      </div>
    `).join('');

    blocksHTML += `
      <div class="card mb16">
        <div class="card-header" style="background:var(--${cls}-bg);color:var(--${cls}-text);border-bottom-color:var(--${cls}-border);">
          <span>◆</span>
          <input class="assunto-input" value="${block.name}" 
            onchange="window.__renameBlock(${bi},this.value)"
            style="background:transparent;border:none;color:inherit;font-weight:600;font-size:13px;padding:0;flex:1;">
          <button class="errata-delete" onclick="window.__removeBlock(${bi})" title="Remover bloco" style="color:inherit;">✕</button>
        </div>
        ${discRows}
        ${block.disciplines.length < 6 ? `
          <div class="card-body" style="border-top:1px solid var(--border);padding:12px 16px;">
            <button class="btn btn-sm" onclick="window.__addDisc(${bi})">+ Adicionar disciplina</button>
          </div>
        ` : `
          <div style="padding:8px 16px;font-size:11px;color:var(--text-3);text-align:center;border-top:1px solid var(--border);">
            Máximo de 6 disciplinas por bloco
          </div>
        `}
      </div>
    `;
  });

  // Add block button
  const canAddBlock = S.blocks.length < 4;

  container.innerHTML = `
    <div class="page-header">
      <div class="page-title">Configurações</div>
      <div class="page-sub">Gerencie blocos, disciplinas e preferências</div>
    </div>

    <div class="stack">
      <!-- Blocos e Disciplinas -->
      <div>
        <h3 style="font-size:15px;font-weight:600;margin-bottom:12px;color:var(--text);">Blocos e disciplinas</h3>
        <p class="fs12 text-2 mb16">Organize suas disciplinas em blocos de até 6. Você pode ter de 1 a 4 blocos.</p>
        ${blocksHTML}
        ${canAddBlock ? `
          <button class="btn" onclick="window.__addBlock()" style="width:100%;">
            + Adicionar bloco ${S.blocks.length + 1}
          </button>
        ` : `
          <div style="text-align:center;font-size:12px;color:var(--text-3);padding:8px;">
            Máximo de 4 blocos atingido
          </div>
        `}
      </div>

      <div class="sep"></div>

      <!-- Modo de estudo -->
      <div class="card">
        <div class="card-header">Modo de estudo padrão</div>
        <div class="card-body">
          <div class="toggle-wrap mb12">
            <button class="toggle-opt ${S.weekMode === '2por1' ? 'active' : ''}" onclick="window.__setCfgMode('2por1')">2 disc./dia</button>
            <button class="toggle-opt ${S.weekMode === '1por1' ? 'active' : ''}" onclick="window.__setCfgMode('1por1')">1 disc./dia</button>
            <button class="toggle-opt ${S.weekMode === 'continuo' ? 'active' : ''}" onclick="window.__setCfgMode('continuo')">Contínuo</button>
          </div>
          <p class="fs12 text-2">Este modo será usado como padrão na aba "Semana atual".</p>
        </div>
      </div>

      <!-- Bloco ativo -->
      <div class="card">
        <div class="card-header">Bloco ativo</div>
        <div class="card-body">
          <div class="toggle-wrap mb12">
            ${S.blocks.map((b, i) => `
              <button class="toggle-opt ${S.activeBlock === i ? 'active' : ''}" onclick="window.__setActiveBlock(${i})">${b.name}</button>
            `).join('') || '<span class="fs12 text-3">Nenhum bloco criado</span>'}
          </div>
          <p class="fs12 text-2">Define qual bloco está sendo estudado no momento.</p>
        </div>
      </div>

      <!-- Tempo por disciplina -->
      <div class="card">
        <div class="card-header">Tempo por disciplina</div>
        <div class="card-body">
          <div class="form-row mb12">
            <div class="form-group">
              <label class="form-label">Teoria (minutos)</label>
              <input class="form-input" type="number" id="cfg-teoria" min="15" max="180" value="${S.cfgTeoria}" 
                onchange="window.__saveCfgTime()" style="width:100%;">
            </div>
            <div class="form-group">
              <label class="form-label">Questões (minutos)</label>
              <input class="form-input" type="number" id="cfg-questoes" min="15" max="180" value="${S.cfgQuestoes}" 
                onchange="window.__saveCfgTime()" style="width:100%;">
            </div>
          </div>
          <p class="fs12 text-2">Tempo máximo por sessão de teoria ou questões por disciplina.</p>
        </div>
      </div>

      <!-- Dados -->
      <div class="card">
        <div class="card-header">Dados</div>
        <div class="card-body">
          <div class="flex gap8 flex-wrap mb12">
            <button class="btn" onclick="window.__exportData()">⬇ Exportar JSON</button>
            <button class="btn" onclick="document.getElementById('import-file').click()">⬆ Importar JSON</button>
            <input type="file" id="import-file" accept=".json" style="display:none" onchange="window.__importData(this.files[0])">
          </div>
          <p class="fs12 text-2 mb16">Exporte seus dados para backup ou importe de outro dispositivo.</p>
        </div>
      </div>

      <!-- Zona de perigo -->
      <div class="card">
        <div class="card-header" style="color:var(--red-text);">⚠ Zona de perigo</div>
        <div class="card-body">
          <p class="fs12 text-2 mb12">Apaga todos os dados salvos e reinicia o Papirei do zero.</p>
          <button class="btn btn-danger" onclick="window.__resetAll()">Resetar todos os dados</button>
        </div>
      </div>
    </div>
  `;

  // ── Block/Discipline management handlers ──
  window.__addBlock = () => {
    if (S.blocks.length >= 4) return;
    S.blocks.push({
      id: genId(),
      name: `Bloco ${S.blocks.length + 1}`,
      cycle: 1,
      disciplines: [],
    });
    if (S.blocks.length === 1) S.activeBlock = 0;
    persist();
    renderConfig();
    renderSidebar();
    emitBlocksChanged();
    toast(`Bloco ${S.blocks.length} criado!`);
  };

  window.__removeBlock = async (bi) => {
    const block = S.blocks[bi];
    const ok = await confirmDialog(
      `Remover "${block.name}"?`,
      'Todas as disciplinas e dados deste bloco serão perdidos.'
    );
    if (!ok) return;
    S.blocks.splice(bi, 1);
    if (S.activeBlock >= S.blocks.length) S.activeBlock = Math.max(0, S.blocks.length - 1);
    persist();
    renderConfig();
    renderSidebar();
    emitBlocksChanged();
  };

  window.__renameBlock = (bi, name) => {
    S.blocks[bi].name = name;
    persist();
    renderSidebar();
  };

  window.__addDisc = (bi) => {
    const block = S.blocks[bi];
    if (block.disciplines.length >= 6) return;
    block.disciplines.push({
      id: genId(),
      name: `Disciplina ${block.disciplines.length + 1}`,
      subjects: [],
      cycleDone: [],
    });
    persist();
    renderConfig();
    renderSidebar();
  };

  window.__removeDisc = async (bi, di) => {
    const disc = S.blocks[bi].disciplines[di];
    const ok = await confirmDialog(
      `Remover "${disc.name}"?`,
      'Os dados desta disciplina serão perdidos.'
    );
    if (!ok) return;
    S.blocks[bi].disciplines.splice(di, 1);
    persist();
    renderConfig();
    renderSidebar();
  };

  window.__renameDisc = (bi, di, name) => {
    S.blocks[bi].disciplines[di].name = name;
    persist();
    renderSidebar();
  };

  window.__moveDisc = (bi, di, direction) => {
    const arr = S.blocks[bi].disciplines;
    const newIdx = di + direction;
    if (newIdx < 0 || newIdx >= arr.length) return;
    [arr[di], arr[newIdx]] = [arr[newIdx], arr[di]];
    persist();
    renderConfig();
  };

  // ── Settings handlers ──
  window.__setCfgMode = (mode) => {
    S.weekMode = mode;
    persist();
    renderConfig();
  };

  window.__setActiveBlock = (idx) => {
    S.activeBlock = idx;
    persist();
    renderConfig();
    renderSidebar();
  };

  window.__saveCfgTime = () => {
    S.cfgTeoria = parseInt(document.getElementById('cfg-teoria')?.value) || 90;
    S.cfgQuestoes = parseInt(document.getElementById('cfg-questoes')?.value) || 90;
    persist();
  };

  // ── Data handlers ──
  window.__exportData = () => {
    exportData();
    toast('Dados exportados com sucesso!');
  };

  window.__importData = async (file) => {
    if (!file) return;
    try {
      await importData(file);
      toast('Dados importados com sucesso!');
      renderSidebar();
      emitBlocksChanged();
      navigate('config');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  window.__resetAll = async () => {
    const ok = await confirmDialog(
      'Resetar todos os dados?',
      'Todos os blocos, disciplinas, sessões e erros serão apagados permanentemente. Esta ação não pode ser desfeita.'
    );
    if (!ok) return;
    const fresh = resetState();
    replaceState(fresh);
    renderSidebar();
    emitBlocksChanged();
    navigate('dashboard');
    toast('Todos os dados foram resetados.');
  };
}
