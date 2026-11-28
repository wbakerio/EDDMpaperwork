export function bundlesFor(quantity, size = 100, fudge = 0) {
  if (!Number.isSafeInteger(quantity) || quantity < 1) throw new Error('Route quantities must be positive whole numbers.');
  if (!Number.isSafeInteger(size) || size < 1) throw new Error('Bundle size must be a positive whole number.');
  if (!Number.isSafeInteger(fudge) || fudge < 0) throw new Error('Fudge factor must be a nonnegative whole number.');
  const full = Math.floor(quantity / size), remainder = quantity % size;
  const count = full + (remainder && !(full && remainder <= fudge) ? 1 : 0);
  if (count > 20000) throw new Error('This setting would generate over 20,000 slips for one route. Increase the bundle size.');
  const bundles = Array(full).fill(size);
  if (remainder) {
    if (full && remainder <= fudge) bundles[full - 1] += remainder;
    else bundles.push(remainder);
  }
  return bundles;
}

export function textRows(items) {
  const rows = [];
  for (const item of items.filter(i => i.str?.trim()).sort((a, b) => b.transform[5] - a.transform[5])) {
    let row = rows.find(r => Math.abs(r.y - item.transform[5]) < 2);
    if (!row) rows.push(row = { y: item.transform[5], items: [] });
    row.items.push(item);
  }
  return rows.map(r => ({ ...r, text: r.items.sort((a,b) => a.transform[4] - b.transform[4]).map(i => i.str.trim()).join(' ') }));
}

export function inspectPage(items, pageIndex) {
  const rows = textRows(items), text = rows.map(r => r.text).join('\n');
  if (/DOCUMENTATION FOR PS FORM 3602/i.test(text)) {
    if (!/Route Number/i.test(text) || !/# of Mailpieces/i.test(text)) throw new Error(`Route list on page ${pageIndex + 1} has unrecognized columns.`);
    const routes = [];
    for (const row of rows) {
      const matches = [...row.text.matchAll(/\b(\d{5})\s+([A-Z]\d{3}|PBOX)\s+([\d,]+)\b/gi)];
      for (const m of matches) routes.push({ zip: m[1], route: m[2].toUpperCase(), quantity: Number(m[3].replaceAll(',', '')), listPage: pageIndex + 1 });
      if (/^\d{5}\b/.test(row.text) && !matches.length) throw new Error(`Cannot read a route row on page ${pageIndex + 1}: ${row.text}`);
    }
    if (!routes.length) throw new Error(`No route quantities found on documentation page ${pageIndex + 1}.`);
    return { kind: 'list', routes };
  }
  if (/FACING SLIP/i.test(text) && /Route Number/i.test(text)) {
    const find = re => items.find(i => re.test(i.str.trim()));
    const below = (label, pattern) => items.filter(i => i.transform[5] < label.transform[5] && i.transform[5] > label.transform[5] - 65 && Math.abs(i.transform[4] - label.transform[4]) < 25 && pattern.test(i.str.trim())).sort((a,b) => b.transform[5] - a.transform[5])[0]?.str.trim();
    const zipLabel = find(/^5-Digit ZIP Code/), routeLabel = find(/^Route Number/), deliveryLabel = find(/^Delivery Type:/);
    const date = find(/^Date:$/), pieces = find(/^Total # of Mailpieces per Bundle:/), bundles = find(/^Total # of Bundles/), address = find(/^Do Not Deliver Address/);
    if (![zipLabel, routeLabel, deliveryLabel, date, pieces, bundles, address].every(Boolean)) throw new Error(`Facing slip page ${pageIndex + 1} uses an unsupported layout.`);
    const zip = below(zipLabel, /^\d{5}$/), route = below(routeLabel, /^(?:[A-Z]\d{3}|PBOX)$/i), delivery = below(deliveryLabel, /\S/);
    if (!zip || !route || !delivery) throw new Error(`Cannot identify ZIP, route, or delivery type on facing slip page ${pageIndex + 1}.`);
    return { kind: 'slip', zip, route: route.toUpperCase(), delivery, pageIndex,
      anchors: { date, pieces, bundles, address, title: find(/^FACING SLIP$/), saturation: find(/^Saturation Mail Description/), footer: find(/^Page \d+ of \d+$/) },
      textItems: items.filter(i => i.str?.trim()) };
  }
  return { kind: 'other' };
}

export async function analyzePdf(bytes, pdfjs, progress = () => {}) {
  const loadingTask = pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, useSystemFonts: true });
  const doc = await loadingTask.promise;
  const routes = new Map(), slips = new Map(), listPages = [];
  try {
    for (let i = 0; i < doc.numPages; i++) {
      progress(`Reading page ${i + 1} of ${doc.numPages}…`);
      const page = await doc.getPage(i + 1);
      const result = inspectPage((await page.getTextContent()).items, i);
      if (result.kind === 'list') {
        listPages.push(i + 1);
        for (const r of result.routes) {
          const key = `${r.zip}/${r.route}`;
          if (routes.has(key)) throw new Error(`Duplicate route ${key} in the route lists. Use paperwork for a single mailing with one quantity per route.`);
          if (!Number.isSafeInteger(r.quantity) || r.quantity < 1) throw new Error(`Invalid quantity for ${key}.`);
          routes.set(key, r);
        }
      } else if (result.kind === 'slip') {
        const key = `${result.zip}/${result.route}`;
        if (slips.has(key)) throw new Error(`Multiple facing slips for ${key}. Remove duplicate or conflicting slips before continuing.`);
        slips.set(key, result);
      }
    }
    if (!routes.size) throw new Error('No USPS route-list sheets found. Include the Documentation for PS Form 3602 pages. Scanned image-only PDFs are not supported.');
    const missing = [...routes.keys()].filter(k => !slips.has(k)), extra = [...slips.keys()].filter(k => !routes.has(k));
    if (missing.length) throw new Error(`Missing facing slips for: ${missing.join(', ')}.`);
    if (extra.length) throw new Error(`Facing slips have no route-list quantity: ${extra.join(', ')}.`);
    return { routes: [...routes].map(([k,r]) => ({ ...r, ...slips.get(k) })), listPages, sourcePages: doc.numPages };
  } finally { await loadingTask.destroy(); }
}

export function planRoutes(routes, size, fudge) {
  const planned = routes.map(r => ({ ...r, bundles: bundlesFor(r.quantity, size, fudge) }));
  if (planned.reduce((n,r) => n + r.bundles.length, 0) > 20000) throw new Error('This mailing exceeds 20,000 output pages. Split it into smaller mailings.');
  return planned;
}

// Printed sheets are kept in PDF order. Cut the stack horizontally, then put
// the top-position stack on the bottom-position stack to restore slip order.
export function cutStackPairs(count) {
  if (!Number.isSafeInteger(count) || count < 1) throw new Error('A cut stack needs at least one slip.');
  const sheets = Math.ceil(count / 2);
  return Array.from({ length: sheets }, (_, i) => [i, i + sheets < count ? i + sheets : null]);
}

function compactBands(route, page) {
  const { address, saturation, footer } = route.anchors;
  if (!saturation || !footer) throw new Error(`Small Forms cannot locate the mailer details on ${route.zip}/${route.route}.`);
  const height = page.getHeight(), width = page.getWidth();
  const addressY = address.transform[5];
  // Keep the address heading and two 21-point address rows, as in the sample.
  const upperBottom = addressY - 51;
  const lowerTop = saturation.transform[5] + 15;
  const lowerBottom = footer.transform[5] - 9;
  if (upperBottom < lowerTop || lowerBottom < 0) throw new Error(`Small Forms cannot compact the layout for ${route.zip}/${route.route}.`);
  // Never discard filled-out addresses or notes when removing unused lines.
  const removedText = route.textItems.some(i => i.transform[5] < upperBottom && i.transform[5] > lowerTop);
  if (removedText) throw new Error(`Small Forms would remove address text on ${route.zip}/${route.route}. Use full-size forms for this mailing.`);
  return [
    { left: 0, right: width, top: height - 14, bottom: upperBottom },
    { left: 0, right: width, top: lowerTop, bottom: lowerBottom },
  ];
}

export async function generatePdf(bytes, routes, settings, PDFLib, progress = () => {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(settings.date)) throw new Error('Choose a mailing date.');
  const [year, month, day] = settings.date.split('-');
  const date = `${month}/${day}/${year}`;
  const plan = planRoutes(routes, settings.size, settings.fudge);
  const total = plan.reduce((n,r) => n + r.bundles.length, 0);
  const source = await PDFLib.PDFDocument.load(bytes), output = await PDFLib.PDFDocument.create();
  const listIndices = [...new Set(routes.map(r => r.listPage - 1))].sort((a,b) => a-b);
  for (const page of await output.copyPages(source, listIndices)) output.addPage(page);
  const faces = await PDFLib.PDFDocument.create();
  const font = await faces.embedFont(PDFLib.StandardFonts.HelveticaBold);
  const totalFont = await faces.embedFont(PDFLib.StandardFonts.Helvetica);
  const smallBands = [];
  let index = 0;
  for (const route of plan) {
    const sourcePage = source.getPage(route.pageIndex);
    if (sourcePage.getRotation().angle !== 0) throw new Error(`Rotated facing slip for ${route.zip}/${route.route} is not supported.`);
    const embedded = await faces.embedPage(sourcePage);
    const bands = settings.smallForms ? compactBands(route, sourcePage) : null;
    const a = route.anchors;
    const bottom = a.address.transform[5] + 20;
    const top = Math.min(a.date.transform[5], a.pieces.transform[5], a.bundles.transform[5]) - 5;
    if (top - bottom < 30) throw new Error('Facing slip fields have an unsupported layout.');
    for (let j = 0; j < route.bundles.length; j++) {
      const page = faces.addPage([embedded.width, embedded.height]);
      if (bands) smallBands.push(bands);
      page.drawPage(embedded);
      // A quiet route total beside the title, matching the supplied example.
      // Draw before compaction so it follows the slip into either imposed slot.
      const routeTotal = String(route.quantity);
      const totalY = a.title?.transform[5] ?? embedded.height - 75;
      const totalSize = 12;
      const totalRight = embedded.width - 54;
      page.drawText(routeTotal, {
        x: totalRight - totalFont.widthOfTextAtSize(routeTotal, totalSize),
        y: totalY, size: totalSize, font: totalFont,
      });
      const fields = [
        [a.date.transform[4], a.pieces.transform[4] - 3, date],
        [a.pieces.transform[4], a.bundles.transform[4] - 3, String(route.bundles[j])],
        [a.bundles.transform[4], embedded.width - a.date.transform[4], `${j + 1} of ${route.bundles.length}`],
      ];
      for (const [x, end, value] of fields) {
        page.drawRectangle({ x, y: bottom, width: end - x, height: top - bottom, color: PDFLib.rgb(1,1,1) });
        const size = Math.min(21, (end - x - 10) / font.widthOfTextAtSize(value, 1));
        page.drawText(value, { x: x + 3, y: bottom + (top - bottom) / 2 - size / 3, size, font });
      }
      index++;
      if (a.footer) {
        const y = a.footer.transform[5];
        page.drawRectangle({ x: embedded.width / 2, y: y - 3, width: embedded.width / 2 - 25, height: 15, color: PDFLib.rgb(1,1,1) });
        const label = settings.smallForms ? `Slip ${index} of ${total}` : `Page ${listIndices.length + index} of ${listIndices.length + total}`;
        page.drawText(label, { x: embedded.width - 36 - font.widthOfTextAtSize(label, 7), y, size: 7, font });
      }
    }
    progress(`Preparing ${index} of ${total} facing slips…`);
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  // Serialize before re-embedding to preserve all nested source page resources.
  const filled = await PDFLib.PDFDocument.load(await faces.save());
  if (settings.smallForms) {
    const compact = await PDFLib.PDFDocument.create();
    for (let i = 0; i < total; i++) {
      const page = compact.addPage([612, 396]); // 8.5 x 5.5 inches
      const bands = smallBands[i];
      const parts = await compact.embedPages([filled.getPage(i), filled.getPage(i)], bands);
      const scale = Math.min(612 / parts[0].width, 380 / parts.reduce((n,p) => n+p.height,0));
      let y = 396 - (396 - parts.reduce((n,p) => n+p.height,0)*scale)/2;
      for (const part of parts) {
        y -= part.height*scale;
        page.drawPage(part, { x: (612-part.width*scale)/2, y, xScale: scale, yScale: scale });
      }
      if (i % 50 === 0) { progress(`Making small form ${i+1} of ${total}…`); await new Promise(resolve => setTimeout(resolve,0)); }
    }
    const compactBytes = await compact.save();
    const smallPages = await output.embedPdf(compactBytes, compact.getPageIndices());
    for (const [top, bottom] of cutStackPairs(total)) {
      const sheet = output.addPage([612,792]); // US letter, two landscape half sheets
      sheet.drawPage(smallPages[top], { x:0, y:396 });
      if (bottom !== null) sheet.drawPage(smallPages[bottom], { x:0, y:0 });
      // Only edge ticks, so the blank position remains blank after trimming.
      for (const x of [8,598]) sheet.drawLine({ start:{x,y:396}, end:{x:x+6,y:396}, thickness:0.4, color:PDFLib.rgb(.65,.65,.65) });
    }
  } else {
    for (const page of await output.copyPages(filled, filled.getPageIndices())) output.addPage(page);
  }
  output.setTitle('EDDM bundle facing slips');
  output.setSubject(`Mailing date ${date}; ${total} bundles; ${listIndices.length} documentation pages${settings.smallForms ? '; two-up cut stacks, print single-sided at actual size' : ''}`);
  return output.save();
}
