import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCsvContent,
  buildOfficialFooterHtml,
  buildOfficialHeaderHtml,
  buildStandalonePrintableHtml,
  buildUnifiedPrintBaseCss,
} from './printEngine';

test('buildUnifiedPrintBaseCss isolates #ys-unified-print-mount and enforces requested page orientation', () => {
  const css = buildUnifiedPrintBaseCss({
    paperSize: 'A4',
    orientation: 'landscape',
    marginMm: 8,
  });
  assert.ok(css.includes('size: A4 landscape;'));
  assert.ok(css.includes('margin: 8mm;'));
  assert.ok(css.includes('body.printing-unified-doc > *:not(#ys-unified-print-mount)'));
  assert.ok(css.includes('display: none !important;'));
});

test('buildCsvContent outputs UTF-8 BOM and safely escapes Arabic text, commas, and quotes', () => {
  const csv = buildCsvContent(
    ['الاسم', 'الصف', 'ملاحظات'],
    [['عمر "طارق" الحربي', '2/ث - أ', 'ملاحظة, مهمة']]
  );
  assert.ok(csv.startsWith('\ufeff'));
  assert.ok(csv.includes('"الاسم","الصف","ملاحظات"'));
  assert.ok(csv.includes('"عمر ""طارق"" الحربي"'));
  assert.ok(csv.includes('"ملاحظة, مهمة"'));
});

test('official header/footer and standalone HTML inject real school letterhead and signatories', () => {
  const header = buildOfficialHeaderHtml({
    letterhead: {
      right1: 'الجمهورية اليمنية',
      right2: 'مكتب التربية - صنعاء',
      school: 'مدارس النور النموذجية',
      left: '2026 - 2027',
    },
    title: 'كشف الطلاب',
    subtitle: 'الشعبة أ',
  });
  assert.ok(header.includes('مدارس النور النموذجية'));
  assert.ok(header.includes('كشف الطلاب'));
  assert.ok(header.includes('الشعبة أ'));

  const footer = buildOfficialFooterHtml(['رئيس الكنترول', 'مدير المدرسة'], true);
  assert.ok(footer.includes('رئيس الكنترول'));
  assert.ok(footer.includes('الختم الرسمي المعتمد'));

  const doc = buildStandalonePrintableHtml({
    title: 'تقرير رسمي',
    bodyHtml: header + footer,
    paperSize: '80mm',
    orientation: 'portrait',
    marginMm: 2,
  });
  assert.ok(doc.includes('dir="rtl"'));
  assert.ok(doc.includes('size: 80mm auto;'));
  assert.ok(doc.includes('مدارس النور النموذجية'));
});
