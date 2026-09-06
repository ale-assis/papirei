/* ═══════════════════════════════════════════════
   TESTE AUTOMATIZADO: Molho & Estagnação Estratégica vs FSRS
   Verifica a soberania biológica do FSRS e o papel do Osíris
   ═══════════════════════════════════════════════ */

// Setup global mocks for Node environment
if (typeof globalThis.localStorage === "undefined") {
  const store = {};
  globalThis.localStorage = {
    getItem: (k) => store[k] || null,
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
    clear: () => { Object.keys(store).forEach(k => delete store[k]); },
  };
}
if (typeof globalThis.window === "undefined") {
  globalThis.window = globalThis;
}

import assert from "node:assert";
const {
  scheduleReview,
  previewIntervals,
  computeRetrievabilityToday,
  RATING,
  STATE,
  createDefaultFSRSData,
} = await import("../src/fsrs.js");

const {
  computePapireiScores,
  getTodayRecommendations,
  recordStrategicContact,
  S,
} = await import("../src/state.js");

console.log("🧪 Iniciando testes: Soberania do FSRS e Estagnação Estratégica...");

// ── TESTE 1: Integridade Biológica do FSRS ──
console.log("\n1. Testando que o FSRS calcula intervalo longo e não é alterado...");
let card = createDefaultFSRSData();
// Simula primeira revisão com rating EASY para gerar estabilidade e intervalo longos
const reviewDate = "2026-08-01";
const sim = scheduleReview(card, RATING.EASY, reviewDate, 0.9);

assert.ok(sim.scheduledDays >= 8, `Intervalo agendado deve ser longo (obtido: ${sim.scheduledDays}d)`);
assert.strictEqual(sim.lastReview, reviewDate);
assert.ok(sim.stability > 0);
console.log(`   ✓ Cartão agendado com estabilidade de ${sim.stability}d e intervalo de ${sim.scheduledDays}d.`);

// ── TESTE 2: Simulação de Assunto com Intervalo de 34 dias no Papirei ──
console.log("\n2. Testando comportamento com 7 dias sem contato (antigo 'limite de molho')...");
// Configura concurso e assunto mock no estado S
const concId = "conc-test-1";
const discId = "disc-test-1";
const subId = "sub-test-1";

// Cria cartão artificial com estabilidade de 34 dias revisado há 7 dias
const today = new Date("2026-09-03T12:00:00");
const lastReviewDate = "2026-08-27"; // Há exatamente 7 dias
const nextReviewDate = "2026-09-30"; // Daqui a 27 dias (total 34 dias de intervalo)

S.concursos = [
  {
    id: concId,
    name: "Concurso Teste FSRS",
    mode: "exam",
    active: true,
    disciplines: [
      {
        id: discId,
        name: "Direito Administrativo",
        order: 0,
        weight: 50,
        questionCount: 10,
        tags: [],
        subjects: [
          {
            id: subId,
            name: "Atos Administrativos",
            finished: true,
            isPriority: false,
            metrics: { totalQuestions: 10, correctQuestions: 7, errorRate: 0.3 },
            studiedDates: [lastReviewDate],
            fsrs: {
              state: STATE.REVIEW,
              stability: 34.0,
              difficulty: 4.5,
              elapsedDays: 7,
              scheduledDays: 34,
              reps: 2,
              lapses: 0,
              lastReview: lastReviewDate,
              nextReview: nextReviewDate,
              retrievability: 0.96,
              history: [],
            },
          },
        ],
      },
    ],
  },
];
S.revisaoConfig = {
  slotMinutes: 40,
  requestRetention: 0.9,
  weights: { urgency: 0.5, difficulty: 0.3, relevance: 0.2 },
};

// Executa o ranqueamento do Osíris no 7º dia
const scores7 = computePapireiScores(concId, "2026-09-03", "normal");
assert.strictEqual(scores7.length, 1);
const cand7 = scores7[0];

console.log(`   Retenção estimada aos 7d: ${(cand7.retrievability * 100).toFixed(1)}%`);
console.log(`   Urgência Ui calculada: ${cand7.urgency.toFixed(4)}`);
console.log(`   Estagnação dias (deltaDays): ${cand7.stagnationDays}`);
console.log(`   Fator de estagnação Ei: ${cand7.stagnationFactor}`);
console.log(`   isDue (está vencido para revisão hoje?): ${cand7.isDue}`);
console.log(`   dias até próxima revisão: ${cand7.daysUntilNextReview}d`);

// Asserções críticas:
assert.ok(cand7.retrievability > 0.90, "Retenção biológica aos 7d deve ser alta (>90%)");
assert.ok(cand7.urgency < 0.05, `Urgência Ui deve ser puramente biológica e muito baixa (obtido: ${cand7.urgency})`);
assert.strictEqual(cand7.isDue, false, "Assunto aos 7d com intervalo de 34d NÃO pode ser isDue=true!");
assert.strictEqual(cand7.daysUntilNextReview, 27, "Devem faltar exatamente 27 dias para a revisão.");

// Testa recomendação diária: não deve forçar primary se não há cartões devidos
const rec7 = getTodayRecommendations(concId, "normal", "2026-09-03");
assert.strictEqual(rec7.todayCandidates.length, 0, "todayCandidates deve estar vazio.");
assert.strictEqual(rec7.primary, null, "primary deve ser null pois não há revisões biológicas vencidas hoje.");
assert.strictEqual(rec7.futureCandidates.length, 1, "futureCandidates deve conter o assunto agendado.");
console.log("   ✓ Assunto aos 7 dias com intervalo de 34d NÃO é considerado vencido e não polui a fila de hoje.");

// ── TESTE 3: Progressão da Estagnação Estratégica aos 3, 7, 14 e 30 dias ──
console.log("\n3. Testando evolução da estagnação aos 3, 7, 14 e 30 dias sem contato...");
S.revisaoConfig.filterTemperatures = { hot: 1.0, warm: 1.0, cold: 1.0 };

function simulateDays(days) {
  const d = new Date(today);
  d.setDate(d.getDate() - days);
  const pastStr = d.toISOString().slice(0, 10);
  const subject = S.concursos[0].disciplines[0].subjects[0];
  subject.studiedDates = [pastStr];
  subject.fsrs.lastReview = pastStr;
  delete subject.lastStrategicContact;

  const res = computePapireiScores(concId, "2026-09-03", "normal");
  return res[0];
}

const c3 = simulateDays(3);
const c7 = simulateDays(7);
const c14 = simulateDays(14);
const c30 = simulateDays(30);

console.log(`   3 dias sem contato: Ei = ${c3.stagnationFactor} | Score = ${c3.score} | isDue = ${c3.isDue}`);
console.log(`   7 dias sem contato: Ei = ${c7.stagnationFactor} | Score = ${c7.score} | isDue = ${c7.isDue}`);
console.log(`   14 dias sem contato: Ei = ${c14.stagnationFactor} | Score = ${c14.score} | isDue = ${c14.isDue}`);
console.log(`   30 dias sem contato: Ei = ${c30.stagnationFactor} | Score = ${c30.score} | isDue = ${c30.isDue}`);

// Asserções da função contínua de estagnação:
assert.ok(c3.stagnationFactor < c7.stagnationFactor, "Estagnação aos 3d deve ser menor que aos 7d");
assert.ok(c7.stagnationFactor < c14.stagnationFactor, "Estagnação aos 7d deve ser menor que aos 14d");
assert.ok(c14.stagnationFactor < c30.stagnationFactor, "Estagnação aos 14d deve ser menor que aos 30d");
assert.ok(c3.score <= c7.score, "Score deve ser monótono crescente com a estagnação");
assert.ok(c7.score <= c14.score, "Score aos 14d deve ser maior ou igual que aos 7d");
assert.ok(c14.score <= c30.score, "Score aos 30d deve ser maior que aos 14d");

// Confirma que nenhum deles teve o FSRS violado
assert.strictEqual(c3.isDue, false);
assert.strictEqual(c7.isDue, false);
assert.strictEqual(c14.isDue, false);
assert.strictEqual(c30.isDue, false);
console.log("   ✓ A estagnação modula suavemente o score sem quebrar a curva do FSRS e sem forçar isDue.");

// ── TESTE 4: Vencimento Legítimo do FSRS aos 34 dias ──
console.log("\n4. Testando vencimento legítimo pelo FSRS aos 35 dias...");
const c35 = simulateDays(35);
console.log(`   35 dias sem contato: Retenção = ${(c35.retrievability * 100).toFixed(1)}% | isDue = ${c35.isDue} | dias = ${c35.daysUntilNextReview}d`);
assert.strictEqual(c35.isDue, true, "Aos 35 dias (passado do intervalo de 34d), o FSRS deve marcar isDue=true!");
const rec35 = getTodayRecommendations(concId, "normal", "2026-09-03");
assert.strictEqual(rec35.todayCandidates.length, 1, "todayCandidates deve ter 1 cartão vencido.");
assert.strictEqual(rec35.primary.subjectId, subId, "primary deve ser o assunto agora legitimamente vencido.");
console.log("   ✓ Assunto venceu exclusivamente por determinação biológica do FSRS.");

// ── TESTE 5: Contato Estratégico vs Revisão FSRS ──
console.log("\n5. Testando Contato Estratégico (não altera estado interno do FSRS)...");
// Configura assunto novamente para 14 dias sem contato
const subObj = S.concursos[0].disciplines[0].subjects[0];
subObj.fsrs = {
  state: STATE.REVIEW,
  stability: 34.0,
  difficulty: 4.5,
  elapsedDays: 14,
  scheduledDays: 34,
  reps: 2,
  lapses: 0,
  lastReview: "2026-08-20",
  nextReview: "2026-09-23",
  retrievability: 0.92,
  history: [{ date: "2026-08-20", rating: 3 }],
};
subObj.studiedDates = ["2026-08-20"];

const initialFSRS = JSON.stringify(subObj.fsrs);

// Registra um contato estratégico de 25 min hoje
const resContact = recordStrategicContact(concId, discId, subId, "2026-09-03", 25);
assert.strictEqual(resContact.success, true);
assert.strictEqual(resContact.session.sessionType, "strategic_contact");
assert.strictEqual(subObj.lastStrategicContact, "2026-09-03");

// Confirma que o FSRS NÃO FOI TOCADO
const finalFSRS = JSON.stringify(subObj.fsrs);
assert.strictEqual(initialFSRS, finalFSRS, "O objeto sub.fsrs deve permanecer RIGOROSAMENTE IDÊNTICO após contato estratégico!");

// Ao recalcular o score pós contato, a estagnação deve ter sido zerada
const scoresAfterContact = computePapireiScores(concId, "2026-09-03", "normal");
assert.strictEqual(scoresAfterContact[0].stagnationDays, 0, "stagnationDays deve ser 0 após contato estratégico.");
assert.strictEqual(scoresAfterContact[0].stagnationFactor, 0, "stagnationFactor deve ser 0 após contato estratégico.");
console.log("   ✓ Contato estratégico zerou a estagnação e preservou 100% o agendamento FSRS.");

// ── TESTE 6: Assuntos Novos não integram o Osíris e NUNCA são sugeridos no Card Hero ──
console.log("\n6. Testando que Assuntos Novos não integram o Osíris e NUNCA são sugeridos no Card Hero...");
const newSubId = "sub-test-new";
S.concursos[0].disciplines[0].subjects.push({
  id: newSubId,
  name: "Controle de Constitucionalidade",
  finished: true,
  isPriority: false,
  metrics: { totalQuestions: 0, correctQuestions: 0, errorRate: 0.0 },
  studiedDates: [],
  fsrs: createDefaultFSRSData(),
});

// Configura o assunto anterior como futuro (não vencido hoje)
subObj.fsrs.nextReview = "2026-10-15";
subObj.fsrs.lastReview = "2026-09-01";
subObj.fsrs.stability = 45;

const scoresWithNew = computePapireiScores(concId, "2026-09-03", "normal");
const newCandidate = scoresWithNew.find((c) => c.subjectId === newSubId);
assert.ok(newCandidate, "Assunto novo deve constar nos candidatos.");
assert.strictEqual(newCandidate.isNew, true, "isNew deve ser true.");
assert.strictEqual(newCandidate.tipo, "novo", "tipo deve ser 'novo'.");
assert.strictEqual(newCandidate.score, 0, "Assuntos novos NÃO integram o Osíris e devem ter score 0!");

const recWithNew = getTodayRecommendations(concId, "normal", "2026-09-03");
assert.strictEqual(recWithNew.primary, null, "Card Hero NUNCA deve sugerir assunto novo como primary!");
assert.strictEqual(recWithNew.secondary, null, "Card Hero NUNCA deve sugerir assunto novo como secondary!");
assert.ok(recWithNew.todayCandidates.some((c) => c.subjectId === newSubId), "Assunto novo deve estar em todayCandidates para a lista de novos.");
console.log("   ✓ Assunto novo tem score 0 e NUNCA é sugerido pelo Card Hero.");

console.log("\n🎉 TODOS OS TESTES PASSARAM COM SUCESSO!");

