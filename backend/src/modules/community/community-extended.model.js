import mongoose from 'mongoose';
import { tenantPlugin } from '../../common/tenancy.js';

const { ObjectId } = mongoose.Schema.Types;

export const GROUP_VISIBILITIES = ['public', 'approval'];
export const GROUP_STATUSES = ['active', 'archived'];
export const MEMBERSHIP_ROLES = ['member', 'moderator'];
export const MEMBERSHIP_STATUSES = ['pending', 'approved', 'rejected', 'banned'];
export const BLOG_STATUSES = ['draft', 'published', 'archived'];
export const SANCTION_KINDS = ['warning', 'mute', 'ban'];

const communityGroupSchema = new mongoose.Schema(
  {
    slug: { type: String, required: true, lowercase: true, trim: true, maxlength: 100 },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    city: { type: String, trim: true, maxlength: 80 },
    topic: { type: String, trim: true, maxlength: 80 },
    description: { type: String, trim: true, maxlength: 2000 },
    coverUrl: { type: String, trim: true, maxlength: 500 },
    visibility: { type: String, enum: GROUP_VISIBILITIES, default: 'public' },
    rules: {
      requirePostApproval: { type: Boolean, default: false },
      maxPostsPerDay: { type: Number, min: 1, default: 10 },
      blockedKeywords: [{ type: String, trim: true, lowercase: true }],
    },
    memberCount: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: GROUP_STATUSES, default: 'active' },
    createdBy: { type: ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
communityGroupSchema.plugin(tenantPlugin);
communityGroupSchema.index({ tenant: 1, slug: 1 }, { unique: true });
communityGroupSchema.index({ tenant: 1, status: 1, city: 1, topic: 1 });

const groupMembershipSchema = new mongoose.Schema(
  {
    group: { type: ObjectId, ref: 'CommunityGroup', required: true },
    user: { type: ObjectId, ref: 'User', required: true },
    role: { type: String, enum: MEMBERSHIP_ROLES, default: 'member' },
    status: { type: String, enum: MEMBERSHIP_STATUSES, default: 'approved' },
    notificationsEnabled: { type: Boolean, default: true },
    reviewedBy: { type: ObjectId, ref: 'User' },
    reviewedAt: Date,
  },
  { timestamps: true },
);
groupMembershipSchema.plugin(tenantPlugin);
groupMembershipSchema.index({ tenant: 1, group: 1, user: 1 }, { unique: true });
groupMembershipSchema.index({ tenant: 1, user: 1, status: 1 });

const careBlogSchema = new mongoose.Schema(
  {
    slug: { type: String, required: true, lowercase: true, trim: true, maxlength: 140 },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    summary: { type: String, trim: true, maxlength: 500 },
    body: { type: String, required: true },
    category: { type: String, trim: true, maxlength: 80 },
    coverUrl: { type: String, trim: true, maxlength: 500 },
    tags: [{ type: String, lowercase: true, trim: true, maxlength: 50 }],
    author: { type: ObjectId, ref: 'User' },
    status: { type: String, enum: BLOG_STATUSES, default: 'draft' },
    publishedAt: Date,
  },
  { timestamps: true },
);
careBlogSchema.plugin(tenantPlugin);
careBlogSchema.index({ tenant: 1, slug: 1 }, { unique: true });
careBlogSchema.index({ tenant: 1, status: 1, publishedAt: -1 });

const communitySanctionSchema = new mongoose.Schema(
  {
    user: { type: ObjectId, ref: 'User', required: true },
    kind: { type: String, enum: SANCTION_KINDS, required: true },
    reason: { type: String, required: true, trim: true, maxlength: 500 },
    expiresAt: Date,
    active: { type: Boolean, default: true },
    issuedBy: { type: ObjectId, ref: 'User' },
    liftedBy: { type: ObjectId, ref: 'User' },
    liftedAt: Date,
    liftReason: { type: String, trim: true, maxlength: 500 },
  },
  { timestamps: true },
);
communitySanctionSchema.plugin(tenantPlugin);
communitySanctionSchema.index({ tenant: 1, user: 1, active: 1, kind: 1 });

export const CommunityGroup = mongoose.model('CommunityGroup', communityGroupSchema);
export const GroupMembership = mongoose.model('GroupMembership', groupMembershipSchema);
export const CareBlog = mongoose.model('CareBlog', careBlogSchema);
export const CommunitySanction = mongoose.model('CommunitySanction', communitySanctionSchema);
