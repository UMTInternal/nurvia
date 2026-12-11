# Admin Panel Build Plan

Covers every item in [ADMIN_PANEL_TODO.md](ADMIN_PANEL_TODO.md). The backend already exists for all of it, so this is admin panel (React + Vite) work plus tests.

## How the work is split

Each agent owns its own new page files and a fixed set of existing files, so no two agents edit the same file. Shared files (`App.jsx` navigation and routes, `ui.jsx`, `styles.css`) are left to the coordinator, who wires them in once at the end.

| # | Area | Model | Why this model | Items |
|---|---|---|---|---|
| 1 | Shop operations | Opus | Order cancellation, refunds and return decisions move money | Sellers + detail, Shop Products, Shop Orders + detail, Shop Returns |
| 2 | Finance | Opus | Settlements, commissions and loyalty adjustments move money | Payments, Commissions, Settlements, Finance report exports, Loyalty |
| 3 | People & access | Sonnet | Standard forms; the API enforces permissions | Staff & Permissions, Tenants, Customer detail + suspend, "user" filter in Safety reports |
| 4 | Safety, pets & community | Sonnet | Standard lists and moderation dialogs | Pets directory, NFC/QR tags, SOS, Rescue, Community groups/blogs/care teams/sanctions, AI knowledge library, Product reviews tab |
| 5 | Platform settings | Sonnet | Standard forms | Zones & discovery rules, marketplace COD + city localities editor, Categories dialog, Coupon limit fields |
| 6 | Delivery & support | Sonnet | Many endpoints, standard screens | Delivery fleet, Support inbox, Message templates |
| 7 | Existing-page upgrades | Sonnet | Small edits across existing pages | Overview counters, Dashboard date range + shop charts, Announcements delivery log, Audit log filters/export, Vendor + service edit, partial refund, Topbar search links, notification links, Change password |
| 8 | Read-only oversight | Haiku | Simple read-only tables | Workers & staff, Inventory oversight, Vertical views |
| — | Coordinator | Opus | Integration and review | Navigation, routes and sidebar badges in `App.jsx`, full build, full test run, review of the money flows, final report |

## Testing

1. **Contract tests (backend, Vitest):** each agent adds `backend/tests/admin-ui-<area>.test.js`. It calls every endpoint its pages use, as an admin, and checks the fields the page reads. Where a page performs an action (cancel, approve, adjust), the test performs it and checks the result. It also checks that a user without the permission gets 403.
2. **Build check:** `vite build` must succeed after each agent's work.
3. **Full runs by the coordinator:** the whole backend suite and one final panel build once all agents finish.
4. **Click-through:** the coordinator opens the panel against the local server and visits every new page, if a browser tool is available.

## Token budget rules

- Briefs name the exact route files and one reference page to copy, so agents don't explore the codebase.
- Agents read only the backend routes they use, plus the shared helpers.
- Agents run only their own test file and one build, not the full suites.
- No new dependencies, no reformatting, no commits.
- Reports are short: files, endpoints wired, test result, anything left undone.
- Simple read-only screens go to Haiku, standard screens to Sonnet, money-moving screens to Opus.
