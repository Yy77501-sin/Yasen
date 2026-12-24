/**
 * Firestore Security Rules Specification & Dirty Dozen Verification Suite
 * Designed for @firebase/rules-unit-testing against firestore.rules.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  actor: { uid: string; emailVerified: boolean } | null;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Cross-User PII Read',
    actor: { uid: 'bob_123', emailVerified: true },
    operation: 'get',
    path: '/users/alice_123',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Blanket User Collection Scrape',
    actor: { uid: 'alice_123', emailVerified: true },
    operation: 'list',
    path: '/users',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Unverified Email Profile Write',
    actor: { uid: 'unverified_1', emailVerified: false },
    operation: 'create',
    path: '/users/unverified_1',
    payload: {
      uid: 'unverified_1',
      displayName: 'Unverified',
      email: 'u@example.com',
      preferredModel: 'gemini-4-hydrogen',
      preferredRole: 'general',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow Field Injection (isAdmin)',
    actor: { uid: 'alice_123', emailVerified: true },
    operation: 'create',
    path: '/users/alice_123',
    payload: {
      uid: 'alice_123',
      displayName: 'Alice',
      email: 'alice@example.com',
      preferredModel: 'gemini-4-hydrogen',
      preferredRole: 'general',
      isAdmin: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Identity Spoofing on Conversation',
    actor: { uid: 'alice_123', emailVerified: true },
    operation: 'create',
    path: '/users/alice_123/conversations/conv_1',
    payload: {
      id: 'conv_1',
      userId: 'bob_123',
      title: 'Spoofed Chat',
      rolePreset: 'general',
      model: 'gemini-4-hydrogen',
      messageCount: 0,
      status: 'active',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Path Variable ID Poisoning',
    actor: { uid: 'alice_123', emailVerified: true },
    operation: 'create',
    path: '/users/alice_123/notes/' + 'x'.repeat(180),
    payload: {
      id: 'x'.repeat(180),
      userId: 'alice_123',
      title: 'Long ID Attack',
      category: 'deployment',
      content: 'Attempted ID overflow',
      tags: [],
      status: 'open',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Client-Forged Timestamp',
    actor: { uid: 'alice_123', emailVerified: true },
    operation: 'create',
    path: '/users/alice_123/notes/note_1',
    payload: {
      id: 'note_1',
      userId: 'alice_123',
      title: 'Backdated Note',
      category: 'providers',
      content: 'Spoofed time',
      tags: ['smm'],
      status: 'open',
      createdAt: '2020-01-01T00:00:00Z',
      updatedAt: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Non-Atomic Orphaned Message Write',
    actor: { uid: 'alice_123', emailVerified: true },
    operation: 'create',
    path: '/users/alice_123/conversations/conv_1/messages/msg_1',
    payload: {
      id: 'msg_1',
      conversationId: 'conv_1',
      userId: 'alice_123',
      sender: 'user',
      text: 'Bypassing parent messageCount increment',
      model: 'gemini-4-hydrogen',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Append-Only Message Mutation',
    actor: { uid: 'alice_123', emailVerified: true },
    operation: 'update',
    path: '/users/alice_123/conversations/conv_1/messages/msg_1',
    payload: {
      text: 'Tampered history',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Terminal State Violation on Archived Conversation',
    actor: { uid: 'alice_123', emailVerified: true },
    operation: 'update',
    path: '/users/alice_123/conversations/conv_archived',
    payload: {
      title: 'Reopened title',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Terminal State Violation on Completed Note',
    actor: { uid: 'alice_123', emailVerified: true },
    operation: 'update',
    path: '/users/alice_123/notes/note_completed',
    payload: {
      status: 'open',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Array Overflow & Value Poisoning on Note Tags',
    actor: { uid: 'alice_123', emailVerified: true },
    operation: 'create',
    path: '/users/alice_123/notes/note_overflow',
    payload: {
      id: 'note_overflow',
      userId: 'alice_123',
      title: 'Poisoned Tags',
      category: 'pricing',
      content: 'Too many tags or non-string element',
      tags: ['t1', 't2', 't3', 't4', 't5', 't6'],
      status: 'open',
    },
    expected: 'PERMISSION_DENIED',
  },
];
