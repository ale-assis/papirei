/* ═══════════════════════════════════════════════
   PAPIREI — Configurações
   ═══════════════════════════════════════════════ */

import {
  S,
  persist,
  resetState,
  replaceState,
  genId,
  getBlockColor,
  exportData,
  importData,
  getBlockDisciplineCount,
} from "../state.js";
import {
  chooseBackupFolder,
  reconnectBackupFolder,
  disconnectBackup,
  downloadBackup,
  getBackupStatus,
} from "../backup.js";
import { getCurrentUser, getUserDisplayName } from "../services/authService.js";
import { showAuthModal, showLogoutConfirmModal, showAccountModal } from "./authModal.js";
import { syncStateToCloud, forceFullCloudSync } from "../services/cloudStorageService.js";
import { renderSidebar } from "./sidebar.js";
import { openModal, closeModal, toast, confirmDialog } from "./modal.js";
import { navigate } from "../router.js";

// Formata data e hora da sincronização
function formatSyncDate(isoStr) {
  if (!isoStr) return '';
  try {
    const d = new Date(isoStr);
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const hours = String(d.getHours()).padStart(2, '0');
    const mins = String(d.getMinutes()).padStart(2, '0');
    return `${day}/${month} às ${hours}:${mins}`;
  } catch (e) {
    return isoStr;
  }
}

// Emit event for main.js to re-init pages (avoids circular import)
function emitBlocksChanged() {
  window.dispatchEvent(new CustomEvent("papirei:blocks-changed"));
}

export function renderConfig() {
  const container = document.getElementById("page-config");
  if (!container) return;

  const user = getCurrentUser();
  const displayName = getUserDisplayName(user);
  const rolloverHour = typeof S.dayRolloverHour === "number" ? S.dayRolloverHour : 4;

  const modeMap = {
    "2por1": "2 disc./dia",
    "1por1": "1 disc./dia",
    continuo: "Contínuo",
  };

  container.innerHTML = `
    <div class="animate-float-in">
    <div class="page-header">
      <div class="page-title">Configurações</div>
      <div class="page-sub">Gerencie preferências e dados</div>
    </div>

    <div class="stack">
      <!-- Conta -->
      <div class="card">
        <div class="card-header"><span>👤</span> Conta</div>
        <div class="card-body">
          ${user ? `
            <div class="flex items-center justify-between mb12" style="gap: 12px; flex-wrap: wrap;">
              <div>
                <div class="fw600 fs14 text-1">
                  ${escHtml(displayName)} 
                  <span class="fs12 text-3 fw400">(${escHtml(user.email)})</span>
                </div>
              </div>
            </div>
            <div class="flex gap8 flex-wrap">
              <button class="btn btn-sm" onclick="window.__openAccountModal()">Gerenciar Conta</button>
              <button class="btn btn-sm btn-ghost" onclick="window.__openLogoutModal()" style="color:var(--red-text)">Sair da Conta</button>
            </div>
          ` : `
            <p class="fs12 text-2 mb12">Você está usando o Papirei no modo Convidado. Crie uma conta ou faça login para salvar seus estudos.</p>
            <button class="btn btn-primary btn-sm" onclick="window.__openAuthModal('signup')">Entrar / Criar Conta</button>
          `}
        </div>
      </div>

      <!-- Sincronização na Nuvem (Supabase) -->
      ${user ? `
        <div class="card" style="border: 1px solid rgba(59, 130, 246, 0.28); background: rgba(59, 130, 246, 0.03);">
          <div class="card-header" style="display:flex;align-items:center;justify-content:space-between;">
            <span style="display:flex;align-items:center;gap:8px;">
              <span>☁️</span> Sincronização com o Banco de Dados
            </span>
            <span class="account-badge-pill synced" style="display:flex;align-items:center;gap:6px;font-size:0.75rem;padding:2px 8px;border-radius:9999px;background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.3);color:#34d399;">
              <span class="status-dot" style="width:6px;height:6px;border-radius:50%;background:#34d399;box-shadow:0 0 6px #34d399;"></span> Ativo
            </span>
          </div>
          <div class="card-body">
            <p class="fs12 text-2 mb12">
              Seus dados de estudo (disciplinas, ciclo de estudos, calendário diário, revisões FSRS, redações e configurações) são salvos no banco de dados. Use o botão abaixo para forçar o envio e a validação completa de todos os dados agora.
            </p>
            <div class="flex items-center gap12 flex-wrap">
              <button class="btn btn-primary" id="btn-force-cloud-sync" onclick="window.__forceCloudSync()" style="font-weight:600;letter-spacing:-0.01em;">
                🔄 Forçar Sincronização Completa
              </button>
              <div class="fs11 text-3" id="sync-last-timestamp" style="font-weight:500;">
                ${S._lastCloudSyncTime ? `Última sincronização completa: ${formatSyncDate(S._lastCloudSyncTime)}` : 'Sincronização contínua automática ativa'}
              </div>
            </div>
          </div>
        </div>
      ` : ''}

      <!-- Link para Disciplinas -->
      <div class="card">
        <div class="card-header"><span>📁</span> Grupos e Disciplinas</div>
        <div class="card-body">
          <p class="fs12 text-2 mb12">Gerencie seus grupos, disciplinas, assuntos e blocos de estudo na seção dedicada.</p>
          <button class="btn btn-primary btn-sm" onclick="window.__nav('disciplinas')">Ir para Disciplinas →</button>
        </div>
      </div>

      <div class="sep"></div>

      <!-- Modo de estudo -->
      <div class="card">
        <div class="card-header">Modo de estudo padrão</div>
        <div class="card-body">
          <div class="toggle-wrap mb12">
            <button class="toggle-opt ${S.weekMode === "2por1" ? "active" : ""}" onclick="window.__setCfgMode('2por1')">2 disc./dia</button>
            <button class="toggle-opt ${S.weekMode === "1por1" ? "active" : ""}" onclick="window.__setCfgMode('1por1')">1 disc./dia</button>
            <button class="toggle-opt ${S.weekMode === "continuo" ? "active" : ""}" onclick="window.__setCfgMode('continuo')">Contínuo</button>
          </div>
          <p class="fs12 text-2">Define o padrão de rodízio entre as disciplinas.</p>
        </div>
      </div>

      <!-- Bloco ativo -->
      <div class="card">
        <div class="card-header">Bloco ativo</div>
        <div class="card-body">
          <div class="toggle-wrap mb12">
            ${S.blocks
      .map(
        (b, i) => `
              <button class="toggle-opt ${S.activeBlock === i ? "active" : ""}" onclick="window.__setActiveBlock(${i})">${escHtml(b.name)}</button>
            `,
      )
      .join("") ||
    '<span class="fs12 text-3">Nenhum bloco criado</span>'
    }
          </div>
          <p class="fs12 text-2">Define qual bloco está sendo estudado no momento.</p>
        </div>
      </div>

      <!-- Progresso na barra lateral -->
      <div class="card">
        <div class="card-header">Progresso na barra lateral</div>
        <div class="card-body">
          <div class="toggle-wrap mb12">
            <button class="toggle-opt ${(S.sidebarProgressMode || 'cycle') === 'cycle' ? 'active' : ''}" onclick="window.__setSidebarProgressMode('cycle')">Ciclo de estudo</button>
            <button class="toggle-opt ${S.sidebarProgressMode === 'block' ? 'active' : ''}" onclick="window.__setSidebarProgressMode('block')">Disciplinas do bloco</button>
          </div>
          <p class="fs12 text-2">
            ${(S.sidebarProgressMode || 'cycle') === 'cycle'
              ? 'Calcula a porcentagem com base nos dias estudados do ciclo de estudos atual.'
              : 'Calcula a porcentagem com base nas disciplinas finalizadas e restantes do bloco ativo.'
            }
          </p>
        </div>
      </div>

      <!-- Tempo por disciplina -->
      <div class="card">
        <div class="card-header">Tempo por disciplina</div>
        <div class="card-body">
          <div class="form-row mb12">
            <div class="form-group">
              <label class="form-label">Teoria (minutos)</label>
              <input class="form-input" type="number" id="cfg-teoria" min="15" max="180" value="${S.cfgTeoria}" 
                onchange="window.__saveCfgTime()" style="width:100%;">
            </div>
            <div class="form-group">
              <label class="form-label">Questões (minutos)</label>
              <input class="form-input" type="number" id="cfg-questoes" min="15" max="180" value="${S.cfgQuestoes}" 
                onchange="window.__saveCfgTime()" style="width:100%;">
            </div>
          </div>
          <p class="fs12 text-2">Tempo máximo por sessão de teoria ou questões por disciplina.</p>
        </div>
      </div>

      <!-- Início do Dia de Estudo (Rollover) -->
      <div class="card">
        <div class="card-header"><span>⏰</span> Início do Dia de Estudo (Virada de Data)</div>
        <div class="card-body">
          <div class="form-row mb12" style="align-items: center;">
            <div class="form-group" style="margin-bottom:0; max-width: 340px; width:100%;">
              <label class="form-label" for="cfg-day-rollover">Horário de virada do dia</label>
              <select class="form-input" id="cfg-day-rollover" onchange="window.__setDayRolloverHour(parseInt(this.value, 10))" style="width:100%; font-weight:600; cursor:pointer;">
                <option value="0" ${rolloverHour === 0 ? "selected" : ""}>00:00 — Meia-noite (Padrão civil)</option>
                <option value="1" ${rolloverHour === 1 ? "selected" : ""}>01:00 da manhã</option>
                <option value="2" ${rolloverHour === 2 ? "selected" : ""}>02:00 da manhã</option>
                <option value="3" ${rolloverHour === 3 ? "selected" : ""}>03:00 da manhã</option>
                <option value="4" ${rolloverHour === 4 ? "selected" : ""}>04:00 da manhã (Padrão recomendado Papirei)</option>
                <option value="5" ${rolloverHour === 5 ? "selected" : ""}>05:00 da manhã</option>
                <option value="6" ${rolloverHour === 6 ? "selected" : ""}>06:00 da manhã</option>
                <option value="7" ${rolloverHour === 7 ? "selected" : ""}>07:00 da manhã</option>
                <option value="8" ${rolloverHour === 8 ? "selected" : ""}>08:00 da manhã</option>
              </select>
            </div>
          </div>
          <p class="fs12 text-2">
            Define a hora em que o Papirei considera que um novo dia de estudos começou. Com o padrão de <strong>04:00</strong>, qualquer estudo ou revisão realizado até as 03h59 da madrugada ainda contabiliza para o dia anterior, evitando que o Card Hero e as filas virem prematuramente no meio da noite.
          </p>
        </div>
      </div>

      <!-- Dados -->
      <div class="card">
        <div class="card-header">Dados</div>
        <div class="card-body">
          <div class="flex gap8 flex-wrap mb12">
            <button class="btn" onclick="window.__exportData()">⬇ Exportar JSON</button>
            <button class="btn" onclick="document.getElementById('import-file').click()">⬆ Importar JSON</button>
            <input type="file" id="import-file" accept=".json" style="display:none" onchange="window.__importData(this.files[0])">
          </div>
          <p class="fs12 text-2 mb16">Exporte seus dados para backup ou importe de outro dispositivo.</p>
        </div>
      </div>

      <!-- Backup Automático -->
      <div class="card">
        <div class="card-header"><span>📦</span> Backup automático</div>
        <div class="card-body" id="backup-settings-body">
          ${_buildBackupUI()}
        </div>
      </div>

      <!-- Zona de perigo -->
      <div class="card">
        <div class="card-header" style="color:var(--red-text);">⚠ Zona de perigo</div>
        <div class="card-body">
          <p class="fs12 text-2 mb12">Apaga todos os dados salvos e reinicia o Papirei do zero.</p>
          <button class="btn btn-danger" onclick="window.__resetAll()">Resetar todos os dados</button>
        </div>
      </div>
    </div>
    </div>
  `;

  // ── Settings handlers ──
  window.__setCfgMode = (mode) => {
    S.weekMode = mode;
    persist();
    renderConfig();
  };

  window.__setActiveBlock = (idx) => {
    S.activeBlock = idx;
    persist();
    renderConfig();
    renderSidebar();
  };

  window.__setSidebarProgressMode = (mode) => {
    S.sidebarProgressMode = mode;
    persist();
    renderConfig();
    renderSidebar();
    toast(
      mode === "cycle"
        ? "Barra lateral: exibindo progresso do Ciclo de Estudo"
        : "Barra lateral: exibindo progresso das Disciplinas do Bloco",
      "success"
    );
  };

  window.__saveCfgTime = () => {
    S.cfgTeoria = parseInt(document.getElementById("cfg-teoria")?.value) || 90;
    S.cfgQuestoes =
      parseInt(document.getElementById("cfg-questoes")?.value) || 90;
    persist();
  };

  window.__setDayRolloverHour = (hour) => {
    const h = isNaN(hour) ? 4 : Math.max(0, Math.min(23, hour));
    S.dayRolloverHour = h;
    if (!S.revisaoConfig) S.revisaoConfig = {};
    S.revisaoConfig.dayRolloverHour = h;
    persist();
    renderConfig();
    renderSidebar();
    window.dispatchEvent(
      new CustomEvent("papirei:rollover-changed", { detail: { hour: h } }),
    );
    toast(
      `Início do dia de estudo definido para às ${String(h).padStart(2, "0")}:00! ✨`,
      "success",
    );
  };

  // ── Cloud Sync handler ──
  window.__forceCloudSync = async () => {
    const u = getCurrentUser();
    if (!u) {
      toast('Você precisa estar logado para sincronizar com a nuvem.', 'error');
      return;
    }

    const btn = document.getElementById('btn-force-cloud-sync');
    const originalText = btn ? btn.innerHTML : '🔄 Forçar Sincronização Completa';
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = `<span class="auth-spinner" style="width:13px;height:13px;border-width:2px;display:inline-block;vertical-align:middle;margin-right:6px;"></span> Sincronizando com o Supabase...`;
    }

    try {
      const res = await forceFullCloudSync(u, S);
      if (res.success) {
        toast('✓ Sincronização completa com o banco de dados realizada com sucesso! ✨');
        const timeEl = document.getElementById('sync-last-timestamp');
        if (timeEl) {
          timeEl.textContent = `Última sincronização completa: ${formatSyncDate(res.timestamp)}`;
        }
        persist();
      } else {
        toast(`Erro na sincronização: ${res.error || 'Falha ao conectar com o Supabase'}`, 'error');
      }
    } catch (err) {
      console.error('[Config] Erro ao sincronizar:', err);
      toast(`Erro ao sincronizar: ${err.message}`, 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = originalText;
      }
    }
  };

  // ── Data handlers ──
  window.__exportData = () => {
    exportData();
    toast("Dados exportados com sucesso!");
  };

  window.__importData = async (file) => {
    if (!file) return;
    try {
      await importData(file);
      toast("Dados importados com sucesso!");
      renderSidebar();
      emitBlocksChanged();
      navigate("config");
    } catch (err) {
      toast(err.message, "error");
    }
  };

  window.__resetAll = async () => {
    const ok = await confirmDialog(
      "Resetar todos os dados?",
      "Todos os grupos, blocos, disciplinas, sessões e histórico de estudos serão apagados permanentemente. Esta ação não pode ser desfeita.",
    );
    if (!ok) return;
    const fresh = resetState();
    replaceState(fresh);
    renderSidebar();
    emitBlocksChanged();
    navigate("dashboard");
    toast("Todos os dados foram resetados.");
  };

  // ── Backup handlers ──
  window.__backupChooseFolder = async () => {
    const result = await chooseBackupFolder();
    if (result.success) {
      toast(`Backup conectado à pasta "${result.folderName}"! 📦`);
      _refreshBackupUI();
    } else if (result.reason === "cancelled") {
      // User cancelled, do nothing
    } else {
      toast("Não foi possível conectar a pasta de backup.", "error");
    }
  };

  window.__backupReconnect = async () => {
    const result = await reconnectBackupFolder();
    if (result.success) {
      toast(`Backup reconectado à pasta "${result.folderName}"! 📦`);
      _refreshBackupUI();
    } else {
      toast(
        "Não foi possível reconectar. Tente escolher a pasta novamente.",
        "error",
      );
    }
  };

  window.__backupDisconnect = async () => {
    const ok = await confirmDialog(
      "Desconectar backup automático?",
      "O backup automático em arquivo será desativado. Seus dados continuam salvos no navegador e no IndexedDB.",
    );
    if (!ok) return;
    await disconnectBackup();
    toast("Backup desconectado.");
    _refreshBackupUI();
  };

  window.__backupDownload = () => {
    downloadBackup();
    toast("Backup baixado com sucesso! 📦");
    _refreshBackupUI();
  };

  // ── Account & Cloud handlers ──
  window.__openAccountModal = () => showAccountModal();
  window.__openLogoutModal = () => showLogoutConfirmModal();
  window.__openAuthModal = (tab) => showAuthModal(tab);
  window.__manualSyncCloud = async (btn) => {
    const u = getCurrentUser();
    if (!u) return;
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = `<div class="auth-spinner" style="width: 12px; height: 12px; border-width: 2px; display:inline-block; vertical-align:middle; margin-right:4px;"></div> Salvando...`;
    }
    try {
      await syncStateToCloud(u, S);
      toast("Configurações salvas com sucesso! ☁️");
      if (btn) btn.innerHTML = `Salvo!`;
    } catch (e) {
      toast("Erro ao salvar configurações.", "error");
      if (btn) btn.innerHTML = `Salvar configurações`;
    } finally {
      setTimeout(() => {
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = `Salvar configurações`;
        }
      }, 2000);
    }
  };
}

function escHtml(str) {
  if (!str) return "";
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function _buildBackupUI() {
  const status = getBackupStatus();

  const rawTime = status.lastBackupTime || S.backupSettings?.lastBackupTime;
  let lastTime = "Nunca";
  if (rawTime) {
    const d = new Date(rawTime);
    if (!isNaN(d.getTime())) {
      lastTime = d.toLocaleString("pt-BR");
    }
  }

  if (status.hasFileSystemAPI) {
    // Chrome/Edge: Full File System Access API support
    if (status.isConnected) {
      return `
        <div class="backup-status backup-status-connected">
          <div class="backup-indicator connected"></div>
          <div style="flex:1">
            <div class="fs13 fw600" style="color:var(--green-text)">Conectado</div>
            <div class="fs11 text-3">Pasta: <strong>${status.folderName}</strong></div>
          </div>
        </div>
        <div class="backup-info">
          <div class="fs12 text-2">Último backup: <strong>${lastTime}</strong></div>
          ${status.hasPendingChanges ? '<div class="fs11" style="color:var(--amber-text)">Alterações pendentes (serão salvas em breve)</div>' : ""}
          <div class="fs11 text-3">Backups realizados nesta sessão: ${status.backupCount}</div>
        </div>
        <div class="flex gap8 flex-wrap mt8">
          <button class="btn btn-sm" onclick="window.__backupDownload()">⬇ Baixar backup agora</button>
          <button class="btn btn-sm btn-ghost" onclick="window.__backupDisconnect()" style="color:var(--red-text)">Desconectar</button>
        </div>
        <p class="fs11 text-3 mt8">🛡️ O backup é salvo automaticamente a cada alteração (com 30s de espera) e a cada 5 minutos. Seus dados também são salvos no IndexedDB como redundância.</p>
      `;
    } else if (status.hasSavedHandle) {
      return `
        <div class="backup-status backup-status-disconnected">
          <div class="backup-indicator disconnected"></div>
          <div style="flex:1">
            <div class="fs13 fw600" style="color:var(--amber-text)">Desconectado</div>
            <div class="fs11 text-3">Pasta anterior: <strong>${status.folderName}</strong> (precisa reconectar)</div>
          </div>
        </div>
        <div class="backup-info">
          <div class="fs12 text-2">Último backup: <strong>${lastTime}</strong></div>
        </div>
        <div class="flex gap8 flex-wrap mt8">
          <button class="btn btn-sm btn-primary" onclick="window.__backupReconnect()">🔄 Reconectar pasta</button>
          <button class="btn btn-sm" onclick="window.__backupChooseFolder()">📁 Escolher outra pasta</button>
          <button class="btn btn-sm" onclick="window.__backupDownload()">⬇ Baixar backup</button>
        </div>
        <p class="fs11 text-3 mt8">⚠️ A cada nova sessão do navegador, é necessário reconectar a pasta para que o backup automático funcione.</p>
      `;
    } else {
      return `
        <div class="backup-status backup-status-none">
          <div class="backup-indicator none"></div>
          <div style="flex:1">
            <div class="fs13 fw600">Nenhuma pasta configurada</div>
            <div class="fs11 text-3">Escolha uma pasta no seu computador para salvar backups automaticamente.</div>
          </div>
        </div>
        <div class="flex gap8 flex-wrap mt8">
          <button class="btn btn-sm btn-primary" onclick="window.__backupChooseFolder()">📁 Escolher pasta de backup</button>
          <button class="btn btn-sm" onclick="window.__backupDownload()">⬇ Baixar backup manual</button>
        </div>
        <p class="fs11 text-3 mt8">🛡️ Mesmo sem pasta configurada, seus dados são salvos automaticamente no IndexedDB como redundância interna.</p>
      `;
    }
  } else {
    // Firefox/Other: No File System Access API
    return `
      <div class="backup-status backup-status-fallback">
        <div class="backup-indicator fallback"></div>
        <div style="flex:1">
          <div class="fs13 fw600">Modo de compatibilidade</div>
          <div class="fs11 text-3">Seu navegador não suporta escrita direta em pastas. Use o botão abaixo para baixar backups.</div>
        </div>
      </div>
      <div class="backup-info">
        <div class="fs12 text-2">Último backup: <strong>${lastTime}</strong></div>
      </div>
      <div class="flex gap8 flex-wrap mt8">
        <button class="btn btn-sm btn-primary" onclick="window.__backupDownload()">📦 Baixar backup agora</button>
      </div>
      <p class="fs11 text-3 mt8">🛡️ Seus dados são salvos automaticamente no IndexedDB como redundância. Para backup em arquivo, use o Chrome ou Edge que suportam escrita automática em pastas.</p>
    `;
  }
}

function _refreshBackupUI() {
  const body = document.getElementById("backup-settings-body");
  if (body) body.innerHTML = _buildBackupUI();
}
