/* ═══════════════════════════════════════════════
   PAPIREI — Sistema de Ícones (Lucide & Multi-Família)
   ═══════════════════════════════════════════════ */

import {
  LayoutDashboard,
  BookOpen,
  RefreshCw,
  Brain,
  SquarePen,
  Settings,
  User,
  LogOut,
  LogIn,
  Menu,
  Check,
  X,
  Search,
  Flame,
  Target,
  Clock,
  Sparkles,
  Calendar,
  ChevronRight,
  ChevronDown,
  ChevronLeft,
  Folder,
  FolderPlus,
  FileText,
  Trash2,
  Plus,
  HelpCircle
} from 'lucide';

/**
 * Catálogo Canônico de Ícones Lucide (Tree-shaken)
 */
const LUCIDE_CATALOG = {
  // Aliases semânticos do Papirei
  dashboard: LayoutDashboard,
  disciplinas: BookOpen,
  ciclo: RefreshCw,
  revisao: Brain,
  redacao: SquarePen,
  config: Settings,
  user: User,
  logout: LogOut,
  login: LogIn,
  menu: Menu,

  // Utilitários de interface e estudo
  check: Check,
  close: X,
  search: Search,
  streak: Flame,
  target: Target,
  timer: Clock,
  ai: Sparkles,
  calendar: Calendar,
  chevronRight: ChevronRight,
  chevronDown: ChevronDown,
  chevronLeft: ChevronLeft,
  folder: Folder,
  folderPlus: FolderPlus,
  fileText: FileText,
  trash: Trash2,
  plus: Plus,
  help: HelpCircle,

  // Nomes originais kebab-case / camelCase do Lucide
  'layout-dashboard': LayoutDashboard,
  'book-open': BookOpen,
  'refresh-cw': RefreshCw,
  brain: Brain,
  'square-pen': SquarePen,
  settings: Settings,
  logout: LogOut,
  login: LogIn
};

/**
 * Registro de Ícones Customizados / Outras Famílias (Tabler, Phosphor, SVGs manuais)
 */
const CUSTOM_REGISTRY = new Map();

// Exemplos pré-carregados para multi-família (Tabler e Phosphor)
CUSTOM_REGISTRY.set('tabler:device-watch', `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path stroke="none" d="M0 0h24v24H0z" fill="none"/><rect x="6" y="6" width="12" height="12" rx="3"/><path d="M9 18v3h6v-3"/><path d="M9 6v-3h6v3"/></svg>`);
CUSTOM_REGISTRY.set('phosphor:brain-duotone', `<svg viewBox="0 0 256 256" width="18" height="18" fill="currentColor"><path d="M216,120a40,40,0,0,0-16-32.65V80a40,40,0,0,0-64-32A40,40,0,0,0,72,80v7.35A40,40,0,0,0,40,120a39.81,39.81,0,0,0,11.53,27.84A47.91,47.91,0,0,0,48,168a48.05,48.05,0,0,0,48,48h64a48.05,48.05,0,0,0,48-48,47.91,47.91,0,0,0-3.53-20.16A39.81,39.81,0,0,0,216,120Z" opacity="0.25"/><path d="M216,112a39.88,39.88,0,0,0-16-32.32V72a40,40,0,0,0-64-32A40,40,0,0,0,72,72v7.68A39.88,39.88,0,0,0,56,112a39.56,39.56,0,0,0,10.74,27.42A47.91,47.91,0,0,0,64,160a48.05,48.05,0,0,0,48,48h32a48.05,48.05,0,0,0,48-48,47.91,47.91,0,0,0-2.74-20.58A39.56,39.56,0,0,0,216,112ZM128,56a24,24,0,0,1,24,24v8h-48V80A24,24,0,0,1,128,56ZM88,88v16H72a24,24,0,0,1,0-48,23.86,23.86,0,0,1,16,6.17Zm-16,32h16v32a47.88,47.88,0,0,0,8.73,27.76A32,32,0,1,1,72,120Zm112,40a32,32,0,0,1-64,0V104h16V88h16a24,24,0,0,1,16,41.83A47.88,47.88,0,0,0,184,160Z"/></svg>`);
CUSTOM_REGISTRY.set('optimizer', (opts = {}) => {
  const size = opts.size || 14;
  const color = opts.color || 'currentColor';
  const cls = opts.className ? ` class="${opts.className}"` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"${cls}><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>`;
});

/**
 * Registra um novo ícone customizado ou de outra biblioteca
 * @param {string} name - Identificador (ex: 'meu-icone' ou 'tabler:clock')
 * @param {string|Function} svgOrFn - SVG em string ou função que retorna SVG
 */
export function registerIcon(name, svgOrFn) {
  if (name && svgOrFn) {
    CUSTOM_REGISTRY.set(name, svgOrFn);
  }
}

/**
 * Renderiza um nó Lucide em string SVG pura
 */
function renderLucideNode(iconNode, { size = 18, strokeWidth = 1.8, className = '', color = 'currentColor' } = {}) {
  const inner = iconNode
    .map(([tag, attrs]) => {
      const attrStr = Object.entries(attrs)
        .map(([k, v]) => `${k}="${v}"`)
        .join(' ');
      return `<${tag} ${attrStr}/>`;
    })
    .join('');

  const classAttr = className ? ` class="${className}"` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"${classAttr}>${inner}</svg>`;
}

/**
 * Função Canônica para Obtenção de Ícones
 * @param {string} name - Nome semântico, nome do Lucide ou prefixo (ex: 'dashboard', 'disciplinas', 'tabler:device-watch')
 * @param {Object} options - Configurações opcionais { size, strokeWidth, className, color }
 * @returns {string} String HTML do SVG renderizado
 */
export function icon(name, options = {}) {
  const {
    size = 18,
    strokeWidth = 1.8,
    className = '',
    color = 'currentColor'
  } = options;

  if (!name) return '';

  // 1. Verifica no registro de customizados / outras famílias
  if (CUSTOM_REGISTRY.has(name)) {
    const item = CUSTOM_REGISTRY.get(name);
    return typeof item === 'function' ? item(options) : item;
  }

  // 2. Busca no catálogo Lucide
  const lucideNode = LUCIDE_CATALOG[name];
  if (lucideNode) {
    return renderLucideNode(lucideNode, { size, strokeWidth, className, color });
  }

  // 3. Fallback gracioso (ícone de interrogação neutro em vez de tela quebrada)
  return renderLucideNode(HelpCircle, { size, strokeWidth, className, color });
}

/**
 * Alias de compatibilidade com versões anteriores
 */
export function getIcon(name, options = {}) {
  // Se options for string (ex: getIcon('name', 'tabler')), ignora pack e usa name
  const opts = typeof options === 'object' ? options : {};
  return icon(name, opts);
}
