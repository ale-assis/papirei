/* ═══════════════════════════════════════════════
   PAPIREI — FSRS v6 Optimizer (Motor Matemático Hórus)
   Otimizador de calibração periódica de parâmetros DSR
   baseado em Máxima Verossimilhança (Log-Loss) e Adam Optimizer.
   Suporta Sistema de Níveis de Confiança e Ciclo Mensal de Recalibração.
   ═══════════════════════════════════════════════ */

import { FSRSAlgorithm, clipParameters, default_w } from "ts-fsrs";
import { DEFAULT_FSRS_WEIGHTS } from "./constants.js";

/**
 * Avalia o Nível de Confiança estatística da amostra do concurseiro
 * e determina o fator de regularização bayesiana (L2 lambda).
 */
export function getConfidenceLevel(totalReviews = 0, predictionPairs = 0) {
  if (totalReviews < 30) {
    const remaining = Math.max(0, 30 - totalReviews);
    return {
      level: "insufficient",
      label: "Amostra Insuficiente",
      minRequired: 30,
      current: totalReviews,
      remaining,
      isReady: false,
      lambda: 0.05,
      description: `São necessárias ao menos 30 revisões para calibrar seus parâmetros com segurança estatística (faltam ${remaining}).`,
    };
  }

  if (predictionPairs < 1) {
    return {
      level: "insufficient",
      label: "Aguardando 2ª Revisão",
      minRequired: 30,
      current: totalReviews,
      remaining: 0,
      isReady: false,
      lambda: 0.05,
      description: "É necessário ao menos 1 par de revisões no mesmo assunto para que o modelo consiga avaliar o decaimento da memória com o tempo decorrido.",
    };
  }

  if (totalReviews < 100) {
    const lambda = predictionPairs < 10 ? 0.05 : 0.02;
    return {
      level: "moderate",
      label: "Confiança Moderada",
      minRequired: 30,
      current: totalReviews,
      remaining: 0,
      isReady: true,
      lambda,
      description: "Amostra preliminar suficiente para ajustar o decaimento geral da memória e estabilidades iniciais com forte ancoragem de segurança bayesiana.",
    };
  }

  if (totalReviews < 250) {
    return {
      level: "high",
      label: "Confiança Alta",
      minRequired: 30,
      current: totalReviews,
      remaining: 0,
      isReady: true,
      lambda: 0.005,
      description: "Volume robusto para um edital de concurso. O modelo personaliza a sensibilidade às notas com alta precisão preditiva.",
    };
  }

  return {
    level: "maximum",
    label: "Confiança Plena",
    minRequired: 30,
    current: totalReviews,
    remaining: 0,
    isReady: true,
    lambda: 0.001,
    description: "Base consolidada com centenas de sessões reais. Os parâmetros refletem com máxima fidelidade sua curva individual de retenção.",
  };
}

/**
 * Formata a data ISO de calibração para exibição amigável em pt-BR (DD/MM/AAAA às HH:mm).
 */
export function formatCalibrationDate(isoDateStr) {
  if (!isoDateStr) return null;
  try {
    const d = new Date(isoDateStr);
    if (isNaN(d.getTime())) return null;
    const dia = String(d.getDate()).padStart(2, "0");
    const mes = String(d.getMonth() + 1).padStart(2, "0");
    const ano = d.getFullYear();
    const horas = String(d.getHours()).padStart(2, "0");
    const minutos = String(d.getMinutes()).padStart(2, "0");
    return `${dia}/${mes}/${ano} às ${horas}:${minutos}`;
  } catch {
    return null;
  }
}

/**
 * Avalia o estado do Ciclo Mensal e Volumétrico de Recalibração do concurseiro.
 * Avalia o duplo gatilho inteligente: temporal (30 dias) e volumétrico (+20 revisões).
 */
export function getMonthlyRecalibrationStatus(optimizedAt, totalReviews = 0, lastOptimizedReviewsCount = 0, predictionPairs = null) {
  const formattedOptimizedAt = formatCalibrationDate(optimizedAt);
  const reviewsAtCalibration = Number(lastOptimizedReviewsCount) || 0;

  if (totalReviews < 30) {
    const remaining = Math.max(0, 30 - totalReviews);
    return {
      status: "awaiting_baseline",
      badgeClass: "pill-pending",
      badgeText: `Base inicial (${totalReviews}/30)`,
      label: `Base inicial em construção (${totalReviews}/30 revisões · Faltam ${remaining})`,
      isDue: false,
      daysSince: null,
      daysRemaining: 0,
      daysTarget: 30,
      reviewsSince: 0,
      reviewsRemaining: 20,
      reviewsTarget: 20,
      reviewsAtCalibration: 0,
      optimizedAt: null,
      formattedOptimizedAt: null,
      triggerReason: null,
    };
  }

  if (predictionPairs !== null && predictionPairs < 1) {
    return {
      status: "awaiting_pairs",
      badgeClass: "pill-pending",
      badgeText: "Aguardando 2ª revisão",
      label: "Aguardando repetição de assunto para cálculo de retrievability",
      isDue: false,
      daysSince: null,
      daysRemaining: 0,
      daysTarget: 30,
      reviewsSince: 0,
      reviewsRemaining: 20,
      reviewsTarget: 20,
      reviewsAtCalibration: 0,
      optimizedAt: null,
      formattedOptimizedAt: null,
      triggerReason: null,
    };
  }

  if (!optimizedAt) {
    return {
      status: "never_optimized",
      badgeClass: "pill-primary",
      badgeText: "Pronto para 1ª calibração",
      label: `Pronto para a 1ª calibração pessoal (${totalReviews} revisões concluídas)`,
      isDue: true,
      daysSince: null,
      daysRemaining: 0,
      daysTarget: 30,
      reviewsSince: totalReviews,
      reviewsRemaining: 0,
      reviewsTarget: 20,
      reviewsAtCalibration: 0,
      optimizedAt: null,
      formattedOptimizedAt: null,
      triggerReason: null,
    };
  }

  const optDate = new Date(optimizedAt);
  const now = new Date();
  const diffMs = Math.max(0, now.getTime() - optDate.getTime());
  const daysSince = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  const reviewsSince = Math.max(0, totalReviews - reviewsAtCalibration);

  const daysRemaining = Math.max(0, 30 - daysSince);
  const reviewsRemaining = Math.max(0, 20 - reviewsSince);

  const isTemporalDue = daysSince >= 30;
  const isVolumetricDue = reviewsSince >= 20;
  const isDue = isTemporalDue || isVolumetricDue;

  let triggerReason = null;
  if (isTemporalDue && isVolumetricDue) {
    triggerReason = "both";
  } else if (isTemporalDue) {
    triggerReason = "temporal";
  } else if (isVolumetricDue) {
    triggerReason = "volumetric";
  }

  if (isDue) {
    let reasonText = "";
    if (triggerReason === "both") {
      reasonText = `gatilhos temporal e volumétrico atingidos: ${daysSince} dias e +${reviewsSince} revisões`;
    } else if (triggerReason === "temporal") {
      reasonText = `gatilho temporal de 30 dias atingido (${daysSince} dias decorridos · +${reviewsSince} revisões)`;
    } else {
      reasonText = `gatilho volumétrico atingido (+${reviewsSince} revisões em ${daysSince} dias)`;
    }

    return {
      status: "recommended",
      badgeClass: "pill-primary",
      badgeText: "Recalibração recomendada",
      label: `Recalibração recomendada (${reasonText})`,
      isDue: true,
      daysSince,
      daysRemaining: 0,
      daysTarget: 30,
      reviewsSince,
      reviewsRemaining: 0,
      reviewsTarget: 20,
      reviewsAtCalibration,
      optimizedAt,
      formattedOptimizedAt,
      triggerReason,
    };
  }

  return {
    status: "up_to_date",
    badgeClass: "pill-done",
    badgeText: "Agendador em dia",
    label: `Agendador calibrado e estável (ajustado há ${daysSince} dias · faltam ~${daysRemaining} dias ou +${reviewsRemaining} revisões)`,
    isDue: false,
    daysSince,
    daysRemaining,
    daysTarget: 30,
    reviewsSince,
    reviewsRemaining,
    reviewsTarget: 20,
    reviewsAtCalibration,
    optimizedAt,
    formattedOptimizedAt,
    triggerReason: null,
  };
}

/**
 * Extrai o conjunto de dados de revisões a partir do estado global ou passado
 * Retorna sequências ordenadas por assunto para reprodução temporal exata.
 */
export function extractTrainingDataset(state, allowedSubjectIds = null) {
  const allowedSet = allowedSubjectIds
    ? (allowedSubjectIds instanceof Set ? allowedSubjectIds : new Set(allowedSubjectIds))
    : null;
  const cards = [];
  const processedSubjectIds = new Set();

  (state?.concursos || []).forEach((c) => {
    (c.disciplines || []).forEach((d) => {
      (d.subjects || []).forEach((s) => {
        if (allowedSet && !allowedSet.has(s.id)) return;
        processedSubjectIds.add(s.id);
        const history = Array.isArray(s.fsrs?.history) ? s.fsrs.history : [];
        if (history.length > 0) {
          const sorted = [...history].sort((a, b) => {
            const ta = a.reviewTime || (a.date ? new Date(a.date).getTime() : 0);
            const tb = b.reviewTime || (b.date ? new Date(b.date).getTime() : 0);
            return ta - tb;
          });

          const reviews = sorted.map((h, idx) => {
            let elapsed = Number(h.elapsedDays);
            if (isNaN(elapsed) || elapsed < 0) {
              if (idx === 0) {
                elapsed = 0;
              } else {
                const prev = sorted[idx - 1];
                const dPrev = new Date(prev.date || prev.reviewTime);
                const dCur = new Date(h.date || h.reviewTime);
                elapsed = Math.max(0, Math.round((dCur - dPrev) / (1000 * 60 * 60 * 24)));
              }
            }
            return {
              rating: Math.min(4, Math.max(1, Number(h.rating) || 3)),
              elapsedDays: elapsed,
              date: h.date,
            };
          });

          cards.push({ subjectId: s.id, name: s.name, reviews });
        }
      });
    });
  });

  // Também incorpora sessões de estudo que possuam rating registrado
  const sessions = Array.isArray(state?.studySessions) ? state.studySessions : [];
  const sessionsBySubject = new Map();
  sessions.forEach((sess) => {
    const r = Number(sess.rating);
    if (sess.assuntoId && r >= 1 && r <= 4) {
      if (allowedSet && !allowedSet.has(sess.assuntoId)) return;
      if (!sessionsBySubject.has(sess.assuntoId)) {
        sessionsBySubject.set(sess.assuntoId, []);
      }
      sessionsBySubject.get(sess.assuntoId).push(sess);
    }
  });

  sessionsBySubject.forEach((sessList, subId) => {
    if (!processedSubjectIds.has(subId) || cards.every((c) => c.subjectId !== subId)) {
      const sorted = [...sessList].sort(
        (a, b) => new Date(a.completedAt).getTime() - new Date(b.completedAt).getTime(),
      );
      const reviews = sorted.map((s, idx) => {
        let elapsed = 0;
        if (idx > 0) {
          const dPrev = new Date(sorted[idx - 1].completedAt);
          const dCur = new Date(s.completedAt);
          elapsed = Math.max(0, Math.round((dCur - dPrev) / (1000 * 60 * 60 * 24)));
        }
        return {
          rating: Number(s.rating),
          elapsedDays: elapsed,
          date: s.completedAt,
        };
      });
      if (reviews.length > 0) {
        cards.push({ subjectId: subId, name: "Assunto", reviews });
      }
    }
  });

  let totalReviews = 0;
  let predictionPairs = 0;
  cards.forEach((c) => {
    totalReviews += c.reviews.length;
    if (c.reviews.length > 1) {
      predictionPairs += c.reviews.length - 1;
    }
  });

  const confidence = getConfidenceLevel(totalReviews, predictionPairs);

  return { cards, totalReviews, predictionPairs, confidence };
}

/**
 * Executa a reprodução das revisões com os pesos fornecidos e calcula o Log-Loss (BCE)
 * mais a penalidade de regularização L2 em relação aos pesos oficiais FSRS v6.
 */
export function computeLoss(weights, dataset, l2Lambda = null) {
  if (!dataset || dataset.predictionPairs === 0) {
    return { loss: 0, logLoss: 0, count: 0 };
  }

  const effectiveLambda = typeof l2Lambda === "number"
    ? l2Lambda
    : (dataset.confidence?.lambda ?? 0.005);

  const safeW = clipParameters([...weights], 1);
  const algo = new FSRSAlgorithm({
    w: safeW,
    request_retention: 0.9,
    maximum_interval: 365,
    enable_fuzz: false,
    enable_short_term: true,
  });

  let totalBCE = 0;
  let count = 0;

  for (const card of dataset.cards) {
    if (!card.reviews || card.reviews.length <= 1) continue;

    let memory = null;
    for (let i = 0; i < card.reviews.length; i++) {
      const rev = card.reviews[i];
      const g = rev.rating;
      const t = rev.elapsedDays;

      if (i === 0) {
        memory = algo.next_state(null, 0, g);
      } else {
        const rPred = Math.min(Math.max(algo.forgetting_curve(t, memory.stability), 1e-5), 1 - 1e-5);
        const y = g >= 2 ? 1.0 : 0.0;
        const bce = -(y * Math.log(rPred) + (1.0 - y) * Math.log(1.0 - rPred));

        totalBCE += bce;
        count++;

        memory = algo.next_state(memory, t, g);
      }
    }
  }

  const avgLogLoss = count > 0 ? totalBCE / count : 0;

  // Penalidade de ancoragem bayesiana (L2) aos pesos padrão do FSRS v6
  let penalty = 0;
  const defW = DEFAULT_FSRS_WEIGHTS;
  for (let j = 0; j < 21; j++) {
    const scale = Math.max(Math.abs(defW[j]), 0.1);
    const diff = (safeW[j] - defW[j]) / scale;
    penalty += diff * diff;
  }

  const totalLoss = avgLogLoss + effectiveLambda * penalty;
  return { loss: totalLoss, logLoss: avgLogLoss, count };
}

/**
 * Otimiza os 21 pesos do FSRS utilizando Gradiente Descendente com Adam
 * e projeção nos limites físicos válidos (clipParameters).
 *
 * @param {Object} dataset - Dados extraídos via extractTrainingDataset
 * @param {Object} options - Parâmetros do otimizador { epochs, lr, l2Lambda, initialWeights, force, onProgress }
 * @returns {Promise<Object>} Resultado da otimização
 */
export async function optimizeParameters(dataset, options = {}) {
  const confidence = dataset.confidence || getConfidenceLevel(dataset.totalReviews, dataset.predictionPairs);
  const {
    epochs = 45,
    lr = 0.04,
    l2Lambda = confidence.lambda,
    initialWeights = DEFAULT_FSRS_WEIGHTS,
    force = false,
    onProgress = null,
  } = options;

  if (!confidence.isReady && !force) {
    return {
      success: false,
      message: confidence.description,
      lossBefore: 0,
      lossAfter: 0,
      improvementPercent: 0,
      optimizedWeights: [...initialWeights],
      optimizedAt: new Date().toISOString(),
      confidence,
    };
  }

  let currentW = clipParameters([...initialWeights], 1);
  const initialLossResult = computeLoss(currentW, dataset, l2Lambda);
  const lossBefore = initialLossResult.logLoss;

  if (dataset.predictionPairs === 0) {
    return {
      success: false,
      message: "Histórico insuficiente para calibração. São necessárias pelo menos 2 revisões no mesmo assunto.",
      lossBefore: 0,
      lossAfter: 0,
      improvementPercent: 0,
      optimizedWeights: [...initialWeights],
      optimizedAt: new Date().toISOString(),
      confidence,
    };
  }

  // Estado do otimizador Adam
  let m = new Array(21).fill(0);
  let v = new Array(21).fill(0);
  const beta1 = 0.9;
  const beta2 = 0.999;
  const eps = 1e-8;

  let bestW = [...currentW];
  let bestLoss = initialLossResult.loss;

  for (let ep = 1; ep <= epochs; ep++) {
    // Cálculo do gradiente numérico via diferenças centrais
    const grad = new Array(21).fill(0);
    for (let j = 0; j < 21; j++) {
      const step = 1e-4 * Math.max(Math.abs(currentW[j]), 0.1);
      const wPlus = [...currentW];
      const wMinus = [...currentW];
      wPlus[j] += step;
      wMinus[j] -= step;

      const lossPlus = computeLoss(wPlus, dataset, l2Lambda).loss;
      const lossMinus = computeLoss(wMinus, dataset, l2Lambda).loss;
      grad[j] = (lossPlus - lossMinus) / (2 * step);
    }

    // Atualização Adam
    for (let j = 0; j < 21; j++) {
      m[j] = beta1 * m[j] + (1 - beta1) * grad[j];
      v[j] = beta2 * v[j] + (1 - beta2) * (grad[j] * grad[j]);

      const mHat = m[j] / (1 - Math.pow(beta1, ep));
      const vHat = v[j] / (1 - Math.pow(beta2, ep));

      currentW[j] -= lr * (mHat / (Math.sqrt(vHat) + eps));
    }

    // Projeção nos limites físicos válidos do ts-fsrs
    currentW = clipParameters(currentW, 1);

    const curLossResult = computeLoss(currentW, dataset, l2Lambda);
    if (curLossResult.loss < bestLoss) {
      bestLoss = curLossResult.loss;
      bestW = [...currentW];
    }

    // Notificação de progresso assíncrono para a UI a cada 5 épocas
    if (onProgress && (ep % 5 === 0 || ep === epochs)) {
      const progressPercent = Math.round((ep / epochs) * 100);
      onProgress({
        epoch: ep,
        totalEpochs: epochs,
        progressPercent,
        currentLogLoss: curLossResult.logLoss,
      });
      // Permite que a thread da UI renderize a barra de progresso
      await new Promise((resolve) => setTimeout(resolve, 15));
    }
  }

  const finalLossResult = computeLoss(bestW, dataset, l2Lambda);
  const lossAfter = finalLossResult.logLoss;
  const improvement = lossBefore > 0
    ? Math.max(0, ((lossBefore - lossAfter) / lossBefore) * 100)
    : 0;

  const roundedWeights = bestW.map((n) => Number(n.toFixed(4)));

  return {
    success: true,
    lossBefore: Number(lossBefore.toFixed(4)),
    lossAfter: Number(lossAfter.toFixed(4)),
    improvementPercent: Number(improvement.toFixed(1)),
    optimizedWeights: roundedWeights,
    datasetStats: {
      totalReviews: dataset.totalReviews,
      predictionPairs: dataset.predictionPairs,
      cardsCount: dataset.cards.length,
    },
    confidence,
    optimizedAt: new Date().toISOString(),
  };
}
