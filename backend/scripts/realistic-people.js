// The people half of the realistic seed: staff logins, customers with addresses and pets (health records,
// reminders), and vendors with owners, services, team members and marketplace-seller approval.
import { encrypt } from '../src/common/crypto.js';
import { env } from '../src/config/env.js';
import { ROLES } from '../src/common/roles.js';
import { hashPassword } from '../src/modules/auth/auth.service.js';
import { Category } from '../src/modules/categories/category.model.js';
import { VendorStaff } from '../src/modules/operations/operations.model.js';
import { HealthRecord, Pet, Reminder } from '../src/modules/pets/pet.model.js';
import { City } from '../src/modules/platform/platform.model.js';
import { User } from '../src/modules/users/user.model.js';
import { Service, Vendor } from '../src/modules/vendors/vendor.model.js';
import {
  BENGALURU_AREAS, CAT_BREEDS, CUSTOMER_NAMES, DOG_BREEDS, INDORE_AREAS, INDORE_CITY, PET_NAMES, SERVICES, STAFF_ACCOUNTS, TEAM, VENDORS,
  customerPhone, vendorPhone,
} from './realistic-data.js';

export const DAY = 86_400_000;

// Small seeded generator (mulberry32): the same data on every start.
export function makeRng(seed) {
  let a = seed >>> 0;
  const rand = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n) => Math.floor(rand() * n);
  return { rand, int, pick: (list) => list[int(list.length)], chance: (p) => rand() < p, between: (lo, hi) => lo + int(hi - lo + 1) };
}

export const daysAgo = (n) => new Date(Date.now() - n * DAY);
// A weekday clinic time in IST (hourIST on the day `offset` days from now). Sundays are closed, so they roll to Monday.
export function slot(offset, hourIST) {
  const d = new Date(Date.now() + offset * DAY);
  d.setUTCHours(hourIST - 6, 30, 0, 0);
  if (new Date(d.getTime() + 330 * 60_000).getUTCDay() === 0) d.setTime(d.getTime() + DAY);
  return d;
}

const point = (lat, lng) => ({ type: 'Point', coordinates: [lng, lat] });
const WEEK = (open, close, days = [1, 2, 3, 4, 5, 6]) => days.map((day) => ({ day, open, close }));
const CATEGORY_SLUG = { vet: 'vet-clinic', groomer: 'grooming', boarding: 'boarding', trainer: 'training', shop: 'pet-shop' };

export async function seedStaffAccounts() {
  const out = {};
  for (const [key, a] of Object.entries(STAFF_ACCOUNTS)) {
    out[key] = await User.create({ email: a.email, name: a.name, roles: [ROLES.STAFF], permissions: a.permissions, passwordHash: await hashPassword(a.password) });
  }
  return out;
}

export async function seedCustomers(rng) {
  // Indore is not in the launch rollout; Bengaluru is switched on by the demo seed.
  if (!(await City.findOne({ slug: INDORE_CITY.slug }))) {
    await City.create({ ...INDORE_CITY, center: point(INDORE_CITY.center[1], INDORE_CITY.center[0]), status: 'active', sortOrder: 4 });
  }
  const users = await User.create(
    CUSTOMER_NAMES.map((name, i) => {
      const indore = i >= 30;
      const [locality, pincode, lat, lng] = (indore ? INDORE_AREAS : BENGALURU_AREAS)[i % (indore ? 3 : 10)];
      const city = indore ? 'Indore' : 'Bengaluru';
      const phone = `+91${customerPhone(i + 1)}`;
      return {
        name, phone, city, citySlug: city.toLowerCase(), locality, location: point(lat, lng), locationSource: 'manual',
        addresses: [{
          label: 'Home', name, phone, line1: `${rng.between(2, 240)}, ${rng.pick(['1st Cross', '4th Main', '12th Cross', 'Park Road', 'Temple Street', 'Lake View Road'])}, ${locality}`,
          city, state: indore ? 'Madhya Pradesh' : 'Karnataka', pincode, location: point(lat, lng),
        }],
        consents: { termsVersion: env.legal.termsVersion, termsAcceptedAt: daysAgo(80) },
        createdAt: daysAgo(rng.between(5, 90)),
      };
    }),
  );
  return users;
}

export async function seedPets(rng, customers) {
  const COUNTS = [3, 1, 2, 1, 2, 1]; // customer 1 has three pets, 2 has one, ...
  let nameIdx = 0;
  const petDocs = customers.flatMap((owner, i) =>
    Array.from({ length: COUNTS[i % COUNTS.length] }, (_, k) => {
      // Customer 1 has two dogs and a cat; everyone else is random (about 60% dogs).
      const dog = i === 0 ? k !== 1 : rng.chance(0.62);
      const [breed, adultKg] = rng.pick(dog ? DOG_BREEDS : CAT_BREEDS);
      const ageMonths = rng.between(4, 140);
      return {
        owner: owner._id, name: PET_NAMES[nameIdx++ % PET_NAMES.length], species: dog ? 'dog' : 'cat', breed,
        sex: rng.chance(0.5) ? 'male' : 'female', dateOfBirth: new Date(Date.now() - ageMonths * 30 * DAY),
        weightKg: Math.round(adultKg * Math.min(1, 0.35 + ageMonths / 24) * 10) / 10, neutered: rng.chance(0.55),
        microchipId: rng.chance(0.3) ? `9810200${String(rng.between(100000, 999999))}0` : undefined,
        allergies: rng.chance(0.15) ? [rng.pick(['chicken', 'beef', 'grain', 'dust mites'])] : [],
        createdAt: new Date(owner.createdAt.getTime() + 3_600_000),
      };
    }),
  );
  const pets = await Pet.create(petDocs);

  const records = [];
  const reminders = [];
  for (const pet of pets) {
    const vaccines = pet.species === 'dog' ? ['Rabies', 'DHPPi'] : ['Rabies', 'Tricat'];
    vaccines.forEach((title, k) => {
      const given = rng.between(60, 400);
      // Spread due dates so some are overdue, some soon, some far away.
      const due = rng.between(-25, 300);
      records.push({ pet: pet._id, owner: pet.owner, type: 'vaccination', title, date: daysAgo(given), nextDueDate: new Date(Date.now() + due * DAY), details: { batch: `B${rng.between(1000, 9999)}` } });
      if (k === 0) reminders.push({ pet: pet._id, owner: pet.owner, kind: 'vaccination', title: `${pet.name}: ${title} booster due`, dueAt: new Date(Date.now() + due * DAY) });
    });
    if (rng.chance(0.6)) records.push({ pet: pet._id, owner: pet.owner, type: 'deworming', title: 'Deworming', date: daysAgo(rng.between(20, 100)), nextDueDate: new Date(Date.now() + rng.between(-5, 70) * DAY) });
    if (rng.chance(0.4)) records.push({ pet: pet._id, owner: pet.owner, type: 'vet_visit', title: rng.pick(['Annual check-up', 'Skin allergy', 'Upset stomach', 'Ear infection']), date: daysAgo(rng.between(10, 200)), notes: 'Treated and advised a follow-up if symptoms return.' });
    if (rng.chance(0.5)) records.push({ pet: pet._id, owner: pet.owner, type: 'weight', title: `${pet.weightKg} kg`, date: daysAgo(rng.between(5, 40)) });
    if (rng.chance(0.5)) reminders.push({ pet: pet._id, owner: pet.owner, kind: 'grooming', title: `${pet.name}: grooming`, dueAt: new Date(Date.now() + rng.between(1, 30) * DAY), repeat: 'monthly' });
  }
  await HealthRecord.create(records);
  await Reminder.create(reminders);
  return pets;
}

export async function seedVendors(rng) {
  const categories = new Map((await Category.find({ kind: 'vendor' }).lean()).map((c) => [c.slug, c._id]));
  const result = [];
  let staffNo = 0;
  for (const [i, [kind, businessName, ownerName, city, areaIdx, street, description]] of VENDORS.entries()) {
    const [locality, pincode, lat, lng] = (city === 'Indore' ? INDORE_AREAS : BENGALURU_AREAS)[areaIdx];
    const baseKind = kind.split('-')[0];
    const pendingVendor = kind === 'groomer-pending';
    const phone = `+91${vendorPhone(i)}`;
    const owner = await User.create({ name: ownerName, phone, roles: [ROLES.PET_PARENT, ROLES.VENDOR], city, citySlug: city.toLowerCase(), createdAt: daysAgo(rng.between(70, 120)) });
    const vendor = await Vendor.create({
      owner: owner._id, businessName, description, phone, categories: [categories.get(CATEGORY_SLUG[baseKind])],
      address: { line1: `${street}, ${locality}`, city, state: city === 'Indore' ? 'Madhya Pradesh' : 'Karnataka', pincode },
      location: point(lat + (rng.rand() - 0.5) * 0.006, lng + (rng.rand() - 0.5) * 0.006),
      operatingHours: baseKind === 'boarding' ? WEEK('08:00', '20:00', [0, 1, 2, 3, 4, 5, 6]) : WEEK('09:00', '19:00'),
      slotCapacity: baseKind === 'boarding' ? 6 : baseKind === 'vet' ? 2 : 1,
      homeVisits: businessName === 'Tail Waggers Salon', arrivalInstructions: 'Please arrive 10 minutes early with your pet on a leash.',
      status: pendingVendor ? 'pending' : 'active',
      kyc: pendingVendor
        ? { status: 'submitted', pan: 'ABCDE1234F', submittedAt: daysAgo(1.5) }
        : { status: 'approved', gstin: `29AAAPR${1000 + i}K1Z${i % 9}`, submittedAt: daysAgo(70), reviewedAt: daysAgo(68) },
      ...(baseKind === 'shop' && { store: { type: 'pet_store', locality, note: description, tags: ['Food & treats', 'Walk gear'], inStorePickup: true } }),
      ratingAvg: 0, ratingCount: 0, createdAt: daysAgo(rng.between(70, 120)),
    });

    if (baseKind === 'shop') {
      const approved = kind === 'shop';
      await Vendor.updateOne({ _id: vendor._id }, {
        seller: {
          status: approved ? 'approved' : 'submitted', legalName: `${businessName} Pvt Ltd`, gstin: `29AAAPS${2000 + i}K1Z5`,
          bank: { accountName: businessName, accountNumberLast4: '4321', ifsc: 'HDFC0001234' },
          pickupAddress: { line1: vendor.address.line1, city, pincode }, returnAddress: { line1: vendor.address.line1, city, pincode },
          submittedAt: daysAgo(approved ? 60 : 2), ...(approved && { reviewedAt: daysAgo(58) }),
        },
        ...(approved && { sellerBankAccountEnc: encrypt('123456789012') }),
      });
    }

    const services = SERVICES[baseKind]
      ? await Service.create(SERVICES[baseKind].map(([name, pricePaise, durationMin]) => ({ vendor: vendor._id, name, pricePaise, durationMin, species: baseKind === 'trainer' ? ['dog'] : ['dog', 'cat'] })))
      : [];

    const staff = [];
    for (const [nameTpl, role, title, years] of TEAM[baseKind] ?? []) {
      if (pendingVendor) break;
      staffNo += 1;
      const name = nameTpl.replace('{first}', ownerName.replace(/^(Dr\.|Capt\.)\s*/, '').split(' ')[0]);
      const user = await User.create({ name, phone: `+91960000${String(staffNo).padStart(4, '0')}`, roles: [ROLES.PET_PARENT, ROLES.VENDOR_STAFF], createdAt: daysAgo(rng.between(40, 100)) });
      staff.push(await VendorStaff.create({
        vendor: vendor._id, user: user._id, name, phone: user.phone, role, title: title ?? undefined, experienceYears: years ?? undefined,
        bookable: role !== 'receptionist', color: ['#2563eb', '#059669', '#db2777', '#d97706'][staffNo % 4],
      }));
    }
    result.push({ index: i, kind, baseKind, city, owner, vendor, services, staff, active: !pendingVendor });
  }
  return result;
}
