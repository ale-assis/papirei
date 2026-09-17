/* ═══════════════════════════════════════════════
   PAPIREI — FSRS (Free Spaced Repetition Scheduler)
   Ponto de entrada oficial com suporte a FSRS v6 (ts-fsrs) e rollback (v5_legacy)
   ═══════════════════════════════════════════════ */

import * as v6Adapter from "./fsrs/adapter.js";
import * as legacyFSRS from "./fsrs.legacy.js";
import {
  DEFAULT_FSRS_WEIGHTS,
  RATING,
  STATE,
  FSRS_DEFAULT_ENGINE,
} from "./fsrs/constants.js";

export { DEFAULT_FSRS_WEIGHTS, RATING, STATE, FSRS_DEFAULT_ENGINE };

let _activeEngine = FSRS_DEFAULT_ENGINE; // 'v6' | 'v5_legacy'

/**
 * Define dinamicamente o motor FSRS ativo (permite rollback instantâneo)
 * @param {'v6' | 'v5_legacy'} engineName
 */
export function setFSRSEngine(engineName) {
  if (engineName === "v5_legacy" || engineName === "v6") {
    _activeEngine = engineName;
    console.info(`[FSRS] Motor de agendamento alterado para: ${_activeEngine}`);
  } else {
    console.warn(`[FSRS] Motor desconhecido '${engineName}'. Mantendo ${_activeEngine}`);
  }
}

/**
 * Retorna o identificador do motor FSRS atualmente ativo
 * @returns {'v6' | 'v5_legacy'}
 */
export function getActiveFSRSEngine() {
  return _activeEngine;
}

/**
 * Cria a estrutura de dados FSRS padrão para um assunto
 */
export function createDefaultFSRSData() {
  return _activeEngine === "v5_legacy"
    ? legacyFSRS.createDefaultFSRSData()
    : v6Adapter.createDefaultFSRSData();
}

/**
 * Curva de esquecimento FSRS: R(t, S) = (1 + factor * t / S)^(-w20)
 */
export function forgettingCurve(
  elapsedDays,
  stability,
  weights = DEFAULT_FSRS_WEIGHTS,
) {
  return _activeEngine === "v5_legacy"
    ? legacyFSRS.forgettingCurve(elapsedDays, stability, weights)
    : v6Adapter.forgettingCurve(elapsedDays, stability, weights);
}

/**
 * Calcula a probabilidade de retenção biológica no dia atual
 */
export function computeRetrievabilityToday(
  fsrsData,
  todayStr = new Date().toISOString().slice(0, 10),
  weights = DEFAULT_FSRS_WEIGHTS,
) {
  return _activeEngine === "v5_legacy"
    ? legacyFSRS.computeRetrievabilityToday(fsrsData, todayStr, weights)
    : v6Adapter.computeRetrievabilityToday(fsrsData, todayStr, weights);
}

/**
 * Calcula o próximo intervalo em dias para uma estabilidade
 */
export function nextInterval(
  stability,
  requestRetention = 0.9,
  maxInterval = 3650,
  weights = DEFAULT_FSRS_WEIGHTS,
) {
  return _activeEngine === "v5_legacy"
    ? legacyFSRS.nextInterval(stability, requestRetention, maxInterval, weights)
    : v6Adapter.nextInterval(stability, requestRetention, maxInterval, weights);
}

/**
 * Pré-visualiza os 4 intervalos sem modificar o assunto
 */
export function previewIntervals(
  fsrsData,
  requestRetention = 0.9,
  maxInterval = 365,
  reviewDate = new Date().toISOString().slice(0, 10),
  weights = DEFAULT_FSRS_WEIGHTS,
) {
  return _activeEngine === "v5_legacy"
    ? legacyFSRS.previewIntervals(fsrsData, requestRetention, maxInterval, reviewDate, weights)
    : v6Adapter.previewIntervals(fsrsData, requestRetention, maxInterval, reviewDate, weights);
}

/**
 * Executa o agendamento de uma revisão e retorna os dados atualizados
 */
export function scheduleReview(
  fsrsData,
  rating,
  reviewDate = new Date().toISOString().slice(0, 10),
  requestRetention = 0.9,
  maxInterval = 365,
  weights = DEFAULT_FSRS_WEIGHTS,
) {
  return _activeEngine === "v5_legacy"
    ? legacyFSRS.scheduleReview(fsrsData, rating, reviewDate, requestRetention, maxInterval, weights)
    : v6Adapter.scheduleReview(fsrsData, rating, reviewDate, requestRetention, maxInterval, weights);
}

export {
  extractTrainingDataset,
  computeLoss,
  optimizeParameters,
  getConfidenceLevel,
  getMonthlyRecalibrationStatus,
  formatCalibrationDate,
} from "./fsrs/optimizer.js";

