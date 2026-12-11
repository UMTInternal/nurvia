import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Booking } from '../src/modules/bookings/booking.model.js';
import { Category } from '../src/modules/categories/category.model.js';
import { CareLog, CommunityDog } from '../src/modules/community-dogs/community-dog.model.js';
import { PawMealItem, PawMealKitchen } from '../src/modules/parity/parity.model.js';
import { HealthRecord, Reminder } from '../src/modules/pets/pet.model.js';
import { Product } from '../src/modules/shop/shop.model.js';
import { AnimalShelter } from '../src/modules/sos/rescue.model.js';
import { User } from '../src/modules/users/user.model.js';
import { Service, Vendor } from '../src/modules/vendors/vendor.model.js';
import { api, createAdmin, signUpByPhone, startDb, stopDb, tenantRun } from './helpers.js';

let user;
let otherUser;
let admin;
let pet;
let vetVendor;
let vetService;
let sellerVendor;
let foodCat;
let kitchen;
let meal;
let communityDog;
let shelter;

beforeAll(async () => {
  await startDb();
  admin = await createAdmin();
  user = await signUpByPhone('Asha Customer');
  otherUser = await signUpByPhone('Rahul Other');

  await tenantRun(async () => {
    const vetCat = await Category.create({ kind: 'vendor', name: 'Veterinary Clinic', slug: 'vet-clinic' });
    foodCat = await Category.create({ kind: 'product', name: 'Food', slug: 'food' });

    const vetOwner = await User.create({ phone: '+919800011122', name: 'Dr. Rao', roles: ['vendor'] });
    vetVendor = await Vendor.create({
      owner: vetOwner._id,
      businessName: 'CarePaws Video Vet Clinic',
      categories: [vetCat._id],
      description: 'Online video vet tele-consultations and clinic visits',
      address: { line1: '100 Feet Rd', city: 'Bengaluru', pincode: '560038' },
      location: { type: 'Point', coordinates: [77.64, 12.97] },
      status: 'active',
    });
    vetService = await Service.create({
      vendor: vetVendor._id,
      name: 'Video Vet Consultation',
      description: '15-min live video consult',
      pricePaise: 49900,
      durationMin: 15,
      species: ['dog', 'cat'],
    });

    const sellerOwner = await User.create({ phone: '+919800022233', name: 'Seller One', roles: ['vendor', 'seller'] });
    sellerVendor = await Vendor.create({
      owner: sellerOwner._id,
      businessName: 'NutriPaws Store',
      categories: [vetCat._id],
      address: { line1: '12 MG Road', city: 'Bengaluru', pincode: '560001' },
      location: { type: 'Point', coordinates: [77.59, 12.97] },
      status: 'active',
      seller: { status: 'approved' },
    });

    await Product.create([
      {
        seller: sellerVendor._id,
        name: 'Salmon & Oat Gut Formula',
        slug: 'salmon-oat-gut-formula',
        brand: 'NutriPaws',
        category: foodCat._id,
        petTypes: ['dog'],
        lifeStages: ['adult'],
        ingredients: ['salmon', 'oats', 'pumpkin', 'probiotics'],
        allergens: ['fish'],
        productFocus: 'digestion',
        dietPreference: 'grain_free',
        approvalStatus: 'approved',
        addons: [{ name: 'Measuring Scoop', pricePaise: 4900, active: true }],
        variants: [{ sku: 'SOG-1', label: '2 kg', mrpPaise: 120000, pricePaise: 99900, stock: 10 }],
      },
      {
        seller: sellerVendor._id,
        name: 'Chicken & Rice Puppy Kibble',
        slug: 'chicken-rice-puppy-kibble',
        brand: 'NutriPaws',
        category: foodCat._id,
        petTypes: ['dog'],
        lifeStages: ['puppy_kitten'],
        ingredients: ['chicken', 'rice', 'fish oil'],
        allergens: ['chicken'],
        productFocus: 'growth',
        dietPreference: 'high_protein',
        approvalStatus: 'approved',
        variants: [{ sku: 'CRP-1', label: '1 kg', mrpPaise: 60000, pricePaise: 52000, stock: 8 }],
      },
      {
        seller: sellerVendor._id,
        name: 'Pending Unapproved Treat',
        slug: 'pending-unapproved-treat',
        brand: 'NutriPaws',
        category: foodCat._id,
        petTypes: ['dog'],
        ingredients: ['salmon'],
        productFocus: 'digestion',
        dietPreference: 'grain_free',
        approvalStatus: 'pending',
        variants: [{ sku: 'PUT-1', label: '100 g', mrpPaise: 20000, pricePaise: 18000, stock: 5 }],
      },
    ]);

    kitchen = await PawMealKitchen.create({
      name: 'Indiranagar Fresh Bowls',
      slug: 'indiranagar-fresh-bowls',
      city: 'Bengaluru',
      locality: 'Indiranagar',
      petTypes: ['dog', 'cat'],
      tags: ['Vet-formulated', 'Fresh daily'],
    });
    meal = await PawMealItem.create({
      kitchen: kitchen._id,
      name: 'Salmon & Pumpkin Gentle Bowl',
      petType: 'dog',
      lifeStage: 'adult',
      ingredients: ['salmon', 'pumpkin', 'sweet potato'],
      dietPreference: 'grain_free',
      kcalPer100g: 135,
      portionGrams: 300,
      pricePaise: 24900,
    });

    communityDog = await CommunityDog.create({
      identifier: 'CD-TEST1',
      name: 'Sheru',
      area: 'Indiranagar 12th Main',
      city: 'Bengaluru',
      location: { type: 'Point', coordinates: [77.64, 12.97] },
      createdBy: user.user._id,
      caregivers: [user.user._id],
      careTeam: [{ user: user.user._id, role: 'primary' }],
      status: 'visible',
    });
    await CareLog.create({
      dog: communityDog._id,
      by: user.user._id,
      type: 'fed',
      note: 'Morning kibble and rice',
      at: new Date(),
    });

    shelter = await AnimalShelter.create({
      name: 'Compassion Shelter Bengaluru',
      city: 'Bengaluru',
      locality: 'Koramangala',
      acceptedSpecies: ['dog', 'cat'],
      totalBeds: 20,
      availableBeds: 7,
      verified: true,
      active: true,
    });
  });
});

afterAll(stopDb);

describe('User Preferences Parity', () => {
  it('persists theme, colorTheme, and welfareMode via PATCH /users/me/preferences', async () => {
    const res = await user.http
      .patch('/users/me/preferences')
      .send({ theme: 'dark', colorTheme: 'ocean', welfareMode: true })
      .expect(200);
    expect(res.body.preferences).toMatchObject({
      theme: 'dark',
      colorTheme: 'ocean',
      welfareMode: true,
    });

    const me = await user.http.get('/users/me').expect(200);
    expect(me.body.preferences).toMatchObject({
      theme: 'dark',
      colorTheme: 'ocean',
      welfareMode: true,
    });

    await user.http.patch('/users/me/preferences').send({ colorTheme: 'neon' }).expect(400);
  });
});

describe('Pet Passport, Diary & Care Dashboard Parity', () => {
  it('saves rich passport fields, manages PetDiary CRUD, and aggregates Care Dashboard', async () => {
    const created = await user.http
      .post('/pets')
      .send({
        name: 'Bruno',
        species: 'dog',
        breed: 'Indie',
        temperament: ['Friendly', 'Calm'],
        coatGroomingNeeds: ['Weekly brushing'],
        handlingPrecautions: 'Sensitive paws — lift gently',
        behaviourTags: ['Leash trained', 'Good with dogs'],
        medConditionsHistory: ['Mild seasonal allergy'],
      })
      .expect(201);
    pet = created.body;
    expect(pet).toMatchObject({
      temperament: ['Friendly', 'Calm'],
      coatGroomingNeeds: ['Weekly brushing'],
      handlingPrecautions: 'Sensitive paws — lift gently',
      behaviourTags: ['Leash trained', 'Good with dogs'],
      medConditionsHistory: ['Mild seasonal allergy'],
    });

    const diary1 = await user.http
      .post(`/pets/${pet._id}/diary`)
      .send({ title: 'Morning hydration', category: 'water', mood: 'happy', waterMl: 350, note: 'Drank well after walk' })
      .expect(201);
    const diary2 = await user.http
      .post(`/pets/${pet._id}/diary`)
      .send({ title: 'Evening park run', category: 'walk', mood: 'playful' })
      .expect(201);

    const list = await user.http.get(`/pets/${pet._id}/diary`).expect(200);
    expect(list.body.total).toBe(2);

    await otherUser.http.get(`/pets/${pet._id}/diary`).expect(404);

    await tenantRun(async () => {
      await HealthRecord.create({ pet: pet._id, owner: user.user._id, type: 'medication', title: 'Probiotic course', date: new Date() });
      await Reminder.create({ pet: pet._id, owner: user.user._id, kind: 'vaccination', title: 'Rabies annual', dueAt: new Date(Date.now() + 5 * 86_400_000) });
    });

    const dashboard = await user.http.get(`/pets/${pet._id}/care-dashboard`).expect(200);
    expect(dashboard.body.counters).toMatchObject({
      medicationRecords: 1,
      upcomingVaccines: 1,
      healthRecords: 1,
    });
    expect(dashboard.body.modules.waterCare.todayMl).toBe(350);
    expect(dashboard.body.modules.careLog.count).toBe(2);

    await user.http.delete(`/pets/${pet._id}/diary/${diary2.body._id}`).expect(204);
    const afterDelete = await user.http.get(`/pets/${pet._id}/diary`).expect(200);
    expect(afterDelete.body.items.map((d) => d._id)).toEqual([diary1.body._id]);
  });
});

describe('Shop Ingredient Finder Parity', () => {
  it('filters products by ingredient, excludeAllergen, productFocus, dietPreference, and hides pending approvals', async () => {
    const match = await api()
      .get('/shop/products?pet=dog&ingredient=salmon&productFocus=digestion&dietPreference=grain_free&excludeAllergen=chicken')
      .expect(200);
    expect(match.body.items.map((p) => p.slug)).toEqual(['salmon-oat-gut-formula']);
    expect(match.body.items[0].addons).toHaveLength(1);

    const excluded = await api().get('/shop/products?excludeAllergen=fish').expect(200);
    expect(excluded.body.items.map((p) => p.slug)).toEqual(['chicken-rice-puppy-kibble']);
  });
});

describe('Customer Parity Router (/api/v1)', () => {
  it('serves Paw Meal kitchens, meals, and requests', async () => {
    const kitchens = await api().get('/paw-meal/kitchens?city=Bengaluru').expect(200);
    expect(kitchens.body.items.map((k) => k.name)).toContain('Indiranagar Fresh Bowls');

    const meals = await api().get('/paw-meal/meals?petType=dog&ingredient=salmon').expect(200);
    expect(meals.body.items[0].name).toBe('Salmon & Pumpkin Gentle Bowl');

    const reqDoc = await user.http
      .post('/paw-meal/requests')
      .send({ petId: pet._id, kitchenId: kitchen._id, mealId: meal._id, frequency: 'weekly', deliveryAddress: '12th Main Indiranagar' })
      .expect(201);
    expect(reqDoc.body.code).toMatch(/^PM-/);

    const myMeals = await user.http.get('/paw-meal/requests').expect(200);
    expect(myMeals.body.total).toBe(1);
  });

  it('discovers Video Vet clinics and Pet Passport status', async () => {
    const vv = await user.http.get('/video-vet?city=Bengaluru').expect(200);
    expect(vv.body.hasPetPassport).toBe(true);
    expect(vv.body.items.some((v) => v.businessName === 'CarePaws Video Vet Clinic')).toBe(true);
  });

  it('records scoped Pet Sharing consent and aggregates My Requests', async () => {
    let booking;
    await tenantRun(async () => {
      booking = await Booking.create({
        code: 'BK-PARITY1',
        user: user.user._id,
        pet: pet._id,
        vendor: vetVendor._id,
        vendorOwner: vetVendor.owner,
        service: vetService._id,
        serviceSnapshot: { name: vetService.name, pricePaise: vetService.pricePaise, durationMin: 15, mode: 'at_store' },
        scheduledAt: new Date(Date.now() + 86_400_000),
        endsAt: new Date(Date.now() + 86_400_000 + 900_000),
      });
    });

    const consent = await user.http
      .post('/pet-sharing')
      .send({ petId: pet._id, bookingId: booking._id, scope: 'clinical_history', authorized: true, note: 'Allow vet access' })
      .expect(201);
    expect(consent.body).toMatchObject({ scope: 'clinical_history', authorized: true });

    const consents = await user.http.get('/pet-sharing').expect(200);
    expect(consents.body.total).toBe(1);

    const requests = await user.http.get('/my-requests').expect(200);
    expect(requests.body.kpis.careAppointments).toBeGreaterThanOrEqual(1);
    expect(requests.body.kpis.pawMealRequests).toBe(1);
    expect(requests.body.items.length).toBeGreaterThanOrEqual(2);
  });

  it('supports Gully Guardian 8-tab spots, schedules, water logs, verify-request, guardian-summary, and care-timeline', async () => {
    const spot = await user.http
      .post('/community-dogs/spots')
      .send({ dogId: communityDog._id, name: 'Corner Shade Bowl', area: 'Indiranagar 12th Main', spotType: 'water' })
      .expect(201);
    expect(spot.body.spotType).toBe('water');

    await user.http
      .post('/community-dogs/schedules')
      .send({ dogId: communityDog._id, spotId: spot.body._id, title: 'Morning Bowl & Kibble', timeSlot: '07:30 AM', days: ['daily'] })
      .expect(201);

    await user.http
      .post('/community-dogs/water-logs')
      .send({ dogId: communityDog._id, spotId: spot.body._id, amountMl: 1200, bowlCleaned: true, note: 'Fresh water refill' })
      .expect(201);

    const verify = await user.http
      .post('/community-dogs/verify-request')
      .send({ dogId: communityDog._id, careType: 'vaccination', summary: 'Anti-rabies camp certificate', authority: 'BBMP ABC' })
      .expect(201);
    expect(verify.body.status).toBe('pending');

    const summary = await user.http.get('/community-dogs/guardian-summary').expect(200);
    expect(summary.body.kpis).toMatchObject({
      dogs: 1,
      spots: 1,
      schedules: 1,
    });
    expect(summary.body.counts.waterLogs).toBe(1);
    expect(summary.body.counts.pendingVerifications).toBe(1);

    const timeline = await user.http.get('/community-dogs/care-timeline?category=watering').expect(200);
    expect(timeline.body.items[0]).toMatchObject({ kind: 'water_log', amountMl: 1200 });

    const allTimeline = await user.http.get('/community-dogs/care-timeline?category=all').expect(200);
    expect(allTimeline.body.total).toBe(2);
  });

  it('serves Animal Welfare home, Rescue referrals, Urgent Safety report, and Vendor application with 7-day provisionalGst', async () => {
    const referral = await user.http
      .post('/rescue/referrals')
      .send({ shelterId: shelter._id, animalName: 'Moti', species: 'dog', condition: 'Limping hind leg', urgency: 'high', city: 'Bengaluru' })
      .expect(201);
    expect(referral.body.code).toMatch(/^REF-/);

    const refs = await user.http.get('/rescue/referrals').expect(200);
    expect(refs.body.total).toBe(1);

    const welfare = await user.http.get('/welfare/home').expect(200);
    expect(welfare.body.stats).toMatchObject({
      activeShelters: 1,
      availableBeds: 7,
      referralsCount: 1,
      myReferralsCount: 1,
    });

    const urgent = await user.http
      .post('/safety/urgent')
      .send({ category: 'medical_emergency', severity: 'critical', title: 'Injured dog near metro', description: 'Needs immediate vet rescue', city: 'Bengaluru' })
      .expect(201);
    expect(urgent.body.code).toMatch(/^SAF-/);

    await user.http.post('/vendors/application').send({ businessName: 'No GST Biz', city: 'Bengaluru', submit: true }).expect(400);

    const appRes = await user.http
      .post('/vendors/application')
      .send({
        businessName: 'Paws & Care Studio',
        city: 'Bengaluru',
        categories: ['grooming', 'pet_store'],
        provisionalGst: true,
        step: 4,
        submit: true,
      })
      .expect(201);
    expect(appRes.body.provisionalGst).toBe(true);
    expect(appRes.body.provisionalGstExpiresAt).toBeTruthy();

    const fetchedApp = await user.http.get('/vendors/application').expect(200);
    expect(fetchedApp.body.application.businessName).toBe('Paws & Care Studio');
  });
});
