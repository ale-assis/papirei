/* ═══════════════════════════════════════════════
   PAPIREI — State Management
   ═══════════════════════════════════════════════ */

const STORAGE_KEY = 'papirei_v1';
const OLD_STORAGE_KEY = 'cronos_v1';

function createDefaultState() {
  return {
    activeBlock: 0,       // index into blocks[]
    weekMode: '2por1',    // '2por1' | '1por1' | 'continuo'
    cfgTeoria: 90,
    cfgQuestoes: 90,

    blocks: [],

    rotation: {
      activeIndices: [0, 1],  // indices of active disciplines in current block
      pendingReplace: null,
      pendingReplaceDate: null,
    },

    interleaving: {
      activeTheoryIndex: null, // index of active theory discipline within active block
    },

    weekSessions: {},
    redacaoSessions: [],
    erros: [],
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
 * Compute the temperature Kanban for a given block.
 * Returns { hot: [...], warm: [...], cold: [...] }
 * Each entry is { index, name, label } where index is the discipline index in the block.
 */
export function computeTemperatureKanban(blockIndex) {
  const block = S.blocks[blockIndex];
  if (!block || block.disciplines.length === 0) {
    return { hot: [], warm: [], cold: [] };
  }

  const N = block.disciplines.length;
  const T = S.interleaving.activeTheoryIndex;

  // If no theory discipline selected, return empty
  if (T === null || T === undefined || T < 0 || T >= N) {
    return { hot: [], warm: [], cold: [] };
  }

  const hot = [];
  const warm = [];
  const cold = [];

  // Hot: the active theory discipline
  hot.push({
    index: T,
    name: block.disciplines[T].name,
    label: 'disciplina atual',
  });

  if (N === 1) {
    return { hot, warm, cold };
  }

  // Warm: next discipline (top) and previous discipline (bottom)
  const nextIdx = (T + 1) % N;
  const prevIdx = (T - 1 + N) % N;

  // Warm top = next to be studied
  warm.push({
    index: nextIdx,
    name: block.disciplines[nextIdx].name,
    label: 'próxima disciplina a ser estudada',
  });

  // Warm bottom = last studied (only if different from next, i.e. N >= 3)
  if (N >= 3 && prevIdx !== nextIdx) {
    warm.push({
      index: prevIdx,
      name: block.disciplines[prevIdx].name,
      label: 'última disciplina estudada',
    });
  }

  if (N <= 3) {
    // With 2 disciplines: hot + 1 warm, no cold
    // With 3 disciplines: hot + 2 warm, no cold
    return { hot, warm, cold };
  }

  // Cold: ordered from most forgotten to least forgotten
  // Start from the end of the theory order (N-1) going backwards,
  // skipping hot and warm. This gives the anti-clockwise priority.
  const hotAndWarmIndices = new Set([T, nextIdx, prevIdx]);

  const antiClockwise = [];
  for (let i = N - 1; i >= 0; i--) {
    if (!hotAndWarmIndices.has(i)) {
      antiClockwise.push(i);
    }
  }

  const riskLabels = [
    'maior risco de esquecimento',
    'risco médio de esquecimento',
    'risco moderado a leve de esquecimento',
  ];

  antiClockwise.forEach((idx, i) => {
    cold.push({
      index: idx,
      name: block.disciplines[idx].name,
      label: riskLabels[i] || `prioridade ${i + 1} de revisão`,
    });
  });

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
  a.download = `papirei_backup_${new Date().toISOString().slice(0, 10)}.json`;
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
