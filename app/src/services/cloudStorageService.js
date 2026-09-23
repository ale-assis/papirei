/* ═══════════════════════════════════════════════
   PAPIREI — Cloud Storage Service (Supabase)
   ═══════════════════════════════════════════════ */

import { supabase } from '../lib/supabaseClient.js';
import {
  ensureValidUUIDs,
  cleanupUnfinishedSubjectsFromReviewQueue,
  reconcileFSRSState,
  normalizeState,
  getDirtyFSRSSubjects,
  clearDirtyFSRSSubjects,
} from '../state.js';

export async function loadStateFromCloud(userId) {
  if (!userId) return null;

  try {
    // 1. Grupos (colunas base garantidas pelo schema)
    const { data: gruposData, error: gError } = await supabase
      .from('grupos')
      .select('id, name, tipo, status, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: true });

    if (gError) {
      console.warn('[CloudStorage] Erro ao carregar grupos:', gError.message);
    }

    // 1.1 Disciplinas + Assuntos + FSRS (busca todas as disciplinas do usuário, auto-curando grupo_id NULL)
    const { data: allDisciplinasData, error: dError } = await supabase
      .from('disciplinas')
      .select(`
        id,
        grupo_id,
        name,
        color,
        order_index,
        created_at,
        assuntos (
          id,
          name,
          order_index,
          notes,
          relevance_weight,
          difficulty_weight,
          tags,
          created_at,
          fsrs_states (
            stability,
            difficulty,
            retrievability,
            due_date,
            reps,
            lapses,
            state,
            last_review
          )
        )
      `)
      .eq('user_id', userId)
      .order('order_index', { ascending: true });

    if (dError) {
      console.warn('[CloudStorage] Erro ao carregar disciplinas:', dError.message);
    }

    // 2. Redações
    const { data: redacoesData, error: rError } = await supabase
      .from('redacoes')
      .select('*')
      .eq('user_id', userId)
      .order('date', { ascending: false });

    if (rError) {
      console.warn('[CloudStorage] Erro ao carregar redações:', rError.message);
    }

    // 3. Ciclo Config
    const { data: cicloData, error: cError } = await supabase
      .from('ciclos_config')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (cError) {
      console.warn('[CloudStorage] Erro ao carregar ciclos_config:', cError.message);
    }

    // 4. User Settings
    const { data: settingsData, error: sError } = await supabase
      .from('user_settings')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (sError) {
      console.warn('[CloudStorage] Erro ao carregar user_settings:', sError.message);
    }

    // 5. User Backups
    const { data: backupData, error: bError } = await supabase
      .from('user_backups')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (bError) {
      console.warn('[CloudStorage] Erro ao carregar user_backups:', bError.message);
    }

    // 6. Sessões Individuais de Estudo & Revisão (study_sessions)
    const { data: studySessionsData, error: ssError } = await supabase
      .from('study_sessions')
      .select('*')
      .eq('user_id', userId)
      .order('completed_at', { ascending: false });

    if (ssError) {
      console.warn('[CloudStorage] Aviso ao carregar study_sessions:', ssError.message);
    }

    // Metadados complementares preservados no rotation_state JSONB
    const rotationState = cicloData?.rotation_state || {};
    const groupModes = rotationState.groupModes || {};
    const groupMeta = rotationState.groupMeta || {};
    const disciplineMeta = rotationState.disciplineMeta || {};
    const subjectMeta = rotationState.subjectMeta || {};

    // Mapeia disciplinas por grupo_id
    const disciplinesByGroup = new Map();
    const orphanDisciplines = [];

    (allDisciplinasData || []).forEach((d) => {
      const dMeta = disciplineMeta[d.id] || {};
      const subjects = (d.assuntos || [])
        .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0))
        .map((s) => {
          const sMeta = subjectMeta[s.id] || {};
          let fsrs = null;
          if (Array.isArray(s.fsrs_states) && s.fsrs_states.length > 0) {
            fsrs = [...s.fsrs_states].sort((a, b) => {
              const da = new Date(a.updated_at || a.last_review || a.due_date || 0).getTime();
              const db = new Date(b.updated_at || b.last_review || b.due_date || 0).getTime();
              return db - da;
            })[0];
          } else if (s.fsrs_states && !Array.isArray(s.fsrs_states)) {
            fsrs = s.fsrs_states;
          }

          const metaFsrs = sMeta.fsrs || null;
          const tableLastReview = fsrs?.last_review ? String(fsrs.last_review).split('T')[0] : null;
          const metaLastReview = metaFsrs?.lastReview ? String(metaFsrs.lastReview).split('T')[0] : null;
          const metaHistory = Array.isArray(metaFsrs?.history) ? metaFsrs.history : [];

          let resolvedFsrs = undefined;
          if (metaFsrs && metaLastReview && (!tableLastReview || metaLastReview >= tableLastReview)) {
            // sMeta.fsrs está igual ou mais recente que fsrs_states (preserva histórico completo)
            resolvedFsrs = {
              ...metaFsrs,
              history: metaHistory,
            };
          } else if (fsrs) {
            resolvedFsrs = {
              stability: Number(fsrs.stability || 0),
              difficulty: Number(fsrs.difficulty || 0),
              retrievability: Number(fsrs.retrievability || 1.0),
              dueDate: fsrs.due_date,
              nextReview: fsrs.due_date ? String(fsrs.due_date).split('T')[0] : (metaFsrs?.nextReview || null),
              scheduledDays: Number(metaFsrs?.scheduledDays || Math.max(1, Math.round(fsrs.stability || 1))),
              reps: Math.max(Number(fsrs.reps || 0), metaHistory.length),
              lapses: Number(fsrs.lapses || 0),
              state: Number(fsrs.state || 0),
              lastReview: tableLastReview || metaLastReview || null,
              history: metaHistory,
            };
          } else if (metaFsrs) {
            resolvedFsrs = {
              ...metaFsrs,
              history: metaHistory,
            };
          }

          return {
            id: s.id,
            name: s.name,
            notes: s.notes || '',
            order: s.order_index || 0,
            depth: Number(sMeta.depth !== undefined ? sMeta.depth : (s.depth || 0)),
            parentId: sMeta.parentId || s.parent_id || null,
            finished: Boolean(sMeta.finished !== undefined ? sMeta.finished : s.finished),
            finishedAt: sMeta.finishedAt || s.finished_at || undefined,
            isPriority: Boolean(sMeta.isPriority !== undefined ? sMeta.isPriority : s.is_priority),
            studiedDates: Array.isArray(sMeta.studiedDates) ? sMeta.studiedDates : (Array.isArray(s.studied_dates) ? s.studied_dates : []),
            metrics: sMeta.metrics || s.metrics || {
              totalQuestions: 0,
              correctQuestions: 0,
              errorRate: 0.0,
              lastStudiedType: 'theory',
            },
            relevanceWeight: Number(s.relevance_weight || 1.0),
            difficultyWeight: Number(s.difficulty_weight || 1.0),
            tags: Array.isArray(s.tags) && s.tags.length > 0 ? s.tags : (Array.isArray(sMeta.tags) ? sMeta.tags : []),
            createdAt: s.created_at,
            fsrs: resolvedFsrs,
            weight: sMeta.weight !== undefined ? sMeta.weight : null,
            difficultyBaseline: sMeta.difficultyBaseline || null,
            tipo: s.tipo || sMeta.tipo || (resolvedFsrs?.lastReview ? 'revisao' : 'novo'),
            lastStrategicContact: sMeta.lastStrategicContact || null,
          };
        });

      const formattedDisc = {
        id: d.id,
        name: d.name,
        color: d.color || '#3b82f6',
        order: d.order_index || 0,
        weight: dMeta.weight !== undefined && dMeta.weight !== null ? Number(dMeta.weight) : null,
        questionCount: dMeta.questionCount !== undefined && dMeta.questionCount !== null ? Number(dMeta.questionCount) : null,
        isEliminatory: Boolean(dMeta.isEliminatory),
        revisaoTemplateId: dMeta.revisaoTemplateId || 'default',
        tags: Array.isArray(dMeta.tags) && dMeta.tags.length > 0 ? dMeta.tags : (Array.isArray(d.tags) ? d.tags : []),
        createdAt: d.created_at,
        subjects,
      };

      if (d.grupo_id) {
        if (!disciplinesByGroup.has(d.grupo_id)) {
          disciplinesByGroup.set(d.grupo_id, []);
        }
        disciplinesByGroup.get(d.grupo_id).push(formattedDisc);
      } else {
        orphanDisciplines.push(formattedDisc);
      }
    });

    // Reconstitui concursos/grupos
    let concursos = (gruposData || []).map((g) => {
      const disciplines = disciplinesByGroup.get(g.id) || [];
      const gMeta = groupMeta[g.id] || {};
      return {
        id: g.id,
        name: g.name,
        tipo: g.tipo || (groupModes[g.id] === 'general' ? 'geral' : 'concurso'),
        mode: (g.tipo === 'geral' || groupModes[g.id] === 'general') ? 'general' : 'exam',
        status: g.status === 'inactive' ? 'inactive' : 'active',
        active: g.status !== 'inactive',
        createdAt: g.created_at,
        tags: Array.isArray(gMeta.tags) ? gMeta.tags : [],
        disciplines,
      };
    });

    // Auto-cura de disciplinas órfãs (grupo_id NULL): anexa ao primeiro grupo
    if (orphanDisciplines.length > 0) {
      if (concursos.length === 0) {
        concursos.push({
          id: crypto.randomUUID(),
          name: 'Meu Estudo',
          tipo: 'concurso',
          mode: 'exam',
          status: 'active',
          active: true,
          createdAt: new Date().toISOString(),
          disciplines: orphanDisciplines,
        });
      } else {
        // Vincula as disciplinas órfãs ao primeiro concurso ativo
        concursos[0].disciplines = [
          ...(concursos[0].disciplines || []),
          ...orphanDisciplines,
        ];
      }
    }

    const redacaoSessions = (redacoesData || []).map((r) => ({
      id: r.id,
      theme: r.theme,
      tema: r.theme,
      date: r.date,
      score: r.score,
      nota: r.score !== null && r.score !== undefined ? String(r.score) : '',
      notes: r.notes || '',
    }));

    const studySessions = (studySessionsData || []).map((s) => ({
      id: s.id,
      assuntoId: s.assunto_id,
      disciplinaId: s.disciplina_id,
      sessionType: s.session_type || 'review',
      durationMinutes: Number(s.duration_minutes || 0),
      durationSeconds: Number(s.duration_seconds || 0),
      rating: s.rating !== null && s.rating !== undefined ? Number(s.rating) : null,
      questionsTotal: Number(s.questions_total || 0),
      questionsCorrect: Number(s.questions_correct || 0),
      errorRate: Number(s.error_rate || 0),
      notes: s.notes || '',
      startedAt: s.started_at,
      completedAt: s.completed_at || s.created_at,
    }));

    // Timestamp Guard: calcula o carimbo mais recente de atualização no servidor
    let maxServerTime = 0;
    const checkDate = (d) => {
      if (!d) return;
      const t = new Date(d).getTime();
      if (!isNaN(t) && t > maxServerTime) maxServerTime = t;
    };
    (gruposData || []).forEach((g) => checkDate(g.updated_at || g.created_at));
    (allDisciplinasData || []).forEach((d) => checkDate(d.created_at));
    (studySessionsData || []).slice(0, 10).forEach((s) => checkDate(s.completed_at || s.created_at));
    checkDate(cicloData?.updated_at);
    checkDate(settingsData?.updated_at);

    const lastServerUpdatedAt = maxServerTime > 0 ? new Date(maxServerTime).toISOString() : null;

    const dashboardLayout = settingsData?.dashboard_layout || rotationState?.dashboardLayout || null;

    return {
      concursos,
      redacaoSessions,
      studySessions,
      ciclosConfig: cicloData,
      userSettings: settingsData,
      userBackups: backupData,
      dashboardLayout,
      lastServerUpdatedAt,
    };
  } catch (err) {
    console.error('[CloudStorage] Erro ao carregar dados do Supabase:', err);
    return null;
  }
}

/**
 * Sanity Check Leve: valida se o payload retornado da nuvem é estruturalmente válido
 */
export function isValidCloudPayload(cloudData) {
  if (!cloudData || typeof cloudData !== 'object') return false;
  if (!Array.isArray(cloudData.concursos)) return false;
  return true;
}

let syncTimeout = null;
let _isSyncing = false;
let _hasPendingSync = false;

export function flushPendingSync(user, state) {
  if (syncTimeout) {
    clearTimeout(syncTimeout);
    syncTimeout = null;
  }
  if (!user || !user.id) return Promise.resolve({ success: false });
  console.log('[CloudStorage] Flush imediato acionado (fechamento de aba/saída).');
  return syncStateToCloud(user, state);
}

export function debouncedSyncToCloud(user, state, delayMs = 1500) {
  if (!user || !user.id) return;
  if (syncTimeout) clearTimeout(syncTimeout);
  syncTimeout = setTimeout(async () => {
    try {
      await syncStateToCloud(user, state);
    } catch (e) {
      console.warn('[CloudStorage] Sincronização em background falhou:', e.message);
    }
  }, delayMs);
}

export async function syncStateToCloud(user, state) {
  if (!user || !user.id) return { success: false, error: 'Usuário não autenticado' };
  if (_isSyncing) {
    _hasPendingSync = true;
    return { success: false, pending: true };
  }
  _isSyncing = true;
  const userId = user.id;

  try {
    // Normaliza todos os IDs para UUIDs válidos antes de transmitir
    ensureValidUUIDs(state);

    // 1. Grupos (apenas colunas existentes no schema)
    const grupos = (state.concursos || []).map((c) => ({
      id: c.id,
      user_id: userId,
      name: c.name || 'Grupo de Estudo',
      tipo: (c.mode === 'general' || c.tipo === 'geral') ? 'geral' : 'concurso',
      status: (c.active === false || c.status === 'inactive') ? 'inactive' : 'active',
      created_at: c.createdAt ? new Date(c.createdAt).toISOString() : new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }));

    if (grupos.length > 0) {
      const { error: gErr } = await supabase.from('grupos').upsert(grupos);
      if (gErr) throw new Error('Erro ao salvar grupos: ' + gErr.message);

      // Sincroniza exclusões de grupos
      const currentGroupIds = grupos.map((g) => g.id);
      await supabase.from('grupos').delete().eq('user_id', userId).not('id', 'in', `(${currentGroupIds.join(',')})`);
    } else {
      console.warn('[Anti-Wipe] Sincronização de 0 grupos bloqueada para evitar exclusão em massa no Supabase.');
    }

    // 2. Disciplinas & Assuntos (apenas colunas existentes no schema)
    const disciplinas = [];
    const assuntos = [];
    const fsrsStates = [];

    const groupModes = {};
    const groupMeta = {};
    const disciplineMeta = {};
    const subjectMeta = {};

    (state.concursos || []).forEach((c) => {
      groupModes[c.id] = c.mode || (c.tipo === 'geral' ? 'general' : 'exam');
      groupMeta[c.id] = {
        tags: c.tags || [],
      };

      (c.disciplines || []).forEach((d, di) => {
        disciplineMeta[d.id] = {
          tags: d.tags || [],
          weight: d.weight !== undefined ? d.weight : null,
          questionCount: d.questionCount !== undefined ? d.questionCount : null,
          isEliminatory: Boolean(d.isEliminatory),
          revisaoTemplateId: d.revisaoTemplateId || 'default',
        };

        disciplinas.push({
          id: d.id,
          user_id: userId,
          grupo_id: c.id,
          name: d.name,
          color: d.color || '#3b82f6',
          order_index: di,
          created_at: d.createdAt ? new Date(d.createdAt).toISOString() : new Date().toISOString(),
        });

        (d.subjects || []).forEach((s, si) => {
          subjectMeta[s.id] = {
            depth: Number(s.depth || 0),
            parentId: s.parentId || null,
            finished: Boolean(s.finished),
            finishedAt: s.finishedAt || null,
            isPriority: Boolean(s.isPriority),
            studiedDates: s.studiedDates || [],
            metrics: s.metrics || null,
            tags: s.tags || [],
            weight: s.weight !== undefined ? s.weight : null,
            difficultyBaseline: s.difficultyBaseline || null,
            fsrs: s.fsrs || null,
            tipo: s.tipo || (s.fsrs?.lastReview ? 'revisao' : 'novo'),
            lastStrategicContact: s.lastStrategicContact || null,
          };

          assuntos.push({
            id: s.id,
            user_id: userId,
            disciplina_id: d.id,
            name: s.name,
            order_index: si,
            notes: s.notes || '',
            relevance_weight: Number(s.relevanceWeight || 1.0),
            difficulty_weight: Number(s.difficultyWeight || 1.0),
            tags: s.tags || [],
            tipo: s.tipo || (s.fsrs?.lastReview ? 'revisao' : 'novo'),
            created_at: s.createdAt ? new Date(s.createdAt).toISOString() : new Date().toISOString(),
          });

          if (s.fsrs && (s.finished || s.fsrs.lastReview || (s.fsrs.reps && s.fsrs.reps > 0))) {
            const nextDateVal = s.fsrs.nextReview || s.fsrs.dueDate;
            fsrsStates.push({
              user_id: userId,
              assunto_id: s.id,
              stability: Number(s.fsrs.stability || 0),
              difficulty: Number(s.fsrs.difficulty || 0),
              retrievability: Number(s.fsrs.retrievability || 1.0),
              due_date: nextDateVal ? (String(nextDateVal).includes('T') ? new Date(nextDateVal).toISOString() : new Date(nextDateVal + 'T12:00:00').toISOString()) : new Date().toISOString(),
              reps: Number(s.fsrs.reps || 0),
              lapses: Number(s.fsrs.lapses || 0),
              state: Number(s.fsrs.state || 0),
              last_review: s.fsrs.lastReview ? (String(s.fsrs.lastReview).includes('T') ? new Date(s.fsrs.lastReview).toISOString() : new Date(s.fsrs.lastReview + 'T12:00:00').toISOString()) : null,
              updated_at: new Date().toISOString(),
            });
          }
        });
      });
    });

    if (disciplinas.length > 0) {
      const { error: dErr } = await supabase.from('disciplinas').upsert(disciplinas);
      if (dErr) throw new Error('Erro ao salvar disciplinas: ' + dErr.message);

      const currentDiscIds = disciplinas.map((d) => d.id);
      await supabase.from('disciplinas').delete().eq('user_id', userId).not('id', 'in', `(${currentDiscIds.join(',')})`);
    } else {
      console.warn('[Anti-Wipe] Sincronização de 0 disciplinas bloqueada para evitar exclusão em massa no Supabase.');
    }

    if (assuntos.length > 0) {
      const { error: aErr } = await supabase.from('assuntos').upsert(assuntos);
      if (aErr) {
        if (aErr.message && (aErr.message.includes('tipo') || aErr.message.includes('schema cache'))) {
          console.warn('[CloudStorage] Coluna tipo ainda não detectada na tabela assuntos do Supabase. Executando fallback sem campo tipo na tabela relacional. Execute o comando SQL no Supabase para ativar a coluna nativa.');
          const assuntosSemTipo = assuntos.map(({ tipo, ...rest }) => rest);
          const { error: fallbackErr } = await supabase.from('assuntos').upsert(assuntosSemTipo);
          if (fallbackErr) throw new Error('Erro ao salvar assuntos: ' + fallbackErr.message);
        } else {
          throw new Error('Erro ao salvar assuntos: ' + aErr.message);
        }
      }

      const currentSubIds = assuntos.map((s) => s.id);
      await supabase.from('assuntos').delete().eq('user_id', userId).not('id', 'in', `(${currentSubIds.join(',')})`);
    } else {
      console.warn('[Anti-Wipe] Sincronização de 0 assuntos bloqueada para evitar exclusão em massa no Supabase.');
    }

    if (fsrsStates.length > 0) {
      // Delta Tracking: se houver assuntos modificados na sessão, envia apenas os modificados
      const dirtySet = getDirtyFSRSSubjects();
      let statesToUpsert = fsrsStates;
      if (dirtySet && dirtySet.size > 0) {
        statesToUpsert = fsrsStates.filter((st) => dirtySet.has(st.assunto_id));
      }

      if (statesToUpsert.length > 0) {
        const uniqueFsrsMap = new Map();
        statesToUpsert.forEach((st) => uniqueFsrsMap.set(st.assunto_id, st));
        const uniqueFsrsList = Array.from(uniqueFsrsMap.values());
        const { error: fErr } = await supabase.from('fsrs_states').upsert(uniqueFsrsList, { onConflict: 'assunto_id' });
        if (fErr) {
          console.warn('[CloudStorage] Aviso ao salvar fsrs_states:', fErr.message);
        } else {
          clearDirtyFSRSSubjects();
        }
      }
    }

    // Limpa registros de fsrs_states no Supabase pertencentes a assuntos que NÃO estão finalizados
    const unfinishedSubIds = [];
    (state.concursos || []).forEach((c) => {
      (c.disciplines || []).forEach((d) => {
        (d.subjects || []).forEach((s) => {
          if (!s.finished) unfinishedSubIds.push(s.id);
        });
      });
    });
    if (unfinishedSubIds.length > 0) {
      const { error: delErr } = await supabase.from('fsrs_states').delete().eq('user_id', userId).in('assunto_id', unfinishedSubIds);
      if (delErr) console.warn('[CloudStorage] Aviso ao expurgar fsrs_states não finalizados:', delErr.message);
    }

    // 3. Redações
    const redacoes = (state.redacaoSessions || []).map((r) => ({
      id: r.id || genId(),
      user_id: userId,
      theme: r.theme || r.tema || 'Tema Livre',
      date: r.date || new Date().toISOString().split('T')[0],
      score: (r.score !== undefined && r.score !== null && !isNaN(Number(r.score))) ? Number(r.score) : (r.nota !== undefined && r.nota !== '' && r.nota !== null && !isNaN(parseFloat(r.nota)) ? parseFloat(r.nota) : null),
      notes: r.notes || '',
    }));

    if (redacoes.length > 0) {
      const { error: rErr } = await supabase.from('redacoes').upsert(redacoes);
      if (rErr) console.warn('[CloudStorage] Aviso ao salvar redações:', rErr.message);

      const currentRedacaoIds = redacoes.map((r) => r.id);
      await supabase.from('redacoes').delete().eq('user_id', userId).not('id', 'in', `(${currentRedacaoIds.join(',')})`);
    } else {
      await supabase.from('redacoes').delete().eq('user_id', userId);
    }

    // 4. Ciclos Config (salva rotation_state com blocks, erros, weekSessions, interleaving, etc.)
    const { error: cErr } = await supabase.from('ciclos_config').upsert({
      user_id: userId,
      active_block: state.activeBlock || 0,
      week_mode: state.weekMode || '2por1',
      rotation_state: {
        ...(state.rotation || {}),
        blocks: state.blocks || [],
        groupModes,
        groupMeta,
        disciplineMeta,
        subjectMeta,
        erros: state.erros || [],
        weekSessions: state.weekSessions || {},
        interleaving: state.interleaving || {},
        customMicroblock: state.customMicroblock || [],
        sidebarProgressMode: state.sidebarProgressMode || 'cycle',
        dashboardLayout: state.dashboardLayout || null,
        dashboardFocusMessage: state.dashboardFocusMessage || null,
        dashboardMotivationalQuote: state.dashboardMotivationalQuote || null,
        dashboardHeatmapColor: state.dashboardHeatmapColor || "#f59e0b",
        targetExamDate: state.targetExamDate || null,
        targetExamPhase: state.targetExamPhase || "pos_edital",
        customCycleDetails: {
          name: state.customCycle?.name || "Ciclo de Estudo Personalizado",
          disciplines: state.customCycle?.disciplines || [],
          startDate: state.customCycle?.startDate || null,
          active: state.customCycle?.active || false,
          includeSundays: state.customCycle?.includeSundays ?? true,
          autoRepeat: state.customCycle?.autoRepeat || false,
          startFromIndex: state.customCycle?.startFromIndex || 0,
        },
      },
      lei_seca_config: {
        leiSeca: state.customCycle?.leiSeca || false,
        leiSecaStartDate: state.customCycle?.leiSecaStartDate || null,
        leiSecaStartsWithStudy: state.customCycle?.leiSecaStartsWithStudy !== false,
        leiSecaSegments: state.customCycle?.leiSecaSegments || [],
      },
      custom_cycle_log: state.customCycle?.log || {},
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' });
    if (cErr) console.warn('[CloudStorage] Aviso ao salvar ciclos_config:', cErr.message);

    // 5. User Settings
    if (state.revisaoConfig) {
      state.revisaoConfig.dayRolloverHour = state.dayRolloverHour ?? 4;
    }
    const userSettingsPayload = {
      user_id: userId,
      cfg_teoria: state.cfgTeoria || 90,
      cfg_questoes: state.cfgQuestoes || 90,
      revisao_config: state.revisaoConfig || {},
      updated_at: new Date().toISOString(),
    };
    if (state.dashboardLayout) {
      userSettingsPayload.dashboard_layout = state.dashboardLayout;
    }
    const { error: sErr } = await supabase.from('user_settings').upsert(userSettingsPayload, { onConflict: 'user_id' });
    if (sErr) {
      if (sErr.message && sErr.message.includes('dashboard_layout')) {
        delete userSettingsPayload.dashboard_layout;
        const { error: retryErr } = await supabase.from('user_settings').upsert(userSettingsPayload, { onConflict: 'user_id' });
        if (retryErr) console.warn('[CloudStorage] Aviso ao salvar user_settings:', retryErr.message);
      } else {
        console.warn('[CloudStorage] Aviso ao salvar user_settings:', sErr.message);
      }
    }

    // 6. User Backups
    if (state.backupSettings) {
      const { error: backupError } = await supabase.from('user_backups').upsert({
        user_id: userId,
        last_backup_time: state.backupSettings.lastBackupTime || null,
        auto_backup_enabled: state.backupSettings.enabled ?? true,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'user_id' });
      if (backupError) console.warn('[CloudStorage] Aviso ao salvar user_backups:', backupError.message);
    }

    // 7. Sessões de Estudo & Revisão (study_sessions)
    if (Array.isArray(state.studySessions) && state.studySessions.length > 0) {
      const sessionsToUpsert = state.studySessions.slice(0, 500).map((s) => ({
        id: s.id || crypto.randomUUID(),
        user_id: userId,
        assunto_id: s.assuntoId,
        disciplina_id: s.disciplinaId || null,
        session_type: s.sessionType || 'review',
        duration_minutes: Number(s.durationMinutes || 0),
        duration_seconds: Number(s.durationSeconds || 0),
        rating: s.rating !== undefined && s.rating !== null ? Number(s.rating) : null,
        questions_total: Number(s.questionsTotal || 0),
        questions_correct: Number(s.questionsCorrect || 0),
        error_rate: Number(s.errorRate || 0),
        notes: s.notes || '',
        started_at: s.startedAt ? new Date(s.startedAt).toISOString() : null,
        completed_at: s.completedAt ? new Date(s.completedAt).toISOString() : new Date().toISOString(),
        created_at: s.completedAt ? new Date(s.completedAt).toISOString() : new Date().toISOString(),
      }));

      const { error: sessErr } = await supabase
        .from('study_sessions')
        .upsert(sessionsToUpsert, { onConflict: 'id' });
      if (sessErr) console.warn('[CloudStorage] Aviso ao salvar study_sessions:', sessErr.message);
    }

    _hasPendingSync = false;
    console.log('[CloudStorage] Sincronização com Supabase concluída!');
    return {
      success: true,
      stats: {
        grupos: grupos.length,
        disciplinas: disciplinas.length,
        assuntos: assuntos.length,
        fsrs: fsrsStates.length,
        redacoes: redacoes.length,
        studySessions: (state.studySessions || []).length,
      },
    };
  } catch (err) {
    _hasPendingSync = true;
    console.error('[CloudStorage] Erro ao sincronizar estado com Supabase:', err);

    // Auto-retry suave após 5 segundos se a internet cair
    setTimeout(() => {
      if (_hasPendingSync && typeof navigator !== 'undefined' && navigator.onLine) {
        console.log('[CloudStorage] Tentativa automática de reconexão de sincronização...');
        syncStateToCloud(user, state);
      }
    }, 5000);

    return { success: false, error: err.message };
  } finally {
    _isSyncing = false;
  }
}

export async function forceFullCloudSync(user, state) {
  if (!user || !user.id) {
    return { success: false, error: 'Você precisa estar logado para sincronizar com a nuvem.' };
  }

  try {
    const syncResult = await syncStateToCloud(user, state);
    if (!syncResult.success) {
      return syncResult;
    }

    state._lastCloudSyncTime = new Date().toISOString();
    return {
      success: true,
      stats: syncResult.stats,
      timestamp: state._lastCloudSyncTime,
    };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

export function applyCloudDataToState(cloudData, state, options = {}) {
  if (!cloudData || !state) return;
  const replaceAll = Boolean(options.replaceAll);

  // 1. Concursos / Grupos + Disciplinas + Assuntos + FSRS
  if (Array.isArray(cloudData.concursos)) {
    state.concursos = cloudData.concursos.map((c) => ({
      ...c,
      status: (c.status === 'inactive' || c.active === false) ? 'inactive' : 'active',
      active: c.status !== 'inactive' && c.active !== false,
    }));
  } else if (replaceAll) {
    state.concursos = [];
  }

  // 2. Redações
  if (Array.isArray(cloudData.redacaoSessions)) {
    state.redacaoSessions = cloudData.redacaoSessions;
  } else if (replaceAll) {
    state.redacaoSessions = [];
  }

  // 2.1. Sessões Individuais de Estudo (study_sessions)
  if (Array.isArray(cloudData.studySessions)) {
    state.studySessions = cloudData.studySessions;
  } else if (replaceAll) {
    state.studySessions = [];
  }

  // 3. Ciclos Config & Calendário & Erros
  if (cloudData.ciclosConfig) {
    const ccData = cloudData.ciclosConfig;
    if (typeof ccData.active_block === 'number') state.activeBlock = ccData.active_block;
    else if (replaceAll) state.activeBlock = 0;

    if (ccData.week_mode) state.weekMode = ccData.week_mode;
    else if (replaceAll) state.weekMode = '2por1';

    const rot = ccData.rotation_state || {};
    state.rotation = replaceAll ? { ...rot } : { ...(state.rotation || {}), ...rot };
    state.blocks = Array.isArray(rot.blocks) ? rot.blocks : (replaceAll ? [] : state.blocks);
    state.erros = Array.isArray(rot.erros) ? rot.erros : (replaceAll ? [] : state.erros);
    state.weekSessions = rot.weekSessions ? (replaceAll ? { ...rot.weekSessions } : { ...(state.weekSessions || {}), ...rot.weekSessions }) : (replaceAll ? {} : state.weekSessions);
    state.interleaving = rot.interleaving ? (replaceAll ? { ...rot.interleaving } : { ...(state.interleaving || {}), ...rot.interleaving }) : (replaceAll ? { activeTheoryIndices: [] } : state.interleaving);
    state.customMicroblock = Array.isArray(rot.customMicroblock) ? rot.customMicroblock : (replaceAll ? [] : state.customMicroblock);
    state.sidebarProgressMode = rot.sidebarProgressMode || (replaceAll ? 'cycle' : state.sidebarProgressMode);
    if (cloudData.dashboardLayout && Array.isArray(cloudData.dashboardLayout.widgets)) {
      state.dashboardLayout = cloudData.dashboardLayout;
    }

    if (rot.customCycleDetails) {
      const ccd = rot.customCycleDetails;
      state.customCycle = {
        name: ccd.name || "Ciclo de Estudo Personalizado",
        disciplines: Array.isArray(ccd.disciplines) ? ccd.disciplines : [],
        startDate: ccd.startDate !== undefined ? ccd.startDate : null,
        active: Boolean(ccd.active),
        includeSundays: ccd.includeSundays ?? true,
        autoRepeat: Boolean(ccd.autoRepeat),
        startFromIndex: typeof ccd.startFromIndex === 'number' ? ccd.startFromIndex : 0,
        leiSeca: false,
        leiSecaStartDate: null,
        leiSecaStartsWithStudy: true,
        leiSecaSegments: [],
        log: ccData.custom_cycle_log ? { ...ccData.custom_cycle_log } : {},
      };
    } else if (replaceAll) {
      state.customCycle = {
        disciplines: [],
        log: {},
        startDate: null,
        active: false,
        includeSundays: true,
        autoRepeat: false,
        startFromIndex: 0,
        leiSeca: false,
        leiSecaStartDate: null,
        leiSecaStartsWithStudy: true,
        leiSecaSegments: [],
      };
    }

    if (ccData.lei_seca_config && state.customCycle) {
      const ls = ccData.lei_seca_config;
      state.customCycle.leiSeca = Boolean(ls.leiSeca);
      state.customCycle.leiSecaStartDate = ls.leiSecaStartDate || null;
      state.customCycle.leiSecaStartsWithStudy = ls.leiSecaStartsWithStudy !== false;
      state.customCycle.leiSecaSegments = Array.isArray(ls.leiSecaSegments) ? ls.leiSecaSegments : [];
    }
  } else if (replaceAll) {
    state.activeBlock = 0;
    state.weekMode = '2por1';
    state.blocks = [];
    state.erros = [];
    state.weekSessions = {};
    state.interleaving = { activeTheoryIndices: [] };
    state.customMicroblock = [];
    state.sidebarProgressMode = 'cycle';
  }

  // 4. User Settings & FSRS Weights
  if (cloudData.userSettings) {
    const us = cloudData.userSettings;
    if (typeof us.cfg_teoria === 'number') state.cfgTeoria = us.cfg_teoria;
    if (typeof us.cfg_questoes === 'number') state.cfgQuestoes = us.cfg_questoes;
    if (us.revisao_config) {
      state.revisaoConfig = replaceAll ? { ...us.revisao_config } : { ...(state.revisaoConfig || {}), ...us.revisao_config };
      if (typeof us.revisao_config.dayRolloverHour === 'number') {
        state.dayRolloverHour = us.revisao_config.dayRolloverHour;
      }
    }
    if (typeof us.day_rollover_hour === 'number') {
      state.dayRolloverHour = us.day_rollover_hour;
      if (state.revisaoConfig) state.revisaoConfig.dayRolloverHour = us.day_rollover_hour;
    }
  }

  // 4.1. Dashboard Layout & Personalizações
  const cloudLayout = cloudData.dashboardLayout || cloudData.userSettings?.dashboard_layout || cloudData.ciclosConfig?.rotation_state?.dashboardLayout;
  if (cloudLayout && Array.isArray(cloudLayout.widgets)) {
    state.dashboardLayout = cloudLayout;
  }
  const cloudRot = cloudData.ciclosConfig?.rotation_state;
  if (cloudRot?.dashboardFocusMessage) {
    state.dashboardFocusMessage = cloudRot.dashboardFocusMessage;
  } else if (cloudLayout?.focusMessage) {
    state.dashboardFocusMessage = cloudLayout.focusMessage;
  }
  if (cloudRot?.dashboardMotivationalQuote) {
    state.dashboardMotivationalQuote = cloudRot.dashboardMotivationalQuote;
  } else if (cloudLayout?.motivationalQuote) {
    state.dashboardMotivationalQuote = cloudLayout.motivationalQuote;
  }
  if (cloudRot?.targetExamDate !== undefined) {
    state.targetExamDate = cloudRot.targetExamDate;
  }
  if (cloudRot?.targetExamPhase) {
    state.targetExamPhase = cloudRot.targetExamPhase;
  }
  if (cloudRot?.dashboardHeatmapColor) {
    state.dashboardHeatmapColor = cloudRot.dashboardHeatmapColor;
  } else if (cloudLayout?.heatmapColor) {
    state.dashboardHeatmapColor = cloudLayout.heatmapColor;
  }

  // 5. User Backups
  if (cloudData.userBackups) {
    if (!state.backupSettings) state.backupSettings = { enabled: true, lastBackupTime: null };
    if (cloudData.userBackups.last_backup_time) {
      const cloudTime = new Date(cloudData.userBackups.last_backup_time).getTime();
      const localTime = state.backupSettings.lastBackupTime ? new Date(state.backupSettings.lastBackupTime).getTime() : 0;
      if (cloudTime >= localTime || replaceAll) {
        state.backupSettings.lastBackupTime = cloudData.userBackups.last_backup_time;
      }
    }
    if (typeof cloudData.userBackups.auto_backup_enabled === 'boolean') {
      state.backupSettings.enabled = cloudData.userBackups.auto_backup_enabled;
    }
  }

  // 6. Auditoria e Saneamento da Fila de Revisão pós-carregamento da nuvem
  cleanupUnfinishedSubjectsFromReviewQueue(state);

  // 7. Auto-cura e sincronização integral do estado FSRS pós-carregamento da nuvem
  reconcileFSRSState(state);

  // 8. Normalização integral do estado e migração de templates (Template Teste + Template Padrão)
  normalizeState(state);

  // 9. Atualiza o carimbo local com a data oficial da nuvem
  if (cloudData.lastServerUpdatedAt) {
    state._lastLocalModifiedAt = cloudData.lastServerUpdatedAt;
  }
}

/**
 * Remove uma sessão de estudo específica diretamente da tabela study_sessions no Supabase
 */
export async function deleteStudySessionFromCloud(sessionId) {
  if (!sessionId) return;
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const { error } = await supabase
      .from('study_sessions')
      .delete()
      .eq('id', sessionId)
      .eq('user_id', user.id);
    if (error) {
      console.warn('[CloudStorage] Erro ao excluir sessão no Supabase:', error.message);
    } else {
      console.log('[CloudStorage] Sessão excluída do Supabase:', sessionId);
    }
  } catch (err) {
    console.error('[CloudStorage] Falha ao excluir sessão:', err);
  }
}

/**
 * Atualiza cirurgicamente campos de uma sessão de estudo específica diretamente no Supabase
 */
export async function updateStudySessionInCloud(sessionId, updates) {
  if (!sessionId || !updates || typeof updates !== 'object') return { success: false };
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { success: false, message: 'Usuário não autenticado' };
    const { error } = await supabase
      .from('study_sessions')
      .update(updates)
      .eq('id', sessionId)
      .eq('user_id', user.id);
    if (error) {
      console.warn('[CloudStorage] Erro ao atualizar sessão no Supabase:', error.message);
      return { success: false, error: error.message };
    }
    console.log('[CloudStorage] Sessão atualizada no Supabase:', sessionId, updates);
    return { success: true };
  } catch (err) {
    console.error('[CloudStorage] Falha ao atualizar sessão no Supabase:', err);
    return { success: false, error: err.message };
  }
}
