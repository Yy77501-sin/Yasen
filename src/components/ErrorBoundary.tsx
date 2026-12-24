import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { FIREBASE_CONFIG_META, type FirestoreErrorInfo } from '../lib/firebase';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  parsedFirestore: FirestoreErrorInfo | null;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      parsedFirestore: null,
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let parsedFirestore: FirestoreErrorInfo | null = null;
    try {
      const maybe = JSON.parse(error.message) as FirestoreErrorInfo;
      if (maybe && typeof maybe === 'object' && 'operationType' in maybe) {
        parsedFirestore = maybe;
      }
    } catch {
      parsedFirestore = null;
    }

    return {
      hasError: true,
      errorMessage: parsedFirestore?.error || error.message || 'حدث خطأ غير متوقع.',
      parsedFirestore,
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[ErrorBoundary]', error, info.componentStack);
  }

  handleReset = () => {
    this.setState({ hasError: false, errorMessage: '', parsedFirestore: null });
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isQuota = this.state.errorMessage.toLowerCase().includes('quota exceeded');
    const isDailyReadQuota = this.state.errorMessage.includes(
      "Free daily read units per project (free tier database)"
    );
    const upgradeUrl = `https://console.firebase.google.com/project/${FIREBASE_CONFIG_META.projectId}/firestore/databases/${FIREBASE_CONFIG_META.firestoreDatabaseId}/data?openUpgradeDialog=true`;

    return (
      <div
        dir="rtl"
        className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6"
      >
        <div className="max-w-lg w-full bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-3 text-rose-400">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <h1 className="text-base font-bold text-white">تعذر إتمام العملية</h1>
          </div>

          <p className="text-sm text-slate-300 leading-relaxed">
            {isQuota
              ? 'تم بلوغ حد الاستخدام اليومي المجاني لقاعدة بيانات Firestore. سيعاد تعيين الحصة تلقائياً في اليوم التالي.'
              : 'حدث خطأ أثناء الاتصال بالبيانات أو الصلاحيات. يمكنك إعادة تحميل الصفحة للمتابعة.'}
          </p>

          {isDailyReadQuota && (
            <a
              href={upgradeUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-block text-xs text-emerald-400 underline hover:text-emerald-300"
            >
              ترقية خطة قاعدة البيانات عبر Firebase Console
            </a>
          )}

          <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 font-mono text-xs text-slate-400 break-words" dir="ltr">
            {this.state.parsedFirestore
              ? `${this.state.parsedFirestore.operationType.toUpperCase()} ${this.state.parsedFirestore.path || ''} — ${this.state.parsedFirestore.error}`
              : this.state.errorMessage}
          </div>

          <button
            type="button"
            onClick={this.handleReset}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition-colors whitespace-nowrap"
          >
            <RefreshCw className="w-4 h-4" />
            <span>إعادة تحميل التطبيق</span>
          </button>
        </div>
      </div>
    );
  }
}
