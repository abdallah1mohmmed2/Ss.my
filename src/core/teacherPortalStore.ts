import { cloudSync } from './cloudSync';
import { store } from './store';
import {
  resolveTeacherIdentity,
  type BehaviorTagKind,
  type TeacherBehaviorEvent,
  type TeacherCurriculumPlan,
  type TeacherIdentity,
  type TeacherLessonLog,
  type TeacherQuickNote,
} from './teacherPortalLogic';

const STORAGE_KEY = 'ys_teacher_portal_v1';

export interface TeacherPortalState {
  lessonLogs: TeacherLessonLog[];
  curriculumPlans: TeacherCurriculumPlan[];
  quickNotes: TeacherQuickNote[];
  behaviorEvents: TeacherBehaviorEvent[];
  allowTermExamEntry: boolean;
  periodAlertsEnabled: boolean;
  lastGsyncAt: string | null;
}

function createInitialTeacherState(): TeacherPortalState {
  return {
    lessonLogs: [
      {
        id: 'LL-1',
        teacherId: 'EMP-129',
        classCode: '2/ث - أ',
        subjectKey: 'math',
        date: '2026-12-14',
        lessonTitle: 'الدوال المثلثية وتطبيقاتها',
        pageRef: 'ص 64 - 68',
        lessonIndex: 9,
        notes: 'حل تمارين 1 إلى 4 جماعياً',
      },
      {
        id: 'LL-2',
        teacherId: 'EMP-129',
        classCode: '1/ث - أ',
        subjectKey: 'math',
        date: '2026-12-15',
        lessonTitle: 'حل المعادلات الخطية بمتغيرين',
        pageRef: 'ص 42 - 46',
        lessonIndex: 7,
      },
    ],
    curriculumPlans: [
      {
        subjectKey: 'math',
        classCode: '2/ث - أ',
        totalLessons: 20,
        expectedLessonNow: 10,
        termLabel: 'الفصل الدراسي الأول',
      },
      {
        subjectKey: 'math',
        classCode: '1/ث - أ',
        totalLessons: 18,
        expectedLessonNow: 9,
        termLabel: 'الفصل الدراسي الأول',
      },
    ],
    quickNotes: [
      {
        id: 'QN-1',
        teacherId: 'EMP-129',
        classCode: '2/ث - أ',
        text: 'اختبار شفهي قصير للطلاب المتعثرين في بداية الحصة القادمة',
        done: false,
        createdAt: '2026-12-16',
      },
      {
        id: 'QN-2',
        teacherId: 'EMP-129',
        classCode: '1/ث - أ',
        text: 'إحضار مسطرة الرسم البياني لشرح الدرس الجديد',
        done: false,
        createdAt: '2026-12-16',
      },
    ],
    behaviorEvents: [
      {
        id: 'BE-1',
        studentId: 'ST-2110',
        classCode: '2/ث - أ',
        subjectKey: 'math',
        kind: 'star',
        date: '2026-12-15',
      },
      {
        id: 'BE-2',
        studentId: 'ST-2041',
        classCode: '2/ث - أ',
        subjectKey: 'math',
        kind: 'missing_hw',
        date: '2026-12-15',
      },
    ],
    allowTermExamEntry: false,
    periodAlertsEnabled: false,
    lastGsyncAt: null,
  };
}

class TeacherPortalStore {
  state: TeacherPortalState;

  constructor() {
    this.state = this.load();
  }

  private load(): TeacherPortalState {
    try {
      if (typeof window === 'undefined' || !window.localStorage) {
        return createInitialTeacherState();
      }
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return createInitialTeacherState();
      const parsed = JSON.parse(raw) as Partial<TeacherPortalState>;
      const fallback = createInitialTeacherState();
      return {
        lessonLogs: Array.isArray(parsed.lessonLogs) ? parsed.lessonLogs : fallback.lessonLogs,
        curriculumPlans: Array.isArray(parsed.curriculumPlans)
          ? parsed.curriculumPlans
          : fallback.curriculumPlans,
        quickNotes: Array.isArray(parsed.quickNotes) ? parsed.quickNotes : fallback.quickNotes,
        behaviorEvents: Array.isArray(parsed.behaviorEvents)
          ? parsed.behaviorEvents
          : fallback.behaviorEvents,
        allowTermExamEntry: Boolean(parsed.allowTermExamEntry),
        periodAlertsEnabled: Boolean(parsed.periodAlertsEnabled),
        lastGsyncAt: typeof parsed.lastGsyncAt === 'string' ? parsed.lastGsyncAt : null,
      };
    } catch {
      return createInitialTeacherState();
    }
  }

  private persist() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      }
    } catch {
      // Ignore quota restrictions
    }
  }

  isTeacherMode(): boolean {
    const snap = cloudSync.snapshot;
    if (snap.user && !snap.isWorkspaceOwner && snap.activeRole === 'teacher') {
      return true;
    }
    return store.state.currentRole === 'teacher';
  }

  getActiveIdentity(): TeacherIdentity {
    const snap = cloudSync.snapshot;
    const activeMember = snap.user ? snap.activeMember : null;
    const impersonatingName = store.state.impersonating?.name || null;
    return resolveTeacherIdentity({
      staff: store.state.staff,
      assignments: store.state.assignments,
      activeMember,
      impersonatingName,
      allowTermExamEntry: this.state.allowTermExamEntry,
    });
  }

  addLessonLog(entry: Omit<TeacherLessonLog, 'id'>): TeacherLessonLog {
    const item: TeacherLessonLog = {
      ...entry,
      id: `LL-${Date.now()}`,
    };
    this.state.lessonLogs.unshift(item);
    this.persist();
    store.update((d) => {
      d.offlineQueueCount += 1;
    });
    return item;
  }

  deleteLessonLog(id: string) {
    this.state.lessonLogs = this.state.lessonLogs.filter((l) => l.id !== id);
    this.persist();
  }

  getOrCreatePlan(subjectKey: string, classCode: string): TeacherCurriculumPlan {
    const found = this.state.curriculumPlans.find(
      (p) => p.subjectKey === subjectKey && p.classCode === classCode
    );
    if (found) return found;
    return {
      subjectKey,
      classCode,
      totalLessons: 20,
      expectedLessonNow: 8,
      termLabel: 'الفصل الدراسي الأول',
    };
  }

  updatePlan(plan: TeacherCurriculumPlan) {
    const idx = this.state.curriculumPlans.findIndex(
      (p) => p.subjectKey === plan.subjectKey && p.classCode === plan.classCode
    );
    if (idx >= 0) {
      this.state.curriculumPlans[idx] = plan;
    } else {
      this.state.curriculumPlans.push(plan);
    }
    this.persist();
  }

  addQuickNote(teacherId: string, classCode: string, text: string): TeacherQuickNote {
    const item: TeacherQuickNote = {
      id: `QN-${Date.now()}`,
      teacherId,
      classCode,
      text: text.trim().slice(0, 240),
      done: false,
      createdAt: new Date().toISOString().slice(0, 10),
    };
    this.state.quickNotes.unshift(item);
    this.persist();
    return item;
  }

  toggleQuickNote(id: string) {
    const note = this.state.quickNotes.find((n) => n.id === id);
    if (note) {
      note.done = !note.done;
      this.persist();
    }
  }

  deleteQuickNote(id: string) {
    this.state.quickNotes = this.state.quickNotes.filter((n) => n.id !== id);
    this.persist();
  }

  recordBehaviorTag(params: {
    studentId: string;
    classCode: string;
    subjectKey: string;
    kind: BehaviorTagKind;
    date?: string;
    note?: string;
  }): TeacherBehaviorEvent {
    const ev: TeacherBehaviorEvent = {
      id: `BE-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      studentId: params.studentId,
      classCode: params.classCode,
      subjectKey: params.subjectKey,
      kind: params.kind,
      date: params.date || store.state.selectedAttendanceDate,
      note: params.note,
    };
    this.state.behaviorEvents.unshift(ev);
    this.persist();
    return ev;
  }

  getStudentTagCounts(studentId: string, subjectKey: string): Record<BehaviorTagKind, number> {
    const counts: Record<BehaviorTagKind, number> = {
      star: 0,
      forgot_book: 0,
      noise: 0,
      missing_hw: 0,
    };
    for (const ev of this.state.behaviorEvents) {
      if (ev.studentId === studentId && ev.subjectKey === subjectKey) {
        counts[ev.kind] = (counts[ev.kind] || 0) + 1;
      }
    }
    return counts;
  }

  setPeriodAlerts(enabled: boolean) {
    this.state.periodAlertsEnabled = enabled;
    this.persist();
  }

  markGsyncExported() {
    this.state.lastGsyncAt = new Date().toLocaleTimeString('ar-YE-u-nu-latn', {
      hour: '2-digit',
      minute: '2-digit',
    });
    this.persist();
  }
}

export const teacherPortalStore = new TeacherPortalStore();
