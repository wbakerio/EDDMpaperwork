import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import * as PDFLib from 'pdf-lib';
import { analyzePdf, generatePdf, cutStackPairs, planRoutes } from '../core.js';
const sampleOptions = { skip: !existsSync('Sample/605859 all_bmeu_forms.pdf') ? 'Optional local sample PDFs are not installed.' : false };

const read = data => pdfjs.getDocument({data:data.slice(),useSystemFonts:true}).promise;
const pageText = async (doc,n) => (await (await doc.getPage(n)).getTextContent()).items.map(i=>i.str).join('|');

test('cut stacks reconstruct slip order for even, odd, and single-slip jobs', () => {
  assert.deepEqual(cutStackPairs(6), [[0,3],[1,4],[2,5]]);
  assert.deepEqual(cutStackPairs(5), [[0,3],[1,4],[2,null]]);
  assert.deepEqual(cutStackPairs(1), [[0,null]]);
  for(let n=1;n<100;n++) {
    const pairs = cutStackPairs(n);
    const stacked = [...pairs.map(p=>p[0]),...pairs.map(p=>p[1])].filter(i=>i !== null);
    assert.deepEqual(stacked,Array.from({length:n},(_,i)=>i));
  }
});

test('small forms: letter sheets, documentation first, and correct two-up cut stack positions', sampleOptions, async () => {
  await mkdir('output/pdf', { recursive: true });
  const bytes = new Uint8Array(await readFile('Sample/605859 all_bmeu_forms.pdf'));
  const analysis = await analyzePdf(bytes,pdfjs);
  for (const fudge of [0,1]) {
    const count = fudge ? 75 : 76;
    const output = await generatePdf(bytes,analysis.routes,{date:'2026-11-25',size:100,fudge,smallForms:true},PDFLib);
    await writeFile(`output/pdf/sample-small-forms-fudge-${fudge}.pdf`,output);
    const doc = await read(output);
    assert.equal(doc.numPages,39);
    assert.match(await pageText(doc,1),/DOCUMENTATION FOR PS FORM 3602/);
    const pairs = cutStackPairs(count);
    const routeTotals = planRoutes(analysis.routes,100,fudge).flatMap(r => r.bundles.map(() => String(r.quantity)));
    for(let i=0;i<pairs.length;i++) {
      const page = await doc.getPage(i+2);
      assert.deepEqual(page.view,[0,0,612,792]);
      const items = (await page.getTextContent()).items;
      const [top,bottom] = pairs[i];
      for (const [slip,offset] of [[top,396],[bottom,0]]) {
        if (slip === null) continue;
        assert.ok(items.some(t => t.str === routeTotals[slip] && t.transform[4] > 450 && t.transform[5] > offset+300 && t.transform[5] < offset+365 && t.height < 13),`Sheet ${i+1} must show route total ${routeTotals[slip]} in the ${offset ? 'top' : 'bottom'} slip's top right`);
      }
      // The footer lives in the lower band of each compact form. Test its
      // actual imposed coordinates, not merely presence somewhere in the file.
      const upperLabel = items.find(t=>t.str === `Slip ${top+1} of ${count}` && t.transform[5] > 396 && t.transform[5] < 450);
      assert.ok(upperLabel,`Sheet ${i+1} top must be slip ${top+1}`);
      if(bottom !== null) assert.ok(items.find(t=>t.str === `Slip ${bottom+1} of ${count}` && t.transform[5] > 0 && t.transform[5] < 54),`Sheet ${i+1} bottom must be slip ${bottom+1}`);
      else assert.ok(!items.some(t=>/Slip \d+ of/.test(t.str) && t.transform[5] > 0 && t.transform[5] < 54),'Odd final bottom must be blank');
    }
    await doc.loadingTask.destroy();
  }
});

test('all documentation sheets are preserved in order ahead of both output formats', sampleOptions, async () => {
  const source = await PDFLib.PDFDocument.load(await readFile('Sample/605859 all_bmeu_forms.pdf'));
  const analysis = await analyzePdf(new Uint8Array(await readFile('Sample/605859 all_bmeu_forms.pdf')),pdfjs);
  const multi = await PDFLib.PDFDocument.create();
  for (const [i,routes] of [analysis.routes.slice(0,13),analysis.routes.slice(13)].entries()) {
    const page = multi.addPage([612,792]);
    page.drawText('DOCUMENTATION FOR PS FORM 3602',{x:36,y:750,size:12});
    page.drawText('Route Number   # of Mailpieces',{x:36,y:720,size:12});
    page.drawText(`Documentation sheet ${i+1}`,{x:36,y:50,size:12});
    routes.forEach((r,j)=>page.drawText(`${r.zip} ${r.route} ${r.quantity}`,{x:36,y:690-j*20,size:12}));
  }
  for(const page of await multi.copyPages(source,Array.from({length:25},(_,i)=>i+3))) multi.addPage(page);
  const bytes = await multi.save();
  const parsed = await analyzePdf(bytes,pdfjs);
  assert.deepEqual(parsed.listPages,[1,2]);
  for(const smallForms of [false,true]) {
    const output = await generatePdf(bytes,parsed.routes,{date:'2026-11-25',size:100,fudge:0,smallForms},PDFLib);
    const doc = await read(output);
    assert.equal(doc.numPages,smallForms ? 40 : 78);
    assert.match(await pageText(doc,1),/Documentation sheet 1/);
    assert.match(await pageText(doc,2),/Documentation sheet 2/);
    assert.match(await pageText(doc,3),/FACING SLIP/);
    await doc.loadingTask.destroy();
  }
});

test('small forms do not silently remove filled address rows', sampleOptions, async () => {
  const bytes = new Uint8Array(await readFile('Sample/605859 all_bmeu_forms.pdf'));
  const parsed = await analyzePdf(bytes,pdfjs);
  parsed.routes[0].textItems.push({str:'Do not deliver: 123 Example Road',transform:[1,0,0,1,40,400]});
  await assert.rejects(generatePdf(bytes,parsed.routes,{date:'2026-11-25',size:100,fudge:0,smallForms:true},PDFLib),/would remove address text/);
});
