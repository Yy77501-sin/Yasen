import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';
import { ensureUserProfile, updateUserPreferences } from '../services/firestoreService';
import type { ChatRolePreset, GeminiModelId, UserProfile } from '../types/app';

interface FirebaseContextValue {
  user: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  authBusy: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  savePreferences: (prefs: {
    preferredModel?: GeminiModelId;
    preferredRole?: ChatRolePreset;
  }) => Promise<void>;
  clearAuthError: () => void;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

export function FirebaseProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      if (!active) return;
      setUser(nextUser);

      if (!nextUser) {
        setProfile(null);
        setAuthReady(true);
        return;
      }

      try {
        const synced = await ensureUserProfile({
          uid: nextUser.uid,
          displayName: nextUser.displayName || nextUser.email?.split('@')[0] || 'مستخدم VaultX',
          email: nextUser.email || 'user@vaultx.app',
          photoURL: nextUser.photoURL || '',
        });
        if (active) {
          setProfile(synced);
          setAuthError(null);
        }
      } catch (err) {
        console.error('[FirebaseProvider] Failed to sync profile:', err);
        if (active) {
          setAuthError('تم تسجيل الدخول ولكن تعذر مزامنة ملف الحساب مع قاعدة البيانات حالياً.');
        }
      } finally {
        if (active) {
          setAuthReady(true);
        }
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const code = (error as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user') {
        setAuthError('تم إغلاق نافذة تسجيل الدخول قبل إتمام العملية.');
      } else if (code === 'auth/popup-blocked') {
        setAuthError('حظر المتصفح النافذة المنبثقة لتسجيل الدخول. يرجى السماح بالنوافذ المنبثقة لهذا الموقع.');
      } else {
        setAuthError('تعذر تسجيل الدخول عبر جوجل حالياً. حاول مرة أخرى.');
      }
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await signOut(auth);
      setProfile(null);
    } catch {
      setAuthError('تعذر تسجيل الخروج حالياً.');
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const savePreferences = useCallback(
    async (prefs: { preferredModel?: GeminiModelId; preferredRole?: ChatRolePreset }) => {
      if (!user) return;
      try {
        await updateUserPreferences(user.uid, prefs);
        setProfile((prev) =>
          prev
            ? {
                ...prev,
                preferredModel: prefs.preferredModel ?? prev.preferredModel,
                preferredRole: prefs.preferredRole ?? prev.preferredRole,
              }
            : prev
        );
      } catch (err) {
        console.error('[FirebaseProvider] Failed to save preferences:', err);
      }
    },
    [user]
  );

  const clearAuthError = useCallback(() => setAuthError(null), []);

  return (
    <FirebaseContext.Provider
      value={{
        user,
        profile,
        authReady,
        authBusy,
        authError,
        signInWithGoogle,
        signOutUser,
        savePreferences,
        clearAuthError,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
}

export function useFirebase(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebase must be used inside FirebaseProvider');
  }
  return ctx;
}
