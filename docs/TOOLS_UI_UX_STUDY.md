# Tools UI/UX study

Scope: Tools only (`/tools`, `ProjectTools`, warehouses, movements). Users: asset admins and site managers on desktop, field staff on phones. Output type: research with prioritized recommendations. No code was changed.

## How to read this report

- **Measured** means I read it in our code or ran a search on it in this repo.
- **Reported** means it came from web search summaries of vendor docs and UX write-ups. I did not open vendor pages, log into any product, or capture competitor screenshots. Treat reported claims as strong leads to verify, not as facts.
- Effort is S (days), M (about 1 to 2 weeks), L (more than 2 weeks). Impact is Low, Medium, High.

## 1. Where Tools stands today (measured)

| Area | Finding |
| --- | --- |
| Page size | `mterp-web/src/pages/Tools.tsx` is 3,069 lines, with 16 `useState` lines and about 70 responsive class lines. It is the largest page in the app and hard to change safely. |
| Table | 13 columns exist, 11 are visible by default (`TOOL_TABLE_COLUMNS`, lines 84 to 97). Column choice is saved in `localStorage`. |
| Views | Table or card (saved per desktop user, forced to card under 768 px). Tabs are `Semua Inventaris`, `Alat Saya (Peminjaman)`, `Peta Lokasi & Geofence`. |
| Header actions | `Kelola Gudang`, `Impor Excel`, `Export .xlsx`, and `Tambah` sit in one row. Each uses a different filled color, so no single action stands out. |
| Scanning | No scan or QR code in `Tools.tsx` (search for `qr`, `scan`, `barcode` returned nothing). The `Tool` model has an unused-looking `qrCode` string. The `qrcode` package is installed (generation only). No scanner library such as `html5-qrcode` is in `package.json`. |
| Identity | `Tool` has `nama`, `kategori`, `stok`, `satuan`, `kondisi`, `lokasi`, `warehouseId`, `binRef`. There is no asset tag, serial number, purchase date, next service date, or expected return date. |
| Health | `lastChecked` is the only time-based field. Dashboard stats are `total`, `available`, `inUse`, `maintenance`, `other (Rusak)`. Nothing shows overdue returns or service due. |
| Movement flow | `ToolMovementModal` offers 8 actions (`check_out`, `return`, `hand_over`, `transfer`, `relocation`, `maintenance_in`, `maintenance_out`, `condition_change`). A GPS-watermarked photo is mandatory (modal line 224, enforced in `POST /api/tools/movement`). This gives strong accountability but adds steps to every action. |
| Data loading | `GET /api/tools/dashboard` loads every tool, computes stats in memory, then filters. There is no pagination or server-side filtering of the list. |
| Offline | `dexie` and `vite-plugin-pwa` are already dependencies, so an offline queue is feasible. It is not used for Tools. |

### What already works well

- Full custody history with photo, GPS, and timestamp evidence (`ToolMovement`), and photo purging to save storage.
- Warehouse, zone, rack, and bin hierarchy with a map view.
- Bulk condition change, relocate, delete, and Excel import and export.
- `Alat Saya` tab gives each user a personal list with return and hand-over shortcuts.

## 2. What the benchmark products do (reported)

| Product | Pattern worth borrowing | Why it matters to us |
| --- | --- | --- |
| Hilti ON!Track | Camera scan of QR or barcode opens the asset instantly. A **transfer cart** lets a worker scan several tools, then assign them all at once. Inventory audit tab reports found, unexpected, and missing assets. Scanning a damaged tool starts a repair request. | Our check-out is one tool at a time through an 8-way modal. Scan plus cart cuts taps for crews who take many tools. |
| Procore Equipment | Generate and print QR codes from the web app. Scan in the mobile app to open the record, check in or out of a project, and optionally log GPS. Inspection checklists launch from the scan. | Matches our project and warehouse model. We already capture GPS evidence. |
| EquipmentShare T3 | Check-out ties each tool to a person, giving a digital chain of custody. Reports show utilization and idle gear. Bluetooth tags are optional. | We have custody history but no utilization or idle view. |
| Fleetio | Dashboard of movable widgets and exception alerts. Reminders grouped per asset (not one flat list of tasks). Status tiers `Due soon` and `Overdue`. Actions per reminder (resolve, snooze, assign). A failed inspection item becomes an open issue. | Gives a model for an asset health strip and for turning damage reports into work. |
| Snipe-IT and Sortly | Audit mode scans everything in a location. Items not scanned are `missing`, items scanned in the wrong place are `unexpected` and can be moved on the spot. | A stocktake mode fits our warehouse and bin data. |
| Linear and Airtable (data tables) | Floating bulk bar, saved views, filter chips with `Clear all`, pinned name column, sticky header, density modes, table turns into cards on phones, and a sticky search or scan control on mobile. | Maps directly to the dense `Tools.tsx` table and the phone experience. |

### QR label facts to design against (reported)

- Use the 10:1 rule. Scan distance should be at most 10 times the code width. About 2 x 2 cm works for a tool held in the hand. About 10 x 10 cm is needed to scan from 1 m.
- Encode a short ID, not a long URL or descriptive text. Use error correction level H (30% recovery) so scratched labels still scan.
- Keep a quiet zone of at least 4 modules and print the human-readable ID next to the code as a manual fallback.
- Pick material by tool. Anodized aluminum for heavy gear, laser-marked polycarbonate or destructible vinyl for mid-duty tools, laminated polyester indoors. Avoid handles and drag surfaces.
- Field-test 10 to 20 labels on the roughest tools before printing a full batch.

### Browser scanning facts (reported)

- Native `BarcodeDetector` is fast but not available everywhere, so plan a fallback decoder (`html5-qrcode`, `@zxing/browser`, or `zxing-wasm`). Verify iOS Safari support before relying on the native API.
- Camera access needs HTTPS in production. Request the rear camera, about 1280 x 720, and decode every 150 to 250 ms rather than every frame.
- Stop all media tracks when the scanner closes. Give feedback on a successful scan with a beep or `navigator.vibrate`. Always offer a manual ID entry and a photo-upload fallback.

## 3. Problems to solve, ranked (inferred from sections 1 and 2)

1. **Every action starts from a search or a card tap.** Field staff on a phone have no scan entry point, so they scroll or type to find a tool.
2. **One generic movement modal.** A user returning a drill still sees 7 actions that do not apply.
3. **No asset health view.** Admins cannot see which tools are overdue for return, due for service, or idle.
4. **The page is dense and hard to maintain.** 11 visible columns, 4 colored header buttons, and a 3,069-line file slow both users and developers.
5. **Scale risk.** The dashboard endpoint returns every tool each time.

## 4. Recommendations

Each item names the files it touches. IDs are stable so we can reference them in plans.

### Priority 1 (do first)

**R1. Scan-first mobile entry.** Effort M, impact High.
- Add a sticky `Scan` button to the Tools header and to the phone layout. Scanning opens the tool and a small action sheet.
- Use native `BarcodeDetector` when present, otherwise a fallback decoder. Add manual ID entry and a photo-upload fallback.
- New component `ToolScanner.tsx`. Touches `Tools.tsx` (header) and `ToolMovementModal.tsx` (open pre-filled).
- Needs a new dependency decision (see open decisions).

**R2. Asset tags and printable QR labels.** Effort M, impact High.
- Add `assetTag` (short, unique, meaningless ID such as `TL-000123`) to the `Tool` model and show it in table, card, and history drawer. Use the existing `qrCode` field or replace it.
- Generate labels with the existing `qrcode` package at level H and print a sheet using the existing `jspdf` dependency. Offer sizes (small 2 cm, large 10 cm) and a human-readable ID under each code.
- Backfill tags with a one-time script, same pattern as `migrateTasksToSpaces.js`.
- Indonesian labels: `Cetak Label QR`, `Kode Aset`.

**R3. Contextual quick actions.** Effort M, impact High.
- Show the one or two actions that fit the tool's current state first. In warehouse and available means `Check-out`. Held by a user means `Kembalikan` and `Oper Alih`. In service means `Selesai Service`. Put the rest behind `Aksi lainnya`.
- Add a **batch cart** to scan several tools and apply one check-out or return, with one shared photo and GPS capture where policy allows (see open decisions).
- Touches `ToolMovementModal.tsx` (`ACTION_CONFIG`, default action logic) and `POST /api/tools/movement` (accept multiple tool IDs).
- Indonesian labels: `Keranjang Serah Terima`, `Pindai & Tambah`.

**R4. Asset health strip.** Effort M to L, impact High.
- Add `nextServiceDue`, `lastServiceAt`, and `expectedReturnAt` to `Tool` and `ToolMovement` (for check-out).
- Add a strip above the table with clickable counters: `Terlambat Kembali`, `Jatuh Tempo Service`, `Rusak`, `Idle > 30 hari`. Clicking a counter filters the list. Green zero-states when healthy.
- Send reminders through the existing `notify` helper and push service. Group by tool, not by task.
- Extends the dashboard response in `routes/tools.js` and the KPI area of `Tools.tsx`.

### Priority 2

**R5. Split `Tools.tsx`.** Effort M, impact Medium (enabler).
- Follow the Tasks refactor pattern. Suggested modules: `ToolsToolbar`, `ToolsFilters`, `ToolsTable`, `ToolCard`, `ToolsKpiStrip`, plus hooks `useToolFilters` and `useToolSelection`. Do this before or with R1 to R4 to avoid piling more state into one file.

**R6. Calmer table and smarter filters.** Effort M, impact Medium.
- Show about 6 columns by default (`nama`, `kondisi`, `lokasi`, `status`, `assignedTo`, `lastChecked`) and let users add the rest. Pin `nama`, make the header sticky.
- Show active filters as removable chips with `Hapus semua`. Add **saved views** such as `Alat Saya`, `Perlu Service`, `Di Proyek X`.
- Move list filtering and pagination to the server (`GET /api/tools/dashboard`). Keep stats a separate small query.

**R7. Phone layout.** Effort S to M, impact Medium to High.
- Card order: photo, name, status badge on top. Middle: location and bin, holder. Bottom: one primary action button.
- Sticky search plus scan bar. Bottom sheets instead of centered modals (reuse `animate-sheet-up` and safe-area padding already built for Tasks).
- Place the bulk bar above any bottom nav, as done in `GroupedListView`.

**R8. Safer bulk actions.** Effort S, impact Medium.
- Two-step select: this page, then `Pilih semua N alat sesuai filter`. Add an undo toast for condition and relocate changes. Require typed confirmation for bulk delete.

**R9. Stocktake mode.** Effort L, impact Medium to High.
- Pick a warehouse or bin, scan tools, and get `Ditemukan`, `Tidak Ditemukan`, `Tidak Terduga` lists. Unexpected tools can be moved on the spot. Store `lastAuditedAt` on `Tool`.
- New page or tab plus an audit session model. Best built after R1 and R2.

### Priority 3

**R10. Declutter the header.** Effort S, impact Low to Medium. One primary action (`Tambah` or `Scan`). Group `Kelola Gudang`, `Impor Excel`, and `Export` under a `Lainnya` menu with neutral styling.

**R11. Offline scan queue.** Effort L, impact High for poor-signal sites. Queue movements in `dexie`, sync when online, and keep the photo and GPS evidence. Needs a clear conflict rule (what happens if two people take the same tool offline).

**R12. Utilization and idle view.** Effort M, impact Medium. Days out per tool, idle tools by warehouse, and tools never used. Computed from `ToolMovement`.

**R13. Damage report to Task.** Effort S to M, impact Medium. From a scan, `Laporkan Kerusakan` sets the tool to `Maintenance` and can create a Task in the new Tasks module (Spaces, subtugas). Reuses work we already shipped.

## 5. Suggested rollout

| Phase | Items | Result |
| --- | --- | --- |
| 1 | R5, R10, R6 (columns and chips), R7 | Cleaner page and phone layout with no new data fields. Low risk. |
| 2 | R2, R1, R3 | Tag, print, scan, and quick check-out. The biggest day-to-day gain for field staff. |
| 3 | R4, R8, R13 | Health strip, safer bulk actions, damage reports linked to Tasks. |
| 4 | R9, R12, R11 | Stocktake, utilization, offline queue. |

## 6. Decisions (confirmed)

1. **Evidence policy for quick actions.** Resolved: **simple moves (such as `relocation` inside the same warehouse) do not need GPS/photo**. Keep mandatory GPS-watermarked photo evidence for higher-risk handoffs (check-out, transfer, return, maintenance).
2. **Scanner library.** Resolved: **approved** to add a fallback decoder (e.g., `html5-qrcode` or `@zxing/browser`) so camera scanning works on iPhones and browsers without native `BarcodeDetector`.
3. **Tracking hardware.** Assumed QR labels only (NFC/Bluetooth tags out of scope for now).
4. **Quantity tools (`stok > 1`).** Resolved: **one QR sticker per physical item** (per-unit tracking). This requires a data model update (e.g. a `ToolUnit` collection or unit records linked to `Tool`) so each unit has its own unique `assetTag`, status, holder, and bin.
5. **Production HTTPS.** Resolved: **confirmed** (`https://mterp.megatama-enerco.com/home`). Camera scanning will work in production.

## 7. Limits of this study

- Competitor findings are from search summaries, not vendor pages or hands-on use. No competitor screenshots were reviewed.
- I audited our Tools UI from code and API routes. I did not run the app or review screenshots of `/tools` in this study, so spacing, color, and animation judgments are not included.
- Effort sizes are estimates, not measured.

## Appendix: topics searched

Hilti ON!Track mobile workflow, Procore Equipment QR and check-in, EquipmentShare T3 tool tracking, Fleetio maintenance dashboards and reminders, QR label size and material guidance for construction, browser camera scanning for PWAs, inventory data table patterns (bulk actions, saved views, filters, mobile cards), and audit or stocktake scan workflows in Snipe-IT and Sortly.
