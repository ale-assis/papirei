/* ═══════════════════════════════════════════════
   PAPIREI — Cloud Storage Service (Supabase)
   ═══════════════════════════════════════════════ */

import { supabase } from '../lib/supabaseClient.js';
import { ensureValidUUIDs } from '../state.js';

export async function loadStateFromCloud(userId) {
  if (!userId) return null;

  try {
    // 1. Grupos + Disciplinas + Assuntos + FSRS
    const { data: gruposData, error: gError } = await supabase
      .from('grupos')
      .select(`
        id,
        name,
        tipo,
        mode,
        status,
        created_at,
        disciplinas (
          id,
          name,
          color,
          order_index,
          tags,
          weight,
          question_count,
          is_eliminatory,
          created_at,
          assuntos (
            id,
            name,
            order_index,
            notes,
            depth,
            parent_id,
            finished,
            finished_at,
            is_priority,
            studied_dates,
            metrics,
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
        )
      `)
      .eq('user_id', userId)
      .order('created_at', { ascending: true });

    if (gError) {
      console.warn('[CloudStorage] Erro ao carregar catálogo:', gError.message);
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

    // Reconstitui concursos/grupos
    const concursos = (gruposData || []).map((g) => {
      const disciplines = (g.disciplinas || [])
        .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0))
        .map((d) => {
          const subjects = (d.assuntos || [])
            .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0))
            .map((s) => {
              const fsrs = Array.isArray(s.fsrs_states)
                ? s.fsrs_states[0]
                : s.fsrs_states;

              return {
                id: s.id,
                name: s.name,
                notes: s.notes || '',
                order: s.order_index || 0,
                depth: Number(s.depth || 0),
                parentId: s.parent_id || null,
                finished: Boolean(s.finished),
                finishedAt: s.finished_at || undefined,
                isPriority: Boolean(s.is_priority),
                studiedDates: Array.isArray(s.studied_dates) ? s.studied_dates : [],
                metrics: s.metrics || {
                  totalQuestions: 0,
                  correctQuestions: 0,
                  errorRate: 0.0,
                  lastStudiedType: 'theory',
                },
                relevanceWeight: Number(s.relevance_weight || 1.0),
                difficultyWeight: Number(s.difficulty_weight || 1.0),
                tags: s.tags || [],
                createdAt: s.created_at,
                fsrs: fsrs
                  ? {
                      stability: Number(fsrs.stability || 0),
                      difficulty: Number(fsrs.difficulty || 0),
                      retrievability: Number(fsrs.retrievability || 1.0),
                      dueDate: fsrs.due_date,
                      reps: Number(fsrs.reps || 0),
                      lapses: Number(fsrs.lapses || 0),
                      state: Number(fsrs.state || 0),
                      lastReview: fsrs.last_review,
                    }
                  : undefined,
              };
            });

          return {
            id: d.id,
            name: d.name,
            color: d.color || '#3b82f6',
            order: d.order_index || 0,
            weight: d.weight !== undefined && d.weight !== null ? Number(d.weight) : null,
            questionCount: d.question_count !== undefined && d.question_count !== null ? Number(d.question_count) : null,
            isEliminatory: Boolean(d.is_eliminatory),
            tags: d.tags || [],
            createdAt: d.created_at,
            subjects,
          };
        });

      return {
        id: g.id,
        name: g.name,
        tipo: g.tipo || 'concurso',
        mode: g.mode || 'exam',
        status: g.status || 'active',
        active: g.status ? g.status === 'active' : true,
        createdAt: g.created_at,
        disciplines,
      };
    });

    const redacaoSessions = (redacoesData || []).map((r) => ({
      id: r.id,
      theme: r.theme,
      date: r.date,
      score: r.score,
      notes: r.notes,
    }));

    return {
      concursos,
      redacaoSessions,
      ciclosConfig: cicloData,
      userSettings: settingsData,
      userBackups: backupData,
    };
  } catch (err) {
    console.error('[CloudStorage] Erro ao carregar dados do Supabase:', err);
    return null;
  }
}

let syncTimeout = null;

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
  const userId = user.id;

  try {
    // Normaliza todos os IDs para UUIDs válidos antes de transmitir
    ensureValidUUIDs(state);

    // 1. Grupos
    const grupos = (state.concursos || []).map((c) => ({
      id: c.id,
      user_id: userId,
      name: c.name || 'Grupo de Estudo',
      tipo: c.tipo || 'concurso',
      mode: c.mode || 'exam',
      status: c.status || (c.active === false ? 'inactive' : 'active'),
      created_at: c.createdAt ? new Date(c.createdAt).toISOString() : new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }));

    if (grupos.length > 0) {
      const { error: gErr } = await supabase.from('grupos').upsert(grupos);
      if (gErr) throw new Error('Erro ao salvar grupos: ' + gErr.message);
    }

    // 2. Disciplinas & Assuntos
    const disciplinas = [];
    const assuntos = [];
    const fsrsStates = [];

    (state.concursos || []).forEach((c) => {
      (c.disciplines || []).forEach((d, di) => {
        disciplinas.push({
          id: d.id,
          user_id: userId,
          grupo_id: c.id,
          name: d.name,
          color: d.color || '#3b82f6',
          order_index: di,
          tags: d.tags || [],
          weight: d.weight !== undefined && d.weight !== null ? Number(d.weight) : null,
          question_count: d.questionCount !== undefined && d.questionCount !== null ? Number(d.questionCount) : null,
          is_eliminatory: Boolean(d.isEliminatory),
          created_at: d.createdAt ? new Date(d.createdAt).toISOString() : new Date().toISOString(),
        });

        (d.subjects || []).forEach((s, si) => {
          assuntos.push({
            id: s.id,
            user_id: userId,
            disciplina_id: d.id,
            name: s.name,
            order_index: si,
            notes: s.notes || '',
            depth: Number(s.depth || 0),
            parent_id: s.parentId || null,
            finished: Boolean(s.finished),
            finished_at: s.finishedAt ? new Date(s.finishedAt).toISOString() : null,
            is_priority: Boolean(s.isPriority),
            studied_dates: s.studiedDates || [],
            metrics: s.metrics || null,
            relevance_weight: Number(s.relevanceWeight || 1.0),
            difficulty_weight: Number(s.difficultyWeight || 1.0),
            tags: s.tags || [],
            created_at: s.createdAt ? new Date(s.createdAt).toISOString() : new Date().toISOString(),
          });

          if (s.fsrs) {
            fsrsStates.push({
              user_id: userId,
              assunto_id: s.id,
              stability: Number(s.fsrs.stability || 0),
              difficulty: Number(s.fsrs.difficulty || 0),
              retrievability: Number(s.fsrs.retrievability || 1.0),
              due_date: s.fsrs.dueDate ? new Date(s.fsrs.dueDate).toISOString() : new Date().toISOString(),
              reps: Number(s.fsrs.reps || 0),
              lapses: Number(s.fsrs.lapses || 0),
              state: Number(s.fsrs.state || 0),
              last_review: s.fsrs.lastReview ? new Date(s.fsrs.lastReview).toISOString() : null,
              updated_at: new Date().toISOString(),
            });
          }
        });
      });
    });

    if (disciplinas.length > 0) {
      const { error: dErr } = await supabase.from('disciplinas').upsert(disciplinas);
      if (dErr) throw new Error('Erro ao salvar disciplinas: ' + dErr.message);
    }

    if (assuntos.length > 0) {
      const { error: aErr } = await supabase.from('assuntos').upsert(assuntos);
      if (aErr) throw new Error('Erro ao salvar assuntos: ' + aErr.message);
    }

    if (fsrsStates.length > 0) {
      const { error: fErr } = await supabase.from('fsrs_states').upsert(fsrsStates, { onConflict: 'assunto_id' });
      if (fErr) console.warn('[CloudStorage] Aviso ao salvar fsrs_states:', fErr.message);
    }

    // 3. Redações
    const redacoes = (state.redacaoSessions || []).map((r) => ({
      user_id: userId,
      theme: r.theme || 'Tema Livre',
      date: r.date || new Date().toISOString().split('T')[0],
      score: r.score ? Number(r.score) : null,
      notes: r.notes || '',
    }));

    if (redacoes.length > 0) {
      const { error: rErr } = await supabase.from('redacoes').upsert(redacoes);
      if (rErr) console.warn('[CloudStorage] Aviso ao salvar redações:', rErr.message);
    }

    // 4. Ciclos Config
    const { error: cErr } = await supabase.from('ciclos_config').upsert({
      user_id: userId,
      active_block: state.activeBlock || 0,
      week_mode: state.weekMode || '2por1',
      rotation_state: {
        ...(state.rotation || {}),
        blocks: state.blocks || [],
        customCycleDetails: {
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
    const { error: sErr } = await supabase.from('user_settings').upsert({
      user_id: userId,
      cfg_teoria: state.cfgTeoria || 90,
      cfg_questoes: state.cfgQuestoes || 90,
      revisao_config: state.revisaoConfig || {},
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' });
    if (sErr) console.warn('[CloudStorage] Aviso ao salvar user_settings:', sErr.message);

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

    console.log('[CloudStorage] Sincronização com Supabase concluída!');
    return {
      success: true,
      stats: {
        grupos: grupos.length,
        disciplinas: disciplinas.length,
        assuntos: assuntos.length,
        fsrs: fsrsStates.length,
        redacoes: redacoes.length,
      },
    };
  } catch (err) {
    console.error('[CloudStorage] Erro ao sincronizar estado com Supabase:', err);
    return { success: false, error: err.message };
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

export function applyCloudDataToState(cloudData, state) {
  if (!cloudData || !state) return;

  // 1. Concursos / Grupos + Disciplinas + Assuntos + FSRS
  if (cloudData.concursos && cloudData.concursos.length > 0) {
    state.concursos = cloudData.concursos.map((c) => ({
      ...c,
      active: c.active !== undefined ? c.active : (c.status === 'active' || true),
    }));
  }

  // 2. Redações
  if (cloudData.redacaoSessions) {
    state.redacaoSessions = cloudData.redacaoSessions;
  }

  // 3. Ciclos Config & Calendário
  if (cloudData.ciclosConfig) {
    const ccData = cloudData.ciclosConfig;
    if (typeof ccData.active_block === 'number') state.activeBlock = ccData.active_block;
    if (ccData.week_mode) state.weekMode = ccData.week_mode;
    if (ccData.rotation_state) {
      state.rotation = { ...(state.rotation || {}), ...ccData.rotation_state };
      if (Array.isArray(ccData.rotation_state.blocks) && ccData.rotation_state.blocks.length > 0) {
        state.blocks = ccData.rotation_state.blocks;
      }
      if (ccData.rotation_state.customCycleDetails) {
        if (!state.customCycle) state.customCycle = {};
        const ccd = ccData.rotation_state.customCycleDetails;
        if (Array.isArray(ccd.disciplines)) state.customCycle.disciplines = ccd.disciplines;
        if (ccd.startDate !== undefined) state.customCycle.startDate = ccd.startDate;
        if (typeof ccd.active === 'boolean') state.customCycle.active = ccd.active;
        if (typeof ccd.includeSundays === 'boolean') state.customCycle.includeSundays = ccd.includeSundays;
        if (typeof ccd.autoRepeat === 'boolean') state.customCycle.autoRepeat = ccd.autoRepeat;
        if (typeof ccd.startFromIndex === 'number') state.customCycle.startFromIndex = ccd.startFromIndex;
      }
    }
    if (ccData.custom_cycle_log) {
      if (!state.customCycle) state.customCycle = {};
      state.customCycle.log = { ...(state.customCycle.log || {}), ...ccData.custom_cycle_log };
    }
    if (ccData.lei_seca_config) {
      if (!state.customCycle) state.customCycle = {};
      const ls = ccData.lei_seca_config;
      if (typeof ls.leiSeca === 'boolean') state.customCycle.leiSeca = ls.leiSeca;
      if (ls.leiSecaStartDate !== undefined) state.customCycle.leiSecaStartDate = ls.leiSecaStartDate;
      if (typeof ls.leiSecaStartsWithStudy === 'boolean') state.customCycle.leiSecaStartsWithStudy = ls.leiSecaStartsWithStudy;
      if (Array.isArray(ls.leiSecaSegments)) state.customCycle.leiSecaSegments = ls.leiSecaSegments;
    }
  }

  // 4. User Settings & FSRS Weights
  if (cloudData.userSettings) {
    const us = cloudData.userSettings;
    if (typeof us.cfg_teoria === 'number') state.cfgTeoria = us.cfg_teoria;
    if (typeof us.cfg_questoes === 'number') state.cfgQuestoes = us.cfg_questoes;
    if (us.revisao_config) {
      state.revisaoConfig = { ...(state.revisaoConfig || {}), ...us.revisao_config };
    }
  }

  // 5. User Backups
  if (cloudData.userBackups) {
    if (!state.backupSettings) state.backupSettings = { enabled: true, lastBackupTime: null };
    if (cloudData.userBackups.last_backup_time) {
      const cloudTime = new Date(cloudData.userBackups.last_backup_time).getTime();
      const localTime = state.backupSettings.lastBackupTime ? new Date(state.backupSettings.lastBackupTime).getTime() : 0;
      if (cloudTime >= localTime) {
        state.backupSettings.lastBackupTime = cloudData.userBackups.last_backup_time;
      }
    }
    if (typeof cloudData.userBackups.auto_backup_enabled === 'boolean') {
      state.backupSettings.enabled = cloudData.userBackups.auto_backup_enabled;
    }
  }
}
