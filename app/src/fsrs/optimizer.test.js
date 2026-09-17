import assert from "node:assert/strict";
import {
  extractTrainingDataset,
  computeLoss,
  optimizeParameters,
  getConfidenceLevel,
  getMonthlyRecalibrationStatus,
} from "./optimizer.js";
import { DEFAULT_FSRS_WEIGHTS } from "./constants.js";

async function runOptimizerTests() {
  console.log("=== INICIANDO TESTES DO FSRS v6 OPTIMIZER (MOTOR HÓRUS) ===");

  // ───────────────────────────────────────────────
  // TESTE 1: SISTEMA DE NÍVEIS DE CONFIANÇA
  // ───────────────────────────────────────────────
  console.log("\n--- TESTE 1: Sistema de Níveis de Confiança ---");
  const c1 = getConfidenceLevel(10, 5);
  assert.equal(c1.level, "insufficient");
  assert.equal(c1.isReady, false);
  assert.equal(c1.remaining, 20);
  assert.equal(c1.lambda, 0.05);

  const c2 = getConfidenceLevel(45, 30);
  assert.equal(c2.level, "moderate");
  assert.equal(c2.isReady, true);
  assert.equal(c2.remaining, 0);
  assert.equal(c2.lambda, 0.02);

  const c3 = getConfidenceLevel(120, 80);
  assert.equal(c3.level, "high");
  assert.equal(c3.isReady, true);
  assert.equal(c3.lambda, 0.005);

  const c4 = getConfidenceLevel(300, 200);
  assert.equal(c4.level, "maximum");
  assert.equal(c4.isReady, true);
  assert.equal(c4.lambda, 0.001);

  // 1.5 Amostra no limiar exato (30 revisões, 4 pares de predição - caso real do usuário)
  const cUser = getConfidenceLevel(30, 4);
  assert.equal(cUser.level, "moderate");
  assert.equal(cUser.isReady, true);
  assert.equal(cUser.remaining, 0);
  assert.equal(cUser.lambda, 0.05);

  // 1.6 Amostra com 30 revisões mas 0 repetições de assunto
  const cNoPairs = getConfidenceLevel(30, 0);
  assert.equal(cNoPairs.level, "insufficient");
  assert.equal(cNoPairs.isReady, false);
  assert.equal(cNoPairs.label, "Aguardando 2ª Revisão");

  console.log("✓ Teste 1: Todos os níveis de confiança avaliados com precisão estatística.");

  // ───────────────────────────────────────────────
  // TESTE 2: CICLO MENSAL E VOLUMÉTRICO DE RECALIBRAÇÃO (DUPLO GATILHO)
  // ───────────────────────────────────────────────
  console.log("\n--- TESTE 2: Ciclo Mensal e Volumétrico de Recalibração (Duplo Gatilho) ---");
  // 2.1 Menos de 30 revisões -> aguardando base inicial
  const m1 = getMonthlyRecalibrationStatus(null, 15, 0);
  assert.equal(m1.status, "awaiting_baseline");
  assert.equal(m1.isDue, false);
  assert.equal(m1.daysTarget, 30);
  assert.equal(m1.reviewsTarget, 20);

  // 2.2 Mais de 30 revisões mas nunca calibrado -> pronto para 1ª calibração
  const m2 = getMonthlyRecalibrationStatus(null, 35, 0);
  assert.equal(m2.status, "never_optimized");
  assert.equal(m2.isDue, true);

  // 2.3 Calibrado há 10 dias com +5 revisões -> em dia (nenhum gatilho atingido)
  const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();
  const m3 = getMonthlyRecalibrationStatus(tenDaysAgo, 40, 35);
  assert.equal(m3.status, "up_to_date");
  assert.equal(m3.isDue, false);
  assert.equal(m3.daysSince, 10);
  assert.equal(m3.daysRemaining, 20);
  assert.equal(m3.reviewsSince, 5);
  assert.equal(m3.reviewsRemaining, 15);
  assert.equal(m3.triggerReason, null);
  assert.ok(m3.formattedOptimizedAt !== null);

  // 2.4 Calibrado há 35 dias com +5 revisões -> recomendado por gatilho temporal (30 dias)
  const thirtyFiveDaysAgo = new Date(Date.now() - 35 * 24 * 60 * 60 * 1000).toISOString();
  const m4 = getMonthlyRecalibrationStatus(thirtyFiveDaysAgo, 45, 40);
  assert.equal(m4.status, "recommended");
  assert.equal(m4.isDue, true);
  assert.equal(m4.triggerReason, "temporal");
  assert.equal(m4.daysRemaining, 0);
  assert.equal(m4.reviewsSince, 5);

  // 2.5 Calibrado há 12 dias mas com +25 novas revisões -> recomendado por gatilho volumétrico
  const twelveDaysAgo = new Date(Date.now() - 12 * 24 * 60 * 60 * 1000).toISOString();
  const m5 = getMonthlyRecalibrationStatus(twelveDaysAgo, 70, 45);
  assert.equal(m5.status, "recommended");
  assert.equal(m5.isDue, true);
  assert.equal(m5.triggerReason, "volumetric");
  assert.equal(m5.reviewsSince, 25);
  assert.equal(m5.daysSince, 12);

  // 2.6 Calibrado há 35 dias e com +25 revisões -> ambos os gatilhos atingidos
  const m6 = getMonthlyRecalibrationStatus(thirtyFiveDaysAgo, 70, 45);
  assert.equal(m6.status, "recommended");
  assert.equal(m6.isDue, true);
  assert.equal(m6.triggerReason, "both");

  console.log("✓ Teste 2: Todos os estados do ciclo de recalibração (duplo gatilho) aprovados.");

  // ───────────────────────────────────────────────
  // TESTE 3: EXTRAÇÃO E PROTEÇÃO DE AMOSTRA MÍNIMA (<30 REVISÕES)
  // ───────────────────────────────────────────────
  console.log("\n--- TESTE 3: Proteção de Amostra Mínima ---");
  const smallState = {
    concursos: [
      {
        id: "conc-1",
        disciplines: [
          {
            id: "disc-1",
            subjects: [
              {
                id: "sub-1",
                name: "Direito Constitucional - Direitos Fundamentais",
                fsrs: {
                  history: [
                    { date: "2026-01-01", rating: 3, elapsedDays: 0 },
                    { date: "2026-01-04", rating: 3, elapsedDays: 3 },
                    { date: "2026-01-12", rating: 4, elapsedDays: 8 },
                    { date: "2026-01-30", rating: 3, elapsedDays: 18 },
                  ],
                },
              },
            ],
          },
        ],
      },
    ],
    studySessions: [],
  };

  const smallDataset = extractTrainingDataset(smallState);
  assert.equal(smallDataset.totalReviews, 4);
  assert.equal(smallDataset.confidence.level, "insufficient");
  assert.equal(smallDataset.confidence.isReady, false);

  // Sem force: true, deve recusar calibração para proteger os dados
  const rejectedOpt = await optimizeParameters(smallDataset);
  assert.equal(rejectedOpt.success, false);
  assert.ok(rejectedOpt.message.includes("30 revisões"));
  console.log("✓ Teste 3: Amostra insuficiente bloqueia calibração prematura conforme esperado.");

  // ───────────────────────────────────────────────
  // TESTE 4: TREINAMENTO REALISTA COM BASE SUFICIENTE (>= 30 REVISÕES)
  // ───────────────────────────────────────────────
  console.log("\n--- TESTE 4: Otimização Adam com Amostra Robusta (32 revisões) ---");
  const robustState = {
    concursos: [
      {
        id: "conc-1",
        disciplines: [
          {
            id: "disc-1",
            subjects: [
              {
                id: "sub-1",
                name: "Direito Constitucional",
                fsrs: {
                  history: [
                    { date: "2026-01-01", rating: 3, elapsedDays: 0 },
                    { date: "2026-01-03", rating: 3, elapsedDays: 2 },
                    { date: "2026-01-08", rating: 4, elapsedDays: 5 },
                    { date: "2026-01-20", rating: 3, elapsedDays: 12 },
                    { date: "2026-02-15", rating: 4, elapsedDays: 26 },
                    { date: "2026-03-30", rating: 4, elapsedDays: 43 },
                  ],
                },
              },
              {
                id: "sub-2",
                name: "Direito Administrativo",
                fsrs: {
                  history: [
                    { date: "2026-01-02", rating: 2, elapsedDays: 0 },
                    { date: "2026-01-04", rating: 1, elapsedDays: 2 },
                    { date: "2026-01-07", rating: 3, elapsedDays: 3 },
                    { date: "2026-01-16", rating: 3, elapsedDays: 9 },
                    { date: "2026-02-05", rating: 2, elapsedDays: 20 },
                    { date: "2026-02-15", rating: 3, elapsedDays: 10 },
                    { date: "2026-03-10", rating: 4, elapsedDays: 23 },
                  ],
                },
              },
              {
                id: "sub-3",
                name: "Raciocínio Lógico Matemático",
                fsrs: {
                  history: [
                    { date: "2026-01-05", rating: 4, elapsedDays: 0 },
                    { date: "2026-01-15", rating: 4, elapsedDays: 10 },
                    { date: "2026-02-05", rating: 4, elapsedDays: 21 },
                    { date: "2026-03-01", rating: 3, elapsedDays: 24 },
                    { date: "2026-04-10", rating: 4, elapsedDays: 40 },
                  ],
                },
              },
              {
                id: "sub-4",
                name: "Língua Portuguesa",
                fsrs: {
                  history: [
                    { date: "2026-01-06", rating: 3, elapsedDays: 0 },
                    { date: "2026-01-09", rating: 2, elapsedDays: 3 },
                    { date: "2026-01-15", rating: 3, elapsedDays: 6 },
                    { date: "2026-01-28", rating: 3, elapsedDays: 13 },
                    { date: "2026-02-20", rating: 4, elapsedDays: 23 },
                    { date: "2026-03-25", rating: 4, elapsedDays: 33 },
                    { date: "2026-05-01", rating: 3, elapsedDays: 37 },
                  ],
                },
              },
              {
                id: "sub-5",
                name: "Informática",
                fsrs: {
                  history: [
                    { date: "2026-01-10", rating: 3, elapsedDays: 0 },
                    { date: "2026-01-13", rating: 3, elapsedDays: 3 },
                    { date: "2026-01-20", rating: 4, elapsedDays: 7 },
                    { date: "2026-02-05", rating: 3, elapsedDays: 16 },
                    { date: "2026-02-28", rating: 4, elapsedDays: 23 },
                    { date: "2026-04-05", rating: 4, elapsedDays: 36 },
                    { date: "2026-05-20", rating: 4, elapsedDays: 45 },
                  ],
                },
              },
            ],
          },
        ],
      },
    ],
    studySessions: [],
  };

  const robustDataset = extractTrainingDataset(robustState);
  assert.equal(robustDataset.cards.length, 5);
  assert.equal(robustDataset.totalReviews, 32);
  assert.equal(robustDataset.predictionPairs, 27); // 32 - 5
  assert.equal(robustDataset.confidence.level, "moderate");
  assert.equal(robustDataset.confidence.isReady, true);
  assert.equal(robustDataset.confidence.lambda, 0.02);

  const lossBefore = computeLoss(DEFAULT_FSRS_WEIGHTS, robustDataset);
  assert.ok(lossBefore.logLoss > 0);
  assert.equal(lossBefore.count, 27);

  let progressTicks = 0;
  const optResult = await optimizeParameters(robustDataset, {
    epochs: 35,
    lr: 0.04,
    onProgress: (p) => {
      progressTicks++;
    },
  });

  assert.equal(optResult.success, true);
  assert.equal(optResult.optimizedWeights.length, 21);
  assert.ok(optResult.lossAfter <= optResult.lossBefore + 0.001);
  assert.ok(progressTicks > 0);
  assert.equal(optResult.confidence.level, "moderate");

  console.log(`✓ Teste 4: Otimização Adam concluída com sucesso:`);
  console.log(`  - Total de revisões: ${optResult.datasetStats.totalReviews}`);
  console.log(`  - Pares de predição: ${optResult.datasetStats.predictionPairs}`);
  console.log(`  - Nível de Confiança: ${optResult.confidence.label} (λ=${optResult.confidence.lambda})`);
  console.log(`  - Log-Loss Anterior: ${optResult.lossBefore}`);
  console.log(`  - Log-Loss Otimizado: ${optResult.lossAfter}`);
  console.log(`  - Melhoria: +${optResult.improvementPercent}%`);
  console.log(`  - Amostra dos pesos [w0..w3]: ${optResult.optimizedWeights.slice(0, 4).join(", ")}`);

  console.log("\n=======================================================");
  console.log("TODOS OS TESTES DO OTIMIZADOR HÓRUS PASSARAM COM 100%!");
  console.log("=======================================================");
}

runOptimizerTests().catch((err) => {
  console.error("FALHA NOS TESTES DO OPTIMIZER:", err);
  process.exit(1);
});
