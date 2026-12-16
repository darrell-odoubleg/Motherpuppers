// The site's starting content, copied from the WordPress site (motherpuppers.net) on 2026-12-16.
// Loaded into the database once, on first start; after that everything is edited on /admin.
//
// Each page is a list of blocks; render.js draws each block type and admin.js knows its fields.
// Rich text fields hold a small set of HTML (p, strong, em, a, ul/ol/li, br).

const U = '/wp-content/uploads';
const GALLERY = [
  ['elementor/thumbs/image000004-2-repk7045hceh1aialihkdiknuhiwyl05f4ryuf8q4e.jpg', 'Turf play area with toys for dog boarding at Mother Puppers'],
  ['elementor/thumbs/image000003-2-repk6z6baid6pojnr02xt0t793njqvwf304hd5a4am.jpg', 'Outdoor play yard at Mother Puppers dog boarding in Great Falls, MT'],
  ['elementor/thumbs/image000002-2-repk6xamwuam2gme1z9oo1aa2bwtbhoyeqtielcwn2.jpg', 'Play area with colorful dog playhouse and balls at Mother Puppers'],
  ['elementor/thumbs/image000001-3-repk6wcsq09bqunr7gv23jitgy1g3sl82m60xbeata.jpg', 'Self-contained dog boarding kennels at Mother Puppers'],
  ['elementor/thumbs/image000000-1-repk6veyj681f8p4cygfj1rcvk62w3hhqhijg1fozi.jpg', 'Dog resting in a boarding kennel at Mother Puppers'],
  ['elementor/thumbs/image000007-1-repit7lxga8o0wu0cho0skwn0oxy7sc0wop0nr2hq6.jpg', 'Dogs playing in the outdoor yard during dog boarding at Mother Puppers in Great Falls, MT'],
  ['elementor/thumbs/image000006-1-repiuc0zm5rzw57ash4z9spgk9eqershe8qwanekam.jpg', 'Playful Belgian Malinois dog jumping outdoors at Mother Puppers pet daycare facility.'],
  ['elementor/thumbs/image000005-1-repixt1iv4j4sa5pih6czf5rkiajuiks7fih4g97b2.jpg', 'Dog rolling on its back with a toy in the play yard'],
  ['elementor/thumbs/image000004-1-repi8pqmfc6kv0lt14pvx93sp7ytddyqf8kuxjgjem.jpg', 'Dog playing with a red ball at Mother Puppers'],
  ['elementor/thumbs/image000003-1-repi8nuy1o407sojc3wms9kvig82xzr9qz9vyzjbr2.jpg', 'Happy dog lounging on the turf at Mother Puppers'],
  ['elementor/thumbs/image000002-1-repi8lz9o01fkkr9n33dna1ybohciljt2pyx0fm43i.jpg', 'Dog playing on climbing equipment at Mother Puppers'],
  ['elementor/thumbs/image000001-2-repi8j5r3hxklqvd3jvhxsrkjiv8vi8m2c0gklqam6.jpg', 'Two dogs playing with a red ball on the turf at Mother Puppers'],
  ['elementor/thumbs/image000008-repi7qyleguyxg0bo7oouzvqpyq8gl4nygfw6aw3su.jpg', 'Happy dog with a red ball in the play yard at Mother Puppers'],
].map(([f, alt]) => ({ src: `${U}/${f}`, alt }));

const VACCINES = 'Current Rabies, DA2PPV (Parvo/Distemper) &amp; Bordetella vaccinations are required for services.';
const bio = (journey, love, life) => `<p><strong>My Journey with Animals</strong></p>${journey}<p><strong>What I Love About Mother Puppers</strong></p>${love}<p><strong>Life Outside the Kennel</strong></p>${life}`;

const pages = [
  {
    slug: '', name: 'Home', theme: 'home',
    blocks: [
      { type: 'intro', heading: 'Welcome to Mother Puppers', image: `${U}/2026/11/August-scaled.jpg`, image_alt: 'Mother Puppers front entrance at 4930 10th Ave S, Great Falls, MT', subheading: 'Where Every Tail Tells a Happy Story',
        text: "<p>At Mother Puppers, we’re more than just a kennel—we’re a home away from home for your four-legged family members. As a small, locally owned business offering dog boarding in Great Falls, plus daycare and grooming, we take pride in getting to know each dog personally—their quirks, favorite treats, and what makes their tails wag. Our smaller size lets us focus on what matters most: creating a calm, comfortable, and loving environment where every pup feels safe, happy, and cared for like one of our own. Whether your pup is staying overnight, spending the day playing, or getting freshened up with a groom, they'll be treated like family from the moment they arrive.</p>" },
      { type: 'services', heading: 'Everything Your Pup Needs', items: [
        { icon: 'dog', title: 'Boarding', text: 'Cozy accommodations with 6+ outdoor playtimes daily and endless belly rubs.', link: '/boarding/' },
        { icon: 'paw', title: 'Daycare', text: "Let your dog exercise and play while you work. They'll come home happy and tired!", link: '/daycare/' },
        { icon: 'grooming', title: 'Grooming', text: "From basic baths to full spa days, we'll have your pup looking and feeling their best.", link: '/grooming/' },
        { icon: 'bag', title: 'Retail', text: 'Pop into Mother Puppers and sniff around our shop—everything’s picked with tails in mind!', link: '/retail/' },
      ] },
      { type: 'features', heading: 'Why Choose Mother Puppers for Dog Boarding in Great Falls?', style: 'plain', items: [
        { icon: 'dollar', title: 'Affordable Rates', text: 'Quality care at fair, upfront prices—because every pup deserves a PAWSitive, Affordable, and Worry-Free Space.' },
        { icon: 'shield', title: 'Clean & Safe', text: 'Our self-contained kennels feature raised, non-slip flooring to keep every space clean, dry, and comfortable.' },
        { icon: 'pin', title: 'Locally Owned & Experienced', text: 'Proudly owned and operated in Great Falls by CMR graduate Tammie, who brings 15+ years of pet boarding and veterinary care experience. Pet CPR & First Aid trained.' },
        { icon: 'heart', title: 'Small & Personal', text: 'We keep a small guest list so every pup gets individual attention—no overcrowding, no stress, just happy, relaxed pups. It’s dog boarding in Great Falls that feels just like home.' },
      ] },
      { type: 'cta', heading: "Your Pup's Next Adventure Starts Here!", note: '', join_label: 'Join the Pack' },
      { type: 'reviews', image: `${U}/2025/11/bark-tacular-2.png`, image_alt: 'Bark-tacular Feedback! Paws Up! Mother Puppers customer reviews' },
      { type: 'facebook', heading: 'Pup-dates from the Pack' },
    ],
  },
  {
    slug: 'hours', name: 'Hours',
    blocks: [
      { type: 'text', html: '<p>Plan your visit! Here are the Mother Puppers hours for boarding, daycare, and grooming.</p>', align: 'center' },
      { type: 'hours' },
      { type: 'image', src: `${U}/2026/11/August-scaled.jpg`, alt: 'Mother Puppers hours: our front entrance at 4930 10th Ave S, Great Falls, MT', size: 'medium' },
      { type: 'heading', text: 'Questions About Mother Puppers Hours?', level: 2 },
      { type: 'text', align: 'center', html: '<p>Our drop-off and pick-up times end a little before closing so our team has time to get every pup fed, settled, and ready to go home. Need a different time, or have a question about a holiday stay? Give us a call at 406.401.PAWS. We’re always happy to help you plan your pup’s visit!</p>' },
    ],
  },
  {
    slug: 'boarding', name: 'Boarding',
    blocks: [
      { type: 'heading', text: 'Give Your Pup a Vacation Too!', level: 1 },
      { type: 'text', align: 'center', html: '<p><em>Planning a trip? Your furry friend deserves a fun, safe place to stay with dog boarding at Mother Puppers.</em></p><p>Mother Puppers is locally owned right here in Great Falls, and we treat every guest like part of the pack. Whether your pup is staying one night or a whole week, our goal is simple: a happy, tired pup at pick-up and a worry-free trip for you. Want them coming home fresh and clean? Ask about adding a groom to the end of their stay!</p>' },
      { type: 'list', heading: 'What Your Pup Will Enjoy:', items: ['Self-contained kennels with raised, non-slip flooring', 'At least six outdoor playtimes daily at no extra charge', 'Fun activities including water play, bubbles, sunshine, and ball play', 'Supervised care from experienced staff', "Feeding on your pup's regular schedule", 'Medication given by trained staff', 'Personal attention in our small, cozy space', 'Lots of love, belly rubs, and ear scratches'] },
      { type: 'list', heading: 'What to Bring for Dog Boarding:', items: ["Your dog's regular food, <strong>required</strong> (pack extra in case of delays)", 'Medications in their original packaging, including vitamins, supplements, and probiotics. No pill cases, baggies, or meds mixed into food, please.', 'Favorite blanket, toy, or treats'] },
      { type: 'prices', items: [{ name: 'One Dog', price: '$48 per Night' }, { name: 'Second Dog, Same Household (Shared Kennel)', price: '+$28 per Night' }, { name: 'Three or More Dogs', price: 'Call for Pricing' }] },
      { type: 'text', align: 'center', html: `<p><em>${VACCINES}</em></p>` },
      { type: 'cta', heading: '', join_label: 'Join the Pack' },
      { type: 'gallery', heading: '', images: GALLERY },
    ],
  },
  {
    slug: 'daycare', name: 'Daycare',
    blocks: [
      { type: 'heading', text: 'A Day of Play While You’re Away!', level: 1 },
      { type: 'image', src: `${U}/2025/11/daycare-pic-814x1024.jpg`, alt: 'Two happy dogs relaxing with their tongues out at daycare at Mother Puppers in Great Falls, MT', size: 'small' },
      { type: 'heading', text: 'Let us take the leash off your hands!', level: 2 },
      { type: 'heading', text: 'Our Unique Approach', level: 3 },
      { type: 'text', align: 'center', html: '<p>Unlike traditional daycare, where dogs mix with strangers, our daycare is only for dogs from the same family. Whether you have one dog or several, your pups play in a safe, supervised space. No strange dogs, no stress, just personal care and attention.</p>' },
      { type: 'list', heading: "What's Included in Daycare:", items: ['Roomy outdoor play yards', 'Fresh water available at all times', 'Caring, trained staff', 'Toys and games to keep their minds busy', 'Plenty of exercise—and a tired, happy pup at pickup time'] },
      { type: 'list', heading: 'Perfect For:', items: ['Solo pups who want one-on-one attention, with no strange dogs', 'Families with more than one dog who want them to play together', "Families who want their dogs to stay active while they're at work", 'Pet parents who want a calm, stress-free place'] },
      { type: 'list', heading: '', items: ['Available Monday - Friday', 'Reservations Required (space is limited)'] },
      { type: 'text', align: 'center', html: '<p>Give your dog a day full of play—and come home to a happy, relaxed best friend!</p>' },
      { type: 'prices', items: [{ name: 'Daycare, Per Dog', price: '$28 per Day' }] },
      { type: 'text', align: 'center', html: `<p><em>${VACCINES}</em></p>` },
      { type: 'cta', heading: '', join_label: 'Join the Pack' },
    ],
  },
  {
    slug: 'grooming', name: 'Grooming',
    blocks: [
      { type: 'heading', text: 'Grooming Services', level: 1 },
      { type: 'accordion', items: [
        { title: 'Bath & Brush—Starting at $40', body: '<ul><li>Bath with Premium Shampoo</li><li>Brush Out</li><li>Blow Dry</li><li>Light Trimming (Face, Paw Pads, and Sanitary Area)</li><li>Nail Trim</li></ul><p><em>Grooming prices based on dog size, breed, coat condition, and temperament.</em></p>' },
        { title: 'Full Groom—Starting at $63', body: '<ul><li>Bath with Premium Shampoo</li><li>Brush Out</li><li>Blow Dry</li><li>Full Haircut / Styling</li><li>Nail Trim</li></ul><p><em>Grooming prices vary based on dog size, breed, coat condition, and temperament.</em></p>' },
        { title: 'Add-Ons', body: '<ul><li>Anal Gland Expression</li><li>Coat Conditioning</li><li>De-shedding (Loose Undercoat Removal)</li><li>Ear Cleaning / Plucking</li><li>Eye Cleaning</li><li>Finishing Spray</li><li>Flea / Tick Baths</li><li>Nail Grind</li><li>Specialty Shampoos</li><li>Teeth Brushing</li></ul><p><em>Ask about add-on pricing when booking.</em></p>' },
        { title: 'Grooming Glossary', body: '<ul><li><strong>Anal Gland Expression</strong> – Relief and comfort for your pet</li><li><strong>Brush Out</strong> – De-matting or thorough brushing between full grooms</li><li><strong>Ear Cleaning</strong> – Basic ear cleaning with or without plucking</li><li><strong>Face Trim</strong> – Eyes and muzzle area trimming (especially for breeds with hair over eyes)</li><li><strong>Nail Grind</strong> – Smooth filing for a polished finish without sharp edges</li><li><strong>Nail Trim</strong> – Professional nail trimming for your pet’s comfort and health</li><li><strong>Paw Pad Trim</strong> – Trimming hair between paw pads for better traction and hygiene</li><li><strong>Sanitary Trim</strong> – Trimming around private areas for hygiene</li><li><strong>Teeth Brushing</strong> – Quick dental hygiene service</li></ul>' },
      ] },
      { type: 'text', align: 'center', html: `<p class="lead">Sign up through our reservation app, then call us to book your pup's groom!</p><p><em>${VACCINES}</em></p>` },
      { type: 'cta', heading: '', join_label: 'Click to Register' },
      { type: 'gallery', heading: 'Tails of Transformation', images: [
        ['2026/11/Pumbaa-Grooming-Post.png', 'Pumbaa before and after grooming'], ['2026/11/Bailey-B4-and-After.png', 'Bailey before and after grooming'], ['2026/11/Suki-Grooming-Post.png', 'Suki before and after grooming'],
        ['2026/11/Walter-683x1024.png', 'Walter after grooming'], ['2026/11/Simba-Grooming-Post.png', 'Simba before and after grooming'], ['2026/11/Orion-Grooming-for-Post.png', 'Orion before and after grooming'], ['2026/11/Schatzi-Grooming-Post.png', 'Schatzi before and after grooming'],
      ].map(([f, alt]) => ({ src: `${U}/${f}`, alt })), tall: true },
    ],
  },
  {
    slug: 'retail', name: 'Retail',
    blocks: [
      { type: 'heading', text: 'Products for Your Best Friend', level: 1 },
      { type: 'text', align: 'center', html: "<p>Dog treats, toys, and more, carefully selected for your pup's health, happiness, and fun!</p>" },
      { type: 'gallery', heading: '', images: [
        { src: `${U}/2025/11/image000000-839x1024.jpg`, alt: 'Dog treats and chews for sale at Mother Puppers' },
        { src: `${U}/2025/11/toys-1024x570.jpg`, alt: 'Dog toys for sale at Mother Puppers' },
        { src: `${U}/2025/11/image000001-1024x1024.jpg`, alt: 'Bubble Lick holiday edition flavored dog bubbles' },
      ] },
      { type: 'heading', text: 'Everything Your Pup Needs, All in One Place', level: 2 },
      { type: 'text', align: 'center', html: '<p>At Mother Puppers, we believe every good dog deserves the best. Along with our top-notch boarding, daycare, and grooming, you’ll find a handpicked collection of dog treats, toys, and premium products made to keep tails wagging. Not sure what your pup would like? Just ask, and we’ll help you pick the perfect treat or toy.</p>' },
      { type: 'brands', items: [
        { image: `${U}/2025/11/Bubble-lick-color.png`, alt: 'Bubble Lick logo', title: 'The Most Fun Your Dog Will Have with Bubbles!', text: "Bubble Lick isn't just any bubble solution—these are specially made edible bubbles that dogs can safely catch, lick, and eat! It's pure entertainment for pups of all ages.", link: '/bubble/' },
        { image: `${U}/2025/11/Etta-Says-color-1.png`, alt: 'Etta Says! dog treats logo', title: 'Dog Treats Your Pup Will Go Crazy For', text: 'Etta Says! makes premium dog chews and treats with all-natural ingredients from verified farms across the USA.', link: '/etta/' },
        { image: `${U}/2025/11/hills300-1.png`, alt: "Hill's Science Diet dog food logo", title: 'Science-Backed Nutrition Your Dog Deserves', text: "Hill's Pet Nutrition has been a trusted name in pet food for over 85 years, backed by veterinarians and pet nutritionists worldwide.", link: '/hills/' },
        { image: `${U}/2025/11/Petlink-color-2-1.png`, alt: 'PetLink logo', title: 'PetLink Microchips', text: 'PetLink provides reliable pet identification solutions that help reunite lost pets with their families.', link: '/petlink/' },
      ] },
      { type: 'features', heading: 'Why Shop at Mother Puppers?', style: 'circle', items: [
        { icon: 'bag', title: 'Shop at Drop-Off', text: 'Grab treats or a new toy when you drop off or pick up your pup from boarding, daycare, or grooming.' },
        { icon: 'pin', title: 'Proudly Local', text: 'Shop local, wag local! Every purchase supports a locally owned Great Falls business.' },
        { icon: 'heart', title: 'Service with a Wag', text: 'We know your pup by name! Ask us anytime—we’ll help you find something they’ll love.' },
      ] },
    ],
  },
  {
    slug: 'bubble', name: 'Bubble Lick', parent: 'retail',
    blocks: [
      { type: 'brand', image: `${U}/2025/11/Bubble-lick-color.png`, alt: 'Bubble Lick logo', heading: 'What Is Bubble Lick?', text: "<p>Bubble Lick makes flavored, edible bubbles just for dogs! They're made with food-grade ingredients and natural flavors. That means they're safe to chase, catch, and lick!</p>" },
      { type: 'list', heading: 'Why Pups Love Bubble Lick:', items: ['Irresistible to chase and pop', 'Safe to lick and catch', 'Keeps their mind busy', 'Gets them up and moving', 'Creates bonding time with you'] },
      { type: 'list', heading: 'Why Pet Parents Love It:', items: ['Made in the USA', 'Food-grade, safe-to-lick ingredients with natural flavors', 'No sticky residue—great indoors or out', 'Comes with a wand and works in bubble machines too'] },
      { type: 'list', heading: 'Perfect For:', items: ['Outdoor playtime in the yard', 'Puppy play and training', 'High-energy dogs who need entertainment', 'Dogs who love to jump and play', 'Fun at parties and playdates', 'Creating joyful memories with your pup'] },
      { type: 'text', align: 'center', html: '<p><em>Simply blow bubbles and watch your pup jump, chase, and have a blast!</em></p><p><strong>Available in-store! Ask us which flavor your pup will love best.</strong></p>' },
    ],
  },
  {
    slug: 'etta', name: 'Etta Says', parent: 'retail',
    blocks: [
      { type: 'brand', image: `${U}/2025/11/Etta-Says-color-1.png`, alt: 'Etta Says! dog treats logo', heading: 'Why Pups (and Pet Parents) Love Etta Says!', text: '<p><strong>Etta Says! treats are made and sourced in the USA with 100% all-natural ingredients from verified American farms.</strong></p><p>At Mother Puppers, we only carry treats we’d feel good giving our own pups, and Etta Says! makes the cut. Their simple, single-protein recipes make it easy to know exactly what your pup is snacking on, from picky eaters to pups who love a good chew.</p>' },
      { type: 'list', heading: 'What Makes Etta Says! So Good:', icon: 'check', items: ['Single-protein options like Lamb Liver and Duck Jerky', 'Long-lasting chews keep pups happily busy', 'Helps support dental health', 'A tasty reward pups can’t resist, perfect for training'] },
      { type: 'text', align: 'center', html: '<p>Available in-store! Stop by to see which <strong>Etta Says!</strong> favorites we have in stock, and we’ll help you find the perfect chew for your pup.</p>' },
    ],
  },
  {
    slug: 'hills', name: 'Hill’s', parent: 'retail',
    blocks: [
      { type: 'brand', image: `${U}/2025/11/hills300-1.png`, alt: "Hill's Science Diet dog food logo", heading: 'Why We Carry Hill’s', text: '<p>Hill’s Science Diet is made with high-quality ingredients and backed by science. Each food is designed to meet your dog’s needs at every stage of life.</p>' },
      { type: 'list', heading: 'Hill’s Science Diet:', items: ['Puppy food for growing dogs', 'Adult formulas for everyday health', 'Senior food for older dogs', 'Food for sensitive stomachs and skin', 'Weight management options', 'Food for small and large breeds'] },
      { type: 'list', heading: 'Benefits of Hill’s:', icon: 'check', items: ['#1 vet-recommended brand in the U.S.', 'Proven antioxidants to support a healthy immune system', 'Made with high-quality, natural ingredients', 'No artificial colors, flavors, or preservatives', 'Complete &amp; balanced nutrition for every life stage', 'Made in the USA with global ingredients'] },
      { type: 'text', align: 'center', html: '<p><strong>Available by special order!</strong><br>Just contact us and let us know which Hill’s Science Diet formula your pup eats. Orders usually arrive in about a week (holidays may take a little longer). We’ll call you as soon as it’s in, and you pay when you pick it up. Boarding soon? We’re happy to hold it until your pup’s stay!</p>' },
    ],
  },
  {
    slug: 'petlink', name: 'Petlink', parent: 'retail',
    blocks: [
      { type: 'brand', image: `${U}/2025/11/Petlink-color-2-1.png`, alt: 'PetLink logo', heading: 'Keep Your Pup Safe & Found', text: '<p>A microchip is your dog’s permanent ID, and the best chance of getting them home if they’re ever lost. At Mother Puppers, we make microchipping easy: we take care of everything, start to finish.</p>' },
      { type: 'list', heading: 'How It Works:', items: ['<strong>We implant the microchip.</strong> It’s quick and only takes a moment.', '<strong>We complete the registration for you.</strong> We fill out the paperwork and register your pet with PetLink.', '<strong>You finish setting up your account.</strong> Watch for an email from PetLink, then log in and set your own password. From there, you can update your contact information anytime.'] },
      { type: 'list', heading: 'Why We Use PetLink:', items: ['Lifetime registration with no annual or renewal fees', '24/7 lost pet support, every day of the year', 'Free lost pet posters and social media alerts', 'Add up to 2 emergency contacts to your pet’s profile'] },
      { type: 'text', align: 'center', html: '<p><strong>Already microchipped?</strong> Bring your dog in and we can scan for an existing chip.<br>Ask our staff about microchipping during your next visit, or call us at <a href="tel:4064017297">406.401.PAWS (7297)</a>!</p>' },
    ],
  },
  {
    slug: 'contacts', name: 'Contact',
    blocks: [
      { type: 'contact', heading: "Have Questions? We're All Ears!", subheading: 'Contact Mother Puppers—we’d love to hear from you!',
        text: '<p>Whether you’re booking your pup’s first stay, scheduling a groom, or just have a question, we’re happy to help. Call, email, or fill out our contact form, and a member of the pack will get back to you soon.</p>' },
      { type: 'heading', text: 'Visit or Contact Us', level: 2 },
      { type: 'text', align: 'center', html: '<p>Stop by during business hours to pick up treats and toys for your pup, or just to say hi to the pack! We’re open Monday–Friday, 7:30 AM–6:00 PM, and Saturday, 11:00 AM–4:00 PM. Grooming appointments are booked by phone, so give us a call.</p>' },
      { type: 'map' },
    ],
  },
  {
    slug: 'about', name: 'About',
    blocks: [
      { type: 'intro', heading: 'Meet the Pack Behind Mother Puppers', image: `${U}/2025/11/quilt.jpg`, image_alt: 'Mother Puppers quilt', subheading: 'The Mother Puppers Story', small: true,
        text: '<p>Mother Puppers began with a simple belief: every dog deserves loving, personal care in a safe, stress-free place. As a lifelong dog lover and Great Falls local, owner Tammie saw too many pups getting lost in the shuffle at large, crowded facilities. She wanted to create something different—a place where dogs are treated like family, not just clients. Here, we take the time to know every pup’s personality, quirks, and favorite scratching spot. Founded in 2023, Mother Puppers combines 15+ years of pet care experience with a true love for animals.</p>' },
      { type: 'features', heading: 'Why Pet Parents Choose Mother Puppers', style: 'circle', items: [
        { icon: 'star', title: 'Experience You Can Trust', text: 'Our owner has 15+ years of pet care experience. We bring vet care know-how, Pet CPR & First Aid training, and confidence giving medications. Add spotless cleaning and sanitation standards, and you can rest easy knowing your pup is in expert hands.' },
        { icon: 'ruler', title: 'Smaller Is Better', text: 'We’re small by design—because your dog deserves more than just a spot in a crowded kennel. Every pup gets one-on-one attention, extra cuddles, and personalized care to make their stay comfortable and stress-free. We’d rather give exceptional care to a few than rushed care to many.' },
        { icon: 'calendar', title: 'From Day One', text: 'Tammie’s journey began at just 14 in a local grooming and pet store. She’s cared for everything from hamsters and rabbits to farm animals and exotics. She was cross-trained as a vet assistant and even ran her own small farm. For her, pet care isn’t just a job—it’s a lifelong calling.' },
        { icon: 'paw', title: 'P.A.W.S. Philosophy', text: 'PAWSitive Atmosphere\nAffordable Rates\nWorry-Free Experience\nSpace Designed for Comfort' },
        { icon: 'pin', title: 'Great Falls Proud', text: 'Locally owned and operated on the East End, we’re proud to provide the quality pet care our community deserves. We’re your neighbors—and we treat your pets like family.' },
        { icon: 'gem', title: 'Transparent & Honest', text: 'Clear, upfront pricing\nPhoto updates & check-ins\nHonest answers, always' },
      ] },
      { type: 'team', heading: 'Meet Our Pup-Parents', people: [
        { name: 'Tammie', role: 'Head Pup-Parent', photo: `${U}/2026/02/Tammie-Purple-1-300x300.jpeg`, bio: bio(
          '<p>Animals have been my entire world for as long as I can remember. I started working with pets professionally at just 14, gaining experience in grooming, pet retail, boarding, and veterinary clinics. But honestly? My love for animals started way before that. Growing up, I had just about every pet you can imagine—dogs, cats, turtles, lizards, frogs, scorpions, snakes, chinchillas, ferrets, rabbits, hamsters, rats, mice, gerbils, birds, fish, and even farm animals like sheep, pigs, ducks, geese, turkeys, and pheasants! I raised pigs and sheep for 4-H and eventually became a leader, teaching other kids the same passion for animal care that shaped my life.</p><p>Before opening Mother Puppers in 2023, I worked as a Boarding Supervisor at a local veterinary clinic where I was cross-trained as a veterinary assistant. I’m trained in Pet CPR &amp; First Aid and medication administration, which gives me confidence handling any situation your pet might face. But beyond the credentials, it’s the lifetime of hands-on experience—from bottle-feeding baby animals to caring for seniors—that truly prepared me for this work.</p>',
          '<p>What I love most is that I finally get to create the kind of pet care experience I’ve always dreamed of—one that’s personal, compassionate, and truly puts animals first. I knew exactly what I wanted Mother Puppers to be: a place where every dog feels safe, loved, and cared for like they’re my own. I pour my heart into every detail—from keeping the facility spotlessly clean (no “kennel smell” here!) to making sure each pup gets individual attention. Opening Mother Puppers has been a dream come true because I get to combine all my experience with my lifelong passion for animals, and I get to share that with the Great Falls community.</p>',
          '<p>I’ve been married over 20 years, and my husband and I have three kids—one living her adult life, one in college in Hawaii (living the dream!), and our youngest working on his high school career. Add four dogs to the mix, and our household is always buzzing! Despite the chaos, we make family time a priority and love creating memories together.</p>') },
        { name: 'Megan', role: 'Assistant Pup-Parent', photo: `${U}/2026/02/Megan-Purple-1.jpeg`, bio: bio(
          '<p>I have a lifelong passion for working with dogs that began in childhood. Growing up in a household with dogs, I developed early hands-on experience through regular pet-sitting services for neighbors in my community. After high school, I rescued my first dog and enjoyed eight wonderful years as his owner, which deepened my understanding of canine care and the human-animal bond. My genuine enthusiasm for working with dogs continues to drive my commitment to providing exceptional pet care services.</p>',
          '<p>Building meaningful relationships with both our canine clients and their owners is what I find most rewarding about my role at Mother Puppers. Getting to know each dog’s unique personality and understanding their owners’ specific care preferences allows me to provide personalized, attentive service that strengthens the trust our clients place in us.</p>',
          '<p>When I’m not caring for our four-legged clients, you’ll find me cheering on my favorite football team or exploring the great outdoors. Whether it’s hiking, camping, or simply enjoying nature, I love any activity that combines fresh air with quality time—especially if dogs are involved!</p>') },
        { name: 'Samantha', role: 'Assistant Pup-Parent', photo: `${U}/2026/03/galaxyai-image-1773949280707.png`, bio_photo: `${U}/2026/02/Samantha-for-Web-Site-1-300x200.jpg`, bio: bio(
          '<p>I’ve been passionate about animals my entire life, caring for a diverse range of pets including rats, dogs, birds, and many others. My professional experience includes several years working at a veterinary clinic, where I gained valuable hands-on knowledge of animal health and behavior. I’ve been a proud member of the Mother Puppers team for several years now, and at home, I have two beloved pets of my own—a dog and a cat who has fully embraced his canine side!</p>',
          '<p>What I love most about Mother Puppers is being part of a close-knit team within a locally-owned business. This environment allows me to build meaningful relationships with both our wonderful clients and their pets. One of the most rewarding aspects of my work is watching each dog’s unique personality emerge as they become comfortable with me. Their playful, joyful spirits and sweet temperaments make every day special.</p>',
          '<p>My favorite animal is the hippo! When I’m not caring for pets at Mother Puppers, you’ll find me enjoying the outdoors—kayaking and hiking with my dog. And yes, my adventurous cat joins us on these excursions too!</p>') },
        { name: 'Raven', role: 'Assistant Pup-Parent', photo: `${U}/2026/10/Raven-3.jpg`, bio_photo: `${U}/2026/10/Raven-300x200.jpg`, bio: bio(
          '<p>I’ve always loved animals for as long as I can remember. I’ve also always had my mind set on some type of career that dealt with animals. My life has been very animal centered.</p>',
          '<p>I love how interactive it is with the owners, and I love getting to know each and every one of the pups!</p>',
          '<p>I mainly spend most of my time inside, baking sourdough, playing video games, and watching my favorite movies. But I do go up to the mountains a lot as it’s one of my favorite places!</p>') },
        { name: 'Tanner', role: 'Assistant Pup-Parent', photo: `${U}/2026/02/Tanner-Purple-1.jpeg`, bio: bio(
          '<p>Growing up in a dog-loving family, I’ve spent years caring for pets at every stage of life. I’m experienced in daily care, behavior, and building strong bonds with the animals I work with. One of my favorite memories at Mother Puppers was meeting Sadie Sue in 2023—her loving, people-oriented personality is exactly why I love what I do!</p>',
          '<p>I love that our owner is so dedicated to excellence in everything we do. She invests countless hours ensuring every detail is perfect—from the care we provide to the experience our clients have. The facility is always immaculately clean and fresh, which speaks volumes about our commitment to quality. It’s inspiring to work somewhere that truly prioritizes both the dogs and their families, and I’m proud to be part of a team that sets such high standards for pet care.</p>',
          '<p>My dogs are my shadow crew! They insist on sleeping with me every night, and when I’m away, they’re completely lost. The cutest thing? They sprint to the door every time they hear a car door shut, just in case it’s me coming home. That kind of loyalty and love is exactly why I adore working with dogs every day!</p>') },
        { name: 'Kelly', role: 'Assistant Pup-Parent', photo: `${U}/2026/03/Mother-Puppers-M.png`, bio: bio(
          '<p>My family dog was a little cream-colored Chihuahua mix named Taffy, and I had a chocolate lab named Roscoe. I still miss them both. These days I’m a cat mom because of costs and apartment living, so I had to find another way to get my dog fix. A few years ago, I volunteered at the Great Falls Animal Shelter, which gave me training and handling experience. I lucked out when I joined Mother Puppers last year. It can be challenging, but it sure is rewarding work.</p>',
          '<p>Mother Puppers is a family-owned neighborhood business that I love to work for <em>and</em> support. I love the owner’s management style: she’s organized, approachable, and direct. The dogs are the number one priority, with teamwork a close second.</p>',
          '<p>I’m a sunshine girl and love summer. I enjoy meditation and yoga in Gibson Park, and going to trivia night at the Celtic Cowboy with my sister and anyone else who wants to join. I also work seasonally as a school photographer, traveling all over Montana. I want to be a country girl, but I like my metal music and my amenities!</p>') },
        { name: 'Skylar', role: 'Assistant Pup-Parent', photo: `${U}/2026/02/Skylar-Purple-2.jpeg`, bio: bio(
          '<p>I’ve been with Mother Puppers since day one—working here for 2 years since we first opened our doors. At home, I’m a proud pet parent to a cat and three dogs, so I understand firsthand what families look for in quality pet care.</p>',
          '<p>I love that I get to work alongside my mom every day while doing what I’m passionate about caring for dogs! Whether I’m playing fetch with tennis balls or running around with the hose on a hot day, seeing the pups happy and energetic makes every shift rewarding</p>',
          '<p>“My cat’s name is Poe-Tay-Toe (yes, like the potato!), and she’s obsessed with her spring toys. She’ll bat them around the house for hours—it’s her favorite pastime!”</p>') },
      ] },
      { type: 'team', heading: 'Meet Our Pup-Stylists', people: [
        { name: 'Mie', role: 'Pup-Stylist', photo: `${U}/2026/03/Mother-Puppers-M.png`, bio: bio(
          '<p>I relocated to Great Falls from Japan in 2003 and have been providing professional grooming services since 2005. With 20 years of hands-on experience, I offer essential grooming services including bathing, brushing, nail trimming, and haircuts that keep dogs clean, comfortable, and healthy. My approach focuses on providing reliable, consistent care that meets the everyday grooming needs of our clients and their pets.</p>',
          '<p>I truly enjoy the variety that comes with meeting and grooming different dogs every day—no two days are ever the same. I’m fortunate to work alongside a supportive team and leadership that values quality care. What stands out most about Mother Puppers is our commitment to maintaining a clean, safe environment where every animal receives attentive care and supervision. It’s rewarding to be part of a facility that prioritizes the well-being of the pets entrusted to us.</p>',
          '<p>I’m a proud dog mom to three Yorkies, each unique in their own way with their own grooming needs. They keep me busy and bring so much joy to my life!</p>') },
        { name: 'Shannon', role: 'Pup-Stylist', photo: `${U}/2026/03/Shannon.png`, bio: bio(
          '<p>All started at age 9 in dog 4-H, where I learned to groom my Sheltie and long-haired Shepherd mix over 11 years. In high school, I joined FFA and showed Polled Herefords for 4 years, learning to shave, wash, fluff, and shape them for shows.</p><p>After graduation, I apprenticed with a local Cocker Spaniel show breeder, learning pet clips and show grooms in exchange for kennel work. Two years later, I moved to a grooming salon where I mastered breed-specific styles for Schnauzers, terriers, Shih Tzus, Poodles, and Bichons. Over nearly 29 years, I’ve continued learning from every groomer and salon I’ve worked with.</p>',
          '<p>I love the one-on-one time I can spend with each dog. It keeps them—and me—calm and relaxed, creating a stress-free grooming experience that helps the dogs actually enjoy being groomed. After nearly 29 years of grooming, I’ve learned that this approach brings out the best in every pet.</p>',
          '<p>I enjoy helping my husband with projects around our little hobby farm. We love working on improvements like adding a porch to our small barn for better sunset views over the hills in our back pasture and making the loft more accessible with outside stairs for my husband’s woodworking space.</p><p>Other things I love are hiking, camping, and watching the sunrise and sunset. We’ve been married for 26 years and have two wonderful daughters, ages 21 and 12. We each have our own dogs: a 12-year-old mini Dachshund, a 7-year-old Parson Russell Terrier, a 5-year-old Standard Poodle, and a 1-year-old large Sheltie. In our spare time, we’ve started bowling for exercise and to improve our game.</p>') },
      ] },
    ],
  },
  {
    slug: 'faq', name: 'FAQs',
    blocks: [
      { type: 'heading', text: "Got Questions? We've Got Answers!", level: 1 },
      { type: 'text', align: 'center', html: '<p>Answers to the questions pet parents ask most about boarding, daycare, and grooming.</p>' },
      { type: 'accordion', items: [
        { title: 'Where are you located?', body: '<p>We’re at 4930 10th Ave South in Great Falls, near Walmart.</p>' },
        { title: 'What are your hours?', body: '<p><strong>Business Hours</strong><br>Monday – Friday: 7:30 AM – 6:00 PM<br>Saturday: 11:00 AM – 4:00 PM<br>Sunday: Closed</p><p><strong>Drop-Off &amp; Pick-Up Hours</strong><br>Monday – Friday: 7:45 AM – 5:45 PM<br>Saturday: 11:00 AM – 3:45 PM<br>Sunday*: 3:00 PM – 4:00 PM<br>*By advance appointment only</p><p><strong>Holiday Closures</strong><br>We’re closed to the public, with no drop-offs or pick-ups, on New Year’s Day, Easter, Memorial Day, Independence Day, Labor Day, Thanksgiving Day, and Christmas Day.</p>' },
        { title: 'How do I book?', body: '<p>Boarding and daycare can be booked online through our <a href="https://pawpartner.com/pz/email/p=949079">reservation app</a>. Grooming is booked by phone.</p>' },
        { title: 'What vaccines do you require?', body: '<p>All services require your dog(s) to be current on Rabies, DA2PPV (Parvo/Distemper), and Bordetella (Kennel Cough). After you register, we’ll request your dog’s vaccine records directly from your veterinarian.</p><p><strong>Need a Bordetella vaccine?</strong> We offer oral Bordetella vaccinations for an additional fee. Please contact us ahead of time to request one before your pup’s visit.</p>' },
        { title: 'What should I bring for boarding?', body: '<p><strong>Food</strong><br>Your pup’s own food is required to help ensure a smooth transition and avoid tummy troubles. We recommend packing extra in case your return is delayed. We keep only a small supply of in-house food for emergencies, available for an additional daily charge.</p><p><strong>Medications</strong><br>Any prescription or over-the-counter medications (including vitamins, supplements, and probiotics) must come in their original bottles or packaging. We <strong>do not</strong> accept pill cases, loose medications in baggies, or medications premixed into food.</p><p><strong>What We Provide</strong><br>Mother Puppers provides bedding and food and water bowls. You’re welcome to bring anything that helps your pup feel at home, like a favorite blanket, toy, or treats.</p>' },
        { title: 'How often does my dog get outside?', body: '<p>Boarding and daycare pups go outside at least six times a day, at no extra charge. For safety, only dogs from the same family go out together.</p>' },
        { title: 'Can my dog be groomed while boarding?', body: '<p>Absolutely! Many pet parents schedule a groom at the end of their pup’s stay, so they head home looking and smelling their best. Give us a call to set it up. (Grooming is booked by phone only.)</p>' },
        { title: "What happens if there's an emergency?", body: '<p>In an emergency, we’ll contact you right away. Whenever possible, we’ll take your pup to your own veterinarian; otherwise, we’ll bring them to the on-call emergency animal hospital for prompt care.</p>' },
        { title: 'Do you sell treats, toys, or food?', body: '<p>Yes! We carry a handpicked selection of toys and treats, including Etta Says! chews and Bubble Lick edible bubbles. Hill’s Science Diet food is available by special order, and we offer PetLink microchipping. Check out our <a href="/retail/">Retail page</a> for details, or ask us in-store!</p>' },
        { title: "Have a question that isn't answered here?", body: '<p>We’re happy to help! Give us a call at <a href="tel:+14064017297">406.401.PAWS (7297)</a>, email us at <a href="mailto:bark@motherpuppers.net">bark@motherpuppers.net</a>, or visit our <a href="/contacts/">Contact page</a>. You’ll also find all of our policies in the client agreement you sign when you register.</p>' },
      ] },
    ],
  },
  {
    slug: 'pup-perks', name: 'Pup Perks',
    blocks: [
      { type: 'heading', text: 'Pup Perks', level: 1 },
      { type: 'heading', text: 'Check out our Pup Perks coupon in the Great Falls Hometown Values Savings Magazine!', level: 2 },
      { type: 'text', align: 'center', html: '<p>Pup Perks are our way of saying thank you to the pet parents who trust us with their pups. Look for our latest coupon in the Hometown Values magazine and save on dog boarding, daycare, or grooming at Mother Puppers. Check back when each new issue comes out for fresh savings!</p>' },
      { type: 'image', src: `${U}/2026/11/HTVWinter.png`, alt: 'Home Town Values', size: 'medium' },
    ],
  },
  {
    slug: 'privacy-policy', name: 'Privacy Policy',
    blocks: [
      { type: 'heading', text: 'Privacy Policy', level: 1 },
      { type: 'text', html: '<p><em>Privacy policy last updated: November 17, 2026</em></p><p>At Mother Puppers, we respect your privacy and only collect the information we need to take great care of your pup. This privacy policy explains what we collect, how we use it, and your choices.</p><h2>Information We Collect</h2><ul><li><strong>Contact form:</strong> When you send us a message, we receive your name, email address, phone number, and anything you write to us.</li><li><strong>Registration and reservations:</strong> When you register or book through our reservation app, we collect your contact information and your pet’s details, such as name, breed, age, feeding and medication instructions, and emergency contacts.</li><li><strong>Vaccine records:</strong> After you register, we request your pet’s vaccine records directly from your veterinarian.</li><li><strong>Website visits:</strong> Like most websites, ours uses cookies and similar tools to keep the site working and to understand how visitors use it.</li></ul><h2>How We Use Your Information</h2><ul><li>Respond to your questions</li><li>Schedule and manage boarding, daycare, and grooming</li><li>Care for your pet safely, including in an emergency</li><li>Contact you about your pet’s stay or appointment</li></ul><h2>We Never Sell Your Information</h2><p>We do not sell, rent, or trade your personal information. We only share it when needed to care for your pet (for example, with your veterinarian or an emergency animal hospital) or when required by law.</p><h2>Outside Services on Our Website</h2><p>Our website includes features from other companies, such as Google Maps, Google and Facebook reviews, and our Facebook feed. Reservations are handled through a third-party reservation app. These companies may collect information according to their own privacy policies.</p><h2>Cookies</h2><p>You can accept or decline non-essential cookies using the cookie banner on our site. You can also adjust cookie settings in your web browser.</p><h2>Keeping Your Information Safe</h2><p>We take reasonable steps to protect your information and only keep it as long as we need it for your pet’s care and our business records.</p><h2>Children’s Privacy</h2><p>Our website and services are intended for adults. We do not knowingly collect information from children under 13.</p><h2>Your Choices</h2><p>You can ask us to update or delete your contact information at any time by reaching out to us.</p><h2>Questions About This Privacy Policy?</h2><p>Mother Puppers LLC<br>4930 10th Ave S, Great Falls, MT 59405<br>406.401.PAWS (7297)<br><a href="mailto:bark@motherpuppers.net">bark@motherpuppers.net</a></p>' },
    ],
  },
];

const settings = {
  business_name: 'Mother Puppers',
  legal_name: 'Mother Puppers LLC',
  tagline: 'Boarding, Daycare & Grooming',
  street: '4930 10th Ave S',
  city: 'Great Falls',
  state: 'MT',
  zip: '59405',
  phone_display: '406.401.PAWS (7297)',
  phone_short: '406.401.PAWS',
  phone_tel: '4064017297',
  email: 'bark@motherpuppers.net',
  maps_url: 'https://maps.app.goo.gl/tRGs5NXLPWCRCMuS9',
  booking_url: 'https://pawpartner.com/pz/email/p=949079',
  facebook_url: 'https://www.facebook.com/motherpuppers.gf/',
  instagram_url: 'https://www.instagram.com/motherpuppers.gf/',
  google_reviews_url: 'https://www.google.com/maps/search/?api=1&query=Mother+Puppers+4930+10th+Ave+S+Great+Falls+MT',
  google_rating: '4.8',
  google_review_count: '92',
  facebook_rating: '5.0',
  logo: `${U}/2026/03/Mother-Puppers-Logo-2026-1024x534.png`,
  hours_business: ['Monday - Friday: 7:30 AM - 6:00 PM', 'Saturday: 11:00 AM - 4:00 PM', 'Sunday: Closed'],
  hours_dropoff: ['Monday - Friday: 7:45 AM - 5:45 PM', 'Saturday: 11:00 AM - 3:45 PM', 'Sunday*: 3:00 PM - 4:00 PM', '*By advance appointment only'],
  holidays: ["New Year's Day", 'Easter', 'Memorial Day', 'Independence Day', 'Labor Day', 'Thanksgiving Day', 'Christmas Day'],
  holidays_note: "We're closed to the public, with no drop-offs or pick-ups, on these holidays:",
  // For Google (opening hours in the page's structured data): 24-hour times.
  opening_hours: [{ days: 'Mo-Fr', opens: '07:30', closes: '18:00' }, { days: 'Sa', opens: '11:00', closes: '16:00' }],
  paws: ['PAWSitive', 'Affordable', 'Worry-Free', 'Space'],
};

module.exports = { pages, settings };
