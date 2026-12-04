/**
 * Security Rule Verification Spec for Arsip Ajar Paudqu Attakwin
 * Validates the 12 adversarial payloads defined in security_spec.md against DRAFT_firestore.rules / firestore.rules.
 */

export interface AdversarialCase {
  name: string;
  collection: 'users' | 'documents';
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  auth: { uid: string; email: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: AdversarialCase[] = [
  {
    name: '1. Unauthenticated read on documents',
    collection: 'documents',
    operation: 'get',
    auth: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '2. Self-assigned kepala_sekolah escalation on user create',
    collection: 'users',
    operation: 'create',
    auth: { uid: 'guru1', email: 'guru@example.com', email_verified: true },
    payload: { uid: 'guru1', displayName: 'Guru', email: 'guru@example.com', role: 'kepala_sekolah' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '3. Unverified email spoofing as admin',
    collection: 'users',
    operation: 'list',
    auth: { uid: 'spoof1', email: '0110125146@student.nurulfikri.ac.id', email_verified: false },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '4. PII cross-user read on users',
    collection: 'users',
    operation: 'get',
    auth: { uid: 'guru1', email: 'guru@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '5. Shadow / ghost field injection on document create',
    collection: 'documents',
    operation: 'create',
    auth: { uid: 'guru1', email: 'guru@example.com', email_verified: true },
    payload: { id: 'doc1', title: 'RPPM', isApproved: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '6. ID poisoning with invalid characters',
    collection: 'documents',
    operation: 'create',
    auth: { uid: 'guru1', email: 'guru@example.com', email_verified: true },
    payload: { id: 'bad..id$$', title: 'RPPM' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '7. Owner spoofing on document create',
    collection: 'documents',
    operation: 'create',
    auth: { uid: 'guru1', email: 'guru@example.com', email_verified: true },
    payload: { id: 'doc1', uploadedByUid: 'other-guru' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '8. Guru attempting to approve own document',
    collection: 'documents',
    operation: 'update',
    auth: { uid: 'guru1', email: 'guru@example.com', email_verified: true },
    payload: { status: 'Disetujui' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '9. Client timestamp forgery on document create',
    collection: 'documents',
    operation: 'create',
    auth: { uid: 'guru1', email: 'guru@example.com', email_verified: true },
    payload: { id: 'doc1', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '10. Immutable field tampering on document update',
    collection: 'documents',
    operation: 'update',
    auth: { uid: 'guru1', email: 'guru@example.com', email_verified: true },
    payload: { uploadedByUid: 'other-uid' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '11. Terminal state overwrite after Disetujui by non-admin',
    collection: 'documents',
    operation: 'update',
    auth: { uid: 'kepsek2', email: 'kepsek2@example.com', email_verified: true },
    payload: { status: 'Perlu Catatan' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '12. Resource exhaustion oversized title (> 200 chars)',
    collection: 'documents',
    operation: 'create',
    auth: { uid: 'guru1', email: 'guru@example.com', email_verified: true },
    payload: { id: 'doc1', title: 'A'.repeat(250) },
    expected: 'PERMISSION_DENIED',
  },
];
