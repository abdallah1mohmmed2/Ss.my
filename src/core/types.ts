export type RouteId =
  | 'dashboard'
  | 'students'
  | 'attendance'
  | 'gradebook'
  | 'control'
  | 'staff'
  | 'staffAttendance'
  | 'staffTimetable'
  | 'finance'
  | 'textbooks'
  | 'archive'
  | 'import'
  | 'reports'
  | 'audit'
  | 'studentProfile'
  | 'staffProfile';

export type UserRole = 'principal' | 'supervisor' | 'accountant' | 'teacher';
export type StudentStatus = 'مستجد' | 'معيد' | 'وافد' | 'منقول' | 'مستبعد' | 'متخرج';
export type CurrencyCode = 'YER' | 'SAR' | 'USD';
export type AttendanceCode = 'P' | 'A' | 'E' | 'L';
export type BookCustodyStatus = 'new' | 'used' | 'backorder' | 'returned' | 'damaged' | 'none';
export type ArchiveDocStatus = 'ok' | 'partial' | 'missing' | 'borrowed';
export type AcademicStage = 'أساسي' | 'إعدادي' | 'ثانوي';
export type AcademicBranch = 'boys' | 'girls' | 'both';

export interface ClassMapPin {
  x: number;
  y: number;
  zone: string;
}

export interface GradeClassRecord {
  id: string;
  code: string;
  label: string;
  stage: AcademicStage;
  gradeNum: number;
  branch: AcademicBranch;
  capacity: number;
  location?: string;
  mapPin?: ClassMapPin;
}

export interface SubjectSchemaCol {
  key: string;
  label: string;
  max: number;
  bulk: boolean;
}

export interface SubjectRecord {
  key: string;
  name: string;
  weeklyHours: number;
  gradeCodes: string[];
  cols: SubjectSchemaCol[];
  hasTextbook: boolean;
}

export interface StudentAddress {
  governorate: string;
  district: string;
  uzlah: string;
  village: string;
}

export interface StudentRecord {
  id: string;
  name: string;
  gender: 'ذكر' | 'أنثى';
  dob: string;
  gradeNum: number;
  grade: string;
  branch: 'boys' | 'girls';
  status: StudentStatus;
  isTransferredRepeater?: boolean;
  previousSchool?: string;
  hasAllPreviousCerts?: boolean;
  address?: StudentAddress;
  guardianName: string;
  guardianPhone: string;
  guardianJob?: string;
  guardianRelation?: string;
  emergencyPhone?: string;
  birthPlace?: string;
  nationality?: string;
  enrollmentYear?: string;
  bloodType?: string;
  allergies?: string;
  enrolledDate?: string;
  medical: string;
  seat: number | null;
  secret: string | null;
  revealedSecret: boolean;
  enrolledDay: number;
  excludedDay: number | null;
  archiveLocation: string;
  archiveDeadline: string | null;
  archiveOverdue: boolean;
}

export interface FinanceEntry {
  id: string;
  date: string;
  desc: string;
  debit: number;
  credit: number;
  type: 'fee' | 'fine' | 'payment' | 'waiver' | 'refund' | 'reversal';
  voided: boolean;
}

export interface StudentFinanceAccount {
  studentId: string;
  currency: CurrencyCode;
  installments: string;
  entries: FinanceEntry[];
}

export interface CommunityProject {
  id: string;
  name: string;
  target: number;
  collected: number;
  spent: number;
  currency: CurrencyCode;
}

export interface CommunityDonor {
  id: string;
  name: string;
  kind: 'نقدية' | 'عينية (In-Kind)';
  desc: string;
  amount: number;
  currency: CurrencyCode;
  project: string;
}

export interface AttendanceRecordMap {
  [studentId: string]: {
    records: Record<number, AttendanceCode>;
    notes: Record<number, string>;
  };
}

export type GradeCellValue = number | '' | 'غ' | 'ع' | 'م';

export interface GradebookStudentRow {
  studentId: string;
  prevWritten: number;
  scores: Record<string, Record<string, GradeCellValue>>;
  history: Record<string, string>;
}

export interface ControlExamRow {
  studentId: string;
  entry1: number | 'غ' | 'ع';
  entry2: number | 'غ' | 'ع';
}

export interface TextbookSubject {
  key: string;
  name: string;
  newStock: number;
  usedStock: number;
  price: number;
}

export interface TextbookCustodyMap {
  [studentId: string]: Record<string, BookCustodyStatus>;
}

export interface ArchiveDocRecord {
  st: ArchiveDocStatus;
  copy: string;
  verified: boolean;
  scan: string | null;
  borrowNote?: string;
  returnDate?: string;
}

export interface ArchiveDocsMap {
  [studentId: string]: Record<string, ArchiveDocRecord>;
}

export interface EtlImportRow {
  id: number;
  rawName: string;
  matchStatus: 'matched' | 'fuzzy' | 'missing';
  matchedStudentId: string;
  score: string;
  absent: string;
  books: string;
  missingAction: 'pending' | 'create' | 'ignore';
}

export type StaffHrStatus = 'على رأس العمل' | 'مجاز' | 'موقوف' | 'منتهي الخدمة';

export interface StaffMember {
  id: string;
  name: string;
  specialty: string;
  role: string;
  scope: string;
  assignedClasses?: string[];
  backupSubjects?: string[];
  salary?: number;
  allowances?: {
    transport: number;
    supervision: number;
    classLeadership: number;
  };
  contractType?: 'شهري ثابت' | 'بنظام الحصة' | 'موسمي';
  hourlyRate?: number;
  branchName?: string;
  directManager?: string;
  hireDate?: string;
  nationalId?: string;
  dob?: string;
  emergencyPhone?: string;
  degree?: string;
  major?: string;
  gradYear?: string;
  prevExpYears?: number;
  substitutePayMode?: 'extra_pay' | 'within_load';
  substituteExtraRate?: number;
  address?: string;
  phone?: string;
  email?: string;
  notes?: string;
  hrStatus: StaffHrStatus;
  active: boolean;
  delegation: string | null;
  load: number;
  maxLoad: number;
  sessions: Array<{ id: string; device: string; ip: string; time: string }>;
}

export interface TeacherAssignment {
  teacherId: string;
  teacherName: string;
  subject: string;
  section: string;
  hours: number;
  type: 'primary' | 'substitute' | 'assistant';
}

export interface ForensicLogEntry {
  id: string;
  sensitive: boolean;
  action: string;
  actor: string;
  target: string;
  oldVal: string;
  newVal: string;
  reason: string;
  device: string;
  deviceTime: string;
  serverTime: string;
  offline: boolean;
}

export interface PendingApproval {
  id: number;
  title: string;
  sub: string;
  roles: UserRole[];
  category: string;
}

export interface LiveRoomStatus {
  name: string;
  subject: string;
  teacher: string;
  vacant: boolean;
}

export interface ReportHistoryItem {
  name: string;
  scope: string;
  security: string;
  date: string;
}

export interface SchoolHoliday {
  id: string;
  title: string;
  startDate: string;
  endDate: string;
  type: 'عطلة رسمية' | 'إجازة نصف العام' | 'إجازة طارئة / مناسبة';
}

export interface SchoolCalendarConfig {
  academicYearLabel: string;
  startDate: string;
  endDate: string;
  weekendDays: number[];
  holidays: SchoolHoliday[];
}

export interface PeriodScheduleConfig {
  firstAssemblyTime: string;
  periodsPerDay: number;
  defaultDurationMin: number;
  customDurations: Record<number, number>;
  breakAfterPeriod: number;
  breakDurationMin: number;
  lateGraceMin: number;
}

export interface TimetableSlot {
  classCode: string;
  dayIndex: number;
  period: number;
  subject: string;
  teacherId: string;
  teacherName: string;
  isSubstitute?: boolean;
}

export type TeacherAttendanceStatus = 'present' | 'late' | 'excused' | 'absent' | 'leave';

export interface TeacherDailyLog {
  date: string;
  teacherId: string;
  status: TeacherAttendanceStatus;
  arrivalTime?: string;
  lateMinutes?: number;
  periodsDelivered?: number;
  substitutesCovered?: number;
  note?: string;
}

export interface TeacherPerformanceEval {
  teacherId: string;
  prepScore: number;
  deliveryScore: number;
  commitmentScore: number;
  substitutesCovered: number;
  lastEvaluated: string;
  supervisorNote: string;
}

export interface DailyDutyEntry {
  dayIndex: number;
  supervisorId: string;
  supervisorName: string;
  area: string;
}

export interface ExamBuilding {
  id: string;
  name: string;
  branchScope: 'boys' | 'girls' | 'mixed';
  enabled: boolean;
}

export interface ExamRoom {
  id: string;
  sourceClassId?: string;
  code: string;
  name: string;
  buildingId: string;
  floor: string;
  regularCapacity: number;
  examCapacity: number;
  columnsCount: number;
  enabled: boolean;
}

export interface ExamPeriod {
  id: string;
  name: string;
  shiftLabel: string;
  startTime: string;
  endTime: string;
  examDate: string;
}

export type ExamSortMode = 'alpha' | 'seat_asc' | 'random';

export interface ExamDistributionGroup {
  id: string;
  name: string;
  periodId: string;
  gradeNums: number[];
  roomIds: string[];
  sortMode: ExamSortMode;
  mergeSections: boolean;
  genderMode: 'all' | 'boys' | 'girls';
  excludeIsolated: boolean;
}

export interface ExamSeatAssignment {
  studentId: string;
  studentName: string;
  gradeNum: number;
  gradeCode: string;
  gender: 'ذكر' | 'أنثى';
  seatNumber: number;
  secretCode: string;
  subjectSecrets: Record<string, string>;
  periodId: string;
  groupId: string;
  roomId: string;
  committeeNumber: number;
  committeeName: string;
  buildingName: string;
  floor: string;
  deskIndex: number;
  rowIndex: number;
  colIndex: number;
}

export interface ExamCommitteeSummary {
  committeeNumber: number;
  roomId: string;
  roomName: string;
  buildingId: string;
  buildingName: string;
  floor: string;
  periodId: string;
  groupId: string;
  examCapacity: number;
  columnsCount: number;
  assignedCount: number;
  gradeBreakdown: Array<{ gradeNum: number; gradeLabel: string; count: number; quota: number }>;
  seatRangeByGrade: Array<{ gradeNum: number; gradeLabel: string; minSeat: number; maxSeat: number }>;
}

export interface ExamControlConfig {
  examTitle: string;
  buildings: ExamBuilding[];
  rooms: ExamRoom[];
  periods: ExamPeriod[];
  groups: ExamDistributionGroup[];
  seatRangeStarts: Record<number, number>;
  perSubjectSecret: boolean;
  assignments: ExamSeatAssignment[];
  committees: ExamCommitteeSummary[];
  confirmedAt: string | null;
  lastDistributedGroupId: string | null;
}

export interface AcademicYearSubjectScore {
  subjectName: string;
  monthlyAvg: number;
  midtermScore: number;
  finalScore: number;
  total: number;
  maxTotal: number;
}

export interface AcademicYearRecord {
  id: string;
  academicYear: string;
  gradeLabel: string;
  sectionCode: string;
  gpaPct: number;
  rankLabel: string;
  resultStatus: 'ناجح' | 'راسب' | 'مكمل' | 'قيد الدراسة';
  subjects: AcademicYearSubjectScore[];
}

export interface StudentBehaviorRecord {
  id: string;
  studentId: string;
  kind: 'positive' | 'disciplinary';
  category: string;
  title: string;
  points: number;
  date: string;
  recordedBy: string;
  guardianSigned?: boolean;
  notes?: string;
}

export interface StaffLeaveRequest {
  id: string;
  staffId: string;
  leaveType: 'سنوية' | 'مرضية' | 'طارئة';
  startDate: string;
  endDate: string;
  days: number;
  reason: string;
  status: 'معتمدة' | 'مرفوضة' | 'قيد المراجعة';
}

export interface StaffFinancialLedgerItem {
  id: string;
  staffId: string;
  date: string;
  kind: 'salary' | 'advance' | 'repayment' | 'bonus' | 'deduction';
  title: string;
  amount: number;
  monthlyInstallment?: number;
  note?: string;
  settled?: boolean;
}

export interface StaffPayrollSlip {
  id: string;
  staffId: string;
  monthKey: string;
  monthLabel: string;
  basePay: number;
  allowancesTotal: number;
  substitutePay: number;
  bonuses: number;
  deductions: number;
  advanceInstallment: number;
  netPay: number;
  status: 'مصروف' | 'مستحق الصرف';
}

export interface StaffEvalItem {
  id: string;
  staffId: string;
  date: string;
  kind: 'supervision' | 'admin_eval' | 'training' | 'appreciation' | 'warning';
  title: string;
  evaluator: string;
  score?: number;
  criteria?: {
    classroomMgmt: number;
    curriculumCommit: number;
    preparation: number;
  };
  note?: string;
}

export interface StaffDocumentItem {
  id: string;
  staffId: string;
  docType: 'هوية / جواز' | 'شهادة جامعية' | 'عقد العمل الموقع' | 'السيرة الذاتية' | 'شهادة خبرة';
  title: string;
  status: 'مكتمل' | 'قيد المراجعة' | 'ناقص';
  uploadedAt: string;
  fileName?: string;
}

export interface StaffCustodyItem {
  id: string;
  staffId: string;
  itemName: string;
  category: 'مفاتيح' | 'جهاز لوحي / لابتوب' | 'كتب معلم' | 'أدوات مختبر' | 'عهدة إدارية';
  serialOrCode: string;
  deliveredDate: string;
  returnedDate?: string;
  status: 'مسلمة للموظف' | 'مسترجعة';
  notes?: string;
}

export interface StaffPastAssignment {
  academicYear: string;
  subject: string;
  section: string;
  hours: number;
  roleLabel: string;
}
