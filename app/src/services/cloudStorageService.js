/* ═══════════════════════════════════════════════
   PAPIREI — Cloud Storage Service (Supabase)
   ═══════════════════════════════════════════════ */

import { supabase } from '../lib/supabaseClient.js';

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
        status,
        created_at,
        disciplinas (
          id,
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
            createdAt: d.created_at,
            subjects,
          };
        });

      return {
        id: g.id,
        name: g.name,
        tipo: g.tipo || 'concurso',
        status: g.status || 'active',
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
  if (!user || !user.id) return;
  const userId = user.id;

  try {
    // 1. Grupos
    const grupos = (state.concursos || []).map((c) => ({
      id: c.id,
      user_id: userId,
      name: c.name || 'Grupo de Estudo',
      tipo: c.tipo || 'concurso',
      status: c.status || 'active',
      created_at: c.createdAt || new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }));

    if (grupos.length > 0) {
      await supabase.from('grupos').upsert(grupos);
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
          created_at: d.createdAt || new Date().toISOString(),
        });

        (d.subjects || []).forEach((s, si) => {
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
            created_at: s.createdAt || new Date().toISOString(),
          });

          if (s.fsrs) {
            fsrsStates.push({
              user_id: userId,
              assunto_id: s.id,
              stability: Number(s.fsrs.stability || 0),
              difficulty: Number(s.fsrs.difficulty || 0),
              retrievability: Number(s.fsrs.retrievability || 1.0),
              due_date: s.fsrs.dueDate || new Date().toISOString(),
              reps: Number(s.fsrs.reps || 0),
              lapses: Number(s.fsrs.lapses || 0),
              state: Number(s.fsrs.state || 0),
              last_review: s.fsrs.lastReview || null,
              updated_at: new Date().toISOString(),
            });
          }
        });
      });
    });

    if (disciplinas.length > 0) {
      await supabase.from('disciplinas').upsert(disciplinas);
    }

    if (assuntos.length > 0) {
      await supabase.from('assuntos').upsert(assuntos);
    }

    if (fsrsStates.length > 0) {
      await supabase.from('fsrs_states').upsert(fsrsStates, { onConflict: 'assunto_id' });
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
      await supabase.from('redacoes').upsert(redacoes);
    }

    // 4. Ciclos Config
    await supabase.from('ciclos_config').upsert({
      user_id: userId,
      active_block: state.activeBlock || 0,
      week_mode: state.weekMode || '2por1',
      rotation_state: state.rotation || {},
      lei_seca_config: {
        leiSeca: state.customCycle?.leiSeca || false,
        leiSecaStartDate: state.customCycle?.leiSecaStartDate || null,
        leiSecaSegments: state.customCycle?.leiSecaSegments || [],
      },
      custom_cycle_log: state.customCycle?.log || {},
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' });

    // 5. User Settings
    await supabase.from('user_settings').upsert({
      user_id: userId,
      cfg_teoria: state.cfgTeoria || 90,
      cfg_questoes: state.cfgQuestoes || 90,
      revisao_config: state.revisaoConfig || {},
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' });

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
  } catch (err) {
    console.error('[CloudStorage] Erro ao sincronizar estado com Supabase:', err);
  }
}
