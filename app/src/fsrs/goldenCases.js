/* ═══════════════════════════════════════════════
   PAPIREI — FSRS Golden Cases (FSRS v6 Reference Cases)
   Casos canônicos de referência para testes e blindagem contra regressão
   ═══════════════════════════════════════════════ */

import { RATING, STATE } from "./constants.js";

export const GOLDEN_CASES = [
  {
    id: "canonical_standard_progression",
    name: "Progressão Padrão: Good -> Good -> Good",
    steps: [
      {
        action: "review",
        rating: RATING.GOOD,
        date: "2026-09-01",
        expected: {
          stability: 2.3065,
          difficulty: 2.1181,
          scheduledDays: 2,
          nextReview: "2026-09-03",
          state: STATE.REVIEW,
          lapses: 0,
        },
      },
      {
        action: "review",
        rating: RATING.GOOD,
        date: "2026-09-03",
        expected: {
          stability: 10.9643,
          difficulty: 2.1112,
          scheduledDays: 11,
          nextReview: "2026-09-14",
          state: STATE.REVIEW,
          lapses: 0,
        },
      },
      {
        action: "review",
        rating: RATING.GOOD,
        date: "2026-09-17",
        expected: {
          stability: 52.7138,
          difficulty: 2.1043,
          scheduledDays: 53,
          nextReview: "2026-11-09",
          state: STATE.REVIEW,
          lapses: 0,
        },
      },
    ],
  },
  {
    id: "canonical_lapse_and_recovery",
    name: "Fluxo de Esquecimento (Lapso) e Recuperação: Good -> Again -> Good",
    steps: [
      {
        action: "review",
        rating: RATING.GOOD,
        date: "2026-09-01",
        expected: {
          stability: 2.3065,
          difficulty: 2.1181,
          scheduledDays: 2,
          nextReview: "2026-09-03",
          state: STATE.REVIEW,
          lapses: 0,
        },
      },
      {
        action: "review",
        rating: RATING.AGAIN,
        date: "2026-09-05",
        expected: {
          stability: 0.6614,
          difficulty: 7.3945,
          scheduledDays: 1,
          nextReview: "2026-09-06",
          state: STATE.RELEARNING,
          lapses: 1,
        },
      },
      {
        action: "review",
        rating: RATING.GOOD,
        date: "2026-09-06",
        expected: {
          stability: 2.4844,
          difficulty: 7.3823,
          scheduledDays: 2,
          nextReview: "2026-09-08",
          state: STATE.REVIEW,
          lapses: 1,
        },
      },
    ],
  },
];
