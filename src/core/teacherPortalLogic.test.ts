import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildGsyncPacket,
  buildTeacherWhatsAppMessage,
  computeCurriculumPacing,
  computeTeacherAnalytics,
  getTeacherScopedClasses,
  getTeacherScopedStudents,
  parseArabicVoiceScoreEntry,
  resolveTeacherIdentity,
  stripSecretStudentFieldsForTeacher,
  validateGsyncPacket,
} from './teacherPortalLogic';
import type { GradeClassRecord, StaffMember, StudentRecord, SubjectRecord, TeacherAssignment } from './types';

const CLASSES: GradeClassRecord[] = [
  { id: 'C1', code: '2/ث - أ', label: '2/ث - أ', stage: 'ثانوي', gradeNum: 11, branch: 'boys', capacity: 35 },
  { id: 'C2', code: '3/ث - بنات', label: '3/ث - بنات', stage: 'ثانوي', gradeNum: 12, branch: 'girls', capacity: 35 },
];

const STUDENTS: StudentRecord[] = [
  {
    id: 'ST-1',
    name: 'عمر طارق الحربي',
    gender: 'ذكر',
    dob: '2010-04-12',
    gradeNum: 11,
    grade: '2/ث - أ',
    branch: 'boys',
    status: 'مستجد',
    guardianName: 'طارق الحربي',
    guardianPhone: '0551234987',
    medical: '',
    seat: 1001,
    secret: '6104',
    revealedSecret: true,
    enrolledDay: 1,
    excludedDay: null,
    archiveLocation: '',
    archiveDeadline: null,
    archiveOverdue: false,
  },
  {
    id: 'ST-2',
    name: 'سارة محمد العلي',
    gender: 'أنثى',
    dob: '2009-09-20',
    gradeNum: 12,
    grade: '3/ث - بنات',
    branch: 'girls',
    status: 'مستجد',
    guardianName: 'محمد العلي',
    guardianPhone: '0509876543',
    medical: '',
    seat: 1004,
    secret: '3185',
    revealedSecret: false,
    enrolledDay: 1,
    excludedDay: null,
    archiveLocation: '',
    archiveDeadline: null,
    archiveOverdue: false,
  },
];

const STAFF: StaffMember[] = [
  {
    id: 'EMP-129',
    name: 'أ. فهد الدوسري',
    specialty: 'الرياضيات',
    role: 'معلم',
    scope: '2/ث - أ',
    allowances: { transport: 8000, supervision: 0, classLeadership: 6000 },
    hrStatus: 'على رأس العمل',
    active: true,
    delegation: null,
    load: 18,
    maxLoad: 24,
    sessions: [],
  },
];

const ASSIGNMENTS: TeacherAssignment[] = [
  { teacherId: 'EMP-129', teacherName: 'أ. فهد الدوسري', subject: 'الرياضيات', section: '2/ث - أ', hours: 5, type: 'primary' },
];

const MATH_SUB: SubjectRecord = {
  key: 'math',
  name: 'الرياضيات',
  weeklyHours: 5,
  gradeCodes: ['2/ث - أ', '3/ث - بنات'],
  cols: [
    { key: 'written', label: 'تحريري', max: 20, bulk: false },
    { key: 'oral', label: 'شفهي', max: 10, bulk: true },
    { key: 'homework', label: 'واجبات', max: 5, bulk: true },
    { key: 'discipline', label: 'مواظبة', max: 5, bulk: true },
  ],
  hasTextbook: true,
};

test('resolveTeacherIdentity scopes grades/subjects and hides student secrets', () => {
  const identity = resolveTeacherIdentity({
    staff: STAFF,
    assignments: ASSIGNMENTS,
    activeMember: null,
    impersonatingName: 'أ. فهد الدوسري',
  });
  assert.equal(identity.staffId, 'EMP-129');
  assert.equal(identity.isHomeroom, true);
  assert.deepEqual(identity.assignedGrades, ['2/ث - أ']);
  assert.deepEqual(identity.assignedSubjects, ['الرياضيات']);

  assert.equal(getTeacherScopedClasses(CLASSES, identity).length, 1);
  const scopedStudents = getTeacherScopedStudents(STUDENTS, identity);
  assert.equal(scopedStudents.length, 1);
  assert.equal(scopedStudents[0].id, 'ST-1');

  const safeStudent = stripSecretStudentFieldsForTeacher(STUDENTS[0]);
  assert.equal(safeStudent.secret, null);
  assert.equal(safeStudent.revealedSecret, false);
});

test('parseArabicVoiceScoreEntry parses Arabic spoken words, digits, seat, and absence tags', () => {
  const r1 = parseArabicVoiceScoreEntry('عمر طارق ثمانية عشر', STUDENTS, 20);
  assert.equal(r1.ok, true);
  assert.equal(r1.studentId, 'ST-1');
  assert.equal(r1.value, 18);

  const r2 = parseArabicVoiceScoreEntry('1001 غائب', STUDENTS, 20);
  assert.equal(r2.ok, true);
  assert.equal(r2.studentId, 'ST-1');
  assert.equal(r2.value, 'غ');

  const r3 = parseArabicVoiceScoreEntry('عمر طارق 14 ونص', STUDENTS, 20);
  assert.equal(r3.ok, true);
  assert.equal(r3.value, 14.5);

  const r4 = parseArabicVoiceScoreEntry('عمر طارق 25', STUDENTS, 20);
  assert.equal(r4.ok, false);
});

test('computeTeacherAnalytics calculates section averages and at-risk list', () => {
  const identity = resolveTeacherIdentity({
    staff: STAFF,
    assignments: ASSIGNMENTS,
    activeMember: null,
    impersonatingName: 'أ. فهد الدوسري',
  });
  const analytics = computeTeacherAnalytics({
    students: STUDENTS,
    gradebookRows: [
      {
        studentId: 'ST-1',
        prevWritten: 14,
        scores: { math: { written: 18, oral: 9, homework: 5, discipline: 5 } },
        history: {},
      },
    ],
    subject: MATH_SUB,
    rounding: 'ceil',
    identity,
  });
  assert.equal(analytics.totalStudents, 1);
  assert.equal(analytics.overallAvgPct, 93);
  assert.equal(analytics.overallPassRate, 100);
  assert.equal(analytics.sections[0].deltaFromPrevMonth, 4);
  assert.equal(analytics.allTop.length, 1);
});

test('computeCurriculumPacing flags ahead, on_track, and behind accurately', () => {
  const behind = computeCurriculumPacing(
    { subjectKey: 'math', classCode: '2/ث - أ', totalLessons: 20, expectedLessonNow: 10, termLabel: 'الأول' },
    [{ id: 'L1', teacherId: 'EMP-129', classCode: '2/ث - أ', subjectKey: 'math', date: '2026-12-16', lessonTitle: 'درس 6', pageRef: '45', lessonIndex: 6 }]
  );
  assert.equal(behind.status, 'behind');

  const ahead = computeCurriculumPacing(
    { subjectKey: 'math', classCode: '2/ث - أ', totalLessons: 20, expectedLessonNow: 5, termLabel: 'الأول' },
    [{ id: 'L2', teacherId: 'EMP-129', classCode: '2/ث - أ', subjectKey: 'math', date: '2026-12-16', lessonTitle: 'درس 8', pageRef: '60', lessonIndex: 8 }]
  );
  assert.equal(ahead.status, 'ahead');
});

test('buildGsyncPacket and validateGsyncPacket detect tampering via checksum', () => {
  const identity = resolveTeacherIdentity({
    staff: STAFF,
    assignments: ASSIGNMENTS,
    activeMember: null,
    impersonatingName: 'أ. فهد الدوسري',
  });
  const pkt = buildGsyncPacket({
    identity,
    gradebookRows: [
      { studentId: 'ST-1', prevWritten: 14, scores: { math: { written: 18 } }, history: {} },
      { studentId: 'ST-2', prevWritten: 19, scores: { math: { written: 19 } }, history: {} },
    ],
    scopedStudentIds: new Set(['ST-1']),
    datedAttendance: { '2026-12-16': { 'ST-1': 'P', 'ST-2': 'A' } },
    lessonLogs: [],
    behaviorEvents: [],
  });
  assert.equal(pkt.gradebookCount, 1);
  assert.equal(pkt.attendanceCount, 1);

  const valid = validateGsyncPacket(JSON.stringify(pkt));
  assert.equal(valid.ok, true);

  const tampered = JSON.stringify({ ...pkt, payload: { ...pkt.payload, lessonLogs: [{ id: 'X' }] } });
  const invalid = validateGsyncPacket(tampered);
  assert.equal(invalid.ok, false);
});

test('buildTeacherWhatsAppMessage builds properly sanitized Arabic WhatsApp link', () => {
  const res = buildTeacherWhatsAppMessage({
    schoolName: 'مدرسة النور',
    teacherName: 'أ. فهد الدوسري',
    student: STUDENTS[0],
    kind: 'grade',
    subjectName: 'الرياضيات',
    earned: 37,
    max: 40,
    pct: 93,
    note: 'أداء ممتاز',
  });
  assert.match(res.waUrl, /^https:\/\/wa\.me\/966551234987\?text=/);
  assert.match(res.text, /37 \/ 40/);
});
