# EDDMpaperwork

A local HTML, CSS, and JavaScript app. PDFs are read and generated entirely in the browser using bundled PDF.js and pdf-lib libraries. No PDF data is uploaded.

**Open the app:** https://wbakerio.github.io/EDDMpaperwork/

The hosted version works without a local server. Updates pushed to `main` are built, tested, and deployed automatically through GitHub Actions. Local sample paperwork is not published.

## Run

1. Install Node.js (24 or later).
2. Run `npm install` once, then `npm run build`.
3. Run `npm start` and open http://127.0.0.1:4187.

On Windows, double-click `Start EDDM.cmd` after installation. Serve the app over HTTP; opening index.html directly with a file URL does not support its JavaScript modules and PDF worker.

### Access from another computer

The server listens on all IPv4 interfaces and prints the host's local-network URLs at startup. Keep it running on the host computer, then open `http://<host-LAN-IP>:4187` on another computer on the same network. Use the physical network address, not a VPN or internal virtual-switch address. PDFs still process in each visiting browser.

If Windows Firewall blocks access, run `powershell -File scripts/enable-lan-firewall.ps1` from this folder in an administrator terminal. The rule allows inbound TCP 4187 only from local subnets, including when Windows classifies the office network as Public. To remove that rule later, run `Remove-NetFirewallRule -Name EDDM-Paperwork-LAN-4187` in an administrator PowerShell terminal. No router port forwarding is needed.

## Use

Drop one complete original USPS mailing PDF onto the upload area. Select the mailing date, pieces per bundle (default 100), and fudge factor (default 0). Review every route's breakdown, generate, then download or open the PDF. Changing a setting removes the stale download until you generate again.

The app detects all **Documentation for PS Form 3602** sheets, including both table columns, wherever they occur. All of these documentation sheets are copied unchanged to the front of the generated PDF in source order, at their original page size. It matches each ZIP and route (including PBOX) to its original facing slip. Other sheets, including the first two pages of the supplied sample, are excluded from output. Each facing slip fills the date, pieces, and sequential bundle number for that route. Full-size slip footers use output page numbering, including the documentation pages.

## Small Forms and cut stacks

Use the **Small Forms** toggle (off by default) to keep two address rows and the original mailer details, following `Sample/small form.pdf`. The compact slips occupy 8.5-by-5.5-inch half sheets and are imposed two per 8.5-by-11-inch letter sheet. The documentation sheets stay full-size at the front and are not imposed. The app stops if compaction would remove text in an address row.

Print **single-sided, at 100% / actual size**, with one PDF page per printed sheet (do not select an additional two-up option in the printer dialog). Set aside the documentation sheets. Keep the imposed sheets in PDF order, first sheet on top, and cut horizontally at 5.5 inches using the small edge ticks. Place the top-position stack on top of the bottom-position stack, without reversing either stack. Remove the final blank half sheet if present. For six slips, the imposed pairs are 1/4, 2/5, and 3/6; cutting and stacking yields 1 through 6. Compact footers identify each logical slip's sequence across the mailing.

The sample at 100 pieces per bundle with no fudge factor produces 77 full-size PDF pages, or 39 Small Forms PDF pages (one documentation sheet plus 38 two-up sheets). A fudge factor of 1 produces 75 slips, so Small Forms still has 38 two-up sheets, with the final bottom position blank.

For 544 pieces at 100 per bundle, output is five slips of 100 and one of 44. For 501 pieces and a fudge factor of 1, output is four slips of 100 and one of 101. A route smaller than one bundle still gets one slip. The factor never adds pieces; it only folds a qualifying remainder into the preceding bundle. Counts reset for each route.

Every facing slip also shows the route's total mailpiece quantity in small, regular-weight type at the top right, matching `Sample/sample total number.pdf`. This repeats the full route quantity on every bundle slip in both output formats; it is separate from the larger per-bundle piece count.

## Supported input and validation

Supports text-based USPS forms matching the supplied BMEU layout, with ZIP codes, carrier routes (one letter and three digits), and PBOX routes. Scanned PDFs require OCR before use. Duplicate list entries or facing slips, missing matches, unrecognized route rows, and unsupported facing-slip layouts stop generation with an explanation. Rotated facing slips are not supported. The app limits output to 20,000 pages; large files still depend on available browser memory.

The optional sample button is served by the local server from `Sample/605859 all_bmeu_forms.pdf` when that local file exists. Sample PDFs are not included in the public repository. Upload your own USPS paperwork to use the app. For standalone static hosting, deploy only `dist/`; the sample button will explain how to select a file if the sample endpoint is unavailable.

## Verification

`npm test` checks bundle arithmetic, both route-list columns, multiple list sheets, missing/duplicate input, and the supplied 25-route / 6,196-piece PDF. It generates sample PDFs in `output/pdf/` and verifies each full-size slip's route, delivery type, date, quantity, bundle numbering, and page numbering. Small Forms tests verify letter sheet dimensions, documentation-first output in both formats, even/odd cut-stack ordering and actual imposed slip positions, and protection against removing address text.

Source files are `index.html`, `styles.css`, `app.js`, and `core.js`. Run `npm run build` after editing to refresh `dist/`.

The public checkout runs the bundle arithmetic, table parsing, and cut-stack ordering tests without sample files. Sample-dependent integration tests explicitly skip when the optional local fixtures are absent. Local PDFs, generated output, dependencies, logs, and environment files are excluded from Git.
