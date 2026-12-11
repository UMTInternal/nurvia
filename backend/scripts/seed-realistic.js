// A realistic Indian pet-care marketplace on top of the demo data: 36 customers and their pets, 17 vendors
// (vets, groomers, boarding, a trainer, shops; two still awaiting approval), ~80 bookings, ~40 shop orders,
// returns, loyalty, support, safety reports, adoption, community, announcements and NFC tags. Deterministic:
// a seeded generator and fixed names, no network. Phones: customers 9800000001-36, vendors 9700000001-17
// (see realistic-data.js); staff logins in STAFF_ACCOUNTS.
//   npm run seed:realistic            (empty database: loads the demo data first, then this)
//   npm run seed:realistic -- --reset (wipe and reload)
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { runWithTenant } from '../src/common/tenancy.js';
import { connectDb, disconnectDb } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { DEMO_ADMIN, seedDemoData } from './demo-data.js';
import { User } from '../src/modules/users/user.model.js';
import { seedBookings, seedReviews } from './realistic-bookings.js';
import { seedCustomers, makeRng, seedPets, seedStaffAccounts, seedVendors } from './realistic-people.js';
import { seedCatalogues, seedCoupons, seedDelivery, seedLoyalty, seedOrders, seedReturnsAndReviews } from './realistic-shop.js';
import { seedAdoption, seedAnnouncements, seedCommunity, seedReports, seedSupport, seedTags } from './realistic-social.js';

const COUNTED = ['User', 'Pet', 'HealthRecord', 'Reminder', 'Vendor', 'Service', 'VendorStaff', 'Booking', 'Review', 'Product', 'Coupon', 'ShopOrder', 'ReturnRequest', 'ProductReview', 'DeliveryPartner', 'DeliveryAssignment', 'LoyaltyEntry', 'Referral', 'SupportTicket', 'Report', 'AdoptionListing', 'AdoptionApplication', 'Post', 'Comment', 'Announcement', 'NfcTag'];

// Run after seedDemoData (it needs the tenant, categories and admin). Returns the document count per collection.
export async function seedRealisticData() {
  const rng = makeRng(20260401);
  const before = await countDocuments();
  await runWithTenant(env.defaultTenant, async () => {
    const admin = await User.findOne({ email: DEMO_ADMIN.email });
    const staff = await seedStaffAccounts();
    const customers = await seedCustomers(rng);
    const pets = await seedPets(rng, customers);
    const vendors = await seedVendors(rng);

    const bookings = await seedBookings(rng, { customers, pets, vendors });
    await seedReviews(rng, bookings, vendors);

    await seedCoupons();
    const products = await seedCatalogues(vendors.filter((v) => v.kind === 'shop'));
    const orders = await seedOrders(rng, { customers, vendors, products });
    await seedReturnsAndReviews(rng, orders);
    await seedDelivery(orders, vendors);
    await seedLoyalty(customers, bookings, orders);

    await seedSupport(customers, staff);
    const social = await seedCommunity(customers, vendors);
    const adoption = await seedAdoption(customers, vendors, admin);
    await seedReports(customers, social, adoption, admin);
    await seedAnnouncements(admin);
    await seedTags(rng, pets);
  });
  const total = await countDocuments();
  return Object.fromEntries(Object.entries(total).map(([name, n]) => [name, { realistic: n - before[name], total: n }]));
}

async function countDocuments() {
  const counts = {};
  await runWithTenant(env.defaultTenant, async () => {
    for (const name of COUNTED) counts[name] = await mongoose.models[name].countDocuments({});
  });
  return counts;
}

export function printCounts(counts) {
  console.info('\nSeeded documents (realistic seed, and total with the demo data):');
  console.table(counts);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (env.isProd) throw new Error('Refusing to load realistic data with NODE_ENV=production');
  await connectDb();
  const { db } = mongoose.connection;
  const existing = (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name);
  if (existing.length && !process.argv.includes('--reset')) {
    console.error(`Database "${db.databaseName}" already has ${existing.length} collections. Run with --reset to wipe and reload it.`);
    await disconnectDb();
    process.exit(1);
  }
  if (existing.length) await db.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  await seedDemoData();
  printCounts(await seedRealisticData());
  console.info(`Admin login: ${DEMO_ADMIN.email} / ${DEMO_ADMIN.password}`);
  await disconnectDb();
}
