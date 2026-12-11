# Autoport Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. A verified authenticated user (`request.auth != null && request.auth.token.email_verified == true`) may only read and mutate documents where `ownerId == request.auth.uid`.
2. `platform_secrets/{connId}` is strictly server-only (`allow read, write: if false;`) and can never be read, listed, created, updated, or deleted from client SDKs.
3. `platform_connections/{connId}` cannot have its `status`, `hasCredentials`, `accountId`, or `tokenExpiresAt` forged by a client; clients may only read their own connection status or update `selectedPageId` / `updatedAt`.
4. A `post_jobs/{jobId}` document can only be created for an existing `videos/{videoId}` owned by the same user, must initialize with `status == 'scheduled'`, `attempts == 0`, `uncertainPublish == false`, and empty `publishedId` / `publishedUrl`.
5. Terminal `post_jobs` states (`published`, `cancelled`) and active `processing` locks cannot be mutated by clients.

## 2. The "Dirty Dozen" Attack Payloads
1. Unverified email user attempts to create `/workspaces/{uid}`.
2. User A attempts to read `/workspaces/{userB}`.
3. User A attempts to inject a ghost field (`isAdmin: true`) into `/workspaces/{userA}`.
4. User A attempts to read `/platform_secrets/{userA}_youtube`.
5. User A attempts to forge `/platform_connections/{userA}_tiktok` with `status: 'connected'`.
6. User A attempts to create a `videos/{id}` pointing to User B's Storage path (`users/{userB}/videos/...`).
7. User A attempts to create a `post_jobs/{id}` referencing a non-existent `videoId`.
8. User A attempts to create a `post_jobs/{id}` referencing User B's `videoId`.
9. User A attempts to create a `post_jobs/{id}` pre-marked `status: 'published'`.
10. User A attempts to list `/post_jobs` without scoping to `ownerId == request.auth.uid`.
11. User A attempts to update a `published` job back to `scheduled`.
12. User A attempts to inject a 1,500-byte invalid document ID (`!isValidId(id)`).
