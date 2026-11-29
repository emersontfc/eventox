import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import QRCode from 'qrcode';
import { pdfText } from './guestbook-pdf';

export interface TableCardInput {
  id: number;
  name: string;
  capacity: number;
}

export interface TableCardsPdfOptions {
  eventTitle: string;
  hostName: string;
  venue: string;
  slug: string;
  origin: string;
  tables: TableCardInput[];
}

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
const CARD_MARGIN_X = 36;
const CARD_HEIGHT = 368;

const ivory = rgb(0.985, 0.972, 0.945);
const ink = rgb(0.11, 0.14, 0.18);
const gold = rgb(0.71, 0.54, 0.22);
const muted = rgb(0.42, 0.39, 0.35);
const lineLight = rgb(0.86, 0.82, 0.75);

/**
 * Generates an A4 printable PDF containing 2 luxury table tent/frame cards per page,
 * each with the table name and two QR codes (Portal/Menu and Live Quiz/Polls).
 */
export async function makeTableCardsPdf(options: TableCardsPdfOptions): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Cartões de Mesa · ${options.eventTitle}`);
  doc.setAuthor('EventoX');

  const serif = await doc.embedFont(StandardFonts.TimesRomanBold);
  const serifRegular = await doc.embedFont(StandardFonts.TimesRoman);
  const sans = await doc.embedFont(StandardFonts.Helvetica);
  const sansBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const cleanOrigin = options.origin.replace(/\/+$/, '');
  const cleanSlug = encodeURIComponent(options.slug);

  for (let i = 0; i < options.tables.length; i += 2) {
    const page = doc.addPage([A4_WIDTH, A4_HEIGHT]);
    const pair = options.tables.slice(i, i + 2);

    // Subtle cut line in the middle of the A4 sheet
    const midY = A4_HEIGHT / 2;
    page.drawLine({
      start: { x: 20, y: midY },
      end: { x: A4_WIDTH - 20, y: midY },
      thickness: 0.7,
      color: lineLight,
      dashArray: [5, 5],
    });

    for (let slot = 0; slot < pair.length; slot++) {
      const table = pair[slot];
      const cardY = slot === 0 ? midY + 26 : 26;
      const cardW = A4_WIDTH - CARD_MARGIN_X * 2;

      // Card background & luxury double gold border
      page.drawRectangle({
        x: CARD_MARGIN_X,
        y: cardY,
        width: cardW,
        height: CARD_HEIGHT,
        color: ivory,
        borderColor: gold,
        borderWidth: 1.8,
      });
      page.drawRectangle({
        x: CARD_MARGIN_X + 7,
        y: cardY + 7,
        width: cardW - 14,
        height: CARD_HEIGHT - 14,
        borderColor: gold,
        borderWidth: 0.6,
      });

      const centerX = A4_WIDTH / 2;

      // Event header
      const headerText = pdfText(`${options.eventTitle.toUpperCase()}  ·  ${options.hostName}`, sansBold);
      const headerWidth = sansBold.widthOfTextAtSize(headerText, 8.5);
      page.drawText(headerText, {
        x: centerX - headerWidth / 2,
        y: cardY + CARD_HEIGHT - 32,
        size: 8.5,
        font: sansBold,
        color: gold,
      });

      // Venue subtitle
      const venueText = pdfText(options.venue, serifRegular);
      const venueWidth = serifRegular.widthOfTextAtSize(venueText, 10);
      page.drawText(venueText, {
        x: centerX - venueWidth / 2,
        y: cardY + CARD_HEIGHT - 47,
        size: 10,
        font: serifRegular,
        color: muted,
      });

      // Overline "MESA"
      const isHonra = table.name.toLowerCase().includes('honra');
      const overline = pdfText(isHonra ? 'MESA ESPECIAL' : 'MESA RESERVADA', sansBold);
      const overlineW = sansBold.widthOfTextAtSize(overline, 8);
      page.drawText(overline, {
        x: centerX - overlineW / 2,
        y: cardY + CARD_HEIGHT - 74,
        size: 8,
        font: sansBold,
        color: muted,
      });

      // Table Name (auto-fit size so long names never overflow)
      const tableLabel = pdfText(table.name, serif);
      let nameSize = 26;
      while (nameSize > 15 && serif.widthOfTextAtSize(tableLabel, nameSize) > cardW - 60) {
        nameSize -= 1;
      }
      const nameW = serif.widthOfTextAtSize(tableLabel, nameSize);
      page.drawText(tableLabel, {
        x: centerX - nameW / 2,
        y: cardY + CARD_HEIGHT - 104,
        size: nameSize,
        font: serif,
        color: ink,
      });

      // Divider line
      page.drawLine({
        start: { x: centerX - 90, y: cardY + CARD_HEIGHT - 118 },
        end: { x: centerX + 90, y: cardY + CARD_HEIGHT - 118 },
        thickness: 0.8,
        color: gold,
      });

      // Generate 2 QR codes: Portal/Menu and Quiz/Polls
      const portalUrl = `${cleanOrigin}/${cleanSlug}?tab=menu&mesa=${table.id}`;
      const joinUrl = `${cleanOrigin}/${cleanSlug}/join?mesa=${table.id}`;

      const [portalBuf, joinBuf] = await Promise.all([
        QRCode.toBuffer(portalUrl, { type: 'png', width: 280, margin: 1, color: { dark: '#1c222b', light: '#ffffff' } }),
        QRCode.toBuffer(joinUrl, { type: 'png', width: 280, margin: 1, color: { dark: '#1c222b', light: '#ffffff' } }),
      ]);

      const portalImg = await doc.embedPng(portalBuf);
      const joinImg = await doc.embedPng(joinBuf);

      const qrSize = 112;
      const boxW = 195;
      const boxH = 172;
      const boxY = cardY + 52;
      const leftBoxX = centerX - boxW - 14;
      const rightBoxX = centerX + 14;

      const qrBlocks = [
        {
          x: leftBoxX,
          img: portalImg,
          title: 'PORTAL & CARDÁPIO',
          subtitle: 'Menu, Programa e Fotos',
        },
        {
          x: rightBoxX,
          img: joinImg,
          title: 'QUIZ & VOTAÇÕES',
          subtitle: 'Participar ao vivo',
        },
      ];

      for (const block of qrBlocks) {
        page.drawRectangle({
          x: block.x,
          y: boxY,
          width: boxW,
          height: boxH,
          color: rgb(1, 1, 1),
          borderColor: lineLight,
          borderWidth: 0.9,
        });

        const qrX = block.x + (boxW - qrSize) / 2;
        const qrY = boxY + 42;
        page.drawImage(block.img, { x: qrX, y: qrY, width: qrSize, height: qrSize });

        const titleTxt = pdfText(block.title, sansBold);
        const titleW = sansBold.widthOfTextAtSize(titleTxt, 8.5);
        page.drawText(titleTxt, {
          x: block.x + (boxW - titleW) / 2,
          y: boxY + 25,
          size: 8.5,
          font: sansBold,
          color: ink,
        });

        const subTxt = pdfText(block.subtitle, sans);
        const subW = sans.widthOfTextAtSize(subTxt, 7.5);
        page.drawText(subTxt, {
          x: block.x + (boxW - subW) / 2,
          y: boxY + 12,
          size: 7.5,
          font: sans,
          color: muted,
        });
      }

      // Footer hint
      const footerTxt = pdfText(`Aponta a câmara do telemóvel para o QR Code  ·  Capacidade: ${table.capacity} lugares`, sans);
      const footerW = sans.widthOfTextAtSize(footerTxt, 8);
      page.drawText(footerTxt, {
        x: centerX - footerW / 2,
        y: cardY + 24,
        size: 8,
        font: sans,
        color: muted,
      });
    }
  }

  return doc.save();
}
