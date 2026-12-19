import { escapeHtml } from '../core/logic';
import { closeModal, openModal, showToast } from '../core/shell';
import { store } from '../core/store';

export function openSubjectsManagerModal(
  initialTab: 'add' | 'byGrade' = 'add',
  preselectedGradeCode?: string,
  onChanged?: () => void
) {
  let activeTab: 'add' | 'byGrade' = initialTab;
  let selectedGrade = preselectedGradeCode || store.state.classes[0]?.code || '';

  const renderModal = () => {
    const s = store.state;
    if (!s.classes.some((c) => c.code === selectedGrade)) {
      selectedGrade = s.classes[0]?.code || '';
    }

    const tabsHtml = `
      <div class="segmented" role="tablist" aria-label="إدارة المواد الدراسية">
        <button type="button" class="seg-btn ${activeTab === 'add' ? 'active' : ''}" data-sm-tab="add">إضافة مادة جديدة</button>
        <button type="button" class="seg-btn ${activeTab === 'byGrade' ? 'active' : ''}" data-sm-tab="byGrade">تحديد مواد كل صف</button>
      </div>
    `;

    let bodyHtml = '';

    if (activeTab === 'add') {
      bodyHtml = `
        <div id="sub-error" class="notice-banner notice-danger" style="display: none;" role="alert"></div>

        <div class="form-grid">
          <div class="form-field">
            <label for="sub-name">اسم المادة الدراسية *</label>
            <input id="sub-name" type="text" class="ctrl" placeholder="مثال: الأحياء، الحاسوب، الاجتماعيات..." />
          </div>
          <div class="form-field">
            <label for="sub-hours">الحصص الأسبوعية</label>
            <input id="sub-hours" type="number" class="ctrl" min="1" max="15" value="4" />
          </div>
        </div>

        <div class="form-field">
          <label>توزيع درجات أعمال السنة في دفتر الدرجات</label>
          <div class="form-grid" style="grid-template-columns: repeat(4, minmax(0, 1fr));">
            <div class="form-field">
              <label for="sub-written" style="font-size: var(--text-xs);">تحريري</label>
              <input id="sub-written" type="number" class="ctrl tabular-nums" min="0" max="60" value="20" />
            </div>
            <div class="form-field">
              <label for="sub-oral" style="font-size: var(--text-xs);">شفهي</label>
              <input id="sub-oral" type="number" class="ctrl tabular-nums" min="0" max="60" value="10" />
            </div>
            <div class="form-field">
              <label for="sub-hw" style="font-size: var(--text-xs);">واجبات</label>
              <input id="sub-hw" type="number" class="ctrl tabular-nums" min="0" max="30" value="5" />
            </div>
            <div class="form-field">
              <label for="sub-disc" style="font-size: var(--text-xs);">مواظبة</label>
              <input id="sub-disc" type="number" class="ctrl tabular-nums" min="0" max="30" value="5" />
            </div>
          </div>
        </div>

        <div class="form-field">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <label>الصفوف والشعب التي تدرس هذه المادة *</label>
            <div class="toolbar-group" style="gap: 6px;">
              <button type="button" class="btn btn-sm" id="sub-check-all">تحديد الكل</button>
              <button type="button" class="btn btn-sm" id="sub-uncheck-all">إلغاء الكل</button>
            </div>
          </div>
          <div class="divided-list" style="max-height: 150px; overflow-y: auto; border: 1px solid var(--border-hairline); border-radius: var(--radius-md); padding: 4px 10px;">
            ${s.classes
              .map(
                (cls) => `
              <label class="divided-row" style="justify-content: flex-start; gap: 8px; cursor: pointer; font-size: var(--text-xs); font-weight: 700;">
                <input type="checkbox" class="sub-grade-chk" value="${escapeHtml(cls.code)}" checked />
                <span>${escapeHtml(cls.label)}</span>
                <span class="meta-line" style="margin-right: auto;">${escapeHtml(cls.stage)} · ${cls.branch === 'both' ? 'بنين وبنات' : cls.branch === 'girls' ? 'بنات' : 'بنين'}</span>
              </label>
            `
              )
              .join('')}
          </div>
        </div>

        <label style="display: flex; align-items: center; gap: 8px; font-size: var(--text-xs); font-weight: 700; cursor: pointer;">
          <input type="checkbox" id="sub-has-book" checked />
          إدراج كتاب للمادة في مخزون وعُهد الكتب المدرسية
        </label>

        <div id="sub-book-fields" class="form-grid">
          <div class="form-field">
            <label for="sub-stock">الرصيد الابتدائي بالمخزن (نسخ جديدة)</label>
            <input id="sub-stock" type="number" class="ctrl tabular-nums" min="0" value="30" />
          </div>
          <div class="form-field">
            <label for="sub-price">قيمة غرامة التلف/الفقدان (ر.ي)</label>
            <input id="sub-price" type="number" class="ctrl tabular-nums" min="0" value="2000" />
          </div>
        </div>

        <button type="button" class="btn btn-primary" id="sub-save-btn">حفظ وإضافة المادة للمنهج</button>
      `;
    } else {
      const assignedKeys = new Set(
        s.subjects.filter((sub) => sub.gradeCodes.includes(selectedGrade)).map((sub) => sub.key)
      );
      const totalWeeklyHours = s.subjects
        .filter((sub) => assignedKeys.has(sub.key))
        .reduce((acc, sub) => acc + sub.weeklyHours, 0);

      bodyHtml = `
        <div class="form-field">
          <label for="cur-grade-select">اختر الصف / الشعبة لتحديد مواده الدراسية</label>
          <select id="cur-grade-select" class="ctrl">
            ${s.classes
              .map((cls) => {
                const count = s.subjects.filter((sub) => sub.gradeCodes.includes(cls.code)).length;
                return `<option value="${escapeHtml(cls.code)}" ${cls.code === selectedGrade ? 'selected' : ''}>${escapeHtml(cls.label)} (${count} مواد)</option>`;
              })
              .join('')}
          </select>
        </div>

        <div class="notice-banner notice-info" id="cur-summary-banner">
          <span class="tabular-nums">المواد المختارة للصف: ${assignedKeys.size} مواد · إجمالي الحصص الأسبوعية: ${totalWeeklyHours} حصة</span>
          <div class="toolbar-group" style="gap: 6px;">
            <button type="button" class="btn btn-sm" id="cur-check-all">الكل</button>
            <button type="button" class="btn btn-sm" id="cur-uncheck-all">إلغاء</button>
          </div>
        </div>

        <div class="divided-list" style="max-height: 240px; overflow-y: auto; border: 1px solid var(--border-hairline); border-radius: var(--radius-md); padding: 4px 10px;">
          ${s.subjects
            .map((sub) => {
              const totalMax = sub.cols.reduce((acc, c) => acc + c.max, 0);
              return `
              <label class="divided-row" style="justify-content: space-between; cursor: pointer;">
                <span style="display: flex; align-items: center; gap: 8px;">
                  <input type="checkbox" class="cur-sub-chk" value="${escapeHtml(sub.key)}" data-hours="${sub.weeklyHours}" ${assignedKeys.has(sub.key) ? 'checked' : ''} />
                  <strong>${escapeHtml(sub.name)}</strong>
                </span>
                <span class="meta-line tabular-nums">
                  <span>${sub.weeklyHours} حصص</span><span class="meta-sep">·</span>
                  <span>أعمال السنة: ${totalMax}</span>
                </span>
              </label>
            `;
            })
            .join('')}
        </div>

        <button type="button" class="btn btn-primary" id="cur-save-btn">اعتماد وحفظ مواد الصف المحددة</button>
      `;
    }

    openModal('إدارة المواد الدراسية وتوزيعها على الصفوف', `${tabsHtml}${bodyHtml}`, '640px');

    document.querySelectorAll<HTMLButtonElement>('[data-sm-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.smTab as typeof activeTab;
        renderModal();
      });
    });

    if (activeTab === 'add') {
      const nameInput = document.getElementById('sub-name') as HTMLInputElement;
      const hoursInput = document.getElementById('sub-hours') as HTMLInputElement;
      const writtenInput = document.getElementById('sub-written') as HTMLInputElement;
      const oralInput = document.getElementById('sub-oral') as HTMLInputElement;
      const hwInput = document.getElementById('sub-hw') as HTMLInputElement;
      const discInput = document.getElementById('sub-disc') as HTMLInputElement;
      const hasBookChk = document.getElementById('sub-has-book') as HTMLInputElement;
      const bookFields = document.getElementById('sub-book-fields') as HTMLElement;
      const stockInput = document.getElementById('sub-stock') as HTMLInputElement;
      const priceInput = document.getElementById('sub-price') as HTMLInputElement;
      const errBox = document.getElementById('sub-error') as HTMLElement;

      document.getElementById('sub-check-all')?.addEventListener('click', () => {
        document.querySelectorAll<HTMLInputElement>('.sub-grade-chk').forEach((c) => {
          c.checked = true;
        });
      });
      document.getElementById('sub-uncheck-all')?.addEventListener('click', () => {
        document.querySelectorAll<HTMLInputElement>('.sub-grade-chk').forEach((c) => {
          c.checked = false;
        });
      });

      hasBookChk.addEventListener('change', () => {
        bookFields.style.display = hasBookChk.checked ? 'grid' : 'none';
      });

      document.getElementById('sub-save-btn')?.addEventListener('click', () => {
        const gradeCodes = Array.from(document.querySelectorAll<HTMLInputElement>('.sub-grade-chk'))
          .filter((c) => c.checked)
          .map((c) => c.value);

        const res = store.addSubject({
          name: nameInput.value,
          weeklyHours: Number(hoursInput.value),
          writtenMax: Number(writtenInput.value),
          oralMax: Number(oralInput.value),
          homeworkMax: Number(hwInput.value),
          disciplineMax: Number(discInput.value),
          gradeCodes,
          hasTextbook: hasBookChk.checked,
          initialStock: Number(stockInput.value),
          bookPrice: Number(priceInput.value),
        });

        if (!res.ok) {
          errBox.style.display = 'flex';
          errBox.textContent = res.error || 'تعذر إضافة المادة الدراسية';
          if (!nameInput.value.trim()) nameInput.focus();
          return;
        }

        store.update((draft) => {
          draft.gradebookSchemaKey = res.created!.key;
        });
        closeModal();
        onChanged?.();
        showToast(`تمت إضافة مادة (${res.created!.name}) وربطها بالصفوف المختارة ودفتر الدرجات والكتب`);
      });

      window.setTimeout(() => {
        if (nameInput.isConnected) nameInput.focus();
      }, 40);
    } else {
      const gradeSelect = document.getElementById('cur-grade-select') as HTMLSelectElement;
      const summaryBanner = document.getElementById('cur-summary-banner')?.querySelector('span');

      const refreshSummary = () => {
        const checked = Array.from(document.querySelectorAll<HTMLInputElement>('.cur-sub-chk')).filter((c) => c.checked);
        const hrs = checked.reduce((acc, c) => acc + Number(c.dataset.hours || 0), 0);
        if (summaryBanner) {
          summaryBanner.textContent = `المواد المختارة للصف: ${checked.length} مواد · إجمالي الحصص الأسبوعية: ${hrs} حصة`;
        }
      };

      gradeSelect?.addEventListener('change', () => {
        selectedGrade = gradeSelect.value;
        renderModal();
      });

      document.querySelectorAll<HTMLInputElement>('.cur-sub-chk').forEach((chk) => {
        chk.addEventListener('change', refreshSummary);
      });

      document.getElementById('cur-check-all')?.addEventListener('click', () => {
        document.querySelectorAll<HTMLInputElement>('.cur-sub-chk').forEach((c) => {
          c.checked = true;
        });
        refreshSummary();
      });
      document.getElementById('cur-uncheck-all')?.addEventListener('click', () => {
        document.querySelectorAll<HTMLInputElement>('.cur-sub-chk').forEach((c) => {
          c.checked = false;
        });
        refreshSummary();
      });

      document.getElementById('cur-save-btn')?.addEventListener('click', () => {
        const keys = Array.from(document.querySelectorAll<HTMLInputElement>('.cur-sub-chk'))
          .filter((c) => c.checked)
          .map((c) => c.value);
        const res = store.updateClassSubjects(selectedGrade, keys);
        if (!res.ok) {
          showToast(res.error || 'تعذر تحديث مواد الصف');
          return;
        }
        closeModal();
        onChanged?.();
        showToast(`تم حفظ الخطة الدراسية للصف (${selectedGrade}) بـ ${keys.length} مواد`);
      });
    }
  };

  renderModal();
}
