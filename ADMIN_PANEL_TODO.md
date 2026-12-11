# Admin Panel To-Do

Source: `Nurvia-Admin-Panel-Comparison.xlsx` (Admin App sheet, 50 rows), checked against `admin-panel/src` and the backend as of 9 Dec 2026.
Listed in no priority order. The admin panel has 16 pages today (Announcements, AuditLog, Banners, BookingDetail, Bookings, Categories, Coupons, Customers, Dashboard, Moderation, Overview, Plans, Platform, Reports, VendorDetail, Vendors) and none of the changes below are done.
All endpoints are under `/api/v1/admin`. Every row now has a working backend, so everything here is panel (UI) work.

## A. New pages

- [ ] **Staff & Permissions** (ADM-024): list staff and admins, create staff `POST /users/staff`, edit roles and extra permissions `PUT /users/:id/roles`. Only a super admin can grant admin or super admin.
- [ ] **Sellers + Seller detail** (ADM-032): `GET /sellers`, `GET /sellers/:id`. Approve (optional commission %), reject, suspend and reactivate via `POST /sellers/:id/review`. Show GSTIN, PAN, bank and KYC documents.
- [ ] **Shop Products** (ADM-033): `GET /shop/products`, block and unblock with a required reason.
- [ ] **Shop Orders + Order detail** (ADM-034): `GET /shop/orders`, `GET /shop/orders/:id`, cancel (whole order or one seller or SKU) via `POST /shop/orders/:id/cancel`.
- [ ] **Shop Returns** (ADM-035): `GET /shop/returns`, decision `POST /shop/returns/:id/decision`, mark COD refund paid `POST /shop/returns/:id/refund-paid`.
- [ ] **Payments** (ADM-039): `GET /payments` with kind, status and date filters, plus totals.
- [ ] **Commissions** (ADM-040): `GET` and `PUT /finance/commission` (booking %, marketplace %, category overrides, audit reason).
- [ ] **Settlements** (ADM-041): preview, create, list, detail, approve, mark paid (UTR reference), void, under `/finance/settlements`.
- [ ] **Loyalty** (ADM-045): three tabs: program config `GET/PUT /loyalty/config`, ledger plus "Adjust points" `POST /loyalty/adjust`, referrals plus "Void referral".
- [ ] **Pets directory** (ADM-025): `GET /pets`, `GET /pets/:id`. Search by name or microchip, species and lost filters. Private clinical notes are already removed by the backend.
- [ ] **NFC / QR Tags** (ADM-026): mint a batch (1 to 1000), tag list and search, deactivate and unassign, scan and found-report log, under `/nfc`.
- [ ] **SOS** (ADM-027): `/sos/incidents` with hide, unhide, close (with reason), plus a responders tab.
- [ ] **Tenants** (ADM-048): `GET/POST/PATCH /tenants`, `PUT /tenants/:id/subscription`. Super admin only.
- [ ] **Customer detail** (ADM-023): `GET /users/:id` (pets, booking count, vendor link) plus suspend and reactivate with a required reason `PATCH /users/:id/status`. The Customers list page exists.
- [ ] **Support Inbox** (ADM-050): ticket list with filters, detail, reply, assign, status change, under `/support/tickets`. Needs the `support.manage` permission.
- [ ] **Message Templates** (ADM-050): create, edit, delete WhatsApp and SMS templates, `/message-templates`. These are stored only; nothing sends them yet.
- [ ] **Zones & Discovery Rules** (ADM-017): `/zones`, `/zone-assignments`, `PUT /zones/:id/vendors`, `/discovery-rules`.
- [ ] **Workers & Staff oversight** (ADM-022): read-only `/workers`, `/vendors/:id/staff`, `/worker-jobs`, `/worker-analytics`.
- [ ] **Community: groups, blogs, care teams, sanctions** (ADM-030): `/community/groups` (create, edit, rules, members), `/community/blogs`, `/community/care-teams`, `/community/care-activity`, `/community/sanctions` (add and lift).
- [ ] **Pet AI knowledge library** (ADM-031): `/ai/knowledge` (create, edit, publish status) and `/ai/prompts`.
- [ ] **Rescue: ambulances and shelters** (new in the backend, not in the Excel): `/rescue/ambulances`, `/rescue/shelters`.
- [ ] **Inventory oversight** (ADM-036): read-only `/shop/inventory`, `/shop/stock-movements`, `/shop/seller-pos-analytics`.
- [ ] **Delivery fleet** (ADM-037, ADM-038): partners and review, dispatch (assign, status, resolve exception), earnings, wallet ledger and adjustments, cash controls, fees, withdrawals, under `/delivery`.
- [ ] **Vertical views** (ADM-049): read-only `/verticals/summary` and `/verticals/:vertical` (grooming, vet, walking, training, boarding, POS). Optional; the sheet says only if compliance needs it.

## B. Changes to existing pages

- [ ] **Account menu**: "Change password" dialog calling `POST /auth/password` with current and new password (ADM-003).
- [ ] **Vendor detail**: "Edit vendor details" modal and per-service "Edit / Toggle active" modal, each with an audit reason (ADM-020).
- [ ] **Booking detail**: optional partial refund amount in the refund dialog; the backend accepts `amountPaise` up to what was paid (ADM-021).
- [ ] **Platform page**: marketplace COD switch and maximum COD order amount `PATCH /platform/marketplace` (ADM-016).
- [ ] **Platform page, city dialog**: editor for the city's `localities[]` list. This also fixes the "neighbourhood rejected" problem seen in the customer app (ADM-015).
- [ ] **Categories**: replace the browser prompt with a proper dialog: rename, parent (up to 3 levels), icon, sort order, return window 0 to 60 days (ADM-018).
- [ ] **Coupons editor**: expose usage limit, per-customer limit, first-order-only, and category and seller restrictions (ADM-044).
- [ ] **Moderation**: add a "Product reviews" tab, type `product-reviews` (ADM-028).
- [ ] **Reports**: add "user" to the target type filter and link it to Customer detail (ADM-029).
- [ ] **Audit log**: actor and target filters, "Verify chain" and "Export CSV" buttons on the page itself (ADM-014).
- [ ] **Topbar search**: links for user and pet results, optional sidebar menu search (ADM-004).
- [ ] **Notifications bell**: deep links for safety reports, shop orders and returns (ADM-005).
- [ ] **Sidebar badges**: show `sellers.awaitingReview` and `shopReturns.awaitingAction` from `GET /badges` (ADM-007; backend done).
- [ ] **Operations Overview**: show `shopOrdersToday.placed` and `shopReturnsToday.requested` (ADM-008; backend done).
- [ ] **Dashboard**: custom date range inputs, and shop order count and sales charts from `series.shopOrders` and `shopGmv` (ADM-013; backend done).
- [ ] **Finance reports**: export buttons for orders, settlements and GST summary, `GET /finance/reports/orders|settlements|gst` with `format=csv` (ADM-042; backend done). The GST report lists what it cannot cover for a statutory return.
- [ ] **Announcements**: delivery log table `GET /announcements/delivery-log` and per-announcement totals `GET /announcements/:id/delivery` (ADM-046; backend done).

## C. Keep as is (no change)

ADM-001 login, ADM-002 token refresh and uploads, ADM-006 system status, ADM-009 to ADM-012 overview queues, ADM-019 vendor KYC, ADM-043 banners, ADM-047 plans and invoices.

## Notes

- Several backend changes need `npm run db:indexes` on deploy (new indexes, including a 90-day expiry index on the delivery log).
- Some endpoint names above are from the Excel and the route files; check each one in the API docs before wiring a page.
- Not yet checked: whether the newer backend modules (delivery, zones, groups, rescue, oversight) have tests of their own.
