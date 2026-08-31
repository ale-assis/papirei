/* ═══════════════════════════════════════════════
   PAPIREI — State Management
   ═══════════════════════════════════════════════ */

import {
  createDefaultFSRSData,
  computeRetrievabilityToday,
  scheduleReview,
  previewIntervals,
  forgettingCurve,
  RATING,
  STATE,
} from "./fsrs.js";
import { getCurrentUser } from "./services/authService.js";
import { debouncedSyncToCloud, syncStateToCloud } from "./services/cloudStorageService.js";

export { RATING, STATE, previewIntervals, forgettingCurve };

const STORAGE_KEY = "papirei_v1";
const OLD_STORAGE_KEY = "cronos_v1";

// Backup integration (lazy-loaded to avoid circular imports)
let _notifyBackupChange = null;

export function setBackupNotifier(fn) {
  _notifyBackupChange = fn;
}

function createDefaultState() {
  return {
    activeBlock: 0, // index into blocks[]
    weekMode: "2por1", // '2por1' | '1por1' | 'continuo' | 'personalizado'
    cfgTeoria: 90,
    cfgQuestoes: 90,
    customMicroblock: [], // indices of disciplines selected in 'personalizado' mode

    // ── Catálogo de concursos (NEW) ──
    concursos: [],

    // ── Blocos agora referenciam disciplinas por ID ──
    blocks: [],

    rotation: {
      activeIndices: [0, 1], // indices of active disciplines in current block
      pendingReplace: null,
      pendingReplaceDate: null,
    },

    interleaving: {
      activeTheoryIndices: [], // array of hot theory discipline indices
    },

    // ── Configurações do Sistema de Revisão e Algoritmo FSRS ──
    revisaoConfig: {
      slotMinutes: 40, // Tempo padrão configurável da sessão de revisão (min)
      maxSubjectsPerDay: 1, // 1 ou 2 assuntos
      allowExtend: true, // Possibilidade de estender para um 2º assunto
      maxDaysPerDiscipline: 7, // Limite máximo de dias em uma disciplina / molho (ex: 7 ou 15)
      requestRetention: 0.9, // Retenção biológica alvo FSRS (ex: 0.90)
      selectedConcursoId: null, // Filtro de concurso para recomendação (null = automático/ativo)
      weights: {
        urgency: 0.5, // w3: Risco de esquecimento / FSRS
        difficulty: 0.3, // w2: Taxa de erro / dificuldade
        relevance: 0.2, // w1: Peso e relevância no edital
      },
      filterTemperatures: {
        hot: 0.0, // 🔥 Quente vetada
        warm: 0.1, // 🟡 Morna quase vetada
        cold: 1.0, // 🔵 Fria prioridade máxima
      },
    },

    weekSessions: {},
    redacaoSessions: [],
    studySessions: [],
    erros: [],

    customCycle: {
      disciplines: [], // [{ id, name, days, source: 'block'|'custom', blockIndex?, discIndex?, color? }]
      log: {}, // { 'YYYY-MM-DD': { status: 'studied'|'skipped', disciplineId } }
      startDate: null, // 'YYYY-MM-DD' — when the cycle effectively started
      active: false, // whether the cycle is currently running
      includeSundays: true, // whether Sundays count as study days
      autoRepeat: false, // whether to auto-repeat when cycle ends
      startFromIndex: 0, // index of the discipline the cycle starts from
      leiSeca: false, // whether Lei Seca alternation mode is active
      leiSecaStartDate: null, // 'YYYY-MM-DD' — date from which alternation starts
      leiSecaStartsWithStudy: true, // if true, leiSecaStartDate is a discipline day; if false, it's a lei seca day
      leiSecaSegments: [], // Array of { startDate: 'YYYY-MM-DD', startsWithStudy: boolean }
    },

    backupSettings: {
      enabled: true, // backup automático ativado
      lastBackupTime: null, // ISO string do último backup
    },

    // Migration flag
    _migrated: false,
  };
}

// ── ID generation and UUID utilities ──
export function generateUUID() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function isUUID(str) {
  if (!str || typeof str !== 'string') return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(str);
}

export function genId() {
  return generateUUID();
}

export function ensureValidUUIDs(state) {
  if (!state) return state;
  const idMap = new Map();

  function getOrMapUUID(id) {
    if (!id) return generateUUID();
    if (isUUID(id)) return id;
    if (!idMap.has(id)) {
      idMap.set(id, generateUUID());
    }
    return idMap.get(id);
  }

  // 1. Concursos / Grupos, Disciplinas, Assuntos
  if (Array.isArray(state.concursos)) {
    state.concursos.forEach((conc) => {
      conc.id = getOrMapUUID(conc.id);
      if (conc.active === undefined) {
        conc.active = conc.status ? conc.status === 'active' : true;
      }
      if (Array.isArray(conc.disciplines)) {
        conc.disciplines.forEach((disc) => {
          disc.id = getOrMapUUID(disc.id);
          if (Array.isArray(disc.subjects)) {
            disc.subjects.forEach((sub) => {
              sub.id = getOrMapUUID(sub.id);
              if (sub.parentId) {
                sub.parentId = getOrMapUUID(sub.parentId);
              }
            });
          }
        });
      }
    });
  }

  // 2. Blocks and their disciplineRefs
  if (Array.isArray(state.blocks)) {
    state.blocks.forEach((block) => {
      block.id = getOrMapUUID(block.id);
      if (Array.isArray(block.disciplineRefs)) {
        block.disciplineRefs.forEach((ref) => {
          if (ref.concursoId && idMap.has(ref.concursoId)) {
            ref.concursoId = idMap.get(ref.concursoId);
          }
          if (ref.disciplineId && idMap.has(ref.disciplineId)) {
            ref.disciplineId = idMap.get(ref.disciplineId);
          }
        });
      }
    });
  }

  // 3. Custom Cycle disciplines
  if (state.customCycle && Array.isArray(state.customCycle.disciplines)) {
    state.customCycle.disciplines.forEach((d) => {
      d.id = getOrMapUUID(d.id);
      if (d.disciplineId && idMap.has(d.disciplineId)) {
        d.disciplineId = idMap.get(d.disciplineId);
      }
      if (d.concursoId && idMap.has(d.concursoId)) {
        d.concursoId = idMap.get(d.concursoId);
      }
    });
  }

  return state;
}

// ══════════════════════════════════════════════
// MIGRATION: Old format (disciplines inside blocks) → New format (concursos + refs)
// ══════════════════════════════════════════════

function migrateToNewFormat(state) {
  // Already migrated or no old blocks to migrate
  if (state._migrated) return state;
  if (!state.blocks || state.blocks.length === 0) {
    state._migrated = true;
    return state;
  }

  // Check if blocks still have inline disciplines (old format)
  const hasOldFormat = state.blocks.some(
    (b) => b.disciplines && b.disciplines.length > 0 && !b.disciplineRefs,
  );

  if (!hasOldFormat) {
    state._migrated = true;
    return state;
  }

  // Initialize concursos array if not present
  if (!state.concursos) state.concursos = [];

  // Migrate each block
  state.blocks.forEach((block, bi) => {
    if (!block.disciplines || block.disciplines.length === 0) return;
    if (block.disciplineRefs) return; // Already migrated

    // Create a concurso from this block
    const concursoId = genId();
    const concurso = {
      id: concursoId,
      name: block.name || `Bloco ${bi + 1}`,
      active: true,
      createdAt: new Date().toISOString().slice(0, 10),
      source: "manual",
      editalPdf: null,
      metadata: {},
      disciplines: [],
    };

    // Build disciplineRefs for the block
    const refs = [];

    block.disciplines.forEach((disc, di) => {
      const discId = disc.id && isUUID(disc.id) ? disc.id : genId();

      // Convert subjects from old format to new format
      const subjects = [];
      if (disc.subjects && disc.subjects.length > 0) {
        disc.subjects.forEach((subName, si) => {
          if (subName && typeof subName === "string" && subName.trim()) {
            subjects.push({
              id: genId(),
              name: subName.trim(),
              order: si,
              studiedDates: [],
              depth: 0,
              parentId: null,
              editalRef: null,
              metadata: {},
            });
          }
        });
      }

      // Add discipline to concurso catalog
      concurso.disciplines.push({
        id: discId,
        name: disc.name,
        order: di,
        weight: null,
        questionCount: null,
        tags: [],
        metadata: {},
        subjects: subjects,
      });

      // Create ref for block
      refs.push({
        disciplineId: discId,
        concursoId: concursoId,
        cycleDone: disc.cycleDone || [],
      });
    });

    state.concursos.push(concurso);

    // Replace inline disciplines with refs
    block.disciplineRefs = refs;
    delete block.disciplines;
  });

  state._migrated = true;
  return state;
}

function normalizeState(state) {
  // Ensure all IDs are valid UUIDs and cross-references are maintained
  ensureValidUUIDs(state);

  // Ensure backupSettings exists with all defaults
  const def = createDefaultState();
  if (!state.backupSettings) {
    state.backupSettings = { ...def.backupSettings };
  } else {
    if (typeof state.backupSettings.enabled !== "boolean") {
      state.backupSettings.enabled = true;
    }
    if (state.backupSettings.lastBackupTime === undefined) {
      state.backupSettings.lastBackupTime = null;
    }
  }

  // Ensure revisaoConfig exists with all defaults
  if (!state.revisaoConfig) {
    state.revisaoConfig = { ...def.revisaoConfig };
  } else {
    state.revisaoConfig = Object.assign(
      { ...def.revisaoConfig },
      state.revisaoConfig,
    );
    if (!state.revisaoConfig.weights)
      state.revisaoConfig.weights = { ...def.revisaoConfig.weights };
    if (!state.revisaoConfig.filterTemperatures)
      state.revisaoConfig.filterTemperatures = {
        ...def.revisaoConfig.filterTemperatures,
      };
  }

  if (!Array.isArray(state.studySessions)) {
    state.studySessions = [];
  }

  // Ensure all subjects have fsrs, metrics, and tags initialized, and all disciplines have tags
  const todayStr = new Date().toISOString().slice(0, 10);
  (state.concursos || []).forEach((conc) => {
    if (!conc.mode) conc.mode = "exam";
    if (conc.active === undefined) conc.active = conc.status ? conc.status === "active" : true;
    (conc.disciplines || []).forEach((disc) => {
      if (!Array.isArray(disc.tags)) disc.tags = [];
      (disc.subjects || []).forEach((sub) => {
        if (!Array.isArray(sub.tags)) sub.tags = [];
        if (typeof sub.isPriority !== "boolean") sub.isPriority = false;
        if (!sub.fsrs) {
          sub.fsrs = createDefaultFSRSData();
        }
        if (!Array.isArray(sub.fsrs.history)) {
          sub.fsrs.history = [];
        }

        // 1. If subject has study sessions in studySessions, restore lastReview and stability if missing
        if (!sub.fsrs.lastReview && Array.isArray(state.studySessions)) {
          const sessions = state.studySessions.filter((s) => s.assuntoId === sub.id);
          if (sessions.length > 0) {
            const latest = sessions[0];
            sub.fsrs.lastReview = String(latest.completedAt || todayStr).split("T")[0];
            if (sub.fsrs.stability <= 0) {
              sub.fsrs.stability = 2.3;
              sub.fsrs.scheduledDays = 2;
            }
          }
        }

        // 2. If subject has studiedDates but no lastReview
        if (!sub.fsrs.lastReview && sub.studiedDates && sub.studiedDates.length > 0) {
          sub.fsrs.lastReview = String(sub.studiedDates[sub.studiedDates.length - 1]).split("T")[0];
          if (sub.fsrs.stability <= 0) {
            sub.fsrs.stability = 2.3;
            sub.fsrs.scheduledDays = 2;
          }
        }

        // 3. Auto-repair nextReview if missing or if <= lastReview (due to old bug saving today's timestamp as due_date)
        if (sub.fsrs.lastReview) {
          const lastClean = String(sub.fsrs.lastReview).split("T")[0];
          if (!sub.fsrs.nextReview || sub.fsrs.nextReview <= lastClean) {
            const daysToAdd = Math.max(1, Math.round(sub.fsrs.scheduledDays || sub.fsrs.stability || 1));
            const nextD = new Date(lastClean + "T12:00:00");
            nextD.setDate(nextD.getDate() + daysToAdd);
            sub.fsrs.nextReview = nextD.toISOString().slice(0, 10);
          }
        } else if (!sub.fsrs.nextReview && sub.fsrs.dueDate) {
          sub.fsrs.nextReview = String(sub.fsrs.dueDate).split("T")[0];
        }
        if (!sub.metrics) {
          sub.metrics = {
            totalQuestions: 0,
            correctQuestions: 0,
            errorRate: 0.0,
            totalMinutes: 0,
            lastStudiedType: "theory",
          };
        } else {
          if (typeof sub.metrics.totalMinutes !== "number") {
            sub.metrics.totalMinutes = 0;
          }
        }
        // Update current retrievability
        sub.fsrs.retrievability = computeRetrievabilityToday(
          sub.fsrs,
          todayStr,
        );
      });
    });
  });

  return state;
}

// ══════════════════════════════════════════════
// LOAD / SAVE / RESET
// ══════════════════════════════════════════════

export function loadState() {
  let saved = localStorage.getItem(STORAGE_KEY);
  if (!saved) {
    // Tenta migrar dados do Cronos antigo se existirem
    saved = localStorage.getItem(OLD_STORAGE_KEY);
    if (saved) {
      localStorage.setItem(STORAGE_KEY, saved);
    }
  }
  if (!saved) return normalizeState(createDefaultState());
  try {
    let parsed = JSON.parse(saved);
    let state = Object.assign(createDefaultState(), parsed);
    // Run migration if needed
    state = migrateToNewFormat(state);
    // Normalize data structures (FSRS, revisaoConfig, etc.)
    state = normalizeState(state);
    // Save migrated and normalized state
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return state;
  } catch (e) {
    return normalizeState(createDefaultState());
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

  // Se o usuário estiver autenticado na nuvem, sincroniza automaticamente
  const user = getCurrentUser();
  if (user) {
    debouncedSyncToCloud(user, S);
  }
}

// ══════════════════════════════════════════════
// CONCURSO HELPERS
// ══════════════════════════════════════════════

export function getActiveConcursos() {
  return (S.concursos || []).filter((c) => c.active);
}

export function getConcursoById(concursoId) {
  return (S.concursos || []).find((c) => c.id === concursoId) || null;
}

// ══════════════════════════════════════════════
// DISCIPLINE HELPERS (cross-concurso)
// ══════════════════════════════════════════════

/**
 * Find a discipline by ID across all concursos.
 * Returns { discipline, concurso } or null.
 */
export function getDisciplineById(disciplineId) {
  for (const conc of S.concursos || []) {
    const disc = conc.disciplines.find((d) => d.id === disciplineId);
    if (disc) return { discipline: disc, concurso: conc };
  }
  return null;
}

/**
 * Find a discipline by ID within a specific concurso.
 */
export function getDisciplineInConcurso(concursoId, disciplineId) {
  const conc = getConcursoById(concursoId);
  if (!conc) return null;
  return conc.disciplines.find((d) => d.id === disciplineId) || null;
}

/**
 * Get all disciplines from all active concursos.
 * Returns array of { ...discipline, concursoId, concursoName }.
 */
export function getAllDisciplines() {
  const all = [];
  (S.concursos || []).forEach((conc) => {
    if (!conc.active) return;
    conc.disciplines.forEach((disc) => {
      all.push({
        ...disc,
        concursoId: conc.id,
        concursoName: conc.name,
        // Legacy compat fields for components that still use blockName
        blockName: conc.name,
      });
    });
  });
  return all;
}

/**
 * Get all disciplines from ALL concursos (including inactive).
 * Used for modals that need to show everything.
 */
export function getAllDisciplinesIncludingInactive() {
  const all = [];
  (S.concursos || []).forEach((conc) => {
    conc.disciplines.forEach((disc) => {
      all.push({
        ...disc,
        concursoId: conc.id,
        concursoName: conc.name,
        blockName: conc.name,
      });
    });
  });
  return all;
}

// ══════════════════════════════════════════════
// SUBJECT HELPERS
// ══════════════════════════════════════════════

/**
 * Get subjects for a discipline.
 * Returns the subjects array sorted by order.
 */
export function getSubjectsForDiscipline(disciplineId) {
  const result = getDisciplineById(disciplineId);
  if (!result) return [];
  return [...(result.discipline.subjects || [])].sort(
    (a, b) => a.order - b.order,
  );
}

/**
 * Get subjects as a tree (respecting depth/parentId).
 * Returns nested structure: [{ ...subject, children: [...] }]
 */
export function getSubjectTree(disciplineId) {
  const subjects = getSubjectsForDiscipline(disciplineId);
  const map = new Map();
  const roots = [];

  // First pass: create map
  subjects.forEach((s) => map.set(s.id, { ...s, children: [] }));

  // Second pass: build tree
  subjects.forEach((s) => {
    const node = map.get(s.id);
    if (s.parentId && map.has(s.parentId)) {
      map.get(s.parentId).children.push(node);
    } else {
      roots.push(node);
    }
  });

  return roots;
}

/**
 * Mark a subject as studied on a given date.
 * Also syncs with custom cycle if applicable.
 * Returns { synced: boolean, message: string }
 */
export function markSubjectStudied(disciplineId, subjectId, dateStr) {
  const result = getDisciplineById(disciplineId);
  if (!result) return { synced: false, message: "Disciplina não encontrada" };

  const subject = result.discipline.subjects.find((s) => s.id === subjectId);
  if (!subject) return { synced: false, message: "Assunto não encontrado" };

  // Add date to studiedDates
  if (!subject.studiedDates) subject.studiedDates = [];
  if (!subject.studiedDates.includes(dateStr)) {
    subject.studiedDates.push(dateStr);
  }

  // Check if this discipline is in the active custom cycle
  let synced = false;
  const cc = S.customCycle;
  if (cc && cc.active && cc.disciplines) {
    const cycleDisc = cc.disciplines.find((d) => {
      if (d.source === "block") {
        // Match by checking if the discipline ref points to the same discipline
        return d.disciplineId === disciplineId;
      }
      return false;
    });

    if (cycleDisc) {
      // Check if today is a day for this discipline in the cycle
      if (!cc.log) cc.log = {};
      const existing = cc.log[dateStr];
      if (!existing) {
        // Mark as studied in cycle
        cc.log[dateStr] = { status: "studied", disciplineId: cycleDisc.id };
        synced = true;
      }
    }
  }

  persist();
  return {
    synced,
    message: synced
      ? `Assunto marcado · Ciclo atualizado ✓`
      : `Assunto marcado como estudado`,
  };
}

/**
 * Unmark a subject as studied on a given date.
 */
export function unmarkSubjectStudied(disciplineId, subjectId, dateStr) {
  const result = getDisciplineById(disciplineId);
  if (!result) return;

  const subject = result.discipline.subjects.find((s) => s.id === subjectId);
  if (!subject || !subject.studiedDates) return;

  subject.studiedDates = subject.studiedDates.filter((d) => d !== dateStr);
  persist();
}

// ══════════════════════════════════════════════
// BLOCK HELPERS (resolve refs to actual data)
// ══════════════════════════════════════════════
// BLOCK & CYCLE INTEGRATION HELPERS
// ══════════════════════════════════════════════

export function getActiveBlock() {
  return S.blocks[S.activeBlock] || null;
}

/**
 * Calculate progress and completion of a discipline in the active study cycle.
 * Returns { inCycle, totalDays, completedDays, isFinished, pct, disc }
 */
export function getDisciplineCycleProgress(disciplineId) {
  const cc = S.customCycle;
  if (!cc || !cc.disciplines || cc.disciplines.length === 0) {
    return { inCycle: false, totalDays: 0, completedDays: 0, isFinished: false, pct: 0 };
  }

  // Match discipline in cycle (by disciplineId, cycle item id, or name fallback)
  let cDiscIndex = cc.disciplines.findIndex(
    (d) => d.disciplineId === disciplineId || d.id === disciplineId,
  );
  if (cDiscIndex === -1 && disciplineId) {
    const discInfo = getDisciplineById(disciplineId);
    if (discInfo?.discipline?.name) {
      cDiscIndex = cc.disciplines.findIndex(
        (d) =>
          d.name &&
          d.name.trim().toLowerCase() ===
            discInfo.discipline.name.trim().toLowerCase(),
      );
    }
  }

  if (cDiscIndex === -1) {
    return { inCycle: false, totalDays: 0, completedDays: 0, isFinished: false, pct: 0 };
  }

  const cDisc = cc.disciplines[cDiscIndex];
  const totalDays = cDisc.skippedDebt ? 1 : Math.max(0, cDisc.days ?? 0);

  // If cycle is not active or hasn't started, return configured days with 0 completed
  if (!cc.active || !cc.startDate) {
    return { inCycle: true, totalDays, completedDays: 0, isFinished: false, pct: 0, disc: cDisc };
  }

  // Count effective studied days from log (excluding lei seca days)
  const LEI_SECA_DISC_ID = "__lei_seca__";
  const logEntries = Object.values(cc.log || {});
  let effectiveDaysCompleted = 0;
  logEntries.forEach((entry) => {
    if (
      entry &&
      entry.status === "studied" &&
      entry.disciplineId !== LEI_SECA_DISC_ID
    ) {
      effectiveDaysCompleted++;
    }
  });

  const totalCycleDays = cc.disciplines.reduce(
    (s, d) => s + (d.skippedDebt ? 1 : Math.max(0, d.days ?? 0)),
    0,
  );

  if (cc.autoRepeat && totalCycleDays > 0 && effectiveDaysCompleted >= totalCycleDays) {
    effectiveDaysCompleted = effectiveDaysCompleted % totalCycleDays;
  }

  // Compute rotated order of disciplines
  const N = cc.disciplines.length;
  const offset = cc.startFromIndex || 0;
  const order = [];
  for (let i = 0; i < N; i++) {
    order.push((offset + i) % N);
  }

  const posInOrder = order.indexOf(cDiscIndex);
  if (posInOrder === -1) {
    return { inCycle: true, totalDays, completedDays: 0, isFinished: false, pct: 0, disc: cDisc };
  }

  // Accumulate days of disciplines before this one in rotated order
  let accBefore = 0;
  for (let i = 0; i < posInOrder; i++) {
    const d = cc.disciplines[order[i]];
    accBefore += d.skippedDebt ? 1 : Math.max(0, d.days ?? 0);
  }
  const accUpTo = accBefore + totalDays;

  let completedDays = 0;
  let isFinished = false;

  if (totalDays === 0) {
    isFinished = Boolean(
      cDisc.earlyCompleted ||
        (cDisc.originalDays !== undefined && cDisc.originalDays > 0),
    );
    completedDays = 0;
  } else if (effectiveDaysCompleted >= accUpTo) {
    completedDays = totalDays;
    isFinished = true;
  } else if (effectiveDaysCompleted > accBefore) {
    completedDays = effectiveDaysCompleted - accBefore;
    isFinished = false;
  } else {
    completedDays = 0;
    isFinished = false;
  }

  const pct =
    totalDays > 0
      ? Math.min(100, Math.round((completedDays / totalDays) * 100))
      : isFinished
        ? 100
        : 0;

  return {
    inCycle: true,
    totalDays,
    completedDays,
    isFinished,
    pct,
    disc: cDisc,
  };
}

/**
 * Check if a discipline is finished in a block (combining cycle completion + block flags).
 */
export function isDisciplineFinishedInBlock(block, discIndexOrId) {
  if (!block) return false;
  let ref = null;
  let discId = null;

  if (typeof discIndexOrId === "number") {
    ref = block.disciplineRefs ? block.disciplineRefs[discIndexOrId] : null;
    discId = ref ? ref.disciplineId : null;
  } else if (typeof discIndexOrId === "string") {
    discId = discIndexOrId;
    ref = (block.disciplineRefs || []).find((r) => r.disciplineId === discId);
  }

  // 1. Manual finish flag or cycleDone array in block
  if (ref) {
    if (ref.isFinished === true) return true;
    const cycle = block.cycle || 1;
    if (ref.cycleDone && ref.cycleDone[cycle - 1] === true) return true;
  }

  // 2. Automated cycle completion calculation
  if (discId) {
    const cycleProg = getDisciplineCycleProgress(discId);
    if (cycleProg.inCycle && cycleProg.isFinished) {
      return true;
    }
  }

  return false;
}

/**
 * Check if a discipline is part of an active study cycle.
 * Resilient to legacy data: checks by disciplineId, item id, and normalized name.
 */
export function isDisciplineInActiveCycle(disciplineId, disciplineName = null) {
  if (!S.customCycle || !S.customCycle.active) return false;
  const cycleDiscs = S.customCycle.disciplines || [];
  if (cycleDiscs.length === 0) return false;

  let nameToMatch = (disciplineName || "").trim().toLowerCase();
  if (!nameToMatch && disciplineId) {
    const discInfo = getDisciplineById(disciplineId);
    if (discInfo?.discipline?.name) {
      nameToMatch = discInfo.discipline.name.trim().toLowerCase();
    }
  }

  return cycleDiscs.some((d) => {
    if (disciplineId && (d.disciplineId === disciplineId || d.id === disciplineId)) {
      return true;
    }
    if (nameToMatch && d.name && d.name.trim().toLowerCase() === nameToMatch) {
      return true;
    }
    return false;
  });
}

/**
 * Find all blocks that contain a given disciplineId.
 * Returns array of { block, blockIndex, discIndex, ref }
 */
export function getBlocksContainingDiscipline(disciplineId, disciplineName = null) {
  if (!disciplineId && !disciplineName) return [];
  if (!S.blocks) return [];

  let nameToMatch = (disciplineName || "").trim().toLowerCase();
  if (!nameToMatch && disciplineId) {
    const discInfo = getDisciplineById(disciplineId);
    if (discInfo?.discipline?.name) {
      nameToMatch = discInfo.discipline.name.trim().toLowerCase();
    }
  }

  const results = [];
  S.blocks.forEach((block, bi) => {
    (block.disciplineRefs || []).forEach((ref, di) => {
      const matchId = disciplineId && (ref.disciplineId === disciplineId || ref.id === disciplineId);
      const matchName = nameToMatch && ref.name && ref.name.trim().toLowerCase() === nameToMatch;
      if (matchId || matchName) {
        results.push({
          block,
          blockIndex: bi,
          discIndex: di,
          ref,
        });
      }
    });
  });
  return results;
}

/**
 * Check if a discipline is marked as finished at the Group (concurso) level.
 */
export function isGroupDisciplineFinished(concursoId, disciplineId) {
  const found = getDisciplineInConcurso(concursoId, disciplineId);
  if (found && found.isFinished === true) {
    return true;
  }
  // Check active cycle completion if in active cycle
  if (disciplineId) {
    const cycleProg = getDisciplineCycleProgress(disciplineId);
    if (cycleProg.inCycle && cycleProg.isFinished) {
      return true;
    }
  }
  return false;
}

/**
 * Toggle or set the finished state of a discipline at the Group level.
 */
export function toggleGroupDisciplineFinished(concursoId, disciplineId, forceVal = null) {
  const disc = getDisciplineInConcurso(concursoId, disciplineId);
  if (!disc) return false;
  const currentStatus = Boolean(disc.isFinished);
  const newStatus = forceVal !== null ? Boolean(forceVal) : !currentStatus;
  disc.isFinished = newStatus;
  persist();
  return newStatus;
}

/**
 * Check if a discipline is finished ANYWHERE (in group or in any block).
 */
export function isDisciplineAnywhereFinished(disciplineId, concursoId = null, disciplineName = null) {
  if (!disciplineId && !disciplineName) return false;

  let nameToMatch = (disciplineName || "").trim().toLowerCase();
  if (!nameToMatch && disciplineId) {
    const discInfo = getDisciplineById(disciplineId);
    if (discInfo?.discipline?.name) {
      nameToMatch = discInfo.discipline.name.trim().toLowerCase();
    }
  }

  // 1. Group level
  if (disciplineId) {
    const found = getDisciplineById(disciplineId);
    if (found?.discipline?.isFinished === true) return true;
  }

  // 2. Block level
  if (S.blocks) {
    for (const block of S.blocks) {
      for (let i = 0; i < (block.disciplineRefs || []).length; i++) {
        const ref = block.disciplineRefs[i];
        if (!ref) continue;
        const matchesId = disciplineId && (ref.disciplineId === disciplineId || ref.id === disciplineId);
        const matchesName = nameToMatch && ref.name && ref.name.trim().toLowerCase() === nameToMatch;
        if (matchesId || matchesName) {
          if (ref.isFinished === true) return true;
          const cycle = block.cycle || 1;
          if (ref.cycleDone && ref.cycleDone[cycle - 1] === true) return true;
        }
      }
    }
  }

  return false;
}

/**
 * Return any disciplines from a list that are currently marked as finished.
 */
export function getFinishedDisciplinesInList(disciplinesList) {
  if (!disciplinesList || !Array.isArray(disciplinesList)) return [];
  return disciplinesList.filter((d) => {
    const discId = d.disciplineId || d.id;
    return isDisciplineAnywhereFinished(discId, d.concursoId, d.name);
  });
}

/**
 * Toggle or set the finished state of a discipline in a block.
 */
export function toggleBlockDisciplineFinished(blockIndex, discIndex, forceVal = null) {
  const block = S.blocks[blockIndex];
  if (!block || !block.disciplineRefs) return false;
  const ref = block.disciplineRefs[discIndex];
  if (!ref) return false;

  const currentStatus = isDisciplineFinishedInBlock(block, discIndex);
  const newStatus = forceVal !== null ? Boolean(forceVal) : !currentStatus;

  ref.isFinished = newStatus;
  const cycle = block.cycle || 1;
  if (!ref.cycleDone) ref.cycleDone = [];
  ref.cycleDone[cycle - 1] = newStatus;

  persist();
  return newStatus;
}

/**
 * Resolve a block's disciplineRefs to full discipline objects.
 * Returns array of { ...discipline, concursoId, concursoName, cycleDone, refIndex, isFinished, cycleProgress }
 */
export function resolveBlockDisciplines(block) {
  if (!block) return [];

  // New format: disciplineRefs
  if (block.disciplineRefs) {
    const allDiscs = getAllDisciplinesIncludingInactive();
    return block.disciplineRefs.map((ref, i) => {
      let disc = getDisciplineInConcurso(ref.concursoId, ref.disciplineId);

      // Auto-heal 1: Search by disciplineId across any concurso if concursoId mismatched
      if (!disc && ref.disciplineId) {
        const found = getDisciplineById(ref.disciplineId);
        if (found) {
          disc = found.discipline;
          ref.concursoId = found.concurso.id; // heal reference in-place
        }
      }

      // Auto-heal 2: Match by name if ref has a name or title
      if (!disc && ref.name) {
        const foundByName = allDiscs.find((d) => d.name && d.name.trim().toLowerCase() === ref.name.trim().toLowerCase());
        if (foundByName) {
          disc = foundByName;
          ref.disciplineId = disc.id;
          ref.concursoId = disc.concursoId;
        }
      }

      // Auto-heal 3: Positional / Index fallback across all available disciplines
      if (!disc && allDiscs.length > 0) {
        const fallbackDisc = allDiscs[i] || allDiscs[i % allDiscs.length] || allDiscs[0];
        if (fallbackDisc) {
          disc = fallbackDisc;
          ref.disciplineId = disc.id;
          ref.concursoId = disc.concursoId;
        }
      }

      const isFinished = isDisciplineFinishedInBlock(block, i);
      const cycleProgress = getDisciplineCycleProgress(ref.disciplineId);

      if (!disc) {
        // Discipline may have been deleted — return a placeholder
        return {
          id: ref.disciplineId,
          name: "[Disciplina removida]",
          subjects: [],
          order: i,
          concursoId: ref.concursoId,
          concursoName: "?",
          cycleDone: ref.cycleDone || [],
          refIndex: i,
          isFinished,
          cycleProgress,
          _deleted: true,
        };
      }
      return {
        ...disc,
        concursoId: ref.concursoId,
        concursoName: getConcursoById(ref.concursoId)?.name || disc.concursoName || "?",
        cycleDone: ref.cycleDone || [],
        refIndex: i,
        isFinished,
        cycleProgress,
      };
    });
  }

  // Fallback for truly old data
  if (block.disciplines) {
    return block.disciplines.map((d, i) => {
      const isFinished = isDisciplineFinishedInBlock(block, i);
      const cycleProgress = getDisciplineCycleProgress(d.id);
      return {
        ...d,
        concursoId: null,
        concursoName: block.name,
        cycleDone: d.cycleDone || [],
        refIndex: i,
        isFinished,
        cycleProgress,
      };
    });
  }

  return [];
}

/**
 * Get the resolved discipline at a specific ref index in a block.
 */
export function getResolvedDiscState(block, refIndex) {
  const resolved = resolveBlockDisciplines(block);
  return resolved[refIndex] || null;
}

/**
 * Get the number of disciplines in a block (works with both formats).
 */
export function getBlockDisciplineCount(block) {
  if (!block) return 0;
  if (block.disciplineRefs) return block.disciplineRefs.length;
  if (block.disciplines) return block.disciplines.length;
  return 0;
}

export function getBlockColor(blockIndex) {
  const colors = ["b1", "b2", "b3", "b4"];
  return colors[blockIndex % 4];
}

export function getBlockColorNum(blockNum) {
  // blockNum is 1-based for display
  return getBlockColor(blockNum - 1);
}

// ── Discipline helpers (block-level) ──
export function getDiscState(block, discIndex) {
  const resolved = resolveBlockDisciplines(block);
  return resolved[discIndex] || null;
}

export function getActiveDiscIndex(block) {
  if (!block) return 0;
  const count = getBlockDisciplineCount(block);
  for (let i = 0; i < count; i++) {
    if (!isDisciplineFinishedInBlock(block, i)) return i;
  }
  return Math.max(0, count - 1);
}

export function getDiscCompletedCount(block) {
  if (!block) return 0;
  const count = getBlockDisciplineCount(block);
  let done = 0;
  for (let i = 0; i < count; i++) {
    if (isDisciplineFinishedInBlock(block, i)) {
      done++;
    }
  }
  return done;
}

// ── Interleaving temperature helpers ──

/**
 * Get the hot indices based on the current week mode.
 * Returns an array of discipline indices that should be "hot".
 */
export function getHotIndicesFromMode() {
  const block = S.blocks[S.activeBlock];
  if (!block) return [];
  const N = getBlockDisciplineCount(block);
  if (N === 0) return [];

  const activeIdx = getActiveDiscIndex(block);

  switch (S.weekMode) {
    case "1por1":
    case "continuo":
      return [activeIdx];
    case "2por1": {
      const indices = [activeIdx];
      const next = activeIdx + 1;
      if (next < N) indices.push(next);
      return indices;
    }
    case "personalizado":
      // Use customMicroblock, filtering out invalid indices
      if (S.customMicroblock && S.customMicroblock.length > 0) {
        return S.customMicroblock.filter((i) => i >= 0 && i < N);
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
  if (!block) return { hot: [], warm: [], cold: [] };

  const resolved = resolveBlockDisciplines(block);
  const N = resolved.length;
  if (N === 0) return { hot: [], warm: [], cold: [] };

  // Get hot indices: use manual override if set, otherwise auto-detect from mode
  let hotIndices = S.interleaving.activeTheoryIndices;
  if (!hotIndices || hotIndices.length === 0) {
    return { hot: [], warm: [], cold: [] };
  }

  // Filter valid indices and sort
  hotIndices = hotIndices.filter((i) => i >= 0 && i < N);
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
      name: resolved[idx].name,
      label:
        hotIndices.length === 1
          ? "disciplina atual"
          : `disciplina ativa ${i + 1}`,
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
      name: resolved[nextIdx].name,
      label: "próxima disciplina a ser estudada",
    });
  }

  if (!hotSet.has(prevIdx) && prevIdx !== nextIdx) {
    warm.push({
      index: prevIdx,
      name: resolved[prevIdx].name,
      label: "última disciplina estudada",
    });
  }

  // Cold: all remaining, reverse theory order (highest index first)
  const occupiedSet = new Set([...hotSet]);
  warm.forEach((w) => occupiedSet.add(w.index));

  const riskLabels = [
    "maior risco de esquecimento",
    "risco médio de esquecimento",
    "risco moderado a leve de esquecimento",
  ];

  for (let i = N - 1; i >= 0; i--) {
    if (!occupiedSet.has(i)) {
      cold.push({
        index: i,
        name: resolved[i].name,
        label:
          riskLabels[cold.length] || `prioridade ${cold.length + 1} de revisão`,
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

/**
 * Compute the temperature Kanban for a specific Concurso (or the active one).
 * Returns { hot: [...], warm: [...], cold: [...] } where each item includes:
 * { id, name, order, weight, questionCount, subjects, avgRetrievability, dueCount, totalSubjects, label }
 */
export function computeConcursoTemperatures(concursoId = null) {
  let targetConc = null;
  if (concursoId) {
    targetConc = getConcursoById(concursoId);
  }
  if (!targetConc) {
    const activeConcs = getActiveConcursos();
    targetConc = activeConcs[0] || (S.concursos && S.concursos[0]) || null;
  }
  if (
    !targetConc ||
    !targetConc.disciplines ||
    targetConc.disciplines.length === 0
  ) {
    return { hot: [], warm: [], cold: [], concurso: targetConc };
  }

  const discs = [...targetConc.disciplines].sort(
    (a, b) => (a.order ?? 0) - (b.order ?? 0),
  );
  const N = discs.length;
  const todayStr = new Date().toISOString().slice(0, 10);
  const reqRet = S.revisaoConfig?.requestRetention || 0.9;

  // Determine hot disciplines in this concurso
  const block = S.blocks[S.activeBlock];
  const blockDiscs = resolveBlockDisciplines(block);
  const activeTheoryIndices =
    S.interleaving?.activeTheoryIndices || getHotIndicesFromMode();

  const hotDiscIds = new Set();
  activeTheoryIndices.forEach((idx) => {
    const d = blockDiscs[idx];
    if (d && d.concursoId === targetConc.id) {
      hotDiscIds.add(d.id);
    }
  });

  // If no hot discipline found from block refs, check customCycle
  if (
    hotDiscIds.size === 0 &&
    S.customCycle?.active &&
    S.customCycle.disciplines
  ) {
    const todayLog = S.customCycle.log?.[todayStr];
    if (todayLog && todayLog.disciplineId) {
      const cDisc = S.customCycle.disciplines.find(
        (cd) => cd.id === todayLog.disciplineId,
      );
      if (cDisc && cDisc.disciplineId) {
        hotDiscIds.add(cDisc.disciplineId);
      }
    }
  }

  // Fallback: if still empty, use the first discipline of the concurso as hot
  if (hotDiscIds.size === 0 && N > 0) {
    hotDiscIds.add(discs[0].id);
  }

  // Find index positions in this concurso
  const hotIndices = [];
  discs.forEach((d, i) => {
    if (hotDiscIds.has(d.id)) hotIndices.push(i);
  });
  hotIndices.sort((a, b) => a - b);

  const hot = [];
  const warm = [];
  const cold = [];
  const hotSet = new Set(hotIndices);

  function enrichDisc(disc, label) {
    const subjects = disc.subjects || [];
    let sumR = 0;
    let dueCount = 0;
    subjects.forEach((s) => {
      const r = computeRetrievabilityToday(s.fsrs, todayStr);
      sumR += r;
      const isDue =
        (s.fsrs?.nextReview && s.fsrs.nextReview <= todayStr) || r < reqRet;
      if (isDue) dueCount++;
    });
    const avgR = subjects.length > 0 ? sumR / subjects.length : 1.0;

    return {
      id: disc.id,
      name: disc.name,
      order: disc.order,
      weight: disc.weight,
      questionCount: disc.questionCount,
      subjects: subjects,
      avgRetrievability: Math.round(avgR * 100),
      dueCount,
      totalSubjects: subjects.length,
      label,
    };
  }

  // Hot disciplines
  hotIndices.forEach((idx, i) => {
    const disc = discs[idx];
    hot.push(
      enrichDisc(
        disc,
        hotIndices.length === 1
          ? "disciplina atual na teoria"
          : `disciplina ativa ${i + 1}`,
      ),
    );
  });

  if (hotIndices.length >= N) {
    return { hot, warm, cold, concurso: targetConc };
  }

  // Warm disciplines
  const firstHot = hotIndices[0];
  const lastHot = hotIndices[hotIndices.length - 1];
  const nextIdx = (lastHot + 1) % N;
  const prevIdx = (firstHot - 1 + N) % N;

  if (!hotSet.has(nextIdx)) {
    warm.push(enrichDisc(discs[nextIdx], "próxima disciplina do ciclo"));
  }
  if (!hotSet.has(prevIdx) && prevIdx !== nextIdx) {
    warm.push(enrichDisc(discs[prevIdx], "última disciplina estudada"));
  }

  // Cold disciplines (reverse order of cycle: highest index first)
  const occupiedSet = new Set([...hotSet]);
  warm.forEach((w) => {
    const idx = discs.findIndex((d) => d.id === w.id);
    if (idx !== -1) occupiedSet.add(idx);
  });

  const riskLabels = [
    "maior risco de esquecimento",
    "risco médio de esquecimento",
    "risco moderado a leve de esquecimento",
  ];

  for (let i = N - 1; i >= 0; i--) {
    if (!occupiedSet.has(i)) {
      cold.push(
        enrichDisc(
          discs[i],
          riskLabels[cold.length] || `prioridade ${cold.length + 1} de revisão`,
        ),
      );
    }
  }

  return { hot, warm, cold, concurso: targetConc };
}

/**
 * Compute Papirei Scores for subjects in a concurso.
 * queueType: 'normal' (non-priority only) | 'priority' (priority only) | 'all' (all subjects)
 * Formula: S_score = F_i * [ w1 * R_edital + w2 * D_desempenho + w3 * U_fsrs ] * 100
 */
export function computePapireiScores(
  concursoId = null,
  todayStr = new Date().toISOString().slice(0, 10),
  queueType = "normal",
) {
  let targetConc = null;
  if (concursoId) {
    targetConc = getConcursoById(concursoId);
  }
  if (!targetConc) {
    const activeConcs = getActiveConcursos();
    targetConc = activeConcs[0] || (S.concursos && S.concursos[0]) || null;
  }
  if (
    !targetConc ||
    !targetConc.disciplines ||
    targetConc.disciplines.length === 0
  ) {
    return [];
  }

  const kanban = computeConcursoTemperatures(targetConc.id);
  const tempMap = new Map(); // discId -> 'hot' | 'warm' | 'cold'
  const tempPriorityMap = new Map(); // discId -> priority index (lower = higher priority in review)

  // Kanban cold priority: cold disciplines first in reverse cycle order, then warm, then hot
  kanban.cold.forEach((d, idx) => {
    tempMap.set(d.id, "cold");
    tempPriorityMap.set(d.id, idx);
  });
  kanban.warm.forEach((d, idx) => {
    tempMap.set(d.id, "warm");
    tempPriorityMap.set(d.id, 100 + idx);
  });
  kanban.hot.forEach((d, idx) => {
    tempMap.set(d.id, "hot");
    tempPriorityMap.set(d.id, 200 + idx);
  });

  const revisaoCfg = S.revisaoConfig || {};
  const weights = revisaoCfg.weights || {
    urgency: 0.5,
    difficulty: 0.3,
    relevance: 0.2,
  };
  const tempFilters = revisaoCfg.filterTemperatures || {
    hot: 0.0,
    warm: 0.1,
    cold: 1.0,
  };
  const reqRet = revisaoCfg.requestRetention || 0.9;
  const maxDays = revisaoCfg.maxDaysPerDiscipline || 7;

  // Calculate total questions across all disciplines in the concurso for proportional weight
  let totalQuestions = 0;
  targetConc.disciplines.forEach((d) => {
    if (d.questionCount != null && d.questionCount > 0)
      totalQuestions += d.questionCount;
  });

  const candidates = [];

  targetConc.disciplines.forEach((disc) => {
    const temp = tempMap.get(disc.id) || "cold";
    const Fi =
      tempFilters[temp] ?? (temp === "hot" ? 0.0 : temp === "warm" ? 0.1 : 1.0);
    const coldPriority = tempPriorityMap.get(disc.id) ?? 999;

    // Relevance (R_i)
    let Ri = 0.2;
    if (disc.weight != null && disc.weight > 0) {
      Ri = Math.min(disc.weight / 100, 1.0);
    } else if (disc.questionCount != null && totalQuestions > 0) {
      Ri = Math.min(disc.questionCount / totalQuestions, 1.0);
    } else {
      Ri = 1.0 / (targetConc.disciplines.length || 1);
    }
    // Eliminatory bonus (+20%)
    if (disc.tags?.includes("eliminatoria") || disc.metadata?.isEliminatory) {
      Ri = Math.min(Ri * 1.2, 1.0);
    }
    Ri = Math.max(0.05, Ri);

    const subjects = disc.subjects || [];
    // Mapeamento de hierarquia: identifica quais assuntos possuem subtópicos
    const parentSubjectIds = new Set(
      subjects.map((s) => s.parentId).filter(Boolean),
    );
    const subjectMap = new Map(subjects.map((s) => [s.id, s]));

    subjects.forEach((sub, subIdx) => {
      // REGRA DE HIERARQUIA:
      // Se um assunto tem subtópicos, o sistema de revisão agenda cada subtópico individualmente
      // e NÃO o assunto pai por inteiro. Somente se o assunto NÃO tiver subtópicos ele é agendado diretamente.
      if (parentSubjectIds.has(sub.id)) return;

      const isPriority = Boolean(sub.isPriority);
      if (queueType === "normal" && isPriority) return;
      if (queueType === "priority" && !isPriority) return;

      // FSRS Retrievability
      const Rfsrs = computeRetrievabilityToday(sub.fsrs, todayStr);

      // Subject specific weight modifier
      let subRi = Ri;
      if (sub.weight != null && sub.weight > 0) {
        const subWeightFactor = sub.weight / 100;
        subRi = Math.min(Math.max(Ri * (0.5 + subWeightFactor), 0.05), 1.0);
      }

      // Difficulty (D_i)
      let Di = 0.3; // default baseline 30%
      if (sub.metrics?.totalQuestions > 0) {
        Di =
          (sub.metrics.totalQuestions - sub.metrics.correctQuestions) /
          sub.metrics.totalQuestions;
      } else if (sub.difficultyBaseline === "easy") {
        Di = 0.15;
      } else if (sub.difficultyBaseline === "hard") {
        Di = 0.7;
      } else if (sub.fsrs?.difficulty > 0) {
        Di = sub.fsrs.difficulty / 10;
      }
      Di = Math.min(Math.max(Di, 0.0), 1.0);

      // Urgency (U_i)
      let Ui = Math.pow(1 - Rfsrs, 2);
      let deltaDays = 0;
      let lastDateStr = sub.fsrs?.lastReview;
      if (!lastDateStr && sub.studiedDates && sub.studiedDates.length > 0) {
        lastDateStr = sub.studiedDates[sub.studiedDates.length - 1];
      }

      if (lastDateStr) {
        const lastD = new Date(lastDateStr);
        const todayD = new Date(todayStr);
        deltaDays = Math.max(
          0,
          Math.floor((todayD - lastD) / (1000 * 60 * 60 * 24)),
        );
        const timeFactor = Math.pow(deltaDays / maxDays, 2);
        Ui = Math.max(Ui, Math.min(timeFactor, 2.0));
      } else {
        // Never studied: moderate baseline urgency
        Ui = Math.max(Ui, 0.15);
      }

      // Final Score calculation based on group mode
      const isGeneralMode = targetConc.mode === "general";
      let score = 0;

      if (isGeneralMode) {
        // MODO GERAL / LIVRE: 40% Dificuldade + 60% Urgência FSRS (Foco Biológico, sem pesos de edital)
        const wDiff = 0.4;
        const wUrg = 0.6;
        score = parseFloat((wDiff * Di + wUrg * Ui).toFixed(4));
      } else {
        // MODO CONCURSO / VESTIBULAR: Fi * [ w1 * subRi + w2 * Di + w3 * Ui ]
        const w1 = weights.relevance ?? 0.2;
        const w2 = weights.difficulty ?? 0.3;
        const w3 = weights.urgency ?? 0.5;
        score = parseFloat((Fi * (w1 * subRi + w2 * Di + w3 * Ui)).toFixed(4));
      }

      // Next Review formatting and delta with complete resilience
      let daysUntilNextReview = null;
      let nextReviewDateStr = null;
      let nextReviewFormatted = "Novo / Não revisado";

      // Auto-populate / repair nextReview if missing or if <= lastReview (due to old sync bug)
      if (sub.fsrs?.lastReview) {
        const lastClean = String(sub.fsrs.lastReview).split("T")[0];
        if (!sub.fsrs.nextReview || sub.fsrs.nextReview <= lastClean) {
          const daysToAdd = Math.max(1, Math.round(sub.fsrs.scheduledDays || sub.fsrs.stability || 1));
          const nextD = new Date(lastClean + "T12:00:00");
          nextD.setDate(nextD.getDate() + daysToAdd);
          sub.fsrs.nextReview = nextD.toISOString().slice(0, 10);
        }
      } else if (!sub.fsrs?.nextReview) {
        if (sub.fsrs?.dueDate) {
          sub.fsrs.nextReview = String(sub.fsrs.dueDate).split("T")[0];
        } else if (sub.studiedDates && sub.studiedDates.length > 0) {
          const lastStudied = String(sub.studiedDates[sub.studiedDates.length - 1]).split("T")[0];
          const nextD = new Date(lastStudied + "T12:00:00");
          nextD.setDate(nextD.getDate() + 1);
          sub.fsrs.nextReview = nextD.toISOString().slice(0, 10);
        }
      }

      if (sub.fsrs?.nextReview) {
        try {
          const cleanDateStr = String(sub.fsrs.nextReview).split("T")[0];
          nextReviewDateStr = cleanDateStr;
          const nextD = new Date(cleanDateStr + "T00:00:00");
          const todayD = new Date(todayStr + "T00:00:00");
          const diff = Math.round(
            (nextD.getTime() - todayD.getTime()) / (1000 * 60 * 60 * 24),
          );
          daysUntilNextReview = isNaN(diff) ? null : diff;

          const parts = cleanDateStr.split("-");
          const brDate =
            parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : cleanDateStr;

          if (daysUntilNextReview !== null) {
            if (daysUntilNextReview < 0) {
              nextReviewFormatted = `${brDate} (${Math.abs(daysUntilNextReview)}d atrasado)`;
            } else if (daysUntilNextReview === 0) {
              nextReviewFormatted = `${brDate} (Hoje)`;
            } else if (daysUntilNextReview === 1) {
              nextReviewFormatted = `${brDate} (Amanhã)`;
            } else {
              nextReviewFormatted = `${brDate} (em ${daysUntilNextReview}d)`;
            }
          } else {
            nextReviewFormatted = brDate;
          }
        } catch (e) {
          nextReviewFormatted = "Agendado";
        }
      } else if (sub.studiedDates && sub.studiedDates.length > 0) {
        nextReviewFormatted = "Pendente de agendamento";
      }

      const isDue = Boolean(
        !sub.fsrs?.lastReview ||
        (daysUntilNextReview !== null && daysUntilNextReview <= 0) ||
        Rfsrs < reqRet,
      );

      const parentSub = sub.parentId ? subjectMap.get(sub.parentId) : null;

      candidates.push({
        concursoId: targetConc.id,
        concursoName: targetConc.name,
        concursoMode: targetConc.mode || "exam",
        disciplineId: disc.id,
        disciplineName: disc.name,
        disciplineOrder: disc.order ?? 0,
        disciplineWeight: disc.weight,
        disciplineTags: disc.tags || [],
        subjectId: sub.id,
        subjectName: sub.name,
        subjectOrder: sub.order ?? subIdx,
        subjectTags: sub.tags || [],
        parentId: sub.parentId || null,
        parentSubjectName: parentSub ? parentSub.name : null,
        isPriority,
        temperature: temp,
        temperatureFactor: Fi,
        coldPriority,
        relevance: Ri,
        difficulty: isNaN(Di) ? 0.3 : Di,
        retrievability: isNaN(Rfsrs) ? 1.0 : Rfsrs,
        urgency: isNaN(Ui) ? 0.5 : Ui,
        score: isNaN(score) ? 0 : score,
        fsrs: sub.fsrs || createDefaultFSRSData(),
        metrics: sub.metrics || {
          totalQuestions: 0,
          correctQuestions: 0,
          errorRate: 0.0,
        },
        lastDate: lastDateStr,
        deltaDays,
        nextReview: sub.fsrs?.nextReview || nextReviewDateStr || null,
        lastReview: sub.fsrs?.lastReview || null,
        daysUntilNextReview,
        nextReviewFormatted,
        isDue,
      });
    });
  });

  // Sort descending by score. In tie-break: highest urgency first, highest relevance, then cold Kanban priority
  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.urgency !== a.urgency) return b.urgency - a.urgency;
    if (b.relevance !== a.relevance) return b.relevance - a.relevance;
    return a.coldPriority - b.coldPriority;
  });

  return candidates;
}

/**
 * Returns the top recommendations for today's review session
 */
export function getTodayRecommendations(
  concursoId = null,
  queueType = "normal",
  todayStr = new Date().toISOString().slice(0, 10),
) {
  const all = computePapireiScores(concursoId, todayStr, queueType) || [];
  const todayCandidates = all.filter((c) => c && c.isDue);
  const futureCandidates = all.filter((c) => c && !c.isDue);

  return {
    primary:
      todayCandidates.length > 0
        ? todayCandidates[0]
        : all.length > 0
          ? all[0]
          : null,
    secondary:
      todayCandidates.length > 1
        ? todayCandidates[1]
        : todayCandidates.length === 0 && all.length > 1
          ? all[1]
          : null,
    todayCandidates,
    futureCandidates,
    all,
    totalCount: all.length,
    dueCount: todayCandidates.length,
  };
}

/**
 * Get count of normal and priority subjects for a concurso
 */
export function getQueueCounts(concursoId = null) {
  let targetConc = null;
  if (concursoId) targetConc = getConcursoById(concursoId);
  if (!targetConc) {
    const activeConcs = getActiveConcursos();
    targetConc = activeConcs[0] || (S.concursos && S.concursos[0]) || null;
  }
  if (!targetConc || !targetConc.disciplines)
    return { normal: 0, priority: 0, total: 0 };
  let normal = 0;
  let priority = 0;
  targetConc.disciplines.forEach((d) => {
    const subjects = d.subjects || [];
    const parentIds = new Set(subjects.map((s) => s.parentId).filter(Boolean));
    subjects.forEach((s) => {
      // Ignora assuntos pais que foram subdivididos em subtópicos
      if (parentIds.has(s.id)) return;
      if (s.isPriority) priority++;
      else normal++;
    });
  });
  return { normal, priority, total: normal + priority };
}

/**
 * Set priority flag for a single subject
 */
export function setSubjectPriority(
  concursoId,
  disciplineId,
  subjectId,
  isPriority,
) {
  const conc = getConcursoById(concursoId);
  if (!conc) return false;
  const disc = (conc.disciplines || []).find((d) => d.id === disciplineId);
  if (!disc) return false;
  const sub = (disc.subjects || []).find((s) => s.id === subjectId);
  if (!sub) return false;
  sub.isPriority = Boolean(isPriority);
  persist();
  return true;
}

/**
 * Batch update priority subjects for a concurso
 */
export function batchSetSubjectsPriority(concursoId, prioritySubjectIdsSet) {
  const conc = getConcursoById(concursoId);
  if (!conc) return false;
  (conc.disciplines || []).forEach((disc) => {
    (disc.subjects || []).forEach((sub) => {
      sub.isPriority = prioritySubjectIdsSet.has(sub.id);
    });
  });
  persist();
  return true;
}

/**
 * Checks if today is an active Lei Seca day in the current study cycle
 */
export function isTodayLeiSeca(
  todayStr = new Date().toISOString().slice(0, 10),
) {
  const cc = S.customCycle;
  if (!cc || !cc.active || !cc.leiSeca) return false;
  let segments = cc.leiSecaSegments;
  if (!segments || segments.length === 0) {
    if (!cc.leiSecaStartDate) return false;
    segments = [
      {
        startDate: cc.leiSecaStartDate,
        startsWithStudy: cc.leiSecaStartsWithStudy !== false,
      },
    ];
  }
  let currentSegment = null;
  for (let i = 0; i < segments.length; i++) {
    if (segments[i].startDate <= todayStr) {
      currentSegment = segments[i];
    } else {
      break;
    }
  }
  if (!currentSegment) return false;
  const ref = new Date(currentSegment.startDate + "T00:00:00");
  const target = new Date(todayStr + "T00:00:00");
  const diffDays = Math.round((target - ref) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) return false;
  const isEvenDay = diffDays % 2 === 0;
  return currentSegment.startsWithStudy ? !isEvenDay : isEvenDay;
}

/**
 * Record a completed subject review session with FSRS rating and question statistics
 */
export function recordSubjectReview(
  concursoId,
  disciplineId,
  subjectId,
  rating,
  questionStats = null,
  todayStr = new Date().toISOString().slice(0, 10),
  timeSeconds = 0,
) {
  const conc = getConcursoById(concursoId);
  if (!conc) return { success: false, message: "Concurso não encontrado" };

  const disc = (conc.disciplines || []).find((d) => d.id === disciplineId);
  if (!disc) return { success: false, message: "Disciplina não encontrada" };

  const subject = (disc.subjects || []).find((s) => s.id === subjectId);
  if (!subject) return { success: false, message: "Assunto não encontrado" };

  const reqRet = S.revisaoConfig?.requestRetention || 0.9;

  // Run FSRS scheduling
  subject.fsrs = scheduleReview(subject.fsrs, rating, todayStr, reqRet);

  // Update question metrics if provided
  const total = Number(questionStats?.total) || 0;
  const correct = Number(questionStats?.correct) || 0;

  if (!subject.metrics) {
    subject.metrics = {
      totalQuestions: 0,
      correctQuestions: 0,
      errorRate: 0.0,
      totalMinutes: 0,
      lastStudiedType: "review",
    };
  }

  if (questionStats && total > 0) {
    subject.metrics.totalQuestions += total;
    subject.metrics.correctQuestions += correct;
    if (subject.metrics.totalQuestions > 0) {
      subject.metrics.errorRate =
        (subject.metrics.totalQuestions - subject.metrics.correctQuestions) /
        subject.metrics.totalQuestions;
    }
    subject.metrics.lastStudiedType = "review";

    // If specific errors were provided, add to Caderno de Erros
    if (questionStats.errors && Array.isArray(questionStats.errors)) {
      if (!S.erros) S.erros = [];
      questionStats.errors.forEach((err) => {
        if (err && (err.titulo || err.text)) {
          S.erros.push({
            disc: disc.name,
            assunto: subject.name,
            titulo: err.titulo || err.text,
            obs: err.obs || "",
            date: new Date().toLocaleDateString("pt-BR"),
          });
        }
      });
    }
  }

  // Medição e agregação de tempo de estudo
  const durationSec = Math.max(0, Number(timeSeconds) || 0);
  const durationMin = Number((durationSec / 60).toFixed(2));
  if (durationSec > 0) {
    subject.metrics.totalMinutes = Number(
      ((Number(subject.metrics.totalMinutes) || 0) + durationMin).toFixed(2),
    );
  }

  // Gera registro individual na série temporal (1 : N) para a tabela study_sessions
  const errRate = total > 0 ? (total - correct) / total : 0.0;
  const sessionRecord = {
    id: crypto.randomUUID(),
    assuntoId: subject.id,
    disciplinaId: disc.id,
    sessionType: "review",
    durationMinutes: durationMin,
    durationSeconds: durationSec,
    rating: Number(rating) || 3,
    questionsTotal: total,
    questionsCorrect: correct,
    errorRate: Number(errRate.toFixed(4)),
    notes: "",
    completedAt: new Date().toISOString(),
  };

  if (!Array.isArray(S.studySessions)) S.studySessions = [];
  S.studySessions.unshift(sessionRecord);

  // Ensure today's date is tracked in studiedDates
  if (!subject.studiedDates) subject.studiedDates = [];
  if (!subject.studiedDates.includes(todayStr)) {
    subject.studiedDates.push(todayStr);
  }

  persist();
  return {
    success: true,
    subject,
    fsrs: subject.fsrs,
    session: sessionRecord,
  };
}

/**
 * Registra uma sessão de estudo avulsa/manual (ex: teoria ou estudo passado)
 */
export function recordManualStudySession(
  concursoId,
  disciplineId,
  subjectId,
  sessionData,
) {
  const conc = getConcursoById(concursoId);
  if (!conc) return { success: false, message: "Concurso não encontrado" };

  const disc = (conc.disciplines || []).find((d) => d.id === disciplineId);
  if (!disc) return { success: false, message: "Disciplina não encontrada" };

  const subject = (disc.subjects || []).find((s) => s.id === subjectId);
  if (!subject) return { success: false, message: "Assunto não encontrado" };

  const durationMin = Math.max(0, Number(sessionData.durationMinutes) || 0);
  const totalQ = Math.max(0, Number(sessionData.questionsTotal) || 0);
  const correctQ = Math.min(totalQ, Math.max(0, Number(sessionData.questionsCorrect) || 0));
  const errRate = totalQ > 0 ? (totalQ - correctQ) / totalQ : 0.0;

  if (!subject.metrics) {
    subject.metrics = {
      totalQuestions: 0,
      correctQuestions: 0,
      errorRate: 0.0,
      totalMinutes: 0,
      lastStudiedType: sessionData.sessionType || "theory",
    };
  }

  subject.metrics.totalQuestions += totalQ;
  subject.metrics.correctQuestions += correctQ;
  if (subject.metrics.totalQuestions > 0) {
    subject.metrics.errorRate =
      (subject.metrics.totalQuestions - subject.metrics.correctQuestions) /
      subject.metrics.totalQuestions;
  }
  subject.metrics.totalMinutes = Number(
    ((Number(subject.metrics.totalMinutes) || 0) + durationMin).toFixed(2),
  );
  subject.metrics.lastStudiedType = sessionData.sessionType || "theory";

  const sessionRecord = {
    id: crypto.randomUUID(),
    assuntoId: subject.id,
    disciplinaId: disc.id,
    sessionType: sessionData.sessionType || "theory",
    durationMinutes: durationMin,
    durationSeconds: Math.round(durationMin * 60),
    rating: sessionData.rating !== undefined ? Number(sessionData.rating) : null,
    questionsTotal: totalQ,
    questionsCorrect: correctQ,
    errorRate: Number(errRate.toFixed(4)),
    notes: sessionData.notes || "",
    completedAt: sessionData.completedAt ? new Date(sessionData.completedAt).toISOString() : new Date().toISOString(),
  };

  if (!Array.isArray(S.studySessions)) S.studySessions = [];
  S.studySessions.unshift(sessionRecord);

  const dateStr = sessionRecord.completedAt.slice(0, 10);
  if (!subject.studiedDates) subject.studiedDates = [];
  if (!subject.studiedDates.includes(dateStr)) {
    subject.studiedDates.push(dateStr);
  }

  persist();
  return { success: true, subject, session: sessionRecord };
}

/**
 * Revert a subject review using a previously captured snapshot
 */
export function undoSubjectReview(
  concursoId,
  disciplineId,
  subjectId,
  snapshot,
) {
  if (!snapshot)
    return { success: false, message: "Nenhum snapshot de revisão disponível" };

  const conc = getConcursoById(concursoId);
  if (!conc) return { success: false, message: "Concurso não encontrado" };

  const disc = (conc.disciplines || []).find((d) => d.id === disciplineId);
  if (!disc) return { success: false, message: "Disciplina não encontrada" };

  const subject = (disc.subjects || []).find((s) => s.id === subjectId);
  if (!subject) return { success: false, message: "Assunto não encontrado" };

  subject.fsrs = JSON.parse(JSON.stringify(snapshot.fsrs || {}));
  subject.metrics = snapshot.metrics
    ? JSON.parse(JSON.stringify(snapshot.metrics))
    : null;
  subject.studiedDates = snapshot.studiedDates
    ? [...snapshot.studiedDates]
    : [];

  if (snapshot.sessionId && Array.isArray(S.studySessions)) {
    S.studySessions = S.studySessions.filter((s) => s.id !== snapshot.sessionId);
  }

  persist();
  return { success: true, subject, fsrs: subject.fsrs };
}

// ══════════════════════════════════════════════
// EXPORT / IMPORT
// ══════════════════════════════════════════════

export function exportData() {
  const now = new Date();
  if (!S.backupSettings) {
    S.backupSettings = { enabled: true, lastBackupTime: null };
  }
  S.backupSettings.lastBackupTime = now.toISOString();
  saveState(S);

  const data = JSON.stringify(S, null, 2);
  const blob = new Blob([data], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  a.download = `papirei_backup_${dateStr}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function importData(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        let data = JSON.parse(e.target.result);
        let merged = Object.assign(createDefaultState(), data);
        // Run migration on imported data
        merged = migrateToNewFormat(merged);
        // Ensure all IDs are valid UUIDs and all cross-references are linked
        merged = ensureValidUUIDs(merged);
        // Normalize state structures
        merged = normalizeState(merged);
        replaceState(merged);
        persist();

        // If logged in, perform full cloud sync immediately so the database is guaranteed to have the imported data
        const user = getCurrentUser();
        if (user) {
          try {
            await syncStateToCloud(user, merged);
          } catch (cloudErr) {
            console.warn("[Import] Falha na sincronização imediata com o Supabase:", cloudErr);
          }
        }

        resolve(merged);
      } catch (err) {
        reject(new Error("Arquivo JSON inválido: " + err.message));
      }
    };
    reader.onerror = () => reject(new Error("Erro ao ler arquivo"));
    reader.readAsText(file);
  });
}

// ══════════════════════════════════════════════
// TAGS SYSTEM UTILITIES
// ══════════════════════════════════════════════

export function getAllTags() {
  const tagMap = new Map();

  (S.concursos || []).forEach((conc) => {
    (conc.disciplines || []).forEach((disc) => {
      (disc.tags || []).forEach((rawTag) => {
        const tag = rawTag.trim();
        if (!tag) return;
        const entry = tagMap.get(tag) || {
          name: tag,
          totalCount: 0,
          disciplineCount: 0,
          subjectCount: 0,
        };
        entry.totalCount++;
        entry.disciplineCount++;
        tagMap.set(tag, entry);
      });

      (disc.subjects || []).forEach((sub) => {
        (sub.tags || []).forEach((rawTag) => {
          const tag = rawTag.trim();
          if (!tag) return;
          const entry = tagMap.get(tag) || {
            name: tag,
            totalCount: 0,
            disciplineCount: 0,
            subjectCount: 0,
          };
          entry.totalCount++;
          entry.subjectCount++;
          tagMap.set(tag, entry);
        });
      });
    });
  });

  return Array.from(tagMap.values()).sort(
    (a, b) => b.totalCount - a.totalCount || a.name.localeCompare(b.name),
  );
}

export function setDisciplineTags(concId, discId, tags = []) {
  const conc = getConcursoById(concId);
  if (!conc) return;
  const disc = (conc.disciplines || []).find((d) => d.id === discId);
  if (!disc) return;
  disc.tags = Array.from(new Set(tags.map((t) => t.trim()).filter(Boolean)));
  persist();
}

export function setSubjectTags(concId, discId, subId, tags = []) {
  const conc = getConcursoById(concId);
  if (!conc) return;
  const disc = (conc.disciplines || []).find((d) => d.id === discId);
  if (!disc) return;
  const sub = (disc.subjects || []).find((s) => s.id === subId);
  if (!sub) return;
  sub.tags = Array.from(new Set(tags.map((t) => t.trim()).filter(Boolean)));
  persist();
}
