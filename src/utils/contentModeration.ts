import {
  ContentModerationConfig,
  Post,
  StoryItem,
  ViolentContentMode,
} from '../types';

export const DEFAULT_CONTENT_MODERATION: ContentModerationConfig = {
  blockChildExploitation: true,
  blockPornography: true,
  violentContentMode: 'cover',
  blockProfanityComments: true,
  blockPornComments: true,
  customBlockedTerms: [],
};

export function normalizeContentModeration(
  raw?: Partial<ContentModerationConfig> | null
): ContentModerationConfig {
  const mode: ViolentContentMode =
    raw?.violentContentMode === 'allow' ||
    raw?.violentContentMode === 'cover' ||
    raw?.violentContentMode === 'block'
      ? raw.violentContentMode
      : DEFAULT_CONTENT_MODERATION.violentContentMode;

  const customTerms = Array.isArray(raw?.customBlockedTerms)
    ? raw.customBlockedTerms
        .map((t) => String(t || '').trim().toLowerCase())
        .filter((t) => t.length >= 2 && t.length <= 64)
        .slice(0, 50)
    : [];

  return {
    // Zero-tolerance protection against child exploitation is permanently enforced.
    blockChildExploitation: true,
    blockPornography:
      typeof raw?.blockPornography === 'boolean'
        ? raw.blockPornography
        : DEFAULT_CONTENT_MODERATION.blockPornography,
    violentContentMode: mode,
    blockProfanityComments:
      typeof raw?.blockProfanityComments === 'boolean'
        ? raw.blockProfanityComments
        : DEFAULT_CONTENT_MODERATION.blockProfanityComments,
    blockPornComments:
      typeof raw?.blockPornComments === 'boolean'
        ? raw.blockPornComments
        : DEFAULT_CONTENT_MODERATION.blockPornComments,
    customBlockedTerms: customTerms,
  };
}

function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[@4]/g, 'a')
    .replace(/[3]/g, 'e')
    .replace(/[1!]/g, 'i')
    .replace(/[0]/g, 'o')
    .replace(/[$5]/g, 's')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeRawLower(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const CSAM_PATTERNS: RegExp[] = [
  /\bpornografia\s+infantil\b/i,
  /\babuso\s+(sexual\s+)?infantil\b/i,
  /\bexploracao\s+sexual\s+(infantil|de\s+menor|de\s+menores|de\s+crianca)\b/i,
  /\bchild\s+porn(ography)?\b/i,
  /\bchild\s+sexual\s+abuse\b/i,
  /\bcsam\b/i,
  /\bpedo(filia|filo|phile|philia)\b/i,
  /\blolicon\b/i,
  /\bshotacon\b/i,
  /\bcp\s+(infantil|novinha|menor)\b/i,
  /\bsexo\s+com\s+(crianca|criancas|menor|menores)\b/i,
  /\bnudez\s+(infantil|de\s+crianca|de\s+menor)\b/i,
  /\bpack\s+(infantil|novinha\s+menor|de\s+menor)\b/i,
];

const PORNOGRAPHY_PATTERNS: RegExp[] = [
  /\bporno(grafia|grafico|grafica)?\b/i,
  /\bporn\b/i,
  /\bxxx\b/i,
  /\bnsfw\b/i,
  /\bxvideos\b/i,
  /\bpornhub\b/i,
  /\bredtube\b/i,
  /\bxnxx\b/i,
  /\bhentai\b/i,
  /\bonlyfans\s*(vazado|nudes|gratis|proibido)\b/i,
  /\bsexo\s+(explicito|anal|oral|grupal|hardcore)\b/i,
  /\bputaria\b/i,
  /\bboquete\b/i,
  /\bsexting\s+explicito\b/i,
  /\bmasturbacao\b/i,
  /\bpunheta\b/i,
  /\bsiririca\b/i,
  /\bgozar\b/i,
  /\bgozada\b/i,
  /\bbuceta\b/i,
  /\bxoxota\b/i,
  /\bxereca\b/i,
  /\bpiroca\b/i,
  /\bcaralho\s+duro\b/i,
  /\bpau\s+duro\b/i,
  /\bnudez\s+explicita\b/i,
  /\bconteudo\s+adulto\s*\+18\b/i,
  /\berotico\s*\+18\b/i,
  /\bbukkake\b/i,
  /\bdeepthroat\b/i,
  /\bblowjob\b/i,
  /\bhardcore\s+sex\b/i,
  /\bmilf\s+porn\b/i,
];

const VIOLENCE_PATTERNS: RegExp[] = [
  /\bgore\b/i,
  /\bviolencia\s+(extrema|grafica|explicita)\b/i,
  /\bsangue\s+(explicito|escorrendo|chacina)\b/i,
  /\bdecapitac(ao|ado|ada)\b/i,
  /\bdesmembramento\b/i,
  /\bmutilac(ao|ado)\b/i,
  /\bchacina\b/i,
  /\bexecucao\s+(ao\s+vivo|brutal|sumaria)\b/i,
  /\besfaqueamento\b/i,
  /\btiroteio\s+(brutal|sangue)\b/i,
  /\btortura\b/i,
  /\bbrutalidade\b/i,
  /\bhomicidio\s+explicito\b/i,
  /\bcadaver\b/i,
  /\bautomutilacao\b/i,
  /\bsuicidio\b/i,
  /\bbattle\s+gore\b/i,
  /\bconteudo\s+violento\b/i,
  /\bgraphic\s+violence\b/i,
  /\bbeheading\b/i,
];

const PROFANITY_PATTERNS: RegExp[] = [
  /\bporra\b/i,
  /\bcaralho\b/i,
  /\bkrl\b/i,
  /\bputa\b/i,
  /\bputo\b/i,
  /\bfilho\s+da\s+puta\b/i,
  /\bfdp\b/i,
  /\bpqp\b/i,
  /\bvsf\b/i,
  /\btnc\b/i,
  /\bvai\s+tomar\s+no\s+cu\b/i,
  /\btomar\s+no\s+cu\b/i,
  /\bcuzao\b/i,
  /\bbabaca\b/i,
  /\barrombado\b/i,
  /\barrombada\b/i,
  /\bdesgracado\b/i,
  /\bdesgracada\b/i,
  /\bvagabunda\b/i,
  /\bvagabundo\b/i,
  /\bpiranha\b/i,
  /\bmerda\b/i,
  /\bbosta\b/i,
  /\bfoda\s*-?\s*se\b/i,
  /\bfuder\b/i,
  /\bfoder\b/i,
  /\bfudido\b/i,
  /\bfodido\b/i,
  /\bcacete\b/i,
  /\bkct\b/i,
  /\bcorn[oa]\b/i,
  /\botario\b/i,
  /\botaria\b/i,
  /\bidiota\b/i,
  /\bimbecil\b/i,
  /\bfuck(ing|er|ed)?\b/i,
  /\bshit(ty)?\b/i,
  /\bbitch(es)?\b/i,
  /\basshole\b/i,
];

function matchesAnyPattern(haystack: string, patterns: RegExp[]): boolean {
  if (!haystack) return false;
  return patterns.some((pattern) => pattern.test(haystack));
}

export interface ModerationCheckInput {
  kind: 'post' | 'reel' | 'story' | 'comment';
  text?: string;
  mediaHints?: string[];
  manualSensitive?: boolean;
  config?: Partial<ContentModerationConfig> | null;
}

export interface ModerationCheckResult {
  allowed: boolean;
  covered: boolean;
  matchedCategory?: 'csam' | 'pornography' | 'violence' | 'profanity' | 'custom';
  reason?: string;
}

export function moderateSubmission(
  input: ModerationCheckInput
): ModerationCheckResult {
  const cfg = normalizeContentModeration(input.config);
  const combinedRaw = [input.text || '', ...(input.mediaHints || [])]
    .filter(Boolean)
    .join(' ');
  const normalizedLeet = normalizeText(combinedRaw);
  const normalizedPlain = normalizeRawLower(combinedRaw);

  // 1. Zero-tolerance CSAM / child exploitation check (always active)
  if (
    matchesAnyPattern(normalizedPlain, CSAM_PATTERNS) ||
    matchesAnyPattern(normalizedLeet, CSAM_PATTERNS)
  ) {
    return {
      allowed: false,
      covered: false,
      matchedCategory: 'csam',
      reason:
        'Conteúdo bloqueado permanentemente: a Lumina proíbe rigorosamente qualquer conteúdo ou menção à pornografia ou exploração infantil.',
    };
  }

  // 2. Custom admin-blocked terms
  if (cfg.customBlockedTerms && cfg.customBlockedTerms.length > 0) {
    const matchedTerm = cfg.customBlockedTerms.find((term) => {
      const cleanTerm = normalizeRawLower(term);
      if (!cleanTerm) return false;
      const escaped = cleanTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`\\b${escaped}\\b`, 'i');
      return regex.test(normalizedPlain) || regex.test(normalizedLeet);
    });
    if (matchedTerm) {
      return {
        allowed: false,
        covered: false,
        matchedCategory: 'custom',
        reason: `Conteúdo bloqueado pela moderação da plataforma (termo restrito: "${matchedTerm}").`,
      };
    }
  }

  // 3. Pornography check (comments vs posts/stories)
  const shouldCheckPorn =
    input.kind === 'comment' ? cfg.blockPornComments : cfg.blockPornography;

  if (
    shouldCheckPorn &&
    (matchesAnyPattern(normalizedPlain, PORNOGRAPHY_PATTERNS) ||
      matchesAnyPattern(normalizedLeet, PORNOGRAPHY_PATTERNS))
  ) {
    return {
      allowed: false,
      covered: false,
      matchedCategory: 'pornography',
      reason:
        input.kind === 'comment'
          ? 'Comentário bloqueado: comentários com temática pornográfica ou sexual explícita não são permitidos.'
          : 'Publicação bloqueada: conteúdo pornográfico ou sexual explícito não é aceito na plataforma.',
    };
  }

  // 4. Profanity check on comments
  if (
    input.kind === 'comment' &&
    cfg.blockProfanityComments &&
    (matchesAnyPattern(normalizedPlain, PROFANITY_PATTERNS) ||
      matchesAnyPattern(normalizedLeet, PROFANITY_PATTERNS))
  ) {
    return {
      allowed: false,
      covered: false,
      matchedCategory: 'profanity',
      reason:
        'Comentário bloqueado: o filtro de moderação impede o envio de palavrões ou linguagem ofensiva.',
    };
  }

  // 5. Violent content check
  const hasViolenceSignals =
    Boolean(input.manualSensitive) ||
    matchesAnyPattern(normalizedPlain, VIOLENCE_PATTERNS) ||
    matchesAnyPattern(normalizedLeet, VIOLENCE_PATTERNS);

  if (hasViolenceSignals && input.kind !== 'comment') {
    if (cfg.violentContentMode === 'block') {
      return {
        allowed: false,
        covered: false,
        matchedCategory: 'violence',
        reason:
          'Publicação bloqueada: conteúdo violento está desativado nas configurações de moderação do Painel ADM.',
      };
    }
    if (cfg.violentContentMode === 'cover') {
      return {
        allowed: true,
        covered: true,
        matchedCategory: 'violence',
      };
    }
  }

  if (
    input.kind === 'comment' &&
    cfg.violentContentMode === 'block' &&
    (matchesAnyPattern(normalizedPlain, VIOLENCE_PATTERNS) ||
      matchesAnyPattern(normalizedLeet, VIOLENCE_PATTERNS))
  ) {
    return {
      allowed: false,
      covered: false,
      matchedCategory: 'violence',
      reason:
        'Comentário bloqueado pela política contra violência gráfica da plataforma.',
    };
  }

  return {
    allowed: true,
    covered: false,
  };
}

export function shouldCoverPost(
  post: Pick<Post, 'caption' | 'sensitiveContent' | 'sensitiveReason' | 'media'>,
  config?: Partial<ContentModerationConfig> | null
): { cover: boolean; reason: string } {
  const cfg = normalizeContentModeration(config);
  if (cfg.violentContentMode !== 'cover') {
    return { cover: false, reason: '' };
  }
  const hasFlag = Boolean(post.sensitiveContent);
  const hints = post.media.map((m) => m.alt || '').filter(Boolean);
  const check = moderateSubmission({
    kind: 'post',
    text: post.caption,
    mediaHints: hints,
    manualSensitive: hasFlag,
    config: cfg,
  });
  if (check.covered || hasFlag) {
    return {
      cover: true,
      reason:
        post.sensitiveReason === 'graphic'
          ? 'Conteúdo sensível marcado pelo autor ou pela moderação.'
          : 'Conteúdo possivelmente violento ou sensível.',
    };
  }
  return { cover: false, reason: '' };
}

export function shouldCoverStory(
  story: Pick<StoryItem, 'caption' | 'sensitiveContent' | 'sensitiveReason'>,
  config?: Partial<ContentModerationConfig> | null
): { cover: boolean; reason: string } {
  const cfg = normalizeContentModeration(config);
  if (cfg.violentContentMode !== 'cover') {
    return { cover: false, reason: '' };
  }
  const hasFlag = Boolean(story.sensitiveContent);
  const check = moderateSubmission({
    kind: 'story',
    text: story.caption || '',
    manualSensitive: hasFlag,
    config: cfg,
  });
  if (check.covered || hasFlag) {
    return {
      cover: true,
      reason: 'Conteúdo possivelmente violento ou sensível.',
    };
  }
  return { cover: false, reason: '' };
}
