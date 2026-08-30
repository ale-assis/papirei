/* ═══════════════════════════════════════════════
   PAPIREI — Auth Modal Component
   ═══════════════════════════════════════════════ */

import { signIn, signUp, signOut, setGuestMode, getCurrentUser, isGuestMode, getUserDisplayName, updateProfile } from '../services/authService.js';
import { hasLocalDataToMigrate, migrateLocalStorageToSupabase } from '../services/migrationService.js';
import { loadStateFromCloud, syncStateToCloud } from '../services/cloudStorageService.js';
import { S, persist } from '../state.js';
import { openModal, closeModal, toast } from './modal.js';
import { renderSidebar } from './sidebar.js';
import { navigate } from '../router.js';

let activeTab = 'login'; // 'login' | 'signup'
let isSubmitting = false;
let errorMessage = '';
let formState = {
  username: '',
  email: '',
  password: '',
};

function escAuth(str) {
  if (!str) return '';
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function showAuthModal(initialTab = 'login') {
  activeTab = initialTab;
  errorMessage = '';
  isSubmitting = false;
  renderAuthModalContent();
}

function renderAuthModalContent(step = 'form', extraData = {}) {
  let html = '';

  if (step === 'migrating') {
    html = `
      <div class="auth-migration-box">
        <div class="auth-spinner"></div>
        <h3 class="auth-title">Sincronizando seus dados...</h3>
      </div>
    `;
    openModal(html, { className: 'modal-auth', hideCloseX: true });
    return;
  }

  if (step === 'success') {
    html = `
      <div class="auth-migration-box">
        <div style="font-size: 2.5rem; margin-bottom: 8px;">🎉</div>
        <h3 class="auth-title">Tudo Pronto e Sincronizado!</h3>
        <button class="auth-submit-btn" id="btn-auth-done" style="margin-top: 16px;">
          Entrar no Papirei
        </button>
      </div>
    `;
    openModal(html, { className: 'modal-auth', hideCloseX: true });
    document.getElementById('btn-auth-done')?.addEventListener('click', () => {
      closeModal();
      renderSidebar();
      navigate('dashboard');
    });
    return;
  }

  html = `
    <div class="auth-header">
      <div class="auth-logo-box">
        <img src="/assets/scroll-icon-256.png" alt="Papirei Logo">
      </div>
      <h2 class="auth-title">${activeTab === 'login' ? 'Bem-vindo de volta' : 'Criar sua conta'}</h2>
      <p class="auth-subtitle">
        ${activeTab === 'login' ? 'Acesse seus estudos salvos na nuvem' : 'Sua rotina de estudos sincronizada e segura'}
      </p>
    </div>

    <div class="auth-tabs">
      <button type="button" class="auth-tab-btn ${activeTab === 'login' ? 'active' : ''}" id="tab-btn-login">
        Entrar
      </button>
      <button type="button" class="auth-tab-btn ${activeTab === 'signup' ? 'active' : ''}" id="tab-btn-signup">
        Criar Conta
      </button>
    </div>

    <form class="auth-form" id="auth-form">
      ${activeTab === 'signup' ? `
        <div class="auth-field">
          <label class="auth-label" for="auth-username">Nome de Usuário</label>
          <div class="auth-input-container">
            <input 
              type="text" 
              id="auth-username" 
              class="auth-input" 
              placeholder="Nome de usuário" 
              value="${escAuth(formState.username)}"
              maxlength="30"
              autocomplete="name"
            />
          </div>
        </div>
      ` : ''}

      <div class="auth-field">
        <label class="auth-label" for="auth-email">E-mail</label>
        <div class="auth-input-container">
          <input 
            type="email" 
            id="auth-email" 
            class="auth-input" 
            placeholder="seuemail@exemplo.com" 
            value="${escAuth(formState.email)}"
            required 
            autocomplete="email"
          />
        </div>
      </div>

      <div class="auth-field">
        <label class="auth-label" for="auth-password">Senha</label>
        <div class="auth-input-container">
          <input 
            type="password" 
            id="auth-password" 
            class="auth-input" 
            placeholder="${activeTab === 'signup' ? 'Mínimo de 6 caracteres' : 'Sua senha'}" 
            value="${escAuth(formState.password)}"
            required 
            autocomplete="${activeTab === 'signup' ? 'new-password' : 'current-password'}"
          />
        </div>
      </div>

      ${errorMessage ? `
        <div class="auth-error-box">
          <span>⚠️</span>
          <span>${errorMessage}</span>
        </div>
      ` : ''}

      <button type="submit" class="auth-submit-btn" id="auth-submit-btn" ${isSubmitting ? 'disabled' : ''}>
        ${isSubmitting ? '<div class="auth-spinner" style="width: 18px; height: 18px; border-width: 2px;"></div> Processando...' : (activeTab === 'login' ? 'Entrar' : 'Criar Conta e Salvar')}
      </button>
    </form>

    <div class="auth-divider">
      <span>ou</span>
    </div>

    <button type="button" class="auth-guest-btn" id="auth-guest-btn">
      <span>👤</span> Continuar como Convidado (Local)
    </button>
  `;

  openModal(html, { className: 'modal-auth' });

  const captureInputs = () => {
    const u = document.getElementById('auth-username');
    const em = document.getElementById('auth-email');
    const pw = document.getElementById('auth-password');
    if (u) formState.username = u.value;
    if (em) formState.email = em.value;
    if (pw) formState.password = pw.value;
  };

  // Setup tab listeners
  document.getElementById('tab-btn-login')?.addEventListener('click', () => {
    captureInputs();
    activeTab = 'login';
    errorMessage = '';
    renderAuthModalContent();
  });

  document.getElementById('tab-btn-signup')?.addEventListener('click', () => {
    captureInputs();
    activeTab = 'signup';
    errorMessage = '';
    renderAuthModalContent();
  });

  // Setup form submit listener
  document.getElementById('auth-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    captureInputs();
    const email = formState.email.trim();
    const password = formState.password;
    const username = formState.username.trim();

    if (!email || !password) return;

    isSubmitting = true;
    errorMessage = '';
    renderAuthModalContent();

    try {
      let resultUser = null;
      let session = null;

      if (activeTab === 'login') {
        const res = await signIn(email, password);
        resultUser = res.user;
        session = res.session;
      } else {
        const res = await signUp(email, password, username);
        resultUser = res.user;
        session = res.session;
      }

      if (!resultUser) {
        throw new Error('Não foi possível autenticar o usuário.');
      }

      // Se a conta foi criada mas precisa de confirmação de e-mail (session === null)
      if (!session && activeTab === 'signup') {
        isSubmitting = false;
        errorMessage = 'Conta criada! No painel do Supabase (Authentication > Providers > Email), desative a opção "Confirm email" para entrar diretamente, ou verifique sua caixa de entrada.';
        renderAuthModalContent();
        return;
      }

      // Check if we have local data to migrate
      const hasLocal = await hasLocalDataToMigrate();
      if (hasLocal) {
        renderAuthModalContent('migrating');
        try {
          await migrateLocalStorageToSupabase(resultUser);
          renderAuthModalContent('success');
        } catch (migErr) {
          console.error('[AuthModal] Falha na migração:', migErr);
          renderAuthModalContent('success'); // allow entering even if partial
        }
      } else {
        // Load cloud state
        const cloudData = await loadStateFromCloud(resultUser.id);
        if (cloudData) {
          if (cloudData.concursos && cloudData.concursos.length > 0) {
            S.concursos = cloudData.concursos;
          }
          if (cloudData.redacaoSessions) S.redacaoSessions = cloudData.redacaoSessions;
          if (cloudData.userBackups) {
            if (!S.backupSettings) S.backupSettings = { enabled: true, lastBackupTime: null };
            if (cloudData.userBackups.last_backup_time) {
              const cloudTime = new Date(cloudData.userBackups.last_backup_time).getTime();
              const localTime = S.backupSettings.lastBackupTime ? new Date(S.backupSettings.lastBackupTime).getTime() : 0;
              if (cloudTime >= localTime) {
                S.backupSettings.lastBackupTime = cloudData.userBackups.last_backup_time;
              }
            }
            if (typeof cloudData.userBackups.auto_backup_enabled === 'boolean') {
              S.backupSettings.enabled = cloudData.userBackups.auto_backup_enabled;
            }
          }
          persist();
        }
        closeModal();
        renderSidebar();
        navigate('dashboard');
      }
    } catch (err) {
      console.error('[AuthModal] Erro de autenticação:', err);
      isSubmitting = false;

      let msg = err.message || 'Erro ao autenticar. Verifique seus dados.';
      if (msg.includes('Invalid login credentials')) {
        msg = 'E-mail ou senha incorretos.';
      } else if (msg.includes('User already registered')) {
        msg = 'Este e-mail já está cadastrado. Alterne para a aba "Entrar".';
      } else if (msg.includes('rate limit') || msg.includes('over_email_send_rate_limit')) {
        msg = 'Limite de envio de e-mails atingido pelo Supabase. Desative "Confirm email" em Authentication > Providers > Email no painel do Supabase para criar conta diretamente.';
      } else if (msg.includes('Password should be at least 6 characters')) {
        msg = 'A senha deve ter pelo menos 6 caracteres.';
      }

      errorMessage = msg;
      renderAuthModalContent();
    }
  });

  // Setup guest button listener
  document.getElementById('auth-guest-btn')?.addEventListener('click', () => {
    setGuestMode(true);
    closeModal();
    renderSidebar();
    navigate('dashboard');
  });
}

/**
 * Modal estilizado nativo do Papirei para confirmação de saída de conta (Logout)
 */
export function showLogoutConfirmModal() {
  const user = getCurrentUser();
  const displayName = getUserDisplayName(user);
  const initial = displayName.charAt(0).toUpperCase() || 'U';

  const html = `
    <div class="account-modal-container">
      <div class="logout-header">
        <div class="logout-icon-box">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path>
            <polyline points="16 17 21 12 16 7"></polyline>
            <line x1="21" y1="12" x2="9" y2="12"></line>
          </svg>
        </div>
        <h2 class="auth-title">Sair da Conta</h2>
        <p class="auth-subtitle">
          Deseja realmente sair da sua conta?
        </p>
      </div>

      <div class="account-summary-card">
        <div class="account-user-info">
          <div class="account-avatar">
            ${escAuth(initial)}
          </div>
          <div class="account-user-details">
            <div class="account-user-email" title="${escAuth(displayName)}">${escAuth(displayName)}</div>
            ${user?.email ? `<div class="fs12 text-3">${escAuth(user.email)}</div>` : ''}
          </div>
        </div>
      </div>

      <div class="account-modal-actions">
        <button type="button" class="btn-cancel-action" id="btn-cancel-logout" data-modal-close>
          Cancelar
        </button>
        <button type="button" class="btn-confirm-logout" id="btn-confirm-logout">
          <span id="btn-logout-text">Sair da Conta</span>
        </button>
      </div>
    </div>
  `;

  openModal(html, { className: 'modal-auth modal-account-dialog' });

  const confirmBtn = document.getElementById('btn-confirm-logout');
  const cancelBtn = document.getElementById('btn-cancel-logout');

  confirmBtn?.addEventListener('click', async () => {
    try {
      if (confirmBtn) {
        confirmBtn.disabled = true;
        confirmBtn.innerHTML = `
          <div class="auth-spinner" style="width: 16px; height: 16px; border-width: 2px; border-top-color: #fff;"></div>
          <span>Saindo...</span>
        `;
      }
      if (cancelBtn) cancelBtn.disabled = true;

      await signOut();
      closeModal();
      renderSidebar();
      toast('Você saiu da sua conta com sucesso.', 'info');
    } catch (err) {
      console.error('[Logout] Erro ao sair da conta:', err);
      toast('Erro ao sair da conta. Tente novamente.', 'error');
      if (confirmBtn) {
        confirmBtn.disabled = false;
        confirmBtn.innerHTML = `<span>Sair da Conta</span>`;
      }
      if (cancelBtn) cancelBtn.disabled = false;
    }
  });
}

/**
 * Modal estilizado nativo do Papirei para Gerenciamento de Conta do Usuário
 */
export function showAccountModal() {
  const user = getCurrentUser();
  if (!user) {
    showAuthModal('login');
    return;
  }

  const userEmail = user.email || 'Usuário';
  const displayName = getUserDisplayName(user);
  const rawCustomName = user.user_metadata?.display_name || user.user_metadata?.name || user.user_metadata?.username || localStorage.getItem('papirei_display_name') || '';
  const initial = displayName.charAt(0).toUpperCase() || 'U';
  const createdAt = user.created_at ? new Date(user.created_at).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }) : null;

  const totalConcursos = S.concursos?.length || 0;
  let totalDisciplinas = 0;
  (S.concursos || []).forEach(c => {
    totalDisciplinas += (c.disciplines || []).length;
  });

  const html = `
    <div class="account-modal-container">
      <div class="account-header">
        <div class="account-avatar-large">
          <span id="account-avatar-initial">${escAuth(initial)}</span>
        </div>
        <h2 class="auth-title">Gerenciamento de Conta</h2>
        <p class="auth-subtitle">Informações da sua conta Papirei</p>
      </div>

      <div class="account-profile-card">
        <div class="account-name-edit-box">
          <label class="info-label" for="account-username-input">Nome de Usuário</label>
          <div class="account-name-input-group">
            <input 
              type="text" 
              id="account-username-input" 
              class="auth-input" 
              placeholder="Digite seu nome" 
              value="${escAuth(rawCustomName)}" 
              maxlength="30"
            />
            <button type="button" class="btn-save-username ${rawCustomName ? 'saved' : ''}" id="btn-save-username" ${rawCustomName ? 'disabled' : ''}>
              ${rawCustomName ? 'Salvo' : 'Salvar'}
            </button>
          </div>
        </div>

        <div class="account-info-row">
          <span class="info-label">E-mail:</span>
          <span class="info-value email-highlight">${escAuth(userEmail)}</span>
        </div>
        ${createdAt ? `
          <div class="account-info-row">
            <span class="info-label">Membro desde:</span>
            <span class="info-value text-muted">${createdAt}</span>
          </div>
        ` : ''}
      </div>

      <div class="account-stats-grid">
        <div class="account-stat-item">
          <div class="stat-num">${totalConcursos}</div>
          <div class="stat-name">Grupos</div>
        </div>
        <div class="account-stat-item">
          <div class="stat-num">${totalDisciplinas}</div>
          <div class="stat-name">Disciplinas</div>
        </div>
        <div class="account-stat-item">
          <div class="stat-num">100%</div>
          <div class="stat-name">Sincronizado</div>
        </div>
      </div>

      <div class="account-action-buttons">
        <button type="button" class="btn-sync-action" id="btn-manual-sync">
          Salvar configurações
        </button>
        <button type="button" class="btn-logout-trigger" id="btn-trigger-logout">
          Sair da Conta
        </button>
      </div>
    </div>
  `;

  openModal(html, { className: 'modal-auth modal-account-dialog' });

  // Reset scroll to top
  const modalEl = document.getElementById("modal-body");
  if (modalEl) modalEl.scrollTop = 0;

  let lastSavedName = rawCustomName;
  const nameInput = document.getElementById('account-username-input');
  const saveBtn = document.getElementById('btn-save-username');

  // Input listener to toggle between "Salvo" and "Salvar"
  nameInput?.addEventListener('input', () => {
    const currentVal = nameInput.value.trim();
    if (currentVal === lastSavedName) {
      saveBtn.textContent = 'Salvo';
      saveBtn.disabled = true;
      saveBtn.classList.add('saved');
    } else {
      saveBtn.textContent = 'Salvar';
      saveBtn.disabled = false;
      saveBtn.classList.remove('saved');
    }
  });

  // Save username button handler
  saveBtn?.addEventListener('click', async () => {
    const newName = nameInput?.value.trim() || '';

    saveBtn.disabled = true;
    saveBtn.innerHTML = `<div class="auth-spinner" style="width: 12px; height: 12px; border-width: 2px;"></div>`;

    try {
      await updateProfile(newName);
      lastSavedName = newName;
      toast(newName ? 'Nome de usuário salvo com sucesso! ✨' : 'Nome de usuário redefinido.');
      saveBtn.textContent = 'Salvo';
      saveBtn.disabled = true;
      saveBtn.classList.add('saved');
      
      const newDisplay = getUserDisplayName();
      const initialEl = document.getElementById('account-avatar-initial');
      if (initialEl) initialEl.textContent = newDisplay.charAt(0).toUpperCase();

      renderSidebar();
    } catch (err) {
      console.error('[Profile] Erro ao salvar nome:', err);
      toast('Erro ao atualizar nome de usuário.', 'error');
      saveBtn.textContent = 'Salvar';
      saveBtn.disabled = false;
      saveBtn.classList.remove('saved');
    }
  });

  // Save settings (Cloud Sync) button handler
  document.getElementById('btn-manual-sync')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.innerHTML = `<div class="auth-spinner" style="width: 14px; height: 14px; border-width: 2px;"></div> Salvando...`;
    try {
      await syncStateToCloud(user, S);
      toast('Configurações salvas com sucesso!');
      closeModal();
    } catch (err) {
      toast('Erro ao salvar configurações.', 'error');
      btn.disabled = false;
      btn.innerHTML = `Salvar configurações`;
    }
  });

  // Logout trigger button handler
  document.getElementById('btn-trigger-logout')?.addEventListener('click', () => {
    showLogoutConfirmModal();
  });
}

