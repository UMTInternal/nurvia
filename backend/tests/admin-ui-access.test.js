import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Plan } from '../src/modules/plans/plan.model.js';
import { createAdmin, signUpByPhone, startDb, stopDb, tenantRun } from './helpers.js';

let superAdmin, admin, staff, asha, tenantPlan;

beforeAll(async () => {
  await startDb();
  superAdmin = await createAdmin('super_admin');
  admin = await createAdmin('admin');
  staff = await createAdmin('staff');
  asha = await signUpByPhone('Asha');
  tenantPlan = await tenantRun(() => Plan.create({ code: 'white-label', name: 'White label', audience: 'tenant', monthlyPricePaise: 100000, yearlyPricePaise: 1000000 }));
});
afterAll(stopDb);

describe('customer detail page', () => {
  it('returns pets, bookingCount and vendor, and suspends and reactivates with a reason', async () => {
    const res = await staff.http.get(`/admin/users/${asha.user._id}`).expect(200);
    expect(res.body).toMatchObject({ name: 'Asha', status: 'active', bookingCount: 0 });
    expect(res.body.pets).toEqual([]);
    expect(res.body).not.toHaveProperty('passwordHash');
    await staff.http.patch(`/admin/users/${asha.user._id}/status`).send({ status: 'suspended', reason: 'spam' }).expect(403);
    await admin.http.patch(`/admin/users/${asha.user._id}/status`).send({ status: 'suspended' }).expect(400);
    const sus = await admin.http.patch(`/admin/users/${asha.user._id}/status`).send({ status: 'suspended', reason: 'spam' }).expect(200);
    expect(sus.body).toMatchObject({ status: 'suspended', statusReason: 'spam' });
    await admin.http.patch(`/admin/users/${asha.user._id}/status`).send({ status: 'active', reason: 'resolved' }).expect(200);
  });
});

describe('staff page', () => {
  let created;
  it('lists by role, creates staff and edits roles and permissions', async () => {
    const list = await admin.http.get('/admin/users?role=staff').expect(200);
    expect(list.body.items.length).toBeGreaterThan(0);
    expect(list.body.items[0]).toHaveProperty('roles');
    expect(list.body).toHaveProperty('pages');
    await staff.http.post('/admin/users/staff').send({ name: 'N', email: 'n1@nurvia.test', password: 'a long password 123' }).expect(403);
    const made = await admin.http.post('/admin/users/staff').send({ name: 'Nia', email: 'nia@nurvia.test', password: 'a long password 123' }).expect(201);
    created = made.body;
    expect(created.roles).toContain('staff');
    const roles = await admin.http.put(`/admin/users/${created._id}/roles`).send({ panelRoles: ['staff'], permissions: ['finance.manage'] }).expect(200);
    expect(roles.body.permissions).toEqual(['finance.manage']);
    const detail = await admin.http.get(`/admin/users/${created._id}`).expect(200);
    expect(detail.body.permissions).toEqual(['finance.manage']);
    await staff.http.put(`/admin/users/${created._id}/roles`).send({ panelRoles: ['staff'] }).expect(403);
  });

  it('only a super admin grants admin or super_admin', async () => {
    await admin.http.post('/admin/users/staff').send({ name: 'A', email: 'a2@nurvia.test', password: 'a long password 123', role: 'admin' }).expect(403);
    await admin.http.put(`/admin/users/${created._id}/roles`).send({ panelRoles: ['super_admin'] }).expect(403);
    await admin.http.put(`/admin/users/${created._id}/roles`).send({ panelRoles: ['admin'] }).expect(403);
    const ok = await superAdmin.http.put(`/admin/users/${created._id}/roles`).send({ panelRoles: ['admin'] }).expect(200);
    expect(ok.body.roles).toContain('admin');
    await superAdmin.http.post('/admin/users/staff').send({ name: 'B', email: 'b3@nurvia.test', password: 'a long password 123', role: 'admin' }).expect(201);
  });
});

describe('tenants page', () => {
  it('lists, creates, patches and sets a subscription; closed to plain admin and staff', async () => {
    await admin.http.get('/admin/tenants').expect(403);
    await staff.http.get('/admin/tenants').expect(403);
    const made = await superAdmin.http.post('/admin/tenants').send({ slug: 'pet-co', name: 'Pet Co', domains: ['petco.test'] }).expect(201);
    const list = await superAdmin.http.get('/admin/tenants').expect(200);
    const row = list.body.find((t) => t.slug === 'pet-co');
    expect(row).toMatchObject({ name: 'Pet Co', status: 'active', domains: ['petco.test'] });
    const patched = await superAdmin.http.patch(`/admin/tenants/${made.body._id}`).send({ status: 'suspended', name: 'Pet Co 2' }).expect(200);
    expect(patched.body).toMatchObject({ status: 'suspended', name: 'Pet Co 2' });
    await admin.http.patch(`/admin/tenants/${made.body._id}`).send({ status: 'active' }).expect(403);
    await admin.http.put(`/admin/tenants/${made.body._id}/subscription`).send({ planId: String(tenantPlan._id), reason: 'sold' }).expect(403);
    await superAdmin.http.put(`/admin/tenants/${made.body._id}/subscription`).send({ planId: String(tenantPlan._id) }).expect(400);
    const sub = await superAdmin.http.put(`/admin/tenants/${made.body._id}/subscription`).send({ planId: String(tenantPlan._id), status: 'trial', reason: 'sold' }).expect(200);
    expect(sub.body.subscription).toMatchObject({ status: 'trial' });
    const plans = await superAdmin.http.get('/admin/plans').expect(200);
    expect(plans.body.find((p) => p.audience === 'tenant')).toHaveProperty('name');
  });
});

describe('report targets', () => {
  it('accepts user as a report target filter', async () => {
    await staff.http.get('/admin/reports?targetType=user').expect(200);
  });
});
