/* ═══════════════════════════════════════════════
   PAPIREI — FSRS Regression & Golden Test Suite
   Compara e valida a implementação FSRS v6 contra o FSRS Legado e Golden Cases
   ═══════════════════════════════════════════════ */

import * as legacyFSRS from "../fsrs.legacy.js";
import * as v6FSRS from "./adapter.js";
import { GOLDEN_CASES } from "./goldenCases.js";

let totalTests = 0;
let passedTests = 0;
let failedTests = 0;

function assert(condition, message) {
  totalTests++;
  if (condition) {
    passedTests++;
    console.log(`  ✅ [PASS] ${message}`);
  } else {
    failedTests++;
    console.error(`  ❌ [FAIL] ${message}`);
  }
}

function assertClose(actual, expected, tolerance = 0.05, message) {
  totalTests++;
  const diff = Math.abs(actual - expected);
  if (diff <= tolerance) {
    passedTests++;
    console.log(`  ✅ [PASS] ${message} (esperado: ${expected}, obtido: ${actual})`);
  } else {
    failedTests++;
    console.error(`  ❌ [FAIL] ${message} (esperado: ${expected}, obtido: ${actual}, diff: ${diff.toFixed(4)})`);
  }
}

console.log("\n=======================================================");
console.log("  PAPIREI — SUÍTE DE TESTES DE REGRESSÃO FSRS v6");
console.log("=======================================================\n");

// ── 1. VALIDAÇÃO DOS GOLDEN CASES ──
console.log("📌 1. Validando Golden Cases Oficiais FSRS v6...");
for (const testCase of GOLDEN_CASES) {
  console.log(`\n  --- Caso: ${testCase.name} ---`);
  let card = null;
  for (let i = 0; i < testCase.steps.length; i++) {
    const step = testCase.steps[i];
    card = v6FSRS.scheduleReview(card, step.rating, step.date);
    assertClose(card.stability, step.expected.stability, 0.05, `Passo ${i + 1} - Estabilidade`);
    assertClose(card.difficulty, step.expected.difficulty, 0.05, `Passo ${i + 1} - Dificuldade`);
    assert(card.scheduledDays === step.expected.scheduledDays, `Passo ${i + 1} - scheduledDays: ${card.scheduledDays} == ${step.expected.scheduledDays}`);
    assert(card.nextReview === step.expected.nextReview, `Passo ${i + 1} - nextReview: ${card.nextReview} == ${step.expected.nextReview}`);
    assert(card.state === step.expected.state, `Passo ${i + 1} - state: ${card.state} == ${step.expected.state}`);
    assert(card.lapses === step.expected.lapses, `Passo ${i + 1} - lapses: ${card.lapses} == ${step.expected.lapses}`);
  }
}

// ── 2. COMPARAÇÃO DE CARTÕES NOVOS (NEW) ──
console.log("\n📌 2. Comparando Comportamento em Cartão Novo (New -> First Rating)...");
const ratings = [
  { name: "Again", val: v6FSRS.RATING.AGAIN },
  { name: "Hard", val: v6FSRS.RATING.HARD },
  { name: "Good", val: v6FSRS.RATING.GOOD },
  { name: "Easy", val: v6FSRS.RATING.EASY },
];

for (const r of ratings) {
  const leg = legacyFSRS.scheduleReview(null, r.val, "2026-09-01");
  const v6 = v6FSRS.scheduleReview(null, r.val, "2026-09-01");

  console.log(`\n  Rating: ${r.name}`);
  console.log(`    Legacy: S=${leg.stability}, D=${leg.difficulty}, Interval=${leg.scheduledDays}d, Next=${leg.nextReview}`);
  console.log(`    FSRS v6: S=${v6.stability}, D=${v6.difficulty}, Interval=${v6.scheduledDays}d, Next=${v6.nextReview}`);

  assertClose(v6.stability, leg.stability, 0.05, `${r.name}: Estabilidade inicial alinhada`);
  assertClose(v6.difficulty, leg.difficulty, 0.05, `${r.name}: Dificuldade inicial alinhada`);
  assert(v6.scheduledDays >= 1, `${r.name}: Intervalo válido (>= 1 dia)`);
}

// ── 3. TESTE DE REVISÃO NO MESMO DIA (SAME-DAY REVIEWS, t = 0) ──
console.log("\n📌 3. Testando Revisão no Mesmo Dia (Same-day Review, t = 0)...");
{
  let card = v6FSRS.scheduleReview(null, v6FSRS.RATING.GOOD, "2026-09-01");
  const stabBefore = card.stability;
  // Revisão adicional no mesmo dia com Good
  card = v6FSRS.scheduleReview(card, v6FSRS.RATING.GOOD, "2026-09-01");
  console.log(`  Estabilidade inicial: ${stabBefore} -> Após mesma data Good: ${card.stability}`);
  assert(card.elapsedDays === 0, "elapsedDays deve ser 0 na mesma data");
  assert(card.stability >= stabBefore, "Estabilidade após Good no mesmo dia não deve regredir");
  assert(card.scheduledDays >= 1, "Intervalo agendado deve ser válido (>= 1 dia)");
}

// ── 4. TESTE DE REVISÕES ATRASADAS (OVERDUE REVIEWS, t >> S) ──
console.log("\n📌 4. Testando Revisões com Atraso Acumulado (Overdue Reviews)...");
{
  let card = v6FSRS.scheduleReview(null, v6FSRS.RATING.GOOD, "2026-09-01");
  // Estudo 45 dias depois (quando S era ~2.3)
  const overdueCard = v6FSRS.scheduleReview(card, v6FSRS.RATING.GOOD, "2026-10-16");
  console.log(`  Revisão com 45 dias de atraso: S=${overdueCard.stability}, D=${overdueCard.difficulty}, Interval=${overdueCard.scheduledDays}d`);
  assert(overdueCard.elapsedDays === 45, "elapsedDays registrado corretamente como 45");
  assert(overdueCard.stability > card.stability, "Efeito de espaçamento: retenção bem-sucedida após atraso eleva a estabilidade");
  assert(overdueCard.scheduledDays > 10, "Novo intervalo expande substancialmente após sucesso sob atraso");
}

// ── 5. TESTE DE RESPEITO AO TETO DE INTERVALO MÁXIMO (maxInterval) ──
console.log("\n📌 5. Testando Limite de maxInterval...");
{
  const cardHighS = {
    state: v6FSRS.STATE.REVIEW,
    stability: 500,
    difficulty: 2.0,
    elapsedDays: 100,
    scheduledDays: 100,
    reps: 5,
    lapses: 0,
    lastReview: "2026-01-01",
    nextReview: "2026-04-11",
    history: [],
  };
  const result = v6FSRS.scheduleReview(cardHighS, v6FSRS.RATING.EASY, "2026-04-11", 0.9, 90);
  assert(result.scheduledDays === 90, `Intervalo limitado estritamente a 90 dias (obtido: ${result.scheduledDays})`);
}

// ── 6. CONFORMIDADE DO HISTÓRICO PARA O OPTIMIZER ──
console.log("\n📌 6. Validando Conformidade dos Dados de Histórico para o Optimizer...");
{
  let card = v6FSRS.scheduleReview(null, v6FSRS.RATING.GOOD, "2026-09-01");
  card = v6FSRS.scheduleReview(card, v6FSRS.RATING.AGAIN, "2026-09-04");
  const lastHistory = card.history[card.history.length - 1];

  assert(lastHistory.date === "2026-09-04", "Histórico possui campo date");
  assert(lastHistory.rating === v6FSRS.RATING.AGAIN, "Histórico possui rating");
  assert(typeof lastHistory.stability === "number", "Histórico possui stability numérico");
  assert(typeof lastHistory.difficulty === "number", "Histórico possui difficulty numérico");
  assert(typeof lastHistory.elapsedDays === "number", "Histórico possui elapsedDays numérico");
  assert(typeof lastHistory.scheduledDays === "number", "Histórico possui scheduledDays numérico");
  assert(typeof lastHistory.state === "number", "Histórico possui state original para o revlog");
  assert(typeof lastHistory.reviewTime === "number", "Histórico possui timestamp UTC (ms) para o revlog");
}

console.log("\n=======================================================");
console.log(`  RESULTADO: ${passedTests}/${totalTests} testes passaram. (${failedTests} falhas)`);
console.log("=======================================================\n");

if (failedTests > 0) {
  process.exit(1);
} else {
  console.log("🎉 Todos os testes de regressão e validação FSRS v6 foram aprovados com sucesso!\n");
}
