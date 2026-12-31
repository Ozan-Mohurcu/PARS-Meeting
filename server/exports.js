import { existsSync } from 'node:fs';
import PDFDocument from 'pdfkit';
import { AlignmentType, Document, Footer, HeadingLevel, Packer, PageNumber, Paragraph, Table, TableCell, TableRow, TextRun, WidthType, BorderStyle } from 'docx';
import { clock, trDate, trTime } from './ema.js';
import { platformName } from '../web/platforms.js';

const st = (x) => (x.status === 'confirmed' ? '' : ' (onaylanmadı)');
const head = (d) => `${trDate(d.starts_at)} ${new Date(d.starts_at).getFullYear()}, ${trTime(d.starts_at)}–${trTime(d.ends_at)}${d.platform ? `, ${platformName(d.platform)}` : ''}`;
const who = (d) => d.consent.participants.map((p) => p.name).join(', ') || 'Kayıtlı katılımcı yok';
const NOTE = '"Onaylanmadı" işaretli maddeler konuşmadan otomatik çıkarıldı.';

export function toTxt(d) {
  const L = [d.title, head(d), `Katılımcılar: ${who(d)}`, ...(d.is_demo ? ['DEMO VERİSİ'] : []), '', 'KARARLAR'];
  L.push(...(d.decisions.length ? d.decisions.map((x) => `- ${x.text}${st(x)}${x.t0 != null ? ` [${clock(x.t0)}]` : ''}`) : ['- Yok']), '', 'İŞLER');
  L.push(...(d.tasks.length ? d.tasks.map((k) => `- ${k.text} | Sorumlu: ${k.assignee ?? 'belirsiz'} | Vade: ${k.due ?? 'belirsiz'} | ${k.state === 'done' ? 'tamamlandı' : 'açık'}${st(k)}${k.t0 != null ? ` [${clock(k.t0)}]` : ''}`) : ['- Yok']), '', 'TRANSKRİPT');
  for (const s of d.segments) L.push(`[${clock(s.t0)}] ${s.speaker}: ${s.text}`);
  L.push('', NOTE);
  return Buffer.from('\ufeff' + L.join('\r\n'), 'utf8');
}

export function toPdf(d) {
  const W = `${process.env.WINDIR ?? 'C:\\Windows'}\\Fonts\\`;
  const reg = [`${W}segoeui.ttf`, `${W}arial.ttf`].find(existsSync), bold = [`${W}seguisb.ttf`, `${W}segoeuib.ttf`, `${W}arialbd.ttf`].find(existsSync);
  if (!reg || !bold) throw new Error('PDF için Türkçe destekli yazı tipi bulunamadı');
  return new Promise((ok, bad) => {
    const p = new PDFDocument({ size: 'A4', margins: { top: 56, bottom: 60, left: 56, right: 56 }, bufferPages: true, info: { Title: d.title, Creator: 'PARS Meeting' }, lang: 'tr' });
    const out = [];
    p.on('data', (b) => out.push(b)).on('end', () => ok(Buffer.concat(out))).on('error', bad);
    p.registerFont('r', reg).registerFont('b', bold);
    const INK = '#14202e', DIM = '#5b6672', GREEN = '#2f5d46', w = p.page.width - 112;
    const h = (t) => { if (p.y > p.page.height - 140) p.addPage(); p.moveDown(1).font('b').fontSize(12).fillColor(INK).text(t, 56).moveDown(0.3); p.moveTo(56, p.y).lineTo(56 + w, p.y).lineWidth(0.5).strokeColor('#c9cec8').stroke(); p.moveDown(0.5); };
    const item = (t, meta) => { if (p.y > p.page.height - 110) p.addPage(); p.font('r').fontSize(10.5).fillColor(INK).text(t, 56, p.y, { width: w }); if (meta) p.fontSize(9).fillColor(DIM).text(meta, { width: w }); p.moveDown(0.55); };
    p.font('b').fontSize(20).fillColor(INK).text(d.title);
    p.font('r').fontSize(10).fillColor(DIM).text(head(d)).text(`Katılımcılar: ${who(d)}`);
    if (d.is_demo) p.fillColor(GREEN).text('Demo verisi');
    h('Kararlar');
    if (!d.decisions.length) item('Karar yok.');
    for (const x of d.decisions) item(x.text, [x.status === 'confirmed' ? 'Onaylandı' : 'Onaylanmadı', x.t0 != null && clock(x.t0)].filter(Boolean).join(' · '));
    h('İşler');
    if (!d.tasks.length) item('İş yok.');
    for (const k of d.tasks) item(k.text, [`Sorumlu: ${k.assignee ?? 'belirsiz'}`, `Vade: ${k.due ? trDate(k.due) : 'belirsiz'}`, k.state === 'done' ? 'Tamamlandı' : 'Açık', k.status === 'confirmed' ? null : 'Onaylanmadı', k.t0 != null && clock(k.t0)].filter(Boolean).join(' · '));
    h('Transkript');
    for (const s of d.segments) {
      const hh = p.font('r').fontSize(10).heightOfString(s.text, { width: w - 52 }) + 20;
      if (p.y + Math.min(hh, 120) > p.page.height - 60) p.addPage();
      const y = p.y;
      p.font('r').fontSize(9).fillColor(DIM).text(clock(s.t0), 56, y + 1, { width: 44 });
      p.font('b').fontSize(9.5).fillColor(GREEN).text(s.speaker, 108, y, { width: w - 52 });
      p.font('r').fontSize(10).fillColor(INK).text(s.text, 108, p.y, { width: w - 52 }).moveDown(0.6);
    }
    p.moveDown(1).fontSize(8.5).fillColor(DIM).text(NOTE, 56, p.y, { width: w });
    const { start, count } = p.bufferedPageRange();
    for (let i = start; i < start + count; i++) { p.switchToPage(i); p.page.margins.bottom = 0; p.font('r').fontSize(8).fillColor(DIM).text(`PARS Meeting   ${i + 1} / ${count}`, 56, p.page.height - 36, { width: w, align: 'right', lineBreak: false }); }
    p.end();
  });
}

export function toDocx(d) {
  const t = (text, o = {}) => new TextRun({ text, ...o }), DIM = '5B6672';
  const line = { style: BorderStyle.SINGLE, size: 4, color: 'C9CEC8' };
  const cell = (text, width, bold) => new TableCell({ width: { size: width, type: WidthType.DXA }, margins: { top: 60, bottom: 60, left: 90, right: 90 }, children: [new Paragraph({ children: [t(text, { bold, size: 19 })] })] });
  const row = (c, bold) => new TableRow({ tableHeader: !!bold, cantSplit: true, children: [cell(c[0], 4300, bold), cell(c[1], 1700, bold), cell(c[2], 1700, bold), cell(c[3], 1326, bold)] });
  const h = (x) => new Paragraph({ heading: HeadingLevel.HEADING_1, children: [t(x)] });
  const kids = [
    new Paragraph({ heading: HeadingLevel.TITLE, children: [t(d.title)] }),
    new Paragraph({ children: [t(head(d), { color: DIM })] }), new Paragraph({ children: [t(`Katılımcılar: ${who(d)}`, { color: DIM })] }),
    ...(d.is_demo ? [new Paragraph({ children: [t('Demo verisi', { color: '2F5D46' })] })] : []),
    h('Kararlar'),
    ...(d.decisions.length ? d.decisions.map((x) => new Paragraph({ bullet: { level: 0 }, children: [t(x.text), t(`  ${x.t0 != null ? clock(x.t0) : ''}${st(x)}`, { color: DIM, size: 18 })] })) : [new Paragraph('Karar yok.')]),
    h('İşler'),
    ...(d.tasks.length ? [new Table({ width: { size: 9026, type: WidthType.DXA }, columnWidths: [4300, 1700, 1700, 1326], borders: { top: line, bottom: line, left: line, right: line, insideHorizontal: line, insideVertical: line }, rows: [row(['İş', 'Sorumlu', 'Vade', 'Durum'], true), ...d.tasks.map((k) => row([k.text + st(k), k.assignee ?? 'Belirsiz', k.due ?? 'Belirsiz', k.state === 'done' ? 'Tamam' : 'Açık']))] })] : [new Paragraph('İş yok.')]),
    h('Transkript'),
    ...d.segments.map((s) => new Paragraph({ spacing: { after: 120 }, children: [t(`${clock(s.t0)}  `, { color: DIM, size: 18 }), t(`${s.speaker}: `, { bold: true }), t(s.text)] })),
    new Paragraph({ children: [t(NOTE, { color: DIM, size: 17 })] }),
  ];
  return Packer.toBuffer(new Document({
    creator: 'PARS Meeting', title: d.title, styles: { default: { document: { run: { font: 'Segoe UI', size: 21, color: '14202E' }, paragraph: { spacing: { after: 100 } } }, title: { run: { size: 40, bold: true } }, heading1: { run: { size: 26, bold: true }, paragraph: { spacing: { before: 300, after: 120 } } } } },
    sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1200, bottom: 1200, left: 1440, right: 1440 } } }, footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ children: ['PARS Meeting  ', PageNumber.CURRENT, ' / ', PageNumber.TOTAL_PAGES], size: 16, color: DIM })] })] }) }, children: kids }],
  }));
}
