import React, { useState } from 'react';
import {
  Check,
  Copy,
  CreditCard,
  Download,
  Layers,
  Radio,
  Server,
  Terminal,
  Zap,
} from 'lucide-react';

interface DeploymentField {
  label: string;
  value: string;
  note: string;
}

const RENDER_FIELDS: DeploymentField[] = [
  { label: 'Runtime / Language', value: 'Node', note: 'Node.js 20+' },
  { label: 'Root Directory', value: 'bot_files', note: 'اتركه فارغاً إذا كانت ملفات البوت في الجذر مباشرة' },
  { label: 'Build Command', value: 'npm install', note: 'تثبيت الحزم تلقائياً' },
  { label: 'Start Command', value: 'node src/index.js', note: 'يشغل البوت وخادم Health Check معاً' },
];

const CAPABILITIES = [
  {
    icon: CreditCard,
    title: 'شحن رصيد المدير الشخصي',
    meta: 'لوحة /admin · إدارة الرصيد',
    description:
      'إمكانية شحن رصيد حساب مدير البوت مباشرة بالروبل لتوزيع الرصيد وبيعه للمشترين يدوياً قبل أو بجانب بوابات الدفع الآلي.',
  },
  {
    icon: Radio,
    title: 'فحص المزودين والأرصدة الحية',
    meta: 'Grizzly SMS · HeroSMS · SMM v2',
    description:
      'فحص الاتصال المباشر بسيرفرات الأرقام ومواقع الرشق وقراءة الرصيد المتوفر الفعلي في كل مزود بضغطة زر مع توضيح سبب أي خطأ.',
  },
  {
    icon: Layers,
    title: 'سحب كافة خدمات الرشق بالعربية',
    meta: 'ترقيم صفحات · 0% إنجليزية',
    description:
      'سحب جميع خدمات مزودي الرشق ديناميكياً وتعريبها بالكامل مع عرض منظم بالصفحات وأزرار التنقل بين الأقسام.',
  },
  {
    icon: Zap,
    title: 'استقرار تشغيل 24/7 بدون انقطاع',
    meta: 'Heartbeat Supervisor · HTTP Keep-Alive',
    description:
      'مراقب اتصال تلقائي يعيد تنشيط الـ Polling فور أي انقطاع، مع ربط منفذ الويب تلقائياً لمنع توقف الخدمة على Render.',
  },
];

export function BotOverviewView() {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-10">
      {/* Header Summary */}
      <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-8 border-b border-slate-800">
        <div className="space-y-2 max-w-2xl">
          <p className="text-xs text-slate-400">
            VaultX Pro · بوت تيليجرام للخدمات الرقمية · Render.com &amp; Node.js
          </p>
          <h2 className="text-2xl font-bold text-white tracking-tight text-balance">
            مركز تشغيل وإدارة حزمة البوت التجاري
          </h2>
          <p className="text-sm text-slate-300 leading-relaxed">
            كافة أوامر التشغيل والنشر على Render، وأزرار الإدارة في تيليجرام، وحزمة الكود الجاهزة للتنزيل والتشغيل المباشر.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <a
            href="/bot_code.zip"
            download="vaultx_bot_pro.zip"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" />
            <span>تحميل حزمة البوت (ZIP)</span>
          </a>
        </div>
      </section>

      {/* Capabilities Grid — Single Elevation, Zero Pills */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between">
          <h3 className="text-base font-bold text-white">قدرات النظام المفعّلة</h3>
          <span className="text-xs text-slate-400 font-mono tabular-nums">4 وحدات رئيسية</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {CAPABILITIES.map((cap) => {
            const Icon = cap.icon;
            return (
              <div
                key={cap.title}
                className="p-5 rounded-xl bg-slate-900 border border-slate-800 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <Icon className="w-4 h-4 text-emerald-400 shrink-0" />
                    <h4 className="text-sm font-bold text-white">{cap.title}</h4>
                  </div>
                </div>
                <p className="text-xs text-slate-400">{cap.meta}</p>
                <p className="text-sm text-slate-300 leading-relaxed">{cap.description}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Render.com Deployment Reference Table */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Server className="w-4 h-4 text-emerald-400" />
          <h3 className="text-base font-bold text-white">أوامر التسجيل والتشغيل على Render.com</h3>
        </div>

        <div className="rounded-xl bg-slate-900 border border-slate-800 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-xs text-slate-400">
                  <th className="py-3 px-4 font-semibold">الحقل في Render</th>
                  <th className="py-3 px-4 font-semibold">القيمة المطلوبة</th>
                  <th className="py-3 px-4 font-semibold">ملاحظة</th>
                  <th className="py-3 px-4 font-semibold text-left">نسخ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 text-sm">
                {RENDER_FIELDS.map((row) => (
                  <tr key={row.label} className="hover:bg-slate-800/30 transition-colors">
                    <td className="py-3 px-4 text-slate-300 font-medium whitespace-nowrap" dir="ltr">
                      {row.label}
                    </td>
                    <td className="py-3 px-4 font-mono text-emerald-400 whitespace-nowrap" dir="ltr">
                      {row.value}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-400">{row.note}</td>
                    <td className="py-3 px-4 text-left">
                      <button
                        type="button"
                        onClick={() => void handleCopy(row.label, row.value)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs text-slate-300 hover:text-white hover:bg-slate-800 transition-colors whitespace-nowrap"
                        aria-label={`نسخ ${row.label}`}
                      >
                        {copiedKey === row.label ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                            <span>تم النسخ</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>نسخ</span>
                          </>
                        )}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Quick Operations Commands */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Terminal className="w-4 h-4 text-emerald-400" />
          <h3 className="text-base font-bold text-white">خطوات الإدارة اليومية</h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-5 rounded-xl bg-slate-900 border border-slate-800 space-y-2">
            <p className="text-xs font-mono text-slate-400 tabular-nums">01 · التشغيل المحلي</p>
            <h4 className="text-sm font-bold text-white">بدء خادم البوت</h4>
            <p className="text-xs text-slate-400 leading-relaxed">
              من مجلد حزمة البوت شغّل الأمر التالي مباشرة:
            </p>
            <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 font-mono text-xs text-slate-200 select-all" dir="ltr">
              cd bot_files &amp;&amp; npm start
            </div>
          </div>

          <div className="p-5 rounded-xl bg-slate-900 border border-slate-800 space-y-2">
            <p className="text-xs font-mono text-slate-400 tabular-nums">02 · لوحة الإدارة</p>
            <h4 className="text-sm font-bold text-white">شحن رصيد المدير</h4>
            <p className="text-xs text-slate-400 leading-relaxed">
              أرسل <code className="font-mono text-slate-200">/admin</code> في البوت ثم اختر زر شحن الرصيد وأدخل المبلغ بالروبل.
            </p>
            <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 font-mono text-xs text-emerald-300">
              شحن رصيدي (المدير)
            </div>
          </div>

          <div className="p-5 rounded-xl bg-slate-900 border border-slate-800 space-y-2">
            <p className="text-xs font-mono text-slate-400 tabular-nums">03 · فحص الاتصال</p>
            <h4 className="text-sm font-bold text-white">التحقق من أرصدة المزودين</h4>
            <p className="text-xs text-slate-400 leading-relaxed">
              تأكد من رصيد موقع الرشق ومزودي الأرقام قبل تلقي طلبات العملاء عبر الزر:
            </p>
            <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 font-mono text-xs text-amber-300">
              فحص المزودين والأرصدة
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
