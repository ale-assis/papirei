/* ═══════════════════════════════════════════════
   PAPIREI — FSRS Adapter (FSRS v6 via ts-fsrs)
   ═══════════════════════════════════════════════ */

import {
  fsrs,
  Rating,
  State,
  forgetting_curve,
  createEmptyCard,
  roundTo,
} from "ts-fsrs";
import { DEFAULT_FSRS_WEIGHTS, RATING, STATE } from "./constants.js";

export { DEFAULT_FSRS_WEIGHTS, RATING, STATE };

/**
 * Normaliza uma data para o meio-dia local (12:00:00) para evitar
 * deslocamentos acidentais de fuso horário / horário de verão.
 */
export function parseDateToNoon(dateInput) {
  if (!dateInput) return new Date();
  if (dateInput instanceof Date) {
    const d = new Date(dateInput);
    d.setHours(12, 0, 0, 0);
    return d;
  }
  const str = String(dateInput).split("T")[0];
  const [y, m, d] = str.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0);
}

/**
 * Formata um objeto Date para string 'YYYY-MM-DD'
 */
export function formatDateString(date) {
  if (!date) return null;
  const d = date instanceof Date ? date : new Date(date);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Cria a estrutura de dados FSRS padrão para um novo assunto
 */
export function createDefaultFSRSData() {
  return {
    state: STATE.NEW,
    stability: 0,
    difficulty: 0,
    elapsedDays: 0,
    scheduledDays: 0,
    reps: 0,
    lapses: 0,
    lastReview: null,
    nextReview: null,
    retrievability: 1.0,
    history: [],
  };
}

/**
 * Curva de esquecimento oficial FSRS v6:
 * R(t, S) = (1 + factor * t / S)^(-w20)
 */
export function forgettingCurve(
  elapsedDays,
  stability,
  weights = DEFAULT_FSRS_WEIGHTS,
) {
  if (stability <= 0) return 0;
  if (elapsedDays <= 0) return 1.0;
  const r = forgetting_curve(weights, Math.max(0, elapsedDays), stability);
  return Math.min(Math.max(roundTo(r, 6), 0), 1.0);
}

/**
 * Calcula a probabilidade de retenção (Retrievability) para uma data alvo
 */
export function computeRetrievabilityToday(
  fsrsData,
  todayStr = formatDateString(new Date()),
  weights = DEFAULT_FSRS_WEIGHTS,
) {
  if (!fsrsData || fsrsData.stability <= 0 || !fsrsData.lastReview) {
    return fsrsData?.state === STATE.NEW ? 1.0 : 0.0;
  }
  const lastDate = parseDateToNoon(fsrsData.lastReview);
  const today = parseDateToNoon(todayStr);
  const diffTime = Math.max(0, today - lastDate);
  const elapsedDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
  return forgettingCurve(elapsedDays, fsrsData.stability, weights);
}

/**
 * Instancia e configura o motor ts-fsrs v6 com opções parametrizáveis
 */
export function createFSRSEngine(
  requestRetention = 0.9,
  maxInterval = 365,
  weights = DEFAULT_FSRS_WEIGHTS,
) {
  return fsrs({
    request_retention: Number(requestRetention) || 0.9,
    maximum_interval: Math.max(1, Number(maxInterval) || 365),
    w: Array.isArray(weights) && weights.length === 21 ? weights : DEFAULT_FSRS_WEIGHTS,
    enable_fuzz: false,
    enable_short_term: true,
    learning_steps: [],
    relearning_steps: [],
  });
}

/**
 * Converte um objeto fsrsData do Papirei para o CardInput esperado pelo ts-fsrs
 */
export function toFSRSCard(fsrsData, referenceDate = new Date()) {
  const card = fsrsData || createDefaultFSRSData();
  const isNew = card.state === STATE.NEW || !card.lastReview || Number(card.reps || 0) === 0;

  if (isNew) {
    const empty = createEmptyCard(parseDateToNoon(referenceDate));
    return {
      due: empty.due,
      stability: 0,
      difficulty: 0,
      elapsed_days: 0,
      scheduled_days: 0,
      reps: 0,
      lapses: 0,
      state: State.New,
      last_review: undefined,
    };
  }

  const lastRevDate = parseDateToNoon(card.lastReview);
  const dueDate = card.nextReview ? parseDateToNoon(card.nextReview) : lastRevDate;
  const refDate = parseDateToNoon(referenceDate);
  const elapsedDays = Math.max(0, Math.floor((refDate - lastRevDate) / (1000 * 60 * 60 * 24)));

  return {
    due: dueDate,
    stability: Number(card.stability) || 0.1,
    difficulty: Math.min(Math.max(Number(card.difficulty) || 1, 1), 10),
    elapsed_days: elapsedDays,
    scheduled_days: Math.max(1, Number(card.scheduledDays) || 1),
    reps: Number(card.reps) || 1,
    lapses: Number(card.lapses) || 0,
    state: card.state === STATE.LEARNING
      ? State.Learning
      : card.state === STATE.RELEARNING
        ? State.Relearning
        : State.Review,
    last_review: lastRevDate,
  };
}

/**
 * Calcula o próximo intervalo em dias a partir da estabilidade
 */
export function nextInterval(
  stability,
  requestRetention = 0.9,
  maxInterval = 365,
  weights = DEFAULT_FSRS_WEIGHTS,
) {
  if (stability <= 0) return 1;
  const engine = createFSRSEngine(requestRetention, maxInterval, weights);
  return engine.next_interval(stability, 0);
}

/**
 * Pré-visualiza os intervalos de agendamento para as 4 notas sem modificar o cartão
 */
export function previewIntervals(
  fsrsData,
  requestRetention = 0.9,
  maxInterval = 365,
  reviewDate = formatDateString(new Date()),
  weights = DEFAULT_FSRS_WEIGHTS,
) {
  if (Array.isArray(maxInterval)) {
    weights = maxInterval;
    maxInterval = 365;
  }
  const maxI = Math.max(1, Number(maxInterval) || 365);
  const reqRet = Number(requestRetention) || 0.9;
  const engine = createFSRSEngine(reqRet, maxI, weights);
  const revDateObj = parseDateToNoon(reviewDate);
  const card = toFSRSCard(fsrsData, revDateObj);

  const repeated = engine.repeat(card, revDateObj);
  const results = {};

  [RATING.AGAIN, RATING.HARD, RATING.GOOD, RATING.EASY].forEach((rating) => {
    const item = repeated[rating];
    const interval = Math.min(Math.max(item.card.scheduled_days, 1), maxI);
    const nextD = new Date(revDateObj);
    nextD.setDate(nextD.getDate() + interval);

    results[rating] = {
      interval,
      nextReview: formatDateString(nextD),
      stability: roundTo(item.card.stability, 4),
      difficulty: roundTo(item.card.difficulty, 4),
    };
  });

  return results;
}

/**
 * Executa uma revisão FSRS v6 e retorna a nova estrutura atualizada para o assunto
 */
export function scheduleReview(
  fsrsData,
  rating,
  reviewDate = formatDateString(new Date()),
  requestRetention = 0.9,
  maxInterval = 365,
  weights = DEFAULT_FSRS_WEIGHTS,
) {
  if (Array.isArray(maxInterval)) {
    weights = maxInterval;
    maxInterval = 365;
  }
  const maxI = Math.max(1, Number(maxInterval) || 365);
  const reqRet = Number(requestRetention) || 0.9;
  const w = Array.isArray(weights) && weights.length === 21 ? weights : DEFAULT_FSRS_WEIGHTS;

  const cardData = fsrsData ? { ...fsrsData, history: [...(fsrsData.history || [])] } : createDefaultFSRSData();
  const revDateObj = parseDateToNoon(reviewDate);
  const inputCard = toFSRSCard(cardData, revDateObj);

  let elapsedDays = 0;
  if (cardData.lastReview) {
    const lastDate = parseDateToNoon(cardData.lastReview);
    elapsedDays = Math.max(0, Math.floor((revDateObj - lastDate) / (1000 * 60 * 60 * 24)));
  }

  const engine = createFSRSEngine(reqRet, maxI, w);
  const result = engine.next(inputCard, revDateObj, rating);
  const resCard = result.card;

  const intervalDays = Math.min(Math.max(resCard.scheduled_days, 1), maxI);
  const nextDate = new Date(revDateObj);
  nextDate.setDate(nextDate.getDate() + intervalDays);
  const nextReviewStr = formatDateString(nextDate);

  // Mapeamento semântico do novo estado Papirei
  let newState = STATE.REVIEW;
  let lapses = cardData.lapses || 0;
  if (rating === RATING.AGAIN) {
    lapses += 1;
    newState = cardData.state === STATE.NEW ? STATE.LEARNING : STATE.RELEARNING;
  } else if (cardData.state === STATE.NEW && rating < RATING.GOOD) {
    newState = STATE.LEARNING;
  } else {
    newState = STATE.REVIEW;
  }

  const newS = roundTo(resCard.stability, 4);
  const newD = roundTo(resCard.difficulty, 4);

  // Registro de histórico com campos preparados para o Optimizer
  const historyEntry = {
    date: reviewDate,
    rating: Number(rating),
    stability: newS,
    difficulty: newD,
    elapsedDays,
    scheduledDays: intervalDays,
    nextReview: nextReviewStr,
    state: cardData.state,
    reviewTime: new Date(reviewDate + "T12:00:00Z").getTime(),
  };

  return {
    state: newState,
    stability: newS,
    difficulty: newD,
    elapsedDays,
    scheduledDays: intervalDays,
    reps: (cardData.reps || 0) + 1,
    lapses,
    lastReview: reviewDate,
    nextReview: nextReviewStr,
    retrievability: 1.0,
    history: [...cardData.history, historyEntry],
  };
}
