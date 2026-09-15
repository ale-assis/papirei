/* ═══════════════════════════════════════════════
   PAPIREI — FSRS Constants (FSRS v6)
   ═══════════════════════════════════════════════ */

import { default_w, Rating, State } from "ts-fsrs";

/**
 * 21 parâmetros padrão oficiais do FSRS-6.0 (ts-fsrs / fsrs-rs)
 */
export const DEFAULT_FSRS_WEIGHTS = Object.freeze([...default_w]);

/**
 * Avaliação do usuário na revisão (Rating)
 */
export const RATING = Object.freeze({
  AGAIN: Rating.Again, // 1: Errei / Esqueci
  HARD: Rating.Hard,   // 2: Difícil
  GOOD: Rating.Good,   // 3: Bom / Correto
  EASY: Rating.Easy,   // 4: Fácil
});

/**
 * Estados da memória no modelo FSRS (State)
 */
export const STATE = Object.freeze({
  NEW: State.New,               // 0: Nunca revisado
  LEARNING: State.Learning,     // 1: Em fase inicial de aprendizado
  REVIEW: State.Review,         // 2: Em ciclo regular de revisão
  RELEARNING: State.Relearning, // 3: Em ciclo de reaprendizado pós-lapso
});

/**
 * Flag global para seleção do motor FSRS:
 * 'v6' (padrão oficial) | 'v5_legacy' (implementação anterior preservada)
 */
export const FSRS_DEFAULT_ENGINE = "v6";
