import {
  ALLOWED_MODELS,
  ALLOWED_NOTE_CATEGORIES,
  ALLOWED_NOTE_STATUSES,
  ALLOWED_ROLES,
  BLUEPRINT_LIMITS,
  type ChatRolePreset,
  type GeminiModelId,
  type NoteCategory,
  type NoteStatus,
} from '../types/app';

export function generateSafeId(prefix: string): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  const raw = `${prefix}_${randomPart}`.replace(/[^a-zA-Z0-9_-]/g, '');
  return raw.slice(0, BLUEPRINT_LIMITS.ID_MAX);
}

export function assertValidId(id: string, label: string): string {
  const trimmed = String(id || '').trim();
  if (
    trimmed.length < 1 ||
    trimmed.length > BLUEPRINT_LIMITS.ID_MAX ||
    !BLUEPRINT_LIMITS.ID_PATTERN.test(trimmed)
  ) {
    throw new Error(`Invalid ${label} format`);
  }
  return trimmed;
}

export function sanitizeString(value: string, maxLength: number, fallback = ''): string {
  const cleaned = String(value ?? '').trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, maxLength);
}

export function sanitizeModel(model: string): GeminiModelId {
  return (ALLOWED_MODELS as readonly string[]).includes(model)
    ? (model as GeminiModelId)
    : 'gemini-4-hydrogen';
}

export function sanitizeRole(role: string): ChatRolePreset {
  return (ALLOWED_ROLES as readonly string[]).includes(role)
    ? (role as ChatRolePreset)
    : 'general';
}

export function sanitizeNoteCategory(category: string): NoteCategory {
  return (ALLOWED_NOTE_CATEGORIES as readonly string[]).includes(category)
    ? (category as NoteCategory)
    : 'deployment';
}

export function sanitizeNoteStatus(status: string): NoteStatus {
  return (ALLOWED_NOTE_STATUSES as readonly string[]).includes(status)
    ? (status as NoteStatus)
    : 'open';
}

export function sanitizeNoteTags(rawTags: string[]): string[] {
  const deduped: string[] = [];
  for (const tag of rawTags) {
    const clean = String(tag || '')
      .trim()
      .slice(0, BLUEPRINT_LIMITS.NOTE_TAG_MAX_LEN);
    if (clean.length >= 1 && !deduped.includes(clean)) {
      deduped.push(clean);
    }
    if (deduped.length >= BLUEPRINT_LIMITS.NOTE_TAGS_MAX_ITEMS) {
      break;
    }
  }
  return deduped;
}
