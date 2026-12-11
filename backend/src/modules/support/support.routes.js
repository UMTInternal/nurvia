import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { authenticate } from '../../common/auth.js';
import { conflict, notFound } from '../../common/errors.js';
import { paginate } from '../../common/paginate.js';
import { pageQuery, validate } from '../../common/validate.js';
import { env } from '../../config/env.js';
import { apiDoc } from '../../docs/api-doc.js';
import { CustomerFeedback, FEEDBACK_CATEGORIES, MAX_TICKET_MESSAGES, SupportTicket, TICKET_STATUSES } from './support.model.js';

const router = Router();
router.use(authenticate);

// Per account, so people behind one address do not share a budget.
const writeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.isProd ? 20 : 200,
  keyGenerator: (req) => String(req.user._id),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: () => env.skipRateLimit,
});

export const messageText = z.string().trim().min(1).max(4000);

// Customers see which side a message came from, not which staff member wrote it or who is assigned.
const customerView = ({ _id, subject, status, messages, lastMessageAt, createdAt, updatedAt }) => ({
  _id,
  subject,
  status,
  ...(messages && { messages: messages.map(({ _id: id, from, body, createdAt: at }) => ({ _id: id, from, body, createdAt: at })) }),
  lastMessageAt,
  createdAt,
  updatedAt,
});

const feedbackCustomerView = ({ _id, category, rating, message, contextRoute, status, createdAt, updatedAt }) => ({
  _id,
  category,
  ...(rating !== undefined && { rating }),
  message,
  ...(contextRoute !== undefined && { contextRoute }),
  status,
  createdAt,
  updatedAt,
});

router.post(
  '/tickets',
  apiDoc({ summary: 'Raise a support ticket' }),
  writeLimiter,
  validate({ body: { subject: z.string().trim().min(3).max(150), message: messageText } }),
  async (req, res) => {
    const { subject, message } = req.valid.body;
    const ticket = await SupportTicket.create({ user: req.user._id, subject, messages: [{ from: 'customer', author: req.user._id, body: message }] });
    res.status(201).json(customerView(ticket.toObject()));
  },
);

router.get(
  '/tickets',
  apiDoc({ summary: 'My support tickets, latest activity first' }),
  validate({ query: { ...pageQuery, status: z.enum(TICKET_STATUSES).optional() } }),
  async (req, res) => {
    const { page, limit, status } = req.valid.query;
    const result = await paginate(SupportTicket, { user: req.user._id, ...(status && { status }) }, { page, limit, sort: { lastMessageAt: -1 }, select: '-messages' });
    res.json({ ...result, items: result.items.map(customerView) });
  },
);

router.get('/tickets/:id', apiDoc({ summary: 'One of my tickets with its messages' }), validate(), async (req, res) => {
  const ticket = await SupportTicket.findOne({ _id: req.valid.params.id, user: req.user._id }).lean();
  if (!ticket) throw notFound('Ticket');
  res.json(customerView(ticket));
});

// Adds a message in one step, so a ticket closed meanwhile is not written to.
export async function addReply(filter, message, status) {
  const ticket = await SupportTicket.findOneAndUpdate(
    { ...filter, status: { $ne: 'closed' }, [`messages.${MAX_TICKET_MESSAGES - 1}`]: { $exists: false } },
    { $push: { messages: message }, status, lastMessageAt: new Date() },
    { new: true },
  ).lean();
  if (ticket) return ticket;
  const existing = await SupportTicket.findOne(filter).select('status').lean();
  if (!existing) throw notFound('Ticket');
  throw conflict(existing.status === 'closed' ? 'This ticket is closed' : 'This ticket has reached its message limit');
}

router.post(
  '/tickets/:id/replies',
  apiDoc({ summary: 'Reply on my ticket (reopens a resolved one)' }),
  writeLimiter,
  validate({ body: { message: messageText } }),
  async (req, res) => {
    const ticket = await addReply(
      { _id: req.valid.params.id, user: req.user._id },
      { from: 'customer', author: req.user._id, body: req.valid.body.message },
      'open',
    );
    res.status(201).json(customerView(ticket));
  },
);

router.post(
  '/feedback',
  apiDoc({ summary: 'Submit product or app feedback' }),
  writeLimiter,
  validate({
    body: {
      category: z.enum(FEEDBACK_CATEGORIES),
      rating: z.number().int().min(1).max(5).optional(),
      message: z.string().trim().min(3).max(2000),
      contextRoute: z.string().trim().max(200).optional(),
    },
  }),
  async (req, res) => {
    const feedback = await CustomerFeedback.create({ user: req.user._id, ...req.valid.body });
    res.status(201).json(feedbackCustomerView(feedback.toObject()));
  },
);

router.get(
  '/feedback',
  apiDoc({ summary: 'My submitted feedback, newest first' }),
  validate({ query: { ...pageQuery } }),
  async (req, res) => {
    const { page, limit } = req.valid.query;
    const result = await paginate(CustomerFeedback, { user: req.user._id }, { page, limit, sort: { createdAt: -1 } });
    res.json({ ...result, items: result.items.map(feedbackCustomerView) });
  },
);

export default router;
