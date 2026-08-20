/* ═══════════════════════════════════════════════
   PAPIREI — State Management
   ═══════════════════════════════════════════════ */

const STORAGE_KEY = 'papirei_v1';
const OLD_STORAGE_KEY = 'cronos_v1';

// Backup integration (lazy-loaded to avoid circular imports)
let _notifyBackupChange = null;

export function setBackupNotifier(fn) {
  _notifyBackupChange = fn;
}

function createDefaultState() {
  return {
    activeBlock: 0,       // index into blocks[]
    weekMode: '2por1',    // '2por1' | '1por1' | 'continuo' | 'personalizado'
    cfgTeoria: 90,
    cfgQuestoes: 90,
    customMicroblock: [], // indices of disciplines selected in 'personalizado' mode

    blocks: [],

    rotation: {
      activeIndices: [0, 1],  // indices of active disciplines in current block
      pendingReplace: null,
      pendingReplaceDate: null,
    },

    interleaving: {
      activeTheoryIndices: [], // array of hot theory discipline indices
    },

    weekSessions: {},
    redacaoSessions: [],
    erros: [],

    customCycle: {
      disciplines: [],    // [{ id, name, days, source: 'block'|'custom', blockIndex?, discIndex?, color? }]
      log: {},            // { 'YYYY-MM-DD': { status: 'studied'|'skipped', disciplineId } }
      startDate: null,    // 'YYYY-MM-DD' — when the cycle effectively started
      active: false,      // whether the cycle is currently running
      includeSundays: true,  // whether Sundays count as study days
      autoRepeat: false,     // whether to auto-repeat when cycle ends
      startFromIndex: 0,     // index of the discipline the cycle starts from
      leiSeca: false,              // whether Lei Seca alternation mode is active
      leiSecaStartDate: null,      // 'YYYY-MM-DD' — date from which alternation starts
      leiSecaStartsWithStudy: true, // if true, leiSecaStartDate is a discipline day; if false, it's a lei seca day
      leiSecaSegments: [],         // Array of { startDate: 'YYYY-MM-DD', startsWithStudy: boolean }
    },

    backupSettings: {
      enabled: true,         // backup automático ativado
      lastBackupTime: null,  // ISO string do último backup
    },
  };
}

export function loadState() {
  let saved = localStorage.getItem(STORAGE_KEY);
  if (!saved) {
    // Tenta migrar dados do Cronos antigo se existirem
    saved = localStorage.getItem(OLD_STORAGE_KEY);
    if (saved) {
      localStorage.setItem(STORAGE_KEY, saved);
    }
  }
  if (!saved) return createDefaultState();
  try {
    const parsed = JSON.parse(saved);
    return Object.assign(createDefaultState(), parsed);
  } catch (e) {
    return createDefaultState();
  }
}

export function saveState(state) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function resetState() {
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(OLD_STORAGE_KEY);
  return createDefaultState();
}

// ── State singleton ──
export let S = loadState();

export function replaceState(newState) {
  Object.assign(S, newState);
  saveState(S);
}

export function persist() {
  saveState(S);
  // Notify backup system of change (debounced)
  if (_notifyBackupChange) _notifyBackupChange();
}

// ── Block helpers ──
export function getActiveBlock() {
  return S.blocks[S.activeBlock] || null;
}

export function getBlockColor(blockIndex) {
  const colors = ['b1', 'b2', 'b3', 'b4'];
  return colors[blockIndex % 4];
}

export function getBlockColorNum(blockNum) {
  // blockNum is 1-based for display
  return getBlockColor(blockNum - 1);
}

// ── Discipline helpers ──
export function getDiscState(block, discIndex) {
  const disc = block.disciplines[discIndex];
  if (!disc) return null;
  return disc;
}

export function getActiveDiscIndex(block) {
  // Returns the index of the first discipline that hasn't completed the current cycle's subject
  const cycle = block.cycle;
  for (let i = 0; i < block.disciplines.length; i++) {
    const d = block.disciplines[i];
    const done = d.cycleDone && d.cycleDone[cycle - 1];
    if (!done) return i;
  }
  return block.disciplines.length - 1;
}

export function getDiscCompletedCount(block) {
  const cycle = block.cycle;
  return block.disciplines.filter(d => d.cycleDone && d.cycleDone[cycle - 1]).length;
}

export function getAllDisciplines() {
  const all = [];
  S.blocks.forEach((block, bi) => {
    block.disciplines.forEach((disc, di) => {
      all.push({ ...disc, blockIndex: bi, blockName: block.name, discIndex: di });
    });
  });
  return all;
}

// ── Interleaving temperature helpers ──

/**
 * Get the hot indices based on the current week mode.
 * Returns an array of discipline indices that should be "hot".
 */
export function getHotIndicesFromMode() {
  const block = S.blocks[S.activeBlock];
  if (!block || block.disciplines.length === 0) return [];

  const N = block.disciplines.length;
  const activeIdx = getActiveDiscIndex(block);

  switch (S.weekMode) {
    case '1por1':
    case 'continuo':
      return [activeIdx];
    case '2por1': {
      const indices = [activeIdx];
      const next = activeIdx + 1;
      if (next < N) indices.push(next);
      return indices;
    }
    case 'personalizado':
      // Use customMicroblock, filtering out invalid indices
      if (S.customMicroblock && S.customMicroblock.length > 0) {
        return S.customMicroblock.filter(i => i >= 0 && i < N);
      }
      return [activeIdx];
    default:
      return [activeIdx];
  }
}

/**
 * Compute the temperature Kanban for a given block.
 * Supports multiple hot disciplines.
 * Returns { hot: [...], warm: [...], cold: [...] }
 * Each entry is { index, name, label } where index is the discipline index in the block.
 */
export function computeTemperatureKanban(blockIndex) {
  const block = S.blocks[blockIndex];
  if (!block || block.disciplines.length === 0) {
    return { hot: [], warm: [], cold: [] };
  }

  const N = block.disciplines.length;

  // Get hot indices: use manual override if set, otherwise auto-detect from mode
  let hotIndices = S.interleaving.activeTheoryIndices;
  if (!hotIndices || hotIndices.length === 0) {
    return { hot: [], warm: [], cold: [] };
  }

  // Filter valid indices and sort
  hotIndices = hotIndices.filter(i => i >= 0 && i < N);
  if (hotIndices.length === 0) {
    return { hot: [], warm: [], cold: [] };
  }
  hotIndices.sort((a, b) => a - b);

  const hot = [];
  const warm = [];
  const cold = [];
  const hotSet = new Set(hotIndices);

  // Hot: all active theory disciplines
  hotIndices.forEach((idx, i) => {
    hot.push({
      index: idx,
      name: block.disciplines[idx].name,
      label: hotIndices.length === 1 ? 'disciplina atual' : `disciplina ativa ${i + 1}`,
    });
  });

  if (hotIndices.length >= N) {
    return { hot, warm, cold };
  }

  // Warm: next after the last hot (top) + previous before the first hot (bottom)
  const firstHot = hotIndices[0];
  const lastHot = hotIndices[hotIndices.length - 1];
  const nextIdx = (lastHot + 1) % N;
  const prevIdx = (firstHot - 1 + N) % N;

  // Only add warm if not already hot
  if (!hotSet.has(nextIdx)) {
    warm.push({
      index: nextIdx,
      name: block.disciplines[nextIdx].name,
      label: 'próxima disciplina a ser estudada',
    });
  }

  if (!hotSet.has(prevIdx) && prevIdx !== nextIdx) {
    warm.push({
      index: prevIdx,
      name: block.disciplines[prevIdx].name,
      label: 'última disciplina estudada',
    });
  }

  // Cold: all remaining, reverse theory order (highest index first)
  const occupiedSet = new Set([...hotSet]);
  warm.forEach(w => occupiedSet.add(w.index));

  const riskLabels = [
    'maior risco de esquecimento',
    'risco médio de esquecimento',
    'risco moderado a leve de esquecimento',
  ];

  for (let i = N - 1; i >= 0; i--) {
    if (!occupiedSet.has(i)) {
      cold.push({
        index: i,
        name: block.disciplines[i].name,
        label: riskLabels[cold.length] || `prioridade ${cold.length + 1} de revisão`,
      });
    }
  }

  return { hot, warm, cold };
}

/**
 * Returns the review priority list (cold disciplines only, ordered by urgency).
 */
export function computeReviewPriority(blockIndex) {
  const { cold } = computeTemperatureKanban(blockIndex);
  return cold;
}

// ── ID generation ──
export function genId() {
  return Date.now().toString(36) + Math.random().toString(36).substr(2, 5);
}

// ── Export / Import ──
export function exportData() {
  const data = JSON.stringify(S, null, 2);
  const blob = new Blob([data], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const now = new Date();
  const dateStr = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
  a.download = `papirei_backup_${dateStr}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function importData(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = JSON.parse(e.target.result);
        const merged = Object.assign(createDefaultState(), data);
        replaceState(merged);
        resolve(merged);
      } catch (err) {
        reject(new Error('Arquivo JSON inválido'));
      }
    };
    reader.onerror = () => reject(new Error('Erro ao ler arquivo'));
    reader.readAsText(file);
  });
}
