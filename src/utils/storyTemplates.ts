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
    id: 'clean',
    label: 'Clássico',
    cardClass:
      'bg-zinc-50 border border-zinc-200/90 dark:bg-zinc-900/80 dark:border-zinc-800',
    textClass: 'text-zinc-900 dark:text-zinc-100',
    mutedClass: 'text-zinc-500 dark:text-zinc-400',
    swatchClass: 'bg-zinc-100 border border-zinc-300 dark:bg-zinc-800 dark:border-zinc-600',
  },
  {
    id: 'warm',
    label: 'Âmbar',
    cardClass:
      'bg-gradient-to-br from-amber-50 via-orange-50 to-rose-50 border border-amber-200/80 dark:from-amber-950/60 dark:via-orange-950/50 dark:to-zinc-950 dark:border-amber-800/50',
    textClass: 'text-zinc-900 dark:text-amber-50',
    mutedClass: 'text-amber-800/70 dark:text-amber-200/70',
    swatchClass: 'bg-gradient-to-br from-amber-200 to-orange-200',
  },
  {
    id: 'sky',
    label: 'Céu',
    cardClass:
      'bg-gradient-to-br from-sky-50 via-blue-50 to-indigo-50 border border-sky-200/80 dark:from-sky-950/60 dark:via-blue-950/50 dark:to-zinc-950 dark:border-sky-800/50',
    textClass: 'text-zinc-900 dark:text-sky-50',
    mutedClass: 'text-sky-800/70 dark:text-sky-200/70',
    swatchClass: 'bg-gradient-to-br from-sky-400 to-indigo-500',
  },
  {
    id: 'emerald',
    label: 'Verde',
    cardClass:
      'bg-gradient-to-br from-emerald-50 via-teal-50 to-cyan-50 border border-emerald-200/80 dark:from-emerald-950/60 dark:via-teal-950/50 dark:to-zinc-950 dark:border-emerald-800/50',
    textClass: 'text-zinc-900 dark:text-emerald-50',
    mutedClass: 'text-emerald-800/70 dark:text-emerald-200/70',
    swatchClass: 'bg-gradient-to-br from-emerald-400 to-teal-500',
  },
  {
    id: 'rose',
    label: 'Rosa',
    cardClass:
      'bg-gradient-to-br from-rose-50 via-pink-50 to-fuchsia-50 border border-rose-200/80 dark:from-rose-950/60 dark:via-pink-950/50 dark:to-zinc-950 dark:border-rose-800/50',
    textClass: 'text-zinc-900 dark:text-rose-50',
    mutedClass: 'text-rose-800/70 dark:text-rose-200/70',
    swatchClass: 'bg-gradient-to-br from-rose-400 to-pink-500',
  },
  {
    id: 'slate',
    label: 'Noturno',
    cardClass:
      'bg-gradient-to-br from-zinc-900 via-zinc-950 to-slate-900 border border-zinc-800',
    textClass: 'text-white',
    mutedClass: 'text-zinc-400',
    swatchClass: 'bg-zinc-900 border border-zinc-700',
  },
];

export const VALID_TEXT_POST_STYLES: ReadonlySet<TextPostStyle> = new Set([
  'clean',
  'warm',
  'slate',
  'rose',
  'emerald',
  'sky',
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
