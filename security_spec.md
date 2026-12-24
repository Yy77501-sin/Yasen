# VaultX Pro Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants

1. **Strict Owner Isolation (PII Protection)**: Every document under `/users/{userId}` (including `conversations`, `messages`, and `notes`) can only be read or written by the authenticated user whose `request.auth.uid == userId` and `request.auth.token.email_verified == true`. Listing `/users` is globally denied.
2. **Relational Master Gate**:
   - A `Conversation` or `BotNote` cannot be created unless the parent `/users/{userId}` document exists.
   - A `ChatMessage` cannot be created unless its parent `/users/{userId}/conversations/{conversationId}` exists, belongs to `request.auth.uid`, and has `status == 'active'`.
3. **Atomic Counter Synchronization**: Creating a `ChatMessage` must occur inside the same atomic batch that increments `conversations/{conversationId}.messageCount` by exactly `1` and sets `updatedAt == request.time`.
4. **Immutable Fields & Temporal Integrity**:
   - `uid`, `userId`, `id`, `conversationId`, and `createdAt` are immutable after creation.
   - `createdAt` must equal `request.time` on creation; `updatedAt` must equal `request.time` on creation and update.
5. **Terminal State Locking**:
   - Once a `Conversation` has `status == 'archived'`, no subsequent updates are permitted.
   - Once a `BotNote` has `status == 'completed'`, no subsequent updates are permitted.
6. **Bounded Payloads & Path Hardening**:
   - All path IDs (`userId`, `conversationId`, `messageId`, `noteId`) must match `^[a-zA-Z0-9_\-]+$` with length `<= 128`.
   - Every string field has an explicit `.size()` bound; `BotNote.tags` is bounded to `<= 5` items with first-element type/length guard.

## 2. The "Dirty Dozen" Adversarial Payloads

All 12 payloads below MUST result in `PERMISSION_DENIED`:

1. **Cross-User PII Read**: User `bob` calls `get(/users/alice)` -> DENIED.
2. **Blanket User Collection Scrape**: User `alice` calls `list(/users)` -> DENIED.
3. **Unverified Email Write**: Authenticated user with `email_verified: false` tries to create `/users/unverified_uid` -> DENIED.
4. **Shadow Field Injection on Profile**: User `alice` creates `/users/alice` with extra ghost field `{ "isAdmin": true }` -> DENIED (`hasOnly` rejection).
5. **Identity Spoofing on Conversation**: User `alice` creates `/users/alice/conversations/conv1` with `userId: "bob"` -> DENIED.
6. **ID Poisoning**: User `alice` attempts to create `/users/alice/notes/bad..id$with/spaces` or a 200-char ID -> DENIED (`isValidId` rejection).
7. **Timestamp Forgery**: User `alice` creates `/users/alice/notes/note1` with client-forged `createdAt` (not `request.time`) -> DENIED.
8. **Orphaned Message Without Atomic Counter Increment**: User `alice` writes `/users/alice/conversations/conv1/messages/m1` directly without incrementing `conv1.messageCount` in the same batch -> DENIED (`getAfter` atomicity gate).
9. **Append-Only Message Tampering**: User `alice` tries to `update` an existing `/users/alice/conversations/conv1/messages/m1` -> DENIED.
10. **Terminal State Violation (Archived Chat)**: User `alice` tries to update `title` on a conversation whose existing `status == 'archived'` -> DENIED.
11. **Terminal State Violation (Completed Note)**: User `alice` tries to reopen or edit a note whose existing `status == 'completed'` -> DENIED.
12. **Array Overflow & Value Poisoning**: User `alice` creates a `BotNote` with `tags: ["a","b","c","d","e","f"]` (6 items > 5) or `tags: [12345]` (non-string) -> DENIED.
