import { mkdir, copyFile } from 'node:fs/promises';
await mkdir('dist/vendor', { recursive: true });
for (const name of ['index.html', 'styles.css', 'app.js', 'core.js']) await copyFile(name, `dist/${name}`);
for (const name of ['pdf.mjs', 'pdf.worker.mjs']) await copyFile(`node_modules/pdfjs-dist/build/${name}`, `dist/vendor/${name}`);
await copyFile('node_modules/pdf-lib/dist/pdf-lib.min.js', 'dist/vendor/pdf-lib.min.js');
console.log('Built local app in dist/');
