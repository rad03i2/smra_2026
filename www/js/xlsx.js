// كاتب XLSX صغير نقي (بلا مكتبات، يُختبر في Node): أوراق بصف عناوين مثبّت، اتجاه من اليمين لليسار،
// أعداد بفواصل الآلاف، عرض أعمدة، وفلتر تلقائي. الضغط: ZIP بلا ضغط (stored) — الملفات صغيرة وكل برامج الجداول تقبله.
//
// buildXlsx([{ name, cols: [عرض…], rows: [[خلية…]…] }]) → Uint8Array
// الخلية: نص | عدد | null | { v, b: true (عريض) }. الصف الأول عناوين.

const enc = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
function utf8(s) {
  if (enc) return enc.encode(s);
  const b = unescape(encodeURIComponent(s));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

let CRC = null;
export function crc32(bytes) {
  if (!CRC) {
    CRC = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** ZIP بلا ضغط: files = [{ name, data: Uint8Array }] */
export function zipStore(files) {
  const parts = [];
  const central = [];
  let off = 0;
  const u16 = (v) => [v & 0xff, (v >>> 8) & 0xff];
  const u32 = (v) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
  // تاريخ DOS ثابت (1/1/2024) — المحتوى هو المهم
  const time = 0, date = ((2024 - 1980) << 9) | (1 << 5) | 1;
  files.forEach((f) => {
    const nm = utf8(f.name);
    const crc = crc32(f.data);
    const head = [].concat([0x50, 0x4b, 0x03, 0x04], u16(20), u16(0x0800), u16(0), u16(time), u16(date),
      u32(crc), u32(f.data.length), u32(f.data.length), u16(nm.length), u16(0));
    parts.push(new Uint8Array(head), nm, f.data);
    central.push({ nm, crc, size: f.data.length, off });
    off += head.length + nm.length + f.data.length;
  });
  let cdSize = 0;
  const cdStart = off;
  central.forEach((c) => {
    const h = [].concat([0x50, 0x4b, 0x01, 0x02], u16(20), u16(20), u16(0x0800), u16(0), u16(time), u16(date),
      u32(c.crc), u32(c.size), u32(c.size), u16(c.nm.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(c.off));
    parts.push(new Uint8Array(h), c.nm);
    cdSize += h.length + c.nm.length;
  });
  parts.push(new Uint8Array([].concat([0x50, 0x4b, 0x05, 0x06], u16(0), u16(0), u16(central.length), u16(central.length), u32(cdSize), u32(cdStart), u16(0))));
  let total = 0;
  parts.forEach((p) => { total += p.length; });
  const out = new Uint8Array(total);
  let pos = 0;
  parts.forEach((p) => { out.set(p, pos); pos += p.length; });
  return out;
}

const xesc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
  // محارف تحكم غير مسموحة في XML
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

export function colName(i) {
  let s = '';
  i++;
  while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); }
  return s;
}

/** اسم ورقة صالح: بلا []:*?/\ وحتى 31 محرفًا وبلا تكرار */
function sheetName(n, used) {
  let s = String(n || 'ورقة').replace(/[[\]:*?/\\]/g, ' ').trim().slice(0, 31) || 'ورقة';
  let k = 2;
  const base = s;
  while (used[s]) s = (base.slice(0, 28) + ' ' + k++);
  used[s] = 1;
  return s;
}

// الأنماط: 0 عادي، 1 عنوان (عريض بخلفية)، 2 عدد بفواصل، 3 عريض، 4 عدد عريض
const STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0"/></numFmts>' +
  '<fonts count="2"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="11"/><name val="Arial"/></font></fonts>' +
  '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FFDCF2E6"/><bgColor indexed="64"/></patternFill></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>' +
  '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="164" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/></cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

function sheetXml(sh) {
  const rows = sh.rows || [];
  const ncol = rows.reduce((m, r) => Math.max(m, r.length), 0);
  let x = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<sheetViews><sheetView rightToLeft="1" workbookViewId="0">' +
    (rows.length > 1 ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' : '') +
    '</sheetView></sheetViews><sheetFormatPr defaultRowHeight="18"/>';
  if (sh.cols && sh.cols.length) {
    x += '<cols>' + sh.cols.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${+w || 12}" customWidth="1"/>`).join('') + '</cols>';
  }
  x += '<sheetData>';
  rows.forEach((r, ri) => {
    x += `<row r="${ri + 1}">`;
    r.forEach((cell, ci) => {
      if (cell == null || cell === '') return;
      const ref = colName(ci) + (ri + 1);
      let v = cell, bold = false;
      if (typeof cell === 'object') { v = cell.v; bold = !!cell.b; if (v == null || v === '') return; }
      if (typeof v === 'number' && isFinite(v)) {
        const s = ri === 0 ? 1 : (bold ? 4 : 2);
        x += `<c r="${ref}" s="${s}"><v>${v}</v></c>`;
      } else {
        const s = ri === 0 ? 1 : (bold ? 3 : 0);
        x += `<c r="${ref}" t="inlineStr" s="${s}"><is><t xml:space="preserve">${xesc(v)}</t></is></c>`;
      }
    });
    x += '</row>';
  });
  x += '</sheetData>';
  if (rows.length > 1 && ncol && sh.filter !== false) x += `<autoFilter ref="A1:${colName(ncol - 1)}${rows.length}"/>`;
  return x + '</worksheet>';
}

export function buildXlsx(sheets) {
  const used = {};
  const names = sheets.map((s) => sheetName(s.name, used));
  const files = [];
  const add = (name, s) => files.push({ name, data: utf8(s) });
  add('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    sheets.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') +
    '</Types>');
  add('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  add('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<bookViews><workbookView/></bookViews><sheets>' +
    names.map((n, i) => `<sheet name="${xesc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') +
    '</sheets>' +
    // اسم الفلتر لكل ورقة (يطلبه Excel مع autoFilter)
    '<definedNames>' + sheets.map((s, i) => {
      const rows = s.rows || [];
      const nc = rows.reduce((m, r) => Math.max(m, r.length), 0);
      if (rows.length < 2 || !nc || s.filter === false) return '';
      return `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${xesc(names[i]).replace(/'/g, "''")}'!$A$1:$${colName(nc - 1)}$${rows.length}</definedName>`;
    }).join('') + '</definedNames></workbook>');
  add('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
    `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
  add('xl/styles.xml', STYLES);
  sheets.forEach((s, i) => add(`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)));
  return zipStore(files);
}

/** CSV بـBOM (يفتح العربية صحيحة في Excel) */
export function toCsv(rows) {
  const q = (v) => {
    if (v == null) return '';
    if (typeof v === 'object') v = v.v;
    const s = String(v == null ? '' : v);
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  return '﻿' + rows.map((r) => r.map(q).join(',')).join('\r\n');
}

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
