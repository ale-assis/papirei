/* ═══════════════════════════════════════════════
   PAPIREI — State Management
   ═══════════════════════════════════════════════ */

import {
  createDefaultFSRSData,
  computeRetrievabilityToday,
  scheduleReview,
  previewIntervals,
  forgettingCurve,
  DEFAULT_FSRS_WEIGHTS,
  RATING,
  STATE,
  setFSRSEngine,
  getActiveFSRSEngine,
  extractTrainingDataset,
  computeLoss,
  optimizeParameters,
  getConfidenceLevel,
  getMonthlyRecalibrationStatus,
  formatCalibrationDate,
} from "./fsrs.js";
import { getCurrentUser } from "./services/authService.js";
import { debouncedSyncToCloud, syncStateToCloud, deleteStudySessionFromCloud, updateStudySessionInCloud } from "./services/cloudStorageService.js";

export {
  RATING,
  STATE,
  previewIntervals,
  forgettingCurve,
  DEFAULT_FSRS_WEIGHTS,
  setFSRSEngine,
  getActiveFSRSEngine,
  extractTrainingDataset,
  computeLoss,
  optimizeParameters,
  getConfidenceLevel,
  getMonthlyRecalibrationStatus,
  formatCalibrationDate,
};

const STORAGE_KEY = "papirei_v1";
const OLD_STORAGE_KEY = "cronos_v1";

export const STATE_VERSION = 1;

// Dirty tracking para sincronização delta do FSRS
const _dirtyFSRSSubjects = new Set();

export function markSubjectFSRSDirty(subjectId) {
  if (subjectId) _dirtyFSRSSubjects.add(subjectId);
}

export function getDirtyFSRSSubjects() {
  return _dirtyFSRSSubjects;
}

export function clearDirtyFSRSSubjects() {
  _dirtyFSRSSubjects.clear();
}

// Backup integration (lazy-loaded to avoid circular imports)
let _notifyBackupChange = null;

export function setBackupNotifier(fn) {
  _notifyBackupChange = fn;
}

export const DEFAULT_DASHBOARD_LAYOUT = {
  widgets: [
    { id: "metric-cycle", visible: true, colSpan: 3, rowSpan: 1 },
    { id: "metric-disciplines", visible: true, colSpan: 3, rowSpan: 1 },
    { id: "metric-time", visible: true, colSpan: 3, rowSpan: 1 },
    { id: "metric-streak", visible: true, colSpan: 3, rowSpan: 1 },
    { id: "chart-weekly-hours", visible: true, colSpan: 7, rowSpan: 2 },
    { id: "chart-discipline-dist", visible: true, colSpan: 5, rowSpan: 2 },
    { id: "card-performance", visible: true, colSpan: 4, rowSpan: 2 },
    { id: "card-discipline-status", visible: true, colSpan: 4, rowSpan: 2 },
    { id: "card-upcoming-activities", visible: true, colSpan: 4, rowSpan: 2 },
    { id: "card-cycle-goals", visible: true, colSpan: 4, rowSpan: 2 },
    { id: "card-quote", visible: true, colSpan: 3, rowSpan: 2 },
    { id: "card-heatmap", visible: true, colSpan: 5, rowSpan: 2 },
  ],
};

function createDefaultState() {
  return {
    _stateVersion: STATE_VERSION,
    _lastLocalModifiedAt: null,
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
      templates: [
        {
          id: "default",
          name: "Template Padrão",
          isDefault: true,
          slotMinutes: 40,
          requestRetention: 0.9,
          maxInterval: 365,
          fsrsWeights: [...DEFAULT_FSRS_WEIGHTS],
          weights: {
            urgency: 0.5,
            difficulty: 0.3,
            relevance: 0.2,
          },
          filterTemperatures: {
            hot: 0.0,
            warm: 0.1,
            cold: 1.0,
          },
          optimizedAt: null,
          optimizerStats: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        {
          id: "tpl_teste",
          name: "Template Teste",
          isDefault: false,
          slotMinutes: 40,
          requestRetention: 0.9,
          maxInterval: 365,
          fsrsWeights: [...DEFAULT_FSRS_WEIGHTS],
          weights: {
            urgency: 0.5,
            difficulty: 0.3,
            relevance: 0.2,
          },
          filterTemperatures: {
            hot: 0.0,
            warm: 0.1,
            cold: 1.0,
          },
          optimizedAt: null,
          optimizerStats: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
      activeTemplateId: "tpl_teste",
      slotMinutes: 40, // Legado / compatibilidade
      maxSubjectsPerDay: 1, // 1 ou 2 assuntos
      allowExtend: true, // Possibilidade de estender para um 2º assunto
      requestRetention: 0.9, // Legado / compatibilidade
      maxInterval: 365, // Legado / compatibilidade
      fsrsWeights: [...DEFAULT_FSRS_WEIGHTS], // Legado / compatibilidade
      fsrsEngine: "v6", // Motor FSRS ativo ('v6' | 'v5_legacy')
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
      dayRolloverHour: 4, // Horário de início do novo dia de estudo (padrão: 4h da manhã)
    },

    // ── Início do Dia de Estudo (04:00 da manhã por padrão) ──
    dayRolloverHour: 4,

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

    // ── Preferência de exibição da barra de progresso da sidebar ('cycle' | 'block') ──
    sidebarProgressMode: "cycle",

    // ── Layout e customização do Dashboard (Drag & Drop, tamanhos e visibilidade) ──
    dashboardLayout: JSON.parse(JSON.stringify(DEFAULT_DASHBOARD_LAYOUT)),

    // ── Mensagens customizáveis do Dashboard ──
    dashboardFocusMessage: "Constância vence talento.",
    dashboardMotivationalQuote: {
      text: "Pequenos passos diários produzem grandes resultados.",
      author: "Papirei",
    },

    // ── Cor da Consistência de Estudo (Heatmap) ──
    dashboardHeatmapColor: "#f59e0b",

    // ── Data e Fase da Prova (Dashboard) ──
    targetExamDate: null,
    targetExamPhase: "pos_edital", // "pre_edital" | "pos_edital"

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

// ── Study Date & Rollover Helpers ──
let _currentRolloverHour = 4;

/**
 * Retorna a data de estudo efetiva considerando o horário de rollover configurado (padrão: 4h da manhã).
 * Se a hora local for menor que rolloverHour, ela ainda pertence ao dia de estudo anterior.
 */
export function getStudyDate(d = new Date(), rolloverHour = null) {
  const h =
    rolloverHour !== null && rolloverHour !== undefined
      ? Number(rolloverHour)
      : _currentRolloverHour;
  const dateObj = d instanceof Date ? new Date(d.getTime()) : new Date(d);
  if (isNaN(dateObj.getTime())) return new Date();
  if (dateObj.getHours() < h) {
    dateObj.setDate(dateObj.getDate() - 1);
  }
  return dateObj;
}

/**
 * Retorna a data de estudo efetiva no formato ISO 'YYYY-MM-DD' considerando o fuso local e o rollover.
 */
export function getStudyDateISO(d = new Date(), rolloverHour = null) {
  const target = getStudyDate(d, rolloverHour);
  const y = target.getFullYear();
  const m = String(target.getMonth() + 1).padStart(2, "0");
  const day = String(target.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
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

export function normalizeState(state) {
  if (!state) state = createDefaultState();

  // Versionamento e integridade estrutural básica
  if (!state._stateVersion) state._stateVersion = STATE_VERSION;
  if (state._lastLocalModifiedAt === undefined) state._lastLocalModifiedAt = null;
  if (!Array.isArray(state.concursos)) state.concursos = [];
  if (!Array.isArray(state.blocks)) state.blocks = [];
  if (!Array.isArray(state.studySessions)) state.studySessions = [];
  if (!Array.isArray(state.redacaoSessions)) state.redacaoSessions = [];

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

  // Ensure revisaoConfig and templates exist with all defaults
  if (!state.revisaoConfig) {
    state.revisaoConfig = { ...def.revisaoConfig };
  } else {
    state.revisaoConfig = Object.assign(
      { ...def.revisaoConfig },
      state.revisaoConfig,
    );
  }

  // Ensure dayRolloverHour is initialized and synchronized
  if (typeof state.dayRolloverHour !== "number") {
    state.dayRolloverHour =
      typeof state.revisaoConfig?.dayRolloverHour === "number"
        ? state.revisaoConfig.dayRolloverHour
        : 4;
  }
  if (typeof state.revisaoConfig.dayRolloverHour !== "number") {
    state.revisaoConfig.dayRolloverHour = state.dayRolloverHour;
  }
  _currentRolloverHour = state.dayRolloverHour;

  // Ensure templates array exists and contains both default and test templates
  if (!Array.isArray(state.revisaoConfig.templates) || state.revisaoConfig.templates.length === 0) {
    const templateTeste = {
      id: "tpl_teste",
      name: "Template Teste",
      isDefault: false,
      slotMinutes: Number(state.revisaoConfig.slotMinutes) || 40,
      requestRetention: Number(state.revisaoConfig.requestRetention) || 0.9,
      maxInterval: Number(state.revisaoConfig.maxInterval) || 365,
      fsrsWeights:
        Array.isArray(state.revisaoConfig.fsrsWeights) && state.revisaoConfig.fsrsWeights.length === 21
          ? [...state.revisaoConfig.fsrsWeights]
          : [...DEFAULT_FSRS_WEIGHTS],
      weights: state.revisaoConfig.weights || { urgency: 0.5, difficulty: 0.3, relevance: 0.2 },
      filterTemperatures: state.revisaoConfig.filterTemperatures || { hot: 0.0, warm: 0.1, cold: 1.0 },
      optimizedAt: state.revisaoConfig.optimizedAt || null,
      optimizerStats: state.revisaoConfig.optimizerStats || null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const defaultTemplate = {
      id: "default",
      name: "Template Padrão",
      isDefault: true,
      slotMinutes: 40,
      requestRetention: 0.9,
      maxInterval: 365,
      fsrsWeights: [...DEFAULT_FSRS_WEIGHTS],
      weights: { urgency: 0.5, difficulty: 0.3, relevance: 0.2 },
      filterTemperatures: { hot: 0.0, warm: 0.1, cold: 1.0 },
      optimizedAt: null,
      optimizerStats: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    state.revisaoConfig.templates = [defaultTemplate, templateTeste];
    state.revisaoConfig.activeTemplateId = "tpl_teste";

    // Set initial disciplines to use "tpl_teste" so their current study flow continues
    (state.concursos || []).forEach((c) => {
      (c.disciplines || []).forEach((d) => {
        if (!d.revisaoTemplateId || d.revisaoTemplateId === "default") {
          d.revisaoTemplateId = "tpl_teste";
        }
      });
    });
  } else {
    // Check if "Template Teste" (tpl_teste) already exists. If not, separate current custom settings into "Template Teste" and reset "default" to factory standards
    const hasTplTeste = state.revisaoConfig.templates.some((t) => t.id === "tpl_teste");
    if (!hasTplTeste) {
      const currentTpl = state.revisaoConfig.templates.find((t) => t.id === "default") || state.revisaoConfig.templates[0];
      const templateTeste = {
        id: "tpl_teste",
        name: "Template Teste",
        isDefault: false,
        slotMinutes: Number(currentTpl?.slotMinutes ?? state.revisaoConfig?.slotMinutes) || 40,
        requestRetention: Number(currentTpl?.requestRetention ?? state.revisaoConfig?.requestRetention) || 0.9,
        maxInterval: Number(currentTpl?.maxInterval ?? state.revisaoConfig?.maxInterval) || 365,
        fsrsWeights:
          Array.isArray(currentTpl?.fsrsWeights) && currentTpl.fsrsWeights.length === 21
            ? [...currentTpl.fsrsWeights]
            : (Array.isArray(state.revisaoConfig?.fsrsWeights) && state.revisaoConfig.fsrsWeights.length === 21
                ? [...state.revisaoConfig.fsrsWeights]
                : [...DEFAULT_FSRS_WEIGHTS]),
        weights: currentTpl?.weights || state.revisaoConfig?.weights || { urgency: 0.5, difficulty: 0.3, relevance: 0.2 },
        filterTemperatures: currentTpl?.filterTemperatures || state.revisaoConfig?.filterTemperatures || { hot: 0.0, warm: 0.1, cold: 1.0 },
        optimizedAt: currentTpl?.optimizedAt || state.revisaoConfig?.optimizedAt || null,
        optimizerStats: currentTpl?.optimizerStats || state.revisaoConfig?.optimizerStats || null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      // Reset "default" to pure factory defaults
      const defaultTemplate = {
        id: "default",
        name: "Template Padrão",
        isDefault: true,
        slotMinutes: 40,
        requestRetention: 0.9,
        maxInterval: 365,
        fsrsWeights: [...DEFAULT_FSRS_WEIGHTS],
        weights: { urgency: 0.5, difficulty: 0.3, relevance: 0.2 },
        filterTemperatures: { hot: 0.0, warm: 0.1, cold: 1.0 },
        optimizedAt: null,
        optimizerStats: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      const others = state.revisaoConfig.templates.filter((t) => t.id !== "default");
      state.revisaoConfig.templates = [defaultTemplate, templateTeste, ...others];
      state.revisaoConfig.activeTemplateId = "tpl_teste";

      // Assign existing disciplines that were on "default" to "tpl_teste" so their customized study flow continues
      (state.concursos || []).forEach((c) => {
        (c.disciplines || []).forEach((d) => {
          if (!d.revisaoTemplateId || d.revisaoTemplateId === "default") {
            d.revisaoTemplateId = "tpl_teste";
          }
        });
      });
    }

    // Normalize each template structure (only id === "default" is protected default)
    state.revisaoConfig.templates = state.revisaoConfig.templates.map((tpl, idx) => {
      const isDefault = tpl.id === "default";
      return {
        id: tpl.id || (isDefault ? "default" : genId()),
        name: tpl.name || (isDefault ? "Template Padrão" : `Template ${idx + 1}`),
        isDefault: Boolean(isDefault),
        slotMinutes: Number(tpl.slotMinutes) || 40,
        requestRetention: Number(tpl.requestRetention) || 0.9,
        maxInterval: Number(tpl.maxInterval) || 365,
        fsrsWeights:
          Array.isArray(tpl.fsrsWeights) && tpl.fsrsWeights.length === 21
            ? [...tpl.fsrsWeights]
            : [...DEFAULT_FSRS_WEIGHTS],
        weights: tpl.weights || { urgency: 0.5, difficulty: 0.3, relevance: 0.2 },
        filterTemperatures: tpl.filterTemperatures || { hot: 0.0, warm: 0.1, cold: 1.0 },
        optimizedAt: tpl.optimizedAt || null,
        optimizerStats: tpl.optimizerStats || null,
        createdAt: tpl.createdAt || new Date().toISOString(),
        updatedAt: tpl.updatedAt || new Date().toISOString(),
      };
    });
  }

  // Ensure activeTemplateId points to a valid template
  if (
    !state.revisaoConfig.activeTemplateId ||
    !state.revisaoConfig.templates.some((t) => t.id === state.revisaoConfig.activeTemplateId)
  ) {
    const defTpl = state.revisaoConfig.templates.find((t) => t.isDefault) || state.revisaoConfig.templates[0];
    state.revisaoConfig.activeTemplateId = defTpl.id;
  }

  // Synchronize legacy top-level revisaoConfig fields with active template
  const activeTpl =
    state.revisaoConfig.templates.find((t) => t.id === state.revisaoConfig.activeTemplateId) ||
    state.revisaoConfig.templates[0];
  state.revisaoConfig.requestRetention = activeTpl.requestRetention;
  state.revisaoConfig.maxInterval = activeTpl.maxInterval;
  state.revisaoConfig.fsrsWeights = [...activeTpl.fsrsWeights];
  state.revisaoConfig.weights = { ...activeTpl.weights };
  state.revisaoConfig.slotMinutes = activeTpl.slotMinutes;

  if (!state.revisaoConfig.fsrsEngine) {
    state.revisaoConfig.fsrsEngine = "v6";
  }
  setFSRSEngine(state.revisaoConfig.fsrsEngine);

  // Normalize discipline.revisaoTemplateId
  (state.concursos || []).forEach((c) => {
    (c.disciplines || []).forEach((d) => {
      if (!d.revisaoTemplateId) {
        d.revisaoTemplateId = "default";
      }
    });
  });

  if (!Array.isArray(state.studySessions)) {
    state.studySessions = [];
  }

  // Ensure sidebarProgressMode is valid
  if (state.sidebarProgressMode !== "block" && state.sidebarProgressMode !== "cycle") {
    state.sidebarProgressMode = "cycle";
  }

  // Ensure dashboardLayout is valid and complete
  if (!state.dashboardLayout || !Array.isArray(state.dashboardLayout.widgets)) {
    state.dashboardLayout = JSON.parse(JSON.stringify(DEFAULT_DASHBOARD_LAYOUT));
  } else {
    const existingIds = new Set(state.dashboardLayout.widgets.map((w) => w.id));
    DEFAULT_DASHBOARD_LAYOUT.widgets.forEach((defW) => {
      if (!existingIds.has(defW.id)) {
        state.dashboardLayout.widgets.push({ ...defW });
      }
    });
    // Ensure all widgets have valid colSpan and rowSpan
    state.dashboardLayout.widgets.forEach((w) => {
      if (!w.colSpan || typeof w.colSpan !== "number") {
        const def = DEFAULT_DASHBOARD_LAYOUT.widgets.find((dw) => dw.id === w.id);
        w.colSpan = def ? def.colSpan : 4;
      }
      if (!w.rowSpan || typeof w.rowSpan !== "number") {
        const def = DEFAULT_DASHBOARD_LAYOUT.widgets.find((dw) => dw.id === w.id);
        w.rowSpan = def ? def.rowSpan : 2;
      }
    });
  }

  // Ensure dashboardFocusMessage is valid
  if (!state.dashboardFocusMessage || typeof state.dashboardFocusMessage !== "string") {
    state.dashboardFocusMessage = state.dashboardLayout?.focusMessage || "Constância vence talento.";
  }

  // Ensure dashboardMotivationalQuote is valid
  if (!state.dashboardMotivationalQuote || typeof state.dashboardMotivationalQuote !== "object") {
    state.dashboardMotivationalQuote = state.dashboardLayout?.motivationalQuote || {
      text: "Pequenos passos diários produzem grandes resultados.",
      author: "Papirei",
    };
  } else {
    if (!state.dashboardMotivationalQuote.text || typeof state.dashboardMotivationalQuote.text !== "string") {
      state.dashboardMotivationalQuote.text = "Pequenos passos diários produzem grandes resultados.";
    }
    if (state.dashboardMotivationalQuote.author === undefined || state.dashboardMotivationalQuote.author === null) {
      state.dashboardMotivationalQuote.author = "Papirei";
    }
  }

  // Ensure dashboardHeatmapColor is valid
  if (!state.dashboardHeatmapColor || typeof state.dashboardHeatmapColor !== "string") {
    state.dashboardHeatmapColor = state.dashboardLayout?.heatmapColor || "#f59e0b";
  }

  // Ensure targetExamPhase is valid
  if (!state.targetExamPhase || (state.targetExamPhase !== "pre_edital" && state.targetExamPhase !== "pos_edital")) {
    state.targetExamPhase = state.targetExamDate ? "pos_edital" : "pos_edital";
  }

  // Ensure all subjects have fsrs, metrics, and tags initialized, and all disciplines have tags
  const todayStr = getStudyDateISO();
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

        // Saneamento e reparo FSRS:
        // Distingue com precisão assuntos que possuem histórico real de revisões FSRS daqueles que são novos
        const hasRealReviews =
          Number(sub.fsrs.reps || 0) > 0 ||
          (Array.isArray(sub.fsrs.history) && sub.fsrs.history.length > 0);

        if (!hasRealReviews) {
          // Garante que cartões nunca revisados permaneçam rigorosamente no estado NOVO
          sub.fsrs.lastReview = null;
          sub.fsrs.nextReview = null;
          sub.fsrs.stability = 0;
          sub.fsrs.difficulty = 0;
          sub.fsrs.state = STATE.NEW;
          sub.tipo = "novo";
        } else {
          // Para assuntos já revisados, auto-repara nextReview se ausente ou inconsistente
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

  // Auditoria e Saneamento da Fila de Revisão:
  // Garante que apenas assuntos/subtópicos finalizados permaneçam com agendamentos válidos na fila
  cleanupUnfinishedSubjectsFromReviewQueue(state);

  // Reconciliação histórica retroativa de sessões de estudo FSRS & métricas
  reconcileHistoricalStudySessions(state);

  // Auto-cura e sincronização integral do estado FSRS com histórico e sessões
  reconcileFSRSState(state);

  return state;
}

/**
 * Reconciliação retroativa de sessões de estudo:
 * Garante que quaisquer revisões feitas no passado (registradas em sub.fsrs.history,
 * sub.fsrs.lastReview ou sub.metrics) que ainda não possuam uma linha correspondente
 * na coleção studySessions sejam automaticamente convertidas em registros de sessão.
 * Ao fazer deploy em produção ou carregar da nuvem, todas as revisões passadas
 * aparecerão automaticamente nas novas tabelas de Tempo e Questões!
 */
export function reconcileHistoricalStudySessions(state) {
  if (!state || !Array.isArray(state.concursos)) return 0;
  if (!Array.isArray(state.studySessions)) state.studySessions = [];

  let backfilledCount = 0;

  state.concursos.forEach((conc) => {
    (conc.disciplines || []).forEach((disc) => {
      (disc.subjects || []).forEach((sub) => {
        // Mapeia datas já existentes para este assunto para evitar duplicatas
        const existingSessionDates = new Set(
          state.studySessions
            .filter((s) => s.assuntoId === sub.id)
            .map((s) => (s.completedAt ? s.completedAt.slice(0, 10) : ""))
            .filter(Boolean),
        );

        // 1. Reconcilia entradas de fsrs.history
        if (Array.isArray(sub.fsrs?.history) && sub.fsrs.history.length > 0) {
          sub.fsrs.history.forEach((h) => {
            const hDate = h.date ? String(h.date).split("T")[0] : null;
            if (hDate && !existingSessionDates.has(hDate)) {
              const newSession = {
                id: crypto.randomUUID(),
                assuntoId: sub.id,
                disciplinaId: disc.id,
                sessionType: "review",
                durationMinutes: 0,
                durationSeconds: 0,
                rating: Number(h.rating) || 3,
                questionsTotal: 0,
                questionsCorrect: 0,
                errorRate: 0.0,
                notes: "Revisão histórica FSRS",
                completedAt: new Date(hDate + "T12:00:00").toISOString(),
              };
              state.studySessions.push(newSession);
              existingSessionDates.add(hDate);
              backfilledCount++;
            }
          });
        }

        // 2. Se o assunto tem lastReview ou métricas acumuladas mas zero sessões na coleção
        const currentSubSessions = state.studySessions.filter((s) => s.assuntoId === sub.id);
        if (currentSubSessions.length === 0) {
          const fallbackDate = sub.fsrs?.lastReview
            ? String(sub.fsrs.lastReview).split("T")[0]
            : (Array.isArray(sub.studiedDates) && sub.studiedDates.length > 0
              ? String(sub.studiedDates[sub.studiedDates.length - 1]).split("T")[0]
              : null);

          const hasMetrics = (sub.metrics?.totalMinutes || 0) > 0 || (sub.metrics?.totalQuestions || 0) > 0;
          if (fallbackDate || hasMetrics) {
            const dateStr = fallbackDate || new Date().toISOString().slice(0, 10);
            const totalQ = Math.max(0, Number(sub.metrics?.totalQuestions) || 0);
            const correctQ = Math.max(0, Number(sub.metrics?.correctQuestions) || 0);
            const errRate = totalQ > 0 ? (totalQ - correctQ) / totalQ : 0.0;
            const durMin = Math.max(0, Number(sub.metrics?.totalMinutes) || 0);

            const newSession = {
              id: crypto.randomUUID(),
              assuntoId: sub.id,
              disciplinaId: disc.id,
              sessionType: "review",
              durationMinutes: durMin,
              durationSeconds: Math.round(durMin * 60),
              rating: Number(sub.fsrs?.reps) > 0 ? 3 : null,
              questionsTotal: totalQ,
              questionsCorrect: correctQ,
              errorRate: Number(errRate.toFixed(4)),
              notes: "Sessão histórica consolidada",
              completedAt: new Date(dateStr + "T12:00:00").toISOString(),
            };
            state.studySessions.push(newSession);
            existingSessionDates.add(dateStr);
            backfilledCount++;
          }
        }
      });
    });
  });

  if (backfilledCount > 0) {
    state.studySessions.sort((a, b) => {
      const da = new Date(a.completedAt || a.created_at || 0).getTime();
      const db = new Date(b.completedAt || b.created_at || 0).getTime();
      return db - da;
    });
    console.log(`[Papirei] Reconciliação histórica: ${backfilledCount} sessões de revisão retroativas sincronizadas.`);
  }

  return backfilledCount;
}

/**
 * Auto-cura e sincronização integral do motor FSRS:
 * Garante que o estado ativo do cartão FSRS (stability, difficulty, scheduledDays,
 * nextReview, lastReview, retrievability, reps, lapses) reflita fidedignamente
 * a última revisão registrada no histórico (sub.fsrs.history) e na série temporal
 * de sessões de estudo (state.studySessions).
 * Preenche retroativamente datas ausentes de nextReview no histórico e corrige
 * quaisquer descompassos entre a tela de Revisão e a de Gerenciamento do Assunto.
 */
export function reconcileFSRSState(state) {
  if (!state || !Array.isArray(state.concursos)) return 0;
  const todayStr = getStudyDateISO();
  let reconciledCount = 0;

  state.concursos.forEach((conc) => {
    (conc.disciplines || []).forEach((disc) => {
      (disc.subjects || []).forEach((sub) => {
        if (!sub.fsrs) sub.fsrs = createDefaultFSRSData();
        if (!Array.isArray(sub.fsrs.history)) sub.fsrs.history = [];
        if (!Array.isArray(sub.studiedDates)) sub.studiedDates = [];

        // 1. Reconciliação a partir de sub.fsrs.history
        if (sub.fsrs.history.length > 0) {
          // Ordena histórico cronologicamente por data
          sub.fsrs.history.sort((a, b) => {
            const da = a.date ? String(a.date).split("T")[0] : "";
            const db = b.date ? String(b.date).split("T")[0] : "";
            return da.localeCompare(db);
          });

          // Preenche retroativamente nextReview nos itens do histórico se estiver ausente
          sub.fsrs.history.forEach((h) => {
            if (h.date) {
              const hDateClean = String(h.date).split("T")[0];
              if (!sub.studiedDates.includes(hDateClean)) {
                sub.studiedDates.push(hDateClean);
              }
              if (!h.nextReview) {
                const interval = Math.max(1, Math.round(h.scheduledDays || h.stability || 1));
                const nextD = new Date(hDateClean + "T12:00:00");
                nextD.setDate(nextD.getDate() + interval);
                h.nextReview = nextD.toISOString().slice(0, 10);
              }
            }
          });
          sub.studiedDates.sort();

          const lastEntry = sub.fsrs.history[sub.fsrs.history.length - 1];
          const lastHistoryDate = lastEntry.date ? String(lastEntry.date).split("T")[0] : null;
          const currentLastReview = sub.fsrs.lastReview ? String(sub.fsrs.lastReview).split("T")[0] : null;

          // Se a última revisão do histórico for mais recente que sub.fsrs.lastReview,
          // ou se houver discrepância de estabilidade/próxima data entre o cabeçalho e a última revisão feita:
          const isOutdated =
            !currentLastReview ||
            (lastHistoryDate && lastHistoryDate > currentLastReview) ||
            (lastHistoryDate && lastHistoryDate === currentLastReview && (
              Number(sub.fsrs.stability) !== Number(lastEntry.stability) ||
              !sub.fsrs.nextReview ||
              sub.fsrs.nextReview <= currentLastReview
            ));

          if (isOutdated && lastHistoryDate) {
            sub.fsrs.lastReview = lastHistoryDate;
            sub.fsrs.stability = Number(lastEntry.stability) || sub.fsrs.stability || 1;
            sub.fsrs.difficulty = Number(lastEntry.difficulty) || sub.fsrs.difficulty || 5;
            sub.fsrs.scheduledDays = Number(lastEntry.scheduledDays) || Math.max(1, Math.round(sub.fsrs.stability));
            sub.fsrs.reps = Math.max(sub.fsrs.reps || 0, sub.fsrs.history.length);
            sub.fsrs.state = STATE.REVIEW;
            sub.tipo = "revisao";

            if (lastEntry.nextReview && lastEntry.nextReview > lastHistoryDate) {
              sub.fsrs.nextReview = lastEntry.nextReview;
            } else {
              const daysToAdd = Math.max(1, Math.round(sub.fsrs.scheduledDays || sub.fsrs.stability || 1));
              const nextD = new Date(lastHistoryDate + "T12:00:00");
              nextD.setDate(nextD.getDate() + daysToAdd);
              sub.fsrs.nextReview = nextD.toISOString().slice(0, 10);
              lastEntry.nextReview = sub.fsrs.nextReview;
            }
            reconciledCount++;
          }
        }

        // 2. Reconciliação a partir de sessões cronometradas recentes (studySessions)
        if (Array.isArray(state.studySessions)) {
          const reviewSessions = state.studySessions
            .filter((s) => s.assuntoId === sub.id && (s.sessionType === "review" || s.rating))
            .sort((a, b) => {
              const da = new Date(a.completedAt || a.created_at || 0).getTime();
              const db = new Date(b.completedAt || b.created_at || 0).getTime();
              return db - da; // decrescente (mais recente primeiro)
            });

          if (reviewSessions.length > 0) {
            const latestSession = reviewSessions[0];
            const sessionDate = latestSession.completedAt ? String(latestSession.completedAt).split("T")[0] : null;
            if (sessionDate && !sub.studiedDates.includes(sessionDate)) {
              sub.studiedDates.push(sessionDate);
              sub.studiedDates.sort();
            }

            // Se a sessão mais recente for mais nova que sub.fsrs.lastReview e não estiver no histórico
            if (sessionDate && (!sub.fsrs.lastReview || sessionDate > String(sub.fsrs.lastReview).split("T")[0])) {
              const rating = Number(latestSession.rating) || 3;
              const discTemplate = getTemplateForDiscipline(d, state);
              const reqRet = discTemplate.requestRetention || 0.9;
              const maxInterval = discTemplate.maxInterval || 365;
              const fsrsWeights = discTemplate.fsrsWeights || DEFAULT_FSRS_WEIGHTS;

              sub.fsrs = scheduleReview(
                sub.fsrs,
                rating,
                sessionDate,
                reqRet,
                maxInterval,
                fsrsWeights,
              );
              sub.tipo = "revisao";
              reconciledCount++;
            }
          }
        }

        // 3. Auto-reparo final de integridade para nextReview se lastReview existir
        if (sub.fsrs.lastReview) {
          const lastClean = String(sub.fsrs.lastReview).split("T")[0];
          if (!sub.fsrs.nextReview || sub.fsrs.nextReview <= lastClean) {
            const daysToAdd = Math.max(1, Math.round(sub.fsrs.scheduledDays || sub.fsrs.stability || 1));
            const nextD = new Date(lastClean + "T12:00:00");
            nextD.setDate(nextD.getDate() + daysToAdd);
            sub.fsrs.nextReview = nextD.toISOString().slice(0, 10);
          }
        }

        // 4. Recalcula retrievability hoje
        sub.fsrs.retrievability = computeRetrievabilityToday(sub.fsrs, todayStr);
      });
    });
  });

  return reconciledCount;
}

/**
 * Auditoria e saneamento de assuntos na fila de revisão:
 * Em versões anteriores, assuntos eram inseridos na fila assim que criados.
 * Esta rotina audita todos os assuntos e subtópicos em todos os concursos,
 * identifica quais estão finalizados e não finalizados, expurgando da fila
 * quaisquer artefatos de agendamento indevidos (ex: isPriority ou agendamentos
 * órfãos sem revisões) de assuntos não finalizados.
 */
export function cleanupUnfinishedSubjectsFromReviewQueue(state) {
  if (!state || !Array.isArray(state.concursos)) {
    return { cleanedCount: 0, totalFinished: 0, totalUnfinished: 0, cleanedSubjects: [] };
  }

  let totalFinished = 0;
  let totalUnfinished = 0;
  let cleanedCount = 0;
  const cleanedSubjects = [];

  state.concursos.forEach((conc) => {
    (conc.disciplines || []).forEach((disc) => {
      const subjects = disc.subjects || [];
      const parentIds = new Set(subjects.map((s) => s.parentId).filter(Boolean));

      subjects.forEach((sub) => {
        const isParent = parentIds.has(sub.id);
        const isFinished = Boolean(sub.finished);

        if (isFinished) {
          totalFinished++;
        } else {
          totalUnfinished++;
          let wasInconsistent = false;

          // Assunto não finalizado com nextReview ou dueDate sem nunca ter sido revisado
          if (sub.fsrs && !sub.fsrs.lastReview && (sub.fsrs.nextReview || sub.fsrs.dueDate)) {
            sub.fsrs.nextReview = null;
            sub.fsrs.dueDate = null;
            wasInconsistent = true;
          }

          if (wasInconsistent) {
            cleanedCount++;
            cleanedSubjects.push({
              concurso: conc.name,
              discipline: disc.name,
              subject: sub.name,
              id: sub.id,
            });
          }
        }
      });
    });
  });

  if (cleanedCount > 0) {
    console.log(
      `%c[Papirei FSRS Audit] Saneamento da Fila de Revisão:%c ${totalFinished} assunto(s) finalizado(s) mantidos na fila | ${totalUnfinished} não finalizado(s) | ${cleanedCount} inconsistência(s) removida(s) da fila.`,
      "font-weight:bold;color:#10b981;",
      "color:inherit;",
      cleanedSubjects,
    );
  }

  return { cleanedCount, totalFinished, totalUnfinished, cleanedSubjects };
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
  const def = normalizeState(createDefaultState());
  Object.keys(S).forEach((k) => delete S[k]);
  Object.assign(S, def);
  return S;
}

// ── State singleton ──
export let S = {};
Object.assign(S, loadState());

export function replaceState(newState) {
  Object.keys(S).forEach((k) => delete S[k]);
  Object.assign(S, newState);
  if (typeof S.dayRolloverHour === "number") {
    _currentRolloverHour = S.dayRolloverHour;
  }
  if (!S._lastLocalModifiedAt) {
    S._lastLocalModifiedAt = new Date().toISOString();
  }
  saveState(S);
}

export function persist() {
  if (typeof S.dayRolloverHour === "number") {
    _currentRolloverHour = S.dayRolloverHour;
  }
  S._lastLocalModifiedAt = new Date().toISOString();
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
// TEMPLATES DE CONFIGURAÇÃO DE REVISÃO E FSRS (PRESETS)
// ══════════════════════════════════════════════

export function getRevisaoTemplates() {
  if (!Array.isArray(S.revisaoConfig?.templates) || S.revisaoConfig.templates.length === 0) {
    const defTpl = {
      id: "default",
      name: "Template Padrão",
      isDefault: true,
      slotMinutes: 40,
      requestRetention: 0.9,
      maxInterval: 365,
      fsrsWeights: [...DEFAULT_FSRS_WEIGHTS],
      weights: { urgency: 0.5, difficulty: 0.3, relevance: 0.2 },
      filterTemperatures: { hot: 0.0, warm: 0.1, cold: 1.0 },
      optimizedAt: null,
      optimizerStats: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    if (!S.revisaoConfig) S.revisaoConfig = {};
    S.revisaoConfig.templates = [defTpl];
    S.revisaoConfig.activeTemplateId = "default";
  }
  return S.revisaoConfig.templates;
}

export function getDefaultRevisaoTemplate() {
  const templates = getRevisaoTemplates();
  return templates.find((t) => t.isDefault) || templates[0];
}

export function getRevisaoTemplateById(templateId) {
  if (!templateId) return getDefaultRevisaoTemplate();
  const templates = getRevisaoTemplates();
  return templates.find((t) => t.id === templateId) || getDefaultRevisaoTemplate();
}

export function getActiveRevisaoTemplate() {
  const templates = getRevisaoTemplates();
  const activeId = S.revisaoConfig?.activeTemplateId;
  return templates.find((t) => t.id === activeId) || getDefaultRevisaoTemplate();
}

export function setActiveRevisaoTemplate(templateId) {
  const tpl = getRevisaoTemplateById(templateId);
  if (!S.revisaoConfig) S.revisaoConfig = {};
  S.revisaoConfig.activeTemplateId = tpl.id;
  // Sincroniza campos de compatibilidade legado
  S.revisaoConfig.requestRetention = tpl.requestRetention;
  S.revisaoConfig.maxInterval = tpl.maxInterval;
  S.revisaoConfig.fsrsWeights = [...tpl.fsrsWeights];
  S.revisaoConfig.weights = { ...tpl.weights };
  S.revisaoConfig.slotMinutes = tpl.slotMinutes;
  persist();
  return tpl;
}

export function getTemplateForDiscipline(discOrId, state = S) {
  if (!discOrId) return getDefaultRevisaoTemplate();
  let disc = discOrId;
  if (typeof discOrId === "string") {
    for (const c of state.concursos || []) {
      const found = (c.disciplines || []).find((d) => d.id === discOrId);
      if (found) {
        disc = found;
        break;
      }
    }
  }
  const templateId = disc?.revisaoTemplateId || "default";
  const templates = state.revisaoConfig?.templates || getRevisaoTemplates();
  return (
    templates.find((t) => t.id === templateId) ||
    templates.find((t) => t.isDefault) ||
    templates[0]
  );
}

export function getTemplateForSubject(subjectOrId, state = S) {
  if (!subjectOrId) return getDefaultRevisaoTemplate();
  const subId = typeof subjectOrId === "string" ? subjectOrId : subjectOrId.id;
  for (const c of state.concursos || []) {
    for (const d of c.disciplines || []) {
      if ((d.subjects || []).some((s) => s.id === subId)) {
        return getTemplateForDiscipline(d, state);
      }
    }
  }
  return getDefaultRevisaoTemplate();
}

export function saveRevisaoTemplate(tplData) {
  const templates = getRevisaoTemplates();
  const now = new Date().toISOString();
  const existingIdx = templates.findIndex((t) => t.id === tplData.id);

  if (existingIdx >= 0) {
    templates[existingIdx] = {
      ...templates[existingIdx],
      ...tplData,
      updatedAt: now,
    };
  } else {
    templates.push({
      ...tplData,
      id: tplData.id || genId(),
      createdAt: now,
      updatedAt: now,
    });
  }

  // Se salvamos o template ativo, sincroniza legado
  if (tplData.id === S.revisaoConfig.activeTemplateId) {
    S.revisaoConfig.requestRetention = tplData.requestRetention;
    S.revisaoConfig.maxInterval = tplData.maxInterval;
    S.revisaoConfig.fsrsWeights = [...tplData.fsrsWeights];
    S.revisaoConfig.weights = { ...tplData.weights };
    S.revisaoConfig.slotMinutes = tplData.slotMinutes;
  }

  persist();
  return tplData;
}

export function cloneRevisaoTemplate(sourceTemplateId, newName) {
  const source = getRevisaoTemplateById(sourceTemplateId);
  const newTpl = {
    ...source,
    id: genId(),
    name: newName || `${source.name} (Cópia)`,
    isDefault: false,
    fsrsWeights: [...source.fsrsWeights],
    weights: { ...source.weights },
    filterTemperatures: { ...(source.filterTemperatures || { hot: 0.0, warm: 0.1, cold: 1.0 }) },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  S.revisaoConfig.templates.push(newTpl);
  S.revisaoConfig.activeTemplateId = newTpl.id;
  persist();
  return newTpl;
}

export function deleteRevisaoTemplate(templateId) {
  const defaultTpl = getDefaultRevisaoTemplate();
  if (templateId === defaultTpl.id) {
    return { success: false, message: "O Template Padrão não pode ser excluído." };
  }

  // Reatribui todas as disciplinas que usavam este template para o padrão
  let reassignedCount = 0;
  (S.concursos || []).forEach((c) => {
    (c.disciplines || []).forEach((d) => {
      if (d.revisaoTemplateId === templateId) {
        d.revisaoTemplateId = defaultTpl.id;
        reassignedCount++;
      }
    });
  });

  // Remove template da lista
  S.revisaoConfig.templates = S.revisaoConfig.templates.filter((t) => t.id !== templateId);

  // Se o template ativo foi excluído, reverte para o padrão
  if (S.revisaoConfig.activeTemplateId === templateId) {
    setActiveRevisaoTemplate(defaultTpl.id);
  }

  persist();
  return { success: true, reassignedCount };
}

export function applyTemplateToGrupoDisciplines(templateId, concursoId) {
  const tpl = getRevisaoTemplateById(templateId);
  const conc = (S.concursos || []).find((c) => c.id === concursoId);
  if (!conc) return { success: false, message: "Grupo não encontrado" };

  let count = 0;
  (conc.disciplines || []).forEach((d) => {
    d.revisaoTemplateId = tpl.id;
    count++;
  });

  persist();
  return { success: true, count, grupoName: conc.name };
}

export function applyTemplateToDisciplines(templateId, disciplineIds) {
  const tpl = getRevisaoTemplateById(templateId);
  const targetIdSet = new Set(disciplineIds);
  let updatedCount = 0;

  (S.concursos || []).forEach((c) => {
    (c.disciplines || []).forEach((d) => {
      if (targetIdSet.has(d.id)) {
        d.revisaoTemplateId = tpl.id;
        updatedCount++;
      }
    });
  });

  persist();
  return { success: true, updatedCount };
}

export function setDisciplineTemplate(concursoId, disciplineId, templateId) {
  const tpl = getRevisaoTemplateById(templateId);
  const conc = (S.concursos || []).find((c) => c.id === concursoId);
  if (!conc) return { success: false, message: "Grupo não encontrado" };
  const disc = (conc.disciplines || []).find((d) => d.id === disciplineId);
  if (!disc) return { success: false, message: "Disciplina não encontrada" };

  disc.revisaoTemplateId = tpl.id;
  persist();
  return { success: true, discipline: disc, template: tpl };
}

export function getDisciplinesUsingTemplate(templateId) {
  const result = [];
  (S.concursos || []).forEach((c) => {
    (c.disciplines || []).forEach((d) => {
      const dTemplateId = d.revisaoTemplateId || "default";
      if (dTemplateId === templateId) {
        result.push({
          id: d.id,
          name: d.name,
          grupoId: c.id,
          grupoName: c.name,
          color: d.color,
          subjectsCount: (d.subjects || []).length,
        });
      }
    });
  });
  return {
    count: result.length,
    disciplines: result,
  };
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

  // Count effective studied days from log (excluding lei seca and free study days)
  const LEI_SECA_DISC_ID = "__lei_seca__";
  const FREE_STUDY_DISC_ID = "__estudo_livre__";
  const logEntries = Object.values(cc.log || {});
  let effectiveDaysCompleted = 0;
  logEntries.forEach((entry) => {
    if (
      entry &&
      entry.status === "studied" &&
      entry.disciplineId !== LEI_SECA_DISC_ID &&
      entry.disciplineId !== FREE_STUDY_DISC_ID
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
 * Alterna ou define o status de finalização de um assunto ou subtópico.
 * Gerencia cascata pai/filho e inclusão/remoção da fila de revisão FSRS.
 */
export function toggleSubjectFinishedState(concursoId, disciplineId, subjectId, forceVal = null) {
  const conc = getConcursoById(concursoId);
  if (!conc) return { success: false, message: "Grupo não encontrado" };
  const disc = (conc.disciplines || []).find((d) => d.id === disciplineId);
  if (!disc || !disc.subjects) return { success: false, message: "Disciplina não encontrada" };
  const sub = disc.subjects.find((s) => s.id === subjectId);
  if (!sub) return { success: false, message: "Assunto não encontrado" };

  const currentStatus = Boolean(sub.finished);
  const newStatus = forceVal !== null ? Boolean(forceVal) : !currentStatus;
  sub.finished = newStatus;

  const nowIso = new Date().toISOString();
  const children = disc.subjects.filter((s) => s.parentId === sub.id);
  const isParentWithChildren = children.length > 0;
  const isChild = Boolean(sub.parentId);

  if (newStatus) {
    sub.finishedAt = nowIso;
    if (!sub.fsrs) sub.fsrs = createDefaultFSRSData();
    sub.tipo = "novo";

    // Cascata para subtópicos: ao finalizar o assunto pai, finaliza todos os seus subtópicos
    if (isParentWithChildren) {
      children.forEach((c) => {
        c.finished = true;
        c.finishedAt = nowIso;
        if (!c.fsrs) c.fsrs = createDefaultFSRSData();
        c.tipo = "novo";
      });
    }
  } else {
    delete sub.finishedAt;
    // Preserva a preferência sub.isPriority do usuário configurada na janela de prioridades;
    // O assunto sai da fila de revisão ativa naturalmente enquanto sub.finished for falso.
    if (isParentWithChildren) {
      children.forEach((c) => {
        c.finished = false;
        delete c.finishedAt;
      });
    }
  }

  // Sincronização do pai quando um subtópico é alterado individualmente
  if (isChild) {
    const parentSub = disc.subjects.find((s) => s.id === sub.parentId);
    if (parentSub) {
      const siblings = disc.subjects.filter((s) => s.parentId === sub.parentId);
      const allSiblingsFinished = siblings.length > 0 && siblings.every((s) => Boolean(s.finished));
      if (allSiblingsFinished) {
        parentSub.finished = true;
        parentSub.finishedAt = nowIso;
        if (!parentSub.fsrs) parentSub.fsrs = createDefaultFSRSData();
        parentSub.tipo = "novo";
      } else {
        parentSub.finished = false;
        delete parentSub.finishedAt;
      }
    }
  }

  persist();
  return {
    success: true,
    isFinished: newStatus,
    subjectName: sub.name,
    isSubtopic: isChild,
    hasChildren: isParentWithChildren,
    childrenCount: children.length,
  };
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

  // 3. Cycle level (customCycle)
  if (disciplineId || nameToMatch) {
    const cycleProg = getDisciplineCycleProgress(disciplineId || nameToMatch);
    if (cycleProg.inCycle && cycleProg.isFinished) return true;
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

  // Get hot indices: use manual override if set and unfinished, otherwise auto-detect from mode
  let hotIndices = S.interleaving?.activeTheoryIndices;
  if (Array.isArray(hotIndices) && hotIndices.length > 0) {
    hotIndices = hotIndices.filter((i) => i >= 0 && i < N && !isDisciplineFinishedInBlock(block, i));
  }
  if (!hotIndices || hotIndices.length === 0) {
    const modeIndices = getHotIndicesFromMode();
    hotIndices = (modeIndices || []).filter((i) => i >= 0 && i < N && !isDisciplineFinishedInBlock(block, i));
  }

  // Sort remaining hot indices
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
 *
 * ESTRUTURA EM CASCATA DE 3 NÍVEIS (Fonte de Verdade):
 * 1. Ciclo de Estudos Personalizado (S.customCycle ativo com disciplinas)
 * 2. Bloco de Disciplinas (S.blocks[S.activeBlock] com disciplinas)
 * 3. Ordem Direta no Grupo / Concurso (targetConc.disciplines)
 *
 * SALVAGUARDA UNIVERSAL: Matéria já finalizada (isFinished === true) NUNCA é Quente.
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
  const todayStr = getStudyDateISO();
  const reqRet = S.revisaoConfig?.requestRetention || 0.9;

  function enrichDisc(disc, label) {
    const discTemplate = getTemplateForDiscipline(disc);
    const reqRet = discTemplate.requestRetention || 0.9;
    const subjects = disc.subjects || [];
    const parentIds = new Set(subjects.map((s) => s.parentId).filter(Boolean));
    // Considera apenas assuntos agendáveis que foram explicitamente finalizados para métricas de revisão
    const activeReviewSubjects = subjects.filter((s) => !parentIds.has(s.id) && Boolean(s.finished));
    let sumR = 0;
    let dueCount = 0;
    activeReviewSubjects.forEach((s) => {
      const r = computeRetrievabilityToday(s.fsrs, todayStr);
      sumR += r;
      const isNew = !s.fsrs?.lastReview || (Number(s.fsrs?.reps || 0) === 0);
      const isDue =
        isNew ||
        (s.fsrs?.nextReview && s.fsrs.nextReview <= todayStr) ||
        r < reqRet;
      if (isDue) dueCount++;
    });
    const avgR = activeReviewSubjects.length > 0 ? sumR / activeReviewSubjects.length : 1.0;

    return {
      id: disc.id,
      name: disc.name,
      order: disc.order,
      weight: disc.weight,
      questionCount: disc.questionCount,
      subjects: subjects,
      avgRetrievability: Math.round(avgR * 100),
      dueCount,
      totalSubjects: activeReviewSubjects.length,
      label,
    };
  }

  const hotDiscIds = new Set();
  const warmDiscIds = new Set();
  const warmLabels = new Map();
  const hotLabels = new Map();

  function findDiscInTarget(d) {
    if (!d) return null;
    return discs.find(
      (td) =>
        (d.disciplineId && td.id === d.disciplineId) ||
        (d.id && td.id === d.id) ||
        (d.name && td.name && d.name.trim().toLowerCase() === td.name.trim().toLowerCase()),
    );
  }

  // ══════════════════════════════════════════════════════════════════════
  // ESTRUTURA EM CASCATA DE 3 NÍVEIS
  // ══════════════════════════════════════════════════════════════════════
  const cc = S.customCycle;
  const hasActiveCustomCycle = Boolean(
    cc &&
      cc.active &&
      Array.isArray(cc.disciplines) &&
      cc.disciplines.some((cd) => findDiscInTarget(cd)),
  );

  const activeBlockObj = S.blocks ? S.blocks[S.activeBlock] : null;
  const blockDiscs = activeBlockObj ? resolveBlockDisciplines(activeBlockObj) : [];
  const hasActiveBlock = blockDiscs.some((bd) => findDiscInTarget(bd));

  if (hasActiveCustomCycle) {
    // ── NÍVEL 1: CICLO DE ESTUDOS PERSONALIZADO ──
    const cDiscs = cc.disciplines;
    const numCDiscs = cDiscs.length;
    const offset = cc.startFromIndex || 0;
    const order = [];
    for (let i = 0; i < numCDiscs; i++) {
      order.push((offset + i) % numCDiscs);
    }

    const discStates = order.map((cIdx, pos) => {
      const cDisc = cDiscs[cIdx];
      const prog = getDisciplineCycleProgress(cDisc.disciplineId || cDisc.id);
      const targetMatch = findDiscInTarget(cDisc);
      return { cDisc, cIdx, pos, prog, targetMatch };
    });

    // Identifica a disciplina atualmente em andamento no ciclo (não finalizada)
    const activeEntry = discStates.find((e) => !e.prog.isFinished);

    if (activeEntry) {
      if (activeEntry.targetMatch) {
        hotDiscIds.add(activeEntry.targetMatch.id);
        hotLabels.set(activeEntry.targetMatch.id, "disciplina ativa no ciclo");
      }

      // Matéria anterior no ciclo (última estudada/finalizada) -> Morna
      const prevPos = (activeEntry.pos - 1 + discStates.length) % discStates.length;
      const prevEntry = discStates[prevPos];
      if (prevEntry?.targetMatch && !hotDiscIds.has(prevEntry.targetMatch.id)) {
        warmDiscIds.add(prevEntry.targetMatch.id);
        warmLabels.set(prevEntry.targetMatch.id, "última disciplina estudada");
      }

      // Próxima matéria da fila no ciclo -> Morna
      const nextPos = (activeEntry.pos + 1) % discStates.length;
      const nextEntry = discStates[nextPos];
      if (
        nextEntry?.targetMatch &&
        !hotDiscIds.has(nextEntry.targetMatch.id) &&
        !warmDiscIds.has(nextEntry.targetMatch.id)
      ) {
        warmDiscIds.add(nextEntry.targetMatch.id);
        warmLabels.set(nextEntry.targetMatch.id, "próxima disciplina do ciclo");
      }
    } else {
      // Todas as matérias do ciclo concluídas: nenhuma é Quente
      const lastEntry = discStates[discStates.length - 1];
      if (lastEntry?.targetMatch) {
        warmDiscIds.add(lastEntry.targetMatch.id);
        warmLabels.set(lastEntry.targetMatch.id, "última disciplina finalizada do ciclo");
      }
    }

  } else if (hasActiveBlock) {
    // ── NÍVEL 2: BLOCO DE DISCIPLINAS ──
    let activeBlockIdx = -1;

    let hotIndices = Array.isArray(S.interleaving?.activeTheoryIndices)
      ? S.interleaving.activeTheoryIndices.filter(
          (i) => i >= 0 && i < blockDiscs.length && !isDisciplineFinishedInBlock(activeBlockObj, i),
        )
      : [];

    if (hotIndices.length === 0) {
      const modeIndices = getHotIndicesFromMode();
      hotIndices = (modeIndices || []).filter(
        (i) => i >= 0 && i < blockDiscs.length && !isDisciplineFinishedInBlock(activeBlockObj, i),
      );
    }

    if (hotIndices.length > 0) {
      hotIndices.forEach((hIdx) => {
        const bd = blockDiscs[hIdx];
        const match = findDiscInTarget(bd);
        if (match) {
          hotDiscIds.add(match.id);
          hotLabels.set(match.id, "disciplina ativa no bloco");
        }
      });
      activeBlockIdx = hotIndices[0];
    } else {
      for (let i = 0; i < blockDiscs.length; i++) {
        if (!isDisciplineFinishedInBlock(activeBlockObj, i)) {
          activeBlockIdx = i;
          const match = findDiscInTarget(blockDiscs[i]);
          if (match) {
            hotDiscIds.add(match.id);
            hotLabels.set(match.id, "disciplina atual do bloco");
          }
          break;
        }
      }
    }

    if (activeBlockIdx !== -1) {
      const prevBlockIdx = (activeBlockIdx - 1 + blockDiscs.length) % blockDiscs.length;
      const prevMatch = findDiscInTarget(blockDiscs[prevBlockIdx]);
      if (prevMatch && !hotDiscIds.has(prevMatch.id)) {
        warmDiscIds.add(prevMatch.id);
        warmLabels.set(prevMatch.id, "última disciplina estudada");
      }

      const nextBlockIdx = (activeBlockIdx + 1) % blockDiscs.length;
      const nextMatch = findDiscInTarget(blockDiscs[nextBlockIdx]);
      if (nextMatch && !hotDiscIds.has(nextMatch.id) && !warmDiscIds.has(nextMatch.id)) {
        warmDiscIds.add(nextMatch.id);
        warmLabels.set(nextMatch.id, "próxima disciplina do bloco");
      }
    } else {
      // Todas as matérias do bloco estão concluídas
      const lastMatch = findDiscInTarget(blockDiscs[blockDiscs.length - 1]);
      if (lastMatch) {
        warmDiscIds.add(lastMatch.id);
        warmLabels.set(lastMatch.id, "última disciplina finalizada do bloco");
      }
    }

  } else {
    // ── NÍVEL 3: ORDEM DIRETA NO GRUPO / CONCURSO ──
    let activeDiscIdx = -1;
    for (let i = 0; i < N; i++) {
      if (!isDisciplineAnywhereFinished(discs[i].id, targetConc.id, discs[i].name)) {
        activeDiscIdx = i;
        hotDiscIds.add(discs[i].id);
        hotLabels.set(discs[i].id, "disciplina atual de estudo");
        break;
      }
    }

    if (activeDiscIdx !== -1) {
      if (activeDiscIdx > 0) {
        const prevDisc = discs[activeDiscIdx - 1];
        if (!hotDiscIds.has(prevDisc.id)) {
          warmDiscIds.add(prevDisc.id);
          warmLabels.set(prevDisc.id, "última disciplina estudada");
        }
      }
      if (activeDiscIdx + 1 < N) {
        const nextDisc = discs[activeDiscIdx + 1];
        if (!hotDiscIds.has(nextDisc.id) && !warmDiscIds.has(nextDisc.id)) {
          warmDiscIds.add(nextDisc.id);
          warmLabels.set(nextDisc.id, "próxima disciplina a ser estudada");
        }
      }
    }
  }

  // ══════════════════════════════════════════════════════════════════════
  // SALVAGUARDA UNIVERSAL: Matéria finalizada NUNCA pode ser Hot
  // ══════════════════════════════════════════════════════════════════════
  for (const hId of [...hotDiscIds]) {
    if (isDisciplineAnywhereFinished(hId, targetConc.id)) {
      hotDiscIds.delete(hId);
      warmDiscIds.add(hId);
      warmLabels.set(hId, "disciplina finalizada (resfriando)");
    }
  }

  // ══════════════════════════════════════════════════════════════════════
  // MONTAGEM DAS LISTAS HOT, WARM E COLD
  // ══════════════════════════════════════════════════════════════════════
  const hot = [];
  const warm = [];
  const cold = [];

  discs.forEach((d) => {
    if (hotDiscIds.has(d.id)) {
      hot.push(enrichDisc(d, hotLabels.get(d.id) || "disciplina atual na teoria"));
    } else if (warmDiscIds.has(d.id)) {
      warm.push(enrichDisc(d, warmLabels.get(d.id) || "em resfriamento"));
    }
  });

  const occupiedIds = new Set([...hotDiscIds, ...warmDiscIds]);
  const riskLabels = [
    "maior risco de esquecimento",
    "risco médio de esquecimento",
    "risco moderado a leve de esquecimento",
  ];

  for (let i = N - 1; i >= 0; i--) {
    const d = discs[i];
    if (!occupiedIds.has(d.id)) {
      cold.push(
        enrichDisc(
          d,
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
  todayStr = getStudyDateISO(),
  queueType = "normal",
) {
  if (!todayStr) todayStr = getStudyDateISO();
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

  // Calculate total questions across all disciplines in the concurso for proportional weight
  let totalQuestions = 0;
  targetConc.disciplines.forEach((d) => {
    if (d.questionCount != null && d.questionCount > 0)
      totalQuestions += d.questionCount;
  });

  const candidates = [];

  targetConc.disciplines.forEach((disc) => {
    const discTemplate = getTemplateForDiscipline(disc);
    const weights = discTemplate.weights || {
      urgency: 0.5,
      difficulty: 0.3,
      relevance: 0.2,
    };
    const tempFilters = discTemplate.filterTemperatures || {
      hot: 0.0,
      warm: 0.1,
      cold: 1.0,
    };
    const reqRet = discTemplate.requestRetention || 0.9;
    const maxInterval = discTemplate.maxInterval || 365;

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

      // REGRA DE FINALIZAÇÃO:
      // Somente assuntos e subtópicos marcados como FINALIZADOS pelo usuário entram na fila de revisão
      if (!sub.finished) return;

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

      // Identifica se é um assunto novo (nunca revisado)
      const hasRealReviews =
        Number(sub.fsrs?.reps || 0) > 0 ||
        (Array.isArray(sub.fsrs?.history) && sub.fsrs.history.length > 0);
      const isNew = !hasRealReviews || sub.fsrs?.state === STATE.NEW || !sub.fsrs?.lastReview;

      let score = 0;
      let Ui = 0;
      let Ei = 0.0;
      let deltaDays = 0;
      let stagnationMultiplier = 1.0;
      let lastContactDateStr = sub.lastStrategicContact || null;
      let daysUntilNextReview = null;
      let nextReviewDateStr = null;
      let nextReviewFormatted = "Novo / Não revisado";
      let tipo = "novo";

      if (isNew) {
        // ASSUNTOS NOVOS:
        // Não integram o ranking Osíris até serem revisados pela 1ª vez.
        // Ficam disponíveis na fila de "Assuntos Novos" para que o usuário inicie a 1ª revisão quando desejar,
        // mas não recebem pontuação competitiva do Osíris e nunca são sugeridos pelo Card Hero.
        score = 0;
        Ui = 0;
        tipo = "novo";
        nextReviewFormatted = "Novo / Não revisado";
        daysUntilNextReview = null;
      } else {
        // ASSUNTOS JÁ REVISADOS (INTEGRAM O SISTEMA OSÍRIS):
        // 1. Urgência Biológica Pura FSRS (U_i)
        Ui = Math.pow(1 - Rfsrs, 2);

        // 2. Estagnação Estratégica (E_i) — Indicador contínuo de tempo sem contato
        if (sub.fsrs?.lastReview && (!lastContactDateStr || sub.fsrs.lastReview > lastContactDateStr)) {
          lastContactDateStr = sub.fsrs.lastReview;
        }
        if (sub.studiedDates && sub.studiedDates.length > 0) {
          const lastStudied = sub.studiedDates[sub.studiedDates.length - 1];
          if (!lastContactDateStr || lastStudied > lastContactDateStr) {
            lastContactDateStr = lastStudied;
          }
        }

        if (lastContactDateStr) {
          const lastD = new Date(String(lastContactDateStr).split("T")[0] + "T12:00:00");
          const todayD = new Date(todayStr + "T12:00:00");
          deltaDays = Math.max(
            0,
            Math.floor((todayD - lastD) / (1000 * 60 * 60 * 24)),
          );
          // Função assintótica contínua: E_i = Δ / (Δ + 20)
          Ei = deltaDays / (deltaDays + 20);
        }

        // Modulador de Estagnação no Score Osíris (+20% máx com abandono severo)
        stagnationMultiplier = 1 + 0.20 * Ei;

        // Cálculo do Score Final Osíris com modulação de estagnação
        const isGeneralMode = targetConc.mode === "general";
        if (isGeneralMode) {
          // MODO GERAL / LIVRE: 40% Dificuldade + 60% Urgência FSRS (Foco Biológico)
          const wDiff = 0.4;
          const wUrg = 0.6;
          const baseScore = wDiff * Di + wUrg * Ui;
          score = parseFloat((baseScore * stagnationMultiplier).toFixed(4));
        } else {
          // MODO CONCURSO / VESTIBULAR: Fi * [ w1 * subRi + w2 * Di + w3 * Ui ] * Modulador
          const w1 = weights.relevance ?? 0.2;
          const w2 = weights.difficulty ?? 0.3;
          const w3 = weights.urgency ?? 0.5;
          const baseScore = Fi * (w1 * subRi + w2 * Di + w3 * Ui);
          score = parseFloat((baseScore * stagnationMultiplier).toFixed(4));
        }

        // Auto-populate / repair nextReview if missing or if <= lastReview (due to old sync bug)
        if (sub.fsrs?.lastReview) {
          const lastClean = String(sub.fsrs.lastReview).split("T")[0];
          if (!sub.fsrs.nextReview || sub.fsrs.nextReview <= lastClean) {
            const daysToAdd = Math.min(
              maxInterval,
              Math.max(1, Math.round(sub.fsrs.scheduledDays || sub.fsrs.stability || 1)),
            );
            const nextD = new Date(lastClean + "T12:00:00");
            nextD.setDate(nextD.getDate() + daysToAdd);
            sub.fsrs.nextReview = nextD.toISOString().slice(0, 10);
          }
        } else if (!sub.fsrs?.nextReview && sub.fsrs?.dueDate) {
          sub.fsrs.nextReview = String(sub.fsrs.dueDate).split("T")[0];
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
                tipo = "atrasado";
              } else if (daysUntilNextReview === 0) {
                nextReviewFormatted = `${brDate} (Hoje)`;
                tipo = "revisao";
              } else if (daysUntilNextReview === 1) {
                nextReviewFormatted = `${brDate} (Amanhã)`;
                tipo = "revisao";
              } else {
                nextReviewFormatted = `${brDate} (em ${daysUntilNextReview}d)`;
                tipo = "revisao";
              }
            } else {
              nextReviewFormatted = brDate;
              tipo = "revisao";
            }
          } catch (e) {
            nextReviewFormatted = "Agendado";
            tipo = "revisao";
          }
        } else {
          nextReviewFormatted = "Pendente de agendamento";
          tipo = "revisao";
        }
      }

      sub.tipo = tipo;

      const isDue = Boolean(
        isNew ||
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
        lastDate: lastContactDateStr,
        deltaDays,
        stagnationDays: deltaDays,
        stagnationFactor: Number(Ei.toFixed(4)),
        nextReview: sub.fsrs?.nextReview || nextReviewDateStr || null,
        lastReview: sub.fsrs?.lastReview || null,
        daysUntilNextReview,
        nextReviewFormatted,
        isDue,
        isNew,
        tipo,
      });
    });
  });

  // Sort descending by score. In tie-break: highest urgency first, highest relevance, then cold Kanban priority
  candidates.sort((a, b) => {
    // Assuntos já revisados no Osíris (!a.isNew) sempre têm precedência sobre assuntos não revisados (b.isNew)
    if (a.isNew !== b.isNew) {
      return a.isNew ? 1 : -1;
    }
    if (b.score !== a.score) return b.score - a.score;
    if (b.urgency !== a.urgency) return b.urgency - a.urgency;
    if (b.relevance !== a.relevance) return b.relevance - a.relevance;
    if (a.disciplineOrder !== b.disciplineOrder) return a.disciplineOrder - b.disciplineOrder;
    if (a.subjectOrder !== b.subjectOrder) return a.subjectOrder - b.subjectOrder;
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
  todayStr = getStudyDateISO(),
) {
  if (!todayStr) todayStr = getStudyDateISO();
  const all = computePapireiScores(concursoId, todayStr, queueType) || [];
  const todayCandidates = all.filter((c) => c && c.isDue);
  const futureCandidates = all.filter((c) => c && !c.isDue);

  // Card Hero NUNCA sugere assuntos novos: apenas assuntos já revisados entram na recomendação principal
  const reviewDueCandidates = todayCandidates.filter(
    (c) => !c.isNew && c.tipo !== "novo",
  );

  return {
    primary: reviewDueCandidates.length > 0 ? reviewDueCandidates[0] : null,
    secondary: reviewDueCandidates.length > 1 ? reviewDueCandidates[1] : null,
    todayCandidates,
    futureCandidates,
    all,
    totalCount: all.length,
    dueCount: todayCandidates.length,
    reviewDueCount: reviewDueCandidates.length,
  };
}

/**
 * Retorna todos os assuntos/subtópicos que foram revisados hoje em um concurso
 */
export function getSubjectsReviewedToday(
  concursoId = null,
  todayStr = getStudyDateISO(),
) {
  if (!todayStr) todayStr = getStudyDateISO();
  let targetConc = null;
  if (concursoId) targetConc = getConcursoById(concursoId);
  if (!targetConc) {
    const activeConcs = getActiveConcursos();
    targetConc = activeConcs[0] || (S.concursos && S.concursos[0]) || null;
  }
  if (!targetConc || !targetConc.disciplines) return [];

  const reviewed = [];

  targetConc.disciplines.forEach((disc) => {
    const subjects = disc.subjects || [];
    const parentIds = new Set(subjects.map((s) => s.parentId).filter(Boolean));
    const subjectMap = new Map(subjects.map((s) => [s.id, s]));

    subjects.forEach((sub) => {
      // Ignora assuntos pais de hierarquia
      if (parentIds.has(sub.id)) return;

      const lastReviewStr = sub.fsrs?.lastReview
        ? String(sub.fsrs.lastReview).split("T")[0]
        : null;
      const studiedToday =
        Array.isArray(sub.studiedDates) &&
        sub.studiedDates.some((d) => String(d).split("T")[0] === todayStr);

      if (lastReviewStr === todayStr || studiedToday) {
        const parentSub = sub.parentId ? subjectMap.get(sub.parentId) : null;
        reviewed.push({
          concursoId: targetConc.id,
          concursoName: targetConc.name,
          disciplineId: disc.id,
          disciplineName: disc.name,
          disciplineTags: disc.tags || [],
          subjectId: sub.id,
          subjectName: sub.name,
          subjectTags: sub.tags || [],
          parentId: sub.parentId || null,
          parentSubjectName: parentSub ? parentSub.name : null,
          isPriority: Boolean(sub.isPriority),
          lastReviewDate: lastReviewStr,
          stabilityDays: Number((sub.fsrs?.stability || 0).toFixed(1)),
          retrievability: Math.round((sub.fsrs?.retrievability ?? 1) * 100),
          nextReview: sub.fsrs?.nextReview || null,
        });
      }
    });
  });

  return reviewed;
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
      // REGRA DE FINALIZAÇÃO: Apenas assuntos finalizados entram na contagem das filas de revisão
      if (!s.finished) return;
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
  todayStr = getStudyDateISO(),
) {
  if (!todayStr) todayStr = getStudyDateISO();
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
  todayStr = getStudyDateISO(),
  timeSeconds = 0,
) {
  if (!todayStr) todayStr = getStudyDateISO();
  const conc = getConcursoById(concursoId);
  if (!conc) return { success: false, message: "Concurso não encontrado" };

  const disc = (conc.disciplines || []).find((d) => d.id === disciplineId);
  if (!disc) return { success: false, message: "Disciplina não encontrada" };

  const subject = (disc.subjects || []).find((s) => s.id === subjectId);
  if (!subject) return { success: false, message: "Assunto não encontrado" };

  const discTemplate = getTemplateForDiscipline(disc);
  const reqRet = discTemplate.requestRetention || 0.9;
  const maxInterval = discTemplate.maxInterval || 365;
  const fsrsWeights = discTemplate.fsrsWeights || DEFAULT_FSRS_WEIGHTS;

  // Run FSRS scheduling
  subject.fsrs = scheduleReview(
    subject.fsrs,
    rating,
    todayStr,
    reqRet,
    maxInterval,
    fsrsWeights,
  );
  subject.tipo = "revisao";
  markSubjectFSRSDirty(subject.id);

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

  // Se a sessão manual for do tipo revisão e possuir avaliação de retenção, agenda no FSRS
  if (sessionData.sessionType === "review" && sessionData.rating) {
    const discTemplate = getTemplateForDiscipline(disc);
    const reqRet = discTemplate.requestRetention || 0.9;
    const maxInterval = discTemplate.maxInterval || 365;
    const fsrsWeights = discTemplate.fsrsWeights || DEFAULT_FSRS_WEIGHTS;

    subject.fsrs = scheduleReview(
      subject.fsrs,
      Number(sessionData.rating),
      dateStr,
      reqRet,
      maxInterval,
      fsrsWeights,
    );
    subject.tipo = "revisao";
    markSubjectFSRSDirty(subject.id);
  }

  persist();
  return { success: true, subject, session: sessionRecord };
}

/**
 * Registra um contato estratégico com o assunto/disciplina (mitiga estagnação sem alterar o agendamento FSRS)
 */
export function recordStrategicContact(
  concursoId,
  disciplineId,
  subjectId,
  todayStr = getStudyDateISO(),
  durationMinutes = 0,
) {
  if (!todayStr) todayStr = getStudyDateISO();
  const conc = getConcursoById(concursoId);
  if (!conc) return { success: false, message: "Concurso não encontrado" };

  const disc = (conc.disciplines || []).find((d) => d.id === disciplineId);
  if (!disc) return { success: false, message: "Disciplina não encontrada" };

  const subject = (disc.subjects || []).find((s) => s.id === subjectId);
  if (!subject) return { success: false, message: "Assunto não encontrado" };

  subject.lastStrategicContact = todayStr;
  if (!subject.studiedDates) subject.studiedDates = [];
  if (!subject.studiedDates.includes(todayStr)) {
    subject.studiedDates.push(todayStr);
  }

  const durationMin = Math.max(0, Number(durationMinutes) || 0);
  if (durationMin > 0) {
    if (!subject.metrics) {
      subject.metrics = {
        totalQuestions: 0,
        correctQuestions: 0,
        errorRate: 0.0,
        totalMinutes: 0,
        lastStudiedType: "strategic_contact",
      };
    }
    subject.metrics.totalMinutes = Number(
      ((Number(subject.metrics.totalMinutes) || 0) + durationMin).toFixed(2),
    );
  }

  const sessionRecord = {
    id: crypto.randomUUID(),
    assuntoId: subject.id,
    disciplinaId: disc.id,
    sessionType: "strategic_contact",
    durationMinutes: durationMin,
    durationSeconds: Math.round(durationMin * 60),
    rating: null,
    questionsTotal: 0,
    questionsCorrect: 0,
    errorRate: 0.0,
    notes: "Contato estratégico para mitigação de estagnação",
    completedAt: new Date().toISOString(),
  };

  if (!Array.isArray(S.studySessions)) S.studySessions = [];
  S.studySessions.unshift(sessionRecord);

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
    deleteStudySessionFromCloud(snapshot.sessionId);
  }

  persist();
  return { success: true, subject, fsrs: subject.fsrs };
}

/**
 * Exclui uma sessão de estudo específica, deduz o tempo e questões das métricas agregadas e sincroniza
 */
export function deleteStudySession(sessionId, concursoId, disciplineId, subjectId) {
  if (!Array.isArray(S.studySessions)) return { success: false, message: "Histórico vazio" };

  const sessionIndex = S.studySessions.findIndex((s) => s.id === sessionId);
  if (sessionIndex === -1) return { success: false, message: "Sessão não encontrada" };

  const session = S.studySessions[sessionIndex];
  S.studySessions.splice(sessionIndex, 1);

  // Deleta do Supabase em background
  deleteStudySessionFromCloud(sessionId);

  // Reajusta métricas do assunto
  const targetSubId = subjectId || session.assuntoId;
  const conc = getConcursoById(concursoId) || (S.concursos || []).find((c) =>
    (c.disciplines || []).some((d) => (d.subjects || []).some((s) => s.id === targetSubId))
  );
  if (conc) {
    const disc = (conc.disciplines || []).find((d) => d.id === disciplineId || (d.subjects || []).some((s) => s.id === targetSubId));
    if (disc) {
      const subject = (disc.subjects || []).find((s) => s.id === targetSubId);
      if (subject && subject.metrics) {
        const durMin = Number(session.durationMinutes) || 0;
        subject.metrics.totalMinutes = Math.max(
          0,
          Number(((Number(subject.metrics.totalMinutes) || 0) - durMin).toFixed(2))
        );
        const qTotal = Number(session.questionsTotal) || 0;
        const qCorrect = Number(session.questionsCorrect) || 0;
        if (qTotal > 0) {
          subject.metrics.totalQuestions = Math.max(0, (subject.metrics.totalQuestions || 0) - qTotal);
          subject.metrics.correctQuestions = Math.max(0, (subject.metrics.correctQuestions || 0) - qCorrect);
          subject.metrics.errorRate = subject.metrics.totalQuestions > 0
            ? (subject.metrics.totalQuestions - subject.metrics.correctQuestions) / subject.metrics.totalQuestions
            : 0.0;
        }
      }
    }
  }

  persist();
  return { success: true, deletedSession: session };
}

/**
 * Atualiza o tempo registrado de uma sessão de estudo específica, recalcula métricas agregadas e sincroniza
 */
export function updateStudySessionTime(sessionId, newMinutes, concursoId, disciplineId, subjectId) {
  if (!Array.isArray(S.studySessions)) return { success: false, message: "Histórico vazio" };

  const session = S.studySessions.find((s) => s.id === sessionId);
  if (!session) return { success: false, message: "Sessão não encontrada" };

  const durMin = Math.max(0, Number(newMinutes) || 0);
  const durSec = Math.round(durMin * 60);

  session.durationMinutes = durMin;
  session.durationSeconds = durSec;

  // Atualiza no Supabase em background
  updateStudySessionInCloud(sessionId, {
    duration_minutes: durMin,
    duration_seconds: durSec,
  });

  // Recalcula métricas agregadas do assunto
  const targetSubId = subjectId || session.assuntoId;
  const conc = getConcursoById(concursoId) || (S.concursos || []).find((c) =>
    (c.disciplines || []).some((d) => (d.subjects || []).some((s) => s.id === targetSubId))
  );
  if (conc) {
    const disc = (conc.disciplines || []).find((d) => d.id === disciplineId || (d.subjects || []).some((s) => s.id === targetSubId));
    if (disc) {
      const subject = (disc.subjects || []).find((s) => s.id === targetSubId);
      if (subject) {
        if (!subject.metrics) {
          subject.metrics = {
            totalQuestions: 0,
            correctQuestions: 0,
            errorRate: 0.0,
            totalMinutes: 0,
            lastStudiedType: session.sessionType || "review",
          };
        }
        // Recálculo íntegro a partir de todas as sessões do assunto
        const allSubSessions = S.studySessions.filter((s) => s.assuntoId === targetSubId);
        const sumMinutes = allSubSessions.reduce((acc, s) => acc + (Number(s.durationMinutes) || 0), 0);
        subject.metrics.totalMinutes = Number(sumMinutes.toFixed(2));
      }
    }
  }

  persist();
  return { success: true, session, totalMinutes: durMin };
}

/**
 * Atualiza as questões feitas e acertos de uma sessão de estudo específica, recalcula erros, desempenho e métricas agregadas
 */
export function updateStudySessionQuestions(sessionId, totalQuestions, correctQuestions, concursoId, disciplineId, subjectId) {
  if (!Array.isArray(S.studySessions)) return { success: false, message: "Histórico vazio" };

  const session = S.studySessions.find((s) => s.id === sessionId);
  if (!session) return { success: false, message: "Sessão não encontrada" };

  const total = Math.max(0, parseInt(totalQuestions, 10) || 0);
  const correct = Math.min(total, Math.max(0, parseInt(correctQuestions, 10) || 0));
  const errRate = total > 0 ? (total - correct) / total : 0.0;

  session.questionsTotal = total;
  session.questionsCorrect = correct;
  session.errorRate = Number(errRate.toFixed(4));

  // Atualiza no Supabase em background
  updateStudySessionInCloud(sessionId, {
    questions_total: total,
    questions_correct: correct,
    error_rate: session.errorRate,
  });

  // Recalcula métricas agregadas do assunto
  const targetSubId = subjectId || session.assuntoId;
  const conc = getConcursoById(concursoId) || (S.concursos || []).find((c) =>
    (c.disciplines || []).some((d) => (d.subjects || []).some((s) => s.id === targetSubId))
  );
  if (conc) {
    const disc = (conc.disciplines || []).find((d) => d.id === disciplineId || (d.subjects || []).some((s) => s.id === targetSubId));
    if (disc) {
      const subject = (disc.subjects || []).find((s) => s.id === targetSubId);
      if (subject) {
        if (!subject.metrics) {
          subject.metrics = {
            totalQuestions: 0,
            correctQuestions: 0,
            errorRate: 0.0,
            totalMinutes: 0,
            lastStudiedType: session.sessionType || "review",
          };
        }
        // Recálculo íntegro somando todas as sessões do assunto
        const allSubSessions = S.studySessions.filter((s) => s.assuntoId === targetSubId);
        let sumTotalQ = 0;
        let sumCorrectQ = 0;
        allSubSessions.forEach((s) => {
          sumTotalQ += Number(s.questionsTotal || 0);
          sumCorrectQ += Number(s.questionsCorrect || 0);
        });
        subject.metrics.totalQuestions = sumTotalQ;
        subject.metrics.correctQuestions = sumCorrectQ;
        subject.metrics.errorRate = sumTotalQ > 0 ? (sumTotalQ - sumCorrectQ) / sumTotalQ : 0.0;
      }
    }
  }

  persist();
  return { success: true, session, errorRate: session.errorRate };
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
    (conc.tags || []).forEach((rawTag) => {
      const tag = rawTag.trim();
      if (!tag) return;
      const entry = tagMap.get(tag) || {
        name: tag,
        totalCount: 0,
        groupCount: 0,
        disciplineCount: 0,
        subjectCount: 0,
      };
      entry.totalCount++;
      entry.groupCount = (entry.groupCount || 0) + 1;
      tagMap.set(tag, entry);
    });

    (conc.disciplines || []).forEach((disc) => {
      (disc.tags || []).forEach((rawTag) => {
        const tag = rawTag.trim();
        if (!tag) return;
        const entry = tagMap.get(tag) || {
          name: tag,
          totalCount: 0,
          groupCount: 0,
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
            groupCount: 0,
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

export function setGroupTags(concId, tags = []) {
  const conc = getConcursoById(concId);
  if (!conc) return;
  conc.tags = Array.from(new Set(tags.map((t) => t.trim()).filter(Boolean)));
  persist();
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

/**
 * Exporta os logs de revisão (study_sessions) em formato CSV padronizado (revlog.csv)
 * Preparado para calibração e treinamento de pesos FSRS
 */
export function exportRevlogCSV() {
  const headers = [
    "card_id",
    "review_time",
    "review_rating",
    "review_state",
    "review_duration",
    "review_date",
    "subject_name",
    "discipline_name",
    "session_type",
    "duration_minutes",
    "questions_total",
    "questions_correct",
    "error_rate",
  ];

  const subjectsMap = new Map();
  (S.concursos || []).forEach((c) => {
    (c.disciplines || []).forEach((d) => {
      (d.subjects || []).forEach((s) => {
        subjectsMap.set(s.id, { name: s.name, discName: d.name, fsrs: s.fsrs });
      });
    });
  });

  const rows = [];
  const sessions = Array.isArray(S.studySessions) ? S.studySessions : [];

  sessions.forEach((session) => {
    const subInfo = subjectsMap.get(session.assuntoId) || {
      name: "Assunto",
      discName: "Disciplina",
      fsrs: null,
    };
    const reviewTimeMs = session.completedAt ? new Date(session.completedAt).getTime() : Date.now();
    const durationMs = Math.round((Number(session.durationMinutes) || 0) * 60 * 1000);
    const reviewRating = Number(session.rating) || 3;
    const reviewState = subInfo.fsrs ? Number(subInfo.fsrs.state ?? 2) : 2;

    rows.push([
      session.assuntoId || "",
      reviewTimeMs,
      reviewRating,
      reviewState,
      durationMs,
      session.completedAt || "",
      `"${String(subInfo.name || "").replace(/"/g, '""')}"`,
      `"${String(subInfo.discName || "").replace(/"/g, '""')}"`,
      session.sessionType || "review",
      session.durationMinutes || 0,
      session.questionsTotal || 0,
      session.questionsCorrect || 0,
      session.errorRate || 0,
    ]);
  });

  const csvContent = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `papirei_revlog_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

