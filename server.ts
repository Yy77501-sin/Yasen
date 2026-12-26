import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, type Content } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const ALLOWED_MODELS = new Set([
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
  'gemini-3.1-pro-preview',
]);

const ROLE_INSTRUCTIONS: Record<string, string> = {
  general: [
    'أنت مساعد VaultX Pro الذكي والمتخصص في إدارة بوتات تيليجرام للخدمات الرقمية (الأرقام الافتراضية، خدمات الرشق SMM، شحن الألعاب، وإدارة الحسابات).',
    'أجب دائماً باللغة العربية الواضحة والمهنية وبشكل مباشر ومنظم بدون حشو.',
    'ساعد المستخدم في صياغة رسائل الترحيب والدعم الفني، وتنظيم قوائم الأسعار، وحل المشاكل التشغيلية اليومية للبوت.',
  ].join('\n'),
  engineer: [
    'أنت مهندس برمجيات أول متخصص في بنية بوت VaultX Pro (Node.js، node-telegram-bot-api، Render.com، وواجهات برمجة التطبيقات لـ Grizzly SMS و HeroSMS و SMM API v2، و Firebase Firestore).',
    'عند تشخيص الأعطال (مثل أخطاء Polling، توقف السيرفر، فشل طلبات المزودين، أو قواعد الأمان)، قدم تحليلاً دقيقاً للأسباب الجذرية مع خطوات إصلاح عملية واضحة ومرتبة.',
    'التزم باللغة العربية الواضحة مع استخدام المصطلحات التقنية وأكواد البرمجة بدقة عند الحاجة.',
  ].join('\n'),
  growth: [
    'أنت مستشار نمو وتسويق تجاري متخصص في إطلاق وتوسيع متاجر وبوتات الخدمات الرقمية على تيليجرام.',
    'ساعد صاحب بوت VaultX Pro في تحديد هوامش الربح، تصميم باقات VIP، كتابة إعلانات جذابة لقنوات التفعيلات، وبناء خطط جذب العملاء والاحتفاظ بهم.',
    'قدم توصيات عملية قابلة للتنفيذ فوراً مع أمثلة واقعية باللغة العربية.',
  ].join('\n'),
};

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function mapGeminiError(error: unknown): { status: number; message: string } {
  const raw = error instanceof Error ? error.message : String(error ?? 'Unknown error');
  const lower = raw.toLowerCase();

  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403') || lower.includes('api key')) {
    return {
      status: 403,
      message: 'مفتاح Gemini API غير صالح أو غير مفعّل. يرجى التحقق من المفتاح في إعدادات الأسرار (Settings > Secrets).',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      message: 'تم تجاوز حد الاستخدام المسموح للنموذج حالياً. جرب نموذجاً أسرع مثل Flash Lite أو انتظر قليلاً ثم أعد المحاولة.',
    };
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 404,
      message: 'النموذج المحدد غير متاح حالياً. يرجى اختيار النموذج المتوازن (gemini-4-hydrogen) والمحاولة مجدداً.',
    };
  }
  return {
    status: 500,
    message: 'تعذر إتمام الرد من Gemini حالياً.',
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  // حد بسيط: 20 طلباً في الدقيقة لكل عنوان
  const hits = new Map<string, number[]>();
  app.post('/api/chat/stream', async (req, res) => {
    const ip = req.ip ?? 'unknown';
    const now = Date.now();
    const recent = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= 20) {
      res.status(429).json({ error: 'طلبات كثيرة، انتظر دقيقة ثم أعد المحاولة.' });
      return;
    }
    if (hits.size > 5000) hits.clear();
    hits.set(ip, [...recent, now]);

    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'لم يتم تهيئة مفتاح GEMINI_API_KEY على الخادم. يرجى إضافته في Settings > Secrets.',
      });
      return;
    }

    const body = req.body ?? {};
    const rawMessage = typeof body.message === 'string' ? body.message.trim() : '';
    const requestedModel = typeof body.model === 'string' ? body.model.trim() : 'gemini-4-hydrogen';
    const requestedRole = typeof body.rolePreset === 'string' ? body.rolePreset.trim() : 'general';
    const rawHistory = Array.isArray(body.history) ? body.history : [];

    if (!rawMessage || rawMessage.length > 12000) {
      res.status(400).json({ error: 'الرسالة مطلوبة ويجب ألا تتجاوز 12000 حرف.' });
      return;
    }

    const model = ALLOWED_MODELS.has(requestedModel) ? requestedModel : 'gemini-4-hydrogen';
    const systemInstruction = ROLE_INSTRUCTIONS[requestedRole] ?? ROLE_INSTRUCTIONS.general;

    const history: Content[] = rawHistory
      .slice(-30)
      .filter(
        (item: unknown): item is { sender: string; text: string } =>
          Boolean(item) &&
          typeof item === 'object' &&
          ((item as { sender?: unknown }).sender === 'user' || (item as { sender?: unknown }).sender === 'model') &&
          typeof (item as { text?: unknown }).text === 'string' &&
          (item as { text: string }).text.trim().length > 0
      )
      .map((item) => ({
        role: item.sender === 'user' ? 'user' : 'model',
        parts: [{ text: item.text.slice(0, 12000) }],
      }));

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    try {
      const chat = ai.chats.create({
        model,
        history,
        config: {
          systemInstruction,
        },
      });

      const streamResponse = await chat.sendMessageStream({
        message: rawMessage,
      });

      for await (const chunk of streamResponse) {
        const textChunk = chunk.text;
        if (textChunk) {
          res.write(`data: ${JSON.stringify({ chunk: textChunk })}\n\n`);
        }
      }

      res.write(`data: ${JSON.stringify({ done: true, model })}\n\n`);
      res.end();
    } catch (error) {
      const mapped = mapGeminiError(error);
      console.error('[api/chat/stream] Gemini error:', error);
      res.write(`data: ${JSON.stringify({ error: mapped.message, status: mapped.status })}\n\n`);
      res.end();
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[VaultX Pro Server] Running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((error) => {
  console.error('[VaultX Pro Server] Startup failed:', error);
  process.exit(1);
});
