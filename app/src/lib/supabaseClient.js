/* ═══════════════════════════════════════════════
   PAPIREI — Supabase Client Setup
   ═══════════════════════════════════════════════ */

import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env?.VITE_SUPABASE_URL || '';
const supabaseAnonKey = import.meta.env?.VITE_SUPABASE_ANON_KEY || '';

if (!supabaseUrl || !supabaseAnonKey) {
  console.warn(
    '[Supabase] Credenciais não encontradas no .env. Verifique VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY.'
  );
}

export const supabase = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabaseAnonKey || 'placeholder-anon-key',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  }
);

export async function checkSupabaseConnection() {
  try {
    const { data, error } = await supabase.from('grupos').select('id').limit(1);
    if (error && error.code !== 'PGRST116') {
      console.warn('[Supabase] Conexão ativa com retorno de erro controlado:', error.message);
      return { ok: true, message: error.message };
    }
    return { ok: true };
  } catch (err) {
    console.error('[Supabase] Falha ao conectar:', err);
    return { ok: false, error: err };
  }
}
