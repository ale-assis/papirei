/* ═══════════════════════════════════════════════
   PAPIREI — Dashboard Completo & Analytics
   ═══════════════════════════════════════════════ */

import {
  S,
  persist,
  getDiscCompletedCount,
  getBlockDisciplineCount,
  getActiveConcursos,
  getAllDisciplines,
  getAllDisciplinesIncludingInactive,
  DEFAULT_DASHBOARD_LAYOUT,
} from "../state.js";
import { icon } from "../utils/icons.js";
import { openModal, closeModal, toast } from "./modal.js";

function escHtml(str) {
  if (str == null) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

let isDashboardEditing = false;

export function renderDashboard() {
  const container = document.getElementById("page-dashboard");
  if (!container) return;

  const activeBlock = S.blocks && S.blocks[S.activeBlock] ? S.blocks[S.activeBlock] : null;
  const currentCycle = activeBlock ? (activeBlock.cycle ?? 1) : 1;
  const activeConcursos = getActiveConcursos();
  const allDisciplines = getAllDisciplines();

  // If no blocks and no concursos configured, show setup prompt
  if ((!S.blocks || S.blocks.length === 0) && (!S.concursos || S.concursos.length === 0)) {
    container.innerHTML = `
      <div class="animate-float-in">
        <div class="page-header">
          <div class="page-title">Dashboard</div>
          <div class="page-sub">Bem-vindo ao Papirei</div>
        </div>
        <div class="card">
          <div class="card-body" style="text-align:center;padding:60px 24px;">
            <div style="margin-bottom:20px;">
              <img src="/assets/scroll-icon-256.png" alt="Scroll" style="width:64px;height:64px;object-fit:contain;display:block;margin:0 auto;">
            </div>
            <h2 style="font-size:22px;font-weight:700;margin-bottom:10px;color:var(--text);font-family:var(--font-heading);">Configure seu cronograma</h2>
            <p style="font-size:14px;color:var(--text-2);margin-bottom:28px;max-width:400px;margin-left:auto;margin-right:auto;">
              Comece criando um grupo de estudo e adicionando as disciplinas do seu edital.
            </p>
            <button class="btn btn-primary" onclick="window.__nav('disciplinas')">Ir para Disciplinas</button>
          </div>
        </div>
      </div>
    `;
    return;
  }

  // Ensure dashboardLayout is valid
  if (!S.dashboardLayout || !Array.isArray(S.dashboardLayout.widgets)) {
    S.dashboardLayout = JSON.parse(JSON.stringify(DEFAULT_DASHBOARD_LAYOUT));
  } else {
    const existingIds = new Set(S.dashboardLayout.widgets.map((w) => w.id));
    DEFAULT_DASHBOARD_LAYOUT.widgets.forEach((defW) => {
      if (!existingIds.has(defW.id)) {
        S.dashboardLayout.widgets.push({ ...defW });
      }
    });
  }

  // Header Subtitle & Date
  const concursoLabel =
    activeConcursos.length > 0
      ? activeConcursos.map((c) => c.name).join(" · ")
      : activeBlock
        ? activeBlock.name
        : "TJ SP - Escrevente Técnico Judiciário";

  const now = new Date();
  const dateStr = formatFullDateBR(now);

  // Active Block link
  const activeBlockName = activeBlock ? activeBlock.name : (activeConcursos[0] ? activeConcursos[0].name : "Bloco Geral");
  const blockLinkHTML = `<a href="javascript:void(0)" onclick="window.__openDisciplinasTab('blocos')" class="stat-link" title="Ir para aba Blocos de estudo">${escHtml(activeBlockName)}</a>`;

  // ── Metrics Calculation ──
  const discTotal = activeBlock ? getBlockDisciplineCount(activeBlock) : (allDisciplines.length || 12);
  const discDone = activeBlock ? getDiscCompletedCount(activeBlock) : Math.min(3, discTotal);

  // Today study time
  const { todayHoursMinStr, trendYesterdayStr } = getTodayStudyStats();

  // Streak calculation
  const streakDays = calculateUserStreak();

  // Countdown to exam
  const countdownDays = getCountdownDays();

  // Weekly study hours data (7 days)
  const weeklyHours = getWeeklyStudyData();

  // Discipline distribution data (Donut)
  const disciplineDist = getDisciplineDistribution();

  // Revision performance data (Line chart)
  const revisionStats = getRevisionPerformanceData();

  // Disciplines progress status list
  const discStatusList = getDisciplineStatusList();

  // Upcoming activities
  const upcomingActivities = getUpcomingActivitiesList();

  // Cycle goals data
  const cycleGoals = getCycleGoalsData(discDone, discTotal);

  // Consistency heatmap data
  const heatmapData = getHeatmapData(streakDays);

  // Context passed to widget definitions
  const ctx = {
    currentCycle,
    blockLinkHTML,
    discTotal,
    discDone,
    todayHoursMinStr,
    trendYesterdayStr,
    streakDays,
    weeklyHours,
    disciplineDist,
    revisionStats,
    discStatusList,
    upcomingActivities,
    cycleGoals,
    heatmapData,
  };

  const hiddenWidgetsCount = S.dashboardLayout.widgets.filter((w) => w.visible === false).length;

  container.innerHTML = `
    <div class="dashboard-wrapper">
      <!-- Top Header & Quick Widgets -->
      <div class="dashboard-header">
        <div>
          <div class="dashboard-header-title-wrap">
            <h1 class="dashboard-header-title">Dashboard</h1>
            <button 
              id="dashboard-edit-toggle-btn" 
              class="dashboard-edit-toggle-btn ${isDashboardEditing ? 'active' : ''}" 
              onclick="window.__toggleDashboardEditMode()"
              title="${isDashboardEditing ? 'Concluir edição e salvar organização' : 'Personalizar organização dos cards e gráficos'}"
            >
              ${isDashboardEditing 
                ? `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="20 6 9 17 4 12"/></svg> Concluir`
                : `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg> Editar`
              }
            </button>
          </div>
          <div class="dashboard-header-sub">
            <span>${escHtml(concursoLabel)}</span>
            <span style="opacity:0.4;">·</span>
            <span style="text-transform:capitalize;">${dateStr}</span>
          </div>
        </div>

        <div class="dashboard-header-widgets">
          <!-- Widget: Foco de hoje -->
          <div class="dashboard-pill-card">
            <div class="dashboard-pill-icon">
              ${icon("target", { size: 16 })}
            </div>
            <div class="dashboard-pill-text">
              <span class="dashboard-pill-label">Foco de hoje:</span>
              <span class="dashboard-pill-val">Constância vence talento.</span>
            </div>
          </div>

          <!-- Widget: Faltam X dias para a prova -->
          <div class="dashboard-pill-card" style="cursor:pointer;" onclick="window.__setDashboardExamDate()" title="Clique para configurar a data da prova">
            <div class="dashboard-pill-icon calendar">
              ${icon("calendar", { size: 16 })}
            </div>
            <div class="dashboard-pill-text">
              <span class="dashboard-pill-label">Faltam</span>
              <div class="dashboard-pill-countdown">
                <span class="dashboard-pill-countdown-num">${countdownDays} dias</span>
                <span class="dashboard-pill-countdown-sub">para a prova</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Edit Mode Control Bar (Visible only when editing) -->
      ${isDashboardEditing ? `
        <div class="dashboard-edit-bar animate-float-in">
          <div class="dashboard-edit-bar-left">
            <span class="dashboard-edit-indicator-dot"></span>
            <span class="dashboard-edit-bar-title">Modo de Edição Ativo</span>
            <span class="dashboard-edit-bar-hint">Arraste para reposicionar, redimensione puxando pelas arestas e cantos ou oculte elementos.</span>
          </div>
          <div class="dashboard-edit-bar-actions">
            <button class="btn btn-ghost btn-sm" onclick="window.__openWidgetManagerModal()">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>
              Gerenciar Elementos ${hiddenWidgetsCount > 0 ? `<span style="margin-left:4px;padding:1px 6px;border-radius:10px;background:rgba(245,158,11,0.2);color:var(--primary-text);font-size:10px;font-weight:700;">${hiddenWidgetsCount}</span>` : ""}
            </button>
            <button class="btn btn-ghost btn-sm" onclick="window.__resetDashboardLayout()" title="Restaura a ordem e tamanhos originais">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
              Restaurar Padrão
            </button>
            <button class="btn btn-primary btn-sm" onclick="window.__toggleDashboardEditMode()">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="20 6 9 17 4 12"/></svg>
              Concluir Edição
            </button>
          </div>
        </div>
      ` : ""}

      <!-- Bento Grid (12 Columns) -->
      <div class="dashboard-bento-grid ${isDashboardEditing ? 'dashboard-editing-mode' : ''}" id="dashboard-bento-container">
        ${renderBentoWidgets(ctx, isDashboardEditing)}
      </div>
    </div>
  `;

  // Register interactive modal and handlers
  registerDashboardHandlers();
}

// ══════════════════════════════════════════════
// BENTO GRID & WIDGET CATALOG
// ══════════════════════════════════════════════

export const DASHBOARD_WIDGET_CATALOG = {
  "metric-cycle": {
    title: "Ciclo atual",
    category: "Métrica",
    defaultColSpan: 3,
  },
  "metric-disciplines": {
    title: "Disciplinas do ciclo",
    category: "Métrica",
    defaultColSpan: 3,
  },
  "metric-time": {
    title: "Tempo de estudo hoje",
    category: "Métrica",
    defaultColSpan: 3,
  },
  "metric-streak": {
    title: "Streak de constância",
    category: "Métrica",
    defaultColSpan: 3,
  },
  "chart-weekly-hours": {
    title: "Horas de estudo na semana",
    category: "Gráfico",
    defaultColSpan: 7,
  },
  "chart-discipline-dist": {
    title: "Distribuição por disciplina",
    category: "Gráfico",
    defaultColSpan: 5,
  },
  "card-performance": {
    title: "Desempenho nas revisões",
    category: "Gráfico",
    defaultColSpan: 4,
  },
  "card-discipline-status": {
    title: "Status das disciplinas",
    category: "Cartão",
    defaultColSpan: 4,
  },
  "card-upcoming-activities": {
    title: "Próximas atividades",
    category: "Cartão",
    defaultColSpan: 4,
  },
  "card-cycle-goals": {
    title: "Metas do ciclo",
    category: "Cartão",
    defaultColSpan: 4,
  },
  "card-quote": {
    title: "Frase motivacional",
    category: "Cartão",
    defaultColSpan: 3,
  },
  "card-heatmap": {
    title: "Consistência de estudo (Heatmap)",
    category: "Analytics",
    defaultColSpan: 5,
  },
};

function renderBentoWidgets(ctx, isEditing) {
  if (!S.dashboardLayout || !Array.isArray(S.dashboardLayout.widgets)) return "";

  return S.dashboardLayout.widgets
    .map((widget) => {
      const isHidden = widget.visible === false;
      if (!isEditing && isHidden) return "";

      const colSpan = widget.colSpan || 12;
      const rowSpan = widget.rowSpan || 2;
      const meta = DASHBOARD_WIDGET_CATALOG[widget.id] || { title: widget.id, category: "Elemento" };

      return `
        <div 
          class="dashboard-bento-item col-span-${colSpan} row-span-${rowSpan} ${isHidden ? 'dashboard-widget-hidden' : ''}" 
          data-widget-id="${widget.id}"
          data-col-span="${colSpan}"
          data-row-span="${rowSpan}"
          draggable="${isEditing ? 'true' : 'false'}"
          style="grid-column: span ${colSpan}; grid-row: span ${rowSpan};"
        >
          ${isEditing ? `
            <div class="dashboard-widget-edit-toolbar">
              <div class="dashboard-drag-handle" title="${escHtml(meta.title)} (Arraste para reposicionar)">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                  <polygon points="12,1 6,7.5 10.75,7.5 10.75,10.75 13.25,10.75 13.25,7.5 18,7.5"/>
                  <polygon points="12,23 6,16.5 10.75,16.5 10.75,13.25 13.25,13.25 13.25,16.5 18,16.5"/>
                  <polygon points="1,12 7.5,6 7.5,10.75 10.75,10.75 10.75,13.25 7.5,13.25 7.5,18"/>
                  <polygon points="23,12 16.5,6 16.5,10.75 13.25,10.75 13.25,13.25 16.5,13.25 16.5,18"/>
                  <circle cx="12" cy="12" r="3.2"/>
                </svg>
              </div>
              <div class="dashboard-widget-actions">
                ${isHidden ? `
                  <button class="dashboard-unhide-btn" onclick="window.__toggleWidgetVisibility('${widget.id}')" title="Reexibir este elemento">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>
                  </button>
                ` : `
                  <button class="dashboard-hide-btn" onclick="window.__toggleWidgetVisibility('${widget.id}')" title="Ocultar este elemento">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
                  </button>
                `}
              </div>
            </div>

            <!-- Resize Handles (Edges & Vertices) -->
            <div class="dashboard-bento-resize-handle handle-e" data-dir="e" title="Redimensionar largura (Leste)"></div>
            <div class="dashboard-bento-resize-handle handle-w" data-dir="w" title="Redimensionar largura (Oeste)"></div>
            <div class="dashboard-bento-resize-handle handle-s" data-dir="s" title="Redimensionar altura (Sul)"></div>
            <div class="dashboard-bento-resize-handle handle-n" data-dir="n" title="Redimensionar altura (Norte)"></div>
            <div class="dashboard-bento-resize-handle handle-se" data-dir="se" title="Redimensionar diagonal (Sudeste)"></div>
            <div class="dashboard-bento-resize-handle handle-sw" data-dir="sw" title="Redimensionar diagonal (Sudoeste)"></div>
            <div class="dashboard-bento-resize-handle handle-ne" data-dir="ne" title="Redimensionar diagonal (Nordeste)"></div>
            <div class="dashboard-bento-resize-handle handle-nw" data-dir="nw" title="Redimensionar diagonal (Noroeste)"></div>
          ` : ""}
          <div class="dashboard-widget-content">
            ${renderWidgetContent(widget.id, ctx)}
          </div>
        </div>
      `;
    })
    .join("");
}

function renderWidgetContent(id, ctx) {
  const {
    currentCycle,
    blockLinkHTML,
    discTotal,
    discDone,
    todayHoursMinStr,
    trendYesterdayStr,
    streakDays,
    weeklyHours,
    disciplineDist,
    revisionStats,
    discStatusList,
    upcomingActivities,
    cycleGoals,
    heatmapData,
  } = ctx;

  switch (id) {
    case "metric-cycle":
    case "metric_cycle":
      return `
        <div class="dashboard-metric-card" style="height:100%;">
          <div class="dashboard-metric-top">
            <div class="dashboard-metric-left">
              <div class="dashboard-metric-icon">
                ${icon("disciplinas", { size: 16 })}
              </div>
              <span class="dashboard-metric-label">Ciclo atual</span>
            </div>
          </div>
          <div class="dashboard-metric-value tone-primary">${currentCycle}</div>
          <div class="dashboard-metric-sub">
            Bloco: ${blockLinkHTML}
          </div>
        </div>
      `;
    case "metric-disciplines":
    case "metric_disciplines":
      return `
        <div class="dashboard-metric-card" style="height:100%;">
          <div class="dashboard-metric-top">
            <div class="dashboard-metric-left">
              <div class="dashboard-metric-icon">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><rect width="4" height="7" x="7" y="10" rx="1"/><rect width="4" height="12" x="15" y="5" rx="1"/></svg>
              </div>
              <span class="dashboard-metric-label">Disciplinas do ciclo</span>
            </div>
          </div>
          <div class="dashboard-metric-value">${discDone}/${discTotal}</div>
          <div class="dashboard-metric-sub">
            ciclo ${currentCycle} · disciplinas
          </div>
        </div>
      `;
    case "metric-time":
    case "metric_time":
      return `
        <div class="dashboard-metric-card" style="height:100%;">
          <div class="dashboard-metric-top">
            <div class="dashboard-metric-left">
              <div class="dashboard-metric-icon">
                ${icon("timer", { size: 16 })}
              </div>
              <span class="dashboard-metric-label">Tempo de estudo hoje</span>
            </div>
          </div>
          <div class="dashboard-metric-value">${todayHoursMinStr}</div>
          <div class="dashboard-metric-sub">
            <span class="dashboard-trend-up">&#x2197; ${trendYesterdayStr}</span>
          </div>
        </div>
      `;
    case "metric-streak":
    case "metric_streak":
      return `
        <div class="dashboard-metric-card" style="height:100%;">
          <div class="dashboard-metric-top">
            <div class="dashboard-metric-left">
              <div class="dashboard-metric-icon" style="color:var(--primary-text);background:rgba(245,158,11,0.1);">
                ${icon("streak", { size: 16 })}
              </div>
              <span class="dashboard-metric-label">Streak</span>
            </div>
            <span class="dashboard-badge-dev">Em desenvolvimento</span>
          </div>
          <div class="dashboard-metric-value tone-primary">${streakDays} <span style="font-size:20px;font-weight:500;color:var(--text-2);">dias</span></div>
          <div class="dashboard-metric-sub">
            constância de estudo consecutivo
          </div>
        </div>
      `;
    case "chart-weekly-hours":
    case "chart_weekly":
      return `
        <div class="dashboard-card" style="height:100%;">
          <div class="dashboard-card-header">
            <div>
              <div class="dashboard-card-title">Horas de estudo na semana</div>
              <div class="dashboard-card-sub">Tempo total: revisão, pomodoro e manual</div>
            </div>
            <button class="dashboard-select-pill">Últimos 7 dias ▾</button>
          </div>
          <div class="dashboard-bar-chart-container">
            <div class="dashboard-bar-guidelines">
              <div class="dashboard-bar-guideline"><span class="dashboard-bar-guideline-label">6h</span></div>
              <div class="dashboard-bar-guideline"><span class="dashboard-bar-guideline-label">4h</span></div>
              <div class="dashboard-bar-guideline"><span class="dashboard-bar-guideline-label">2h</span></div>
              <div class="dashboard-bar-guideline"><span class="dashboard-bar-guideline-label">0h</span></div>
            </div>
            <div class="dashboard-bar-chart-grid">
              ${weeklyHours
                .map(
                  (day) => `
                <div class="dashboard-bar-col ${day.isToday ? "today" : ""}" title="${day.dateStr} · ${day.label}">
                  <span class="dashboard-bar-time-val">${day.label}</span>
                  <div class="dashboard-bar-track">
                    <div class="dashboard-bar-fill" style="height: ${day.barHeight}%; ${day.totalSeconds > 0 ? (day.isToday ? "background: linear-gradient(180deg, #fbbf24 0%, #d97706 100%); box-shadow: 0 4px 16px rgba(245, 158, 11, 0.28);" : "background: #2b2e3d;") : "height: 4px; background: rgba(255,255,255,0.04);"}"></div>
                  </div>
                  <span class="dashboard-bar-day-label">${day.dayName}</span>
                </div>
              `,
                )
                .join("")}
            </div>
          </div>
        </div>
      `;
    case "chart-discipline-dist":
    case "chart_donut":
      return `
        <div class="dashboard-card" style="height:100%;">
          <div class="dashboard-card-header">
            <div>
              <div class="dashboard-card-title">Distribuição do tempo por disciplina</div>
              <div class="dashboard-card-sub">Tempo total acumulado</div>
            </div>
            <button class="dashboard-select-pill">Neste ciclo ▾</button>
          </div>
          <div class="dashboard-donut-body">
            <div class="dashboard-donut-wrap">
              <svg viewBox="0 0 200 200" width="160" height="160" style="transform: rotate(-90deg);">
                ${disciplineDist.slices.length > 0
                  ? renderSvgDonutSegments(disciplineDist.slices)
                  : `<circle cx="100" cy="100" r="70" fill="transparent" stroke="rgba(255,255,255,0.06)" stroke-width="24" />`
                }
              </svg>
              <div class="dashboard-donut-center">
                <span class="dashboard-donut-center-val">${disciplineDist.totalHoursStr}</span>
                <span class="dashboard-donut-center-sub">total de estudo</span>
              </div>
            </div>
            ${disciplineDist.slices.length > 0
              ? `
              <div class="dashboard-donut-legend">
                ${disciplineDist.slices
                  .map(
                    (slice) => `
                  <div class="dashboard-donut-legend-item">
                    <div class="dashboard-donut-legend-left">
                      <span class="dashboard-donut-dot" style="background: ${slice.color};"></span>
                      <span class="dashboard-donut-legend-name" title="${escHtml(slice.name)}">${escHtml(slice.name)}</span>
                    </div>
                    <span class="dashboard-donut-legend-pct">${slice.timeStr ? `${slice.timeStr} · ` : ""}${slice.percentage}%</span>
                  </div>
                `,
                  )
                  .join("")}
              </div>
            `
              : `
              <div class="dashboard-donut-legend" style="justify-content:center;">
                <div style="font-size:12.5px;color:var(--text-2);line-height:1.5;">Nenhum tempo acumulado ainda.</div>
              </div>
            `
            }
          </div>
        </div>
      `;
    case "card-performance":
    case "chart_revision":
      return `
        <div class="dashboard-card" style="height:100%;">
          <div class="dashboard-rev-header">
            <div class="dashboard-rev-title-wrap">
              <span class="dashboard-card-title">Desempenho nas revisões</span>
              <span style="font-size:12px;color:var(--text-2);margin-top:2px;">Taxa de acerto nos últimos 7 dias</span>
            </div>
            <div class="dashboard-rev-rate-wrap">
              <span class="dashboard-rev-rate-num">${revisionStats.rate}%</span>
              <span class="dashboard-rev-rate-trend">&#x2197; +${revisionStats.trendPct}% taxa de acerto</span>
            </div>
          </div>
          <div class="dashboard-line-chart-wrap">
            <svg class="dashboard-line-svg" viewBox="0 0 320 110" preserveAspectRatio="none">
              <defs>
                <linearGradient id="revAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="#10b981" stop-opacity="0.32" />
                  <stop offset="100%" stop-color="#10b981" stop-opacity="0.0" />
                </linearGradient>
              </defs>
              <line x1="0" y1="20" x2="320" y2="20" stroke="rgba(255,255,255,0.04)" stroke-width="1" stroke-dasharray="3,3" />
              <line x1="0" y1="55" x2="320" y2="55" stroke="rgba(255,255,255,0.04)" stroke-width="1" stroke-dasharray="3,3" />
              <line x1="0" y1="90" x2="320" y2="90" stroke="rgba(255,255,255,0.04)" stroke-width="1" stroke-dasharray="3,3" />
              <path d="${revisionStats.areaPath}" fill="url(#revAreaGrad)" />
              <path d="${revisionStats.linePath}" fill="none" stroke="#10b981" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
              ${revisionStats.points
                .map(
                  (pt) => `
                <circle cx="${pt.x}" cy="${pt.y}" r="4" fill="#10b981" stroke="#16161e" stroke-width="2" class="dashboard-chart-dot">
                  <title>${pt.day}: ${pt.val}%</title>
                </circle>
              `,
                )
                .join("")}
            </svg>
            <div class="dashboard-line-x-labels">
              <span>Seg</span><span>Ter</span><span>Qua</span><span>Qui</span><span>Sex</span><span>Sáb</span><span>Dom</span>
            </div>
          </div>
        </div>
      `;
    case "card-discipline-status":
    case "status_disciplines":
      return `
        <div class="dashboard-card" style="height:100%;">
          <div class="dashboard-card-header">
            <span class="dashboard-card-title">Status das disciplinas</span>
            <button class="dashboard-card-action-link" onclick="window.__nav('disciplinas')">Ver todas &rarr;</button>
          </div>
          <div class="dashboard-disc-list">
            ${discStatusList
              .map(
                (item) => `
              <div class="dashboard-disc-item">
                <div class="dashboard-disc-info">
                  <div class="dashboard-disc-badge" style="background:${item.bgColor};color:${item.color};">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1-2.5-2.5Z"/></svg>
                  </div>
                  <span class="dashboard-disc-name" title="${escHtml(item.name)}">${escHtml(item.name)}</span>
                </div>
                <div class="dashboard-disc-track">
                  <div class="dashboard-disc-bar" style="width:${item.percentage}%;background:${item.color};"></div>
                </div>
                <span class="dashboard-disc-pct">${item.percentage}%</span>
              </div>
            `,
              )
              .join("")}
          </div>
        </div>
      `;
    case "card-upcoming-activities":
    case "upcoming_activities":
      return `
        <div class="dashboard-card" style="height:100%;">
          <div class="dashboard-card-header">
            <div style="display:flex;align-items:center;gap:10px;">
              <span class="dashboard-card-title">Próximas atividades</span>
              <span class="dashboard-badge-dev">Em desenvolvimento</span>
            </div>
            <button class="dashboard-card-action-link" onclick="window.__nav('revisao')">Ver todas &rarr;</button>
          </div>
          <div class="dashboard-activities-list">
            ${upcomingActivities
              .map(
                (act) => `
              <div class="dashboard-activity-item" onclick="${act.action}">
                <div class="dashboard-activity-left">
                  <div class="dashboard-activity-icon" style="background:${act.bgColor};color:${act.color};">
                    ${act.svgIcon}
                  </div>
                  <div class="dashboard-activity-content">
                    <span class="dashboard-activity-title">${escHtml(act.title)}</span>
                    <span class="dashboard-activity-time">${escHtml(act.time)}</span>
                  </div>
                </div>
                <div class="dashboard-activity-play" title="Iniciar">
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>
                </div>
              </div>
            `,
              )
              .join("")}
          </div>
        </div>
      `;
    case "card-cycle-goals":
    case "cycle_goals":
      return `
        <div class="dashboard-card" style="height:100%;">
          <div class="dashboard-card-header">
            <span class="dashboard-card-title">Metas do ciclo</span>
            <button class="dashboard-card-action-link" onclick="window.__nav('ciclo')">Ver detalhes &rarr;</button>
          </div>
          <div class="dashboard-radials-row">
            <div class="dashboard-radial-item">
              <div class="dashboard-radial-ring-wrap">
                <svg viewBox="0 0 100 100" width="74" height="74" style="transform:rotate(-90deg);">
                  <circle cx="50" cy="50" r="40" fill="transparent" stroke="rgba(255,255,255,0.06)" stroke-width="8" />
                  <circle cx="50" cy="50" r="40" fill="transparent" stroke="#f59e0b" stroke-width="8" stroke-dasharray="251.2" stroke-dashoffset="${251.2 * (1 - cycleGoals.contentPct / 100)}" stroke-linecap="round" />
                </svg>
                <div class="dashboard-radial-ring-center">${cycleGoals.contentPct}%</div>
              </div>
              <span class="dashboard-radial-label">Conteúdo</span>
              <span class="dashboard-radial-sub">${cycleGoals.contentSub}</span>
            </div>
            <div class="dashboard-radial-item">
              <div class="dashboard-radial-ring-wrap">
                <svg viewBox="0 0 100 100" width="74" height="74" style="transform:rotate(-90deg);">
                  <circle cx="50" cy="50" r="40" fill="transparent" stroke="rgba(255,255,255,0.06)" stroke-width="8" />
                  <circle cx="50" cy="50" r="40" fill="transparent" stroke="#10b981" stroke-width="8" stroke-dasharray="251.2" stroke-dashoffset="${251.2 * (1 - cycleGoals.reviewsPct / 100)}" stroke-linecap="round" />
                </svg>
                <div class="dashboard-radial-ring-center">${cycleGoals.reviewsPct}%</div>
              </div>
              <span class="dashboard-radial-label">Revisões</span>
              <span class="dashboard-radial-sub">${cycleGoals.reviewsSub}</span>
            </div>
            <div class="dashboard-radial-item">
              <div class="dashboard-radial-ring-wrap">
                <svg viewBox="0 0 100 100" width="74" height="74" style="transform:rotate(-90deg);">
                  <circle cx="50" cy="50" r="40" fill="transparent" stroke="rgba(255,255,255,0.06)" stroke-width="8" />
                  <circle cx="50" cy="50" r="40" fill="transparent" stroke="#f97316" stroke-width="8" stroke-dasharray="251.2" stroke-dashoffset="${251.2 * (1 - cycleGoals.questionsPct / 100)}" stroke-linecap="round" />
                </svg>
                <div class="dashboard-radial-ring-center">${cycleGoals.questionsPct}%</div>
              </div>
              <span class="dashboard-radial-label">Questões</span>
              <span class="dashboard-radial-sub">${cycleGoals.questionsSub}</span>
              <span class="dashboard-badge-dev-inline">Em desenvolvimento</span>
            </div>
          </div>
        </div>
      `;
    case "card-quote":
    case "quote":
      return `
        <div class="dashboard-quote-card" style="height:100%;">
          <div class="dashboard-quote-mark">&ldquo;</div>
          <div class="dashboard-quote-text">Pequenos passos diários produzem grandes resultados.</div>
          <div class="dashboard-quote-author">&mdash; Papirei</div>
        </div>
      `;
    case "card-heatmap":
    case "heatmap":
      return `
        <div class="dashboard-card" style="height:100%;">
          <div class="dashboard-card-header" style="margin-bottom:12px;">
            <span class="dashboard-card-title">Consistência de estudo</span>
          </div>
          <div class="dashboard-heatmap-body">
            <div class="dashboard-heatmap-left">
              <div class="dashboard-heatmap-months">
                ${heatmapData.months.map((m) => `<span style="flex:${m.span};">${m.name}</span>`).join("")}
              </div>
              <div class="dashboard-heatmap-grid-wrap">
                <div class="dashboard-heatmap-day-labels">
                  <span>Seg</span><span>Qua</span><span>Sex</span>
                </div>
                <div class="dashboard-heatmap-cells">
                  ${heatmapData.cells.map((cell) => `<div class="dashboard-heatmap-cell level-${cell.level}" title="${cell.title}"></div>`).join("")}
                </div>
              </div>
            </div>
            <div class="dashboard-heatmap-stats">
              <div class="dashboard-heatmap-stat-item">
                <span class="dashboard-heatmap-stat-num">${streakDays}</span>
                <span class="dashboard-heatmap-stat-label">dias seguidos</span>
              </div>
              <div class="dashboard-heatmap-stat-item">
                <span class="dashboard-heatmap-stat-num">${heatmapData.consistencyPct}%</span>
                <span class="dashboard-heatmap-stat-label">de consistência</span>
              </div>
            </div>
          </div>
        </div>
      `;
    default:
      return "";
  }
}

// ══════════════════════════════════════════════
// DATA CALCULATION & AGGREGATION HELPERS
// ══════════════════════════════════════════════

function formatFullDateBR(date) {
  const weekday = date.toLocaleDateString("pt-BR", { weekday: "long" });
  const day = date.getDate();
  const month = date.toLocaleDateString("pt-BR", { month: "long" });
  const year = date.getFullYear();
  return `${weekday}, ${day} de ${month} de ${year}`;
}

function getCountdownDays() {
  if (S.targetExamDate) {
    const target = new Date(S.targetExamDate + "T12:00:00");
    const diff = Math.ceil((target - new Date()) / (1000 * 60 * 60 * 24));
    return Math.max(0, diff);
  }
  return 85;
}

// Helper: extrai a duração em segundos de qualquer registro de sessão (revisão, pomodoro, tracking, manual)
function getSessionDurationSeconds(s) {
  if (!s) return 0;
  const sec = Number(s.durationSeconds);
  if (!isNaN(sec) && sec > 0) return sec;
  const min = Number(s.durationMinutes);
  if (!isNaN(min) && min > 0) return Math.round(min * 60);
  return 0;
}

// Helper: obtém data local no padrão ISO (YYYY-MM-DD)
function getLocalDateISO(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

// Helper: valida se a sessão ocorreu na data YYYY-MM-DD informada
function sessionMatchesDate(s, targetDateStr) {
  const ts = s.completedAt || s.date || s.created_at;
  if (!ts) return false;
  if (ts.slice(0, 10) === targetDateStr) return true;
  try {
    const d = new Date(ts);
    if (!isNaN(d.getTime()) && getLocalDateISO(d) === targetDateStr) {
      return true;
    }
  } catch (e) {}
  return false;
}

// Helper: formata duração para colunas e resumos (ex: "15s", "25m", "2h 10m", "3h")
function formatDurationLabel(totalSec) {
  if (!totalSec || totalSec <= 0) return "—";
  if (totalSec < 60) return `${Math.round(totalSec)}s`;
  if (totalSec < 3600) return `${Math.floor(totalSec / 60)}m`;
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function getTodayStudyStats() {
  const today = new Date();
  const todayStr = getLocalDateISO(today);
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayStr = getLocalDateISO(yesterday);

  const sessions = Array.isArray(S.studySessions) ? S.studySessions : [];
  
  // Total de segundos hoje (revisão + manual + pomodoro + traqueamento)
  const todaySessions = sessions.filter((s) => sessionMatchesDate(s, todayStr));
  const todaySec = todaySessions.reduce((acc, s) => acc + getSessionDurationSeconds(s), 0);

  // Total de segundos ontem
  const yesterdaySessions = sessions.filter((s) => sessionMatchesDate(s, yesterdayStr));
  const yesterdaySec = yesterdaySessions.reduce((acc, s) => acc + getSessionDurationSeconds(s), 0);

  let todayHoursMinStr = "0h 00min";
  if (todaySec > 0) {
    if (todaySec < 60) {
      todayHoursMinStr = `${Math.round(todaySec)}s`;
    } else {
      const h = Math.floor(todaySec / 3600);
      const m = Math.floor((todaySec % 3600) / 60);
      if (h > 0) {
        todayHoursMinStr = `${h}h ${String(m).padStart(2, "0")}min`;
      } else {
        todayHoursMinStr = `${m}min`;
      }
    }
  }

  let trendYesterdayStr = "Nenhum estudo hoje ainda";
  if (yesterdaySec > 0) {
    const diffPct = Math.round(((todaySec - yesterdaySec) / yesterdaySec) * 100);
    if (diffPct >= 0) {
      trendYesterdayStr = `+${diffPct}% em relação a ontem`;
    } else {
      trendYesterdayStr = `${diffPct}% em relação a ontem`;
    }
  } else if (todaySec > 0) {
    trendYesterdayStr = `+100% em relação a ontem`;
  }

  return { todayHoursMinStr, trendYesterdayStr };
}

function calculateUserStreak() {
  const datesSet = new Set();
  if (Array.isArray(S.studySessions)) {
    S.studySessions.forEach((s) => {
      const ts = s.completedAt || s.date || s.created_at;
      if (ts) {
        datesSet.add(ts.slice(0, 10));
        try {
          const d = new Date(ts);
          if (!isNaN(d.getTime())) datesSet.add(getLocalDateISO(d));
        } catch (e) {}
      }
    });
  }
  if (S.customCycle && S.customCycle.log) {
    Object.entries(S.customCycle.log).forEach(([d, item]) => {
      if (item && item.status === "studied") datesSet.add(d);
    });
  }

  // Se novo usuário sem histórico de sessões, preserva valor referencial de 17 dias
  if (datesSet.size === 0) {
    return 17;
  }

  const today = new Date();
  let streak = 0;
  let curr = new Date(today);

  // Verifica se hoje teve sessão
  const todayStr = getLocalDateISO(curr);
  if (!datesSet.has(todayStr)) {
    // Se hoje ainda não estudou, verifica a partir de ontem
    curr.setDate(curr.getDate() - 1);
  }

  while (true) {
    const dStr = getLocalDateISO(curr);
    if (datesSet.has(dStr)) {
      streak++;
      curr.setDate(curr.getDate() - 1);
    } else {
      break;
    }
  }

  return streak > 0 ? streak : 1;
}

function getWeeklyStudyData() {
  const daysOfWeek = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
  const now = new Date();
  // Segunda-feira da semana atual (ISO 8601: Seg=0, Dom=6)
  const currentDayIndex = (now.getDay() + 6) % 7;
  const monday = new Date(now);
  monday.setDate(now.getDate() - currentDayIndex);

  const sessions = Array.isArray(S.studySessions) ? S.studySessions : [];

  return daysOfWeek.map((dayName, idx) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + idx);
    const dateStr = `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
    const isoDate = getLocalDateISO(d);
    const isToday = idx === currentDayIndex;

    // Filtra todas as sessões deste dia da semana (revisão + manual + pomodoro + traqueamento)
    const daySessions = sessions.filter((s) => sessionMatchesDate(s, isoDate));
    const totalSec = daySessions.reduce((acc, s) => acc + getSessionDurationSeconds(s), 0);

    const label = formatDurationLabel(totalSec);

    // Altura relativa da barra em relação a uma meta de referência de 6 horas (21600 segundos)
    // Se totalSec > 0, garante altura mínima de 8% para ser imediatamente visível e estético
    let barHeight = 0;
    if (totalSec > 0) {
      const maxSec = 6 * 3600;
      barHeight = Math.min(100, Math.max(8, Math.round((totalSec / maxSec) * 100)));
    }

    return {
      dayName,
      dateStr,
      totalSeconds: totalSec,
      minutes: Math.round(totalSec / 60),
      label,
      barHeight,
      isToday,
    };
  });
}

function getDisciplineDistribution() {
  const allDiscs = getAllDisciplinesIncludingInactive();
  const discMap = new Map();
  const subjectToDiscId = new Map();

  const defaultColors = [
    "#3b82f6", // Blue
    "#10b981", // Emerald
    "#f59e0b", // Amber
    "#8b5cf6", // Purple
    "#ec4899", // Pink
    "#06b6d4", // Cyan
    "#f97316", // Orange
    "#6366f1", // Indigo
  ];

  allDiscs.forEach((disc, idx) => {
    const color =
      disc.color && disc.color !== "#6b7280" && disc.color !== "var(--text-3)"
        ? disc.color
        : defaultColors[idx % defaultColors.length];

    discMap.set(disc.id, {
      id: disc.id,
      name: disc.name || "Disciplina",
      color,
      seconds: 0,
      metricsSeconds: 0,
    });

    if (Array.isArray(disc.subjects)) {
      disc.subjects.forEach((sub) => {
        subjectToDiscId.set(sub.id, disc.id);
        const subMin = Number(sub.metrics?.totalMinutes) || 0;
        if (subMin > 0) {
          const item = discMap.get(disc.id);
          if (item) item.metricsSeconds += Math.round(subMin * 60);
        }
      });
    }
  });

  // Agrega todas as sessões cadastradas no sistema
  // Unifica: cronômetro de revisão + entradas manuais + pomodoro + traqueamento
  const sessions = Array.isArray(S.studySessions) ? S.studySessions : [];
  sessions.forEach((s) => {
    const sec = getSessionDurationSeconds(s);
    if (sec <= 0) return;

    let discId = s.disciplinaId;
    if (!discId && s.assuntoId) {
      discId = subjectToDiscId.get(s.assuntoId);
    }

    if (discId && discMap.has(discId)) {
      discMap.get(discId).seconds += sec;
    } else if (discId) {
      discMap.set(discId, {
        id: discId,
        name: "Outra Disciplina",
        color: "#6b7280",
        seconds: sec,
        metricsSeconds: 0,
      });
    } else {
      const unassignedId = "__geral__";
      if (!discMap.has(unassignedId)) {
        discMap.set(unassignedId, {
          id: unassignedId,
          name: "Geral",
          color: "#6b7280",
          seconds: 0,
          metricsSeconds: 0,
        });
      }
      discMap.get(unassignedId).seconds += sec;
    }
  });

  // Reconcilia com metricsSeconds caso existam minutos herdados
  discMap.forEach((item) => {
    item.totalSec = Math.max(item.seconds, item.metricsSeconds);
  });

  const studiedDisciplines = Array.from(discMap.values())
    .filter((d) => d.totalSec > 0)
    .sort((a, b) => b.totalSec - a.totalSec);

  const overallSeconds = studiedDisciplines.reduce((acc, d) => acc + d.totalSec, 0);

  // Formata o tempo total exibido no centro da rosca
  let totalHoursStr = "0h 00m";
  if (overallSeconds > 0) {
    if (overallSeconds < 60) {
      totalHoursStr = `${Math.round(overallSeconds)}s`;
    } else if (overallSeconds < 3600) {
      const m = Math.floor(overallSeconds / 60);
      const s = overallSeconds % 60;
      totalHoursStr = s > 0 ? `${m}m ${s}s` : `${m}min`;
    } else {
      const h = Math.floor(overallSeconds / 3600);
      const m = Math.floor((overallSeconds % 3600) / 60);
      totalHoursStr = `${h}h ${String(m).padStart(2, "0")}m`;
    }
  }

  if (overallSeconds === 0) {
    return {
      totalHoursStr: "0h 00m",
      slices: [],
    };
  }

  function formatSliceDuration(sec) {
    if (sec < 60) return `${Math.round(sec)}s`;
    if (sec < 3600) return `${Math.floor(sec / 60)}m`;
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }

  // Destaca até 4 disciplinas principais e agrupa o restante em "Outras" para legibilidade
  let primaryList = studiedDisciplines;
  let otherSec = 0;
  if (studiedDisciplines.length > 5) {
    primaryList = studiedDisciplines.slice(0, 4);
    otherSec = studiedDisciplines.slice(4).reduce((acc, d) => acc + d.totalSec, 0);
  }

  const rawSlices = primaryList.map((d) => {
    const rawPct = (d.totalSec / overallSeconds) * 100;
    const percentage = rawPct % 1 === 0 ? Math.round(rawPct) : Number(rawPct.toFixed(1));
    return {
      name: d.name,
      color: d.color,
      totalSec: d.totalSec,
      percentage,
      timeStr: formatSliceDuration(d.totalSec),
    };
  });

  if (otherSec > 0) {
    const rawPct = (otherSec / overallSeconds) * 100;
    const percentage = rawPct % 1 === 0 ? Math.round(rawPct) : Number(rawPct.toFixed(1));
    rawSlices.push({
      name: "Outras",
      color: "#6b7280",
      totalSec: otherSec,
      percentage,
      timeStr: formatSliceDuration(otherSec),
    });
  }

  return {
    totalHoursStr,
    slices: rawSlices,
  };
}

function renderSvgDonutSegments(slices) {
  const radius = 70;
  const circumference = 2 * Math.PI * radius; // ~439.82

  if (slices.length === 1) {
    const slice = slices[0];
    return `
      <circle
        cx="100"
        cy="100"
        r="${radius}"
        fill="transparent"
        stroke="${slice.color}"
        stroke-width="24"
      >
        <title>${escHtml(slice.name)}: 100%</title>
      </circle>
    `;
  }

  let accumulatedPercent = 0;

  return slices
    .map((slice) => {
      const strokeLength = (slice.percentage / 100) * circumference;
      const strokeGap = circumference - strokeLength;
      const strokeOffset = -(accumulatedPercent / 100) * circumference;
      accumulatedPercent += slice.percentage;

      return `
        <circle
          cx="100"
          cy="100"
          r="${radius}"
          fill="transparent"
          stroke="${slice.color}"
          stroke-width="24"
          stroke-dasharray="${Math.max(0, strokeLength - 2)} ${strokeGap + 2}"
          stroke-dashoffset="${strokeOffset}"
          stroke-linecap="butt"
          style="transition: stroke-width 0.12s ease;"
        >
          <title>${escHtml(slice.name)}: ${slice.percentage}%</title>
        </circle>
      `;
    })
    .join("");
}

function getRevisionPerformanceData() {
  const rate = 76;
  const trendPct = 8;

  // Normalized points for 7 days (values 0-100%)
  const values = [52, 60, 72, 79, 64, 71, 76];
  const width = 320;
  const height = 110;
  const paddingX = 14;
  const paddingY = 16;

  const stepX = (width - paddingX * 2) / (values.length - 1);
  const points = values.map((val, i) => {
    const x = paddingX + i * stepX;
    // Invert Y: 100% -> top, 0% -> bottom
    const y = height - paddingY - (val / 100) * (height - paddingY * 2);
    const dayNames = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
    return { x, y, val, day: dayNames[i] };
  });

  // Build smooth cubic bezier curve
  let linePath = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const curr = points[i];
    const next = points[i + 1];
    const cpx1 = curr.x + (next.x - curr.x) * 0.45;
    const cpy1 = curr.y;
    const cpx2 = curr.x + (next.x - curr.x) * 0.55;
    const cpy2 = next.y;
    linePath += ` C ${cpx1} ${cpy1}, ${cpx2} ${cpy2}, ${next.x} ${next.y}`;
  }

  // Area path: closes at bottom line
  const areaPath = `${linePath} L ${points[points.length - 1].x} ${height} L ${points[0].x} ${height} Z`;

  return { rate, trendPct, points, linePath, areaPath };
}

function getDisciplineStatusList() {
  const defaultList = [
    { name: "Língua Portuguesa", percentage: 62, color: "#3b82f6", bgColor: "rgba(59,130,246,0.12)" },
    { name: "Informática", percentage: 48, color: "#10b981", bgColor: "rgba(16,185,129,0.12)" },
    { name: "Raciocínio Lógico", percentage: 35, color: "#f59e0b", bgColor: "rgba(245,158,11,0.12)" },
    { name: "Direito Constitucional", percentage: 41, color: "#8b5cf6", bgColor: "rgba(139,92,246,0.12)" },
    { name: "Direito Administrativo", percentage: 28, color: "#ef4444", bgColor: "rgba(239,68,68,0.12)" },
    { name: "Direito Penal", percentage: 22, color: "#64748b", bgColor: "rgba(100,116,139,0.12)" },
  ];

  const allDiscs = getAllDisciplines();
  if (allDiscs.length === 0) return defaultList;

  const palette = [
    { color: "#3b82f6", bg: "rgba(59,130,246,0.12)" },
    { color: "#10b981", bg: "rgba(16,185,129,0.12)" },
    { color: "#f59e0b", bg: "rgba(245,158,11,0.12)" },
    { color: "#8b5cf6", bg: "rgba(139,92,246,0.12)" },
    { color: "#ef4444", bg: "rgba(239,68,68,0.12)" },
    { color: "#64748b", bg: "rgba(100,116,139,0.12)" },
  ];

  return allDiscs.slice(0, 6).map((disc, idx) => {
    const subjects = disc.subjects || [];
    const totalSubs = subjects.length;
    const studiedSubs = subjects.filter(
      (s) => s.finished || (Array.isArray(s.studiedDates) && s.studiedDates.length > 0),
    ).length;

    const percentage = totalSubs > 0 ? Math.round((studiedSubs / totalSubs) * 100) : defaultList[idx % defaultList.length].percentage;
    const p = palette[idx % palette.length];

    return {
      name: disc.name,
      percentage,
      color: p.color,
      bgColor: p.bg,
    };
  });
}

function getUpcomingActivitiesList() {
  return [
    {
      title: "Revisão - Direito Administrativo",
      time: "Hoje · 19:00",
      color: "#f59e0b",
      bgColor: "rgba(245,158,11,0.12)",
      svgIcon: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/></svg>`,
      action: "window.__nav('revisao')",
    },
    {
      title: "Ciclo de questões - VUNESP",
      time: "Hoje · 20:00",
      color: "#10b981",
      bgColor: "rgba(16,185,129,0.12)",
      svgIcon: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 11 3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>`,
      action: "window.__nav('ciclo')",
    },
    {
      title: "Leitura - Lei de Improbidade",
      time: "Hoje · 21:00",
      color: "#3b82f6",
      bgColor: "rgba(59,130,246,0.12)",
      svgIcon: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1-2.5-2.5Z"/></svg>`,
      action: "window.__nav('disciplinas')",
    },
    {
      title: "Redação - Tema livre",
      time: "Amanhã · 10:00",
      color: "#8b5cf6",
      bgColor: "rgba(139,92,246,0.12)",
      svgIcon: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`,
      action: "window.__nav('redacao')",
    },
  ];
}

function getCycleGoalsData(discDone, discTotal) {
  const contentPct = discTotal > 0 ? Math.round((discDone / discTotal) * 100) : 48;
  return {
    contentPct: contentPct || 48,
    contentSub: `${discDone}/${discTotal} disciplinas`,
    reviewsPct: 76,
    reviewsSub: "245/320 cards",
    questionsPct: 33,
    questionsSub: "120/360 questões",
  };
}

function getHeatmapData(streakDays) {
  // 12 weeks of 7 days = 84 cells
  const totalWeeks = 12;
  const totalCells = totalWeeks * 7;
  const cells = [];

  const now = new Date();
  const sessionDates = new Set();
  if (Array.isArray(S.studySessions)) {
    S.studySessions.forEach((s) => {
      if (s.completedAt) sessionDates.add(s.completedAt.slice(0, 10));
    });
  }

  // Pre-seed pseudo-active days if empty so the mockup matches the photo's rich density
  const hasRealData = sessionDates.size > 0;

  for (let i = totalCells - 1; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    const dateStr = d.toISOString().slice(0, 10);

    let level = 0;
    if (hasRealData) {
      if (sessionDates.has(dateStr)) {
        level = 3;
      }
    } else {
      // Mock visual distribution matching reference photo
      // Consecutive streak in the latest days
      if (i < streakDays) {
        level = (i % 3 === 0) ? 4 : (i % 2 === 0 ? 3 : 2);
      } else {
        const rand = (i * 17 + 23) % 10;
        if (rand > 7) level = 3;
        else if (rand > 5) level = 2;
        else if (rand > 3) level = 1;
      }
    }

    const dayStr = d.toLocaleDateString("pt-BR", { day: "numeric", month: "short" });
    const title = `${dayStr}: ${level > 0 ? "Sessão de estudo realizada" : "Sem registro"}`;

    cells.push({ level, title });
  }

  return {
    months: [
      { name: "Jul", span: 4 },
      { name: "Ago", span: 4 },
      { name: "Set", span: 4 },
    ],
    cells,
    consistencyPct: 82,
  };
}

// ══════════════════════════════════════════════
// INTERACTIVE HANDLERS & MODALS
// ══════════════════════════════════════════════

function registerDashboardHandlers() {
  window.__setDashboardExamDate = () => {
    const currentDate = S.targetExamDate || "";
    openModal(`
      <div class="modal-title">Definir Data da Prova</div>
      <div class="modal-sub">Defina o dia da realização do exame para acompanhar a contagem regressiva diretamente no Dashboard.</div>

      <div class="form-group mb20">
        <label class="form-label" style="font-weight:700;margin-bottom:8px;display:block;">Data da Prova</label>
        <input type="date" id="dashboard-exam-date-input" class="form-input" value="${currentDate}">
      </div>

      <div class="modal-actions">
        <button class="btn" data-modal-close onclick="window.__closeModal()">Cancelar</button>
        <button class="btn btn-primary" onclick="window.__saveDashboardExamDate()">Salvar Data</button>
      </div>
    `);
  };

  window.__saveDashboardExamDate = () => {
    const input = document.getElementById("dashboard-exam-date-input");
    if (!input || !input.value) {
      toast("Selecione uma data válida");
      return;
    }
    S.targetExamDate = input.value;
    persist();
    closeModal();
    renderDashboard();
    toast("Data da prova atualizada!");
  };

  window.__toggleDashboardEditMode = () => {
    isDashboardEditing = !isDashboardEditing;
    renderDashboard();
    if (isDashboardEditing) {
      toast("Modo de edição ativado. Arraste e personalize seus cards.");
    } else {
      toast("Organização do dashboard salva com sucesso!");
    }
  };

  const VALID_COL_SPANS = [3, 4, 5, 6, 7, 8, 12];
  const VALID_ROW_SPANS = [1, 2, 3];

  window.__toggleWidgetVisibility = (widgetId) => {
    if (!S.dashboardLayout || !Array.isArray(S.dashboardLayout.widgets)) return;
    const widget = S.dashboardLayout.widgets.find((w) => w.id === widgetId);
    if (!widget) return;
    widget.visible = widget.visible === false ? true : false;
    persist();
    renderDashboard();
    if (widget.visible) {
      toast("Elemento reexibido!");
    } else {
      toast("Elemento ocultado. Use 'Gerenciar Elementos' para reexibir.");
    }
  };

  window.__resetDashboardLayout = () => {
    S.dashboardLayout = JSON.parse(JSON.stringify(DEFAULT_DASHBOARD_LAYOUT));
    persist();
    renderDashboard();
    toast("Layout padrão restaurado com sucesso!");
  };

  window.__reorderWidgets = (srcId, targetId) => {
    if (!S.dashboardLayout || !Array.isArray(S.dashboardLayout.widgets)) return;
    const widgets = S.dashboardLayout.widgets;
    const srcIdx = widgets.findIndex((w) => w.id === srcId);
    const targetIdx = widgets.findIndex((w) => w.id === targetId);
    if (srcIdx === -1 || targetIdx === -1 || srcIdx === targetIdx) return;

    const [moved] = widgets.splice(srcIdx, 1);
    widgets.splice(targetIdx, 0, moved);

    persist();
    renderDashboard();
  };

  window.__moveDashboardWidget = (widgetId, direction) => {
    if (!S.dashboardLayout || !Array.isArray(S.dashboardLayout.widgets)) return;
    const widgets = S.dashboardLayout.widgets;
    const idx = widgets.findIndex((w) => w.id === widgetId);
    if (idx === -1) return;
    const targetIdx = direction === "up" ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= widgets.length) return;
    const [moved] = widgets.splice(idx, 1);
    widgets.splice(targetIdx, 0, moved);
    persist();
    renderDashboard();
  };

  window.__openWidgetManagerModal = () => {
    if (!S.dashboardLayout || !Array.isArray(S.dashboardLayout.widgets)) return;

    const itemsHtml = S.dashboardLayout.widgets
      .map((w) => {
        const meta = DASHBOARD_WIDGET_CATALOG[w.id] || { title: w.id, category: "Elemento" };
        const isVis = w.visible !== false;
        return `
          <div class="widget-manager-item">
            <div class="widget-manager-item-left">
              <div class="widget-manager-item-icon">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18M9 21V9"/></svg>
              </div>
              <div>
                <div class="widget-manager-item-title">${escHtml(meta.title)}</div>
                <div class="widget-manager-item-desc">${escHtml(meta.category)} · Largura: ${w.colSpan || 12}/12 col · Altura: ${w.rowSpan || 2} lin</div>
              </div>
            </div>
            <button 
              class="widget-manager-toggle-btn ${isVis ? 'visible' : 'hidden'}"
              onclick="window.__toggleWidgetVisibility('${w.id}'); window.__openWidgetManagerModal();"
            >
              ${isVis 
                ? `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="display:inline;vertical-align:-1px;margin-right:4px;"><polyline points="20 6 9 17 4 12"/></svg> Visível` 
                : `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="display:inline;vertical-align:-1px;margin-right:4px;"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg> Oculto`
              }
            </button>
          </div>
        `;
      })
      .join("");

    openModal(`
      <div class="modal-title">Gerenciar Elementos do Dashboard</div>
      <div class="modal-sub">Ative ou oculte métricas, gráficos e cartões para personalizar sua visão de estudos.</div>
      <div class="widget-manager-list">
        ${itemsHtml}
      </div>
      <div class="modal-actions" style="margin-top:20px;">
        <button class="btn btn-ghost" onclick="window.__resetDashboardLayout(); window.__closeModal();">Restaurar Padrão</button>
        <button class="btn btn-primary" onclick="window.__closeModal()">Concluir</button>
      </div>
    `);
  };

  // Wire interactive Edge & Vertex Resizing and HTML5 Drag & Drop when in edit mode
  if (isDashboardEditing) {
    const gridContainer = document.getElementById("dashboard-bento-container");
    if (gridContainer) {
      // 1. Edge and Vertex Resizing via mouse drag
      const resizeHandles = gridContainer.querySelectorAll(".dashboard-bento-resize-handle");
      resizeHandles.forEach((handle) => {
        handle.addEventListener("mousedown", (e) => {
          e.preventDefault();
          e.stopPropagation();

          const card = handle.closest(".dashboard-bento-item");
          if (!card) return;

          const widgetId = card.dataset.widgetId;
          const widget = S.dashboardLayout.widgets.find((w) => w.id === widgetId);
          if (!widget) return;

          const dir = handle.dataset.dir; // 'e', 'w', 's', 'n', 'se', 'sw', 'ne', 'nw'
          const startX = e.clientX;
          const startY = e.clientY;

          const initialColSpan = Number(widget.colSpan) || 12;
          const initialRowSpan = Number(widget.rowSpan) || 2;

          let currentColIdx = VALID_COL_SPANS.indexOf(initialColSpan);
          if (currentColIdx === -1) currentColIdx = 0;

          let currentRowIdx = VALID_ROW_SPANS.indexOf(initialRowSpan);
          if (currentRowIdx === -1) currentRowIdx = 1;

          let targetColSpan = initialColSpan;
          let targetRowSpan = initialRowSpan;

          document.body.classList.add("is-resizing-bento");
          document.body.style.cursor = window.getComputedStyle(handle).cursor;

          let liveBadge = document.getElementById("dashboard-resize-live-badge");
          if (!liveBadge) {
            liveBadge = document.createElement("div");
            liveBadge.id = "dashboard-resize-live-badge";
            liveBadge.className = "dashboard-resize-live-badge";
            document.body.appendChild(liveBadge);
          }
          liveBadge.style.display = "flex";
          liveBadge.style.left = `${e.clientX}px`;
          liveBadge.style.top = `${e.clientY}px`;
          liveBadge.innerHTML = `<span>${targetColSpan}/12 col</span> <span>·</span> <span>${targetRowSpan} lin</span>`;

          const onMouseMove = (moveEvent) => {
            const deltaX = moveEvent.clientX - startX;
            const deltaY = moveEvent.clientY - startY;

            // Pixels per step thresholds
            const STEP_PX_X = 65;
            const STEP_PX_Y = 55;

            // Horizontal resizing (East or West)
            if (dir.includes("e")) {
              const stepDelta = Math.round(deltaX / STEP_PX_X);
              const newIdx = Math.max(0, Math.min(VALID_COL_SPANS.length - 1, currentColIdx + stepDelta));
              targetColSpan = VALID_COL_SPANS[newIdx];
            } else if (dir.includes("w")) {
              const stepDelta = Math.round(-deltaX / STEP_PX_X);
              const newIdx = Math.max(0, Math.min(VALID_COL_SPANS.length - 1, currentColIdx + stepDelta));
              targetColSpan = VALID_COL_SPANS[newIdx];
            }

            // Vertical resizing (South or North)
            if (dir.includes("s")) {
              const stepDelta = Math.round(deltaY / STEP_PX_Y);
              const newIdx = Math.max(0, Math.min(VALID_ROW_SPANS.length - 1, currentRowIdx + stepDelta));
              targetRowSpan = VALID_ROW_SPANS[newIdx];
            } else if (dir.includes("n")) {
              const stepDelta = Math.round(-deltaY / STEP_PX_Y);
              const newIdx = Math.max(0, Math.min(VALID_ROW_SPANS.length - 1, currentRowIdx + stepDelta));
              targetRowSpan = VALID_ROW_SPANS[newIdx];
            }

            // Update classes directly for immediate 60fps GPU feedback
            VALID_COL_SPANS.forEach((cs) => card.classList.remove(`col-span-${cs}`));
            VALID_ROW_SPANS.forEach((rs) => card.classList.remove(`row-span-${rs}`));
            card.classList.add(`col-span-${targetColSpan}`);
            card.classList.add(`row-span-${targetRowSpan}`);
            card.style.gridColumn = `span ${targetColSpan}`;
            card.style.gridRow = `span ${targetRowSpan}`;

            liveBadge.style.left = `${moveEvent.clientX}px`;
            liveBadge.style.top = `${moveEvent.clientY}px`;
            liveBadge.innerHTML = `<span>${targetColSpan}/12 col</span> <span>·</span> <span>${targetRowSpan} lin</span>`;
          };

          const onMouseUp = () => {
            window.removeEventListener("mousemove", onMouseMove);
            window.removeEventListener("mouseup", onMouseUp);
            document.body.classList.remove("is-resizing-bento");
            document.body.style.cursor = "";

            if (liveBadge) {
              liveBadge.style.display = "none";
            }

            const changed = targetColSpan !== initialColSpan || targetRowSpan !== initialRowSpan;
            if (changed) {
              widget.colSpan = targetColSpan;
              widget.rowSpan = targetRowSpan;
              persist();
              renderDashboard();
              toast(`Redimensionado: ${targetColSpan}/12 colunas · ${targetRowSpan}x`);
            }
          };

          window.addEventListener("mousemove", onMouseMove);
          window.addEventListener("mouseup", onMouseUp);
        });
      });

      // 2. Drag & Drop for reordering
      const items = gridContainer.querySelectorAll(".dashboard-bento-item");
      items.forEach((item) => {
        item.addEventListener("dragstart", (e) => {
          // If the mousedown was on a resize handle, prevent dragging card
          if (e.target.classList && e.target.classList.contains("dashboard-bento-resize-handle")) {
            e.preventDefault();
            return;
          }
          e.dataTransfer.setData("text/plain", item.dataset.widgetId);
          e.dataTransfer.effectAllowed = "move";
          item.classList.add("is-dragging");
        });

        item.addEventListener("dragend", () => {
          items.forEach((it) => {
            it.classList.remove("is-dragging");
            it.classList.remove("drag-over");
          });
        });

        item.addEventListener("dragover", (e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          item.classList.add("drag-over");
        });

        item.addEventListener("dragleave", () => {
          item.classList.remove("drag-over");
        });

        item.addEventListener("drop", (e) => {
          e.preventDefault();
          item.classList.remove("drag-over");
          const srcId = e.dataTransfer.getData("text/plain");
          const targetId = item.dataset.widgetId;
          if (srcId && targetId && srcId !== targetId) {
            window.__reorderWidgets(srcId, targetId);
          }
        });
      });
    }
  }
}


