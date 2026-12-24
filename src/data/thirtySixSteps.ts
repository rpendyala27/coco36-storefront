/**
 * Who does a step. The order is the journey (grower → maker → COCO36 →
 * courier → you), and it is the order /36-steps shows two names in.
 */
export const ACTORS = [
  { id: 'grower',  label: 'Grower' },
  { id: 'maker',   label: 'Maker' },
  { id: 'coco36',  label: 'COCO36' },
  { id: 'courier', label: 'Courier' },
  { id: 'you',     label: 'You' },
] as const;

export type StepActor = (typeof ACTORS)[number]['id'];

export interface Step {
  number: number;            // 1–36; shown zero-padded
  title: string;
  description: string;
  /** Who does the step, read from its approved sentence. The page shows them in ACTORS order, whatever the order here. */
  by: StepActor[];
}

export interface Phase {
  id: string;                // deep-link anchor on /36-steps: keep
  number: string;            // "I", "II", ...
  title: string;
  subtitle: string;          // "Steps 01–06" (en dash)
  steps: Step[];
}

/**
 * COCO36's 36 steps. The titles and descriptions are Rohan's approved copy
 * (SF-36STEPS, 23 Dec 2026), locked to the character by
 * tests/unit/sf36Steps.test.ts: do not reword, re-punctuate or re-spell them.
 * The page, the server snapshot, the homepage hero tiles and the lot passport
 * all read this list.
 */
export const PHASES: Phase[] = [
  {
    id: 'origin',
    number: 'I',
    title: 'Origin & Sourcing',
    subtitle: 'Steps 01–06',
    steps: [
      { number: 1, by: ['coco36'], title: 'Origin selection',         description: 'We choose regions where each crop thrives.' },
      { number: 2, by: ['coco36'], title: 'Named source',             description: 'We buy from named growers, estates and makers—never anonymous brokers.' },
      { number: 3, by: ['coco36'], title: 'Land & ethical standards', description: 'We partner with growers committed to healthy soil, deforestation-free land and zero child labour.' },
      { number: 4, by: ['grower'], title: 'Variety',                  description: 'The grower selects varieties aligned to our flavour and quality guidelines.' },
      { number: 5, by: ['grower'], title: 'Harvest timing',           description: 'The grower harvests at peak ripeness, guided by our quality standards.' },
      { number: 6, by: ['grower'], title: 'First-mile collection',    description: 'The grower collects the harvest and moves it to processing.' },
    ],
  },
  {
    id: 'processing',
    number: 'II',
    title: 'Processing & Making',
    subtitle: 'Steps 07–12',
    steps: [
      { number: 7,  by: ['maker'],           title: 'Cleaning & sorting', description: 'The maker removes debris, foreign matter and under-grade stock.' },
      { number: 8,  by: ['maker'],           title: 'Primary processing', description: 'The maker runs primary processing: fermenting, hulling, crushing or pressing.' },
      { number: 9,  by: ['maker', 'grower'], title: 'Drying & curing',    description: 'The grower or maker dries and cures the crop to safe storage moisture.' },
      { number: 10, by: ['maker'],           title: 'Making',             description: 'The maker transforms the crop—roasting, milling, extraction or refining (skipped for whole crops like vanilla pods).' },
      { number: 11, by: ['maker'],           title: 'Standardising',      description: 'The maker standardises the batch to spec: sieving, conditioning or ageing.' },
      { number: 12, by: ['maker'],           title: 'Grading',            description: 'The maker grades and sorts the batch by size and quality.' },
    ],
  },
  {
    id: 'quality',
    number: 'III',
    title: "Maker's Quality & Lot Record",
    subtitle: 'Steps 13–18',
    steps: [
      { number: 13, by: ['maker'], title: "Maker's QC",         description: 'The maker tests the batch against its technical specification (TDS).' },
      { number: 14, by: ['maker'], title: "Maker's packing",    description: 'The maker seals the ingredient in food-grade primary packs or bulk bags.' },
      { number: 15, by: ['maker'], title: "Maker's lot number", description: 'The maker prints its batch/lot number on every pack.' },
      { number: 16, by: ['maker'], title: 'Origin record',      description: 'The maker logs production date, origin and facility against that lot number.' },
      { number: 17, by: ['maker'], title: 'Lot documentation',  description: 'The maker issues lot documents: invoice, packing list, TDS and COA where applicable.' },
      { number: 18, by: ['maker'], title: 'QA release',         description: "The maker's QA team clears and releases the lot for shipment." },
    ],
  },
  {
    id: 'craft',
    number: 'IV',
    title: 'Import & Receiving',
    subtitle: 'Steps 19–24',
    steps: [
      { number: 19, by: ['coco36'],          title: 'Purchase order',      description: 'We issue a PO specifying product, grade, pack format (retail or bulk) and quantity.' },
      { number: 20, by: ['coco36', 'maker'], title: 'Freight & import',    description: 'The lot ships direct from the maker; we import international lots and clear customs.' },
      { number: 21, by: ['coco36'],          title: 'Order check',         description: 'We verify the delivery against our PO: product, grade, pack format and quantity.' },
      { number: 22, by: ['coco36'],          title: 'Incoming inspection', description: 'In quarantine we check seals, condition and shelf life, and inspect a sample from every lot.' },
      { number: 23, by: ['coco36'],          title: 'Document match',      description: "We match the maker's lot number on the packs to the lot documents and COA." },
      { number: 24, by: ['coco36'],          title: 'Lot approval',        description: 'Approved lots enter stock; anything else stays in quarantine or is returned.' },
    ],
  },
  {
    id: 'logistics',
    number: 'V',
    title: 'Storage, Packing & Dispatch',
    subtitle: 'Steps 25–30',
    steps: [
      { number: 25, by: ['coco36'], title: 'COCO36 lot code & record', description: "We assign a COCO36 lot code linked to the maker's lot number, checks and documents." },
      { number: 26, by: ['coco36'], title: 'Correct storage',          description: 'We store stock in dry or cool conditions suited to each ingredient.' },
      { number: 27, by: ['coco36'], title: 'Pack sizes',               description: 'We pack bulk lots into COCO36 packs, each stamped with its COCO36 lot code.' },
      { number: 28, by: ['coco36'], title: 'Earliest expiry first',    description: 'We pick earliest-expiry lots first and log the COCO36 lot code on each order.' },
      { number: 29, by: ['coco36'], title: 'Transit packing',          description: 'We pack orders for safe transit and double-check the lot code as we pack.' },
      { number: 30, by: ['coco36'], title: 'Dispatch',                 description: 'We hand the parcel to our courier with tracking.' },
    ],
  },
  {
    id: 'kitchen',
    number: 'VI',
    title: 'Kitchen & Feedback',
    subtitle: 'Steps 31–36',
    steps: [
      { number: 31, by: ['courier'], title: 'Last-mile delivery', description: 'The courier delivers the order to your door.' },
      { number: 32, by: ['you'],     title: 'Arrival check',      description: 'Tell us within the reporting window if anything arrives damaged, wrong, missing or expired.' },
      { number: 33, by: ['coco36'],  title: 'Storage & handling', description: 'We share clear storage and handling guidance to keep every ingredient at its best.' },
      { number: 34, by: ['you'],     title: 'Your craft',         description: 'You turn the ingredient into your bake.' },
      { number: 35, by: ['coco36'],  title: 'Feedback',           description: 'We review quality feedback batch by batch.' },
      { number: 36, by: ['coco36'],  title: 'Back to origin',     description: 'We share what we learn with our growers and makers to improve the next harvest.' },
    ],
  },
];
