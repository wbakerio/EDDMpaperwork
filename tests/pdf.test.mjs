import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import * as PDFLib from 'pdf-lib';
import { bundlesFor, analyzePdf, generatePdf, inspectPage, cutStackPairs } from '../core.js';
const sampleOptions = { skip: !existsSync('Sample/605859 all_bmeu_forms.pdf') || !existsSync('Sample/small form.pdf') ? 'Optional local sample PDFs are not installed.' : false };

test('bundle counts conserve pieces and only merge qualifying remainders', () => {
  assert.deepEqual(bundlesFor(544), [100,100,100,100,100,44]);
  assert.deepEqual(bundlesFor(501,100,1), [100,100,100,100,101]);
  assert.deepEqual(bundlesFor(501), [100,100,100,100,100,1]);
  assert.deepEqual(bundlesFor(500,100,10), [100,100,100,100,100]);
  assert.deepEqual(bundlesFor(1,100,10), [1]);
  assert.deepEqual(bundlesFor(251,50,1), [50,50,50,50,51]);
  assert.throws(() => bundlesFor(501,0,1));
  assert.throws(() => bundlesFor(501,100,-1));
  assert.throws(() => bundlesFor(501.5));
  for (let q = 1; q < 1000; q++) for(const size of [1,50,100]) for (const fudge of [0,1,10,150]) {
    const list = bundlesFor(q,size,fudge);
    assert.equal(list.reduce((n,v)=>n+v,0),q);
    assert.ok(list.every((v,i) => v > 0 && (i === list.length-1 ? v <= size+fudge : v === size)));
  }
});

const item = (str,x,y) => ({str,transform:[1,0,0,1,x,y]});
test('both columns of a documentation sheet are recognized regardless of content order', () => {
  const page = inspectPage([item('DOCUMENTATION FOR PS FORM 3602',10,750),item('Route Number',10,700),item('# of Mailpieces',100,700),item('00501',10,650),item('C001',100,650),item('1,234',200,650),item('83226',300,650),item('PBOX',400,650),item('27',500,650)].reverse(), 5);
  assert.deepEqual(page.routes.map(r=>[r.zip,r.route,r.quantity]), [['00501','C001',1234],['83226','PBOX',27]]);
});

test('sample PDF matches all routes and produces correct printable slips', sampleOptions, async () => {
  const bytes = new Uint8Array(await readFile('Sample/605859 all_bmeu_forms.pdf'));
  const result = await analyzePdf(bytes,pdfjs);
  assert.equal(result.routes.length,25);
  assert.equal(result.routes.reduce((n,r)=>n+r.quantity,0),6196);
  assert.deepEqual(result.listPages,[3]);
  const output = await generatePdf(bytes,result.routes,{date:'2026-11-25',size:100,fudge:0},PDFLib);
  await mkdir('output/pdf',{recursive:true});
  await writeFile('output/pdf/sample-facing-slips.pdf',output);
  const doc = await pdfjs.getDocument({data:output.slice(),useSystemFonts:true}).promise;
  const expected = result.routes.flatMap(r=>bundlesFor(r.quantity).map((quantity,i,a)=>({r,quantity,number:i+1,total:a.length})));
  assert.equal(doc.numPages,expected.length+1);
  assert.match((await (await doc.getPage(1)).getTextContent()).items.map(i=>i.str).join(' '), /DOCUMENTATION FOR PS FORM 3602/);
  for(let i=0;i<expected.length;i++) {
    const items = (await (await doc.getPage(i+2)).getTextContent()).items;
    const text = items.map(i=>i.str).join('|');
    const {r,quantity,number,total} = expected[i];
    const routeTotal = items.find(t => t.str === String(r.quantity) && t.transform[4] > 450 && t.transform[5] > 760 && t.transform[5] < 780);
    assert.ok(routeTotal, `Page ${i+2} must show route total ${r.quantity} in the top right`);
    assert.equal(routeTotal.height,12);
    for(const value of [r.zip,r.route,r.delivery,'11/25/2026',String(quantity),`${number} of ${total}`,`Page ${i+2} of ${doc.numPages}`]) assert.ok(text.split('|').includes(value),`Page ${i+2} missing ${value}`);
  }
  console.log(`Verified ${doc.numPages} output pages and all ${expected.length} bundle quantities.`);
  await doc.loadingTask.destroy();
  const fudged = await generatePdf(bytes,result.routes,{date:'2026-11-25',size:100,fudge:1},PDFLib);
  await writeFile('output/pdf/sample-facing-slips-fudge-1.pdf',fudged);
  const fudgedDoc = await pdfjs.getDocument({data:fudged.slice(),useSystemFonts:true}).promise;
  assert.equal(fudgedDoc.numPages,expected.length);
  const last = (await (await fudgedDoc.getPage(fudgedDoc.numPages)).getTextContent()).items.map(i=>i.str);
  assert.ok(last.includes('101')); assert.ok(last.includes('1 of 1'));
  await fudgedDoc.loadingTask.destroy();
});

test('multiple route list sheets are scanned; missing and duplicate routes stop output', sampleOptions, async () => {
  const bytes = await readFile('Sample/605859 all_bmeu_forms.pdf');
  const original = await PDFLib.PDFDocument.load(bytes);
  const multi = await PDFLib.PDFDocument.create();
  const page = multi.addPage();
  for(const [text,y] of [['DOCUMENTATION FOR PS FORM 3602',750],['Route Number   # of Mailpieces',720],['00501 C001 77',690]]) page.drawText(text,{x:36,y,size:12});
  for(const p of await multi.copyPages(original,original.getPageIndices())) multi.addPage(p);
  await assert.rejects(analyzePdf(await multi.save(),pdfjs),/Missing facing slips for: 00501\/C001/);
  const duplicate = await PDFLib.PDFDocument.create();
  for(const p of await duplicate.copyPages(original,[2,2,3])) duplicate.addPage(p);
  await assert.rejects(analyzePdf(await duplicate.save(),pdfjs),/Duplicate route/);
  const single = new Uint8Array(await readFile('Sample/small form.pdf'));
  await assert.rejects(analyzePdf(single,pdfjs),/No USPS route-list sheets/);
});
