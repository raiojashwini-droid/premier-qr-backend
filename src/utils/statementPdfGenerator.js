import PDFDocument from 'pdfkit';

const COLORS = {
  navy: '#063865',
  teal: '#045E55',
  green: '#008643',
  greenSoft: '#E8F6EE',
  navySoft: '#EBF3FA',
  slateDark: '#0F172A',
  slateText: '#334155',
  slateMuted: '#64748B',
  border: '#CBD5E1',
  surface: '#F8FAFC',
  white: '#FFFFFF',
};

function formatBdt(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 'BDT 0.00';
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
  return `BDT ${formatted}`;
}

function formatReadableDate(value) {
  if (!value) return '—';
  const normalized =
    typeof value === 'string' && value.includes(' ')
      ? value.replace(' ', 'T')
      : String(value);
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

function formatReadableDateTime(value) {
  if (!value) return '—';
  const normalized =
    typeof value === 'string' && value.includes(' ')
      ? value.replace(' ', 'T')
      : String(value);
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

function drawPremierRibbonEmblem(doc, x, y, scale = 0.72) {
  doc.save();
  doc.translate(x, y);
  doc.scale(scale);

  // Left navy diagonal stripe
  doc.polygon([5, 4], [14.5, 4], [25.5, 32], [16, 32]).fill('#93C5FD');
  // Middle teal diagonal stripe
  doc.polygon([15.5, 4], [24.5, 4], [34.5, 29.5], [26, 29.5]).fill('#34D399');
  // Right emerald accent stripe
  doc.polygon([26, 4], [33, 4], [38.5, 18], [31.5, 18]).fill('#A7F3D0');

  doc.restore();
}

function drawKeyValueRow(doc, x, y, width, label, value, { valueColor = COLORS.slateDark, bold = true } = {}) {
  doc
    .font('Helvetica')
    .fontSize(8.5)
    .fillColor(COLORS.slateMuted)
    .text(label.toUpperCase(), x, y, { width });

  doc
    .font(bold ? 'Helvetica-Bold' : 'Helvetica')
    .fontSize(11)
    .fillColor(valueColor)
    .text(String(value ?? '—'), x, y + 13, { width });
}

export function generateVerifiedStatementPdfBuffer(summary) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        margin: 46,
        info: {
          Title: `Verified Statement Summary - ${summary.statement_reference}`,
          Author: 'Premier Bank QR Studio',
          Subject: 'QR Verified Statement Summary',
        },
      });

      const chunks = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const pageWidth = doc.page.width;
      const contentX = 46;
      const contentWidth = pageWidth - contentX * 2;

      // Top Premier Brand Header Banner
      doc.rect(0, 0, pageWidth, 108).fill(COLORS.navy);
      doc.rect(pageWidth * 0.62, 0, pageWidth * 0.38, 108).fill(COLORS.teal);
      doc.rect(pageWidth * 0.82, 0, pageWidth * 0.18, 108).fill(COLORS.green);

      // Brand title + vector emblem (no external file dependency)
      drawPremierRibbonEmblem(doc, contentX, 26, 0.85);

      doc
        .font('Times-Bold')
        .fontSize(22)
        .fillColor(COLORS.white)
        .text('Premier Bank', contentX + 38, 25);

      doc
        .font('Times-Italic')
        .fontSize(10)
        .fillColor('#D1FAE5')
        .text('service first  ·  QR Studio', contentX + 38, 50);

      // Document Title on right side of header
      doc
        .font('Helvetica-Bold')
        .fontSize(15)
        .fillColor(COLORS.white)
        .text('VERIFIED STATEMENT SUMMARY', contentX, 32, {
          width: contentWidth,
          align: 'right',
        });

      doc
        .font('Helvetica')
        .fontSize(9)
        .fillColor('#E2E8F0')
        .text(`Statement Ref: ${summary.statement_reference}`, contentX, 54, {
          width: contentWidth,
          align: 'right',
        });

      // Green accent hairline under header
      doc.rect(0, 108, pageWidth, 4).fill(COLORS.green);

      let cursorY = 132;

      // Verification Status Banner Box
      doc
        .roundedRect(contentX, cursorY, contentWidth, 54, 6)
        .fillAndStroke(COLORS.greenSoft, '#86EFAC');

      doc
        .font('Helvetica-Bold')
        .fontSize(11)
        .fillColor(COLORS.green)
        .text('VERIFICATION STATUS: VERIFIED', contentX + 16, cursorY + 12);

      doc
        .font('Helvetica')
        .fontSize(9)
        .fillColor(COLORS.slateText)
        .text(
          `Verification Reference: ${summary.verification_reference}   |   Verification #${summary.current_verification_number} (Total: ${summary.verification_count})`,
          contentX + 16,
          cursorY + 30,
          { width: contentWidth - 32 }
        );

      cursorY += 74;

      // Section 1: Verified Account Information
      doc
        .font('Helvetica-Bold')
        .fontSize(10.5)
        .fillColor(COLORS.navy)
        .text('VERIFIED ACCOUNT INFORMATION', contentX, cursorY);

      cursorY += 16;
      doc
        .roundedRect(contentX, cursorY, contentWidth, 74, 6)
        .fillAndStroke(COLORS.white, COLORS.border);

      const halfWidth = (contentWidth - 40) / 2;
      drawKeyValueRow(
        doc,
        contentX + 16,
        cursorY + 16,
        halfWidth,
        'Account Holder Name',
        summary.account_holder_name
      );
      drawKeyValueRow(
        doc,
        contentX + 24 + halfWidth,
        cursorY + 16,
        halfWidth,
        'Masked Account Number',
        summary.masked_account_number,
        { valueColor: COLORS.navy }
      );

      cursorY += 94;

      // Section 2: Statement Summary Details
      doc
        .font('Helvetica-Bold')
        .fontSize(10.5)
        .fillColor(COLORS.navy)
        .text('STATEMENT SUMMARY DETAILS', contentX, cursorY);

      cursorY += 16;
      doc
        .roundedRect(contentX, cursorY, contentWidth, 148, 6)
        .fillAndStroke(COLORS.surface, COLORS.border);

      drawKeyValueRow(
        doc,
        contentX + 16,
        cursorY + 16,
        halfWidth,
        'Statement From Date',
        formatReadableDate(summary.from_date)
      );
      drawKeyValueRow(
        doc,
        contentX + 24 + halfWidth,
        cursorY + 16,
        halfWidth,
        'Statement To Date',
        formatReadableDate(summary.to_date)
      );

      // Divider line inside box
      doc
        .moveTo(contentX + 16, cursorY + 62)
        .lineTo(contentX + contentWidth - 16, cursorY + 62)
        .strokeColor('#E2E8F0')
        .lineWidth(1)
        .stroke();

      drawKeyValueRow(
        doc,
        contentX + 16,
        cursorY + 76,
        halfWidth,
        'Statement Generation Date',
        formatReadableDate(summary.generated_on)
      );
      drawKeyValueRow(
        doc,
        contentX + 24 + halfWidth,
        cursorY + 76,
        halfWidth,
        'Statement Reference',
        summary.statement_reference,
        { valueColor: COLORS.navy }
      );

      cursorY += 168;

      // Section 3: Balance Summary (BDT)
      doc
        .font('Helvetica-Bold')
        .fontSize(10.5)
        .fillColor(COLORS.navy)
        .text('BALANCE SUMMARY (BDT)', contentX, cursorY);

      cursorY += 16;
      const boxGap = 14;
      const balanceBoxWidth = (contentWidth - boxGap) / 2;

      // Opening Balance Card
      doc
        .roundedRect(contentX, cursorY, balanceBoxWidth, 72, 6)
        .fillAndStroke(COLORS.navySoft, '#BFDBFE');
      doc
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .fillColor(COLORS.navy)
        .text('OPENING BALANCE', contentX + 16, cursorY + 16);
      doc
        .font('Helvetica-Bold')
        .fontSize(16)
        .fillColor(COLORS.slateDark)
        .text(formatBdt(summary.opening_balance), contentX + 16, cursorY + 34, {
          width: balanceBoxWidth - 32,
        });

      // Closing Balance Card
      const rightBoxX = contentX + balanceBoxWidth + boxGap;
      doc
        .roundedRect(rightBoxX, cursorY, balanceBoxWidth, 72, 6)
        .fillAndStroke(COLORS.greenSoft, '#86EFAC');
      doc
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .fillColor(COLORS.green)
        .text('CLOSING BALANCE', rightBoxX + 16, cursorY + 16);
      doc
        .font('Helvetica-Bold')
        .fontSize(16)
        .fillColor(COLORS.green)
        .text(formatBdt(summary.closing_balance), rightBoxX + 16, cursorY + 34, {
          width: balanceBoxWidth - 32,
        });

      cursorY += 94;

      // Section 4: Verification Audit Details
      doc
        .font('Helvetica-Bold')
        .fontSize(10.5)
        .fillColor(COLORS.navy)
        .text('VERIFICATION AUDIT DETAILS', contentX, cursorY);

      cursorY += 16;
      doc
        .roundedRect(contentX, cursorY, contentWidth, 94, 6)
        .fillAndStroke(COLORS.white, COLORS.border);

      drawKeyValueRow(
        doc,
        contentX + 16,
        cursorY + 14,
        halfWidth,
        'Verification Reference',
        summary.verification_reference,
        { valueColor: COLORS.navy }
      );
      drawKeyValueRow(
        doc,
        contentX + 24 + halfWidth,
        cursorY + 14,
        halfWidth,
        'Current Verification Number',
        `#${summary.current_verification_number} (Total: ${summary.verification_count})`,
        { valueColor: COLORS.green }
      );

      drawKeyValueRow(
        doc,
        contentX + 16,
        cursorY + 54,
        contentWidth - 32,
        'Verified Timestamp',
        formatReadableDateTime(summary.last_verified_at),
        { bold: false }
      );

      // Footer Disclaimer
      const footerY = doc.page.height - 96;
      doc
        .moveTo(contentX, footerY)
        .lineTo(contentX + contentWidth, footerY)
        .strokeColor(COLORS.border)
        .lineWidth(1)
        .stroke();

      doc
        .font('Helvetica-Bold')
        .fontSize(8)
        .fillColor(COLORS.navy)
        .text('NOTICE — VERIFIED STATEMENT SUMMARY', contentX, footerY + 10);

      doc
        .font('Helvetica')
        .fontSize(7.8)
        .fillColor(COLORS.slateMuted)
        .text(
          'This Verified Statement Summary reflects only the stored statement summary record verified through Premier Bank QR Studio. It is generated for verification reference and is not represented as an official bank-issued, certified, or bank-authorized account statement.',
          contentX,
          footerY + 23,
          { width: contentWidth, lineGap: 2 }
        );

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
