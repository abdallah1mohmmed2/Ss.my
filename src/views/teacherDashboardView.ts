import { cloudSync } from '../core/cloudSync';
import { icon } from '../core/icons';
import { escapeHtml } from '../core/logic';
import { showToast } from '../core/shell';
import { store } from '../core/store';
import {
  computeCurriculumPacing,
  computeTeacherAnalytics,
  computeTeacherPendingTasks,
  getTeacherScopedClasses,
  getTeacherScopedStudents,
  getTeacherScopedSubjects,
  getTeacherTodaySchedule,
  summarizeAttendanceAlertsForTeacher,
} from '../core/teacherPortalLogic';
import { teacherPortalStore } from '../core/teacherPortalStore';
import { openTeacherSyncModal, openTeacherWhatsAppModal } from './teacherSyncModal';

type ToolTab = 'pacing' | 'analytics' | 'notes' | 'archive';
let activeToolTab: ToolTab = 'pacing';
let selectedLogClass = '';
let selectedAnalyticsSubjectKey = '';

export function renderTeacherDashboardView(container: HTMLElement) {
  const s = store.state;
  const snap = cloudSync.snapshot;
  const identity = teacherPortalStore.getActiveIdentity();
  const scopedClasses = getTeacherScopedClasses(s.classes, identity);
  const scopedSubjects = getTeacherScopedSubjects(s.subjects, identity);
  const scopedStudents = getTeacherScopedStudents(s.students, identity);

  if (!selectedLogClass || !scopedClasses.some((c) => c.code === selectedLogClass)) {
    selectedLogClass = scopedClasses[0]?.code || identity.assignedGrades[0] || '2/ث - أ';
  }
  if (!selectedAnalyticsSubjectKey || !scopedSubjects.some((sub) => sub.key === selectedAnalyticsSubjectKey)) {
    selectedAnalyticsSubjectKey = scopedSubjects[0]?.key || s.gradebookSchemaKey;
  }

  const activeSubject =
    scopedSubjects.find((sub) => sub.key === selectedAnalyticsSubjectKey) ||
    scopedSubjects[0] ||
    store.getSubjectSchema(s.gradebookSchemaKey);
  const activeSubjectRecord = 'key' in activeSubject ? activeSubject : s.subjects[0];

  const todayPeriods = getTeacherTodaySchedule({
    timetable: s.timetable,
    classes: s.classes,
    periodConfig: s.periodConfig,
    identity,
    dayIndex: 2, // Current school day preview
    currentPeriodNumber: 3,
  });

  const currentPeriod = todayPeriods.find((p) => p.state === 'current') || todayPeriods[0];
  const nextPeriod = todayPeriods.find((p) => p.state === 'next') || todayPeriods[1];

  const pendingTasks = computeTeacherPendingTasks({
    identity,
    students: s.students,
    gradebookRows: s.gradebookRows,
    subjects: s.subjects,
    rounding: s.gradebookRounding,
    selectedDate: s.selectedAttendanceDate,
    submittedAttendanceDates: s.submittedAttendanceDates,
    offlineQueueCount: s.offlineQueueCount,
    gradebookWorkflow: s.gradebookWorkflow,
  });

  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine && !s.isOffline : true;
  const syncTone =
    s.offlineQueueCount > 0 || !isOnline
      ? 'warning'
      : snap.user
        ? 'success'
        : 'info';
  const syncTitle =
    s.offlineQueueCount > 0
      ? `أوفلاين — ${s.offlineQueueCount} تعديلات بانتظار الإرسال`
      : !isOnline
        ? 'وضع أوفلاين — الحفظ محلي آمن'
        : snap.user && snap.status === 'synced'
          ? 'متصل — تمت المزامنة'
          : 'جاهز للعمل أوفلاين ومزامنة الكنترول';

  const absenceAlerts = identity.hasAttendanceDuty
    ? summarizeAttendanceAlertsForTeacher(scopedStudents, s.attendance).slice(0, 3)
    : [];

  // Optional tool tab content (Progressive Disclosure)
  let toolBodyHtml = '';

  if (activeToolTab === 'pacing') {
    const classLogs = teacherPortalStore.state.lessonLogs.filter(
      (l) => l.classCode === selectedLogClass && l.subjectKey === activeSubjectRecord.key
    );
    const plan = teacherPortalStore.getOrCreatePlan(activeSubjectRecord.key, selectedLogClass);
    const pacing = computeCurriculumPacing(plan, classLogs);
    const latestLog = classLogs[0];
    const pacingCls =
      pacing.status === 'ahead'
        ? 'status-success'
        : pacing.status === 'behind'
          ? 'status-danger'
          : 'status-info';

    toolBodyHtml = `
      <div class="bento-equal-2" style="gap:16px;">
        <div class="desk-tile" style="gap:12px;">
          <div class="section-head">
            <strong>مؤشر إنجاز المنهج (${escapeHtml(activeSubjectRecord.name)} — ${escapeHtml(selectedLogClass)})</strong>
            <span class="status-text ${pacingCls}">${escapeHtml(pacing.label)}</span>
          </div>
          <div class="progress-track" style="height:10px;">
            <div class="progress-fill" style="width:${pacing.progressPct}%; background:${pacing.status === 'behind' ? 'var(--danger)' : pacing.status === 'ahead' ? 'var(--success)' : 'var(--accent)'};"></div>
          </div>
          <div class="meta-line" style="justify-content:space-between;">
            <span>المنجز: <strong>${pacing.loggedCount} / ${pacing.totalLessons} درس (${pacing.progressPct}%)</strong></span>
            <span>المخطط اليوم: <strong>الدرس ${pacing.expectedNow}</strong></span>
          </div>
          ${
            latestLog
              ? `<div class="notice-banner notice-info">
                  <div>
                    <strong>آخر درس مسجل: ${escapeHtml(latestLog.lessonTitle)}</strong>
                    <div class="meta-line"><span>${escapeHtml(latestLog.pageRef)}</span><span class="meta-sep">·</span><span>${escapeHtml(latestLog.date)}</span></div>
                  </div>
                </div>`
              : `<div class="meta-line">لم تسجل بعد أين وصلت مع هذه الشعبة.</div>`
          }
          <div class="divided-list">
            ${classLogs
              .slice(0, 4)
              .map(
                (l) => `
              <div class="divided-row">
                <div>
                  <strong>درس ${l.lessonIndex}: ${escapeHtml(l.lessonTitle)}</strong>
                  <div class="meta-line"><span>${escapeHtml(l.pageRef)}</span><span class="meta-sep">·</span><span>${escapeHtml(l.date)}</span></div>
                </div>
                <button type="button" class="btn btn-sm btn-danger" data-del-lesson="${escapeHtml(l.id)}">حذف</button>
              </div>
            `
              )
              .join('')}
          </div>
        </div>

        <form id="td-lesson-form" class="desk-tile" style="gap:10px;">
          <strong>تسجيل سريع في 5 ثوانٍ — أين وصلنا؟</strong>
          <div class="form-field">
            <label for="td-lesson-class">الشعبة</label>
            <select id="td-lesson-class" class="ctrl">
              ${scopedClasses
                .map(
                  (c) => `<option value="${escapeHtml(c.code)}" ${c.code === selectedLogClass ? 'selected' : ''}>${escapeHtml(c.label)}</option>`
                )
                .join('')}
            </select>
          </div>
          <div class="form-field">
            <label for="td-lesson-title">عنوان الدرس اليوم</label>
            <input id="td-lesson-title" type="text" class="ctrl" placeholder="مثال: المتجهات في المستوى" required />
          </div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
            <div class="form-field">
              <label for="td-lesson-page">رقم الصفحة</label>
              <input id="td-lesson-page" type="text" class="ctrl" placeholder="ص 70 - 74" />
            </div>
            <div class="form-field">
              <label for="td-lesson-idx">رقم الدرس بالخطة</label>
              <input id="td-lesson-idx" type="number" class="ctrl" min="1" max="${plan.totalLessons}" value="${Math.min(plan.totalLessons, pacing.loggedCount + 1)}" />
            </div>
          </div>
          <button type="submit" class="btn btn-primary btn-sm">حفظ في دفتر التحضير</button>
        </form>
      </div>
    `;
  } else if (activeToolTab === 'analytics') {
    const analytics = computeTeacherAnalytics({
      students: s.students,
      gradebookRows: s.gradebookRows,
      subject: activeSubjectRecord,
      rounding: s.gradebookRounding,
      identity,
    });

    toolBodyHtml = `
      <div style="display:flex; flex-direction:column; gap:14px;">
        <div class="toolbar">
          <div class="toolbar-group">
            <select id="td-analytics-sub" class="ctrl" aria-label="اختيار المادة للتحليل">
              ${scopedSubjects
                .map(
                  (sub) => `<option value="${escapeHtml(sub.key)}" ${sub.key === activeSubjectRecord.key ? 'selected' : ''}>${escapeHtml(sub.name)}</option>`
                )
                .join('')}
            </select>
          </div>
          <div class="meta-line">
            <span>إجمالي طلابك: <strong>${analytics.totalStudents}</strong></span>
            <span class="meta-sep">·</span>
            <span>متوسط الدرجات: <strong>${analytics.overallAvgPct}%</strong></span>
            <span class="meta-sep">·</span>
            <span>نسبة النجاح: <strong class="${analytics.overallPassRate >= 75 ? 'status-success' : 'status-warning'}">${analytics.overallPassRate}%</strong></span>
          </div>
        </div>

        <div class="bento-equal-2" style="gap:14px;">
          <div class="desk-tile" style="gap:10px;">
            <strong>مقارنة مستوى الشعب في ${escapeHtml(activeSubjectRecord.name)}</strong>
            ${
              analytics.sections.length
                ? analytics.sections
                    .map(
                      (sec) => `
                  <div style="display:flex; flex-direction:column; gap:4px;">
                    <div style="display:flex; justify-content:space-between; font-size:var(--text-sm);">
                      <strong>${escapeHtml(sec.classCode)} (${sec.studentCount} طالب)</strong>
                      <span>${sec.avgEarned} / ${sec.maxTotal} (${sec.avgPct}%) ${sec.deltaFromPrevMonth !== 0 ? `<small class="${sec.deltaFromPrevMonth > 0 ? 'status-success' : 'status-danger'}">${sec.deltaFromPrevMonth > 0 ? `+${sec.deltaFromPrevMonth}` : sec.deltaFromPrevMonth}</small>` : ''}</span>
                    </div>
                    <div class="progress-track">
                      <div class="progress-fill" style="width:${sec.avgPct}%; background:${sec.avgPct >= 75 ? 'var(--success)' : sec.avgPct >= 50 ? 'var(--accent)' : 'var(--danger)'};"></div>
                    </div>
                  </div>
                `
                    )
                    .join('')
                : `<div class="meta-line">لا توجد درجات مرصودة للمقارنة بعد.</div>`
            }
          </div>

          <div class="desk-tile" style="gap:10px;">
            <strong>متابعة المتعثرين والمتفوقين</strong>
            ${
              analytics.allAtRisk.length
                ? `<div class="meta-line status-danger"><strong>بحاجة لمتابعة (${analytics.allAtRisk.length}):</strong></div>
                   <div class="divided-list">
                     ${analytics.allAtRisk
                       .slice(0, 4)
                       .map(
                         (st) => `
                       <div class="divided-row">
                         <span>${escapeHtml(st.name)} · ${escapeHtml(st.grade)} (<strong class="status-danger">${st.pct}%</strong>)</span>
                         <button type="button" class="btn btn-sm btn-warning" data-twa-student="${escapeHtml(st.studentId)}" data-twa-mode="grade">واتساب</button>
                       </div>
                     `
                       )
                       .join('')}
                   </div>`
                : `<div class="meta-line status-success">لا يوجد طلاب متعثرون حالياً في هذه المادة.</div>`
            }
            ${
              analytics.allTop.length
                ? `<div class="meta-line status-success" style="margin-top:6px;"><strong>المتفوقون (${analytics.allTop.length}):</strong></div>
                   <div class="divided-list">
                     ${analytics.allTop
                       .slice(0, 4)
                       .map(
                         (st) => `
                       <div class="divided-row">
                         <span>${escapeHtml(st.name)} · ${escapeHtml(st.grade)} (<strong class="status-success">${st.pct}%</strong>)</span>
                         <button type="button" class="btn btn-sm btn-success" data-twa-student="${escapeHtml(st.studentId)}" data-twa-mode="praise">شكر واتساب</button>
                       </div>
                     `
                       )
                       .join('')}
                   </div>`
                : ''
            }
          </div>
        </div>
      </div>
    `;
  } else if (activeToolTab === 'notes') {
    const notes = teacherPortalStore.state.quickNotes.filter(
      (n) => n.teacherId === identity.staffId
    );
    toolBodyHtml = `
      <div style="display:flex; flex-direction:column; gap:12px;">
        <form id="td-note-form" class="toolbar-group" style="flex-wrap:wrap;">
          <select id="td-note-class" class="ctrl" style="min-width:150px;">
            ${scopedClasses
              .map((c) => `<option value="${escapeHtml(c.code)}">${escapeHtml(c.label)}</option>`)
              .join('')}
          </select>
          <input id="td-note-text" type="text" class="ctrl" style="flex:1; min-width:220px;" placeholder="مثال: غداً اختبار شفهي قصير لشعبة ب أو إحضار وسيلة تعليمية..." required />
          <button type="submit" class="btn btn-primary btn-sm">إضافة تذكير</button>
        </form>

        <div class="divided-list">
          ${
            notes.length
              ? notes
                  .map(
                    (n) => `
                <div class="divided-row">
                  <label style="display:flex; align-items:center; gap:8px; cursor:pointer; flex:1;">
                    <input type="checkbox" data-toggle-note="${escapeHtml(n.id)}" ${n.done ? 'checked' : ''} />
                    <span style="${n.done ? 'text-decoration:line-through; color:var(--text-muted);' : ''}">
                      <strong>${escapeHtml(n.classCode)}:</strong> ${escapeHtml(n.text)}
                    </span>
                  </label>
                  <button type="button" class="btn btn-sm btn-danger" data-del-note="${escapeHtml(n.id)}">حذف</button>
                </div>
              `
                  )
                  .join('')
              : `<div class="meta-line" style="padding:12px 0;">لا توجد تذكيرات سريعة بعد.</div>`
          }
        </div>
      </div>
    `;
  } else {
    const past = s.staffPastAssignments[identity.staffId] || [];
    toolBodyHtml = `
      <div class="desk-tile" style="gap:10px;">
        <div class="section-head">
          <strong>أرشيفي الشخصي للسنوات الدراسية الماضية (للقراءة فقط)</strong>
          <span class="meta-line">${past.length} سجلات مؤرشفة</span>
        </div>
        ${
          past.length
            ? `<div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>العام الدراسي</th>
                      <th>المادة</th>
                      <th>الشعبة / الصف</th>
                      <th>النصاب</th>
                      <th>الصفة</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${past
                      .map(
                        (p) => `
                      <tr>
                        <td>${escapeHtml(p.academicYear)}</td>
                        <td><strong>${escapeHtml(p.subject)}</strong></td>
                        <td>${escapeHtml(p.section)}</td>
                        <td class="tabular-nums">${p.hours} حصة</td>
                        <td>${escapeHtml(p.roleLabel)}</td>
                      </tr>
                    `
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>`
            : `<div class="meta-line">لا توجد سجلات سنوات سابقة محفوظة لهذا الحساب بعد.</div>`
        }
      </div>
    `;
  }

  container.innerHTML = `
    <!-- Clean Teacher Identity Header -->
    <section class="surface-card" style="padding:16px 20px;">
      <div class="toolbar">
        <div>
          <strong style="font-size:var(--text-lg);">مرحباً، ${escapeHtml(identity.displayName)}</strong>
          <div class="meta-line">
            <span>المواد المسندة: <strong>${escapeHtml(identity.assignedSubjects.join('، ') || identity.specialty)}</strong></span>
            <span class="meta-sep">·</span>
            <span>الشعب: <strong>${escapeHtml(identity.assignedGrades.join('، ') || 'الكل')}</strong></span>
            ${identity.isHomeroom ? `<span class="meta-sep">·</span><span class="status-info">رائد صف ${escapeHtml(identity.homeroomGrade || '')}</span>` : ''}
          </div>
        </div>
        <div class="toolbar-group">
          <button type="button" class="btn btn-sm" id="td-period-alert-btn" aria-pressed="${teacherPortalStore.state.periodAlertsEnabled}">
            ${icon('alert', 14)}
            <span>منبه الحصص: ${teacherPortalStore.state.periodAlertsEnabled ? 'مفعّل' : 'مغلق'}</span>
          </button>
        </div>
      </div>
    </section>

    <!-- Primary 3 Cards (Simple, Actionable, Uncluttered) -->
    <section class="bento-3col">
      <div class="surface-card" style="gap:10px;">
        <div class="section-head" style="flex-wrap:nowrap; gap:8px;">
          <h2 class="section-title" style="font-size:1.05rem;">جدول حصصي اليوم</h2>
          <button type="button" class="btn btn-sm" style="white-space:nowrap; flex-shrink:0;" id="td-go-schedule">الجدول الكامل</button>
        </div>
        ${
          currentPeriod
            ? `<div class="notice-banner notice-info">
                <div>
                  <strong>الحصة الحالية: ${escapeHtml(currentPeriod.subject)} — ${escapeHtml(currentPeriod.classCode)}</strong>
                  <div class="meta-line"><span>${escapeHtml(currentPeriod.startTime)} – ${escapeHtml(currentPeriod.endTime)}</span><span class="meta-sep">·</span><span>${escapeHtml(currentPeriod.location)}</span></div>
                </div>
              </div>`
            : `<div class="meta-line">لا توجد حصة جارية الآن.</div>`
        }
        ${
          nextPeriod
            ? `<div class="divided-row" style="padding:4px 0;">
                <div>
                  <strong>الحصة القادمة: ${escapeHtml(nextPeriod.subject)} (${escapeHtml(nextPeriod.classCode)})</strong>
                  <div class="meta-line"><span>${escapeHtml(nextPeriod.startTime)} – ${escapeHtml(nextPeriod.endTime)}</span><span class="meta-sep">·</span><span>${escapeHtml(nextPeriod.location)}</span></div>
                </div>
              </div>`
            : `<div class="meta-line">لا توجد حصص إضافية متبقية اليوم.</div>`
        }
      </div>

      <div class="surface-card" style="gap:10px;">
        <div class="section-head" style="flex-wrap:nowrap; gap:8px;">
          <h2 class="section-title" style="font-size:1.05rem;">المهام المعلقة</h2>
          <span class="status-text ${pendingTasks.length ? 'status-warning' : 'status-success'}" style="white-space:nowrap; flex-shrink:0;">
            ${pendingTasks.length === 0 ? 'كل شيء مكتمل' : pendingTasks.length === 1 ? 'مهمة واحدة' : `${pendingTasks.length} مهام`}
          </span>
        </div>
        ${
          pendingTasks.length
            ? `<div class="divided-list">
                ${pendingTasks
                  .map(
                    (t) => `
                  <div class="divided-row" style="flex-wrap:nowrap; gap:10px; align-items:center;">
                    <div style="flex:1; min-width:0;">
                      <strong>${escapeHtml(t.title)}</strong>
                      <div class="meta-line"><span>${escapeHtml(t.subtitle)}</span></div>
                    </div>
                    <button type="button" class="btn btn-sm ${t.severity === 'danger' ? 'btn-danger' : 'btn-primary'}" style="white-space:nowrap; flex-shrink:0;" data-td-task-route="${t.route}">فتح</button>
                  </div>
                `
                  )
                  .join('')}
              </div>`
            : `<div class="notice-banner notice-success"><span>ممتاز! جميع درجاتك وحضور اليوم مكتملة ومحدثة.</span></div>`
        }
        ${
          absenceAlerts.length
            ? `<div class="meta-line status-warning" style="margin-top:4px;">
                <span>تنبيه غياب متكرر: ${escapeHtml(absenceAlerts.map((a) => `${a.name} (${a.streak} أيام)`).join('، '))}</span>
              </div>`
            : ''
        }
      </div>

      <div class="surface-card" style="gap:10px;">
        <div class="section-head" style="flex-wrap:nowrap; gap:8px;">
          <h2 class="section-title" style="font-size:1.05rem;">حالة المزامنة</h2>
          <span class="status-text status-${syncTone}" style="white-space:nowrap; flex-shrink:0;">
            ${s.offlineQueueCount > 0 || !isOnline ? 'أوفلاين' : 'متصل'}
          </span>
        </div>
        <div class="notice-banner notice-${syncTone}">
          <span>${escapeHtml(syncTitle)}</span>
        </div>
        <div class="meta-line">
          <span>يدعم الإرسال عبر الإنترنت (Firebase)، رمز QR المحلي، أو ملف .gsync.</span>
        </div>
        <div class="toolbar-group">
          <button type="button" class="btn btn-primary btn-sm" id="td-sync-card-btn">مزامنة الآن</button>
          <button type="button" class="btn btn-sm" id="td-go-gradebook">دفتر الدرجات</button>
          ${identity.hasAttendanceDuty ? `<button type="button" class="btn btn-sm" id="td-go-att">تحضير اليوم</button>` : ''}
        </div>
      </div>
    </section>

    <!-- Optional Everyday Teacher Tools (Progressive Disclosure Tabs) -->
    <section class="surface-card" style="gap:14px;">
      <div class="toolbar" style="padding-bottom:10px; border-bottom:1px solid var(--border-hairline);">
        <div>
          <h2 class="section-title">أدوات الأستاذ اليومية</h2>
          <div class="meta-line"><span>إضافات اختيارية لتوفير وقتك داخل الفصل — جميعها تعمل بدون إنترنت</span></div>
        </div>
        <div class="segmented" role="tablist" aria-label="أدوات المعلم الإضافية">
          <button type="button" class="seg-btn ${activeToolTab === 'pacing' ? 'active' : ''}" data-td-tab="pacing">أين وصلنا والمنهج</button>
          <button type="button" class="seg-btn ${activeToolTab === 'analytics' ? 'active' : ''}" data-td-tab="analytics">تحليل أداء شعبي</button>
          <button type="button" class="seg-btn ${activeToolTab === 'notes' ? 'active' : ''}" data-td-tab="notes">تذكيرات سريعة</button>
          <button type="button" class="seg-btn ${activeToolTab === 'archive' ? 'active' : ''}" data-td-tab="archive">أرشيفي الشخصي</button>
        </div>
      </div>
      ${toolBodyHtml}
    </section>
  `;

  // Wire primary actions
  document.getElementById('td-sync-card-btn')?.addEventListener('click', openTeacherSyncModal);
  document.getElementById('td-go-schedule')?.addEventListener('click', () => store.navigate('staffTimetable'));
  document.getElementById('td-go-gradebook')?.addEventListener('click', () => store.navigate('gradebook'));
  document.getElementById('td-go-att')?.addEventListener('click', () => store.navigate('attendance'));

  document.getElementById('td-period-alert-btn')?.addEventListener('click', () => {
    const next = !teacherPortalStore.state.periodAlertsEnabled;
    teacherPortalStore.setPeriodAlerts(next);
    showToast(
      next
        ? 'تم تفعيل منبه الحصص الذكي (تنبيه قبل نهاية الحصة بـ 5 دقائق وقبل التالية)'
        : 'تم إيقاف منبه الحصص'
    );
    renderTeacherDashboardView(container);
  });

  container.querySelectorAll<HTMLButtonElement>('[data-td-task-route]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const r = btn.dataset.tdTaskRoute!;
      if (r === 'sync') openTeacherSyncModal();
      else if (r === 'gradebook') store.navigate('gradebook');
      else if (r === 'attendance') store.navigate('attendance');
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-td-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeToolTab = btn.dataset.tdTab as ToolTab;
      renderTeacherDashboardView(container);
    });
  });

  // Wire Lesson Log & Pacing
  document.getElementById('td-lesson-class')?.addEventListener('change', (e) => {
    selectedLogClass = (e.target as HTMLSelectElement).value;
    renderTeacherDashboardView(container);
  });

  document.getElementById('td-lesson-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const classCode = (document.getElementById('td-lesson-class') as HTMLSelectElement).value;
    const lessonTitle = (document.getElementById('td-lesson-title') as HTMLInputElement).value.trim();
    const pageRef = (document.getElementById('td-lesson-page') as HTMLInputElement).value.trim() || '—';
    const lessonIndex = Number((document.getElementById('td-lesson-idx') as HTMLInputElement).value) || 1;
    if (!lessonTitle) return;
    teacherPortalStore.addLessonLog({
      teacherId: identity.staffId,
      classCode,
      subjectKey: activeSubjectRecord.key,
      date: s.selectedAttendanceDate,
      lessonTitle,
      pageRef,
      lessonIndex,
    });
    selectedLogClass = classCode;
    showToast('تم حفظ الدرس وتحديث مؤشر إنجاز المنهج');
    renderTeacherDashboardView(container);
  });

  container.querySelectorAll<HTMLButtonElement>('[data-del-lesson]').forEach((btn) => {
    btn.addEventListener('click', () => {
      teacherPortalStore.deleteLessonLog(btn.dataset.delLesson!);
      renderTeacherDashboardView(container);
    });
  });

  // Wire Analytics
  document.getElementById('td-analytics-sub')?.addEventListener('change', (e) => {
    selectedAnalyticsSubjectKey = (e.target as HTMLSelectElement).value;
    renderTeacherDashboardView(container);
  });

  container.querySelectorAll<HTMLButtonElement>('[data-twa-student]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const st = s.students.find((x) => x.id === btn.dataset.twaStudent);
      if (!st) return;
      const mode = btn.dataset.twaMode as 'grade' | 'praise';
      openTeacherWhatsAppModal({
        student: st,
        kind: mode,
        subjectName: activeSubjectRecord.name,
      });
    });
  });

  // Wire Quick Notes
  document.getElementById('td-note-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const cls = (document.getElementById('td-note-class') as HTMLSelectElement).value;
    const text = (document.getElementById('td-note-text') as HTMLInputElement).value.trim();
    if (!text) return;
    teacherPortalStore.addQuickNote(identity.staffId, cls, text);
    showToast('تمت إضافة التذكير السريع');
    renderTeacherDashboardView(container);
  });

  container.querySelectorAll<HTMLInputElement>('[data-toggle-note]').forEach((chk) => {
    chk.addEventListener('change', () => {
      teacherPortalStore.toggleQuickNote(chk.dataset.toggleNote!);
      renderTeacherDashboardView(container);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-del-note]').forEach((btn) => {
    btn.addEventListener('click', () => {
      teacherPortalStore.deleteQuickNote(btn.dataset.delNote!);
      renderTeacherDashboardView(container);
    });
  });
}
