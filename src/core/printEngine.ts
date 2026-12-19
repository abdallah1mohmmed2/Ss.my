import { escapeHtml } from './logic';
import { registerViewCleanup } from './viewLifecycle';

export type PrintPaperSize = 'A4' | 'A3' | 'A5' | '80mm';
export type PrintOrientation = 'portrait' | 'landscape';

export interface PrintDocumentOptions {
  title: string;
  bodyHtml: string;
  paperSize?: PrintPaperSize;
  orientation?: PrintOrientation;
  marginMm?: number;
  extraCss?: string;
  rawMode?: boolean;
}

export interface OfficialLetterheadInfo {
  right1: string;
  right2: string;
  school: string;
  left: string;
}

const PRINT_MOUNT_ID = 'ys-unified-print-mount';
const PRINT_STYLE_ID = 'ys-unified-print-style';
const PRINTING_BODY_CLASS = 'printing-unified-doc';

let activeCleanup: (() => void) | null = null;
let activeFallbackTimer: number | null = null;
let unregisterLifecycle: (() => void) | null = null;

export function buildUnifiedPrintBaseCss(options: {
  paperSize: PrintPaperSize;
  orientation: PrintOrientation;
  marginMm: number;
  extraCss?: string;
}): string {
  const { paperSize, orientation, marginMm, extraCss = '' } = options;
  const pageSizeRule =
    paperSize === '80mm'
      ? `80mm auto`
      : `${paperSize} ${orientation}`;

  const screenAndPrintBase = `
    #${PRINT_MOUNT_ID} {
      display: none;
    }
    .print-doc {
      direction: rtl;
      font-family: "Cairo", "Tahoma", "Arial", sans-serif;
      color: #0f172a;
      background: #ffffff;
      line-height: 1.5;
      box-sizing: border-box;
    }
    .print-doc * {
      box-sizing: border-box;
    }
    .print-doc .pd-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 10px;
      margin-bottom: 14px;
      font-size: 0.78rem;
      font-weight: 700;
    }
    .print-doc .pd-title-box {
      text-align: center;
      background: #f1f5f9;
      border: 1px solid #94a3b8;
      border-radius: 6px;
      padding: 8px 12px;
      margin-bottom: 12px;
    }
    .print-doc .pd-title-box h1,
    .print-doc .pd-title-box h2,
    .print-doc .pd-title-box h3 {
      margin: 0;
      font-size: 1.05rem;
      color: #0f172a;
    }
    .print-doc .pd-subtitle {
      font-size: 0.76rem;
      color: #334155;
      margin-top: 2px;
    }
    .print-doc table,
    .print-doc .paper-table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 8px;
      font-size: 0.76rem;
    }
    .print-doc th,
    .print-doc td {
      border: 1px solid #475569;
      padding: 5px 6px;
      text-align: center;
      vertical-align: middle;
    }
    .print-doc th {
      background: #e2e8f0;
      color: #0f172a;
      font-weight: 800;
    }
    .print-doc thead {
      display: table-header-group;
    }
    .print-doc tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .print-doc .pd-summary {
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 10px;
      padding: 6px 10px;
      border: 1px solid #94a3b8;
      border-radius: 4px;
      background: #f8fafc;
      font-size: 0.75rem;
      font-weight: 700;
      margin-bottom: 10px;
    }
    .print-doc .pd-footer-sigs {
      display: flex;
      justify-content: space-around;
      flex-wrap: wrap;
      gap: 14px;
      margin-top: 22px;
      padding-top: 12px;
      border-top: 1px dashed #64748b;
      font-size: 0.78rem;
      font-weight: 700;
      text-align: center;
      break-inside: avoid;
    }
    .print-doc .pd-sig-line {
      margin-top: 22px;
      color: #64748b;
    }
    .print-doc .pd-page-break {
      page-break-after: always;
      break-after: page;
    }
    .print-doc .pd-page-break:last-child {
      page-break-after: auto;
      break-after: auto;
    }
    .print-doc .tabular-nums {
      font-variant-numeric: tabular-nums;
    }
    .print-doc .paper-frame {
      box-shadow: none !important;
      border: 1px solid #334155 !important;
      background: #ffffff !important;
      width: 100% !important;
      max-width: none !important;
      margin: 0 !important;
    }
    @media print {
      @page {
        size: ${pageSizeRule};
        margin: ${marginMm}mm;
      }
      html, body {
        background: #ffffff !important;
        margin: 0 !important;
        padding: 0 !important;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      body.${PRINTING_BODY_CLASS} > *:not(#${PRINT_MOUNT_ID}) {
        display: none !important;
      }
      body.${PRINTING_BODY_CLASS} #${PRINT_MOUNT_ID} {
        display: block !important;
        width: 100% !important;
        margin: 0 !important;
        padding: 0 !important;
      }
    }
    ${extraCss}
  `;

  return screenAndPrintBase;
}

export function buildOfficialHeaderHtml(params: {
  letterhead: OfficialLetterheadInfo;
  title: string;
  subtitle?: string;
  refCode?: string;
  dateStr?: string;
}): string {
  const { letterhead, title, subtitle, refCode, dateStr } = params;
  const dateLabel = dateStr || new Date().toLocaleDateString('ar-YE-u-nu-latn');
  return `
    <div class="pd-header">
      <div>
        <div>${escapeHtml(letterhead.right1)}</div>
        <div>${escapeHtml(letterhead.right2)}</div>
        <div style="color:#1d4ed8;">${escapeHtml(letterhead.school)}</div>
      </div>
      <div style="text-align:center;">
        <div style="width:42px;height:42px;border-radius:50%;border:2px solid #1d4ed8;color:#1d4ed8;display:grid;place-items:center;font-weight:800;margin:0 auto 2px;">ن</div>
        <div style="font-size:0.65rem;">نموذج رسمي معتمد</div>
      </div>
      <div style="text-align:left;">
        <div>${escapeHtml(letterhead.left)}</div>
        <div class="tabular-nums">التاريخ: ${escapeHtml(dateLabel)}</div>
        ${refCode ? `<div class="tabular-nums">${escapeHtml(refCode)}</div>` : ''}
      </div>
    </div>
    <div class="pd-title-box">
      <h2>${escapeHtml(title)}</h2>
      ${subtitle ? `<div class="pd-subtitle">${escapeHtml(subtitle)}</div>` : ''}
    </div>
  `;
}

export function buildOfficialFooterHtml(signatories: string[], showSeal = true): string {
  if (!signatories.length) return '';
  return `
    <div class="pd-footer-sigs">
      ${signatories
        .map(
          (sig) => `
        <div style="min-width:110px;">
          <div>${escapeHtml(sig)}</div>
          <div class="pd-sig-line">________________</div>
          ${showSeal && sig.includes('مدير') ? `<div style="margin-top:4px;font-size:0.68rem;color:#1d4ed8;">الختم الرسمي المعتمد</div>` : ''}
        </div>
      `
        )
        .join('')}
    </div>
  `;
}

export function disposeUnifiedPrint(): void {
  if (activeFallbackTimer !== null) {
    window.clearTimeout(activeFallbackTimer);
    activeFallbackTimer = null;
  }
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
  unregisterLifecycle = null;
}

/**
 * Mounts ONLY the requested document inside a body-level singleton mount,
 * applies @media print isolation rules, and calls window.print().
 */
export function printHtmlDocument(options: PrintDocumentOptions): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined') return false;

  const paperSize = options.paperSize || 'A4';
  const orientation = options.orientation || 'portrait';
  const marginMm = options.marginMm !== undefined ? options.marginMm : paperSize === '80mm' ? 2 : 10;

  disposeUnifiedPrint();
  // Also make sure competing print-body flags are cleared
  document.body.classList.remove('printing-cert-overlay', 'printing-annual-sheet');

  let styleEl = document.getElementById(PRINT_STYLE_ID) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = PRINT_STYLE_ID;
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = buildUnifiedPrintBaseCss({
    paperSize,
    orientation,
    marginMm,
    extraCss: options.extraCss,
  });

  let mount = document.getElementById(PRINT_MOUNT_ID);
  if (!mount) {
    mount = document.createElement('div');
    mount.id = PRINT_MOUNT_ID;
    mount.dataset.testid = 'unified-print-mount';
    document.body.appendChild(mount);
  }

  const docClass = options.rawMode ? 'print-doc-raw' : 'print-doc';
  mount.innerHTML = `<div class="${docClass}" data-doc-title="${escapeHtml(options.title)}">${options.bodyHtml}</div>`;

  const prevTitle = document.title;
  document.title = options.title;
  document.body.classList.add(PRINTING_BODY_CLASS);

  const cleanup = () => {
    document.body.classList.remove(PRINTING_BODY_CLASS);
    document.title = prevTitle;
    window.removeEventListener('afterprint', cleanup);
    if (activeFallbackTimer !== null) {
      window.clearTimeout(activeFallbackTimer);
      activeFallbackTimer = null;
    }
    if (activeCleanup === cleanup) {
      activeCleanup = null;
    }
  };

  activeCleanup = cleanup;
  unregisterLifecycle = registerViewCleanup(disposeUnifiedPrint);
  window.addEventListener('afterprint', cleanup);

  let printed = false;
  if (typeof window.print === 'function') {
    try {
      window.print();
      printed = true;
    } catch {
      printed = false;
    }
  }
  activeFallbackTimer = window.setTimeout(cleanup, 1500);
  return printed;
}

export function buildStandalonePrintableHtml(options: PrintDocumentOptions): string {
  const paperSize = options.paperSize || 'A4';
  const orientation = options.orientation || 'portrait';
  const marginMm = options.marginMm !== undefined ? options.marginMm : 10;
  const pageSizeRule = paperSize === '80mm' ? '80mm auto' : `${paperSize} ${orientation}`;

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(options.title)}</title>
  <style>
    body { margin: 0; padding: 16px; background: #ffffff; direction: rtl; font-family: "Cairo", "Tahoma", "Arial", sans-serif; color: #0f172a; }
    ${buildUnifiedPrintBaseCss({ paperSize, orientation, marginMm, extraCss: options.extraCss })}
    @page { size: ${pageSizeRule}; margin: ${marginMm}mm; }
  </style>
</head>
<body>
  <div class="print-doc">${options.bodyHtml}</div>
</body>
</html>`;
}

export function downloadStandaloneHtml(filename: string, options: PrintDocumentOptions): void {
  const html = buildStandalonePrintableHtml(options);
  triggerBlobDownload(filename, new Blob(['\ufeff', html], { type: 'text/html;charset=utf-8' }));
}

export function formatCsvCell(val: string | number | boolean | null | undefined): string {
  const str = String(val ?? '');
  const escaped = str.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function buildCsvContent(
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>
): string {
  const lines = [
    headers.map(formatCsvCell).join(','),
    ...rows.map((r) => r.map(formatCsvCell).join(',')),
  ];
  return `\ufeff${lines.join('\r\n')}`;
}

export function downloadCsvExcel(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>
): void {
  const csv = buildCsvContent(headers, rows);
  const safeName = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  triggerBlobDownload(safeName, new Blob([csv], { type: 'text/csv;charset=utf-8' }));
}

export function triggerBlobDownload(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
