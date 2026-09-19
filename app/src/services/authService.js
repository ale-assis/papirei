/* ═══════════════════════════════════════════════
   PAPIREI — Auth Service
   ═══════════════════════════════════════════════ */

import { supabase } from '../lib/supabaseClient.js';
import { resetState } from '../state.js';

const GUEST_KEY = 'papirei_guest_mode';
const CACHED_USER_KEY = 'papirei_cached_user';

function getInitialUser() {
  try {
    const cached = localStorage.getItem(CACHED_USER_KEY);
    if (cached) {
      const parsed = JSON.parse(cached);
      if (parsed && parsed.id) return parsed;
    }
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('sb-') && key.endsWith('-auth-token')) {
        const item = localStorage.getItem(key);
        if (item) {
          const parsed = JSON.parse(item);
          if (parsed && parsed.user && parsed.user.id) {
            localStorage.setItem(CACHED_USER_KEY, JSON.stringify(parsed.user));
            return parsed.user;
          }
        }
      }
    }
  } catch (e) {
    // ignore
  }
  return null;
}

let currentUser = getInitialUser();
let authListeners = [];

export function isGuestMode() {
  return localStorage.getItem(GUEST_KEY) === 'true';
}

export function setGuestMode(active = true) {
  if (active) {
    localStorage.setItem(GUEST_KEY, 'true');
  } else {
    localStorage.removeItem(GUEST_KEY);
  }
  notifyAuthChange();
}

export function getCurrentUser() {
  return currentUser;
}

export function onAuthChange(fn) {
  authListeners.push(fn);
  return () => {
    authListeners = authListeners.filter((l) => l !== fn);
  };
}

function notifyAuthChange() {
  authListeners.forEach((fn) => {
    try {
      fn({ user: currentUser, isGuest: isGuestMode() });
    } catch (e) {
      console.error('[AuthService] Erro no listener:', e);
    }
  });
}

export async function initAuth() {
  try {
    const { data: { session }, error } = await supabase.auth.getSession();
    if (error) {
      console.warn('[AuthService] Erro ao recuperar sessão:', error.message);
    }
    
    const prevUserId = currentUser?.id;
    if (session?.user) {
      currentUser = session.user;
      localStorage.removeItem(GUEST_KEY);
      localStorage.setItem(CACHED_USER_KEY, JSON.stringify(currentUser));
    } else {
      currentUser = null;
      localStorage.removeItem(CACHED_USER_KEY);
    }

    supabase.auth.onAuthStateChange((event, session) => {
      const currentId = currentUser?.id;
      if (session?.user) {
        currentUser = session.user;
        localStorage.removeItem(GUEST_KEY);
        localStorage.setItem(CACHED_USER_KEY, JSON.stringify(currentUser));
      } else {
        currentUser = null;
        localStorage.removeItem(CACHED_USER_KEY);
      }
      if (currentId !== currentUser?.id) {
        notifyAuthChange();
      }
    });

    if (prevUserId !== currentUser?.id) {
      notifyAuthChange();
    }
    return { user: currentUser, isGuest: isGuestMode() };
  } catch (err) {
    console.error('[AuthService] Falha na inicialização da autenticação:', err);
    return { user: currentUser, isGuest: isGuestMode() };
  }
}

export async function signIn(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error) throw error;
  currentUser = data.user;
  localStorage.removeItem(GUEST_KEY);
  if (currentUser) {
    localStorage.setItem(CACHED_USER_KEY, JSON.stringify(currentUser));
  }
  notifyAuthChange();
  return { user: data.user, session: data.session };
}

export async function signUp(email, password, displayName = '') {
  const trimmedName = (displayName || '').trim();
  const signUpPayload = {
    email,
    password,
  };

  if (trimmedName) {
    signUpPayload.options = {
      data: {
        display_name: trimmedName,
        name: trimmedName,
        username: trimmedName,
      },
    };
  }

  const { data, error } = await supabase.auth.signUp(signUpPayload);

  if (error) throw error;

  if (trimmedName) {
    localStorage.setItem('papirei_display_name', trimmedName);
  }

  if (data.session) {
    currentUser = data.user;
    localStorage.removeItem(GUEST_KEY);
    localStorage.setItem(CACHED_USER_KEY, JSON.stringify(currentUser));
    notifyAuthChange();
  }

  return { user: data.user, session: data.session };
}

export async function signOut() {
  const { error } = await supabase.auth.signOut();
  currentUser = null;
  localStorage.removeItem(GUEST_KEY);
  localStorage.removeItem('papirei_display_name');
  localStorage.removeItem(CACHED_USER_KEY);
  resetState();
  notifyAuthChange();
  if (error) throw error;
}

export function getUserDisplayName(user = currentUser) {
  if (user) {
    return (
      user.user_metadata?.display_name ||
      user.user_metadata?.name ||
      user.user_metadata?.username ||
      localStorage.getItem('papirei_display_name') ||
      user.email?.split('@')[0] ||
      'Estudante'
    );
  }
  return isGuestMode() ? 'Convidado' : 'Convidado';
}

export async function updateProfile(displayName) {
  const name = (displayName || '').trim();
  if (currentUser) {
    const { data, error } = await supabase.auth.updateUser({
      data: { display_name: name, name: name, username: name }
    });
    if (error) throw error;
    if (data.user) {
      currentUser = data.user;
    }
  }
  if (name) {
    localStorage.setItem('papirei_display_name', name);
  } else {
    localStorage.removeItem('papirei_display_name');
  }
  notifyAuthChange();
  return currentUser;
}
