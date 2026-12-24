import type { Timestamp } from 'firebase/firestore';

export type GeminiModelId =
  | 'gemini-4-hydrogen'
  | 'gemini-3.1-flash-lite'
  | 'gemini-3.1-pro-preview';

export type ChatRolePreset = 'general' | 'engineer' | 'growth';

export type NoteCategory = 'deployment' | 'providers' | 'pricing' | 'support';
export type NoteStatus = 'open' | 'in_progress' | 'completed';
export type ConversationStatus = 'active' | 'archived';

export const ALLOWED_MODELS: readonly GeminiModelId[] = [
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
  'gemini-3.1-pro-preview',
] as const;

export const ALLOWED_ROLES: readonly ChatRolePreset[] = [
  'general',
  'engineer',
  'growth',
] as const;

export const ALLOWED_NOTE_CATEGORIES: readonly NoteCategory[] = [
  'deployment',
  'providers',
  'pricing',
  'support',
] as const;

export const ALLOWED_NOTE_STATUSES: readonly NoteStatus[] = [
  'open',
  'in_progress',
  'completed',
] as const;

/**
 * Verbatim constants synchronized with firebase-blueprint.json & firestore.rules
 */
export const BLUEPRINT_LIMITS = {
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  ID_MAX: 128,
  DISPLAY_NAME_MAX: 100,
  EMAIL_MAX: 254,
  PHOTO_URL_MAX: 500,
  CONVERSATION_TITLE_MAX: 120,
  MESSAGE_TEXT_MAX: 12000,
  MESSAGE_COUNT_MAX: 5000,
  NOTE_TITLE_MAX: 120,
  NOTE_CONTENT_MAX: 2000,
  NOTE_TAGS_MAX_ITEMS: 5,
  NOTE_TAG_MAX_LEN: 32,
} as const;

export interface ModelOption {
  id: GeminiModelId;
  label: string;
  shortLabel: string;
  description: string;
}

export const MODEL_OPTIONS: ModelOption[] = [
  {
    id: 'gemini-4-hydrogen',
    label: 'متوازن · مهام عامة',
    shortLabel: 'متوازن',
    description: 'الأفضل للمحادثات اليومية وإدارة البوت وصياغة المحتوى',
  },
  {
    id: 'gemini-3.1-flash-lite',
    label: 'سريع · Flash Lite',
    shortLabel: 'سريع',
    description: 'استجابة فورية للمهام السريعة والردود المختصرة',
  },
  {
    id: 'gemini-3.1-pro-preview',
    label: 'متقدم · 3.1 Pro',
    shortLabel: 'تحليل متقدم',
    description: 'للمهام المعقدة وتشخيص الأعطال والتخطيط المعماري',
  },
];

export interface RoleOption {
  id: ChatRolePreset;
  label: string;
  shortLabel: string;
  description: string;
  starters: string[];
}

export const ROLE_OPTIONS: RoleOption[] = [
  {
    id: 'general',
    label: 'مساعد VaultX العام',
    shortLabel: 'مساعد عام',
    description: 'إدارة خدمات الأرقام والرشق وصياغة ردود الدعم الفني',
    starters: [
      'اكتب رسالة ترحيب احترافية لقناة تفعيلات VaultX Pro على تيليجرام',
      'اقترح سياسة واضحة للتعويض عند فشل وصول كود التفعيل للعميل',
      'كيف أنظم قائمة الأسعار بين الأرقام الافتراضية وخدمات الرشق؟',
      'صغ رداً سريعاً للعميل عند ظهور خطأ أن الرابط خاص في طلبات الرشق',
    ],
  },
  {
    id: 'engineer',
    label: 'مهندس البوت والـ API',
    shortLabel: 'مهندس البوت',
    description: 'تشخيص أعطال Render و Polling ومزودي SMM و Grizzly SMS',
    starters: [
      'كيف أتأكد من أن بوت تيليجرام يعمل 24/7 على Render بدون خطأ 409 Conflict؟',
      'ما أسباب فشل طلبات SMM API وكيف أفحص رصيد المزود وحالة الطلبات؟',
      'راجع خطوات ربط أكثر من مزود أرقام افتراضية (Grizzly و HeroSMS) بأمان',
      'ما أفضل طريقة لعمل نسخ احتياطي دوري لبيانات المستخدمين والمعاملات؟',
    ],
  },
  {
    id: 'growth',
    label: 'خبير النمو التجاري',
    shortLabel: 'خبير النمو',
    description: 'استراتيجيات التسعير وباقات VIP وحملات إطلاق البوت',
    starters: [
      'ضع خطة إطلاق تجارية لمدة 7 أيام لبوت VaultX Pro لجذب أول 200 عميل',
      'اقترح هيكل هامش ربح مناسب لخدمات الرشق والأرقام الافتراضية بالروبل والدولار',
      'صمم نظام مستويات VIP ومكافآت إحالة يحفّز المشترين على الشحن المتكرر',
      'اكتب 3 إعلانات قصيرة ومقنعة لنشر البوت في مجموعات وقنوات تيليجرام',
    ],
  },
];

export const NOTE_CATEGORY_LABELS: Record<NoteCategory, string> = {
  deployment: 'التشغيل والاستضافة',
  providers: 'المزودون والـ API',
  pricing: 'التسعير والأرباح',
  support: 'الدعم والعملاء',
};

export const NOTE_STATUS_LABELS: Record<NoteStatus, string> = {
  open: 'مفتوحة',
  in_progress: 'قيد التنفيذ',
  completed: 'مكتملة',
};

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  preferredModel: GeminiModelId;
  preferredRole: ChatRolePreset;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface Conversation {
  id: string;
  userId: string;
  title: string;
  rolePreset: ChatRolePreset;
  model: GeminiModelId;
  messageCount: number;
  status: ConversationStatus;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  userId: string;
  sender: 'user' | 'model';
  text: string;
  model: GeminiModelId;
  createdAt: Timestamp | null;
}

export interface BotNote {
  id: string;
  userId: string;
  title: string;
  category: NoteCategory;
  content: string;
  tags: string[];
  status: NoteStatus;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}
