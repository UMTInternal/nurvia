import { Router } from 'express';
import { z } from 'zod';
import { authenticate, optionalAuth, requirePermission } from '../../common/auth.js';
import { badRequest, conflict, forbidden, notFound } from '../../common/errors.js';
import { paginate } from '../../common/paginate.js';
import { PERMISSIONS } from '../../common/roles.js';
import { escapeRegex, objectId, pageQuery, partialShape, queryBool, validate } from '../../common/validate.js';
import { apiDoc } from '../../docs/api-doc.js';
import { audit } from '../audit/audit.model.js';
import { CARE_LOG_TYPES, CareLog, CommunityDog } from '../community-dogs/community-dog.model.js';
import { User } from '../users/user.model.js';
import {
  BLOG_STATUSES,
  CareBlog,
  CommunityGroup,
  CommunitySanction,
  GROUP_STATUSES,
  GROUP_VISIBILITIES,
  GroupMembership,
  MEMBERSHIP_ROLES,
  MEMBERSHIP_STATUSES,
  SANCTION_KINDS,
} from './community-extended.model.js';

const AUTHOR = { path: 'author', select: 'name avatarUrl' };
const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9-]+$/, 'Slug must contain only lowercase letters, numbers, and hyphens');

const rulesSchema = z.object({
  requirePostApproval: z.boolean().optional(),
  maxPostsPerDay: z.number().int().min(1).max(100).optional(),
  blockedKeywords: z.array(z.string().trim().toLowerCase().min(1).max(60)).max(200).optional(),
});

function buildRegex(value, exact = false) {
  const escaped = escapeRegex(value);
  return new RegExp(exact ? `^${escaped}$` : escaped, 'i');
}

async function hasActiveBan(userId) {
  const now = new Date();
  return Boolean(
    await CommunitySanction.exists({
      user: userId,
      kind: 'ban',
      active: true,
      $or: [{ expiresAt: null }, { expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }],
    }),
  );
}

function applyRules(group, rules) {
  if (!rules) return;
  if (rules.requirePostApproval !== undefined) group.rules.requirePostApproval = rules.requirePostApproval;
  if (rules.maxPostsPerDay !== undefined) group.rules.maxPostsPerDay = rules.maxPostsPerDay;
  if (rules.blockedKeywords !== undefined) group.rules.blockedKeywords = rules.blockedKeywords;
}

// ---- Customer / Public Community Extended Router (mounted at /api/v1/community) ----

export const communityExtendedRouter = Router();

communityExtendedRouter.get(
  '/groups',
  apiDoc({ summary: 'List active community groups' }),
  optionalAuth,
  validate({
    query: {
      ...pageQuery,
      city: z.string().trim().max(80).optional(),
      topic: z.string().trim().max(80).optional(),
      q: z.string().trim().max(100).optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, city, topic, q } = req.valid.query;
    const filter = {
      status: 'active',
      ...(city && { city: buildRegex(city, true) }),
      ...(topic && { topic: buildRegex(topic, true) }),
      ...(q && { $or: [{ name: buildRegex(q) }, { description: buildRegex(q) }, { topic: buildRegex(q) }] }),
    };
    res.json(await paginate(CommunityGroup, filter, { page, limit, sort: { memberCount: -1, createdAt: -1 } }));
  },
);

communityExtendedRouter.get(
  '/groups/:id',
  apiDoc({ summary: 'Get community group details and caller membership status' }),
  optionalAuth,
  validate(),
  async (req, res) => {
    const group = await CommunityGroup.findOne({ _id: req.valid.params.id, status: 'active' }).lean();
    if (!group) throw notFound('Group');
    const membership = req.user ? await GroupMembership.findOne({ group: group._id, user: req.user._id }).lean() : null;
    res.json({ ...group, membership: membership ?? null, membershipStatus: membership?.status ?? null });
  },
);

communityExtendedRouter.post(
  '/groups/:id/join',
  apiDoc({ summary: 'Join a community group or request approval' }),
  authenticate,
  validate(),
  async (req, res) => {
    if (await hasActiveBan(req.user._id)) throw forbidden('You are banned from participating in community groups');

    const group = await CommunityGroup.findOne({ _id: req.valid.params.id, status: 'active' });
    if (!group) throw notFound('Group');

    const existing = await GroupMembership.findOne({ group: group._id, user: req.user._id });
    if (existing?.status === 'banned') throw forbidden('You are banned from this group');

    const targetStatus = group.visibility === 'public' ? 'approved' : 'pending';
    if (existing) {
      if (existing.status === 'approved' || existing.status === targetStatus) {
        return res.json(existing);
      }
      const wasApproved = existing.status === 'approved';
      existing.status = targetStatus;
      existing.reviewedBy = undefined;
      existing.reviewedAt = undefined;
      await existing.save();
      if (!wasApproved && targetStatus === 'approved') {
        await CommunityGroup.updateOne({ _id: group._id }, { $inc: { memberCount: 1 } });
      }
      return res.json(existing);
    }

    const membership = await GroupMembership.create({ group: group._id, user: req.user._id, status: targetStatus });
    if (targetStatus === 'approved') {
      await CommunityGroup.updateOne({ _id: group._id }, { $inc: { memberCount: 1 } });
    }
    res.status(201).json(membership);
  },
);

communityExtendedRouter.delete(
  '/groups/:id/membership',
  apiDoc({ summary: 'Leave a community group or cancel a pending join request' }),
  authenticate,
  validate(),
  async (req, res) => {
    const existing = await GroupMembership.findOne({ group: req.valid.params.id, user: req.user._id });
    if (!existing) throw notFound('Membership');
    if (existing.status === 'banned') throw forbidden('Banned memberships cannot be removed by the user');

    await GroupMembership.deleteOne({ _id: existing._id });
    if (existing.status === 'approved') {
      await CommunityGroup.updateOne({ _id: existing.group, memberCount: { $gt: 0 } }, { $inc: { memberCount: -1 } });
    }
    res.status(204).end();
  },
);

communityExtendedRouter.patch(
  '/groups/:id/notifications',
  apiDoc({ summary: 'Toggle notification preferences for a group membership' }),
  authenticate,
  validate({ body: { notificationsEnabled: z.boolean().optional() } }),
  async (req, res) => {
    const membership = await GroupMembership.findOne({ group: req.valid.params.id, user: req.user._id });
    if (!membership) throw notFound('Membership');
    membership.notificationsEnabled = req.valid.body.notificationsEnabled ?? !membership.notificationsEnabled;
    await membership.save();
    res.json(membership);
  },
);

communityExtendedRouter.get(
  '/memberships/mine',
  apiDoc({ summary: 'List caller group memberships' }),
  authenticate,
  validate({ query: { ...pageQuery, status: z.enum(MEMBERSHIP_STATUSES).optional() } }),
  async (req, res) => {
    const { page, limit, status } = req.valid.query;
    const filter = { user: req.user._id, ...(status && { status }) };
    res.json(
      await paginate(GroupMembership, filter, {
        page,
        limit,
        sort: { createdAt: -1 },
        populate: { path: 'group', select: 'slug name city topic description coverUrl visibility memberCount status' },
      }),
    );
  },
);

communityExtendedRouter.get(
  '/blogs',
  apiDoc({ summary: 'List published care blogs' }),
  optionalAuth,
  validate({
    query: {
      ...pageQuery,
      category: z.string().trim().max(80).optional(),
      tag: z.string().trim().max(50).optional(),
      q: z.string().trim().max(100).optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, category, tag, q } = req.valid.query;
    const filter = {
      status: 'published',
      ...(category && { category: buildRegex(category, true) }),
      ...(tag && { tags: tag.toLowerCase() }),
      ...(q && { $or: [{ title: buildRegex(q) }, { summary: buildRegex(q) }, { body: buildRegex(q) }, { tags: buildRegex(q) }] }),
    };
    res.json(await paginate(CareBlog, filter, { page, limit, sort: { publishedAt: -1, createdAt: -1 }, populate: AUTHOR }));
  },
);

communityExtendedRouter.get(
  '/blogs/:slug',
  apiDoc({ summary: 'Get a published care blog by slug' }),
  optionalAuth,
  validate({ params: { slug: slugSchema.min(1).max(140) } }),
  async (req, res) => {
    const blog = await CareBlog.findOne({ slug: req.valid.params.slug, status: 'published' }).populate(AUTHOR).lean();
    if (!blog) throw notFound('Blog');
    res.json(blog);
  },
);

// ---- Admin Community Extended Router (mounted under /api/v1/admin/community) ----

export const adminCommunityExtendedRouter = Router();
adminCommunityExtendedRouter.use(requirePermission(PERMISSIONS.CONTENT_MODERATE));

const groupBody = {
  slug: slugSchema.min(2).max(100),
  name: z.string().trim().min(2).max(120),
  city: z.string().trim().max(80).optional(),
  topic: z.string().trim().max(80).optional(),
  description: z.string().trim().max(2000).optional(),
  coverUrl: z.string().trim().max(500).optional(),
  visibility: z.enum(GROUP_VISIBILITIES).default('public'),
  status: z.enum(GROUP_STATUSES).default('active'),
  rules: rulesSchema.optional(),
};

adminCommunityExtendedRouter.get(
  '/groups',
  apiDoc({ summary: 'Admin list community groups' }),
  validate({
    query: {
      ...pageQuery,
      status: z.enum(GROUP_STATUSES).optional(),
      visibility: z.enum(GROUP_VISIBILITIES).optional(),
      city: z.string().trim().max(80).optional(),
      topic: z.string().trim().max(80).optional(),
      q: z.string().trim().max(100).optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, status, visibility, city, topic, q } = req.valid.query;
    const filter = {
      ...(status && { status }),
      ...(visibility && { visibility }),
      ...(city && { city: buildRegex(city, true) }),
      ...(topic && { topic: buildRegex(topic, true) }),
      ...(q && { $or: [{ name: buildRegex(q) }, { slug: buildRegex(q) }, { description: buildRegex(q) }] }),
    };
    res.json(await paginate(CommunityGroup, filter, { page, limit, sort: { createdAt: -1 }, populate: { path: 'createdBy', select: 'name email' } }));
  },
);

adminCommunityExtendedRouter.post(
  '/groups',
  apiDoc({ summary: 'Create a community group' }),
  validate({ body: groupBody }),
  async (req, res) => {
    const group = await CommunityGroup.create({ ...req.valid.body, createdBy: req.user._id });
    await audit(req, 'community_group.create', { type: 'community_group', id: group._id }, { meta: { slug: group.slug, visibility: group.visibility } });
    res.status(201).json(group);
  },
);

adminCommunityExtendedRouter.patch(
  '/groups/:id',
  apiDoc({ summary: 'Update a community group' }),
  validate({ body: partialShape(groupBody) }),
  async (req, res) => {
    if (Object.keys(req.valid.body).length === 0) throw badRequest('Provide at least one field to update');
    const group = await CommunityGroup.findById(req.valid.params.id);
    if (!group) throw notFound('Group');
    const { rules, ...rest } = req.valid.body;
    group.set(rest);
    applyRules(group, rules);
    await group.save();
    await audit(req, 'community_group.update', { type: 'community_group', id: group._id }, { meta: { fields: Object.keys(req.valid.body) } });
    res.json(group);
  },
);

adminCommunityExtendedRouter.put(
  '/groups/:id/rules',
  apiDoc({ summary: 'Update community group auto-moderation rules' }),
  validate({
    body: {
      requirePostApproval: z.boolean().optional(),
      maxPostsPerDay: z.number().int().min(1).max(100).optional(),
      blockedKeywords: z.array(z.string().trim().toLowerCase().min(1).max(60)).max(200).optional(),
    },
  }),
  async (req, res) => {
    if (Object.keys(req.valid.body).length === 0) throw badRequest('Provide at least one rule field');
    const group = await CommunityGroup.findById(req.valid.params.id);
    if (!group) throw notFound('Group');
    applyRules(group, req.valid.body);
    await group.save();
    await audit(req, 'community_group.rules', { type: 'community_group', id: group._id }, { meta: { rules: group.rules } });
    res.json(group);
  },
);

adminCommunityExtendedRouter.get(
  '/groups/:id/members',
  apiDoc({ summary: 'List members of a community group' }),
  validate({ query: { ...pageQuery, status: z.enum(MEMBERSHIP_STATUSES).optional() } }),
  async (req, res) => {
    if (!(await CommunityGroup.exists({ _id: req.valid.params.id }))) throw notFound('Group');
    const { page, limit, status } = req.valid.query;
    const filter = { group: req.valid.params.id, ...(status && { status }) };
    res.json(
      await paginate(GroupMembership, filter, {
        page,
        limit,
        sort: { createdAt: -1 },
        populate: [
          { path: 'user', select: 'name phone email avatarUrl' },
          { path: 'reviewedBy', select: 'name email' },
        ],
      }),
    );
  },
);

adminCommunityExtendedRouter.patch(
  '/memberships/:id',
  apiDoc({ summary: 'Approve, reject, or ban a community group membership' }),
  validate({
    body: {
      status: z.enum(['approved', 'rejected', 'banned']),
      role: z.enum(MEMBERSHIP_ROLES).optional(),
      reason: z.string().trim().max(500).optional(),
    },
  }),
  async (req, res) => {
    const { status, role, reason } = req.valid.body;
    const membership = await GroupMembership.findById(req.valid.params.id);
    if (!membership) throw notFound('Membership');

    const previous = membership.status;
    membership.status = status;
    if (role) membership.role = role;
    membership.reviewedBy = req.user._id;
    membership.reviewedAt = new Date();
    await membership.save();

    if (previous !== 'approved' && status === 'approved') {
      await CommunityGroup.updateOne({ _id: membership.group }, { $inc: { memberCount: 1 } });
    } else if (previous === 'approved' && status !== 'approved') {
      await CommunityGroup.updateOne({ _id: membership.group, memberCount: { $gt: 0 } }, { $inc: { memberCount: -1 } });
    }

    await audit(req, 'community_membership.review', { type: 'community_membership', id: membership._id }, {
      reason,
      meta: { group: membership.group, user: membership.user, previous, status },
    });
    res.json(membership);
  },
);

const blogBody = {
  slug: slugSchema.min(2).max(140),
  title: z.string().trim().min(2).max(200),
  summary: z.string().trim().max(500).optional(),
  body: z.string().trim().min(1).max(50000),
  category: z.string().trim().max(80).optional(),
  coverUrl: z.string().trim().max(500).optional(),
  tags: z.array(z.string().trim().toLowerCase().min(1).max(50)).max(20).optional(),
  status: z.enum(BLOG_STATUSES).default('draft'),
};

adminCommunityExtendedRouter.get(
  '/blogs',
  apiDoc({ summary: 'Admin list care blogs' }),
  validate({
    query: {
      ...pageQuery,
      status: z.enum(BLOG_STATUSES).optional(),
      category: z.string().trim().max(80).optional(),
      tag: z.string().trim().max(50).optional(),
      q: z.string().trim().max(100).optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, status, category, tag, q } = req.valid.query;
    const filter = {
      ...(status && { status }),
      ...(category && { category: buildRegex(category, true) }),
      ...(tag && { tags: tag.toLowerCase() }),
      ...(q && { $or: [{ title: buildRegex(q) }, { slug: buildRegex(q) }, { summary: buildRegex(q) }] }),
    };
    res.json(await paginate(CareBlog, filter, { page, limit, sort: { createdAt: -1 }, populate: { path: 'author', select: 'name email' } }));
  },
);

adminCommunityExtendedRouter.post(
  '/blogs',
  apiDoc({ summary: 'Create a care blog' }),
  validate({ body: blogBody }),
  async (req, res) => {
    const blog = await CareBlog.create({
      ...req.valid.body,
      author: req.user._id,
      ...(req.valid.body.status === 'published' && { publishedAt: new Date() }),
    });
    await audit(req, 'care_blog.create', { type: 'care_blog', id: blog._id }, { meta: { slug: blog.slug, status: blog.status } });
    res.status(201).json(blog);
  },
);

adminCommunityExtendedRouter.patch(
  '/blogs/:id',
  apiDoc({ summary: 'Update a care blog' }),
  validate({ body: partialShape(blogBody) }),
  async (req, res) => {
    if (Object.keys(req.valid.body).length === 0) throw badRequest('Provide at least one field to update');
    const blog = await CareBlog.findById(req.valid.params.id);
    if (!blog) throw notFound('Blog');
    const previousStatus = blog.status;
    blog.set(req.valid.body);
    if (req.valid.body.status === 'published' && !blog.publishedAt) blog.publishedAt = new Date();
    await blog.save();
    await audit(req, 'care_blog.update', { type: 'care_blog', id: blog._id }, {
      meta: { fields: Object.keys(req.valid.body), previousStatus, status: blog.status },
    });
    res.json(blog);
  },
);

adminCommunityExtendedRouter.delete(
  '/blogs/:id',
  apiDoc({ summary: 'Delete a care blog' }),
  validate(),
  async (req, res) => {
    const blog = await CareBlog.findByIdAndDelete(req.valid.params.id);
    if (!blog) throw notFound('Blog');
    await audit(req, 'care_blog.delete', { type: 'care_blog', id: blog._id }, { meta: { slug: blog.slug } });
    res.status(204).end();
  },
);

adminCommunityExtendedRouter.get(
  '/care-teams',
  apiDoc({ summary: 'Cross-dog oversight of community dog care teams' }),
  validate({
    query: {
      ...pageQuery,
      city: z.string().trim().max(80).optional(),
      territory: z.string().trim().max(160).optional(),
      area: z.string().trim().max(160).optional(),
      q: z.string().trim().max(100).optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, city, territory, area, q } = req.valid.query;
    const and = [{ draft: { $ne: true } }];
    if (city) and.push({ city: buildRegex(city, true) });
    if (area) and.push({ area: buildRegex(area) });
    if (territory) and.push({ $or: [{ area: buildRegex(territory) }, { city: buildRegex(territory) }] });
    if (q) {
      const rx = buildRegex(q);
      and.push({ $or: [{ name: rx }, { identifier: rx }, { area: rx }, { city: rx }] });
    }
    const filter = and.length === 1 ? and[0] : { $and: and };
    res.json(
      await paginate(CommunityDog, filter, {
        page,
        limit,
        sort: { lastLogAt: -1, createdAt: -1 },
        populate: [
          { path: 'careTeam.user', select: 'name phone email avatarUrl' },
          { path: 'createdBy', select: 'name phone email' },
        ],
      }),
    );
  },
);

adminCommunityExtendedRouter.get(
  '/care-activity',
  apiDoc({ summary: 'List recent community dog care activity logs' }),
  validate({
    query: {
      ...pageQuery,
      type: z.enum(CARE_LOG_TYPES).optional(),
      dogId: objectId.optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, type, dogId } = req.valid.query;
    const filter = { ...(type && { type }), ...(dogId && { dog: dogId }) };
    res.json(
      await paginate(CareLog, filter, {
        page,
        limit,
        sort: { at: -1, createdAt: -1 },
        populate: [
          { path: 'dog', select: 'identifier name area city currentStatus' },
          { path: 'by', select: 'name phone email avatarUrl' },
        ],
      }),
    );
  },
);

adminCommunityExtendedRouter.get(
  '/sanctions',
  apiDoc({ summary: 'List community sanctions' }),
  validate({
    query: {
      ...pageQuery,
      user: objectId.optional(),
      active: queryBool.optional(),
      kind: z.enum(SANCTION_KINDS).optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, user, active, kind } = req.valid.query;
    const filter = {
      ...(user && { user }),
      ...(active !== undefined && { active }),
      ...(kind && { kind }),
    };
    res.json(
      await paginate(CommunitySanction, filter, {
        page,
        limit,
        sort: { createdAt: -1 },
        populate: [
          { path: 'user', select: 'name phone email' },
          { path: 'issuedBy', select: 'name email' },
          { path: 'liftedBy', select: 'name email' },
        ],
      }),
    );
  },
);

adminCommunityExtendedRouter.post(
  '/sanctions',
  apiDoc({ summary: 'Issue a community sanction (warning, mute, or ban)' }),
  validate({
    body: {
      userId: objectId,
      kind: z.enum(SANCTION_KINDS),
      reason: z.string().trim().min(1).max(500),
      expiresAt: z.coerce.date().optional(),
    },
  }),
  async (req, res) => {
    const { userId, kind, reason, expiresAt } = req.valid.body;
    const targetUser = await User.findById(userId).select('_id').lean();
    if (!targetUser) throw notFound('User');
    if (expiresAt && expiresAt <= new Date()) throw badRequest('expiresAt must be in the future');

    const sanction = await CommunitySanction.create({
      user: userId,
      kind,
      reason,
      ...(expiresAt && { expiresAt }),
      active: true,
      issuedBy: req.user._id,
    });
    await audit(req, 'community_sanction.issue', { type: 'community_sanction', id: sanction._id }, {
      reason,
      meta: { userId, kind, ...(expiresAt && { expiresAt }) },
    });
    res.status(201).json(sanction);
  },
);

adminCommunityExtendedRouter.post(
  '/sanctions/:id/lift',
  apiDoc({ summary: 'Lift an active community sanction' }),
  validate({ body: { reason: z.string().trim().min(1).max(500) } }),
  async (req, res) => {
    const sanction = await CommunitySanction.findById(req.valid.params.id);
    if (!sanction) throw notFound('Sanction');
    if (!sanction.active) throw conflict('Sanction is already lifted');

    sanction.active = false;
    sanction.liftedBy = req.user._id;
    sanction.liftedAt = new Date();
    sanction.liftReason = req.valid.body.reason;
    await sanction.save();

    await audit(req, 'community_sanction.lift', { type: 'community_sanction', id: sanction._id }, {
      reason: req.valid.body.reason,
      meta: { userId: sanction.user, kind: sanction.kind },
    });
    res.json(sanction);
  },
);
