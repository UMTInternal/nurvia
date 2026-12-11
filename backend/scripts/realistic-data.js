// Static tables for seed-realistic.js: who the customers, vendors and staff are. Pure data (no imports), so the
// e2e fixtures can read the same phone numbers and logins the seed creates.

export const OTP_CODE = '123456'; // what OTP_FIXED_CODE is set to in the e2e server

// Staff accounts for permission tests. They also get the base STAFF role (users.read, vendors.read, bookings.read,
// payments.read, orders.read, content.moderate, reports.manage, support.manage, analytics.read); `permissions`
// are the extras on top. The admin-panel roles are all a superset of that base, so "ops" is the base set only.
export const STAFF_ACCOUNTS = {
  ops: { email: 'ops@nurvia.local', password: 'nurvia-ops-pass', name: 'Ops Staff', permissions: ['orders.read', 'support.manage'] },
  finance: { email: 'finance@nurvia.local', password: 'nurvia-finance-pass', name: 'Finance Staff', permissions: ['finance.manage', 'payments.read'] },
};

// ---- Places ----
// [locality, pincode, lat, lng]
export const BENGALURU_AREAS = [
  ['Indiranagar', '560038', 12.9784, 77.6408],
  ['Koramangala', '560034', 12.9352, 77.6245],
  ['HSR Layout', '560102', 12.9116, 77.6474],
  ['Whitefield', '560066', 12.9698, 77.7499],
  ['Jayanagar', '560011', 12.925, 77.5938],
  ['JP Nagar', '560078', 12.9077, 77.5851],
  ['Malleshwaram', '560003', 13.0035, 77.5647],
  ['Bellandur', '560103', 12.9304, 77.6784],
  ['Hebbal', '560024', 13.0358, 77.597],
  ['BTM Layout', '560076', 12.9166, 77.6101],
];
export const INDORE_AREAS = [
  ['Vijay Nagar', '452010', 22.7533, 75.8937],
  ['Palasia', '452001', 22.7244, 75.8839],
  ['Saket Nagar', '452018', 22.7196, 75.8577],
];
export const INDORE_CITY = { slug: 'indore', name: 'Indore', region: 'Madhya Pradesh', center: [75.8577, 22.7196], radiusKm: 30 };

// ---- Customers: 9800000001 .. 9800000036 (1-30 Bengaluru, 31-36 Indore) ----
export const CUSTOMER_NAMES = [
  'Aarav Sharma', 'Ananya Iyer', 'Rohan Gowda', 'Priya Nair', 'Karthik Reddy', 'Sneha Hegde',
  'Vikram Rao', 'Divya Krishnan', 'Arjun Menon', 'Meghana Shetty', 'Rahul Bhat', 'Kavya Murthy',
  'Siddharth Kulkarni', 'Pooja Joshi', 'Nikhil Patil', 'Shruti Pai', 'Varun Naidu', 'Isha Kapoor',
  'Harsha Prasad', 'Lakshmi Venkatesh', 'Abhishek Jha', 'Tanvi Deshpande', 'Manoj Kumar', 'Swati Bansal',
  'Deepak Chandra', 'Nandini Rao', 'Suresh Babu', 'Anjali Mehta', 'Gautam Saxena', 'Rekha Subramanian',
  'Ayush Jain', 'Neha Agrawal', 'Saurabh Joshi', 'Ritu Chouhan', 'Mayank Tiwari', 'Pallavi Dubey',
];
export const customerPhone = (n) => `98000000${String(n).padStart(2, '0')}`; // n = 1..36

export const DOG_BREEDS = [
  ['Labrador Retriever', 29], ['Golden Retriever', 28], ['Indie', 17], ['Beagle', 11], ['Pug', 8],
  ['German Shepherd', 31], ['Shih Tzu', 6], ['Pomeranian', 3], ['Indian Pariah', 19], ['Cocker Spaniel', 13],
];
export const CAT_BREEDS = [['Persian', 4.2], ['Indian shorthair', 3.8], ['Siamese', 3.5], ['Maine Coon', 6.5], ['British Shorthair', 4.8]];
export const PET_NAMES = [
  'Bruno', 'Coco', 'Max', 'Simba', 'Luna', 'Milo', 'Zara', 'Oreo', 'Tommy', 'Daisy', 'Chiku', 'Moti',
  'Sheru', 'Kiwi', 'Bella', 'Leo', 'Ginger', 'Pepper', 'Mochi', 'Biscuit', 'Toffee', 'Rocky', 'Cleo',
  'Whiskers', 'Mittens', 'Shadow', 'Ruby', 'Charlie', 'Lucky', 'Jerry', 'Nala', 'Rex', 'Peanut', 'Mowgli',
  'Tiger', 'Sasha', 'Cooper', 'Misty', 'Buddy', 'Choco', 'Jojo', 'Tuffy', 'Snowy', 'Gizmo', 'Hazel',
  'Archie', 'Maggie', 'Teddy', 'Lily', 'Pluto', 'Bailey', 'Cookie', 'Ollie', 'Fudge', 'Rani', 'Raja',
  'Nemo', 'Mushu', 'Pixie', 'Zoe', 'Appu', 'Kallu', 'Golu', 'Tara', 'Dobby', 'Sultan', 'Kitty', 'Bholu',
];

// ---- Vendors: owner logins 9700000001 .. ----
// kind decides the services and staff below. status 'pending' = awaiting admin approval;
// sellerPending = a shop whose marketplace-seller application is still in review.
// [kind, businessName, owner, city, area index, street, description]
export const VENDORS = [
  ['vet', 'Happy Tails Veterinary Clinic', 'Dr. Meenakshi Rao', 'Bengaluru', 0, '27 12th Main, HAL 2nd Stage', 'Small-animal clinic with in-house diagnostics, open late.'],
  ['vet', 'Koramangala Pet Hospital', 'Dr. Suhas Kamath', 'Bengaluru', 1, '80 Feet Road, 4th Block', 'Multi-doctor hospital with surgery and ICU.'],
  ['vet', 'Whitefield Animal Care', 'Dr. Farah Siddiqui', 'Bengaluru', 3, 'ITPL Main Road', 'Family vets for dogs, cats and exotics.'],
  ['vet', 'Jayanagar Paws Clinic', 'Dr. Raghavendra Bhat', 'Bengaluru', 4, '4th Block, 11th Main', 'Preventive care and vaccination specialists.'],
  ['vet', 'Vijay Nagar Pet Clinic', 'Dr. Aditya Mishra', 'Indore', 0, 'Scheme 54, AB Road', 'Indore clinic for consultations, vaccination and surgery.'],
  ['groomer', 'Fluffy Spa Grooming', 'Reshma Banu', 'Bengaluru', 2, '27th Main, Sector 1', 'Cage-free grooming with breed-specific cuts.'],
  ['groomer', 'Bark & Bubbles Studio', 'Tarun Gupta', 'Bengaluru', 1, '5th Block, Jyothi Nivas College Road', 'Spa baths, de-shedding and hand stripping.'],
  ['groomer', 'Tail Waggers Salon', 'Seema Pillai', 'Bengaluru', 5, '24th Main, 2nd Phase', 'Home-visit grooming available.'],
  ['groomer', 'Pawfect Groomers', 'Komal Verma', 'Indore', 1, 'Janjeerwala Square, Palasia', 'Gentle grooming for anxious pets.'],
  ['boarding', 'Cozy Paws Pet Resort', 'Anil Thomas', 'Bengaluru', 3, 'Varthur Road', 'Air-conditioned suites, daily play and CCTV updates.'],
  ['boarding', 'Happy Stay Daycare', 'Jyoti Kulkarni', 'Bengaluru', 7, 'Sarjapur Road', 'Daycare and overnight boarding with a play yard.'],
  ['trainer', 'Smart Tails Dog Academy', 'Capt. Ravi Shankar', 'Bengaluru', 6, '8th Cross, Malleshwaram', 'Obedience, puppy socialisation and behaviour training.'],
  ['shop', 'Paw Mart Indiranagar', 'Imran Sheikh', 'Bengaluru', 0, '100 Feet Road', 'Food, treats, toys and walk gear.'],
  ['shop', 'Pet Bazaar Jayanagar', 'Lata Srinivas', 'Bengaluru', 4, '9th Block', 'Premium pet food and health supplements.'],
  ['shop', 'Malwa Pet Supplies', 'Ankit Jain', 'Indore', 0, 'Scheme 78, Vijay Nagar', 'Everyday pet supplies with fast local delivery.'],
  ['shop-pending', 'Doggo Depot', 'Yash Malhotra', 'Bengaluru', 2, '19th Main, HSR Layout', 'New pet store applying to sell on Nurvia.'],
  ['groomer-pending', 'Snip & Shine Pet Salon', 'Bhavna Rao', 'Bengaluru', 3, 'Hoodi Circle, Whitefield', 'New salon awaiting approval.'],
];
export const vendorPhone = (i) => `97000000${String(i + 1).padStart(2, '0')}`; // i = index in VENDORS

// [name, paise, minutes]
export const SERVICES = {
  vet: [
    ['General consultation', 50000, 30], ['Vaccination visit', 65000, 30], ['Dental scaling', 250000, 90],
    ['Ultrasound scan', 180000, 45], ['Neutering / spaying', 600000, 120],
  ],
  groomer: [
    ['Bath & blow-dry', 79900, 60], ['Full groom with haircut', 129900, 90], ['De-shedding treatment', 99900, 60], ['Nail trim & ear cleaning', 39900, 30],
  ],
  boarding: [['Day care (full day)', 79900, 480], ['Overnight boarding', 150000, 720]],
  trainer: [['Basic obedience session', 80000, 60], ['Puppy socialisation class', 60000, 60], ['Behaviour assessment', 120000, 90]],
};

// Team per vendor kind: [name, role, title, years]. Phones 9600000001.. in creation order.
export const TEAM = {
  vet: [['Dr. {first} Nair', 'vet', 'Veterinary Surgeon, BVSc', 8], ['Dr. {first} Hegde', 'vet', 'Veterinary Physician, MVSc', 12], ['{first} Reception', 'receptionist', null, null]],
  groomer: [['{first} Stylist', 'groomer', 'Senior Groomer', 6], ['{first} Assistant', 'groomer', 'Groomer', 2]],
  boarding: [['{first} Caretaker', 'boarding_attendant', 'Boarding Attendant', 4]],
  trainer: [['{first} Trainer', 'trainer', 'Certified Dog Trainer', 9]],
};

// Marketplace catalogue every approved seller stocks: [name, brand, category slug, pet types, art kind, colour, accent, [[variant, mrp, price, stock]]]
export const PRODUCT_TEMPLATES = [
  ['Chicken & Veg Adult Dry Food', 'Bark Bistro', 'food', ['dog'], 'bag', '#c2410c', '#fde68a', [['1.2 kg', 649, 549, 40], ['3 kg', 1499, 1199, 25], ['10 kg', 4299, 3399, 8]]],
  ['Puppy Starter Lamb Kibble', 'Bark Bistro', 'food', ['dog'], 'bag', '#7c3aed', '#fbcfe8', [['1 kg', 599, 529, 30], ['3 kg', 1599, 1349, 12]]],
  ['Ocean Fish Wet Food (12 pack)', 'Purrfect Bowl', 'food', ['cat'], 'can', '#0369a1', '#a5f3fc', [['12 x 85 g', 780, 624, 50]]],
  ['Indoor Cat Salmon Dry Food', 'Purrfect Bowl', 'food', ['cat'], 'bag', '#0f766e', '#fecaca', [['1.5 kg', 899, 749, 22], ['4 kg', 2199, 1799, 3]]],
  ['Chicken Jerky Strips', 'Tail Tales', 'treats', ['dog'], 'pouch', '#b45309', '#fed7aa', [['100 g', 349, 279, 60], ['250 g', 799, 599, 30]]],
  ['Lickable Tuna Cat Treats', 'Meowmama', 'treats', ['cat'], 'tube', '#db2777', '#fbcfe8', [['4 tubes', 299, 229, 70]]],
  ['Squeaky Rope Tug Ball', 'Zoomies', 'toys', ['dog'], 'ball', '#ea580c', '#1d4ed8', [['Medium', 399, 299, 45], ['Large', 499, 379, 20]]],
  ['Neem & Aloe Dog Shampoo', 'FurFresh', 'grooming', ['dog'], 'bottle', '#166534', '#d9f99d', [['200 ml', 349, 279, 40], ['500 ml', 699, 529, 18]]],
  ['Tick & Flea Spot-On (pack of 3)', 'VetWise', 'health-care', ['dog'], 'box', '#1d4ed8', '#bfdbfe', [['Small dog', 899, 749, 30], ['Large dog', 1199, 999, 0]]],
  ['Reflective Padded Harness', 'Walkies', 'walk-gear', ['dog'], 'collar', '#e11d48', '#fde047', [['S', 1099, 799, 16], ['M', 1199, 849, 20], ['L', 1299, 899, 9]]],
  ['Cosy Cave Cat Bed', 'Snooze Den', 'beds-home', ['cat'], 'bed', '#9d174d', '#fecdd3', [['One size', 1799, 1299, 11]]],
  ['Clumping Bentonite Litter', 'Meowmama', 'litter-hygiene', ['cat'], 'bag', '#475569', '#bae6fd', [['5 kg', 599, 499, 36], ['10 kg', 1099, 899, 14]]],
];

export const COUPONS = [
  { code: 'PAWSOME20', description: '20% off above Rs 799 (up to Rs 300)', type: 'percent', value: 20, minOrderPaise: 79_900, maxDiscountPaise: 30_000 },
  { code: 'FREESHIP', description: 'Rs 49 off, covers delivery on orders above Rs 499', type: 'flat', value: 4_900, minOrderPaise: 49_900 },
  { code: 'FIRSTBUY', description: 'Rs 150 off your first order', type: 'flat', value: 15_000, minOrderPaise: 49_900, firstOrderOnly: true, perCustomerLimit: 1 },
  { code: 'DIWALI25', description: 'Festive offer (expired)', type: 'percent', value: 25, active: false, expiresDaysAgo: 30 },
];
