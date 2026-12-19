import './styles/tokens.css';
import './styles/layout.css';

import { registerSW } from 'virtual:pwa-register';
import { cloudSync } from './core/cloudSync';
import { pwa } from './core/pwa';
import { closeModal, openOmnibox, renderShellFrame, toggleSidebar } from './core/shell';
import { store } from './core/store';
import type { RouteId } from './core/types';
import { runViewCleanup } from './core/viewLifecycle';
import { renderArchiveView } from './views/archiveView';
import {
  renderStaffAttendanceView,
  renderStaffTimetableView,
  renderStudentAttendanceView,
} from './views/attendanceView';
import { renderAuditView } from './views/auditView';
import { renderControlView } from './views/controlView';
import { renderDashboardView } from './views/dashboardView';
import { renderFinanceView } from './views/financeView';
import { renderGradebookView } from './views/gradebookView';
import { renderImportView } from './views/importView';
import { renderReportsView } from './views/reportsView';
import { renderStaffProfileView } from './views/staffProfileView';
import { renderStaffView } from './views/staffView';
import { renderStudentProfileView } from './views/studentProfileView';
import { renderStudentsView } from './views/studentsView';
import { renderTextbooksView } from './views/textbooksView';

const VIEW_RENDERERS: Record<RouteId, (container: HTMLElement) => void> = {
  dashboard: renderDashboardView,
  students: renderStudentsView,
  attendance: renderStudentAttendanceView,
  gradebook: renderGradebookView,
  control: renderControlView,
  staff: renderStaffView,
  staffAttendance: renderStaffAttendanceView,
  staffTimetable: renderStaffTimetableView,
  finance: renderFinanceView,
  textbooks: renderTextbooksView,
  archive: renderArchiveView,
  import: renderImportView,
  reports: renderReportsView,
  audit: renderAuditView,
  studentProfile: renderStudentProfileView,
  staffProfile: renderStaffProfileView,
};

let lastRoute: RouteId | null = null;

function renderApp() {
  document.documentElement.classList.toggle('dark', store.state.theme === 'dark');

  const routeChanged =
    lastRoute !== store.state.route ||
    store.state.route === 'studentProfile' ||
    store.state.route === 'staffProfile';
  const savedScrollY = routeChanged ? 0 : window.scrollY;
  lastRoute = store.state.route;

  if (routeChanged) {
    runViewCleanup();
  }

  const { viewportEl } = renderShellFrame(store.state.route);
  const renderer = VIEW_RENDERERS[store.state.route] || renderDashboardView;
  renderer(viewportEl);

  if (routeChanged) {
    window.scrollTo({ top: 0, behavior: 'auto' });
  } else {
    window.scrollTo({ top: savedScrollY, behavior: 'auto' });
  }
}

document.addEventListener('click', (e) => {
  const target = e.target as HTMLElement | null;
  const studentTrigger = target?.closest?.('[data-open-student]') as HTMLElement | null;
  if (studentTrigger) {
    const studentId = studentTrigger.dataset.openStudent;
    if (studentId) {
      closeModal();
      store.openStudentProfile(studentId);
      return;
    }
  }
  const staffTrigger = target?.closest?.('[data-open-staff]') as HTMLElement | null;
  if (staffTrigger) {
    const staffId = staffTrigger.dataset.openStaff;
    if (staffId) {
      closeModal();
      store.openStaffProfile(staffId);
    }
  }
});

document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openOmnibox();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
    e.preventDefault();
    toggleSidebar();
  } else if (e.key === 'Escape') {
    closeModal();
    document.getElementById('mobile-drawer-backdrop')?.classList.remove('open');
  }
});

store.subscribe(renderApp);
cloudSync.init();
pwa.init();
if (typeof window !== 'undefined') {
  registerSW({ immediate: true });
}
cloudSync.subscribe(() => {
  const btn = document.getElementById('topbar-cloud-label');
  if (!btn) return;
  const snap = cloudSync.snapshot;
  if (!snap.user) {
    btn.textContent = 'دخول / السحابة';
  } else if (snap.status === 'syncing') {
    btn.textContent = 'جاري المزامنة...';
  } else if (snap.status === 'synced') {
    btn.textContent = snap.user.displayName?.split(' ')[0] || 'متزامن';
  } else if (snap.status === 'offline') {
    btn.textContent = 'دون اتصال';
  } else {
    btn.textContent = snap.user.displayName?.split(' ')[0] || 'حسابي';
  }
});
pwa.subscribe(() => {
  const banner = document.getElementById('pwa-offline-banner');
  if (banner) banner.style.display = pwa.isOnline ? 'none' : 'flex';
  const installBtn = document.getElementById('pwa-install-btn');
  if (installBtn) {
    installBtn.style.display = !pwa.isInstalled && (pwa.deferredPrompt || pwa.isIOS) ? 'flex' : 'none';
  }
});
renderApp();
