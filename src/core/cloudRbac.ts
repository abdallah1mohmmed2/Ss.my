import type { RouteId, StudentRecord, UserRole } from './types';

export type CloudMemberRole =
  | 'principal'
  | 'supervisor'
  | 'accountant'
  | 'secretary'
  | 'teacher';

export type CloudMemberStatus = 'active' | 'suspended';
export type CloudInviteStatus = 'pending' | 'accepted' | 'revoked';

export interface CloudMemberRecord {
  workspaceId: string;
  uid: string;
  email: string;
  displayName: string;
  role: CloudMemberRole;
  status: CloudMemberStatus;
  assignedGrades: string[];
  assignedSubjects: string[];
  staffId?: string;
}

export interface CloudInviteRecord {
  workspaceId: string;
  inviteId: string;
  ownerId: string;
  schoolName: string;
  email: string;
  displayName: string;
  role: CloudMemberRole;
  status: CloudInviteStatus;
  assignedGrades: string[];
  assignedSubjects: string[];
  staffId?: string;
  acceptedByUid?: string;
}

export interface MemberIndexRecord {
  id: string;
  workspaceId: string;
  inviteId: string;
  ownerId: string;
  schoolName: string;
  email: string;
  role: CloudMemberRole;
  status: CloudInviteStatus | CloudMemberStatus;
}

export const CLOUD_ROLE_OPTIONS: CloudMemberRole[] = [
  'principal',
  'supervisor',
  'accountant',
  'secretary',
  'teacher',
];

export const CLOUD_RECORD_LIST_KEYS = [
  'classes',
  'subjects',
  'timetable',
  'teacherDailyLogs',
  'teacherEvals',
  'dailyDutyRoster',
  'gradebookRows',
  'controlRows',
  'financeAccounts',
  'assignments',
  'reportHistory',
  'forensicLogs',
  'staffLeaveRequests',
  'staffFinancialLedger',
  'staffPayrollSlips',
  'staffEvalsHistory',
  'staffDocuments',
  'staffCustody',
] as const;

export const CLOUD_RECORD_MAP_KEYS = [
  'textbookCustody',
  'attendance',
  'datedAttendance',
  'datedAttendanceNotes',
  'submittedAttendanceDates',
  'schoolCalendar',
  'periodConfig',
  'archiveDocs',
  'examControl',
  'studentAcademicHistory',
  'studentBehaviors',
  'staffPastAssignments',
  'officialPrintPrefs',
  'certOverlayProfiles',
] as const;

export type CloudRecordKey =
  | (typeof CLOUD_RECORD_LIST_KEYS)[number]
  | (typeof CLOUD_RECORD_MAP_KEYS)[number];

export interface CloudRoleMeta {
  label: string;
  shortDesc: string;
  allowedRoutes: RouteId[];
  readRecordKeys: CloudRecordKey[];
  writeRecordKeys: CloudRecordKey[];
  canReadStudents: boolean;
  canWriteStudents: boolean;
  canReadStaff: boolean;
  canWriteStaff: boolean;
  canManageMembers: boolean;
}

const ALL_ROUTES: RouteId[] = [
  'dashboard',
  'students',
  'attendance',
  'gradebook',
  'control',
  'staff',
  'staffAttendance',
  'staffTimetable',
  'finance',
  'textbooks',
  'archive',
  'import',
  'reports',
  'audit',
  'studentProfile',
  'staffProfile',
];

const ALL_RECORD_KEYS: CloudRecordKey[] = [
  ...CLOUD_RECORD_LIST_KEYS,
  ...CLOUD_RECORD_MAP_KEYS,
];

const FINANCE_RECORDS: CloudRecordKey[] = [
  'financeAccounts',
  'staffFinancialLedger',
  'staffPayrollSlips',
];

const CONTROL_RECORDS: CloudRecordKey[] = [
  'controlRows',
  'examControl',
  'forensicLogs',
];

const STAFF_SENSITIVE_RECORDS: CloudRecordKey[] = [
  'staffLeaveRequests',
  'staffEvalsHistory',
  'staffDocuments',
  'staffCustody',
];

const ATTENDANCE_RECORDS: CloudRecordKey[] = [
  'attendance',
  'datedAttendance',
  'datedAttendanceNotes',
  'submittedAttendanceDates',
];

const ACADEMIC_COMMON_RECORDS: CloudRecordKey[] = [
  'classes',
  'subjects',
  'timetable',
  'schoolCalendar',
  'periodConfig',
  'assignments',
  'dailyDutyRoster',
  'reportHistory',
  'officialPrintPrefs',
  'certOverlayProfiles',
];

export const CLOUD_ROLE_META: Record<CloudMemberRole, CloudRoleMeta> = {
  principal: {
    label: 'المدير العام',
    shortDesc: 'كامل الصلاحيات وإدارة الحسابات والدعوات والأقفال',
    allowedRoutes: ALL_ROUTES,
    readRecordKeys: ALL_RECORD_KEYS,
    writeRecordKeys: ALL_RECORD_KEYS,
    canReadStudents: true,
    canWriteStudents: true,
    canReadStaff: true,
    canWriteStaff: true,
    canManageMembers: true,
  },
  supervisor: {
    label: 'الوكيل / المشرف الأكاديمي',
    shortDesc: 'إدارة الطلاب والكادر والحضور والدرجات والكنترول والتقارير',
    allowedRoutes: ALL_ROUTES.filter((r) => r !== 'finance'),
    readRecordKeys: ALL_RECORD_KEYS.filter((k) => !FINANCE_RECORDS.includes(k)),
    writeRecordKeys: ALL_RECORD_KEYS.filter((k) => !FINANCE_RECORDS.includes(k)),
    canReadStudents: true,
    canWriteStudents: true,
    canReadStaff: true,
    canWriteStaff: true,
    canManageMembers: false,
  },
  accountant: {
    label: 'المحاسب المالي',
    shortDesc: 'المالية والذمم والرواتب وعُهد الكتب والتقارير المالية فقط',
    allowedRoutes: [
      'dashboard',
      'students',
      'studentProfile',
      'finance',
      'textbooks',
      'reports',
      'staff',
      'staffProfile',
    ],
    readRecordKeys: [
      ...ACADEMIC_COMMON_RECORDS,
      ...FINANCE_RECORDS,
      'textbookCustody',
    ],
    writeRecordKeys: [...FINANCE_RECORDS, 'textbookCustody', 'reportHistory'],
    canReadStudents: true,
    canWriteStudents: false,
    canReadStaff: true,
    canWriteStaff: false,
    canManageMembers: false,
  },
  secretary: {
    label: 'أمين السر / شؤون الطلاب',
    shortDesc: 'سجلات الطلاب، الحضور، الأرشيف، الكتب، واستيراد الإكسل',
    allowedRoutes: [
      'dashboard',
      'students',
      'studentProfile',
      'attendance',
      'textbooks',
      'archive',
      'import',
      'reports',
      'staff',
      'staffProfile',
    ],
    readRecordKeys: [
      ...ACADEMIC_COMMON_RECORDS,
      ...ATTENDANCE_RECORDS,
      ...STAFF_SENSITIVE_RECORDS,
      'textbookCustody',
      'archiveDocs',
      'studentAcademicHistory',
      'studentBehaviors',
      'staffPastAssignments',
      'teacherDailyLogs',
    ],
    writeRecordKeys: [
      ...ATTENDANCE_RECORDS,
      'textbookCustody',
      'archiveDocs',
      'studentBehaviors',
      'reportHistory',
      'officialPrintPrefs',
      'certOverlayProfiles',
    ],
    canReadStudents: true,
    canWriteStudents: true,
    canReadStaff: true,
    canWriteStaff: false,
    canManageMembers: false,
  },
  teacher: {
    label: 'معلم / مدرس',
    shortDesc: 'رصد حضور ودرجات الصفوف والمواد المسندة إليه فقط',
    allowedRoutes: [
      'dashboard',
      'studentProfile',
      'attendance',
      'gradebook',
      'staffTimetable',
      'reports',
    ],
    readRecordKeys: [
      ...ACADEMIC_COMMON_RECORDS,
      ...ATTENDANCE_RECORDS,
      'gradebookRows',
      'teacherDailyLogs',
      'studentBehaviors',
    ],
    writeRecordKeys: [
      ...ATTENDANCE_RECORDS,
      'gradebookRows',
      'teacherDailyLogs',
    ],
    canReadStudents: true,
    canWriteStudents: false,
    canReadStaff: false,
    canWriteStaff: false,
    canManageMembers: false,
  },
};

export function cloudRoleToAppRole(role: CloudMemberRole): UserRole {
  if (role === 'secretary') return 'supervisor';
  return role;
}

export function canAccessRouteForCloudRole(
  role: CloudMemberRole | null,
  route: RouteId
): boolean {
  if (!role) return true;
  return CLOUD_ROLE_META[role].allowedRoutes.includes(route);
}

export function getReadableRecordKeys(role: CloudMemberRole): CloudRecordKey[] {
  return CLOUD_ROLE_META[role].readRecordKeys;
}

export function getWritableRecordKeys(role: CloudMemberRole): CloudRecordKey[] {
  return CLOUD_ROLE_META[role].writeRecordKeys;
}

export function canRoleReadControl(role: CloudMemberRole): boolean {
  return role === 'principal' || role === 'supervisor';
}

export function isControlRecordKey(key: CloudRecordKey): boolean {
  return CONTROL_RECORDS.includes(key);
}

export function normalizeInviteEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidInviteEmail(raw: string): boolean {
  const email = normalizeInviteEmail(raw);
  return /^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$/.test(email) && email.length <= 200;
}

export function sanitizeCloudId(raw: string, maxLen = 64): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, maxLen);
  return cleaned || 'item';
}

export function buildInviteId(email: string): string {
  const norm = normalizeInviteEmail(email);
  // Deterministic safe hash to keep invite doc IDs clean & idempotent per email
  let hash = 2166136261;
  for (let i = 0; i < norm.length; i++) {
    hash ^= norm.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex = (hash >>> 0).toString(16).padStart(8, '0');
  const local = norm.split('@')[0]?.replace(/[^a-z0-9]/g, '').slice(0, 12) || 'user';
  return `inv_${local}_${hex}`;
}

export function buildInviteCode(workspaceId: string, inviteId: string): string {
  return `${sanitizeCloudId(workspaceId, 64)}:${sanitizeCloudId(inviteId, 64)}`;
}

export function parseInviteCode(
  raw: string
): { workspaceId: string; inviteId: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Accept either full URL (?join=...&invite=...) or direct WS:INV code
  if (trimmed.includes('join=') && trimmed.includes('invite=')) {
    try {
      const url = new URL(trimmed);
      const ws = url.searchParams.get('join') || '';
      const inv = url.searchParams.get('invite') || '';
      if (/^[a-zA-Z0-9_-]{3,64}$/.test(ws) && /^[a-zA-Z0-9_-]{3,64}$/.test(inv)) {
        return { workspaceId: ws, inviteId: inv };
      }
      return null;
    } catch {
      return null;
    }
  }

  const parts = trimmed.split(':');
  if (parts.length !== 2) return null;
  const [ws, inv] = parts.map((p) => p.trim());
  if (!/^[a-zA-Z0-9_-]{3,64}$/.test(ws) || !/^[a-zA-Z0-9_-]{3,64}$/.test(inv)) {
    return null;
  }
  return { workspaceId: ws, inviteId: inv };
}

export function buildInviteJoinUrl(
  origin: string,
  workspaceId: string,
  inviteId: string
): string {
  const base = origin.replace(/\/+$/, '');
  const ws = encodeURIComponent(sanitizeCloudId(workspaceId, 64));
  const inv = encodeURIComponent(sanitizeCloudId(inviteId, 64));
  return `${base}/?join=${ws}&invite=${inv}`;
}

export function validateInvitePayload(input: {
  email: string;
  displayName: string;
  role: CloudMemberRole;
  assignedGrades: string[];
  assignedSubjects: string[];
}): {
  ok: boolean;
  error?: string;
  email: string;
  displayName: string;
  role: CloudMemberRole;
  grades: string[];
  subjects: string[];
} {
  const email = normalizeInviteEmail(input.email);
  if (!isValidInviteEmail(email)) {
    return {
      ok: false,
      error: 'أدخل بريداً إلكترونياً صالحاً (مرتبط بحساب Google).',
      email,
      displayName: '',
      role: input.role,
      grades: [],
      subjects: [],
    };
  }
  const displayName = input.displayName.trim().slice(0, 120);
  if (displayName.length < 2) {
    return {
      ok: false,
      error: 'أدخل اسم الموظف / المعلم (حرفان على الأقل).',
      email,
      displayName,
      role: input.role,
      grades: [],
      subjects: [],
    };
  }
  if (!CLOUD_ROLE_OPTIONS.includes(input.role)) {
    return {
      ok: false,
      error: 'اختر دوراً وظيفياً صحيحاً.',
      email,
      displayName,
      role: input.role,
      grades: [],
      subjects: [],
    };
  }
  const grades = Array.from(new Set(input.assignedGrades.map((g) => g.trim()).filter(Boolean))).slice(0, 20);
  const subjects = Array.from(new Set(input.assignedSubjects.map((s) => s.trim()).filter(Boolean))).slice(0, 20);
  return { ok: true, email, displayName, role: input.role, grades, subjects };
}

export function filterStudentsForMember(
  students: StudentRecord[],
  member: CloudMemberRecord | null
): StudentRecord[] {
  if (!member || member.role !== 'teacher') return students;
  if (!member.assignedGrades.length) return [];
  const allowed = new Set(member.assignedGrades);
  return students.filter((s) => allowed.has(s.grade));
}

export function filterGradebookRowsForMember<T extends { studentId: string }>(
  rows: T[],
  students: StudentRecord[],
  member: CloudMemberRecord | null
): T[] {
  if (!member || member.role !== 'teacher') return rows;
  if (!member.assignedGrades.length) return [];
  const allowedStudentIds = new Set(
    filterStudentsForMember(students, member).map((s) => s.id)
  );
  return rows.filter((r) => allowedStudentIds.has(r.studentId));
}

export type CloudAccessState =
  | 'loading'
  | 'signed_out'
  | 'unverified'
  | 'pending_invite'
  | 'suspended'
  | 'unauthorized'
  | 'error'
  | 'ready';

export function resolveCloudAccessState(input: {
  authReady: boolean;
  hasUser: boolean;
  emailVerified: boolean;
  loadingAccess: boolean;
  isBootstrapAdmin: boolean;
  hasOwnedWorkspace: boolean;
  hasActiveMembership: boolean;
  hasSuspendedMembership: boolean;
  hasPendingInvites: boolean;
  hasPendingUrlInvite: boolean;
  hasFatalError: boolean;
}): CloudAccessState {
  if (!input.authReady) return 'loading';
  if (!input.hasUser) return 'signed_out';
  if (!input.emailVerified) return 'unverified';
  if (input.loadingAccess) return 'loading';
  if (input.hasActiveMembership || input.hasOwnedWorkspace || input.isBootstrapAdmin) {
    return 'ready';
  }
  if (input.hasPendingInvites || input.hasPendingUrlInvite) {
    return 'pending_invite';
  }
  if (input.hasSuspendedMembership) return 'suspended';
  if (input.hasFatalError) return 'error';
  return 'unauthorized';
}

export function computeDeletedIds(
  previousSyncedIds: string[],
  currentLocalIds: string[]
): string[] {
  if (!previousSyncedIds.length) return [];
  // Safety guard: never auto-delete the entire cloud collection from an empty local array
  if (!currentLocalIds.length) return [];
  const currentSet = new Set(currentLocalIds);
  return previousSyncedIds.filter((id) => !currentSet.has(id));
}

export function chunkArray<T>(items: T[], chunkSize: number): T[][] {
  if (chunkSize <= 0) return [items];
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    out.push(items.slice(i, i + chunkSize));
  }
  return out;
}

export function hasSyncConflict(input: {
  localDirty: boolean;
  lastPulledRemoteMs: number;
  remoteUpdatedAtMs: number;
}): boolean {
  if (!input.localDirty) return false;
  if (!input.remoteUpdatedAtMs) return false;
  return input.remoteUpdatedAtMs > input.lastPulledRemoteMs;
}

