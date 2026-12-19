import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  OperationType,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
} from './firebase';
import { store, type AppState } from './store';

export type CloudSyncStatus = 'signed_out' | 'idle' | 'syncing' | 'synced' | 'error' | 'offline';

export interface CloudAuthSnapshot {
  authReady: boolean;
  user: User | null;
  status: CloudSyncStatus;
  lastSyncedAt: string | null;
  lastError: string | null;
  workspaceId: string | null;
}

const BOOTSTRAP_ADMIN_EMAIL = 'mohmmed1abdallah2@gmail.com';
const MAX_SAFE_ID = 64;

function sanitizeDocId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, MAX_SAFE_ID);
  return cleaned || 'doc_item';
}

function stripUndefinedDeep<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

const RECORD_LIST_KEYS = [
  'classes',
  'subjects',
  'timetable',
  'teacherDailyLogs',
  'teacherEvals',
  'dailyDutyRoster',
  'gradebookRows',
  'controlRows',
  'financeAccounts',
  'textbookCustody',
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

const RECORD_MAP_KEYS = [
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
] as const;

type CloudListener = (snap: CloudAuthSnapshot) => void;

class CloudSyncService {
  snapshot: CloudAuthSnapshot = {
    authReady: false,
    user: null,
    status: 'signed_out',
    lastSyncedAt: null,
    lastError: null,
    workspaceId: null,
  };

  private listeners = new Set<CloudListener>();
  private debounceTimer: number | null = null;
  private isApplyingRemote = false;
  private initialized = false;

  subscribe(fn: CloudListener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit() {
    for (const fn of this.listeners) {
      fn({ ...this.snapshot });
    }
  }

  private workspaceIdFor(uid: string): string {
    return sanitizeDocId(`ws_${uid}`);
  }

  init() {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;

    onAuthStateChanged(auth, async (user) => {
      if (!user) {
        this.snapshot = {
          authReady: true,
          user: null,
          status: 'signed_out',
          lastSyncedAt: null,
          lastError: null,
          workspaceId: null,
        };
        this.emit();
        return;
      }

      const workspaceId = this.workspaceIdFor(user.uid);
      this.snapshot = {
        authReady: true,
        user,
        status: navigator.onLine ? 'idle' : 'offline',
        lastSyncedAt: this.snapshot.lastSyncedAt,
        lastError: null,
        workspaceId,
      };
      this.emit();

      if (navigator.onLine) {
        try {
          await this.ensureUserProfile(user);
          await this.pullWorkspace(user.uid);
        } catch (err) {
          this.snapshot.status = 'error';
          this.snapshot.lastError = err instanceof Error ? err.message : String(err);
          this.emit();
        }
      }
    });

    // Listen to local store changes and debounce-sync to Firestore when signed in
    store.subscribe(() => {
      if (this.isApplyingRemote) return;
      if (!this.snapshot.user || !this.snapshot.user.emailVerified) return;
      if (!navigator.onLine) {
        this.snapshot.status = 'offline';
        this.emit();
        return;
      }
      if (this.debounceTimer !== null) {
        window.clearTimeout(this.debounceTimer);
      }
      this.debounceTimer = window.setTimeout(() => {
        this.debounceTimer = null;
        void this.pushWorkspace();
      }, 2200);
    });
  }

  async signInWithGoogle(): Promise<{ ok: boolean; error?: string }> {
    try {
      await signInWithPopup(auth, googleProvider);
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر تسجيل الدخول بحساب Google';
      this.snapshot.status = 'error';
      this.snapshot.lastError = msg;
      this.emit();
      return { ok: false, error: msg };
    }
  }

  async logOut(): Promise<void> {
    if (this.debounceTimer !== null) {
      window.clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    await signOut(auth);
  }

  private async ensureUserProfile(user: User) {
    if (!user.emailVerified) return;
    const uid = sanitizeDocId(user.uid);
    const userPath = `users/${uid}`;
    const privatePath = `users/${uid}/private/info`;
    try {
      const snap = await getDoc(doc(db, 'users', uid));
      const role =
        user.email === BOOTSTRAP_ADMIN_EMAIL ? 'principal' : 'teacher';
      if (!snap.exists()) {
        await setDoc(doc(db, 'users', uid), {
          uid,
          displayName: (user.displayName || 'مستخدم المنظومة').slice(0, 120),
          role,
          ...(user.photoURL ? { photoURL: user.photoURL.slice(0, 512) } : {}),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      if (user.email) {
        const privSnap = await getDoc(doc(db, 'users', uid, 'private', 'info'));
        if (!privSnap.exists()) {
          await setDoc(doc(db, 'users', uid, 'private', 'info'), {
            uid,
            email: user.email.slice(0, 200),
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(
            doc(db, 'users', uid, 'private', 'info'),
            {
              uid,
              email: user.email.slice(0, 200),
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${userPath} / ${privatePath}`);
    }
  }

  async pushWorkspace(): Promise<{ ok: boolean; error?: string }> {
    const user = this.snapshot.user;
    if (!user) return { ok: false, error: 'يرجى تسجيل الدخول أولاً.' };
    if (!user.emailVerified) return { ok: false, error: 'يجب توثيق البريد الإلكتروني للحفظ السحابي.' };
    if (!navigator.onLine) {
      this.snapshot.status = 'offline';
      this.emit();
      return { ok: false, error: 'أنت تعمل دون اتصال بالإنترنت حالياً.' };
    }

    const uid = sanitizeDocId(user.uid);
    const workspaceId = this.workspaceIdFor(uid);
    const wsPath = `workspaces/${workspaceId}`;

    this.snapshot.status = 'syncing';
    this.snapshot.lastError = null;
    this.emit();

    try {
      const s = store.state;
      const wsRef = doc(db, 'workspaces', workspaceId);
      const existingWs = await getDoc(wsRef);

      if (!existingWs.exists()) {
        await setDoc(wsRef, {
          ownerId: uid,
          schoolName: (s.letterhead.school || 'المدرسة').slice(0, 200),
          academicYearLabel: (s.schoolCalendar.academicYearLabel || '2026 - 2027').slice(0, 60),
          letterhead: stripUndefinedDeep(s.letterhead),
          schemaVersion: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(
          wsRef,
          {
            schoolName: (s.letterhead.school || 'المدرسة').slice(0, 200),
            academicYearLabel: (s.schoolCalendar.academicYearLabel || '2026 - 2027').slice(0, 60),
            letterhead: stripUndefinedDeep(s.letterhead),
            schemaVersion: 1,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }

      // Write separated students, staff, and domain record slices in bounded batches (<= 400 ops/batch)
      const batch = writeBatch(db);

      for (const st of s.students.slice(0, 150)) {
        const sid = sanitizeDocId(st.id);
        batch.set(
          doc(db, 'workspaces', workspaceId, 'students', sid),
          {
            ownerId: uid,
            id: sid,
            data: stripUndefinedDeep(st),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }

      for (const member of s.staff.slice(0, 100)) {
        const mid = sanitizeDocId(member.id);
        batch.set(
          doc(db, 'workspaces', workspaceId, 'staff', mid),
          {
            ownerId: uid,
            id: mid,
            data: stripUndefinedDeep(member),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }

      for (const key of RECORD_LIST_KEYS) {
        const items = s[key];
        batch.set(
          doc(db, 'workspaces', workspaceId, 'records', key),
          {
            ownerId: uid,
            kind: key,
            payload: { items: stripUndefinedDeep(items) },
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }

      for (const key of RECORD_MAP_KEYS) {
        const value = s[key];
        batch.set(
          doc(db, 'workspaces', workspaceId, 'records', key),
          {
            ownerId: uid,
            kind: key,
            payload: { data: stripUndefinedDeep(value) },
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }

      await batch.commit();

      this.snapshot.status = 'synced';
      this.snapshot.lastSyncedAt = new Date().toLocaleTimeString('ar-YE-u-nu-latn', {
        hour: '2-digit',
        minute: '2-digit',
      });
      this.snapshot.lastError = null;
      this.emit();
      return { ok: true };
    } catch (error) {
      this.snapshot.status = 'error';
      this.snapshot.lastError = error instanceof Error ? error.message : String(error);
      this.emit();
      handleFirestoreError(error, OperationType.WRITE, wsPath);
    }
  }

  async pullWorkspace(uidRaw?: string): Promise<{ ok: boolean; loaded: boolean; error?: string }> {
    const user = this.snapshot.user;
    const uid = sanitizeDocId(uidRaw || user?.uid || '');
    if (!uid) return { ok: false, loaded: false, error: 'يرجى تسجيل الدخول أولاً.' };

    const workspaceId = this.workspaceIdFor(uid);
    const wsPath = `workspaces/${workspaceId}`;

    try {
      const wsSnap = await getDoc(doc(db, 'workspaces', workspaceId));
      if (!wsSnap.exists()) {
        return { ok: true, loaded: false };
      }

      const wsData = wsSnap.data();
      const [studentsSnap, staffSnap, recordsSnap] = await Promise.all([
        getDocs(query(collection(db, 'workspaces', workspaceId, 'students'), where('ownerId', '==', uid), limit(200))),
        getDocs(query(collection(db, 'workspaces', workspaceId, 'staff'), where('ownerId', '==', uid), limit(150))),
        getDocs(query(collection(db, 'workspaces', workspaceId, 'records'), where('ownerId', '==', uid), limit(60))),
      ]);

      this.isApplyingRemote = true;
      try {
        store.update((draft) => {
          if (wsData.letterhead && typeof wsData.letterhead === 'object') {
            draft.letterhead = { ...draft.letterhead, ...(wsData.letterhead as AppState['letterhead']) };
          }
          if (!studentsSnap.empty) {
            draft.students = studentsSnap.docs.map((d) => d.data().data as AppState['students'][number]);
          }
          if (!staffSnap.empty) {
            draft.staff = staffSnap.docs.map((d) => d.data().data as AppState['staff'][number]);
          }
          for (const recDoc of recordsSnap.docs) {
            const kind = recDoc.data().kind as string;
            const payload = recDoc.data().payload as { items?: unknown; data?: unknown } | undefined;
            if (!payload) continue;
            if ((RECORD_LIST_KEYS as readonly string[]).includes(kind) && Array.isArray(payload.items)) {
              (draft as unknown as Record<string, unknown>)[kind] = payload.items;
            } else if ((RECORD_MAP_KEYS as readonly string[]).includes(kind) && payload.data && typeof payload.data === 'object') {
              (draft as unknown as Record<string, unknown>)[kind] = payload.data;
            }
          }
        });
      } finally {
        this.isApplyingRemote = false;
      }

      this.snapshot.status = 'synced';
      this.snapshot.lastSyncedAt = new Date().toLocaleTimeString('ar-YE-u-nu-latn', {
        hour: '2-digit',
        minute: '2-digit',
      });
      this.snapshot.lastError = null;
      this.emit();
      return { ok: true, loaded: true };
    } catch (error) {
      this.snapshot.status = 'error';
      this.snapshot.lastError = error instanceof Error ? error.message : String(error);
      this.emit();
      handleFirestoreError(error, OperationType.GET, wsPath);
    }
  }
}

export const cloudSync = new CloudSyncService();
