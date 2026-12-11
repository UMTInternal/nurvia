import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { authenticate, requirePermission } from '../../common/auth.js';
import { badRequest, notFound, unavailable } from '../../common/errors.js';
import { paginate } from '../../common/paginate.js';
import { PERMISSIONS } from '../../common/roles.js';
import { tenantPlugin } from '../../common/tenancy.js';
import { escapeRegex, objectId, pageQuery, partialShape, queryBool, validate } from '../../common/validate.js';
import { env } from '../../config/env.js';
import { apiDoc } from '../../docs/api-doc.js';
import { audit } from '../audit/audit.model.js';
import { HealthRecord, Pet } from '../pets/pet.model.js';
import {
  AiKnowledgeArticle,
  AiSuggestedPrompt,
  KNOWLEDGE_CATEGORIES,
  KNOWLEDGE_STATUSES,
  TARGET_SPECIES,
} from './ai.model.js';

const router = Router();

const aiUsageSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    feature: { type: String, required: true },
    provider: String,
    inputTokens: Number,
    outputTokens: Number,
    ok: Boolean,
    error: String,
  },
  { timestamps: true },
);
aiUsageSchema.plugin(tenantPlugin);
export const AiUsage = mongoose.model('AiUsage', aiUsageSchema);

// Phase 1 "record assistance": summarise a pet's health timeline. All AI calls go through the
// server so provider keys never reach the apps, and only the fields listed here leave the
// platform — no owner name, phone, address or attachments. Nurvia has not chosen a provider
// yet; add it in `complete()` once it is approved and disclosed in the privacy policy.
async function complete(_prompt) {
  throw unavailable(`AI provider "${env.ai.provider}" is not configured`);
}

router.post('/pets/:petId/health-summary', authenticate, validate({ params: { petId: objectId } }), async (req, res) => {
  const pet = await Pet.findOne({ _id: req.valid.params.petId, owner: req.user._id, archivedAt: null }).lean();
  if (!pet) throw notFound('Pet');
  const records = await HealthRecord.find({ pet: pet._id }).sort({ date: -1 }).limit(50).select('type title date nextDueDate details notes').lean();

  const prompt = {
    pet: { species: pet.species, breed: pet.breed, sex: pet.sex, dateOfBirth: pet.dateOfBirth, weightKg: pet.weightKg, allergies: pet.allergies },
    records,
  };
  const usage = { user: req.user._id, feature: 'health_summary', provider: env.ai.provider };
  try {
    const result = await complete(prompt);
    await AiUsage.create({ ...usage, ok: true, inputTokens: result.inputTokens, outputTokens: result.outputTokens });
    res.json({ summary: result.text, disclaimer: 'AI-generated summary. Not a substitute for veterinary advice.' });
  } catch (err) {
    await AiUsage.create({ ...usage, ok: false, error: err.message });
    throw err;
  }
});

// ---- Customer: Approved knowledge library, suggested prompts, and deterministic record/library lookup ----

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'are', 'with', 'can', 'you', 'your', 'our', 'what', 'when', 'why', 'how',
  'does', 'did', 'has', 'have', 'had', 'this', 'that', 'from', 'into', 'about', 'should', 'would',
  'could', 'pet', 'dog', 'cat', 'pets', 'dogs', 'cats', 'please', 'help', 'need',
]);

function extractKeywords(question) {
  const tokens = question
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const meaningful = [...new Set(tokens.filter((t) => t.length >= 3 && !STOP_WORDS.has(t)))];
  if (meaningful.length) return meaningful.slice(0, 8);
  return [...new Set(tokens.filter((t) => t.length >= 2))].slice(0, 8);
}

function scoreArticle(article, keywords, petSpecies) {
  let score = 0;
  const title = (article.title ?? '').toLowerCase();
  const summary = (article.summary ?? '').toLowerCase();
  const content = (article.content ?? '').toLowerCase();
  const tags = (article.tags ?? []).map((t) => t.toLowerCase());
  const category = (article.category ?? '').toLowerCase();

  for (const kw of keywords) {
    if (title.includes(kw)) score += 3;
    if (tags.some((t) => t.includes(kw))) score += 3;
    if (category.includes(kw)) score += 2;
    if (summary.includes(kw)) score += 2;
    if (content.includes(kw)) score += 1;
  }
  if (score > 0 && petSpecies && article.species === petSpecies) score += 1;
  return score;
}

function buildAskSummary(pet, records, articles, question) {
  const parts = [];
  if (pet) {
    const contextBits = [];
    if (pet.allergies?.length) contextBits.push(`allergies: ${pet.allergies.join(', ')}`);
    if (pet.conditions?.length) contextBits.push(`conditions: ${pet.conditions.join(', ')}`);
    if (records.length) {
      const latest = records[0];
      contextBits.push(`latest record: ${latest.title} (${latest.type}, ${new Date(latest.date).toISOString().slice(0, 10)})`);
    }
    const header = `${pet.name} (${pet.species}${pet.breed ? `, ${pet.breed}` : ''})`;
    parts.push(contextBits.length ? `Pet context for ${header}: ${contextBits.join('; ')}.` : `Pet context for ${header}.`);
  }

  if (articles.length) {
    const highlights = articles.map((a) => `${a.title}: ${a.summary || a.content.slice(0, 180)}`).join(' ');
    parts.push(highlights);
  } else {
    parts.push(`No approved knowledge articles matched "${question}". Please consult a veterinarian for clinical advice.`);
  }
  return parts.join(' ');
}

const speciesFilter = (species) => (species === 'all' ? 'all' : { $in: [species, 'all'] });

router.get(
  '/knowledge',
  apiDoc({ summary: 'Browse approved pet care knowledge articles' }),
  authenticate,
  validate({
    query: {
      ...pageQuery,
      category: z.enum(KNOWLEDGE_CATEGORIES).optional(),
      species: z.enum(TARGET_SPECIES).optional(),
      q: z.string().trim().max(120).optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, category, species, q } = req.valid.query;
    const rx = q ? new RegExp(escapeRegex(q), 'i') : null;
    const filter = {
      status: 'approved',
      ...(category && { category }),
      ...(species && { species: speciesFilter(species) }),
      ...(rx && { $or: [{ title: rx }, { summary: rx }, { content: rx }, { tags: rx }] }),
    };
    res.json(await paginate(AiKnowledgeArticle, filter, { page, limit, sort: { updatedAt: -1 }, select: '-updatedBy' }));
  },
);

router.get(
  '/prompts',
  apiDoc({ summary: 'List active suggested prompts for the Pet Guide' }),
  authenticate,
  validate({
    query: {
      species: z.enum(TARGET_SPECIES).optional(),
      category: z.enum(KNOWLEDGE_CATEGORIES).optional(),
    },
  }),
  async (req, res) => {
    const { species, category } = req.valid.query;
    const filter = {
      active: true,
      ...(category && { category }),
      ...(species && { species: speciesFilter(species) }),
    };
    const items = await AiSuggestedPrompt.find(filter).sort({ sortOrder: 1, createdAt: 1 }).select('-updatedBy').lean();
    res.json({ items });
  },
);

router.post(
  '/ask',
  apiDoc({ summary: 'Ask the Pet Guide using approved knowledge articles and optional pet health records' }),
  authenticate,
  validate({
    body: {
      petId: objectId.optional(),
      question: z.string().trim().min(2).max(500),
    },
  }),
  async (req, res) => {
    const { petId, question } = req.valid.body;
    let pet = null;
    let records = [];
    if (petId) {
      pet = await Pet.findOne({ _id: petId, owner: req.user._id, archivedAt: null }).lean();
      if (!pet) throw notFound('Pet');
      records = await HealthRecord.find({ pet: pet._id }).sort({ date: -1 }).limit(10).select('type title date nextDueDate notes').lean();
    }

    const keywords = extractKeywords(question);
    const petSpecies = pet && ['dog', 'cat'].includes(pet.species) ? pet.species : null;
    const filter = {
      status: 'approved',
      ...(petSpecies && { species: { $in: [petSpecies, 'all'] } }),
      ...(keywords.length && {
        $or: keywords.flatMap((kw) => {
          const rx = new RegExp(escapeRegex(kw), 'i');
          return [{ title: rx }, { summary: rx }, { content: rx }, { tags: rx }, { category: rx }];
        }),
      }),
    };

    const candidates = await AiKnowledgeArticle.find(filter).limit(20).lean();
    const articles = candidates
      .map((article) => ({ article, score: keywords.length ? scoreArticle(article, keywords, petSpecies) : 1 }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
      .map((entry) => entry.article);

    const summary = buildAskSummary(pet, records, articles, question);
    await AiUsage.create({ user: req.user._id, feature: 'ask', provider: 'knowledge_lookup', ok: true });

    res.json({
      answerMode: 'knowledge_lookup',
      question,
      pet: pet
        ? {
            _id: pet._id,
            name: pet.name,
            species: pet.species,
            breed: pet.breed ?? null,
            allergies: pet.allergies ?? [],
            conditions: pet.conditions ?? [],
            recentRecords: records.slice(0, 5),
          }
        : null,
      summary,
      citations: articles.map((a) => ({
        _id: a._id,
        slug: a.slug,
        title: a.title,
        category: a.category,
        species: a.species,
        summary: a.summary || a.content.slice(0, 200),
      })),
      disclaimer: 'Informational lookup from Nurvia-approved articles and your pet records. Not a substitute for veterinary advice.',
    });
  },
);

export default router;

// ---- Admin: AI Knowledge Library & Suggested Prompts (mounted at /admin/ai) ----

export const adminAiRouter = Router();
adminAiRouter.use(requirePermission(PERMISSIONS.CONTENT_MODERATE));

const articleContentFields = {
  slug: z.string().trim().toLowerCase().min(2).max(120).regex(/^[a-z0-9-]+$/, 'Use lowercase letters, numbers, and hyphens'),
  title: z.string().trim().min(2).max(200),
  category: z.enum(KNOWLEDGE_CATEGORIES),
  species: z.enum(TARGET_SPECIES).optional(),
  summary: z.string().trim().max(500).optional(),
  content: z.string().trim().min(10).max(10000),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  petTopic: z.string().trim().max(160).nullable().optional(),
  sourceUrl: z.string().trim().max(500).nullable().optional(),
  reviewerRef: z.string().trim().max(160).nullable().optional(),
  nextReviewAt: z.union([z.coerce.date(), z.literal('')]).nullable().optional(),
  reviewedSummary: z.string().trim().max(2000).nullable().optional(),
};

function normalizeArticleGovernance(body) {
  const normalized = { ...body };
  for (const field of ['petTopic', 'sourceUrl', 'reviewerRef', 'reviewedSummary']) {
    if (normalized[field] === '' || normalized[field] === null) normalized[field] = undefined;
  }
  if (normalized.nextReviewAt === '' || normalized.nextReviewAt === null) {
    normalized.nextReviewAt = undefined;
  }
  return normalized;
}

adminAiRouter.get(
  '/knowledge',
  apiDoc({ summary: 'List AI knowledge articles for moderation' }),
  validate({
    query: {
      ...pageQuery,
      status: z.enum(KNOWLEDGE_STATUSES).optional(),
      category: z.enum(KNOWLEDGE_CATEGORIES).optional(),
      species: z.enum(TARGET_SPECIES).optional(),
      q: z.string().trim().max(120).optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, status, category, species, q } = req.valid.query;
    const rx = q ? new RegExp(escapeRegex(q), 'i') : null;
    const filter = {
      ...(status && { status }),
      ...(category && { category }),
      ...(species && { species }),
      ...(rx && { $or: [{ title: rx }, { slug: rx }, { summary: rx }, { tags: rx }, { petTopic: rx }, { reviewerRef: rx }] }),
    };
    res.json(await paginate(AiKnowledgeArticle, filter, { page, limit, sort: { updatedAt: -1 }, populate: { path: 'updatedBy', select: 'name email' } }));
  },
);

adminAiRouter.post(
  '/knowledge',
  apiDoc({ summary: 'Create an AI knowledge article' }),
  validate({
    body: {
      ...articleContentFields,
      status: z.enum(KNOWLEDGE_STATUSES).optional(),
    },
  }),
  async (req, res) => {
    const payload = normalizeArticleGovernance(req.valid.body);
    const article = await AiKnowledgeArticle.create({
      ...payload,
      species: payload.species ?? 'all',
      status: payload.status ?? 'draft',
      updatedBy: req.user._id,
    });
    await audit(req, 'ai_knowledge.create', { type: 'ai_knowledge', id: article._id }, { meta: { slug: article.slug, status: article.status } });
    res.status(201).json(article);
  },
);

adminAiRouter.patch(
  '/knowledge/:id',
  apiDoc({ summary: 'Update an AI knowledge article' }),
  validate({ body: { ...partialShape(articleContentFields), status: z.enum(KNOWLEDGE_STATUSES).optional() } }),
  async (req, res) => {
    if (!Object.keys(req.valid.body).length) throw badRequest('Provide at least one field to update');
    const article = await AiKnowledgeArticle.findById(req.valid.params.id);
    if (!article) throw notFound('Knowledge article');
    const payload = normalizeArticleGovernance(req.valid.body);
    article.set({ ...payload, updatedBy: req.user._id });
    await article.save();
    await audit(req, 'ai_knowledge.update', { type: 'ai_knowledge', id: article._id }, { meta: { fields: Object.keys(req.valid.body) } });
    res.json(article);
  },
);

adminAiRouter.post(
  '/knowledge/:id/status',
  apiDoc({ summary: 'Set status of an AI knowledge article (draft, approved, retired)' }),
  validate({
    body: {
      status: z.enum(KNOWLEDGE_STATUSES),
      reason: z.string().trim().max(300).optional(),
    },
  }),
  async (req, res) => {
    const article = await AiKnowledgeArticle.findById(req.valid.params.id);
    if (!article) throw notFound('Knowledge article');
    const { status, reason } = req.valid.body;
    const from = article.status;
    article.status = status;
    article.updatedBy = req.user._id;
    await article.save();
    await audit(req, 'ai_knowledge.status', { type: 'ai_knowledge', id: article._id }, { reason, meta: { from, to: status } });
    res.json(article);
  },
);

const promptFields = {
  title: z.string().trim().min(2).max(120),
  promptText: z.string().trim().min(4).max(500),
  category: z.enum(KNOWLEDGE_CATEGORIES).optional(),
  species: z.enum(TARGET_SPECIES).optional(),
  sortOrder: z.number().int().min(0).max(10000).optional(),
  active: z.boolean().optional(),
};

adminAiRouter.get(
  '/prompts',
  apiDoc({ summary: 'List AI suggested prompts' }),
  validate({
    query: {
      ...pageQuery,
      active: queryBool.optional(),
      species: z.enum(TARGET_SPECIES).optional(),
      category: z.enum(KNOWLEDGE_CATEGORIES).optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, active, species, category } = req.valid.query;
    const filter = {
      ...(active !== undefined && { active }),
      ...(species && { species }),
      ...(category && { category }),
    };
    res.json(await paginate(AiSuggestedPrompt, filter, { page, limit, sort: { sortOrder: 1, createdAt: -1 }, populate: { path: 'updatedBy', select: 'name email' } }));
  },
);

adminAiRouter.post(
  '/prompts',
  apiDoc({ summary: 'Create an AI suggested prompt' }),
  validate({ body: promptFields }),
  async (req, res) => {
    const prompt = await AiSuggestedPrompt.create({ ...req.valid.body, updatedBy: req.user._id });
    await audit(req, 'ai_prompt.create', { type: 'ai_prompt', id: prompt._id }, { meta: { title: prompt.title } });
    res.status(201).json(prompt);
  },
);

adminAiRouter.patch(
  '/prompts/:id',
  apiDoc({ summary: 'Update an AI suggested prompt' }),
  validate({ body: partialShape(promptFields) }),
  async (req, res) => {
    if (!Object.keys(req.valid.body).length) throw badRequest('Provide at least one field to update');
    const prompt = await AiSuggestedPrompt.findById(req.valid.params.id);
    if (!prompt) throw notFound('Suggested prompt');
    prompt.set({ ...req.valid.body, updatedBy: req.user._id });
    await prompt.save();
    await audit(req, 'ai_prompt.update', { type: 'ai_prompt', id: prompt._id }, { meta: { fields: Object.keys(req.valid.body) } });
    res.json(prompt);
  },
);

adminAiRouter.delete(
  '/prompts/:id',
  apiDoc({ summary: 'Delete an AI suggested prompt' }),
  validate(),
  async (req, res) => {
    const prompt = await AiSuggestedPrompt.findByIdAndDelete(req.valid.params.id);
    if (!prompt) throw notFound('Suggested prompt');
    await audit(req, 'ai_prompt.delete', { type: 'ai_prompt', id: prompt._id }, { meta: { title: prompt.title } });
    res.status(204).end();
  },
);
