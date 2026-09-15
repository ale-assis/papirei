/* ═══════════════════════════════════════════════
   PAPIREI — FSRS (Free Spaced Repetition Scheduler) [LEGACY PRESERVED]
   Versão legada mantida para rollback instantâneo e testes de regressão.
   Motor de repetição espaçada baseado no modelo DSR (Difficulty, Stability, Retrievability)
   ═══════════════════════════════════════════════ */

// Default parameters for FSRS v4.5 / v5 (21 weights)
export const DEFAULT_FSRS_WEIGHTS = [
  0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666,
  0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658,
  0.1542,
];

export const RATING = {
  AGAIN: 1, // Errei / Esqueci
  HARD: 2, // Difícil
  GOOD: 3, // Bom / Correto
  EASY: 4, // Fácil
};

export const STATE = {
  NEW: 0,
  LEARNING: 1,
  REVIEW: 2,
  RELEARNING: 3,
};

/**
 * Creates default FSRS data structure for a subject
 */
export function createDefaultFSRSData() {
  return {
    state: STATE.NEW,
    stability: 0, // S em dias
    difficulty: 0, // D (1 a 10)
    elapsedDays: 0, // Dias desde última revisão
    scheduledDays: 0, // Dias agendados para a próxima
    reps: 0, // Total de repetições
    lapses: 0, // Total de falhas (Again)
    lastReview: null, // ISO date string 'YYYY-MM-DD'
    nextReview: null, // ISO date string 'YYYY-MM-DD'
    retrievability: 1.0, // R atual recalculado (0.0 a 1.0)
    history: [], // [{ date, rating, stability, difficulty, elapsedDays }]
  };
}

/**
 * Retrievability forgetting curve: R(t, S) = (1 + FACTOR * t / S)^DECAY
 */
export function forgettingCurve(
  elapsedDays,
  stability,
  weights = DEFAULT_FSRS_WEIGHTS,
) {
  if (stability <= 0) return 0;
  if (elapsedDays <= 0) return 1.0;
  const decay = -weights[20];
  const factor = Math.pow(0.9, 1 / decay) - 1;
  const r = Math.pow(1 + (factor * elapsedDays) / stability, decay);
  return Math.min(Math.max(r, 0), 1.0);
}

/**
 * Calculate current retrievability for a given date
 */
export function computeRetrievabilityToday(
  fsrsData,
  todayStr = new Date().toISOString().slice(0, 10),
  weights = DEFAULT_FSRS_WEIGHTS,
) {
  if (!fsrsData || fsrsData.stability <= 0 || !fsrsData.lastReview) {
    // If it's a new card or never reviewed, retrievability is 0 if it has been studied previously
    return fsrsData?.state === STATE.NEW ? 1.0 : 0.0;
  }
  const lastDate = new Date(fsrsData.lastReview);
  const today = new Date(todayStr);
  const diffTime = Math.max(0, today - lastDate);
  const elapsedDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
  return forgettingCurve(elapsedDays, fsrsData.stability, weights);
}

/**
 * Compute the next interval in days given stability and target retention
 */
export function nextInterval(
  stability,
  requestRetention = 0.9,
  maxInterval = 3650,
  weights = DEFAULT_FSRS_WEIGHTS,
) {
  if (stability <= 0) return 1;
  const decay = -weights[20];
  const factor = Math.pow(0.9, 1 / decay) - 1;
  const rawInterval =
    (stability / factor) * (Math.pow(requestRetention, 1 / decay) - 1);
  const rounded = Math.round(rawInterval);
  return Math.min(Math.max(rounded, 1), maxInterval);
}

function constrainDifficulty(difficulty) {
  return Math.min(Math.max(+difficulty.toFixed(2), 1), 10);
}

function linearDamping(deltaD, oldD) {
  return (deltaD * (10 - oldD)) / 9;
}

function initDifficulty(rating, w = DEFAULT_FSRS_WEIGHTS) {
  return constrainDifficulty(w[4] - Math.exp(w[5] * (rating - 1)) + 1);
}

function initStability(rating, w = DEFAULT_FSRS_WEIGHTS) {
  return +Math.max(w[rating - 1], 0.1).toFixed(2);
}

function nextDifficulty(d, rating, w = DEFAULT_FSRS_WEIGHTS) {
  const deltaD = -w[6] * (rating - 3);
  const nextD = d + linearDamping(deltaD, d);
  const meanReversion =
    w[7] * initDifficulty(RATING.EASY, w) + (1 - w[7]) * nextD;
  return constrainDifficulty(meanReversion);
}

function nextRecallStability(d, s, r, rating, w = DEFAULT_FSRS_WEIGHTS) {
  const hardPenalty = rating === RATING.HARD ? w[15] : 1;
  const easyBonus = rating === RATING.EASY ? w[16] : 1;
  return +(
    s *
    (1 +
      Math.exp(w[8]) *
        (11 - d) *
        Math.pow(s, -w[9]) *
        (Math.exp((1 - r) * w[10]) - 1) *
        hardPenalty *
        easyBonus)
  ).toFixed(2);
}

function nextForgetStability(d, s, r, w = DEFAULT_FSRS_WEIGHTS) {
  const sMin = s / Math.exp(w[17] * w[18]);
  return +Math.min(
    w[11] *
      Math.pow(d, -w[12]) *
      (Math.pow(s + 1, w[13]) - 1) *
      Math.exp((1 - r) * w[14]),
    sMin,
  ).toFixed(2);
}

function nextShortTermStability(s, rating, w = DEFAULT_FSRS_WEIGHTS) {
  let sinc = Math.exp(w[17] * (rating - 3 + w[18])) * Math.pow(s, -w[19]);
  if (rating >= 3) {
    sinc = Math.max(sinc, 1);
  }
  return +(s * sinc).toFixed(2);
}

/**
 * Previews intervals for all 4 ratings without modifying the card
 */
export function previewIntervals(
  fsrsData,
  requestRetention = 0.9,
  maxInterval = 365,
  reviewDate = new Date().toISOString().slice(0, 10),
  weights = DEFAULT_FSRS_WEIGHTS,
) {
  if (Array.isArray(maxInterval)) {
    weights = maxInterval;
    maxInterval = 365;
  }
  const maxI = Math.max(1, Number(maxInterval) || 365);
  const data = fsrsData ? { ...fsrsData } : createDefaultFSRSData();
  const results = {};

  [RATING.AGAIN, RATING.HARD, RATING.GOOD, RATING.EASY].forEach((rating) => {
    const sim = scheduleReview(
      { ...data },
      rating,
      reviewDate,
      requestRetention,
      maxI,
      weights,
    );
    results[rating] = {
      interval: sim.scheduledDays,
      nextReview: sim.nextReview,
      stability: sim.stability,
      difficulty: sim.difficulty,
    };
  });

  return results;
}

/**
 * Schedule a review and return the updated FSRS data structure
 */
export function scheduleReview(
  fsrsData,
  rating,
  reviewDate = new Date().toISOString().slice(0, 10),
  requestRetention = 0.9,
  maxInterval = 365,
  weights = DEFAULT_FSRS_WEIGHTS,
) {
  if (Array.isArray(maxInterval)) {
    weights = maxInterval;
    maxInterval = 365;
  }
  const maxI = Math.max(1, Number(maxInterval) || 365);
  const card = fsrsData
    ? { ...fsrsData, history: [...(fsrsData.history || [])] }
    : createDefaultFSRSData();
  const now = new Date(reviewDate);
  let elapsedDays = 0;

  if (card.lastReview) {
    const last = new Date(card.lastReview);
    elapsedDays = Math.max(0, Math.floor((now - last) / (1000 * 60 * 60 * 24)));
  }

  const isNew = card.state === STATE.NEW || !card.lastReview;
  let newD = card.difficulty;
  let newS = card.stability;
  let lapses = card.lapses || 0;
  let newState = card.state;

  if (isNew) {
    // First review
    newD = initDifficulty(rating, weights);
    newS = initStability(rating, weights);
    newState = rating === RATING.AGAIN ? STATE.LEARNING : STATE.REVIEW;
    if (rating === RATING.AGAIN) lapses += 1;
  } else if (card.state === STATE.LEARNING || card.state === STATE.RELEARNING) {
    newD = nextDifficulty(card.difficulty, rating, weights);
    newS = nextShortTermStability(card.stability, rating, weights);
    if (rating >= RATING.GOOD) {
      newState = STATE.REVIEW;
    } else {
      if (rating === RATING.AGAIN) lapses += 1;
    }
  } else {
    // Review of existing card
    const r = forgettingCurve(elapsedDays, card.stability, weights);
    newD = nextDifficulty(card.difficulty, rating, weights);

    if (rating === RATING.AGAIN) {
      lapses += 1;
      newS = nextForgetStability(card.difficulty, card.stability, r, weights);
      newState = STATE.RELEARNING;
    } else {
      newS = nextRecallStability(
        card.difficulty,
        card.stability,
        r,
        rating,
        weights,
      );
      newState = STATE.REVIEW;
    }
  }

  // Ensure minimum stability
  newS = Math.max(newS, 0.1);

  // Compute next scheduled interval capped at maxInterval
  let intervalDays = 1;
  if (rating === RATING.AGAIN) {
    intervalDays = 1;
  } else if (rating === RATING.HARD) {
    intervalDays = Math.min(
      maxI,
      Math.max(1, Math.round(nextInterval(newS, requestRetention, maxI, weights) * 0.7)),
    );
  } else if (rating === RATING.EASY) {
    intervalDays = Math.min(
      maxI,
      Math.max(nextInterval(newS, requestRetention, maxI, weights) + 1, 2),
    );
  } else {
    intervalDays = Math.min(
      maxI,
      nextInterval(newS, requestRetention, maxI, weights),
    );
  }

  // Calculate next review date string
  const nextDate = new Date(now);
  nextDate.setDate(nextDate.getDate() + intervalDays);
  const nextReviewStr = nextDate.toISOString().slice(0, 10);

  // Record history entry
  const historyEntry = {
    date: reviewDate,
    rating,
    stability: newS,
    difficulty: newD,
    elapsedDays,
    scheduledDays: intervalDays,
    nextReview: nextReviewStr,
  };

  return {
    state: newState,
    stability: newS,
    difficulty: newD,
    elapsedDays,
    scheduledDays: intervalDays,
    reps: (card.reps || 0) + 1,
    lapses,
    lastReview: reviewDate,
    nextReview: nextReviewStr,
    retrievability: 1.0,
    history: [...card.history, historyEntry],
  };
}
