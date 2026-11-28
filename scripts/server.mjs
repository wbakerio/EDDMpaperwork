import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { networkInterfaces } from 'node:os';
const root = resolve('dist');
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.pdf': 'application/pdf' };
createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = pathname === '/example.pdf' ? resolve('Sample/605859 all_bmeu_forms.pdf') : resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (pathname !== '/example.pdf' && !file.startsWith(root + sep)) { res.writeHead(403).end(); return; }
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' }).end(data);
  } catch { res.writeHead(404).end('Not found'); }
}).listen(4187, '0.0.0.0', () => {
  console.log('EDDM app on this computer: http://127.0.0.1:4187');
  for (const addresses of Object.values(networkInterfaces())) {
    for (const address of addresses || []) {
      if (address.family === 'IPv4' && !address.internal && !address.address.startsWith('169.254.')) {
        console.log(`Local network: http://${address.address}:4187`);
      }
    }
  }
  console.log('Keep this server running while other computers use the app.');
}).on('error', error => {
  console.error(error.code === 'EADDRINUSE'
    ? 'Port 4187 is already in use. Close the existing EDDM server before starting another.'
    : error.message);
  process.exitCode = 1;
});
