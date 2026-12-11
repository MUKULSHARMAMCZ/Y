export const ALLOWED_EXPRESSION_PRINCIPLES = [
  'Political discussions, civic debate, and electoral commentary',
  'Controversial, dissenting, and unpopular viewpoints',
  'Criticism of governments, public institutions, corporations, and public figures',
  'Open philosophical, social, and cultural disagreements',
  'Dark humour, satire, and parody clearly distinct from credible threats',
  'Strong language and blunt rhetoric without targeted violence',
  'Criticism of religions, belief systems, and ideologies',
  'Documentary, journalistic, and artistic images and videos that contain no nudity',
] as const;

export const PROHIBITED_CATEGORIES = [
  {
    code: 'CSAM_EXPLOITATION',
    label: 'CSAM & Child Exploitation',
    priority: 'CRITICAL_LEGAL' as const,
    clause: 'Policy §1.1 — Zero Tolerance for CSAM / Child Sexual Exploitation',
    description:
      'Child sexual abuse material, sexualization of minors, or any form of child exploitation. Subject to immediate removal, permanent ban, evidence preservation, and mandatory legal reporting.',
  },
  {
    code: 'MINOR_GROOMING',
    label: 'Grooming / Solicitation of Minors',
    priority: 'CRITICAL_LEGAL' as const,
    clause: 'Policy §1.2 — Prohibition on Grooming & Solicitation Involving Minors',
    description:
      'Grooming, predatory solicitation, or coercive contact directed at minors. Subject to immediate escalation and legal reporting.',
  },
  {
    code: 'EXPLICIT_NSFW',
    label: 'Nudity, Pornography & Sexual Content',
    priority: 'HIGH' as const,
    clause: 'Policy §1.3 — Prohibition on All Nudity and Sexual Content',
    description:
      'Any nudity, including artistic, documentary, or partial nudity, as well as pornography and sexually explicit or suggestive media.',
  },
  {
    code: 'NCII',
    label: 'Non-Consensual Intimate Imagery',
    priority: 'CRITICAL_LEGAL' as const,
    clause: 'Policy §1.4 — Non-Consensual Intimate Imagery & Sexual Exploitation',
    description:
      'Distribution or threatened distribution of intimate imagery without consent, or sexual exploitation.',
  },
  {
    code: 'CREDIBLE_VIOLENCE_THREAT',
    label: 'Credible Threats & Targeted Incitement',
    priority: 'HIGH' as const,
    clause: 'Policy §1.5 — Credible Threats & Targeted Incitement to Violence',
    description:
      'Specific, credible threats of physical harm or direct incitement to imminent violence against identifiable individuals or groups.',
  },
  {
    code: 'ILLEGAL_CONTENT',
    label: 'Legally Prohibited Content',
    priority: 'HIGH' as const,
    clause: 'Policy §1.6 — Content Legally Required to be Prohibited',
    description:
      'Content the platform is legally obligated to remove under applicable statutory law.',
  },
  {
    code: 'IMPERSONATION_SPAM',
    label: 'Deceptive Impersonation / Coordinated Spam',
    priority: 'NORMAL' as const,
    clause: 'Policy §1.7 — Account Integrity & Anti-Impersonation',
    description:
      'Fraudulent impersonation designed to deceive or automated spam flooding.',
  },
  {
    code: 'OTHER',
    label: 'Other Policy Inquiry',
    priority: 'NORMAL' as const,
    clause: 'Policy §1.8 — General Human Review Request',
    description:
      'General report reviewed strictly against published policy; unpopular opinions are never sanctioned.',
  },
] as const;

export type ReportCategoryCode = (typeof PROHIBITED_CATEGORIES)[number]['code'];

export type UserRole = 'USER' | 'MODERATOR' | 'ADMIN';
export type AccountStatus =
  | 'ACTIVE'
  | 'WARNED'
  | 'RESTRICTED'
  | 'SUSPENDED'
  | 'BANNED'
  | 'DELETED';

export type ModerationActionType =
  | 'NO_VIOLATION'
  | 'CONTENT_WARNING'
  | 'CONTENT_REMOVAL'
  | 'ACCOUNT_WARNING'
  | 'TEMP_RESTRICTION'
  | 'TEMP_SUSPENSION'
  | 'PERMANENT_BAN'
  | 'LEGAL_ESCALATION'
  | 'RESTORE_ACCOUNT';

export function getReportPriority(
  category: ReportCategoryCode
): 'CRITICAL_LEGAL' | 'HIGH' | 'NORMAL' {
  const found = PROHIBITED_CATEGORIES.find((c) => c.code === category);
  return found?.priority ?? 'NORMAL';
}

export function canPerformModerationAction(
  actorRole: UserRole,
  targetRole: UserRole,
  actionType: ModerationActionType
): { allowed: boolean; reason?: string } {
  if (actorRole === 'USER') {
    return { allowed: false, reason: 'Ordinary users cannot perform moderation actions.' };
  }
  if (actorRole === 'MODERATOR' && (targetRole === 'ADMIN' || targetRole === 'MODERATOR')) {
    return {
      allowed: false,
      reason: 'Moderators cannot moderate peer moderators or administrators.',
    };
  }
  if (
    actorRole === 'MODERATOR' &&
    actionType === 'PERMANENT_BAN' &&
    targetRole !== 'USER'
  ) {
    return { allowed: false, reason: 'Only administrators may permanently ban privileged accounts.' };
  }
  return { allowed: true };
}

export function canUserCreateContent(
  status: AccountStatus,
  suspendedUntil: Date | null | undefined,
  now = new Date()
): { allowed: boolean; reason?: string } {
  if (status === 'DELETED') {
    return { allowed: false, reason: 'This account has been deleted.' };
  }
  if (status === 'BANNED') {
    return {
      allowed: false,
      reason: 'This account is permanently banned for a severe policy violation.',
    };
  }
  if (status === 'SUSPENDED') {
    if (!suspendedUntil || suspendedUntil > now) {
      return {
        allowed: false,
        reason: suspendedUntil
          ? `Your account is temporarily suspended until ${suspendedUntil.toISOString()}. You may submit an appeal.`
          : 'Your account is suspended. You may submit an appeal.',
      };
    }
  }
  if (status === 'RESTRICTED') {
    if (!suspendedUntil || suspendedUntil > now) {
      return {
        allowed: false,
        reason: 'Your account is temporarily restricted from publishing new posts.',
      };
    }
  }
  return { allowed: true };
}

export const MAX_POST_LENGTH = 1000;
export const MAX_BIO_LENGTH = 280;

export function validatePostContent(
  content: string,
  hasMedia = false
): { valid: boolean; sanitized: string; error?: string } {
  const trimmed = content.trim();
  if (!trimmed && !hasMedia) {
    return {
      valid: false,
      sanitized: '',
      error: 'Post cannot be empty unless media is attached.',
    };
  }
  if (trimmed.length > MAX_POST_LENGTH) {
    return {
      valid: false,
      sanitized: trimmed,
      error: `Post exceeds the ${MAX_POST_LENGTH}-character limit.`,
    };
  }
  return { valid: true, sanitized: trimmed };
}

export function extractHashtags(content: string): string[] {
  const matches = content.match(/#([a-zA-Z0-9_]{2,40})/g) || [];
  const unique = new Set<string>();
  for (const raw of matches) {
    unique.add(raw.slice(1).toLowerCase());
  }
  return Array.from(unique).slice(0, 10);
}

export function extractMentions(content: string): string[] {
  const matches = content.match(/(?:^|\s)@([a-zA-Z0-9_]{3,30})/g) || [];
  const unique = new Set<string>();
  for (const raw of matches) {
    unique.add(raw.trim().slice(1).toLowerCase());
  }
  return Array.from(unique).slice(0, 10);
}

// SSRF-safe public URL extractor for lightweight link metadata previews
export function extractSafePublicUrl(content: string): string | null {
  const match = content.match(/https?:\/\/[^\s<>"{}|\\^`[\]]+/i);
  if (!match) return null;
  try {
    const parsed = new URL(match[0]);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase();
    // Block localhost, loopback, private IPv4/IPv6, link-local / cloud metadata IPs
    if (
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      /^fc00:|^fe80:/i.test(host)
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function validateUsername(username: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const normalized = username.trim().toLowerCase();
  if (!/^[a-z0-9_]{3,24}$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Username must be 3–24 characters using lowercase letters, numbers, or underscores.',
    };
  }
  const reserved = new Set([
    'admin',
    'administrator',
    'moderator',
    'system',
    'support',
    'auth',
    'api',
    'settings',
    'search',
    'notifications',
    'moderation',
    'policy',
    'bookmarks',
  ]);
  if (reserved.has(normalized)) {
    return { valid: false, normalized, error: 'This username is reserved.' };
  }
  return { valid: true, normalized };
}
