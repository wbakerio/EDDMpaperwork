import * as pdfjs from './vendor/pdf.mjs';
import { analyzePdf, planRoutes, generatePdf } from './core.js';
pdfjs.GlobalWorkerOptions.workerSrc = './vendor/pdf.worker.mjs';
const $ = id => document.getElementById(id);
// The reference mailing is local-only and is not published with the app.
if (location.hostname.endsWith('github.io')) $('sample').hidden = true;
let source = null, analysis = null, filename = '', url = null, busy = false;
const today = new Date();
$('date').value = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
const format = n => n.toLocaleString();
function status(text, error = false) { $('status').textContent = text; $('status').classList.toggle('error',error); }
function clearDownload() { if (url) URL.revokeObjectURL(url); url = null; $('download-area').hidden = true; }
function setBusy(value) { busy = value; for (const id of ['drop','sample','file','date','size','fudge','small-forms']) $(id).disabled = value; $('generate').disabled = value || !analysis; }
function settings() {
  if (!$('settings').checkValidity()) throw new Error('Choose a valid date, a positive whole-number bundle size, and a nonnegative whole-number fudge factor.');
  return { date: $('date').value, size: Number($('size').value), fudge: Number($('fudge').value), smallForms: $('small-forms').getAttribute('aria-pressed') === 'true' };
}
function outputSummary(s, slips) {
  const docs = analysis.listPages.length, sheets = s.smallForms ? Math.ceil(slips/2) : slips;
  return `${docs + sheets} PDF pages · ${docs} documentation ${docs === 1 ? 'page' : 'pages'} + ${sheets} ${s.smallForms ? 'two-up sheets' : 'facing slips'}`;
}
function refresh() {
  clearDownload();
  if (!analysis) return;
  try {
    const s = settings(), plan = planRoutes(analysis.routes, s.size, s.fudge);
    $('routes-total').textContent = format(plan.length);
    $('pieces-total').textContent = format(plan.reduce((n,r) => n + r.quantity,0));
    const slips = plan.reduce((n,r) => n + r.bundles.length,0);
    $('bundles-total').textContent = format(slips);
    $('output-title').textContent = outputSummary(s, slips);
    $('output-description').textContent = s.smallForms ? 'Documentation first, then 8.5 × 11-inch sheets with two 8.5 × 5.5-inch slips in cut-stack order. Each slip keeps two address rows and the mailer details.' : 'All PS Form 3602 documentation sheets are included at the front, followed by one full-size facing slip per bundle.';
    $('print-help').hidden = !s.smallForms;
    $('source-info').textContent = `Matched all ${plan.length} routes · Route-list ${analysis.listPages.length === 1 ? 'page' : 'pages'} ${analysis.listPages.join(', ')} · ${analysis.sourcePages} source pages`;
    $('routes').replaceChildren(...plan.map(r => {
      const tr = document.createElement('tr');
      const counts = new Map();
      for (const qty of r.bundles) counts.set(qty, (counts.get(qty) || 0) + 1);
      const breakdown = [...counts].map(([qty,count]) => `${count} × ${format(qty)}`).join(' + ');
      for (const [i,text] of [`${r.zip} / ${r.route}`,r.delivery,format(r.quantity),breakdown,format(r.bundles.length)].entries()) {
        const td = document.createElement('td'); td.textContent = text;
        if (i === 2 || i === 4) td.className = 'numeric';
        if (i === 3 && r.bundles.some(q => q > s.size)) td.className = 'overage';
        tr.append(td);
      }
      return tr;
    }));
    $('generate').disabled = busy;
    status('All routes matched. Review the bundle breakdown, then generate your PDF.');
  } catch (e) { $('generate').disabled = true; status(e.message,true); }
}
async function load(file) {
  if (busy) return;
  source = analysis = null; clearDownload(); setBusy(true);
  $('results').hidden = true; $('empty').hidden = false; $('ready').textContent = 'Reading PDF'; $('ready').classList.remove('ready');
  $('file-title').textContent = file.name; $('file-detail').textContent = `${(file.size / 1024 / 1024).toFixed(1)} MB`;
  try {
    if (!/\.pdf$/i.test(file.name)) throw new Error('Choose a PDF file.');
    source = new Uint8Array(await file.arrayBuffer());
    analysis = await analyzePdf(source, pdfjs, status); filename = file.name.replace(/\.pdf$/i,'');
    $('results').hidden = false; $('empty').hidden = true; $('ready').textContent = 'All routes matched'; $('ready').classList.add('ready');
  } catch(e) { source = analysis = null; $('ready').textContent = 'Needs attention'; status(e.message || 'Could not read this PDF.',true); }
  finally { setBusy(false); if (analysis) refresh(); }
}
$('drop').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', () => { if ($('file').files[0]) load($('file').files[0]); $('file').value = ''; });
document.addEventListener('dragover', e => e.preventDefault());
document.addEventListener('drop', e => e.preventDefault());
$('drop').addEventListener('dragover', e => { e.preventDefault(); if (!busy) $('drop').classList.add('drag'); });
$('drop').addEventListener('dragleave', () => $('drop').classList.remove('drag'));
$('drop').addEventListener('drop', e => { e.preventDefault(); $('drop').classList.remove('drag'); if(busy)return; if(e.dataTransfer.files.length !== 1) { status('Drop one complete mailing PDF at a time.',true); return; } load(e.dataTransfer.files[0]); });
$('sample').addEventListener('click', async () => {
  if(busy)return;
  setBusy(true);
  try { const res = await fetch('./example.pdf'); if (!res.ok) throw new Error('Sample is unavailable. Choose the sample PDF from the Sample folder.'); const blob = await res.blob(); setBusy(false); await load(new File([blob], '605859 all_bmeu_forms.pdf', { type:'application/pdf' })); }
  catch(e) { setBusy(false); status(e.message,true); }
});
$('settings').addEventListener('input', refresh);
$('small-forms').addEventListener('click', () => {
  const enabled = $('small-forms').getAttribute('aria-pressed') !== 'true';
  $('small-forms').setAttribute('aria-pressed', String(enabled));
  $('small-help').textContent = enabled ? 'On: 5.5 × 8.5-inch slips, two per 8.5 × 11-inch sheet in cut-stack order. Documentation sheets stay full-size.' : 'Off: original full-size facing slips. Documentation sheets always come first at their original size.';
  refresh();
});
$('settings').addEventListener('submit', async e => {
  e.preventDefault(); if (!analysis || busy) return;
  try {
    const s = settings(); clearDownload(); setBusy(true); $('generate').textContent = 'Preparing PDF…';
    const bytes = await generatePdf(source, analysis.routes, s, globalThis.PDFLib, status);
    url = URL.createObjectURL(new Blob([bytes], { type:'application/pdf' }));
    $('download').href = $('preview').href = url;
    $('download').download = `${filename}-${s.smallForms ? 'small-forms-cut-stack' : 'facing-slips'}-${s.date}.pdf`;
    const slips = planRoutes(analysis.routes,s.size,s.fudge).reduce((n,r) => n+r.bundles.length,0);
    $('download-info').textContent = `${outputSummary(s, slips)} · ${s.date}`;
    $('download-area').hidden = false; status('PDF generated. Download or open it below.'); $('download').focus();
  } catch(e) { status(e.message || 'Could not generate the PDF.',true); }
  finally { setBusy(false); $('generate').textContent = 'Generate facing slips'; }
});
