import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  assertValidId,
  generateSafeId,
  sanitizeModel,
  sanitizeNoteCategory,
  sanitizeNoteStatus,
  sanitizeNoteTags,
  sanitizeRole,
  sanitizeString,
} from '../lib/firestoreValidation';
import {
  BLUEPRINT_LIMITS,
  type BotNote,
  type ChatMessage,
  type ChatRolePreset,
  type Conversation,
  type GeminiModelId,
  type NoteCategory,
  type NoteStatus,
  type UserProfile,
} from '../types/app';

function toMillis(ts: Timestamp | null | undefined): number {
  if (!ts) return Date.now();
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  return 0;
}

export async function ensureUserProfile(params: {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
}): Promise<UserProfile> {
  const uid = assertValidId(params.uid, 'uid');
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);

  const displayName = sanitizeString(params.displayName, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX, 'مستخدم VaultX');
  const email = sanitizeString(params.email, BLUEPRINT_LIMITS.EMAIL_MAX, 'user@vaultx.app');
  const photoURL = sanitizeString(params.photoURL || '', BLUEPRINT_LIMITS.PHOTO_URL_MAX, '');

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const payload = {
        uid,
        displayName,
        email,
        photoURL,
        preferredModel: 'gemini-4-hydrogen' as GeminiModelId,
        preferredRole: 'general' as ChatRolePreset,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, payload);
      return {
        ...payload,
        createdAt: null,
        updatedAt: null,
      };
    }

    const existing = snap.data() as UserProfile;
    await updateDoc(ref, {
      displayName,
      email,
      photoURL,
      updatedAt: serverTimestamp(),
    });

    return {
      ...existing,
      displayName,
      email,
      photoURL,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserPreferences(
  uid: string,
  prefs: { preferredModel?: GeminiModelId; preferredRole?: ChatRolePreset }
): Promise<void> {
  const safeUid = assertValidId(uid, 'uid');
  const path = `users/${safeUid}`;
  const updates: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (prefs.preferredModel) {
    updates.preferredModel = sanitizeModel(prefs.preferredModel);
  }
  if (prefs.preferredRole) {
    updates.preferredRole = sanitizeRole(prefs.preferredRole);
  }

  try {
    await updateDoc(doc(db, 'users', safeUid), updates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeToConversations(
  uid: string,
  onData: (conversations: Conversation[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const safeUid = assertValidId(uid, 'uid');
  const path = `users/${safeUid}/conversations`;
  const q = query(collection(db, 'users', safeUid, 'conversations'), where('userId', '==', safeUid));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: Conversation[] = snapshot.docs.map((d) => d.data() as Conversation);
      items.sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function createConversation(
  uid: string,
  params: { title: string; model: GeminiModelId; rolePreset: ChatRolePreset }
): Promise<Conversation> {
  const safeUid = assertValidId(uid, 'uid');
  const conversationId = generateSafeId('conv');
  const path = `users/${safeUid}/conversations/${conversationId}`;

  const title = sanitizeString(params.title, BLUEPRINT_LIMITS.CONVERSATION_TITLE_MAX, 'محادثة جديدة');
  const model = sanitizeModel(params.model);
  const rolePreset = sanitizeRole(params.rolePreset);

  const payload = {
    id: conversationId,
    userId: safeUid,
    title,
    rolePreset,
    model,
    messageCount: 0,
    status: 'active' as const,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', safeUid, 'conversations', conversationId), payload);
    return {
      ...payload,
      createdAt: null,
      updatedAt: null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateConversationConfig(
  uid: string,
  conversationId: string,
  updates: { title?: string; model?: GeminiModelId; rolePreset?: ChatRolePreset }
): Promise<void> {
  const safeUid = assertValidId(uid, 'uid');
  const safeConvId = assertValidId(conversationId, 'conversationId');
  const path = `users/${safeUid}/conversations/${safeConvId}`;

  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (updates.title !== undefined) {
    payload.title = sanitizeString(updates.title, BLUEPRINT_LIMITS.CONVERSATION_TITLE_MAX, 'محادثة');
  }
  if (updates.model !== undefined) {
    payload.model = sanitizeModel(updates.model);
  }
  if (updates.rolePreset !== undefined) {
    payload.rolePreset = sanitizeRole(updates.rolePreset);
  }

  try {
    await updateDoc(doc(db, 'users', safeUid, 'conversations', safeConvId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function archiveConversation(uid: string, conversationId: string): Promise<void> {
  const safeUid = assertValidId(uid, 'uid');
  const safeConvId = assertValidId(conversationId, 'conversationId');
  const path = `users/${safeUid}/conversations/${safeConvId}`;

  try {
    await updateDoc(doc(db, 'users', safeUid, 'conversations', safeConvId), {
      status: 'archived',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteConversationWithMessages(uid: string, conversationId: string): Promise<void> {
  const safeUid = assertValidId(uid, 'uid');
  const safeConvId = assertValidId(conversationId, 'conversationId');
  const convPath = `users/${safeUid}/conversations/${safeConvId}`;

  try {
    const msgsQuery = query(
      collection(db, 'users', safeUid, 'conversations', safeConvId, 'messages'),
      where('userId', '==', safeUid),
      where('conversationId', '==', safeConvId)
    );
    const msgsSnap = await getDocs(msgsQuery);
    const batch = writeBatch(db);
    msgsSnap.docs.forEach((mDoc) => {
      batch.delete(mDoc.ref);
    });
    batch.delete(doc(db, 'users', safeUid, 'conversations', safeConvId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, convPath);
  }
}

export function subscribeToMessages(
  uid: string,
  conversationId: string,
  onData: (messages: ChatMessage[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const safeUid = assertValidId(uid, 'uid');
  const safeConvId = assertValidId(conversationId, 'conversationId');
  const path = `users/${safeUid}/conversations/${safeConvId}/messages`;

  const q = query(
    collection(db, 'users', safeUid, 'conversations', safeConvId, 'messages'),
    where('userId', '==', safeUid),
    where('conversationId', '==', safeConvId)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items: ChatMessage[] = snapshot.docs.map((d) => d.data() as ChatMessage);
      items.sort((a, b) => toMillis(a.createdAt) - toMillis(b.createdAt));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

/**
 * Atomic message append + conversation counter increment (Pillar 7 Atomicity Guarantee)
 */
export async function appendMessageAtomic(
  uid: string,
  conversationId: string,
  params: {
    sender: 'user' | 'model';
    text: string;
    model: GeminiModelId;
    autoTitle?: string;
  }
): Promise<string> {
  const safeUid = assertValidId(uid, 'uid');
  const safeConvId = assertValidId(conversationId, 'conversationId');
  const messageId = generateSafeId('msg');
  const msgPath = `users/${safeUid}/conversations/${safeConvId}/messages/${messageId}`;

  const cleanText = sanitizeString(params.text, BLUEPRINT_LIMITS.MESSAGE_TEXT_MAX, '...');
  const cleanModel = sanitizeModel(params.model);

  const batch = writeBatch(db);
  const msgRef = doc(db, 'users', safeUid, 'conversations', safeConvId, 'messages', messageId);
  const convRef = doc(db, 'users', safeUid, 'conversations', safeConvId);

  batch.set(msgRef, {
    id: messageId,
    conversationId: safeConvId,
    userId: safeUid,
    sender: params.sender,
    text: cleanText,
    model: cleanModel,
    createdAt: serverTimestamp(),
  });

  const convUpdate: Record<string, unknown> = {
    messageCount: increment(1),
    updatedAt: serverTimestamp(),
  };

  if (params.autoTitle) {
    convUpdate.title = sanitizeString(params.autoTitle, BLUEPRINT_LIMITS.CONVERSATION_TITLE_MAX, 'محادثة');
  }

  batch.update(convRef, convUpdate);

  try {
    await batch.commit();
    return messageId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, msgPath);
  }
}

export function subscribeToNotes(
  uid: string,
  onData: (notes: BotNote[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const safeUid = assertValidId(uid, 'uid');
  const path = `users/${safeUid}/notes`;
  const q = query(collection(db, 'users', safeUid, 'notes'), where('userId', '==', safeUid));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: BotNote[] = snapshot.docs.map((d) => d.data() as BotNote);
      items.sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function createBotNote(
  uid: string,
  params: {
    title: string;
    category: NoteCategory;
    content: string;
    tags: string[];
  }
): Promise<string> {
  const safeUid = assertValidId(uid, 'uid');
  const noteId = generateSafeId('note');
  const path = `users/${safeUid}/notes/${noteId}`;

  const payload = {
    id: noteId,
    userId: safeUid,
    title: sanitizeString(params.title, BLUEPRINT_LIMITS.NOTE_TITLE_MAX, 'ملاحظة تشغيلية'),
    category: sanitizeNoteCategory(params.category),
    content: sanitizeString(params.content, BLUEPRINT_LIMITS.NOTE_CONTENT_MAX, '-'),
    tags: sanitizeNoteTags(params.tags),
    status: 'open' as NoteStatus,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', safeUid, 'notes', noteId), payload);
    return noteId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateBotNoteContent(
  uid: string,
  noteId: string,
  params: {
    title: string;
    category: NoteCategory;
    content: string;
    tags: string[];
  }
): Promise<void> {
  const safeUid = assertValidId(uid, 'uid');
  const safeNoteId = assertValidId(noteId, 'noteId');
  const path = `users/${safeUid}/notes/${safeNoteId}`;

  try {
    await updateDoc(doc(db, 'users', safeUid, 'notes', safeNoteId), {
      title: sanitizeString(params.title, BLUEPRINT_LIMITS.NOTE_TITLE_MAX, 'ملاحظة تشغيلية'),
      category: sanitizeNoteCategory(params.category),
      content: sanitizeString(params.content, BLUEPRINT_LIMITS.NOTE_CONTENT_MAX, '-'),
      tags: sanitizeNoteTags(params.tags),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateBotNoteStatus(
  uid: string,
  noteId: string,
  status: NoteStatus
): Promise<void> {
  const safeUid = assertValidId(uid, 'uid');
  const safeNoteId = assertValidId(noteId, 'noteId');
  const path = `users/${safeUid}/notes/${safeNoteId}`;

  try {
    await updateDoc(doc(db, 'users', safeUid, 'notes', safeNoteId), {
      status: sanitizeNoteStatus(status),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteBotNote(uid: string, noteId: string): Promise<void> {
  const safeUid = assertValidId(uid, 'uid');
  const safeNoteId = assertValidId(noteId, 'noteId');
  const path = `users/${safeUid}/notes/${safeNoteId}`;

  try {
    await deleteDoc(doc(db, 'users', safeUid, 'notes', safeNoteId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
