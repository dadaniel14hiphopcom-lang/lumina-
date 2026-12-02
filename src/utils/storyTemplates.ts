import type { TextPostStyle } from '../types';

export interface StoryColorTemplate {
  id: string;
  label: string;
  bgStyle: string;
  textColor: string;
  previewSwatch: string;
}

export const STORY_COLOR_TEMPLATES: StoryColorTemplate[] = [
  {
    id: 'ocean',
    label: 'Oceano',
    bgStyle: 'linear-gradient(135deg, #0284c7 0%, #2563eb 52%, #4f46e5 100%)',
    textColor: '#ffffff',
    previewSwatch: 'linear-gradient(135deg, #0284c7, #4f46e5)',
  },
  {
    id: 'sunset',
    label: 'Pôr do Sol',
    bgStyle: 'linear-gradient(135deg, #f97316 0%, #e11d48 55%, #be185d 100%)',
    textColor: '#ffffff',
    previewSwatch: 'linear-gradient(135deg, #f97316, #be185d)',
  },
  {
    id: 'emerald',
    label: 'Esmeralda',
    bgStyle: 'linear-gradient(135deg, #059669 0%, #0d9488 50%, #0369a1 100%)',
    textColor: '#ffffff',
    previewSwatch: 'linear-gradient(135deg, #059669, #0369a1)',
  },
  {
    id: 'violet',
    label: 'Ametista',
    bgStyle: 'linear-gradient(135deg, #7c3aed 0%, #9333ea 50%, #db2777 100%)',
    textColor: '#ffffff',
    previewSwatch: 'linear-gradient(135deg, #7c3aed, #db2777)',
  },
  {
    id: 'amber',
    label: 'Âmbar',
    bgStyle: 'linear-gradient(135deg, #f59e0b 0%, #ea580c 100%)',
    textColor: '#ffffff',
    previewSwatch: 'linear-gradient(135deg, #f59e0b, #ea580c)',
  },
  {
    id: 'berry',
    label: 'Framboesa',
    bgStyle: 'linear-gradient(135deg, #ec4899 0%, #f43f5e 100%)',
    textColor: '#ffffff',
    previewSwatch: 'linear-gradient(135deg, #ec4899, #f43f5e)',
  },
  {
    id: 'noir',
    label: 'Grafite',
    bgStyle: 'linear-gradient(160deg, #18181b 0%, #27272a 55%, #09090b 100%)',
    textColor: '#fafafa',
    previewSwatch: 'linear-gradient(135deg, #27272a, #09090b)',
  },
  {
    id: 'cream',
    label: 'Creme',
    bgStyle: 'linear-gradient(135deg, #fef3c7 0%, #fde68a 52%, #fed7aa 100%)',
    textColor: '#18181b',
    previewSwatch: 'linear-gradient(135deg, #fef3c7, #fed7aa)',
  },
];

export function getStoryTemplateById(templateId?: string): StoryColorTemplate {
  return (
    STORY_COLOR_TEMPLATES.find((t) => t.id === templateId) || STORY_COLOR_TEMPLATES[0]
  );
}

export interface TextPostThemeConfig {
  id: TextPostStyle;
  label: string;
  cardClass: string;
  textClass: string;
  mutedClass: string;
  swatchClass: string;
}

export const TEXT_POST_THEMES: TextPostThemeConfig[] = [
  {
    id: 'cobalt',
    label: 'Cobalto',
    cardClass:
      'bg-gradient-to-br from-blue-600 via-indigo-600 to-sky-500 border border-blue-400/40 shadow-sm',
    textClass: 'text-white placeholder:text-white/70',
    mutedClass: 'text-blue-100',
    swatchClass: 'bg-gradient-to-br from-blue-600 to-sky-500',
  },
  {
    id: 'sunset',
    label: 'Sunset',
    cardClass:
      'bg-gradient-to-br from-orange-500 via-rose-500 to-pink-600 border border-orange-300/40 shadow-sm',
    textClass: 'text-white placeholder:text-white/70',
    mutedClass: 'text-orange-100',
    swatchClass: 'bg-gradient-to-br from-orange-500 to-pink-600',
  },
  {
    id: 'violet',
    label: 'Roxo Neon',
    cardClass:
      'bg-gradient-to-br from-violet-600 via-purple-600 to-fuchsia-600 border border-purple-400/40 shadow-sm',
    textClass: 'text-white placeholder:text-white/70',
    mutedClass: 'text-purple-100',
    swatchClass: 'bg-gradient-to-br from-violet-600 to-fuchsia-600',
  },
  {
    id: 'emerald_vivid',
    label: 'Esmeralda',
    cardClass:
      'bg-gradient-to-br from-emerald-500 via-teal-500 to-cyan-600 border border-emerald-300/40 shadow-sm',
    textClass: 'text-white placeholder:text-white/70',
    mutedClass: 'text-emerald-50',
    swatchClass: 'bg-gradient-to-br from-emerald-500 to-cyan-600',
  },
  {
    id: 'fuchsia',
    label: 'Magenta',
    cardClass:
      'bg-gradient-to-br from-pink-500 via-fuchsia-600 to-rose-600 border border-pink-300/40 shadow-sm',
    textClass: 'text-white placeholder:text-white/70',
    mutedClass: 'text-pink-100',
    swatchClass: 'bg-gradient-to-br from-pink-500 to-rose-600',
  },
  {
    id: 'amber_vivid',
    label: 'Solar',
    cardClass:
      'bg-gradient-to-br from-amber-400 via-yellow-400 to-orange-400 border border-amber-300/70 shadow-sm',
    textClass: 'text-zinc-950 placeholder:text-zinc-900/60',
    mutedClass: 'text-zinc-800',
    swatchClass: 'bg-gradient-to-br from-amber-400 to-orange-400',
  },
  {
    id: 'crimson',
    label: 'Carmesim',
    cardClass:
      'bg-gradient-to-br from-red-600 via-rose-600 to-orange-600 border border-red-400/40 shadow-sm',
    textClass: 'text-white placeholder:text-white/70',
    mutedClass: 'text-rose-100',
    swatchClass: 'bg-gradient-to-br from-red-600 to-orange-600',
  },
  {
    id: 'teal_vivid',
    label: 'Turquesa',
    cardClass:
      'bg-gradient-to-br from-cyan-500 via-sky-500 to-blue-600 border border-cyan-300/40 shadow-sm',
    textClass: 'text-white placeholder:text-white/70',
    mutedClass: 'text-cyan-50',
    swatchClass: 'bg-gradient-to-br from-cyan-500 to-blue-600',
  },
  {
    id: 'slate',
    label: 'Noturno',
    cardClass:
      'bg-gradient-to-br from-zinc-900 via-zinc-950 to-slate-900 border border-zinc-800',
    textClass: 'text-white placeholder:text-zinc-400',
    mutedClass: 'text-zinc-400',
    swatchClass: 'bg-zinc-900 border border-zinc-700',
  },
  {
    id: 'clean',
    label: 'Clássico',
    cardClass:
      'bg-zinc-50 border border-zinc-200/90 dark:bg-zinc-900/80 dark:border-zinc-800',
    textClass: 'text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400',
    mutedClass: 'text-zinc-500 dark:text-zinc-400',
    swatchClass: 'bg-zinc-100 border border-zinc-300 dark:bg-zinc-800 dark:border-zinc-600',
  },
  {
    id: 'warm',
    label: 'Âmbar Suave',
    cardClass:
      'bg-gradient-to-br from-amber-100 via-orange-100 to-rose-100 border border-amber-300/80 dark:from-amber-950/80 dark:via-orange-950/70 dark:to-zinc-950 dark:border-amber-800/50',
    textClass: 'text-zinc-900 dark:text-amber-50 placeholder:text-amber-900/50',
    mutedClass: 'text-amber-800/80 dark:text-amber-200/80',
    swatchClass: 'bg-gradient-to-br from-amber-200 to-orange-300',
  },
  {
    id: 'sky',
    label: 'Céu',
    cardClass:
      'bg-gradient-to-br from-sky-100 via-blue-100 to-indigo-100 border border-sky-300/80 dark:from-sky-950/80 dark:via-blue-950/70 dark:to-zinc-950 dark:border-sky-800/50',
    textClass: 'text-zinc-900 dark:text-sky-50 placeholder:text-sky-900/50',
    mutedClass: 'text-sky-800/80 dark:text-sky-200/80',
    swatchClass: 'bg-gradient-to-br from-sky-300 to-indigo-400',
  },
  {
    id: 'emerald',
    label: 'Menta',
    cardClass:
      'bg-gradient-to-br from-emerald-100 via-teal-100 to-cyan-100 border border-emerald-300/80 dark:from-emerald-950/80 dark:via-teal-950/70 dark:to-zinc-950 dark:border-emerald-800/50',
    textClass: 'text-zinc-900 dark:text-emerald-50 placeholder:text-emerald-900/50',
    mutedClass: 'text-emerald-800/80 dark:text-emerald-200/80',
    swatchClass: 'bg-gradient-to-br from-emerald-300 to-teal-400',
  },
  {
    id: 'rose',
    label: 'Rosa Suave',
    cardClass:
      'bg-gradient-to-br from-rose-100 via-pink-100 to-fuchsia-100 border border-rose-300/80 dark:from-rose-950/80 dark:via-pink-950/70 dark:to-zinc-950 dark:border-rose-800/50',
    textClass: 'text-zinc-900 dark:text-rose-50 placeholder:text-rose-900/50',
    mutedClass: 'text-rose-800/80 dark:text-rose-200/80',
    swatchClass: 'bg-gradient-to-br from-rose-300 to-pink-400',
  },
];

export const VALID_TEXT_POST_STYLES: ReadonlySet<TextPostStyle> = new Set([
  'clean',
  'warm',
  'slate',
  'rose',
  'emerald',
  'sky',
  'cobalt',
  'sunset',
  'violet',
  'emerald_vivid',
  'fuchsia',
  'amber_vivid',
  'crimson',
  'teal_vivid',
]);

export function sanitizeTextPostStyle(raw?: unknown): TextPostStyle {
  if (typeof raw === 'string' && VALID_TEXT_POST_STYLES.has(raw as TextPostStyle)) {
    return raw as TextPostStyle;
  }
  return 'clean';
}

export function getTextPostTheme(style?: TextPostStyle): TextPostThemeConfig {
  return TEXT_POST_THEMES.find((t) => t.id === style) || TEXT_POST_THEMES[0];
}

export const TEXT_POST_MARKER_PREFIX = 'lumina:text:';
export const STORY_TEMPLATE_MARKER_PREFIX = 'lumina:story-template:';

export function encodeTextPostMarker(style?: TextPostStyle): string {
  return `${TEXT_POST_MARKER_PREFIX}${sanitizeTextPostStyle(style)}`;
}

export function parseTextPostMarker(url?: string): TextPostStyle | null {
  if (typeof url !== 'string' || !url.startsWith(TEXT_POST_MARKER_PREFIX)) return null;
  const raw = url.slice(TEXT_POST_MARKER_PREFIX.length).trim();
  return sanitizeTextPostStyle(raw);
}

export function encodeStoryTemplateMarker(templateId?: string): string {
  const tpl = getStoryTemplateById(templateId);
  return `${STORY_TEMPLATE_MARKER_PREFIX}${tpl.id}`;
}

export function parseStoryTemplateMarker(url?: string): StoryColorTemplate | null {
  if (typeof url !== 'string' || !url.startsWith(STORY_TEMPLATE_MARKER_PREFIX)) return null;
  const id = url.slice(STORY_TEMPLATE_MARKER_PREFIX.length).trim();
  return getStoryTemplateById(id);
}
