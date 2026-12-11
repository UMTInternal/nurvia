// Support, community, safety reports, adoption, announcements and NFC tags.
import { AdoptionApplication, AdoptionListing } from '../src/modules/adoption/adoption.model.js';
import { Comment, Post, Reaction } from '../src/modules/community/community.model.js';
import { NfcTag } from '../src/modules/nfc/nfc.model.js';
import { Announcement } from '../src/modules/notifications/notification.model.js';
import { Report } from '../src/modules/reports/report.model.js';
import { SupportTicket } from '../src/modules/support/support.model.js';
import { daysAgo } from './realistic-people.js';

export async function seedSupport(customers, staff) {
  // [customer index, subject, status, assignee, [[from, text]...]]
  const tickets = [
    [0, 'Refund for torn dog food pack not received', 'open', null, [['customer', 'The bag arrived torn. I raised a return but have not heard back.']]],
    [3, 'Cannot reschedule my vet appointment', 'pending', 'ops', [['customer', 'The app shows an error when I try to reschedule.'], ['support', 'Sorry about that. Can you share a screenshot and the booking code?']]],
    [7, 'Charged twice for a grooming booking', 'open', 'ops', [['customer', 'I was charged twice for booking NVR0012.']]],
    [11, 'How do I add a second pet?', 'resolved', 'ops', [['customer', 'Where do I add my cat?'], ['support', 'Open My Pets and tap Add a pet. Let us know if you get stuck.'], ['customer', 'Found it, thanks!']]],
    [32, 'Delivery to Indore delayed', 'closed', 'ops', [['customer', 'My order has not shipped in three days.'], ['support', 'The seller has dispatched it today. Apologies for the delay.']]],
  ];
  await SupportTicket.create(tickets.map(([ci, subject, status, assignee, messages], i) => ({
    user: customers[ci]._id, subject, status, assignee: assignee ? staff.ops._id : undefined,
    messages: messages.map(([from, body]) => ({ from, author: from === 'customer' ? customers[ci]._id : staff.ops._id, body })), lastMessageAt: daysAgo(i + 0.5), createdAt: daysAgo(i + 1),
  })));
}

export async function seedCommunity(customers, vendors) {
  const vet = vendors.find((v) => v.kind === 'vet').owner;
  const posts = await Post.create([
    { author: customers[0]._id, text: 'Bruno completed his first 5 km walk today! Any good dog parks near Indiranagar?', tags: ['dogs', 'indiranagar'], city: 'Bengaluru' },
    { author: customers[1]._id, text: 'Looking for a reliable groomer for a Persian cat in Koramangala. Recommendations please.', tags: ['grooming', 'cats'], city: 'Bengaluru' },
    { author: vet._id, text: 'Monsoon reminder: keep paws dry and check for ticks after every walk. Leptospirosis vaccines are due before July.', tags: ['health', 'monsoon'], city: 'Bengaluru', createdAt: daysAgo(3) },
    { author: customers[4]._id, text: 'Our indie pup got his DHPPi booster today. So proud of the brave boy.', tags: ['vaccination', 'indie'], city: 'Bengaluru' },
    { author: customers[9]._id, text: 'Anyone from HSR want to join a Sunday morning dog walk group?', tags: ['dogs', 'hsr'], city: 'Bengaluru' },
    { author: customers[12]._id, text: 'Tip: freeze a Kong with curd and peanut butter. Keeps the dog busy for an hour.', tags: ['tips', 'dogs'], city: 'Bengaluru' },
    { author: customers[30]._id, text: 'Where can I get cat vaccination done in Vijay Nagar, Indore?', tags: ['cats', 'indore'], city: 'Indore' },
    { author: customers[33]._id, text: 'Found a lost beagle near Palasia square. Please DM if he is yours.', tags: ['lostandfound', 'indore'], city: 'Indore' },
    { author: customers[6]._id, text: 'Keeping my dog chained outside all day, he is fine with it. Why do people make a fuss?', tags: ['dogs'], city: 'Bengaluru', status: 'hidden', moderation: { at: daysAgo(1), reason: 'Auto-quarantined pending safety review' } },
    { author: customers[15]._id, text: 'Cheap Labrador puppies for sale, no papers needed, cash only. DM me.', tags: ['sale'], city: 'Bengaluru' },
  ]);
  const comments = await Comment.create([
    [0, 1, 'Cubbon Park has a lovely dog-friendly section early morning.'], [0, 3, 'Try Lalbagh too. Very shaded.'], [0, 7, 'Congrats Bruno!'],
    [1, 2, 'Fluffy Spa in HSR is great with cats.'], [1, 5, 'Seconding Fluffy Spa.'], [2, 0, 'Thank you doctor, very useful.'], [2, 4, 'Sharing with my neighbours.'],
    [3, 9, 'Well done!'], [4, 11, 'Count me in!'], [4, 13, 'What time do you start?'], [5, 14, 'Tried this, works well.'],
    [6, 31, 'Mehta clinic in Vijay Nagar is good.'], [7, 32, 'Hope he finds his family.'], [8, 18, 'That is not okay. Dogs need shelter and company.'],
    [9, 20, 'Only an idiot would buy from you, scammer. Get lost.'], [9, 22, 'Reported.'],
  ].map(([p, c, text], i) => ({ post: posts[p]._id, author: customers[c]._id, text, createdAt: daysAgo(2 - i * 0.05) })));
  const counts = new Map();
  for (const c of comments) counts.set(String(c.post), (counts.get(String(c.post)) ?? 0) + 1);
  const reactions = [[0, 1], [0, 2], [0, 5], [1, 0], [3, 4], [3, 8], [5, 0], [5, 2], [2, 9], [2, 10]];
  await Reaction.create(reactions.map(([p, c]) => ({ post: posts[p]._id, user: customers[c]._id, type: 'like' })));
  const reactionCounts = new Map();
  for (const [p] of reactions) reactionCounts.set(p, (reactionCounts.get(p) ?? 0) + 1);
  for (const [i, post] of posts.entries()) await Post.updateOne({ _id: post._id }, { commentCount: counts.get(String(post._id)) ?? 0, reactionCount: reactionCounts.get(i) ?? 0 });
  return { posts, comments };
}

export async function seedAdoption(customers, vendors, admin) {
  const rescuer = vendors.find((v) => v.baseKind === 'vet').owner;
  const base = { vaccinated: true, city: 'Bengaluru', locality: 'Indiranagar' };
  const [chikki, bholu, pepsi, dumpy, scam] = await AdoptionListing.create([
    { ...base, postedBy: customers[13]._id, name: 'Chikki', species: 'cat', sex: 'female', ageMonths: 3, status: 'open', description: 'Rescued kitten, litter trained and playful. Looking for an indoor home.' },
    { ...base, postedBy: rescuer._id, name: 'Bholu', species: 'dog', breed: 'Indie', sex: 'male', ageMonths: 18, status: 'open', sterilized: true, locality: 'Koramangala', description: 'Gentle indie, good with children and other dogs.' },
    { ...base, postedBy: customers[17]._id, name: 'Pepsi', species: 'dog', sex: 'female', ageMonths: 5, status: 'pending_review', description: 'Street puppy found near a construction site, needs a loving home.' },
    { ...base, postedBy: customers[20]._id, name: 'Dumpy', species: 'dog', breed: 'Beagle', sex: 'male', ageMonths: 30, status: 'adopted', description: 'Beagle, family relocating abroad. Adopted already.' },
    { ...base, postedBy: customers[15]._id, name: 'Rocky', species: 'dog', breed: 'Labrador Retriever', sex: 'male', ageMonths: 4, status: 'removed', moderation: { by: admin._id, at: daysAgo(2), reason: 'Asked adopters for an advance payment' }, description: 'Lab puppy. Pay Rs 5000 advance to book.' },
  ]);
  const home = { type: 'apartment', hasOtherPets: false, hasChildren: true, experience: 'Had a cat for 10 years' };
  await AdoptionApplication.create([
    { listing: chikki._id, lister: chikki.postedBy, applicant: customers[3]._id, status: 'submitted', message: 'We live in a netted apartment and would love Chikki.', home },
    { listing: bholu._id, lister: rescuer._id, applicant: customers[7]._id, status: 'shortlisted', message: 'We have a big family and a fenced garden.', home: { ...home, type: 'independent_house' } },
    { listing: bholu._id, lister: rescuer._id, applicant: customers[9]._id, status: 'rejected', statusNote: 'Home unsuitable', message: 'Looking for a guard dog.', home },
    { listing: dumpy._id, lister: dumpy.postedBy, applicant: customers[22]._id, status: 'approved', message: 'Experienced with beagles.', home, compliance: { status: 'certified', certifiedBy: admin._id, certifiedAt: daysAgo(5), homeCheck: { status: 'passed', at: daysAgo(6) } } },
  ]);
  for (const [l, n] of [[chikki, 1], [bholu, 2], [dumpy, 1]]) await AdoptionListing.updateOne({ _id: l._id }, { applicationCount: n });
  return { scam };
}

export async function seedReports(customers, social, adoption, admin) {
  const [, , , , , , , , cruelPost, scamPost] = social.posts;
  const rudeComment = social.comments[14];
  await Report.create([
    { targetType: 'post', targetId: cruelPost._id, reporter: customers[18]._id, reason: 'animal_cruelty', severity: 'high', quarantined: true, details: 'Dog is left chained outside all day without water.', createdAt: daysAgo(1) },
    { targetType: 'comment', targetId: rudeComment._id, reporter: customers[19]._id, reason: 'harassment', severity: 'medium', details: 'Abusive comment aimed at another member.', createdAt: daysAgo(0.5) },
    { targetType: 'adoption_listing', targetId: adoption.scam._id, reporter: customers[2]._id, reason: 'fraud', severity: 'medium', status: 'actioned', resolution: 'Listing removed; poster warned.', resolvedBy: admin._id, resolvedAt: daysAgo(2), details: 'Asks for an advance payment to book the puppy.' },
    { targetType: 'post', targetId: scamPost._id, reporter: customers[21]._id, reason: 'spam', severity: 'low', status: 'dismissed', resolution: 'Not spam: a local seller, no action.', resolvedBy: admin._id, resolvedAt: daysAgo(1) },
  ]);
}

export async function seedAnnouncements(admin) {
  await Announcement.create([
    { title: 'Monsoon care tips are live', body: 'Read our vet-approved guide to tick control and paw care this monsoon, now in Community.', audience: 'all', sentBy: admin._id, recipientCount: 36, createdAt: daysAgo(6) },
    { title: 'Payout schedule update', body: 'Booking and marketplace settlements now run every Monday. See Earnings for details.', audience: 'vendors', sentBy: admin._id, recipientCount: 17, createdAt: daysAgo(2) },
  ]);
}

export async function seedTags(rng, pets) {
  const hex = () => Array.from({ length: 4 }, () => rng.int(65536).toString(16).padStart(4, '0')).join('');
  const tags = Array.from({ length: 14 }, (_, i) => ({
    code: `rl-${hex()}`, serial: `NV-RL${String(i + 1).padStart(4, '0')}`, batch: 'realistic',
    ...(i < 8 && { status: 'active', pet: pets[i]._id, owner: pets[i].owner, activatedAt: daysAgo(30 - i), scanCount: i * 2, profile: { showPhone: i % 2 === 0, message: 'Please call my family if you find me.' } }),
  }));
  await NfcTag.create(tags);
}
