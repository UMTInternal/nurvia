import mongoose from 'mongoose';
import { tenantPlugin } from '../../common/tenancy.js';

const { ObjectId } = mongoose.Schema.Types;

export const KNOWLEDGE_CATEGORIES = ['symptom', 'nutrition', 'preventive', 'emergency', 'general'];
export const KNOWLEDGE_STATUSES = ['draft', 'approved', 'retired'];
export const TARGET_SPECIES = ['dog', 'cat', 'all'];

const aiKnowledgeArticleSchema = new mongoose.Schema(
  {
    slug: { type: String, required: true, lowercase: true, trim: true, maxlength: 120, match: /^[a-z0-9-]+$/ },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    category: { type: String, enum: KNOWLEDGE_CATEGORIES, required: true },
    species: { type: String, enum: TARGET_SPECIES, default: 'all' },
    summary: { type: String, trim: true, maxlength: 500 },
    content: { type: String, required: true, trim: true, maxlength: 10000 },
    tags: [{ type: String, trim: true, lowercase: true, maxlength: 40 }],
    petTopic: { type: String, trim: true, maxlength: 160 },
    sourceUrl: { type: String, trim: true, maxlength: 500 },
    reviewerRef: { type: String, trim: true, maxlength: 160 },
    nextReviewAt: { type: Date },
    reviewedSummary: { type: String, trim: true, maxlength: 2000 },
    status: { type: String, enum: KNOWLEDGE_STATUSES, default: 'draft' },
    updatedBy: { type: ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
aiKnowledgeArticleSchema.plugin(tenantPlugin);
aiKnowledgeArticleSchema.index({ tenant: 1, slug: 1 }, { unique: true });
aiKnowledgeArticleSchema.index({ tenant: 1, status: 1, category: 1, species: 1, updatedAt: -1 });

const aiSuggestedPromptSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    promptText: { type: String, required: true, trim: true, maxlength: 500 },
    category: { type: String, enum: KNOWLEDGE_CATEGORIES, default: 'general' },
    species: { type: String, enum: TARGET_SPECIES, default: 'all' },
    sortOrder: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
    updatedBy: { type: ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
aiSuggestedPromptSchema.plugin(tenantPlugin);
aiSuggestedPromptSchema.index({ tenant: 1, active: 1, sortOrder: 1 });

export const AiKnowledgeArticle = mongoose.model('AiKnowledgeArticle', aiKnowledgeArticleSchema);
export const AiSuggestedPrompt = mongoose.model('AiSuggestedPrompt', aiSuggestedPromptSchema);
