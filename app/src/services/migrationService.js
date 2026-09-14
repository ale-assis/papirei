/* ═══════════════════════════════════════════════
   PAPIREI — Migration Service (LocalStorage → Supabase)
   ═══════════════════════════════════════════════ */

import { supabase } from '../lib/supabaseClient.js';
import { S } from '../state.js';

function toUUID(id) {
  if (!id) return crypto.randomUUID();
  // If it's already a valid UUID
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (uuidRegex.test(id)) return id;
  return crypto.randomUUID();
}

export async function hasLocalDataToMigrate() {
  const raw = localStorage.getItem('papirei_v1');
  if (!raw) return false;
  try {
    const data = JSON.parse(raw);
    const hasConcursos = data.concursos && data.concursos.length > 0;
    const hasBlocks = data.blocks && data.blocks.length > 0;
    const hasRedacoes = data.redacaoSessions && data.redacaoSessions.length > 0;
    return Boolean(hasConcursos || hasBlocks || hasRedacoes);
  } catch (e) {
    return false;
  }
}

export async function migrateLocalStorageToSupabase(user) {
  if (!user || !user.id) {
    throw new Error('Usuário não autenticado para migração.');
  }

  const userId = user.id;
  const raw = localStorage.getItem('papirei_v1');
  if (!raw) {
    return { migrated: false, reason: 'Sem dados locais para migrar.' };
  }

  const state = JSON.parse(raw);
  
  // Backup de segurança pré-migração
  localStorage.setItem('papirei_backup_pre_migration_' + Date.now(), raw);

  const idMap = {
    grupos: new Map(),
    disciplinas: new Map(),
    assuntos: new Map(),
  };

  const stats = {
    grupos: 0,
    disciplinas: 0,
    assuntos: 0,
    fsrs: 0,
    reviews: 0,
    sessoes: 0,
    redacoes: 0,
  };

  console.log('[Migration] Iniciando migração para o usuário:', userId);

  // 1. Grupos (Concursos)
  const gruposToInsert = [];
  const rawConcursos = state.concursos || [];

  for (const conc of rawConcursos) {
    const newGroupId = toUUID(conc.id);
    idMap.grupos.set(conc.id, newGroupId);
    gruposToInsert.push({
      id: newGroupId,
      user_id: userId,
      name: conc.name || 'Grupo de Estudo',
      tipo: conc.mode === 'general' ? 'geral' : (conc.tipo || 'concurso'),
      status: conc.status || 'active',
      created_at: conc.createdAt || new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
  }

  // Se não existia concurso mas existiam blocos legados, cria um grupo padrão
  if (gruposToInsert.length === 0 && state.blocks && state.blocks.length > 0) {
    const defaultGroupId = crypto.randomUUID();
    gruposToInsert.push({
      id: defaultGroupId,
      user_id: userId,
      name: 'Meu Estudo Principal',
      tipo: 'concurso',
      status: 'active',
    });
    idMap.grupos.set('__default__', defaultGroupId);
  }

  if (gruposToInsert.length > 0) {
    const { error } = await supabase.from('grupos').upsert(gruposToInsert);
    if (error) throw new Error('Erro ao migrar grupos: ' + error.message);
    stats.grupos = gruposToInsert.length;
  }

  // 2. Disciplinas & 3. Assuntos
  const disciplinasToInsert = [];
  const assuntosToInsert = [];
  const fsrsStatesToInsert = [];
  const reviewRecordsToInsert = [];

  let discOrder = 0;
  for (const conc of rawConcursos) {
    const groupId = idMap.grupos.get(conc.id) || idMap.grupos.get('__default__');
    const rawDisciplines = conc.disciplines || [];

    for (const disc of rawDisciplines) {
      const newDiscId = toUUID(disc.id);
      idMap.disciplinas.set(disc.id, newDiscId);
      disciplinasToInsert.push({
        id: newDiscId,
        user_id: userId,
        grupo_id: groupId,
        name: disc.name,
        color: disc.color || '#3b82f6',
        order_index: discOrder++,
        created_at: disc.createdAt || new Date().toISOString(),
      });

      let subOrder = 0;
      const rawSubjects = disc.subjects || [];
      for (const sub of rawSubjects) {
        const newSubId = toUUID(sub.id);
        idMap.assuntos.set(sub.id, newSubId);

        assuntosToInsert.push({
          id: newSubId,
          user_id: userId,
          disciplina_id: newDiscId,
          name: sub.name,
          order_index: subOrder++,
          notes: sub.notes || '',
          relevance_weight: sub.relevanceWeight || 1.0,
          difficulty_weight: sub.difficultyWeight || 1.0,
          tags: sub.tags || [],
          created_at: sub.createdAt || new Date().toISOString(),
        });

        // FSRS State
        if (sub.fsrs) {
          fsrsStatesToInsert.push({
            id: crypto.randomUUID(),
            user_id: userId,
            assunto_id: newSubId,
            stability: Number(sub.fsrs.stability || 0),
            difficulty: Number(sub.fsrs.difficulty || 0),
            retrievability: Number(sub.fsrs.retrievability || 1.0),
            due_date: sub.fsrs.dueDate || new Date().toISOString(),
            reps: Number(sub.fsrs.reps || 0),
            lapses: Number(sub.fsrs.lapses || 0),
            state: Number(sub.fsrs.state || 0),
            last_review: sub.fsrs.lastReview || null,
            updated_at: new Date().toISOString(),
          });
        }

        // Review Logs
        if (Array.isArray(sub.reviewLog)) {
          for (const rev of sub.reviewLog) {
            reviewRecordsToInsert.push({
              id: crypto.randomUUID(),
              user_id: userId,
              assunto_id: newSubId,
              rating: Number(rev.rating || 3),
              elapsed_days: Number(rev.elapsedDays || 0),
              scheduled_days: Number(rev.scheduledDays || 0),
              reviewed_at: rev.reviewedAt || new Date().toISOString(),
            });
          }
        }
      }
    }
  }

  if (disciplinasToInsert.length > 0) {
    const { error } = await supabase.from('disciplinas').upsert(disciplinasToInsert);
    if (error) throw new Error('Erro ao migrar disciplinas: ' + error.message);
    stats.disciplinas = disciplinasToInsert.length;
  }

  if (assuntosToInsert.length > 0) {
    const { error } = await supabase.from('assuntos').upsert(assuntosToInsert);
    if (error) throw new Error('Erro ao migrar assuntos: ' + error.message);
    stats.assuntos = assuntosToInsert.length;
  }

  if (fsrsStatesToInsert.length > 0) {
    const { error } = await supabase.from('fsrs_states').upsert(fsrsStatesToInsert);
    if (error) console.warn('[Migration] Aviso ao inserir FSRS states:', error.message);
    stats.fsrs = fsrsStatesToInsert.length;
  }

  if (reviewRecordsToInsert.length > 0) {
    const { error } = await supabase.from('review_records').upsert(reviewRecordsToInsert);
    if (error) console.warn('[Migration] Aviso ao inserir logs de revisão:', error.message);
    stats.reviews = reviewRecordsToInsert.length;
  }

  // 4. Redações
  const rawRedacoes = state.redacaoSessions || [];
  const redacoesToInsert = [];
  for (const red of rawRedacoes) {
    redacoesToInsert.push({
      id: crypto.randomUUID(),
      user_id: userId,
      theme: red.theme || red.tema || 'Tema Livre',
      date: red.date || new Date().toISOString().split('T')[0],
      score: (red.score !== undefined && red.score !== null) ? Number(red.score) : (red.nota ? Number(red.nota) : null),
      notes: red.notes || '',
      created_at: new Date().toISOString(),
    });
  }

  if (redacoesToInsert.length > 0) {
    const { error } = await supabase.from('redacoes').upsert(redacoesToInsert);
    if (error) console.warn('[Migration] Aviso ao migrar redações:', error.message);
    stats.redacoes = redacoesToInsert.length;
  }

  // Atualiza referências em blocks e customCycle com os novos UUIDs mapeados
  (state.blocks || []).forEach((b) => {
    (b.disciplineRefs || []).forEach((ref) => {
      if (ref.concursoId && idMap.grupos.has(ref.concursoId)) {
        ref.concursoId = idMap.grupos.get(ref.concursoId);
      }
      if (ref.disciplineId && idMap.disciplinas.has(ref.disciplineId)) {
        ref.disciplineId = idMap.disciplinas.get(ref.disciplineId);
      }
    });
  });

  if (state.customCycle && Array.isArray(state.customCycle.disciplines)) {
    state.customCycle.disciplines.forEach((d) => {
      if (d.disciplineId && idMap.disciplinas.has(d.disciplineId)) {
        d.disciplineId = idMap.disciplinas.get(d.disciplineId);
      }
      if (d.concursoId && idMap.grupos.has(d.concursoId)) {
        d.concursoId = idMap.grupos.get(d.concursoId);
      }
    });
  }

  // 5. Configurações de Ciclo
  const cicloConfigPayload = {
    user_id: userId,
    active_block: state.activeBlock || 0,
    week_mode: state.weekMode || '2por1',
    rotation_state: {
      ...(state.rotation || {}),
      blocks: state.blocks || [],
      sidebarProgressMode: state.sidebarProgressMode || 'cycle',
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
  };

  const { error: cicloError } = await supabase
    .from('ciclos_config')
    .upsert(cicloConfigPayload, { onConflict: 'user_id' });
  if (cicloError) console.warn('[Migration] Aviso ao salvar ciclos_config:', cicloError.message);

  // 6. Preferências do Usuário
  const userSettingsPayload = {
    user_id: userId,
    cfg_teoria: state.cfgTeoria || 90,
    cfg_questoes: state.cfgQuestoes || 90,
    revisao_config: state.revisaoConfig || {},
    updated_at: new Date().toISOString(),
  };

  const { error: settingsError } = await supabase
    .from('user_settings')
    .upsert(userSettingsPayload, { onConflict: 'user_id' });
  if (settingsError) console.warn('[Migration] Aviso ao salvar user_settings:', settingsError.message);

  // 7. Backup Settings
  if (state.backupSettings) {
    const { error: backupError } = await supabase
      .from('user_backups')
      .upsert({
        user_id: userId,
        last_backup_time: state.backupSettings.lastBackupTime || null,
        auto_backup_enabled: state.backupSettings.enabled ?? true,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'user_id' });
    if (backupError) console.warn('[Migration] Aviso ao salvar user_backups:', backupError.message);
  }

  console.log('[Migration] Migração concluída com sucesso!', stats);
  return { migrated: true, stats };
}
