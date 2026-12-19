import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInviteCode,
  buildInviteId,
  buildInviteJoinUrl,
  canAccessRouteForCloudRole,
  chunkArray,
  cloudRoleToAppRole,
  computeDeletedIds,
  filterGradebookRowsForMember,
  filterStudentsForMember,
  getReadableRecordKeys,
  getWritableRecordKeys,
  hasSyncConflict,
  parseInviteCode,
  resolveCloudAccessState,
  validateInvitePayload,
  type CloudMemberRecord,
} from './cloudRbac';
import type { StudentRecord } from './types';

function makeStudent(id: string, grade: string): StudentRecord {
  return {
    id,
    name: `طالب ${id}`,
    gender: 'ذكر',
    dob: '2010-01-01',
    gradeNum: 1,
    grade,
    branch: 'boys',
    status: 'مستجد',
    seatNo: id,
    secretNo: `S-${id}`,
    room: '1',
    guardian: 'ولي أمر',
    phone: '777000000',
    address: { governorate: 'صنعاء', district: 'التحرير', uzlah: '-', village: '-' },
    healthNotes: '',
    missingDocs: 0,
  } as unknown as StudentRecord;
}

test('enforces strict route isolation by cloud role', () => {
  assert.equal(canAccessRouteForCloudRole('principal', 'audit'), true);
  assert.equal(canAccessRouteForCloudRole('principal', 'finance'), true);

  assert.equal(canAccessRouteForCloudRole('teacher', 'gradebook'), true);
  assert.equal(canAccessRouteForCloudRole('teacher', 'attendance'), true);
  assert.equal(canAccessRouteForCloudRole('teacher', 'finance'), false);
  assert.equal(canAccessRouteForCloudRole('teacher', 'control'), false);
  assert.equal(canAccessRouteForCloudRole('teacher', 'audit'), false);
  assert.equal(canAccessRouteForCloudRole('teacher', 'staff'), false);

  assert.equal(canAccessRouteForCloudRole('accountant', 'finance'), true);
  assert.equal(canAccessRouteForCloudRole('accountant', 'textbooks'), true);
  assert.equal(canAccessRouteForCloudRole('accountant', 'control'), false);
  assert.equal(canAccessRouteForCloudRole('accountant', 'gradebook'), false);

  assert.equal(canAccessRouteForCloudRole('secretary', 'archive'), true);
  assert.equal(canAccessRouteForCloudRole('secretary', 'import'), true);
  assert.equal(canAccessRouteForCloudRole('secretary', 'finance'), false);
  assert.equal(canAccessRouteForCloudRole('secretary', 'control'), false);

  assert.equal(canAccessRouteForCloudRole('supervisor', 'control'), true);
  assert.equal(canAccessRouteForCloudRole('supervisor', 'finance'), false);
});

test('enforces strict Firestore record key read/write matrices', () => {
  assert.equal(getReadableRecordKeys('teacher').includes('financeAccounts'), false);
  assert.equal(getReadableRecordKeys('teacher').includes('controlRows'), false);
  assert.equal(getReadableRecordKeys('teacher').includes('staffPayrollSlips'), false);
  assert.equal(getWritableRecordKeys('teacher').includes('gradebookRows'), true);
  assert.equal(getWritableRecordKeys('teacher').includes('classes'), false);

  assert.equal(getWritableRecordKeys('accountant').includes('financeAccounts'), true);
  assert.equal(getWritableRecordKeys('accountant').includes('staffPayrollSlips'), true);
  assert.equal(getWritableRecordKeys('accountant').includes('gradebookRows'), false);
  assert.equal(getReadableRecordKeys('accountant').includes('forensicLogs'), false);

  assert.equal(getWritableRecordKeys('secretary').includes('archiveDocs'), true);
  assert.equal(getWritableRecordKeys('secretary').includes('financeAccounts'), false);
});

test('maps secretary cloud role cleanly to legacy UserRole', () => {
  assert.equal(cloudRoleToAppRole('secretary'), 'supervisor');
  assert.equal(cloudRoleToAppRole('teacher'), 'teacher');
  assert.equal(cloudRoleToAppRole('accountant'), 'accountant');
});

test('generates and parses invite IDs, codes, and join URLs safely', () => {
  const id1 = buildInviteId('  Teacher@School.Edu ');
  const id2 = buildInviteId('teacher@school.edu');
  assert.equal(id1, id2);
  assert.match(id1, /^inv_[a-z0-9]+_[a-f0-9]{8}$/);

  const code = buildInviteCode('ws_abc123', id1);
  assert.deepEqual(parseInviteCode(code), { workspaceId: 'ws_abc123', inviteId: id1 });

  const url = buildInviteJoinUrl('https://school.app/', 'ws_abc123', id1);
  assert.deepEqual(parseInviteCode(url), { workspaceId: 'ws_abc123', inviteId: id1 });

  assert.equal(parseInviteCode('invalid'), null);
  assert.equal(parseInviteCode('ws_a:../bad'), null);
});

test('validates invite payloads and rejects malformed emails or short names', () => {
  const badEmail = validateInvitePayload({
    email: 'not-an-email',
    displayName: 'أحمد علي',
    role: 'teacher',
    assignedGrades: [],
    assignedSubjects: [],
  });
  assert.equal(badEmail.ok, false);

  const ok = validateInvitePayload({
    email: '  Sara@Example.COM ',
    displayName: '  أ. سارة خالد  ',
    role: 'teacher',
    assignedGrades: ['2/ث - أ', '2/ث - أ', ' 3/ث - ب '],
    assignedSubjects: ['الرياضيات'],
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.email, 'sara@example.com');
  assert.deepEqual(ok.grades, ['2/ث - أ', '3/ث - ب']);
});

test('scopes students and gradebook rows to assigned classes and fails closed for unassigned teachers', () => {
  const students = [
    makeStudent('1', '2/ث - أ'),
    makeStudent('2', '2/ث - ب'),
    makeStudent('3', '3/ث - أ'),
  ];
  const teacher: CloudMemberRecord = {
    workspaceId: 'ws_1',
    uid: 'u_t1',
    email: 't@school.edu',
    displayName: 'أ. معلم',
    role: 'teacher',
    status: 'active',
    assignedGrades: ['2/ث - أ'],
    assignedSubjects: ['الرياضيات'],
  };
  const unassignedTeacher: CloudMemberRecord = {
    ...teacher,
    uid: 'u_t2',
    assignedGrades: [],
  };
  const principal: CloudMemberRecord = { ...teacher, role: 'principal' };

  assert.deepEqual(
    filterStudentsForMember(students, teacher).map((s) => s.id),
    ['1']
  );
  assert.deepEqual(filterStudentsForMember(students, unassignedTeacher), []);
  assert.deepEqual(
    filterGradebookRowsForMember(
      [{ studentId: '1' }, { studentId: '2' }, { studentId: '3' }],
      students,
      unassignedTeacher
    ),
    []
  );
  assert.deepEqual(
    filterStudentsForMember(students, principal).map((s) => s.id),
    ['1', '2', '3']
  );
  assert.deepEqual(
    filterGradebookRowsForMember(
      [{ studentId: '1' }, { studentId: '2' }, { studentId: '3' }],
      students,
      teacher
    ),
    [{ studentId: '1' }]
  );
});

test('resolves mandatory cloud access states accurately', () => {
  const base = {
    authReady: true,
    hasUser: true,
    emailVerified: true,
    loadingAccess: false,
    isBootstrapAdmin: false,
    hasOwnedWorkspace: false,
    hasActiveMembership: false,
    hasSuspendedMembership: false,
    hasPendingInvites: false,
    hasPendingUrlInvite: false,
    hasFatalError: false,
  };

  assert.equal(resolveCloudAccessState({ ...base, authReady: false }), 'loading');
  assert.equal(resolveCloudAccessState({ ...base, hasUser: false }), 'signed_out');
  assert.equal(resolveCloudAccessState({ ...base, emailVerified: false }), 'unverified');
  assert.equal(resolveCloudAccessState({ ...base, loadingAccess: true }), 'loading');
  assert.equal(resolveCloudAccessState({ ...base, isBootstrapAdmin: true }), 'ready');
  assert.equal(resolveCloudAccessState({ ...base, hasOwnedWorkspace: true }), 'ready');
  assert.equal(resolveCloudAccessState({ ...base, hasActiveMembership: true }), 'ready');
  assert.equal(resolveCloudAccessState({ ...base, hasPendingInvites: true }), 'pending_invite');
  assert.equal(resolveCloudAccessState({ ...base, hasPendingUrlInvite: true }), 'pending_invite');
  assert.equal(resolveCloudAccessState({ ...base, hasSuspendedMembership: true }), 'suspended');
  assert.equal(resolveCloudAccessState({ ...base, hasFatalError: true }), 'error');
  assert.equal(resolveCloudAccessState(base), 'unauthorized');
});

test('computes safe deletions, chunks batches, and detects sync conflicts', () => {
  assert.deepEqual(computeDeletedIds(['a', 'b', 'c'], ['a', 'c']), ['b']);
  assert.deepEqual(computeDeletedIds([], ['a', 'b']), []);
  assert.deepEqual(computeDeletedIds(['a', 'b'], []), []);

  assert.deepEqual(chunkArray([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(chunkArray([1, 2], 0), [[1, 2]]);

  assert.equal(
    hasSyncConflict({ localDirty: false, lastPulledRemoteMs: 100, remoteUpdatedAtMs: 200 }),
    false
  );
  assert.equal(
    hasSyncConflict({ localDirty: true, lastPulledRemoteMs: 200, remoteUpdatedAtMs: 200 }),
    false
  );
  assert.equal(
    hasSyncConflict({ localDirty: true, lastPulledRemoteMs: 100, remoteUpdatedAtMs: 0 }),
    false
  );
  assert.equal(
    hasSyncConflict({ localDirty: true, lastPulledRemoteMs: 100, remoteUpdatedAtMs: 250 }),
    true
  );
});
