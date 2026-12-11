import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { authenticate, requireAdminPanel } from '../src/common/auth.js';
import { errorHandler, notFoundHandler } from '../src/common/error-handler.js';
import { AuditLog } from '../src/modules/audit/audit.model.js';
import { CareLog, CommunityDog } from '../src/modules/community-dogs/community-dog.model.js';
import { adminCommunityExtendedRouter, communityExtendedRouter } from '../src/modules/community/community-groups.routes.js';
import { resolveTenant } from '../src/modules/tenants/resolve-tenant.js';
import { createAdmin, signUpByPhone, startDb, stopDb, tenantRun } from './helpers.js';

const testApp = express();
testApp.use(express.json());
const v1 = express.Router();
v1.use(resolveTenant);
v1.use('/community', communityExtendedRouter);
v1.use('/admin/community', authenticate, requireAdminPanel, adminCommunityExtendedRouter);
testApp.use('/api/v1', v1);
testApp.use(notFoundHandler);
testApp.use(errorHandler);

function testApi(token, tenant) {
  const wrap = (method) => (path) => {
    let req = request(testApp)[method](`/api/v1${path}`);
    if (token) req = req.set('Authorization', `Bearer ${token}`);
    if (tenant) req = req.set('X-Tenant', tenant);
    return req;
  };
  return { get: wrap('get'), post: wrap('post'), patch: wrap('patch'), put: wrap('put'), delete: wrap('delete') };
}

const cust = (user, tenant) => testApi(user?.accessToken, tenant);

let asha, meera, admin, staff;
let publicGroupId, approvalGroupId, pendingMembershipId, blogDraftId, blogPubId, sanctionId;

const actions = () => tenantRun(async () => (await AuditLog.find().sort({ seq: 1 }).lean()).map((a) => a.action));

beforeAll(async () => {
  await startDb();
  asha = await signUpByPhone('Asha');
  meera = await signUpByPhone('Meera');
  admin = await createAdmin('admin');
  staff = await createAdmin('staff');
});

afterAll(stopDb);

describe('community groups & memberships', () => {
  it('blocks customers from admin community endpoints', async () => {
    await cust().post('/admin/community/groups').send({ slug: 'x', name: 'X' }).expect(401);
    await cust(asha).post('/admin/community/groups').send({ slug: 'x', name: 'X' }).expect(403);
    await cust(asha).get('/admin/community/sanctions').expect(403);
    await cust(asha).get('/admin/community/care-teams').expect(403);
  });

  it('creates public, approval, and archived groups and updates auto-rules', async () => {
    const pub = await cust(admin)
      .post('/admin/community/groups')
      .send({
        slug: 'blr-dog-parents',
        name: 'Bengaluru Dog Parents',
        city: 'Bengaluru',
        topic: 'dogs',
        description: 'Local care & walk meetups',
        visibility: 'public',
      })
      .expect(201);
    publicGroupId = pub.body._id;
    expect(pub.body.memberCount).toBe(0);

    // Duplicate slug rejected
    await cust(admin)
      .post('/admin/community/groups')
      .send({ slug: 'blr-dog-parents', name: 'Dup' })
      .expect(409);

    const appGroup = await cust(staff)
      .post('/admin/community/groups')
      .send({
        slug: 'indiranagar-cat-rescue',
        name: 'Indiranagar Cat Rescue',
        city: 'Bengaluru',
        topic: 'cats',
        visibility: 'approval',
      })
      .expect(201);
    approvalGroupId = appGroup.body._id;

    await cust(admin)
      .post('/admin/community/groups')
      .send({ slug: 'old-archived-group', name: 'Old Group', status: 'archived' })
      .expect(201);

    const rulesRes = await cust(admin)
      .put(`/admin/community/groups/${publicGroupId}/rules`)
      .send({ requirePostApproval: true, maxPostsPerDay: 5, blockedKeywords: ['Spam', 'SCAM'] })
      .expect(200);
    expect(rulesRes.body.rules).toEqual({
      requirePostApproval: true,
      maxPostsPerDay: 5,
      blockedKeywords: ['spam', 'scam'],
    });

    const patched = await cust(admin)
      .patch(`/admin/community/groups/${publicGroupId}`)
      .send({ description: 'Updated local care group' })
      .expect(200);
    expect(patched.body.description).toBe('Updated local care group');
    expect(patched.body.rules.maxPostsPerDay).toBe(5);
  });

  it('lists and filters active groups publicly and exposes caller membership', async () => {
    const all = await cust().get('/community/groups').expect(200);
    expect(all.body.total).toBe(2); // excludes archived

    const filtered = await cust().get('/community/groups?city=bengaluru&topic=cats&q=Indiranagar').expect(200);
    expect(filtered.body.total).toBe(1);
    expect(filtered.body.items[0].slug).toBe('indiranagar-cat-rescue');

    const detailAnon = await cust().get(`/community/groups/${publicGroupId}`).expect(200);
    expect(detailAnon.body.membershipStatus).toBeNull();
  });

  it('handles public group join/leave, idempotency, notification toggle, and accurate memberCount', async () => {
    await cust().post(`/community/groups/${publicGroupId}/join`).expect(401);

    const joined = await cust(asha).post(`/community/groups/${publicGroupId}/join`).expect(201);
    expect(joined.body.status).toBe('approved');

    // Re-joining is idempotent and does not double increment memberCount
    await cust(asha).post(`/community/groups/${publicGroupId}/join`).expect(200);

    const detail = await cust(asha).get(`/community/groups/${publicGroupId}`).expect(200);
    expect(detail.body.memberCount).toBe(1);
    expect(detail.body.membershipStatus).toBe('approved');

    // Toggle notifications explicitly and implicitly
    const muted = await cust(asha)
      .patch(`/community/groups/${publicGroupId}/notifications`)
      .send({ notificationsEnabled: false })
      .expect(200);
    expect(muted.body.notificationsEnabled).toBe(false);

    const toggled = await cust(asha)
      .patch(`/community/groups/${publicGroupId}/notifications`)
      .send({})
      .expect(200);
    expect(toggled.body.notificationsEnabled).toBe(true);

    // Meera joins and leaves -> memberCount goes 1 -> 2 -> 1
    await cust(meera).post(`/community/groups/${publicGroupId}/join`).expect(201);
    expect((await cust().get(`/community/groups/${publicGroupId}`).expect(200)).body.memberCount).toBe(2);

    await cust(meera).delete(`/community/groups/${publicGroupId}/membership`).expect(204);
    expect((await cust().get(`/community/groups/${publicGroupId}`).expect(200)).body.memberCount).toBe(1);
  });

  it('handles approval group workflow, admin membership review, and ban enforcement', async () => {
    const reqAsha = await cust(asha).post(`/community/groups/${approvalGroupId}/join`).expect(201);
    expect(reqAsha.body.status).toBe('pending');
    pendingMembershipId = reqAsha.body._id;

    // Pending join does not increment memberCount
    expect((await cust().get(`/community/groups/${approvalGroupId}`).expect(200)).body.memberCount).toBe(0);

    // Meera joins as pending and cancels without affecting memberCount
    await cust(meera).post(`/community/groups/${approvalGroupId}/join`).expect(201);
    await cust(meera).delete(`/community/groups/${approvalGroupId}/membership`).expect(204);
    expect((await cust().get(`/community/groups/${approvalGroupId}`).expect(200)).body.memberCount).toBe(0);

    const mine = await cust(asha).get('/community/memberships/mine').expect(200);
    expect(mine.body.total).toBe(2);
    expect(mine.body.items[0].group.name).toBeTruthy();

    const pendingList = await cust(admin).get(`/admin/community/groups/${approvalGroupId}/members?status=pending`).expect(200);
    expect(pendingList.body.total).toBe(1);

    // Approve -> memberCount becomes 1
    const approved = await cust(admin)
      .patch(`/admin/community/memberships/${pendingMembershipId}`)
      .send({ status: 'approved' })
      .expect(200);
    expect(approved.body.status).toBe('approved');
    expect((await cust().get(`/community/groups/${approvalGroupId}`).expect(200)).body.memberCount).toBe(1);

    // Ban -> memberCount decrements back to 0, user cannot delete ban or rejoin
    const banned = await cust(admin)
      .patch(`/admin/community/memberships/${pendingMembershipId}`)
      .send({ status: 'banned', reason: 'Harassment' })
      .expect(200);
    expect(banned.body.status).toBe('banned');
    expect((await cust().get(`/community/groups/${approvalGroupId}`).expect(200)).body.memberCount).toBe(0);

    await cust(asha).delete(`/community/groups/${approvalGroupId}/membership`).expect(403);
    await cust(asha).post(`/community/groups/${approvalGroupId}/join`).expect(403);
  });
});

describe('care blogs CRUD & visibility', () => {
  it('hides drafts from public and supports admin CRUD + filters', async () => {
    const draft = await cust(admin)
      .post('/admin/community/blogs')
      .send({
        slug: 'monsoon-paw-care',
        title: 'Monsoon Paw Care Guide',
        summary: 'Keep paws dry',
        body: 'Detailed guide for rainy season paw care.',
        category: 'grooming',
        tags: ['monsoon', 'paws'],
        status: 'draft',
      })
      .expect(201);
    blogDraftId = draft.body._id;

    const pub = await cust(admin)
      .post('/admin/community/blogs')
      .send({
        slug: 'summer-hydration-tips',
        title: 'Summer Hydration Tips',
        summary: 'Prevent heatstroke',
        body: 'Always carry fresh water on walks.',
        category: 'health',
        tags: ['summer', 'hydration'],
        status: 'published',
      })
      .expect(201);
    blogPubId = pub.body._id;
    expect(pub.body.publishedAt).toBeTruthy();

    // Public only sees published
    const pubList = await cust().get('/community/blogs').expect(200);
    expect(pubList.body.total).toBe(1);
    expect(pubList.body.items[0].slug).toBe('summer-hydration-tips');

    expect((await cust().get('/community/blogs?category=health&tag=hydration&q=water').expect(200)).body.total).toBe(1);
    expect((await cust().get('/community/blogs?tag=monsoon').expect(200)).body.total).toBe(0);

    await cust().get('/community/blogs/summer-hydration-tips').expect(200);
    await cust().get('/community/blogs/monsoon-paw-care').expect(404);

    // Admin sees both
    expect((await cust(admin).get('/admin/community/blogs').expect(200)).body.total).toBe(2);

    // Publish draft via PATCH
    const publishedDraft = await cust(admin)
      .patch(`/admin/community/blogs/${blogDraftId}`)
      .send({ status: 'published' })
      .expect(200);
    expect(publishedDraft.body.publishedAt).toBeTruthy();
    await cust().get('/community/blogs/monsoon-paw-care').expect(200);

    // Delete blog
    await cust(admin).delete(`/admin/community/blogs/${blogPubId}`).expect(204);
    await cust().get('/community/blogs/summer-hydration-tips').expect(404);
  });
});

describe('admin care teams & care activity oversight', () => {
  it('lists care teams with populated users and care activity logs with filters', async () => {
    const { dogBlr, dogMum } = await tenantRun(async () => {
      const d1 = await CommunityDog.create({
        identifier: 'CD-TEST1',
        name: 'Bruno',
        area: 'Indiranagar 12th Main',
        city: 'Bengaluru',
        location: { type: 'Point', coordinates: [77.64, 12.97] },
        createdBy: asha.user._id,
        caregivers: [asha.user._id, meera.user._id],
        careTeam: [
          { user: asha.user._id, role: 'primary', title: 'Morning feeder' },
          { user: meera.user._id, role: 'co_caregiver', title: 'Evening walker' },
        ],
      });
      const d2 = await CommunityDog.create({
        identifier: 'CD-TEST2',
        name: 'Rocky',
        area: 'Bandra West',
        city: 'Mumbai',
        location: { type: 'Point', coordinates: [72.83, 19.06] },
        createdBy: meera.user._id,
        caregivers: [meera.user._id],
        careTeam: [{ user: meera.user._id, role: 'primary' }],
      });
      await CareLog.create([
        { dog: d1._id, by: asha.user._id, type: 'fed', note: 'Morning kibble', byRole: 'primary' },
        { dog: d1._id, by: meera.user._id, type: 'vaccinated', note: 'Annual booster', byRole: 'co_caregiver' },
        { dog: d2._id, by: meera.user._id, type: 'fed', note: 'Dinner', byRole: 'primary' },
      ]);
      return { dogBlr: d1, dogMum: d2 };
    });

    const teamsAll = await cust(staff).get('/admin/community/care-teams').expect(200);
    expect(teamsAll.body.total).toBe(2);
    expect(teamsAll.body.items[0].careTeam[0].user.name).toBeTruthy();

    const teamsBlr = await cust(staff).get('/admin/community/care-teams?city=Bengaluru').expect(200);
    expect(teamsBlr.body.total).toBe(1);
    expect(teamsBlr.body.items[0].name).toBe('Bruno');

    const teamsTerritory = await cust(staff).get('/admin/community/care-teams?territory=Bandra').expect(200);
    expect(teamsTerritory.body.total).toBe(1);
    expect(teamsTerritory.body.items[0]._id).toBe(String(dogMum._id));

    const activityAll = await cust(staff).get('/admin/community/care-activity').expect(200);
    expect(activityAll.body.total).toBe(3);
    expect(activityAll.body.items[0].dog.name).toBeTruthy();
    expect(activityAll.body.items[0].by.name).toBeTruthy();

    const activityFiltered = await cust(staff)
      .get(`/admin/community/care-activity?type=vaccinated&dogId=${dogBlr._id}`)
      .expect(200);
    expect(activityFiltered.body.total).toBe(1);
    expect(activityFiltered.body.items[0].note).toBe('Annual booster');
  });
});

describe('community sanctions & tenant isolation', () => {
  it('issues sanctions, blocks banned user from joining groups, lifts sanction, and records audits', async () => {
    // Reason is required
    await cust(admin).post('/admin/community/sanctions').send({ userId: meera.user._id, kind: 'ban' }).expect(400);

    const issued = await cust(admin)
      .post('/admin/community/sanctions')
      .send({ userId: meera.user._id, kind: 'ban', reason: 'Repeated spam posts' })
      .expect(201);
    sanctionId = issued.body._id;
    expect(issued.body.active).toBe(true);

    const list = await cust(admin)
      .get(`/admin/community/sanctions?user=${meera.user._id}&active=true&kind=ban`)
      .expect(200);
    expect(list.body.total).toBe(1);

    // Banned user cannot join public group
    await cust(meera).post(`/community/groups/${publicGroupId}/join`).expect(403);

    // Lift sanction
    const lifted = await cust(admin)
      .post(`/admin/community/sanctions/${sanctionId}/lift`)
      .send({ reason: 'Appeal accepted' })
      .expect(200);
    expect(lifted.body.active).toBe(false);
    expect(lifted.body.liftedBy).toBe(admin.user._id);
    expect(lifted.body.liftedAt).toBeTruthy();
    expect(lifted.body.liftReason).toBe('Appeal accepted');

    // Lifting already lifted sanction fails with 409
    await cust(admin)
      .post(`/admin/community/sanctions/${sanctionId}/lift`)
      .send({ reason: 'Again' })
      .expect(409);

    // Now Meera can join the public group
    await cust(meera).post(`/community/groups/${publicGroupId}/join`).expect(201);

    // Audit trail check
    const logged = await actions();
    expect(logged).toEqual(
      expect.arrayContaining([
        'community_group.create',
        'community_group.rules',
        'community_group.update',
        'community_membership.review',
        'care_blog.create',
        'care_blog.update',
        'care_blog.delete',
        'community_sanction.issue',
        'community_sanction.lift',
      ]),
    );
  });

  it('enforces tenant isolation across groups, blogs, and tokens', async () => {
    // Nurvia token rejected on store-b
    await cust(asha, 'store-b').get('/community/groups').expect(401);
    // Store-b public queries do not see nurvia groups or blogs
    const storeBGroups = await cust(null, 'store-b').get('/community/groups').expect(200);
    expect(storeBGroups.body.total).toBe(0);
    const storeBBlogs = await cust(null, 'store-b').get('/community/blogs').expect(200);
    expect(storeBBlogs.body.total).toBe(0);
  });
});
