# Backend To-Do

Source: `Nurvia-Admin-Panel-Comparison.xlsx` (Customer App and Admin App sheets). Listed in no priority order.

## A. Changes to existing APIs

- [ ] Add Seller KYC and Shop Returns queue counts to `GET /admin/badges` (ADM-007)
- [ ] Add Shop Orders and Returns "today" counters to `GET /admin/overview` (ADM-008, optional)
- [ ] Add shop order GMV and order count series to `GET /admin/analytics` (ADM-013). The `from`/`to` date range is already supported.
- [ ] Add predictive restock and best sellers to `GET /home/content` (CUST-011, sheet says "check if needed"; not found in the home module)

## B. New APIs

- [ ] Order, Settlement and GST summary reports with export (ADM-042)
- [ ] Notification delivery status log, with FCM/SMS delivery webhooks (ADM-046)
- [ ] Customer email OTP / magic link login (CUST-007; not needed if the Email Login screen is removed)
- [ ] Support ticket inbox and WhatsApp/SMS template settings (ADM-050, CUST-046)

## C. New modules (decide first whether they are needed)

- [ ] Community groups (CUST-020, ADM-030)
- [ ] Blogs, care teams admin, activity logs, auto-rules and sanctions (ADM-030)
- [ ] Rescue, pet ambulance and shelter beds (CUST-026; SOS incidents already exist)
- [ ] Zones, map boundaries and discovery radius rules (ADM-017)
- [ ] Admin view of vendor staff, jobs and job analytics (ADM-022)
- [ ] Pet AI knowledge library and suggested prompts (ADM-031)
- [ ] Admin view of stock, batches, suppliers and seller POS analytics (ADM-036)
- [ ] Delivery partners, joining requests and dispatch exceptions (ADM-037)
- [ ] Delivery earnings, wallet ledger, cash controls and withdrawals (ADM-038; depends on ADM-037)
- [ ] Admin views per vertical: grooming, vet, walking, training, boarding, POS (ADM-049, only if compliance requires)

## D. Configuration (code exists, needs keys or a provider)

- [ ] AI provider (`AI_PROVIDER`, currently `disabled`) for the pet health summary (CUST-015)
- [ ] Apple Sign-In client IDs (`APPLE_CLIENT_IDS`, empty by default) (CUST-006)
- [ ] Phone OTP provider for SMS, WhatsApp and voice; the code supports Twilio Verify (CUST-004)
- [ ] SMS/WhatsApp provider for reminders, which currently go out as push and in-app only

## Not backend work

All other rows in the sheet are Flutter app or admin panel UI work on APIs the sheet marks as ready, or need no action.
