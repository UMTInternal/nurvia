import mongoose from 'mongoose';
import { tenantPlugin } from '../../common/tenancy.js';

// open: waiting for support. pending: support replied, waiting for the customer.
export const TICKET_STATUSES = ['open', 'pending', 'resolved', 'closed'];
export const MAX_TICKET_MESSAGES = 200;
export const TEMPLATE_CHANNELS = ['whatsapp', 'sms'];
export const FEEDBACK_CATEGORIES = ['app', 'booking', 'shop', 'community', 'other'];
export const FEEDBACK_STATUSES = ['new', 'reviewed', 'archived'];

const { ObjectId } = mongoose.Schema.Types;

const ticketMessageSchema = new mongoose.Schema(
  {
    from: { type: String, enum: ['customer', 'support'], required: true },
    author: { type: ObjectId, ref: 'User', required: true },
    body: { type: String, required: true, maxlength: 4000 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

const ticketSchema = new mongoose.Schema(
  {
    user: { type: ObjectId, ref: 'User', required: true },
    subject: { type: String, required: true, maxlength: 150 },
    status: { type: String, enum: TICKET_STATUSES, default: 'open' },
    assignee: { type: ObjectId, ref: 'User' },
    messages: [ticketMessageSchema],
    lastMessageAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);
ticketSchema.plugin(tenantPlugin);
ticketSchema.index({ tenant: 1, user: 1, lastMessageAt: -1 });
ticketSchema.index({ tenant: 1, status: 1, lastMessageAt: -1 });
ticketSchema.index({ tenant: 1, assignee: 1, lastMessageAt: -1 });

// WhatsApp/SMS wording kept as configuration. Nothing in the API sends these.
const messageTemplateSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    channel: { type: String, enum: TEMPLATE_CHANNELS, required: true },
    name: { type: String, required: true, maxlength: 120 },
    body: { type: String, required: true, maxlength: 4000 },
    // The id the provider (WhatsApp Business, SMS DLT registry) gave the approved wording.
    providerTemplateId: { type: String, maxlength: 120 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);
messageTemplateSchema.plugin(tenantPlugin);
messageTemplateSchema.index({ tenant: 1, key: 1, channel: 1 }, { unique: true });

const feedbackSchema = new mongoose.Schema(
  {
    user: { type: ObjectId, ref: 'User', required: true },
    category: { type: String, enum: FEEDBACK_CATEGORIES, required: true },
    rating: { type: Number, min: 1, max: 5 },
    message: { type: String, required: true, trim: true, minlength: 3, maxlength: 2000 },
    contextRoute: { type: String, trim: true, maxlength: 200 },
    status: { type: String, enum: FEEDBACK_STATUSES, default: 'new' },
    staffNote: { type: String, trim: true, maxlength: 2000 },
    reviewedBy: { type: ObjectId, ref: 'User' },
    reviewedAt: Date,
  },
  { timestamps: true },
);
feedbackSchema.plugin(tenantPlugin);
feedbackSchema.index({ tenant: 1, user: 1, createdAt: -1 });
feedbackSchema.index({ tenant: 1, status: 1, createdAt: -1 });
feedbackSchema.index({ tenant: 1, category: 1, createdAt: -1 });

export const SupportTicket = mongoose.model('SupportTicket', ticketSchema);
export const MessageTemplate = mongoose.model('MessageTemplate', messageTemplateSchema);
export const CustomerFeedback = mongoose.model('CustomerFeedback', feedbackSchema);
