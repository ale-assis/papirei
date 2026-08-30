/* ═══════════════════════════════════════════════
   PAPIREI — Auth Service
   ═══════════════════════════════════════════════ */

import { supabase } from '../lib/supabaseClient.js';

const GUEST_KEY = 'papirei_guest_mode';

let currentUser = null;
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
    
    if (session?.user) {
      currentUser = session.user;
      localStorage.removeItem(GUEST_KEY);
    } else {
      currentUser = null;
    }

    supabase.auth.onAuthStateChange((event, session) => {
      if (session?.user) {
        currentUser = session.user;
        localStorage.removeItem(GUEST_KEY);
      } else {
        currentUser = null;
      }
      notifyAuthChange();
    });

    notifyAuthChange();
    return { user: currentUser, isGuest: isGuestMode() };
  } catch (err) {
    console.error('[AuthService] Falha na inicialização da autenticação:', err);
    return { user: null, isGuest: isGuestMode() };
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
    notifyAuthChange();
  }

  return { user: data.user, session: data.session };
}

export async function signOut() {
  const { error } = await supabase.auth.signOut();
  currentUser = null;
  localStorage.removeItem(GUEST_KEY);
  notifyAuthChange();
  if (error) throw error;
}

export function getUserDisplayName(user = currentUser) {
  const localName = localStorage.getItem('papirei_display_name');
  if (user) {
    return (
      user.user_metadata?.display_name ||
      user.user_metadata?.name ||
      user.user_metadata?.username ||
      localName ||
      user.email?.split('@')[0] ||
      'Estudante'
    );
  }
  return localName || (isGuestMode() ? 'Convidado' : 'Convidado');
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
