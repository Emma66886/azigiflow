import type { GoalCategory, TaskPriority } from '../../../shared/domain.js';

export interface PlaybookTask {
  title: string;
  description: string;
  priority: TaskPriority;
  /** Only dated when the member gives a timeframe; never invented. */
  timeSensitive: boolean;
}

export interface Playbook {
  category: GoalCategory;
  triggers: RegExp;
  goal: { title: string; description: string };
  tasks: PlaybookTask[];
}

const task = (
  title: string,
  description: string,
  priority: TaskPriority,
  timeSensitive = false,
): PlaybookTask => ({ title, description, priority, timeSensitive });

export const PLAYBOOKS: Playbook[] = [
  {
    category: 'home_safety',
    triggers:
      /\b(safer|safety|falls?|falling|trip(ping)?|grab bars?|rugs?|stairs|railings?|smoke (alarm|detector)s?|lighting|night ?lights?)\b/i,
    goal: {
      title: 'Make the home safer',
      description: 'Reduce trip hazards and check that safety devices around the house work.',
    },
    tasks: [
      task(
        'Walk through each room with a home safety checklist',
        'Look for loose rugs, cords across walkways and areas that are hard to see at night.',
        'high',
        true,
      ),
      task(
        'Test smoke and carbon monoxide alarms',
        'Press the test button on each alarm and replace batteries in any that stay quiet.',
        'high',
        true,
      ),
      task(
        'Ask about installing grab bars in the bathroom',
        'A handyman or a local home repair program can advise on placement and fitting.',
        'medium',
      ),
      task(
        'Add night lights between the bedroom and bathroom',
        'Plug-in lights with a sensor turn on automatically when it gets dark.',
        'medium',
      ),
      task('Secure or remove loose rugs', 'Non-slip backing or rug tape keeps edges flat.', 'low'),
    ],
  },
  {
    category: 'health_appointments',
    triggers:
      /\b(doctor|gp|check-?up|physical|appointment|dentist|dental|eye exam|optometrist|clinic|primary care|annual (visit|exam)|hearing test)\b/i,
    goal: {
      title: 'Arrange a routine healthcare appointment',
      description: 'Get a routine visit on the calendar with everything ready beforehand.',
    },
    tasks: [
      task(
        "Find the clinic's phone number and opening hours",
        'The number is usually on a recent letter, appointment card or the clinic website.',
        'high',
        true,
      ),
      task(
        'Call the clinic to request an appointment time',
        'Ask for a time that suits you and write down the date once they confirm it.',
        'high',
        true,
      ),
      task(
        'Write down questions to bring to the appointment',
        'Keep a short list somewhere easy to find so nothing is forgotten on the day.',
        'medium',
      ),
      task(
        'Check your insurance card for the member services number',
        'Member services can confirm what a routine visit costs before you go.',
        'medium',
      ),
      task(
        'Plan how you will get to the appointment',
        'Decide on a ride or route a few days ahead.',
        'low',
      ),
    ],
  },
  {
    category: 'transportation',
    triggers:
      /\b(rides?|transport(ation)?|bus(es)?|taxi|shuttle|get around|no longer drive|don'?t drive|stopped driving)\b/i,
    goal: {
      title: 'Find reliable transportation',
      description: 'Line up dependable ways to get to appointments, shops and visits.',
    },
    tasks: [
      task(
        'List the regular trips you make each week',
        'Include appointments, shopping and visits so you can see what needs covering.',
        'high',
      ),
      task(
        'Look up community ride programs in your area',
        'Many towns run volunteer driver or dial-a-ride services for older residents.',
        'medium',
        true,
      ),
      task(
        'Ask a friend or neighbour about a backup ride',
        'A backup option helps when a usual ride falls through.',
        'medium',
      ),
      task(
        'Keep ride service phone numbers in one place',
        'A card by the phone or a note in your phone works well.',
        'low',
      ),
    ],
  },
  {
    category: 'social_connection',
    triggers:
      /\b(lonely|loneliness|isolated|meet (new )?people|make friends|club|community cent(er|re)|senior cent(er|re)|volunteer(ing)?|book group|social)\b/i,
    goal: {
      title: 'Stay connected with people',
      description: 'Build a few regular, low-effort ways to spend time with others.',
    },
    tasks: [
      task(
        'Note two or three activities you have enjoyed before',
        'Past interests are a good guide to groups you might like now.',
        'medium',
      ),
      task(
        'Look up the schedule at a nearby community center',
        'Many centers publish weekly activities and welcome drop-in visitors.',
        'high',
        true,
      ),
      task(
        'Set up a regular call with a friend or relative',
        'A standing time each week makes it easy to keep in touch.',
        'medium',
      ),
      task(
        'Try one new group activity this month',
        'Pick something short and nearby to start.',
        'low',
      ),
    ],
  },
  {
    category: 'technology',
    triggers:
      /\b(smart ?phone|cell ?phone|mobile phone|tablet|ipad|computer|laptop|video calls?|zoom|facetime|email account|wi-?fi|apps?)\b/i,
    goal: {
      title: 'Feel confident with everyday technology',
      description: 'Learn the few things on your devices that matter most to you.',
    },
    tasks: [
      task(
        'Write down the three things you most want to do on your device',
        'Starting with a short list keeps practice focused.',
        'high',
      ),
      task(
        'Ask the library about free technology help sessions',
        'Libraries and community centers often offer one-to-one help.',
        'medium',
        true,
      ),
      task(
        'Turn on larger text and louder ringtones',
        'These settings are usually under Display and Sound.',
        'medium',
      ),
      task(
        'Practise one video call with a family member',
        'A short practice call makes the next one easier.',
        'low',
      ),
    ],
  },
  {
    category: 'daily_living',
    triggers:
      /\b(groceries|grocery|meals?|cooking|cook|cleaning|laundry|errands|meal delivery|chores|housework)\b/i,
    goal: {
      title: 'Make daily chores easier',
      description: 'Find support for the household tasks that take the most energy.',
    },
    tasks: [
      task(
        'List the chores that feel hardest right now',
        'This makes it easier to decide where help would matter most.',
        'high',
      ),
      task(
        'Compare grocery delivery options nearby',
        'Check delivery fees, minimum orders and whether phone orders are accepted.',
        'medium',
      ),
      task(
        'Ask about local meal programs',
        'Community meal services often deliver hot or frozen meals.',
        'medium',
        true,
      ),
      task(
        'Set up a simple weekly routine',
        'Spreading chores across the week keeps each day light.',
        'low',
      ),
    ],
  },
  {
    category: 'paperwork',
    triggers:
      /\b(paperwork|forms?|bills|documents|papers|benefits application|renewal|organi[sz]e (my )?(papers|documents|files))\b/i,
    goal: {
      title: 'Get important paperwork in order',
      description: 'Keep key documents and bills organised and easy to find.',
    },
    tasks: [
      task(
        'Gather important documents into one folder',
        'IDs, insurance cards and recent statements are a good start.',
        'high',
        true,
      ),
      task(
        'Make a list of regular bills and their due dates',
        'One list makes it easier to spot anything missed.',
        'medium',
      ),
      task(
        'Choose one spot for mail that needs action',
        'A tray or folder by the door works well.',
        'low',
      ),
      task(
        'Note any forms you would like help completing',
        'The concierge team can help you find the right support.',
        'medium',
      ),
    ],
  },
  {
    category: 'housing',
    triggers:
      /\b(move|moving|downsiz\w*|apartment|senior living|retirement community|assisted living|new home)\b/i,
    goal: {
      title: 'Plan a possible move',
      description: 'Work out what you need from a next home and what a move would involve.',
    },
    tasks: [
      task(
        'Write down what you need in your next home',
        'Think about stairs, distance to family, shops and transport.',
        'high',
      ),
      task(
        'Sort belongings into keep, give away and sell',
        'Work one room at a time so it stays manageable.',
        'medium',
      ),
      task(
        'Call or visit two places you are considering',
        'Ask about costs, waiting lists and what is included.',
        'medium',
        true,
      ),
      task('Talk with family about timing', 'Agree on a rough timeline before committing.', 'low'),
    ],
  },
  {
    category: 'caregiving',
    triggers: /\b(caregiver|caregiving|care for my|caring for|look after my|respite)\b/i,
    goal: {
      title: 'Get support with caregiving',
      description: 'Share the load so caring for someone stays sustainable.',
    },
    tasks: [
      task(
        'Write down the care tasks you handle each week',
        'A clear list makes it easier to ask others for specific help.',
        'high',
      ),
      task(
        'Look up local caregiver support groups',
        'Groups meet in person or online and offer practical tips.',
        'medium',
        true,
      ),
      task(
        'Ask a relative or friend to cover one regular task',
        'Even one covered task each week can make a difference.',
        'medium',
      ),
      task('Schedule a regular break for yourself', 'Protect time to rest and recharge.', 'low'),
    ],
  },
];

export const FACT_PATTERNS: {
  pattern: RegExp;
  key: string;
  value: (match: RegExpMatchArray) => string;
}[] = [
  {
    pattern: /\b(i|and) (live|am living) (alone|by myself|on my own)\b/i,
    key: 'living_situation',
    value: () => 'Lives alone',
  },
  {
    pattern: /\bi live with my (husband|wife|partner|daughter|son|sister|brother|family)\b/i,
    key: 'household',
    value: (match) => `Lives with their ${match[1]!.toLowerCase()}`,
  },
  {
    pattern: /\b(i (don'?t|do not|no longer|can'?t) drive|stopped driving|don'?t have a car)\b/i,
    key: 'transport_access',
    value: () => 'Does not drive',
  },
  {
    pattern: /\b(mornings?|afternoons?|evenings?) (are|is|work|works) (best|better)\b/i,
    key: 'schedule_preference',
    value: (match) => `Prefers ${match[1]!.toLowerCase().replace(/s$/, '')}s`,
  },
];
