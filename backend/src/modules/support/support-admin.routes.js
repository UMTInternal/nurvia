// Mounted by admin.routes.js, which signs staff in and checks the permission for each router.
import { Router } from 'express';
import { z } from 'zod';
import { can } from '../../common/auth.js';
import { badRequest, notFound } from '../../common/errors.js';
import { paginate } from '../../common/paginate.js';
import { ADMIN_PANEL_ROLES, PERMISSIONS } from '../../common/roles.js';
import { escapeRegex, objectId, pageQuery, partialShape, queryBool, validate } from '../../common/validate.js';
import { apiDoc } from '../../docs/api-doc.js';
import { audit } from '../audit/audit.model.js';
import { notify } from '../notifications/notify.js';
import { User } from '../users/user.model.js';
import { CustomerFeedback, FEEDBACK_CATEGORIES, FEEDBACK_STATUSES, MessageTemplate, SupportTicket, TEMPLATE_CHANNELS, TICKET_STATUSES } from './support.model.js';
import { addReply, messageText } from './support.routes.js';

const PEOPLE = [
  { path: 'user', select: 'name phone email' },
  { path: 'assignee', select: 'name email' },
];
const target = (ticket) => ({ type: 'support_ticket', id: ticket._id });

export const adminSupportRouter = Router();

adminSupportRouter.get(
  '/tickets',
  apiDoc({ summary: 'Support inbox', description: '`assignee` is a user id, `me` or `none`; `q` searches the subject.' }),
  validate({
    query: {
      ...pageQuery,
      status: z.enum(TICKET_STATUSES).optional(),
      assignee: z.union([z.enum(['me', 'none']), objectId]).optional(),
      user: objectId.optional(),
      q: z.string().trim().max(100).optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, status, assignee, user, q } = req.valid.query;
    const filter = {
      ...(status && { status }),
      ...(assignee && { assignee: assignee === 'none' ? null : assignee === 'me' ? req.user._id : assignee }),
      ...(user && { user }),
      ...(q && { subject: new RegExp(escapeRegex(q), 'i') }),
    };
    res.json(await paginate(SupportTicket, filter, { page, limit, sort: { lastMessageAt: -1 }, select: '-messages', populate: PEOPLE }));
  },
);

adminSupportRouter.get('/tickets/:id', validate(), async (req, res) => {
  const ticket = await SupportTicket.findById(req.valid.params.id).populate([...PEOPLE, { path: 'messages.author', select: 'name' }]).lean();
  if (!ticket) throw notFound('Ticket');
  res.json(ticket);
});

adminSupportRouter.post(
  '/tickets/:id/replies',
  apiDoc({ summary: 'Reply to the customer (sets the ticket to pending and notifies them)' }),
  validate({ body: { message: messageText } }),
  async (req, res) => {
    const { message } = req.valid.body;
    const ticket = await addReply({ _id: req.valid.params.id }, { from: 'support', author: req.user._id, body: message }, 'pending');
    await audit(req, 'support_ticket.reply', target(ticket), { meta: { message: ticket.messages.at(-1)._id } });
    await notify([ticket.user], {
      type: 'support.reply',
      title: 'Nurvia support replied',
      body: ticket.subject,
      data: { ticketId: String(ticket._id) },
    });
    res.status(201).json(ticket);
  },
);

adminSupportRouter.patch(
  '/tickets/:id',
  apiDoc({ summary: 'Assign a ticket or change its status', description: '`assignee: null` unassigns.' }),
  validate({ body: { status: z.enum(TICKET_STATUSES).optional(), assignee: objectId.nullable().optional() } }),
  async (req, res) => {
    const { status, assignee } = req.valid.body;
    if (status === undefined && assignee === undefined) throw badRequest('Give a status or an assignee');
    const ticket = await SupportTicket.findById(req.valid.params.id);
    if (!ticket) throw notFound('Ticket');
    if (assignee) {
      const agent = await User.findOne({ _id: assignee, status: 'active', roles: { $in: ADMIN_PANEL_ROLES } }).select('roles permissions').lean();
      if (!agent || !can(agent, PERMISSIONS.SUPPORT_MANAGE)) throw badRequest('Tickets can only be assigned to an active support team member');
    }
    const previous = { status: ticket.status, assignee: ticket.assignee ?? null };
    if (status) ticket.status = status;
    if (assignee !== undefined) ticket.assignee = assignee ?? undefined;
    await ticket.save();
    if (assignee !== undefined && String(previous.assignee) !== String(assignee)) {
      await audit(req, 'support_ticket.assign', target(ticket), { meta: { previous: previous.assignee, assignee } });
    }
    if (status && status !== previous.status) {
      await audit(req, 'support_ticket.status', target(ticket), { meta: { previous: previous.status, status } });
    }
    res.json(ticket);
  },
);

// ---- Customer feedback ----

adminSupportRouter.get(
  '/feedback',
  apiDoc({ summary: 'Customer feedback inbox' }),
  validate({
    query: {
      ...pageQuery,
      status: z.enum(FEEDBACK_STATUSES).optional(),
      category: z.enum(FEEDBACK_CATEGORIES).optional(),
      rating: z.coerce.number().int().min(1).max(5).optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, status, category, rating } = req.valid.query;
    const filter = {
      ...(status && { status }),
      ...(category && { category }),
      ...(rating !== undefined && { rating }),
    };
    res.json(
      await paginate(CustomerFeedback, filter, {
        page,
        limit,
        sort: { createdAt: -1 },
        populate: [
          { path: 'user', select: 'name phone email' },
          { path: 'reviewedBy', select: 'name email' },
        ],
      }),
    );
  },
);

adminSupportRouter.patch(
  '/feedback/:id',
  apiDoc({ summary: 'Review or update customer feedback' }),
  validate({
    body: {
      status: z.enum(FEEDBACK_STATUSES).optional(),
      staffNote: z.string().trim().max(2000).nullable().optional(),
    },
  }),
  async (req, res) => {
    const { status, staffNote } = req.valid.body;
    if (status === undefined && staffNote === undefined) throw badRequest('Give a status or a staffNote');
    const feedback = await CustomerFeedback.findById(req.valid.params.id);
    if (!feedback) throw notFound('Feedback');
    const previousStatus = feedback.status;
    if (status !== undefined) feedback.status = status;
    if (staffNote !== undefined) feedback.staffNote = staffNote ?? undefined;
    feedback.reviewedBy = req.user._id;
    feedback.reviewedAt = new Date();
    await feedback.save();
    await audit(
      req,
      'feedback.review',
      { type: 'customer_feedback', id: feedback._id },
      { meta: { previousStatus, status: feedback.status, hasNote: Boolean(feedback.staffNote) } },
    );
    res.json(feedback);
  },
);

// ---- WhatsApp / SMS templates (stored configuration only) ----

export const adminMessageTemplatesRouter = Router();

const templateBody = {
  key: z.string().regex(/^[a-z0-9_.-]{2,60}$/, 'Use lower-case letters, digits, dots, dashes or underscores'),
  channel: z.enum(TEMPLATE_CHANNELS),
  name: z.string().trim().min(2).max(120),
  body: z.string().trim().min(1).max(4000),
  providerTemplateId: z.string().trim().max(120).nullable().optional(),
  active: z.boolean().optional(),
};
const templateTarget = (t) => ({ type: 'message_template', id: t._id });

adminMessageTemplatesRouter.get(
  '/',
  validate({ query: { ...pageQuery, channel: z.enum(TEMPLATE_CHANNELS).optional(), active: queryBool.optional() } }),
  async (req, res) => {
    const { page, limit, channel, active } = req.valid.query;
    const filter = { ...(channel && { channel }), ...(active !== undefined && { active }) };
    res.json(await paginate(MessageTemplate, filter, { page, limit, sort: { key: 1, channel: 1 } }));
  },
);

adminMessageTemplatesRouter.get('/:id', validate(), async (req, res) => {
  const template = await MessageTemplate.findById(req.valid.params.id).lean();
  if (!template) throw notFound('Template');
  res.json(template);
});

adminMessageTemplatesRouter.post(
  '/',
  apiDoc({ summary: 'Save a WhatsApp or SMS template', description: 'Configuration only: nothing is sent.' }),
  validate({ body: templateBody }),
  async (req, res) => {
    const { providerTemplateId, ...body } = req.valid.body;
    const template = await MessageTemplate.create({ ...body, providerTemplateId: providerTemplateId ?? undefined });
    await audit(req, 'message_template.create', templateTarget(template), { meta: { key: template.key, channel: template.channel } });
    res.status(201).json(template);
  },
);

adminMessageTemplatesRouter.patch('/:id', validate({ body: partialShape(templateBody) }), async (req, res) => {
  const template = await MessageTemplate.findById(req.valid.params.id);
  if (!template) throw notFound('Template');
  const { providerTemplateId, ...body } = req.valid.body;
  template.set(body);
  if (providerTemplateId !== undefined) template.providerTemplateId = providerTemplateId ?? undefined;
  await template.save();
  await audit(req, 'message_template.update', templateTarget(template), { meta: { fields: Object.keys(req.valid.body) } });
  res.json(template);
});

adminMessageTemplatesRouter.delete('/:id', validate(), async (req, res) => {
  const template = await MessageTemplate.findByIdAndDelete(req.valid.params.id);
  if (!template) throw notFound('Template');
  await audit(req, 'message_template.delete', templateTarget(template), { meta: { key: template.key, channel: template.channel } });
  res.status(204).end();
});
