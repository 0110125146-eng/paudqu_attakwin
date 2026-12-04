# Security Specification — Arsip Ajar Paudqu Attakwin

## 1. Data Invariants
1. Every document in `/documents/{docId}` must have a valid `id` matching `^[a-zA-Z0-9_\-]+$`, a valid `schoolId == "paudqu-attakwin"`, a non-empty `title` (<= 200 chars), valid `docType` (`""`, `"RPPM"`, `"RPPH"`, `"Laporan"`, `"Worksheet"`), valid `academicYear`, valid `fileSize` (1..104857600), and `uploadedByUid == request.auth.uid` on creation.
2. Users cannot self-assign `role == "kepala_sekolah"` during registration unless they are the verified bootstrapped admin (`0110125146@student.nurulfikri.ac.id` with `email_verified == true`).
3. `users/{userId}` contains PII (`email`) and may only be read by the document owner or the verified admin, never by arbitrary signed-in users.
4. Only verified `kepala_sekolah` / admin users can update review status (`status`, `reviewNote`, `reviewedByUid`, `reviewedByName`).
5. Documents locked with terminal status `"Disetujui"` cannot be altered by non-admin users.
6. All `createdAt` and `updatedAt` timestamps must match `request.time`; `createdAt` and `uploadedByUid` are immutable after creation.

## 2. Adversarial Test Payloads ("Dirty Dozen")
1. **Unauthenticated read/write**: `request.auth == null` reading `/documents/d1` -> `PERMISSION_DENIED`.
2. **Self-assigned Kepala Sekolah escalation**: Non-admin user creating `/users/{uid}` with `role: "kepala_sekolah"` -> `PERMISSION_DENIED`.
3. **Unverified email spoofing**: User with admin email string but `email_verified: false` -> `PERMISSION_DENIED`.
4. **PII cross-user read**: Non-admin user reading `/users/{otherUid}` -> `PERMISSION_DENIED`.
5. **Shadow / ghost field injection**: Creating `/documents/d1` with extra key `isApproved: true` -> `PERMISSION_DENIED`.
6. **ID poisoning**: Creating `/documents/invalid..id$$` -> `PERMISSION_DENIED`.
7. **Owner spoofing**: Creating `/documents/d1` with `uploadedByUid: "another-uid"` -> `PERMISSION_DENIED`.
8. **Guru attempting to approve own document**: Guru updating `status: "Disetujui"` on `/documents/d1` -> `PERMISSION_DENIED`.
9. **Client timestamp forgery**: Creating `/documents/d1` with custom backdated `createdAt` != `request.time` -> `PERMISSION_DENIED`.
10. **Immutable field tampering**: Updating `uploadedByUid` or `createdAt` on `/documents/d1` -> `PERMISSION_DENIED`.
11. **Terminal state overwrite**: Non-admin attempting to edit a document whose `status` is already `"Disetujui"` -> `PERMISSION_DENIED`.
12. **Resource exhaustion string**: Creating `/documents/d1` with `title` > 200 chars or `reviewNote` > 1000 chars -> `PERMISSION_DENIED`.
