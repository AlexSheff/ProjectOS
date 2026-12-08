# ProjectOS Firestore Security Specification

## 1. Data Invariants
1. **Identity & Verification**: Every read and write requires an authenticated user with a verified email (`request.auth != null && request.auth.token.email_verified == true`).
2. **Owner Isolation**: Projects, Tasks, Wallets, Transactions, Contacts, Activity records, and all Content Factory records (`contentItems`, `contentVariants`, `mediaAssets`, `publishingChannels`, `publishingJobs`, `campaigns`, `automationRules`, `automationExecutions`, `publicationHistory`, `analyticsRecords`, `aiProviderConfigs`) belong strictly to `ownerId == request.auth.uid` (with project-scoped collaborator reads/edits where explicitly granted via `/projects/{projectId}/members/{uid}`).
3. **Referential Integrity**: Creating a Task, ContentItem, ContentVariant, MediaAsset, PublishingChannel, PublishingJob, Campaign, or AutomationRule requires `exists(/databases/$(database)/documents/projects/$(incoming().projectId))` and verifying the user owns that project. Creating a Transaction requires `exists(/databases/$(database)/documents/wallets/$(incoming().walletId))` owned by the user.
4. **Immutable Ownership & Timestamps**: `ownerId`, `createdAt`, `createdBy`, and `schemaVersion` cannot be altered after creation. `createdAt == request.time` on create and `updatedAt == request.time` on update.
5. **Strict Schema Enforcement**: Every write passes `isValid[Entity](incoming())` checking `keys().hasAll(...)`, `keys().hasOnly(...)`, data types, string length caps, and bounded lists (`<= 10` items).
6. **Terminal Invite & Secret Isolation**: Once a `ProjectInvite` reaches `revoked` or `accepted`, non-owner transitions are blocked. All OAuth tokens (`channelSecrets`), AI provider keys (`aiProviderSecrets`), and rate-limit buckets (`rateLimits`) deny 100% of client reads and writes (`allow read, write: if false;`) and are accessible solely via server-side Cloud Functions Admin SDK.
7. **Publishing State Integrity**: Clients cannot forge `lockedBy`, `lockedAtMs`, or `externalPostId`, and can only transition a job to `PUBLISHED` when confirming a `REQUIRES_MANUAL_ACTION` job; automated API transitions (`PROCESSING` -> `PUBLISHED`) execute strictly via Cloud Functions.

## 2. Dirty Dozen Attack Payloads (Must All Be Denied)
1. **Shadow Field Injection on Project**: Creating a project with `{ ownerId, name, status, visibility, createdAt, updatedAt, isAdmin: true }`.
2. **Identity Spoofing on Task / ContentItem**: Creating a task or content item with `ownerId: "victim_uid"` while authenticated as `"attacker_uid"`.
3. **Unverified Email Bypass**: Attempting any write with `request.auth.token.email_verified == false`.
4. **Oversized ID Poisoning**: Creating `/projects/` or `/contentItems/` with a 500-character ID or non-alphanumeric path injection.
5. **Orphan Task / Content Variant Creation**: Creating a task or variant referencing a non-existent `projectId: "ghost_project"`.
6. **Negative / Non-Numeric Balance Poisoning**: Updating a Wallet balance with a string `"999999"` or missing fields.
7. **Unbounded Array Exhaustion**: Creating a Contact or ContentItem with `projectIds` or `tags` containing 25 entries (`> 10`).
8. **Client Timestamp Forgery**: Creating a Project or PublishingJob with a backdated `createdAt` instead of `request.time`.
9. **Blanket List Scraping**: Listing `/tasks`, `/contentItems`, or `/publishingChannels` without filtering by `ownerId == request.auth.uid`.
10. **Invite Hijacking**: Accepting a `ProjectInvite` whose `targetEmail` does not match `request.auth.token.email`.
11. **Secret Collection Read/Write**: Reading or writing `/channelSecrets/{id}` or `/aiProviderSecrets/{id}` from any client SDK.
12. **Client Lock / Forged Publication Spoofing**: Updating a `publishingJobs` document from client SDK to set `lockedBy: "worker_1"` or forcing a `SCHEDULED` job straight to `PUBLISHED` with a fake `externalPostId`.
