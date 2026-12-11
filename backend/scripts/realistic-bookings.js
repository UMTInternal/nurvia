// Realistic bookings across every status (with payments and doctor assignment), and the reviews on completed ones.
import { Booking } from '../src/modules/bookings/booking.model.js';
import { Review } from '../src/modules/reviews/review.model.js';
import { Vendor } from '../src/modules/vendors/vendor.model.js';
import { DAY, slot } from './realistic-people.js';

// [kind, how many]. 80 in all. "today" are visits later today at a clinic.
const PLAN = [
  ['pending', 8], ['accepted', 14], ['completed', 38], ['cancelled_unpaid', 4], ['cancelled_refunded', 5],
  ['refund_pending', 1], ['no_show', 6], ['rejected', 2], ['today', 2],
];
const KIND_WEIGHTS = [['vet', 0.45], ['groomer', 0.35], ['boarding', 0.1], ['trainer', 0.1]];
const REVIEW_TEXT = [
  [5, 'Very caring team, my dog was relaxed throughout. Will come back.'], [5, 'Doctor explained everything clearly and was so gentle.'],
  [5, 'Spotless place and on time. Highly recommended.'], [4, 'Good service, but the waiting time was a bit long.'],
  [4, 'Nice groom, the coat looks great. Slightly pricey.'], [5, 'Best clinic in the area. Quick diagnosis and fair pricing.'],
  [3, 'Service was fine but they started 30 minutes late.'], [2, 'Rushed appointment, felt the doctor did not listen.'],
  [5, 'My cat usually hates the vet, but she was calm here.'], [4, 'Friendly staff, clean facility.'],
];

const STATE = {
  pending: { status: 'pending', day: [1, 10], pay: 'unpaid' },
  accepted: { status: 'accepted', day: [1, 14], pay: 'mixed' },
  completed: { status: 'completed', day: [-60, -1], pay: 'paid' },
  cancelled_unpaid: { status: 'cancelled', day: [-10, 10], pay: 'unpaid' },
  cancelled_refunded: { status: 'cancelled', day: [-20, 10], pay: 'refunded' },
  refund_pending: { status: 'cancelled', day: [1, 6], pay: 'refund_pending' },
  no_show: { status: 'no_show', day: [-30, -2], pay: 'mixed' },
  rejected: { status: 'rejected', day: [1, 8], pay: 'unpaid' },
  today: { status: 'accepted', day: [0, 0], pay: 'paid' },
};

export async function seedBookings(rng, { customers, pets, vendors }) {
  const petsByOwner = new Map();
  for (const p of pets) petsByOwner.set(String(p.owner), [...(petsByOwner.get(String(p.owner)) ?? []), p]);
  const bookable = vendors.filter((v) => v.active && v.services.length && v.baseKind !== 'shop');
  const pickVendor = (city) => {
    let r = rng.rand();
    const kind = KIND_WEIGHTS.find(([, w]) => (r -= w) < 0)?.[0] ?? 'vet';
    const inCity = bookable.filter((v) => v.city === city);
    const of = inCity.filter((v) => v.baseKind === kind);
    return rng.pick(of.length ? of : inCity.filter((v) => v.baseKind === 'vet'));
  };

  // Stride through the plan so the first customers (and every vendor) see a mix of statuses, not a block of one.
  const flat = PLAN.flatMap(([kind, count]) => Array(count).fill(kind));
  const docs = [];
  let n = 0;
  for (let k = 0; k < flat.length; k += 1) {
    const kind = flat[(k * 7) % flat.length];
    const spec = STATE[kind];
    // The first ten bookings belong to customers 1-3 so they have a full history; the rest skew to early customers.
    const ci = n < 10 ? n % 3 : kind === 'today' ? 3 + (k % 2) : Math.min(customers.length - 1, Math.floor(rng.rand() ** 1.4 * customers.length));
    const user = customers[ci];
    const pet = rng.pick(petsByOwner.get(String(user._id)));
    const v = pickVendor(user.city);
    const service = rng.pick(v.services);
    const staff = v.staff.filter((s) => s.bookable);
    const scheduledAt = kind === 'today' ? new Date(Date.now() + (1 + (k % 2)) * 2 * 3_600_000) : slot(rng.between(...spec.day), rng.between(10, 17));
    const endsAt = new Date(scheduledAt.getTime() + service.durationMin * 60_000);
    const online = spec.pay === 'mixed' ? rng.chance(0.5) : spec.pay !== 'unpaid';
    const paid = spec.pay === 'paid' || spec.pay === 'refunded' || spec.pay === 'refund_pending' || (spec.pay === 'mixed' && online);
    const created = new Date(Math.min(scheduledAt.getTime(), Date.now()) - rng.between(1, 4) * DAY);
    const payStatus = spec.pay === 'refunded' || spec.pay === 'refund_pending' ? spec.pay : paid ? 'paid' : 'unpaid';
    n += 1;
    docs.push({
      code: `NVR${String(n).padStart(4, '0')}`, user: user._id, pet: pet._id, vendor: v.vendor._id, vendorOwner: v.owner._id, service: service._id,
      serviceSnapshot: { name: service.name, pricePaise: service.pricePaise, basePricePaise: service.pricePaise, durationMin: service.durationMin, baseDurationMin: service.durationMin, mode: service.mode },
      scheduledAt, endsAt, status: spec.status, assignedStaff: staff.length ? rng.pick(staff)._id : undefined, staffRequested: staff.length > 0,
      paymentMode: online || paid ? 'online' : 'pay_at_provider', sharePassport: v.baseKind === 'vet' && rng.chance(0.5),
      statusHistory: [
        { status: 'pending', action: 'create', by: user._id, at: created },
        ...(spec.status !== 'pending' ? [{ status: spec.status, action: spec.status, by: spec.status === 'cancelled' ? user._id : v.owner._id, at: new Date(created.getTime() + 3_600_000) }] : []),
      ],
      payment: {
        status: payStatus, amountPaise: service.pricePaise,
        ...(payStatus !== 'unpaid' && { gateway: 'mock', orderId: `order_mock_${n}`, paymentId: `pay_mock_${n}`, paidAt: new Date(created.getTime() + 600_000) }),
        ...(payStatus === 'refunded' && { refundId: `rfnd_mock_${n}`, refundedAt: new Date(created.getTime() + 2 * 3_600_000) }),
      },
      ...(spec.status === 'completed' && { checkedInAt: scheduledAt }),
      createdAt: created,
    });
  }
  return Booking.create(docs);
}

// A review on the first 26 completed bookings; vendors reply to a few. Updates each vendor's rating.
export async function seedReviews(rng, bookings, vendors) {
  const completed = bookings.filter((b) => b.status === 'completed').slice(0, 26);
  const reviews = completed.map((b, i) => {
    const [rating, text] = REVIEW_TEXT[i % REVIEW_TEXT.length];
    return {
      vendor: b.vendor, booking: b._id, author: b.user, rating, text,
      ...(rating >= 4 && i % 3 === 0 && { vendorReply: { text: 'Thank you for trusting us with your pet!', at: new Date(b.scheduledAt.getTime() + DAY) } }),
      createdAt: new Date(b.scheduledAt.getTime() + 6 * 3_600_000),
    };
  });
  await Review.create(reviews);
  await Booking.updateMany({ _id: { $in: completed.map((b) => b._id) } }, { reviewed: true });
  const byVendor = new Map();
  for (const r of reviews) byVendor.set(String(r.vendor), [...(byVendor.get(String(r.vendor)) ?? []), r.rating]);
  for (const [id, ratings] of byVendor) {
    await Vendor.updateOne({ _id: id }, { ratingAvg: Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10, ratingCount: ratings.length });
  }
  return reviews.length;
}
