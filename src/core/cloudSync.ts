import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type QueryConstraint,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import {
  CLOUD_RECORD_LIST_KEYS,
  CLOUD_RECORD_MAP_KEYS,
  CLOUD_ROLE_META,
  buildInviteId,
  chunkArray,
  cloudRoleToAppRole,
  computeDeletedIds,
  filterStudentsForMember,
  getReadableRecordKeys,
  getWritableRecordKeys,
  hasSyncConflict,
  normalizeInviteEmail,
  parseInviteCode,
  resolveCloudAccessState,
  sanitizeCloudId,
  validateInvitePayload,
  type CloudAccessState,
  type CloudInviteRecord,
  type CloudMemberRecord,
  type CloudMemberRole,
  type CloudMemberStatus,
  type MemberIndexRecord,
} from './cloudRbac';
import { auth, db, googleProvider } from './firebase';
import { store, type AppState } from './store';

export type CloudSyncStatus = 'signed_out' | 'idle' | 'syncing' | 'synced' | 'error' | 'offline' | 'conflict';

export interface SyncConflictInfo {
  workspaceId: string;
  remoteUpdatedAtMs: number;
  localDirtyAtMs: number;
}

export interface CloudAuthSnapshot {
  authReady: boolean;
  loadingAccess: boolean;
  accessState: CloudAccessState;
  user: User | null;
  status: CloudSyncStatus;
  lastSyncedAt: string | null;
  lastError: string | null;
  workspaceId: string | null;
  workspaceOwnerId: string | null;
  workspaceSchoolName: string | null;
  activeRole: CloudMemberRole | null;
  activeMember: CloudMemberRecord | null;
  isWorkspaceOwner: boolean;
  isBootstrapAdmin: boolean;
  hasOwnedWorkspace: boolean;
  hasSuspendedMembership: boolean;
  syncConflict: SyncConflictInfo | null;
  members: CloudMemberRecord[];
  invites: CloudInviteRecord[];
  myMemberships: MemberIndexRecord[];
  pendingUserInvites: MemberIndexRecord[];
  pendingUrlInvite: { workspaceId: string; inviteId: string } | null;
  teamLoaded: boolean;
}

interface WorkspaceSyncMeta {
  lastPulledRemoteMs: number;
  localDirty: boolean;
  localDirtyAtMs: number;
  lastSyncedStudentIds: string[];
  lastSyncedStaffIds: string[];
}

const BOOTSTRAP_ADMIN_EMAIL = 'mohmmed1abdallah2@gmail.com';
const ACTIVE_WS_STORAGE_KEY = 'ys_active_workspace_v1';
const BATCH_CHUNK_SIZE = 400;
const PULL_PAGE_SIZE = 500;

function buildIndexDocId(workspaceId: string, inviteId: string): string {
  return `${sanitizeCloudId(workspaceId, 28)}_${sanitizeCloudId(inviteId, 32)}`;
}

function buildSyncMetaKey(uid: string, workspaceId: string): string {
  return `ys_sync_meta_${sanitizeCloudId(uid, 64)}_${sanitizeCloudId(workspaceId, 64)}`;
}

function readSyncMeta(uid: string, workspaceId: string): WorkspaceSyncMeta {
  const empty: WorkspaceSyncMeta = {
    lastPulledRemoteMs: 0,
    localDirty: false,
    localDirtyAtMs: 0,
    lastSyncedStudentIds: [],
    lastSyncedStaffIds: [],
  };
  try {
    if (typeof window === 'undefined' || !window.localStorage) return empty;
    const raw = window.localStorage.getItem(buildSyncMetaKey(uid, workspaceId));
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<WorkspaceSyncMeta>;
    return {
      lastPulledRemoteMs: Number(parsed.lastPulledRemoteMs || 0),
      localDirty: Boolean(parsed.localDirty),
      localDirtyAtMs: Number(parsed.localDirtyAtMs || 0),
      lastSyncedStudentIds: Array.isArray(parsed.lastSyncedStudentIds)
        ? parsed.lastSyncedStudentIds.map(String)
        : [],
      lastSyncedStaffIds: Array.isArray(parsed.lastSyncedStaffIds)
        ? parsed.lastSyncedStaffIds.map(String)
        : [],
    };
  } catch {
    return empty;
  }
}

function writeSyncMeta(uid: string, workspaceId: string, meta: WorkspaceSyncMeta) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(buildSyncMetaKey(uid, workspaceId), JSON.stringify(meta));
  } catch {
    // Ignore storage quota errors
  }
}

function readSavedWorkspaceId(uid?: string): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const key = uid ? `${ACTIVE_WS_STORAGE_KEY}_${sanitizeCloudId(uid, 64)}` : ACTIVE_WS_STORAGE_KEY;
    const raw = window.localStorage.getItem(key) || window.localStorage.getItem(ACTIVE_WS_STORAGE_KEY);
    return raw && /^[a-zA-Z0-9_-]{3,64}$/.test(raw) ? raw : null;
  } catch {
    return null;
  }
}

function writeSavedWorkspaceId(workspaceId: string | null, uid?: string) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const key = uid ? `${ACTIVE_WS_STORAGE_KEY}_${sanitizeCloudId(uid, 64)}` : ACTIVE_WS_STORAGE_KEY;
    if (workspaceId) {
      window.localStorage.setItem(key, workspaceId);
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors
  }
}

function readJoinParamFromUrl(): { workspaceId: string; inviteId: string } | null {
  if (typeof window === 'undefined') return null;
  try {
    const url = new URL(window.location.href);
    const ws = url.searchParams.get('join');
    const inv = url.searchParams.get('invite');
    if (ws && inv) {
      return parseInviteCode(`${ws}:${inv}`);
    }
  } catch {
    // Ignore malformed URLs
  }
  return null;
}

function clearJoinParamFromUrl() {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('join') || url.searchParams.has('invite')) {
      url.searchParams.delete('join');
      url.searchParams.delete('invite');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    }
  } catch {
    // Ignore history API restrictions
  }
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

function timestampToMs(val: unknown): number {
  if (!val || typeof val !== 'object') return 0;
  const candidate = val as { toMillis?: () => number; seconds?: number };
  if (typeof candidate.toMillis === 'function') return candidate.toMillis();
  if (typeof candidate.seconds === 'number') return candidate.seconds * 1000;
  return 0;
}

async function fetchAllDocsPaginated(
  pathSegments: [string, ...string[]],
  extraConstraints: QueryConstraint[] = []
): Promise<QueryDocumentSnapshot[]> {
  const colRef = collection(db, ...pathSegments);
  const allDocs: QueryDocumentSnapshot[] = [];
  let cursor: QueryDocumentSnapshot | null = null;

  while (true) {
    const constraints: QueryConstraint[] = [...extraConstraints, limit(PULL_PAGE_SIZE)];
    if (cursor) constraints.push(startAfter(cursor));
    const snap = await getDocs(query(colRef, ...constraints));
    allDocs.push(...snap.docs);
    if (snap.docs.length < PULL_PAGE_SIZE) break;
    cursor = snap.docs[snap.docs.length - 1];
  }
  return allDocs;
}

type BatchOp = (batch: ReturnType<typeof writeBatch>) => void;

async function commitOperationsInChunks(ops: BatchOp[]): Promise<void> {
  if (!ops.length) return;
  for (const chunk of chunkArray(ops, BATCH_CHUNK_SIZE)) {
    const batch = writeBatch(db);
    for (const fn of chunk) fn(batch);
    await batch.commit();
  }
}

type CloudListener = (snap: CloudAuthSnapshot) => void;

class CloudSyncService {
  snapshot: CloudAuthSnapshot = {
    authReady: false,
    loadingAccess: false,
    accessState: 'loading',
    user: null,
    status: 'signed_out',
    lastSyncedAt: null,
    lastError: null,
    workspaceId: null,
    workspaceOwnerId: null,
    workspaceSchoolName: null,
    activeRole: null,
    activeMember: null,
    isWorkspaceOwner: false,
    isBootstrapAdmin: false,
    hasOwnedWorkspace: false,
    hasSuspendedMembership: false,
    syncConflict: null,
    members: [],
    invites: [],
    myMemberships: [],
    pendingUserInvites: [],
    pendingUrlInvite: null,
    teamLoaded: false,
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

  private computeAccessState(): CloudAccessState {
    const u = this.snapshot.user;
    return resolveCloudAccessState({
      authReady: this.snapshot.authReady,
      hasUser: Boolean(u),
      emailVerified: Boolean(u?.emailVerified),
      loadingAccess: this.snapshot.loadingAccess,
      isBootstrapAdmin: this.snapshot.isBootstrapAdmin,
      hasOwnedWorkspace: this.snapshot.hasOwnedWorkspace,
      hasActiveMembership: this.snapshot.myMemberships.length > 0 || Boolean(this.snapshot.activeMember && this.snapshot.activeMember.status === 'active'),
      hasSuspendedMembership: this.snapshot.hasSuspendedMembership,
      hasPendingInvites: this.snapshot.pendingUserInvites.length > 0,
      hasPendingUrlInvite: Boolean(this.snapshot.pendingUrlInvite),
      hasFatalError: this.snapshot.status === 'error' && !this.snapshot.workspaceId,
    });
  }

  private emit() {
    this.snapshot.accessState = this.computeAccessState();
    for (const fn of this.listeners) {
      fn({ ...this.snapshot });
    }
  }

  ownWorkspaceIdFor(uid: string): string {
    return sanitizeCloudId(`ws_${uid}`);
  }

  init() {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;
    this.snapshot.pendingUrlInvite = readJoinParamFromUrl();

    onAuthStateChanged(auth, async (user) => {
      if (this.debounceTimer !== null) {
        window.clearTimeout(this.debounceTimer);
        this.debounceTimer = null;
      }

      if (!user) {
        // Never delete local data on sign-out — just switch back safely to legacy local scope
        this.isApplyingRemote = true;
        try {
          store.switchStorageScope(null);
        } finally {
          this.isApplyingRemote = false;
        }
        this.snapshot = {
          authReady: true,
          loadingAccess: false,
          accessState: 'signed_out',
          user: null,
          status: 'signed_out',
          lastSyncedAt: null,
          lastError: null,
          workspaceId: null,
          workspaceOwnerId: null,
          workspaceSchoolName: null,
          activeRole: null,
          activeMember: null,
          isWorkspaceOwner: false,
          isBootstrapAdmin: false,
          hasOwnedWorkspace: false,
          hasSuspendedMembership: false,
          syncConflict: null,
          members: [],
          invites: [],
          myMemberships: [],
          pendingUserInvites: [],
          pendingUrlInvite: readJoinParamFromUrl(),
          teamLoaded: false,
        };
        this.emit();
        return;
      }

      const isBootstrapAdmin =
        Boolean(user.emailVerified) &&
        normalizeInviteEmail(user.email || '') === BOOTSTRAP_ADMIN_EMAIL;

      this.snapshot = {
        ...this.snapshot,
        authReady: true,
        loadingAccess: Boolean(user.emailVerified && navigator.onLine),
        user,
        isBootstrapAdmin,
        hasOwnedWorkspace: false,
        hasSuspendedMembership: false,
        syncConflict: null,
        activeMember: null,
        activeRole: null,
        isWorkspaceOwner: false,
        workspaceId: null,
        workspaceOwnerId: null,
        workspaceSchoolName: null,
        myMemberships: [],
        pendingUserInvites: [],
        members: [],
        invites: [],
        teamLoaded: false,
        status: navigator.onLine ? 'idle' : 'offline',
        lastError: null,
        pendingUrlInvite: readJoinParamFromUrl(),
      };
      this.emit();

      if (user.emailVerified && navigator.onLine) {
        await this.refreshSessionAccess(user);
      } else if (user.emailVerified && !navigator.onLine) {
        // Offline resume: if user previously used a workspace on this device, allow local work
        const saved = readSavedWorkspaceId(user.uid);
        if (saved && store.hasStoredScope(`${user.uid}_${saved}`)) {
          this.isApplyingRemote = true;
          try {
            store.switchStorageScope(`${user.uid}_${saved}`);
          } finally {
            this.isApplyingRemote = false;
          }
          this.snapshot.workspaceId = saved;
          this.snapshot.hasOwnedWorkspace = saved === this.ownWorkspaceIdFor(user.uid);
          this.snapshot.loadingAccess = false;
          this.emit();
        }
      }
    });

    // Listen to local store changes and debounce-sync to Firestore ONLY when authorized & ready
    store.subscribe(() => {
      if (this.isApplyingRemote) return;
      if (!this.snapshot.user || !this.snapshot.user.emailVerified) return;
      if (this.snapshot.accessState !== 'ready') return;
      if (!this.snapshot.workspaceId) return;

      const uid = sanitizeCloudId(this.snapshot.user.uid, 128);
      const wsId = this.snapshot.workspaceId;
      const meta = readSyncMeta(uid, wsId);
      meta.localDirty = true;
      meta.localDirtyAtMs = Date.now();
      writeSyncMeta(uid, wsId, meta);

      if (!navigator.onLine) {
        this.snapshot.status = 'offline';
        this.emit();
        return;
      }
      if (this.snapshot.syncConflict) return;
      if (this.debounceTimer !== null) {
        window.clearTimeout(this.debounceTimer);
      }
      this.debounceTimer = window.setTimeout(() => {
        this.debounceTimer = null;
        void this.pushWorkspace();
      }, 2200);
    });
  }

  async refreshSessionAccess(userOverride?: User): Promise<void> {
    const user = userOverride || this.snapshot.user;
    if (!user || !user.emailVerified) return;

    this.snapshot.loadingAccess = true;
    this.snapshot.lastError = null;
    this.emit();

    try {
      await this.ensureUserProfile(user);
      await this.discoverMembershipsAndInvites(user);

      // Check whether this user already owns a workspace document
      const ownWsId = this.ownWorkspaceIdFor(user.uid);
      let ownsExistingWs = false;
      try {
        const ownSnap = await getDoc(doc(db, 'workspaces', ownWsId));
        ownsExistingWs = ownSnap.exists() && ownSnap.data()?.ownerId === user.uid;
      } catch {
        // Non-owner or missing workspace is expected for invited users
        ownsExistingWs = false;
      }
      this.snapshot.hasOwnedWorkspace = ownsExistingWs;

      const preferred = this.pickInitialWorkspace(user.uid);
      if (preferred) {
        const pullRes = await this.pullWorkspace(preferred);
        if (pullRes.ok && this.canManageMembers()) {
          await this.loadTeamAccess();
        }
      } else {
        // Do NOT auto-create a workspace for unauthorized Google accounts
        this.snapshot.workspaceId = null;
        this.snapshot.activeRole = null;
        this.snapshot.activeMember = null;
        this.snapshot.isWorkspaceOwner = false;
      }
    } catch (err) {
      this.snapshot.status = 'error';
      this.snapshot.lastError = err instanceof Error ? err.message : String(err);
    } finally {
      this.snapshot.loadingAccess = false;
      this.emit();
    }
  }

  canManageMembers(): boolean {
    if (!this.snapshot.user) return false;
    return this.snapshot.isWorkspaceOwner || this.snapshot.activeRole === 'principal';
  }

  private pickInitialWorkspace(uid: string): string | null {
    const saved = readSavedWorkspaceId(uid);
    const ownWs = this.ownWorkspaceIdFor(uid);
    const activeIds = new Set(this.snapshot.myMemberships.map((m) => m.workspaceId));

    if (saved && (activeIds.has(saved) || (saved === ownWs && (this.snapshot.hasOwnedWorkspace || this.snapshot.isBootstrapAdmin)))) {
      return saved;
    }
    if (activeIds.size > 0) {
      return Array.from(activeIds)[0];
    }
    if (this.snapshot.hasOwnedWorkspace || this.snapshot.isBootstrapAdmin) {
      return ownWs;
    }
    return null;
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

  dismissPendingUrlInvite() {
    clearJoinParamFromUrl();
    this.snapshot.pendingUrlInvite = null;
    this.emit();
  }

  private async ensureUserProfile(user: User) {
    if (!user.emailVerified) return;
    const uid = sanitizeCloudId(user.uid, 128);
    try {
      const snap = await getDoc(doc(db, 'users', uid));
      const role =
        normalizeInviteEmail(user.email || '') === BOOTSTRAP_ADMIN_EMAIL
          ? 'principal'
          : 'teacher';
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
        await setDoc(
          doc(db, 'users', uid, 'private', 'info'),
          {
            uid,
            email: normalizeInviteEmail(user.email).slice(0, 200),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }
    } catch (error) {
      console.warn('Could not sync user profile:', error);
    }
  }

  async discoverMembershipsAndInvites(userOverride?: User): Promise<void> {
    const user = userOverride || this.snapshot.user;
    if (!user || !user.email || !user.emailVerified) return;
    const emailLower = normalizeInviteEmail(user.email);
    try {
      const idxSnap = await getDocs(
        query(collection(db, 'memberIndex'), where('email', '==', emailLower), limit(25))
      );
      const records: MemberIndexRecord[] = idxSnap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          workspaceId: String(data.workspaceId || ''),
          inviteId: String(data.inviteId || ''),
          ownerId: String(data.ownerId || ''),
          schoolName: String(data.schoolName || 'مدرسة'),
          email: String(data.email || ''),
          role: data.role as CloudMemberRole,
          status: data.status as MemberIndexRecord['status'],
        };
      });
      this.snapshot.myMemberships = records.filter(
        (r) => r.status === 'active' || r.status === 'accepted'
      );
      this.snapshot.pendingUserInvites = records.filter((r) => r.status === 'pending');
      this.snapshot.hasSuspendedMembership =
        this.snapshot.myMemberships.length === 0 &&
        records.some((r) => r.status === 'suspended');
      this.emit();
    } catch (error) {
      console.warn('Could not fetch memberIndex:', error);
    }
  }

  async switchWorkspace(workspaceIdRaw: string): Promise<{ ok: boolean; error?: string }> {
    const user = this.snapshot.user;
    if (!user) return { ok: false, error: 'يرجى تسجيل الدخول أولاً.' };
    const wsId = sanitizeCloudId(workspaceIdRaw, 64);
    writeSavedWorkspaceId(wsId, user.uid);
    this.snapshot.syncConflict = null;
    const res = await this.pullWorkspace(wsId);
    if (res.ok && this.canManageMembers()) {
      await this.loadTeamAccess();
    }
    return { ok: res.ok, error: res.error };
  }

  async resolveConflictKeepLocal(): Promise<{ ok: boolean; error?: string }> {
    this.snapshot.syncConflict = null;
    return this.pushWorkspace();
  }

  async resolveConflictUseCloud(): Promise<{ ok: boolean; error?: string }> {
    const wsId = this.snapshot.syncConflict?.workspaceId || this.snapshot.workspaceId;
    if (!wsId) return { ok: false, error: 'لا توجد مدرسة محددة.' };
    this.snapshot.syncConflict = null;
    const res = await this.pullWorkspace(wsId, { force: true });
    return { ok: res.ok, error: res.error };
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

    const uid = sanitizeCloudId(user.uid, 128);
    const workspaceId = this.snapshot.workspaceId || (this.snapshot.isBootstrapAdmin ? this.ownWorkspaceIdFor(uid) : null);
    if (!workspaceId) {
      return { ok: false, error: 'لا توجد مدرسة مصرح لك بالكتابة فيها.' };
    }

    this.snapshot.status = 'syncing';
    this.snapshot.lastError = null;
    this.emit();

    try {
      const s = store.state;
      const wsRef = doc(db, 'workspaces', workspaceId);
      const existingWs = await getDoc(wsRef);
      const isNewWs = !existingWs.exists();
      const wsOwnerId = isNewWs
        ? uid
        : sanitizeCloudId(String(existingWs.data().ownerId || uid), 128);
      const isOwner = wsOwnerId === uid;
      const role: CloudMemberRole = isOwner
        ? 'principal'
        : this.snapshot.activeRole || 'teacher';
      const roleMeta = CLOUD_ROLE_META[role];

      if (isNewWs) {
        if (!this.snapshot.isBootstrapAdmin || workspaceId !== this.ownWorkspaceIdFor(uid)) {
          this.snapshot.status = 'error';
          this.snapshot.lastError = 'لا يمكن إنشاء مدرسة غير مصرح بها.';
          this.emit();
          return { ok: false, error: this.snapshot.lastError };
        }
        await setDoc(wsRef, {
          ownerId: uid,
          schoolName: (s.letterhead.school || 'المدرسة').slice(0, 200),
          academicYearLabel: (s.schoolCalendar.academicYearLabel || '2026 - 2027').slice(0, 60),
          letterhead: stripUndefinedDeep(s.letterhead),
          schemaVersion: 2,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        await setDoc(doc(db, 'workspaces', workspaceId, 'members', uid), {
          workspaceId,
          uid,
          email: normalizeInviteEmail(user.email || `${uid}@local.invalid`).slice(0, 200),
          displayName: (user.displayName || 'مدير المدرسة').slice(0, 120),
          role: 'principal',
          status: 'active',
          assignedGrades: [],
          assignedSubjects: [],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        this.snapshot.hasOwnedWorkspace = true;
      } else if (roleMeta.canManageMembers) {
        await updateDoc(wsRef, {
          schoolName: (s.letterhead.school || 'المدرسة').slice(0, 200),
          academicYearLabel: (s.schoolCalendar.academicYearLabel || '2026 - 2027').slice(0, 60),
          letterhead: stripUndefinedDeep(s.letterhead),
          schemaVersion: 2,
          updatedAt: serverTimestamp(),
        });

        if (isOwner) {
          const ownerMemRef = doc(db, 'workspaces', workspaceId, 'members', wsOwnerId);
          const ownerMemSnap = await getDoc(ownerMemRef);
          if (!ownerMemSnap.exists()) {
            await setDoc(ownerMemRef, {
              workspaceId,
              uid,
              email: normalizeInviteEmail(user.email || `${uid}@local.invalid`).slice(0, 200),
              displayName: (user.displayName || 'مدير المدرسة').slice(0, 120),
              role: 'principal',
              status: 'active',
              assignedGrades: [],
              assignedSubjects: [],
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }
      }

      const meta = readSyncMeta(uid, workspaceId);
      const ops: BatchOp[] = [];
      const currentStudentIds: string[] = [];
      const currentStaffIds: string[] = [];

      if (roleMeta.canWriteStudents) {
        for (const st of s.students) {
          const sid = sanitizeCloudId(st.id, 64);
          currentStudentIds.push(sid);
          const ref = doc(db, 'workspaces', workspaceId, 'students', sid);
          const payload = {
            ownerId: wsOwnerId,
            id: sid,
            data: stripUndefinedDeep(st),
            updatedAt: serverTimestamp(),
          };
          ops.push((b) => b.set(ref, payload, { merge: true }));
        }

        // Propagate explicit deletions compared to last synced snapshot (never deletes docs created remotely)
        const deletedStudents = computeDeletedIds(meta.lastSyncedStudentIds, currentStudentIds);
        for (const sid of deletedStudents) {
          const ref = doc(db, 'workspaces', workspaceId, 'students', sanitizeCloudId(sid, 64));
          ops.push((b) => b.delete(ref));
        }
      }

      if (roleMeta.canWriteStaff) {
        for (const member of s.staff) {
          const mid = sanitizeCloudId(member.id, 64);
          currentStaffIds.push(mid);
          const ref = doc(db, 'workspaces', workspaceId, 'staff', mid);
          const payload = {
            ownerId: wsOwnerId,
            id: mid,
            data: stripUndefinedDeep(member),
            updatedAt: serverTimestamp(),
          };
          ops.push((b) => b.set(ref, payload, { merge: true }));
        }

        const deletedStaff = computeDeletedIds(meta.lastSyncedStaffIds, currentStaffIds);
        for (const mid of deletedStaff) {
          const ref = doc(db, 'workspaces', workspaceId, 'staff', sanitizeCloudId(mid, 64));
          ops.push((b) => b.delete(ref));
        }
      }

      const writableKeys = new Set(getWritableRecordKeys(role));

      for (const key of CLOUD_RECORD_LIST_KEYS) {
        if (!writableKeys.has(key)) continue;
        let itemsToSave: unknown[] = s[key];

        // Protect grades of other classes when a scoped teacher saves gradebookRows
        if (key === 'gradebookRows' && role === 'teacher') {
          const allowedStudentIds = new Set(
            filterStudentsForMember(s.students, this.snapshot.activeMember).map((st) => st.id)
          );
          if (!allowedStudentIds.size) continue;
          const remoteGb = await getDoc(doc(db, 'workspaces', workspaceId, 'records', key));
          const remoteItems =
            remoteGb.exists() && Array.isArray(remoteGb.data()?.payload?.items)
              ? (remoteGb.data().payload.items as Array<{ studentId: string }>)
              : [];
          const untouchedOtherRows = remoteItems.filter(
            (r) => !allowedStudentIds.has(r.studentId)
          );
          const myEditedRows = (s.gradebookRows as Array<{ studentId: string }>).filter((r) =>
            allowedStudentIds.has(r.studentId)
          );
          itemsToSave = [...untouchedOtherRows, ...myEditedRows];
        }

        const ref = doc(db, 'workspaces', workspaceId, 'records', key);
        const payload = {
          ownerId: wsOwnerId,
          kind: key,
          payload: { items: stripUndefinedDeep(itemsToSave) },
          updatedAt: serverTimestamp(),
        };
        ops.push((b) => b.set(ref, payload, { merge: true }));
      }

      for (const key of CLOUD_RECORD_MAP_KEYS) {
        if (!writableKeys.has(key)) continue;
        if (key === 'officialPrintPrefs' || key === 'certOverlayProfiles') continue;
        const ref = doc(db, 'workspaces', workspaceId, 'records', key);
        const payload = {
          ownerId: wsOwnerId,
          kind: key,
          payload: { data: stripUndefinedDeep(s[key]) },
          updatedAt: serverTimestamp(),
        };
        ops.push((b) => b.set(ref, payload, { merge: true }));
      }

      await commitOperationsInChunks(ops);

      // Update sync metadata after full commit
      const latestWs = await getDoc(wsRef);
      const updatedRemoteMs = latestWs.exists()
        ? timestampToMs(latestWs.data()?.updatedAt)
        : Date.now();
      writeSyncMeta(uid, workspaceId, {
        lastPulledRemoteMs: updatedRemoteMs || Date.now(),
        localDirty: false,
        localDirtyAtMs: 0,
        lastSyncedStudentIds: roleMeta.canWriteStudents ? currentStudentIds : meta.lastSyncedStudentIds,
        lastSyncedStaffIds: roleMeta.canWriteStaff ? currentStaffIds : meta.lastSyncedStaffIds,
      });

      this.snapshot.workspaceId = workspaceId;
      this.snapshot.workspaceOwnerId = wsOwnerId;
      this.snapshot.workspaceSchoolName = s.letterhead.school || 'المدرسة';
      this.snapshot.isWorkspaceOwner = isOwner;
      this.snapshot.activeRole = role;
      this.snapshot.syncConflict = null;
      this.snapshot.status = 'synced';
      this.snapshot.lastSyncedAt = new Date().toLocaleTimeString('ar-YE-u-nu-latn', {
        hour: '2-digit',
        minute: '2-digit',
      });
      this.snapshot.lastError = null;
      writeSavedWorkspaceId(workspaceId, user.uid);
      this.emit();
      return { ok: true };
    } catch (error) {
      this.snapshot.status = 'error';
      this.snapshot.lastError = error instanceof Error ? error.message : String(error);
      this.emit();
      return { ok: false, error: this.snapshot.lastError };
    }
  }

  async pullWorkspace(
    workspaceIdOrUid?: string,
    opts?: { force?: boolean }
  ): Promise<{ ok: boolean; loaded: boolean; error?: string }> {
    const user = this.snapshot.user;
    if (!user) return { ok: false, loaded: false, error: 'يرجى تسجيل الدخول أولاً.' };
    const uid = sanitizeCloudId(user.uid, 128);
    const workspaceId = workspaceIdOrUid
      ? workspaceIdOrUid.startsWith('ws_')
        ? sanitizeCloudId(workspaceIdOrUid, 64)
        : this.ownWorkspaceIdFor(workspaceIdOrUid)
      : this.snapshot.workspaceId || this.ownWorkspaceIdFor(uid);

    try {
      const wsSnap = await getDoc(doc(db, 'workspaces', workspaceId));
      if (!wsSnap.exists()) {
        if (this.snapshot.isBootstrapAdmin && workspaceId === this.ownWorkspaceIdFor(uid)) {
          this.isApplyingRemote = true;
          try {
            store.switchStorageScope(`${uid}_${workspaceId}`, { seedFromLegacy: true });
          } finally {
            this.isApplyingRemote = false;
          }
          this.snapshot.workspaceId = workspaceId;
          this.snapshot.workspaceOwnerId = uid;
          this.snapshot.isWorkspaceOwner = true;
          this.snapshot.activeRole = 'principal';
          this.snapshot.activeMember = null;
          this.emit();
          return { ok: true, loaded: false };
        }
        this.snapshot.status = 'error';
        this.snapshot.lastError = 'لم يتم العثور على مساحة المدرسة المطلوبة.';
        this.emit();
        return { ok: false, loaded: false, error: this.snapshot.lastError };
      }

      const wsData = wsSnap.data();
      const wsOwnerId = sanitizeCloudId(String(wsData.ownerId || ''), 128);
      const isOwner = wsOwnerId === uid;
      let activeMember: CloudMemberRecord | null = null;
      let activeRole: CloudMemberRole = isOwner ? 'principal' : 'teacher';

      if (!isOwner) {
        const memSnap = await getDoc(doc(db, 'workspaces', workspaceId, 'members', uid));
        if (!memSnap.exists()) {
          this.snapshot.hasSuspendedMembership = false;
          this.snapshot.status = 'error';
          this.snapshot.lastError = 'لا توجد عضوية فعالة لحسابك في هذه المدرسة.';
          this.emit();
          return { ok: false, loaded: false, error: this.snapshot.lastError };
        }
        if (memSnap.data().status !== 'active') {
          this.snapshot.hasSuspendedMembership = true;
          this.snapshot.activeMember = null;
          this.snapshot.activeRole = null;
          this.snapshot.status = 'error';
          this.snapshot.lastError = 'تم إيقاف صلاحيات حسابك مؤقتاً من قِبل إدارة المدرسة.';
          this.emit();
          return { ok: false, loaded: false, error: this.snapshot.lastError };
        }
        const md = memSnap.data();
        activeMember = {
          workspaceId,
          uid,
          email: String(md.email || ''),
          displayName: String(md.displayName || ''),
          role: md.role as CloudMemberRole,
          status: md.status as CloudMemberStatus,
          assignedGrades: Array.isArray(md.assignedGrades) ? (md.assignedGrades as string[]) : [],
          assignedSubjects: Array.isArray(md.assignedSubjects) ? (md.assignedSubjects as string[]) : [],
          staffId: md.staffId ? String(md.staffId) : undefined,
        };
        activeRole = activeMember.role;
      }

      // Switch to isolated per-account/per-workspace storage key without deleting any other user's data
      this.isApplyingRemote = true;
      try {
        store.switchStorageScope(`${uid}_${workspaceId}`, {
          seedFromLegacy: isOwner && this.snapshot.isBootstrapAdmin,
          emptyIfNew: !isOwner,
        });
      } finally {
        this.isApplyingRemote = false;
      }

      const remoteUpdatedAtMs = timestampToMs(wsData.updatedAt);
      const meta = readSyncMeta(uid, workspaceId);

      // Protect unsynced local edits when a newer remote update exists
      if (
        !opts?.force &&
        hasSyncConflict({
          localDirty: meta.localDirty,
          lastPulledRemoteMs: meta.lastPulledRemoteMs,
          remoteUpdatedAtMs,
        })
      ) {
        this.snapshot.workspaceId = workspaceId;
        this.snapshot.workspaceOwnerId = wsOwnerId;
        this.snapshot.workspaceSchoolName = String(wsData.schoolName || store.state.letterhead.school || 'المدرسة');
        this.snapshot.isWorkspaceOwner = isOwner;
        this.snapshot.activeRole = activeRole;
        this.snapshot.activeMember = activeMember;
        this.snapshot.syncConflict = {
          workspaceId,
          remoteUpdatedAtMs,
          localDirtyAtMs: meta.localDirtyAtMs,
        };
        this.snapshot.status = 'conflict';
        writeSavedWorkspaceId(workspaceId, user.uid);
        this.emit();
        return { ok: true, loaded: false };
      }

      const roleMeta = CLOUD_ROLE_META[activeRole];
      const readableKeys = getReadableRecordKeys(activeRole);

      // Strict grade-scoped teacher query matching firestore.rules (fails closed when assignedGrades empty)
      const studentsPromise: Promise<QueryDocumentSnapshot[]> =
        activeRole === 'teacher'
          ? activeMember && activeMember.assignedGrades.length > 0
            ? fetchAllDocsPaginated(
                ['workspaces', workspaceId, 'students'],
                [where('data.grade', 'in', activeMember.assignedGrades.slice(0, 20))]
              )
            : Promise.resolve([])
          : fetchAllDocsPaginated(['workspaces', workspaceId, 'students']);

      const staffPromise: Promise<QueryDocumentSnapshot[] | null> = roleMeta.canReadStaff
        ? fetchAllDocsPaginated(['workspaces', workspaceId, 'staff'])
        : Promise.resolve(null);

      const recordsPromise = Promise.all(
        readableKeys.map((key) =>
          getDoc(doc(db, 'workspaces', workspaceId, 'records', key)).then((d) => ({ key, snap: d }))
        )
      );

      const [studentDocs, staffDocs, recordResults] = await Promise.all([
        studentsPromise,
        staffPromise,
        recordsPromise,
      ]);

      const fetchedStudents = studentDocs.map(
        (d) => d.data().data as AppState['students'][number]
      );
      const fetchedStaff = staffDocs
        ? staffDocs.map((d) => d.data().data as AppState['staff'][number])
        : null;

      this.isApplyingRemote = true;
      try {
        store.update((draft) => {
          draft.currentRole = cloudRoleToAppRole(activeRole);
          if (wsData.letterhead && typeof wsData.letterhead === 'object') {
            draft.letterhead = { ...draft.letterhead, ...(wsData.letterhead as AppState['letterhead']) };
          }
          // Replace with exact paginated remote state (including deletions & empty teacher scopes)
          draft.students = fetchedStudents;
          if (fetchedStaff !== null) {
            draft.staff = fetchedStaff;
          } else if (activeRole === 'teacher') {
            draft.staff = [];
          }
          for (const { key, snap: recDoc } of recordResults) {
            if (!recDoc.exists()) continue;
            const payload = recDoc.data().payload as { items?: unknown; data?: unknown } | undefined;
            if (!payload) continue;
            if (key === 'officialPrintPrefs' || key === 'certOverlayProfiles') continue;
            if ((CLOUD_RECORD_LIST_KEYS as readonly string[]).includes(key) && Array.isArray(payload.items)) {
              (draft as unknown as Record<string, unknown>)[key] = payload.items;
            } else if ((CLOUD_RECORD_MAP_KEYS as readonly string[]).includes(key) && payload.data && typeof payload.data === 'object') {
              (draft as unknown as Record<string, unknown>)[key] = payload.data;
            }
          }
        });
      } finally {
        this.isApplyingRemote = false;
      }

      writeSyncMeta(uid, workspaceId, {
        lastPulledRemoteMs: remoteUpdatedAtMs || Date.now(),
        localDirty: false,
        localDirtyAtMs: 0,
        lastSyncedStudentIds: studentDocs.map((d) => d.id),
        lastSyncedStaffIds: staffDocs ? staffDocs.map((d) => d.id) : meta.lastSyncedStaffIds,
      });

      this.snapshot.workspaceId = workspaceId;
      this.snapshot.workspaceOwnerId = wsOwnerId;
      this.snapshot.workspaceSchoolName = String(wsData.schoolName || store.state.letterhead.school || 'المدرسة');
      this.snapshot.isWorkspaceOwner = isOwner;
      this.snapshot.activeRole = activeRole;
      this.snapshot.activeMember = activeMember;
      this.snapshot.syncConflict = null;
      this.snapshot.status = 'synced';
      this.snapshot.lastSyncedAt = new Date().toLocaleTimeString('ar-YE-u-nu-latn', {
        hour: '2-digit',
        minute: '2-digit',
      });
      this.snapshot.lastError = null;
      writeSavedWorkspaceId(workspaceId, user.uid);
      this.emit();
      return { ok: true, loaded: true };
    } catch (error) {
      this.snapshot.status = 'error';
      this.snapshot.lastError = error instanceof Error ? error.message : String(error);
      this.emit();
      return { ok: false, loaded: false, error: this.snapshot.lastError };
    }
  }

  async loadTeamAccess(): Promise<{ ok: boolean; error?: string }> {
    const wsId = this.snapshot.workspaceId;
    if (!wsId || !this.canManageMembers()) {
      return { ok: false, error: 'هذه الصلاحية مخصصة لمدير المدرسة فقط.' };
    }
    try {
      const [memberDocs, inviteDocs] = await Promise.all([
        fetchAllDocsPaginated(['workspaces', wsId, 'members']),
        fetchAllDocsPaginated(['workspaces', wsId, 'invites']),
      ]);

      this.snapshot.members = memberDocs.map((d) => {
        const data = d.data();
        return {
          workspaceId: wsId,
          uid: String(data.uid || d.id),
          email: String(data.email || ''),
          displayName: String(data.displayName || ''),
          role: data.role as CloudMemberRole,
          status: data.status as CloudMemberStatus,
          assignedGrades: Array.isArray(data.assignedGrades) ? (data.assignedGrades as string[]) : [],
          assignedSubjects: Array.isArray(data.assignedSubjects) ? (data.assignedSubjects as string[]) : [],
          staffId: data.staffId ? String(data.staffId) : undefined,
        };
      });

      this.snapshot.invites = inviteDocs
        .map((d) => {
          const data = d.data();
          return {
            workspaceId: wsId,
            inviteId: String(data.inviteId || d.id),
            ownerId: String(data.ownerId || ''),
            schoolName: String(data.schoolName || ''),
            email: String(data.email || ''),
            displayName: String(data.displayName || ''),
            role: data.role as CloudMemberRole,
            status: data.status as CloudInviteRecord['status'],
            assignedGrades: Array.isArray(data.assignedGrades) ? (data.assignedGrades as string[]) : [],
            assignedSubjects: Array.isArray(data.assignedSubjects) ? (data.assignedSubjects as string[]) : [],
            staffId: data.staffId ? String(data.staffId) : undefined,
            acceptedByUid: data.acceptedByUid ? String(data.acceptedByUid) : undefined,
          };
        })
        .filter((i) => i.status === 'pending');

      this.snapshot.teamLoaded = true;
      this.emit();
      return { ok: true };
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'تعذر تحميل قائمة الحسابات';
      return { ok: false, error: msg };
    }
  }

  async inviteMember(input: {
    email: string;
    displayName: string;
    role: CloudMemberRole;
    assignedGrades: string[];
    assignedSubjects: string[];
    staffId?: string;
  }): Promise<{ ok: boolean; inviteId?: string; workspaceId?: string; error?: string }> {
    const user = this.snapshot.user;
    if (!user || !user.emailVerified) {
      return { ok: false, error: 'سجّل الدخول بحساب Google الموثّق أولاً.' };
    }
    if (!this.canManageMembers()) {
      return { ok: false, error: 'مدير المدرسة فقط يمكنه إرسال دعوات الحسابات.' };
    }

    const valid = validateInvitePayload(input);
    if (!valid.ok) return { ok: false, error: valid.error };

    if (!this.snapshot.workspaceOwnerId || !this.snapshot.workspaceId) {
      const pushRes = await this.pushWorkspace();
      if (!pushRes.ok) return { ok: false, error: pushRes.error };
    }

    const workspaceId = this.snapshot.workspaceId!;
    const ownerId = this.snapshot.workspaceOwnerId || sanitizeCloudId(user.uid, 128);
    const wsCheck = await getDoc(doc(db, 'workspaces', workspaceId));
    if (!wsCheck.exists()) {
      const pushRes = await this.pushWorkspace();
      if (!pushRes.ok) return { ok: false, error: pushRes.error };
    }

    const inviteId = buildInviteId(valid.email);
    const indexId = buildIndexDocId(workspaceId, inviteId);
    const schoolName = (store.state.letterhead.school || 'المدرسة').slice(0, 200);

    try {
      const batch = writeBatch(db);
      const invitePayload: Record<string, unknown> = {
        workspaceId,
        inviteId,
        ownerId,
        schoolName,
        email: valid.email,
        displayName: valid.displayName,
        role: valid.role,
        status: 'pending',
        assignedGrades: valid.grades,
        assignedSubjects: valid.subjects,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (input.staffId) {
        invitePayload.staffId = sanitizeCloudId(input.staffId, 64);
      }

      batch.set(doc(db, 'workspaces', workspaceId, 'invites', inviteId), invitePayload);
      batch.set(doc(db, 'memberIndex', indexId), {
        workspaceId,
        inviteId,
        ownerId,
        schoolName,
        email: valid.email,
        role: valid.role,
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      await this.loadTeamAccess();
      return { ok: true, inviteId, workspaceId };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'تعذر إنشاء الدعوة السحابية',
      };
    }
  }

  async acceptInvite(
    workspaceIdRaw: string,
    inviteIdRaw: string
  ): Promise<{ ok: boolean; error?: string }> {
    const user = this.snapshot.user;
    if (!user || !user.email || !user.emailVerified) {
      return { ok: false, error: 'سجّل الدخول بحساب Google الموثّق المطابق للبريد المدعو أولاً.' };
    }
    const workspaceId = sanitizeCloudId(workspaceIdRaw, 64);
    const inviteId = sanitizeCloudId(inviteIdRaw, 64);
    const indexId = buildIndexDocId(workspaceId, inviteId);
    const uid = sanitizeCloudId(user.uid, 128);
    const userEmail = normalizeInviteEmail(user.email);

    try {
      const invRef = doc(db, 'workspaces', workspaceId, 'invites', inviteId);
      const invSnap = await getDoc(invRef);
      if (!invSnap.exists()) {
        return { ok: false, error: 'لم يتم العثور على هذه الدعوة أو أنها مخصصة لبريد إلكتروني آخر.' };
      }
      const inv = invSnap.data();
      if (inv.status !== 'pending') {
        return { ok: false, error: 'تم استخدام هذه الدعوة أو إلغاؤها مسبقاً.' };
      }
      if (normalizeInviteEmail(String(inv.email || '')) !== userEmail) {
        return { ok: false, error: `هذه الدعوة مخصصة للبريد (${String(inv.email)}) وليس لحسابك الحالي.` };
      }

      const memberPayload: Record<string, unknown> = {
        workspaceId,
        uid,
        email: userEmail,
        displayName: (user.displayName || String(inv.displayName || 'موظف المدرسة')).slice(0, 120),
        role: inv.role as CloudMemberRole,
        status: 'active',
        assignedGrades: Array.isArray(inv.assignedGrades) ? inv.assignedGrades : [],
        assignedSubjects: Array.isArray(inv.assignedSubjects) ? inv.assignedSubjects : [],
        inviteId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (inv.staffId) {
        memberPayload.staffId = sanitizeCloudId(String(inv.staffId), 64);
      }

      const batch = writeBatch(db);
      batch.set(doc(db, 'workspaces', workspaceId, 'members', uid), memberPayload);
      batch.update(invRef, {
        status: 'accepted',
        acceptedByUid: uid,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'memberIndex', indexId), {
        status: 'accepted',
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      clearJoinParamFromUrl();
      this.snapshot.pendingUrlInvite = null;
      writeSavedWorkspaceId(workspaceId, user.uid);
      await this.discoverMembershipsAndInvites(user);
      await this.pullWorkspace(workspaceId, { force: true });
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'تعذر قبول الدعوة. تأكد من صحة الرابط والبريد.',
      };
    }
  }

  async updateMemberAccess(
    memberUidRaw: string,
    patch: {
      role?: CloudMemberRole;
      status?: CloudMemberStatus;
      assignedGrades?: string[];
      assignedSubjects?: string[];
    }
  ): Promise<{ ok: boolean; error?: string }> {
    const wsId = this.snapshot.workspaceId;
    if (!wsId || !this.canManageMembers()) {
      return { ok: false, error: 'هذه الصلاحية لمدير المدرسة فقط.' };
    }
    const memberUid = sanitizeCloudId(memberUidRaw, 128);
    const target = this.snapshot.members.find((m) => m.uid === memberUid);
    if (!target) return { ok: false, error: 'العضو غير موجود.' };
    if (
      memberUid === this.snapshot.workspaceOwnerId &&
      ((patch.role !== 'principal' && patch.role !== undefined) || patch.status === 'suspended')
    ) {
      return { ok: false, error: 'لا يمكن إيقاف أو تخفيض صلاحيات مالك المدرسة.' };
    }

    try {
      const nextRole = patch.role ?? target.role;
      const nextStatus = patch.status ?? target.status;
      const nextGrades = (patch.assignedGrades ?? target.assignedGrades).slice(0, 20);
      const nextSubjects = (patch.assignedSubjects ?? target.assignedSubjects).slice(0, 20);

      const batch = writeBatch(db);
      batch.update(doc(db, 'workspaces', wsId, 'members', memberUid), {
        role: nextRole,
        status: nextStatus,
        assignedGrades: nextGrades,
        assignedSubjects: nextSubjects,
        updatedAt: serverTimestamp(),
      });

      const inviteId = buildInviteId(target.email);
      const idxRef = doc(db, 'memberIndex', buildIndexDocId(wsId, inviteId));
      const idxSnap = await getDoc(idxRef);
      if (idxSnap.exists()) {
        batch.update(idxRef, {
          role: nextRole,
          status: nextStatus === 'active' ? 'accepted' : 'suspended',
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      await this.loadTeamAccess();
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'تعذر تحديث الصلاحيات' };
    }
  }

  async revokeInvite(inviteIdRaw: string): Promise<{ ok: boolean; error?: string }> {
    const wsId = this.snapshot.workspaceId;
    if (!wsId || !this.canManageMembers()) {
      return { ok: false, error: 'هذه الصلاحية لمدير المدرسة فقط.' };
    }
    const inviteId = sanitizeCloudId(inviteIdRaw, 64);
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'workspaces', wsId, 'invites', inviteId));
      const idxRef = doc(db, 'memberIndex', buildIndexDocId(wsId, inviteId));
      const idxSnap = await getDoc(idxRef);
      if (idxSnap.exists()) {
        batch.delete(idxRef);
      }
      await batch.commit();
      await this.loadTeamAccess();
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'تعذر إلغاء الدعوة' };
    }
  }

  async removeMember(memberUidRaw: string): Promise<{ ok: boolean; error?: string }> {
    const wsId = this.snapshot.workspaceId;
    if (!wsId || !this.canManageMembers()) {
      return { ok: false, error: 'هذه الصلاحية لمدير المدرسة فقط.' };
    }
    const memberUid = sanitizeCloudId(memberUidRaw, 128);
    if (memberUid === this.snapshot.workspaceOwnerId) {
      return { ok: false, error: 'لا يمكن إزالة مالك المدرسة.' };
    }
    const target = this.snapshot.members.find((m) => m.uid === memberUid);
    try {
      await deleteDoc(doc(db, 'workspaces', wsId, 'members', memberUid));
      if (target?.email) {
        const idxRef = doc(db, 'memberIndex', buildIndexDocId(wsId, buildInviteId(target.email)));
        const idxSnap = await getDoc(idxRef);
        if (idxSnap.exists()) {
          await deleteDoc(idxRef);
        }
      }
      await this.loadTeamAccess();
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'تعذر إزالة العضو' };
    }
  }
}

export const cloudSync = new CloudSyncService();
