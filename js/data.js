// Drop - static content. Pure data, no DOM, no storage, no clock.
// Every user-facing string lives in plain fields here so it can be localized later.
//
// HEALTH CONTENT POLICY: the timelines describe what is commonly reported, never what
// "will" happen. Nothing in this file is medical advice and the wording must stay hedged.

const HOUR = 1;
const DAYH = 24;
const WEEKH = 24 * 7;
const MONTHH = 24 * 30;
const YEARH = 24 * 365;

const svg = (inner) =>
  '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" ' +
  'stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  inner +
  '</svg>';

export const CUSTOM_ID = 'custom';
export const CUSTOM_DEFAULT_MINUTES = 60;
export const CUSTOM_ICON = svg('<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>');

/**
 * @typedef {{afterHours:number,title:string,text:string}} HealthItem
 * @typedef {{id:string,name:string,short:string,icon:string,defaultMinutesPerDay:number,health:HealthItem[],note?:string}} Preset
 */

/** @type {Preset[]} */
export const PRESETS = [
  {
    id: 'vaping',
    name: 'Vaping / nicotine',
    short: 'Vaping',
    icon: svg('<rect x="3" y="12" width="14" height="5" rx="2.5"/><path d="M17 14.5h4"/><path d="M8 8c0-1.6 2-1.6 2-3.2M13 8c0-1.6 2-1.6 2-3.2"/>'),
    defaultMinutesPerDay: 45,
    health: [
      { afterHours: 1 * DAYH, title: 'Nicotine levels fall', text: 'Nicotine in the body drops steeply over the first day. Early cravings and restlessness are common and expected.' },
      { afterHours: 3 * DAYH, title: 'The hardest stretch for many', text: 'Withdrawal is commonly reported to peak around days two to three. Irritability and trouble concentrating are typical and temporary.' },
      { afterHours: 1 * WEEKH, title: 'Cravings shorten', text: 'Many people notice urges arriving less often and passing faster after the first week.' },
      { afterHours: 2 * WEEKH, title: 'Withdrawal easing', text: 'Mood swings and poor concentration commonly begin to settle within two to four weeks.' },
      { afterHours: 1 * MONTHH, title: 'A steadier baseline', text: 'Many people report steadier mood and sleep around a month in. It varies from person to person.' },
      { afterHours: 3 * MONTHH, title: 'Cues, not withdrawal', text: 'By now urges are usually tied to situations and habits rather than physical withdrawal.' },
      { afterHours: 6 * MONTHH, title: 'New routines hold', text: 'Many people find the moments that used to prompt a hit no longer do so automatically.' },
      { afterHours: 1 * YEARH, title: 'One year nicotine-free', text: 'A full cycle of seasons, stresses and celebrations without nicotine.' },
    ],
  },
  {
    id: 'cigarettes',
    name: 'Cigarettes',
    short: 'Smoking',
    icon: svg('<rect x="2" y="13" width="15" height="4" rx="1"/><path d="M13 13v4"/><path d="M20 13v4"/><path d="M18 9c0-1.5 2-1.5 2-3s-2-1.5-2-3"/>'),
    defaultMinutesPerDay: 60,
    health: [
      { afterHours: 1 * HOUR, title: 'Heart rate settles', text: 'Health bodies commonly report that heart rate begins to drop back toward its usual level within the first hour.' },
      { afterHours: 1 * DAYH, title: 'Carbon monoxide clearing', text: 'Carbon monoxide in the blood typically falls toward non-smoker levels within a day or so.' },
      { afterHours: 3 * DAYH, title: 'Withdrawal often peaks', text: 'Cravings and irritability are commonly strongest around day three, then tend to ease over the following weeks.' },
      { afterHours: 2 * WEEKH, title: 'Circulation and breathing', text: 'Circulation and lung function commonly begin to improve between two weeks and three months.' },
      { afterHours: 1 * MONTHH, title: 'Less coughing', text: 'Many people notice less coughing and shortness of breath over the following months.' },
      { afterHours: 3 * MONTHH, title: 'Withdrawal mostly behind', text: 'For most people the physical withdrawal has settled. Remaining urges are usually tied to routines.' },
      { afterHours: 6 * MONTHH, title: 'Easier exertion', text: 'Many people report stairs and exercise feeling easier than they did while smoking.' },
      { afterHours: 1 * YEARH, title: 'Heart risk falling', text: 'Health bodies report that the added risk of heart disease from smoking drops sharply over the first one to two years.' },
    ],
  },
  {
    id: 'alcohol',
    name: 'Alcohol',
    short: 'Alcohol',
    icon: svg('<path d="M7 3h10l-1 7a4 4 0 0 1-8 0L7 3z"/><path d="M12 14v6"/><path d="M8.5 21h7"/>'),
    defaultMinutesPerDay: 120,
    note: 'If you have been drinking heavily every day, stopping abruptly can be dangerous. Talk to a doctor before you stop, and get urgent medical help for severe shaking, confusion, hallucinations or seizures.',
    health: [
      { afterHours: 1 * DAYH, title: 'Alcohol cleared', text: 'The body has usually processed the last drinks. In people who drank heavily every day, withdrawal can begin here and can be serious. See the note above.' },
      { afterHours: 3 * DAYH, title: 'Unsettled sleep is common', text: 'Restless nights and low mood are commonly reported in the first days. They usually pass.' },
      { afterHours: 1 * WEEKH, title: 'Sleep begins to improve', text: 'Many people notice deeper sleep and better hydration after about a week.' },
      { afterHours: 2 * WEEKH, title: 'Clearer mornings', text: 'Many people report more morning energy and fewer stomach complaints.' },
      { afterHours: 1 * MONTHH, title: 'A month off', text: 'Studies of a month without alcohol in regular drinkers have reported improvements in blood pressure and liver markers. Results vary.' },
      { afterHours: 3 * MONTHH, title: 'Steadier mood', text: 'Many people describe a more even mood and better concentration by this point.' },
      { afterHours: 6 * MONTHH, title: 'New defaults', text: 'Social situations and evenings without a drink commonly feel ordinary rather than effortful.' },
      { afterHours: 1 * YEARH, title: 'One year', text: 'A full year of occasions handled without alcohol.' },
    ],
  },
  {
    id: 'porn',
    name: 'Porn',
    short: 'Porn',
    icon: svg('<path d="M3 3l18 18"/><path d="M10.6 5.2A10 10 0 0 1 12 5c6 0 9.5 7 9.5 7a17 17 0 0 1-3 3.9"/><path d="M6.5 6.6A16.5 16.5 0 0 0 2.5 12s3.5 7 9.5 7a9.5 9.5 0 0 0 4-.9"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>'),
    defaultMinutesPerDay: 45,
    health: [
      { afterHours: 1 * DAYH, title: 'First day', text: 'Urges are commonly strongest at the times and places the habit used to happen.' },
      { afterHours: 3 * DAYH, title: 'Restlessness is normal', text: 'Many people report strong urges and restlessness in the first days. An urge passes whether or not it is acted on.' },
      { afterHours: 1 * WEEKH, title: 'Triggers become visible', text: 'After a week many people can name their usual triggers: boredom, stress, being alone late at night.' },
      { afterHours: 2 * WEEKH, title: 'Time back', text: 'Many people notice the reclaimed time and less mental preoccupation.' },
      { afterHours: 1 * MONTHH, title: 'Weaker pull', text: 'Urges are commonly reported as less frequent and easier to let pass. Experiences vary widely.' },
      { afterHours: 3 * MONTHH, title: 'A settled routine', text: 'Many people describe the habit as no longer the default response to stress or boredom.' },
      { afterHours: 1 * YEARH, title: 'One year', text: 'A year of choosing differently, one day at a time.' },
    ],
  },
  {
    id: 'social',
    name: 'Social media',
    short: 'Social',
    icon: svg('<path d="M20 12a8 8 0 0 1-11.8 7L4 20l1.1-3.9A8 8 0 1 1 20 12z"/><path d="M9 11.5h6M9 14h3.5"/>'),
    defaultMinutesPerDay: 120,
    health: [
      { afterHours: 1 * DAYH, title: 'Reflex reaching', text: 'Picking up the phone without deciding to is common on the first day. Noticing it is the start.' },
      { afterHours: 3 * DAYH, title: 'The itch to check', text: 'Many people report a restless urge to check and a sense of missing out. It usually fades.' },
      { afterHours: 1 * WEEKH, title: 'Longer attention', text: 'Many people notice it becoming easier to stay with one task or conversation.' },
      { afterHours: 2 * WEEKH, title: 'Less comparison', text: 'Some people report comparing themselves to others less often.' },
      { afterHours: 1 * MONTHH, title: 'Hours returned', text: 'A month of reclaimed time adds up. Many people report better sleep when evenings are screen-light.' },
      { afterHours: 3 * MONTHH, title: 'A different default', text: 'Idle moments commonly stop triggering the reach for a feed.' },
      { afterHours: 1 * YEARH, title: 'One year', text: 'A year of attention spent on purpose.' },
    ],
  },
  {
    id: 'shortvideo',
    name: 'Short-form video',
    short: 'Shorts',
    icon: svg('<rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M10.5 9.5v5l4-2.5-4-2.5z"/>'),
    defaultMinutesPerDay: 90,
    health: [
      { afterHours: 1 * DAYH, title: 'Automatic opening', text: 'Thumbs going to the app on their own is common on day one.' },
      { afterHours: 3 * DAYH, title: 'Boredom feels louder', text: 'Many people find quiet moments uncomfortable at first. That discomfort usually eases.' },
      { afterHours: 1 * WEEKH, title: 'Longer focus', text: 'Many people notice longer videos, books or work becoming easier to stay with.' },
      { afterHours: 2 * WEEKH, title: 'Evenings stretch', text: 'Time that vanished into scrolling commonly becomes noticeable again.' },
      { afterHours: 1 * MONTHH, title: 'Easier sleep', text: 'Many people report falling asleep more easily without a late feed.' },
      { afterHours: 3 * MONTHH, title: 'Lower pull', text: 'The urge to open a feed is commonly weaker and tied to specific moments.' },
      { afterHours: 1 * YEARH, title: 'One year', text: 'A year without the endless scroll.' },
    ],
  },
  {
    id: 'gaming',
    name: 'Gaming',
    short: 'Gaming',
    icon: svg('<path d="M7 8h10a4 4 0 0 1 4 4.5l-.6 3.5a2.3 2.3 0 0 1-4 1.2L14.5 15h-5l-1.9 2.2a2.3 2.3 0 0 1-4-1.2L3 12.5A4 4 0 0 1 7 8z"/><path d="M8 10.8v2.4M6.8 12h2.4"/><path d="M16 11.5h.01M17.8 13h.01"/>'),
    defaultMinutesPerDay: 150,
    health: [
      { afterHours: 1 * DAYH, title: 'An empty slot', text: 'The usual playing time can feel empty at first. Having something planned for it helps many people.' },
      { afterHours: 3 * DAYH, title: 'Restlessness', text: 'Irritability and boredom are commonly reported in the first days and usually ease.' },
      { afterHours: 1 * WEEKH, title: 'Earlier nights', text: 'Many people notice more regular sleep once late sessions stop.' },
      { afterHours: 2 * WEEKH, title: 'Time for other things', text: 'Reclaimed hours commonly go to things that had been put off.' },
      { afterHours: 1 * MONTHH, title: 'Other things get interesting', text: 'Many people report slower activities becoming more engaging again.' },
      { afterHours: 3 * MONTHH, title: 'A changed routine', text: 'Evenings and weekends commonly have a new shape by now.' },
      { afterHours: 1 * YEARH, title: 'One year', text: 'A year of hours spent elsewhere.' },
    ],
  },
  {
    id: 'sugar',
    name: 'Sugar',
    short: 'Sugar',
    icon: svg('<path d="M12 3l7.5 4.3v8.7L12 20.3 4.5 16V7.3L12 3z"/><path d="M4.5 7.3L12 11.6l7.5-4.3"/><path d="M12 11.6v8.7"/>'),
    defaultMinutesPerDay: 20,
    health: [
      { afterHours: 1 * DAYH, title: 'Cravings at the usual times', text: 'Wanting something sweet after meals or mid-afternoon is common on day one.' },
      { afterHours: 3 * DAYH, title: 'A rough patch for some', text: 'Some people report headaches, low energy or irritability in the first days. Not everyone does.' },
      { afterHours: 1 * WEEKH, title: 'Cravings begin to ease', text: 'Many people notice cravings becoming less insistent after a week.' },
      { afterHours: 2 * WEEKH, title: 'Taste shifts', text: 'Many people report that fruit and plain foods taste sweeter than before.' },
      { afterHours: 1 * MONTHH, title: 'Steadier energy', text: 'Fewer afternoon slumps are commonly reported. Experiences vary.' },
      { afterHours: 3 * MONTHH, title: 'A new normal', text: 'Very sweet foods commonly seem sweeter than remembered, and easier to pass on.' },
      { afterHours: 1 * YEARH, title: 'One year', text: 'A year of a changed palate.' },
    ],
  },
  {
    id: 'junkfood',
    name: 'Junk food',
    short: 'Junk food',
    icon: svg('<path d="M4 11a8 8 0 0 1 16 0H4z"/><path d="M3 14.5h18"/><path d="M5 18h14a0 0 0 0 1 0 0 2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 5 18z"/>'),
    defaultMinutesPerDay: 25,
    health: [
      { afterHours: 1 * DAYH, title: 'Habit moments', text: 'Cravings commonly show up at the usual times: the drive home, late evening, after a hard day.' },
      { afterHours: 3 * DAYH, title: 'Cravings can be loud', text: 'Strong cravings in the first days are commonly reported and tend to pass within minutes.' },
      { afterHours: 1 * WEEKH, title: 'Less bloating', text: 'Many people notice feeling lighter after meals. Experiences vary.' },
      { afterHours: 2 * WEEKH, title: 'Taste adjusts', text: 'Many people report simpler food tasting better than it used to.' },
      { afterHours: 1 * MONTHH, title: 'Steadier energy', text: 'More even energy through the day is commonly reported.' },
      { afterHours: 3 * MONTHH, title: 'A changed default', text: 'Reaching for something else has commonly become the routine.' },
      { afterHours: 1 * YEARH, title: 'One year', text: 'A year of different choices at the same moments.' },
    ],
  },
  {
    id: 'caffeine',
    name: 'Caffeine',
    short: 'Caffeine',
    icon: svg('<path d="M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V9z"/><path d="M16 10.5h1.5a2.5 2.5 0 0 1 0 5H16"/><path d="M8 5.5c0-1 1-1 1-2M12 5.5c0-1 1-1 1-2"/>'),
    defaultMinutesPerDay: 20,
    health: [
      { afterHours: 1 * DAYH, title: 'Withdrawal begins', text: 'Headache, tiredness and low mood commonly start 12 to 24 hours after the last dose.' },
      { afterHours: 2 * DAYH, title: 'Usually the worst of it', text: 'Withdrawal symptoms are commonly reported to peak between one and two days in.' },
      { afterHours: 4 * DAYH, title: 'Easing', text: 'For many people the headaches begin to ease around now.' },
      { afterHours: 9 * DAYH, title: 'Withdrawal typically over', text: 'Caffeine withdrawal commonly resolves within about two to nine days.' },
      { afterHours: 2 * WEEKH, title: 'Sleep settling', text: 'Many people notice falling asleep more easily and waking less groggy.' },
      { afterHours: 1 * MONTHH, title: 'Even energy', text: 'Many people report steadier energy through the day without the afternoon dip.' },
      { afterHours: 3 * MONTHH, title: 'A caffeine-free baseline', text: 'Alertness without caffeine commonly feels normal by now.' },
      { afterHours: 1 * YEARH, title: 'One year', text: 'A year running on your own energy.' },
    ],
  },
  {
    id: 'gambling',
    name: 'Gambling',
    short: 'Gambling',
    icon: svg('<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01"/>'),
    defaultMinutesPerDay: 90,
    note: 'If gambling has left you with debts or feeling desperate, free and confidential gambling helplines exist in most countries. Talking to one is a practical step, not a failure.',
    health: [
      { afterHours: 1 * DAYH, title: 'First day', text: 'Urges are commonly strongest around paydays, sports fixtures and idle moments on the phone.' },
      { afterHours: 3 * DAYH, title: 'Restlessness', text: 'Irritability and the urge to win back losses are commonly reported early on. They tend to ease.' },
      { afterHours: 1 * WEEKH, title: 'A week of money kept', text: 'Many people find it steadying to see a week pass with nothing staked.' },
      { afterHours: 2 * WEEKH, title: 'Less preoccupation', text: 'Many people report thinking about bets and odds less often.' },
      { afterHours: 1 * MONTHH, title: 'Clearer picture', text: 'A month in, many people find it easier to look at their finances plainly.' },
      { afterHours: 3 * MONTHH, title: 'Weaker urges', text: 'Urges are commonly less frequent and more tied to specific triggers.' },
      { afterHours: 6 * MONTHH, title: 'Rebuilding', text: 'Many people describe trust and finances slowly recovering. It takes time.' },
      { afterHours: 1 * YEARH, title: 'One year', text: 'A year with nothing staked.' },
    ],
  },
  {
    id: 'weed',
    name: 'Weed',
    short: 'Weed',
    icon: svg('<path d="M12 21v-7"/><path d="M12 14c-3.5 0-6-2.5-6-6.5 3.5 0 6 2.5 6 6.5z"/><path d="M12 14c3.5 0 6-2.5 6-6.5-3.5 0-6 2.5-6 6.5z"/><path d="M12 12c-1.2-2.8-1.2-6 0-9 1.2 3 1.2 6.2 0 9z"/>'),
    defaultMinutesPerDay: 120,
    health: [
      { afterHours: 1 * DAYH, title: 'Withdrawal can begin', text: 'In regular users, irritability, poor sleep and reduced appetite commonly start within one to three days.' },
      { afterHours: 3 * DAYH, title: 'Often the hardest days', text: 'Withdrawal symptoms are commonly reported to peak within the first week.' },
      { afterHours: 1 * WEEKH, title: 'Vivid dreams', text: 'Many people report vivid dreams and unsettled sleep around now. This is common and temporary.' },
      { afterHours: 2 * WEEKH, title: 'Symptoms easing', text: 'Most withdrawal symptoms commonly settle within about two weeks. Sleep can take longer.' },
      { afterHours: 1 * MONTHH, title: 'Clearer head', text: 'Many people notice better short-term memory and motivation around a month in.' },
      { afterHours: 3 * MONTHH, title: 'Sleep settled', text: 'Sleep and appetite have commonly returned to a regular pattern.' },
      { afterHours: 1 * YEARH, title: 'One year', text: 'A year clear-headed.' },
    ],
  },
  {
    id: 'shopping',
    name: 'Online shopping',
    short: 'Shopping',
    icon: svg('<path d="M5.5 8h13l-1 11.5a1.5 1.5 0 0 1-1.5 1.5H8a1.5 1.5 0 0 1-1.5-1.5L5.5 8z"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8"/>'),
    defaultMinutesPerDay: 45,
    health: [
      { afterHours: 1 * DAYH, title: 'Browsing reflex', text: 'Opening a shop app out of habit is common on day one.' },
      { afterHours: 3 * DAYH, title: 'The urge passes', text: 'Many people notice that the want for a specific item fades within a day or two when left alone.' },
      { afterHours: 1 * WEEKH, title: 'A quiet week', text: 'A week without impulse orders. Many people report fewer sale emails pulling at them.' },
      { afterHours: 2 * WEEKH, title: 'Less browsing', text: 'Many people report thinking about what to buy next less often.' },
      { afterHours: 1 * MONTHH, title: 'A clearer month', text: 'A full billing cycle without impulse spending is commonly a relief to look at.' },
      { afterHours: 3 * MONTHH, title: 'Buying on purpose', text: 'Purchases have commonly become planned rather than reactive.' },
      { afterHours: 1 * YEARH, title: 'One year', text: 'A year of buying only what you meant to.' },
    ],
  },
  {
    id: 'energydrinks',
    name: 'Energy drinks',
    short: 'Energy drinks',
    icon: svg('<path d="M8 5.5h8v13a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2v-13z"/><path d="M9 3h6v2.5H9z"/><path d="M12.8 9l-2.3 3.5h3L11.2 16"/>'),
    defaultMinutesPerDay: 15,
    health: [
      { afterHours: 1 * DAYH, title: 'Withdrawal begins', text: 'Headache and tiredness commonly start 12 to 24 hours after the last caffeine.' },
      { afterHours: 2 * DAYH, title: 'Usually the worst of it', text: 'Caffeine withdrawal is commonly reported to peak between one and two days in.' },
      { afterHours: 4 * DAYH, title: 'Easing', text: 'For many people headaches and fog begin to lift around now.' },
      { afterHours: 9 * DAYH, title: 'Withdrawal typically over', text: 'Caffeine withdrawal commonly resolves within about two to nine days.' },
      { afterHours: 2 * WEEKH, title: 'Fewer spikes and crashes', text: 'Many people notice more even energy without the sugar and caffeine swings.' },
      { afterHours: 1 * MONTHH, title: 'Better sleep', text: 'Many people report falling asleep more easily and waking more rested.' },
      { afterHours: 3 * MONTHH, title: 'A new baseline', text: 'Getting through the day without a can commonly feels normal.' },
      { afterHours: 1 * YEARH, title: 'One year', text: 'A year without the cans.' },
    ],
  },
  {
    id: 'doomscrolling',
    name: 'Doomscrolling / news',
    short: 'Doomscrolling',
    icon: svg('<path d="M5 4h11v15a1.5 1.5 0 0 0 3 0V9h-3"/><path d="M5 4v15a1.5 1.5 0 0 0 1.5 1.5h11"/><path d="M8 8h5M8 11.5h5M8 15h3"/>'),
    defaultMinutesPerDay: 75,
    health: [
      { afterHours: 1 * DAYH, title: 'The pull to check', text: 'A feeling that something is being missed is common on the first day.' },
      { afterHours: 3 * DAYH, title: 'Still informed', text: 'Many people notice that anything truly important still reaches them.' },
      { afterHours: 1 * WEEKH, title: 'Less background dread', text: 'Many people report feeling less on edge after a week away from constant headlines.' },
      { afterHours: 2 * WEEKH, title: 'Calmer evenings', text: 'Falling asleep without a late scroll through bad news is commonly reported as easier.' },
      { afterHours: 1 * MONTHH, title: 'Attention returns', text: 'Many people notice more room in their head for their own life.' },
      { afterHours: 3 * MONTHH, title: 'News on your terms', text: 'Checking in deliberately, rather than compulsively, commonly feels natural by now.' },
      { afterHours: 1 * YEARH, title: 'One year', text: 'A year of choosing what gets your attention.' },
    ],
  },
];

/** Timeline used for custom addictions (and any unknown id). */
export const GENERIC_HEALTH = [
  { afterHours: 1 * DAYH, title: 'First day', text: 'Urges commonly arrive at the times and places the habit used to happen.' },
  { afterHours: 3 * DAYH, title: 'Often the hardest days', text: 'Many people find the first few days the most uncomfortable. An urge passes whether or not it is acted on.' },
  { afterHours: 1 * WEEKH, title: 'One week', text: 'Many people notice urges arriving less often and passing faster.' },
  { afterHours: 2 * WEEKH, title: 'Patterns show', text: 'After two weeks it is commonly easier to see what sets the habit off.' },
  { afterHours: 1 * MONTHH, title: 'One month', text: 'New routines are commonly starting to feel familiar. Experiences vary.' },
  { afterHours: 3 * MONTHH, title: 'A changed default', text: 'Many people describe the old habit as no longer the automatic response.' },
  { afterHours: 6 * MONTHH, title: 'Half a year', text: 'Half a year of practice at choosing differently.' },
  { afterHours: 1 * YEARH, title: 'One year', text: 'A full year.' },
];

/** One quiet line for Settings. */
export const DISCLAIMER =
  'Drop is not medical advice. If you are struggling, talk to someone you trust or a professional.';

/** Shown above every health timeline. */
export const HEALTH_PREFACE =
  'What people commonly report after stopping. Everyone is different, and none of this is medical advice.';

/** Badge per milestone. `label` is the plain duration, `name` is the badge name. */
export const MILESTONES = [
  { days: 1, label: '1 day', name: 'Seed' },
  { days: 3, label: '3 days', name: 'Sprout' },
  { days: 7, label: '1 week', name: 'Seedling' },
  { days: 14, label: '2 weeks', name: 'Sapling' },
  { days: 30, label: '30 days', name: 'Young Tree' },
  { days: 60, label: '60 days', name: 'Deep Roots' },
  { days: 90, label: '90 days', name: 'Canopy' },
  { days: 180, label: '180 days', name: 'Heartwood' },
  { days: 365, label: '1 year', name: 'Evergreen' },
];

export const MILESTONE_DAYS = MILESTONES.map((m) => m.days);

export const TRIGGERS = [
  { id: 'bored', label: 'Bored' },
  { id: 'stressed', label: 'Stressed' },
  { id: 'tired', label: 'Tired' },
  { id: 'lonely', label: 'Lonely' },
  { id: 'social', label: 'Social' },
  { id: 'habit', label: 'Habit' },
  { id: 'other', label: 'Other' },
];

export const MOODS = [
  { id: 'low', label: 'Low' },
  { id: 'flat', label: 'Flat' },
  { id: 'okay', label: 'Okay' },
  { id: 'fine', label: 'Fine' },
];

/** Tap-to-add reasons so nobody has to type. Free text is still allowed. */
export const REASON_SUGGESTIONS = [
  'My health',
  'My focus',
  'My time',
  'My sleep',
  'My money',
  'My family',
  'My relationship',
  'My self-respect',
  'My energy',
  'To be in control',
  'To prove I can',
  'My future self',
];

/** Short lines. Shown ONLY at milestones and right after a relapse. */
export const LINES = {
  milestone: [
    'You kept choosing. It shows.',
    'Built one day at a time. All of them yours.',
    'Roots first. The rest follows.',
    'Nobody did this for you.',
    'The hard days counted most.',
    'Quiet work. Real result.',
    'This is what steady looks like.',
    'Further than last time you checked.',
    'Every hour of this was a decision.',
    'It holds because you held.',
    'Still here. Still growing.',
    'The distance is real now.',
  ],
  relapse: [
    'The count restarts. What you learned stays.',
    'Day 0 is a place to start from.',
    'One event. Not the whole record.',
    'The days before this still happened.',
    'Note what led here. Then begin.',
    'Same ground. New seed.',
    'The next hour is the one that matters now.',
    'This is logged. Carry on.',
    'Reset is part of the record, not the end of it.',
    'You know more about this than you did yesterday.',
  ],
};

function hashSeed(seed) {
  if (typeof seed === 'number' && Number.isFinite(seed)) {
    seed = String(Math.trunc(seed));
  }
  const s = String(seed ?? '');
  let h = 2166136261; // FNV-1a 32-bit
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  return h >>> 0;
}

/**
 * Deterministic line picker: the same (kind, seed) always returns the same line.
 * @param {'milestone'|'relapse'} kind
 * @param {number|string} seed e.g. milestone days, or the relapse timestamp
 * @returns {string} '' for an unknown kind
 */
export function pickLine(kind, seed = 0) {
  const list = LINES[kind];
  if (!Array.isArray(list) || list.length === 0) return '';
  return list[hashSeed(seed) % list.length];
}

/** @returns {Preset|null} */
export function getPreset(id) {
  return PRESETS.find((p) => p.id === id) || null;
}

/** Icon SVG string for a preset id, or the custom icon. */
export function iconFor(addictionId) {
  const p = getPreset(addictionId);
  return p ? p.icon : CUSTOM_ICON;
}

/**
 * Health timeline for an addiction id (generic for custom / unknown).
 * @returns {{items: HealthItem[], note: string|null}}
 */
export function healthFor(addictionId) {
  const p = getPreset(addictionId);
  return p ? { items: p.health, note: p.note || null } : { items: GENERIC_HEALTH, note: null };
}

export function getMilestone(days) {
  return MILESTONES.find((m) => m.days === days) || null;
}
