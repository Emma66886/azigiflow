import type { GoalCategory, UserRole } from '../../shared/domain.js';

export const DEMO_PASSWORD = 'aggiflow-demo-2026';

export interface SeedUser {
  email: string;
  displayName: string;
  role: UserRole;
  profile?: {
    timezone: string;
    phone: string | null;
    smsOptIn: boolean;
  };
}

/** Fictional personas. None of these people exist. */
export const SEED_USERS: SeedUser[] = [
  {
    email: 'rosa@example.com',
    displayName: 'Rosa Delgado',
    role: 'member',
    profile: { timezone: 'America/Chicago', phone: '+15550100123', smsOptIn: true },
  },
  {
    email: 'alex@example.com',
    displayName: 'Alex Morgan',
    role: 'member',
    profile: { timezone: 'Europe/London', phone: null, smsOptIn: false },
  },
  { email: 'sam@example.com', displayName: 'Sam Rivera', role: 'concierge' },
  { email: 'lee@example.com', displayName: 'Lee Okafor', role: 'concierge' },
  { email: 'ops@example.com', displayName: 'Jordan Pike', role: 'admin' },
];

export interface SeedResource {
  slug: string;
  title: string;
  summary: string;
  category: GoalCategory;
  organization: string;
  contact: string | null;
  tags: string[];
}

const REGION = 'Maple Hollow (fictional)';

/** Illustrative listings for a fictional town. Phone numbers use the reserved 555-01xx range. */
export const SEED_RESOURCES: (SeedResource & { region: string; url: string })[] = (
  [
    {
      slug: 'home-safety-visit',
      title: 'Free home safety visit',
      summary:
        'A trained volunteer walks through your home with you, points out trip hazards and helps you test smoke alarms.',
      category: 'home_safety',
      organization: 'Maple Hollow Safe at Home Project',
      contact: '(555) 010-0141',
      tags: ['falls', 'smoke alarms', 'home visit'],
    },
    {
      slug: 'grab-bar-installation',
      title: 'Grab bar and railing installation',
      summary:
        'Low-cost fitting of bathroom grab bars, stair rails and handheld shower heads for residents over 60.',
      category: 'home_safety',
      organization: 'Hollow Valley Handy Helpers',
      contact: '(555) 010-0152',
      tags: ['bathroom', 'grab bars', 'repairs'],
    },
    {
      slug: 'smoke-alarm-program',
      title: 'Smoke and carbon monoxide alarm program',
      summary:
        'Free alarms installed by the volunteer fire auxiliary, with battery replacement once a year.',
      category: 'home_safety',
      organization: 'Maple Hollow Fire Auxiliary',
      contact: '(555) 010-0163',
      tags: ['smoke alarms', 'carbon monoxide'],
    },
    {
      slug: 'community-clinic-scheduling',
      title: 'Community clinic appointment line',
      summary:
        'A phone line for booking routine checkups, flu shots and annual wellness visits at the community clinic.',
      category: 'health_appointments',
      organization: 'Maple Hollow Community Clinic',
      contact: '(555) 010-0174',
      tags: ['checkup', 'wellness visit', 'appointments'],
    },
    {
      slug: 'visit-preparation-guide',
      title: 'Preparing for a doctor visit',
      summary:
        'A printable checklist for writing down questions, listing current medications and bringing the right cards.',
      category: 'health_appointments',
      organization: 'Hollow Valley Health Library',
      contact: null,
      tags: ['checklist', 'questions', 'appointments'],
    },
    {
      slug: 'nurse-advice-line',
      title: 'Nurse information line',
      summary:
        'Registered nurses explain how to reach the right service. For emergencies, always call your local emergency number.',
      category: 'health_appointments',
      organization: 'Valley Health Partners',
      contact: '(555) 010-0185',
      tags: ['nurse', 'information'],
    },
    {
      slug: 'volunteer-driver-network',
      title: 'Volunteer driver network',
      summary:
        'Rides to medical appointments and grocery stores with background-checked volunteer drivers. Book two days ahead.',
      category: 'transportation',
      organization: 'Hollow Valley Neighbours on Wheels',
      contact: '(555) 010-0196',
      tags: ['rides', 'appointments', 'volunteers'],
    },
    {
      slug: 'dial-a-ride',
      title: 'Dial-a-ride shuttle',
      summary:
        'A door-to-door shuttle for older and disabled residents, running weekdays from 8am to 5pm.',
      category: 'transportation',
      organization: 'Maple Hollow Transit',
      contact: '(555) 010-0117',
      tags: ['shuttle', 'accessible'],
    },
    {
      slug: 'senior-center-activities',
      title: 'Senior center weekly activities',
      summary:
        'Chair yoga, card games, a walking group and a Thursday lunch club. Drop-in visitors are welcome.',
      category: 'social_connection',
      organization: 'Maple Hollow Senior Center',
      contact: '(555) 010-0128',
      tags: ['activities', 'lunch club', 'exercise'],
    },
    {
      slug: 'friendly-caller',
      title: 'Friendly caller program',
      summary: 'A volunteer phones you for a chat once or twice a week at a time that suits you.',
      category: 'social_connection',
      organization: 'Hollow Valley Good Neighbours',
      contact: '(555) 010-0139',
      tags: ['phone calls', 'companionship'],
    },
    {
      slug: 'library-book-group',
      title: 'Library book group',
      summary: 'A relaxed monthly book discussion with large-print copies available to borrow.',
      category: 'social_connection',
      organization: 'Maple Hollow Public Library',
      contact: '(555) 010-0140',
      tags: ['books', 'large print', 'monthly'],
    },
    {
      slug: 'tech-help-desk',
      title: 'One-to-one technology help',
      summary:
        'Bring your phone or tablet to the library for patient, step-by-step help with video calls, email and settings.',
      category: 'technology',
      organization: 'Maple Hollow Public Library',
      contact: '(555) 010-0151',
      tags: ['phone', 'tablet', 'video calls'],
    },
    {
      slug: 'scam-awareness-class',
      title: 'Staying safe online class',
      summary:
        'A short class on recognising scam calls, texts and emails, with time for questions.',
      category: 'technology',
      organization: 'Hollow Valley Community College',
      contact: '(555) 010-0162',
      tags: ['scams', 'online safety'],
    },
    {
      slug: 'grocery-delivery-guide',
      title: 'Grocery delivery options',
      summary:
        'A comparison of local stores that deliver, including phone ordering and minimum order amounts.',
      category: 'daily_living',
      organization: 'Maple Hollow Aging Services',
      contact: '(555) 010-0173',
      tags: ['groceries', 'delivery'],
    },
    {
      slug: 'meals-at-home',
      title: 'Meals at home',
      summary:
        'Hot lunches delivered on weekdays, with frozen meals for weekends. Suggested donation only.',
      category: 'daily_living',
      organization: 'Hollow Valley Meals Network',
      contact: '(555) 010-0184',
      tags: ['meals', 'delivery'],
    },
    {
      slug: 'chore-helpers',
      title: 'Chore helper volunteers',
      summary:
        'Help with light housework, yard tidying and changing light bulbs that are hard to reach.',
      category: 'daily_living',
      organization: 'Hollow Valley Handy Helpers',
      contact: '(555) 010-0195',
      tags: ['housework', 'yard'],
    },
    {
      slug: 'paperwork-clinic',
      title: 'Paperwork and forms clinic',
      summary: 'Volunteers help you read letters, fill in forms and organise important documents.',
      category: 'paperwork',
      organization: 'Maple Hollow Aging Services',
      contact: '(555) 010-0106',
      tags: ['forms', 'documents'],
    },
    {
      slug: 'benefits-counselling',
      title: 'Benefits information sessions',
      summary:
        'Free sessions explaining which public programs exist and how to apply. Not financial advice.',
      category: 'paperwork',
      organization: 'Hollow Valley Benefits Desk',
      contact: '(555) 010-0118',
      tags: ['benefits', 'applications'],
    },
    {
      slug: 'housing-options-workshop',
      title: 'Housing options workshop',
      summary:
        'An overview of downsizing, retirement communities and staying at home with support.',
      category: 'housing',
      organization: 'Maple Hollow Aging Services',
      contact: '(555) 010-0129',
      tags: ['downsizing', 'moving'],
    },
    {
      slug: 'moving-helpers',
      title: 'Senior moving helpers',
      summary: 'Help sorting belongings, packing and arranging donations ahead of a move.',
      category: 'housing',
      organization: 'Hollow Valley Move Mates',
      contact: '(555) 010-0130',
      tags: ['moving', 'packing'],
    },
    {
      slug: 'caregiver-circle',
      title: 'Caregiver support circle',
      summary:
        'A friendly fortnightly group for people caring for a partner or parent. Meets in person and online.',
      category: 'caregiving',
      organization: 'Valley Caregivers Network',
      contact: '(555) 010-0142',
      tags: ['support group', 'caregivers'],
    },
    {
      slug: 'respite-sitters',
      title: 'Respite sitter service',
      summary:
        'A trained companion stays with your loved one for a few hours so you can take a break.',
      category: 'caregiving',
      organization: 'Valley Caregivers Network',
      contact: '(555) 010-0153',
      tags: ['respite', 'breaks'],
    },
  ] satisfies SeedResource[]
).map((resource) => ({
  ...resource,
  region: REGION,
  url: `https://example.org/resources/${resource.slug}`,
}));
