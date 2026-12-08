import {ContactCategory, ProjectStatus, ProjectVisibility, TaskPriority, TaskStatus} from '../types/projectos';

export interface StarterProjectSeed {
  key: string;
  name: string;
  symbol: string;
  type: string;
  desc: string;
  status: ProjectStatus;
  visibility: ProjectVisibility;
  attention: string;
  nextStep: string;
  coverStart: string;
  coverEnd: string;
  links: string[];
  locations: string[];
}

export interface StarterTaskSeed {
  projectKey: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  daysOffset: number;
  assignee: string;
}

export interface StarterWalletSeed {
  projectKey?: string;
  name: string;
  currency: string;
  balance: number;
  monthlyBudget: number;
  accentColor: string;
}

export interface StarterContactSeed {
  name: string;
  organization: string;
  category: ContactCategory;
  role: string;
  locationName: string;
  lat: number;
  lng: number;
  email: string;
  phone: string;
  telegram: string;
  url: string;
  notes: string;
  projectKeys: string[];
}

// Optional starter portfolio template — only imported if the user explicitly clicks "Load Starter Template"
export const STARTER_PROJECTS: StarterProjectSeed[] = [
  {
    key: 'neuromicon',
    name: 'Neuromicon',
    symbol: '◉',
    type: 'Transmedia universe',
    desc: 'Cyber-philosophy, music, book, ARG, and interactive spatial experiences.',
    status: 'Active',
    visibility: 'Public',
    attention: 'Audience growth & release funnel',
    nextStep: 'Validate user journey from discovery to first digital release.',
    coverStart: '#463c86',
    coverEnd: '#172e51',
    links: ['https://github.com/projectos-template/neuromicon'],
    locations: ['Manila, PH', 'Tokyo, JP'],
  },
  {
    key: 'uucp',
    name: 'UUCP Film Festival',
    symbol: '▣',
    type: 'Film & community',
    desc: 'Independent film festival and screening infrastructure for creators.',
    status: 'Active',
    visibility: 'Public',
    attention: 'Season 3 submission prep',
    nextStep: 'Finalize minimal submission intake pipeline for Season 3.',
    coverStart: '#874d42',
    coverEnd: '#392b46',
    links: [],
    locations: ['Berlin, DE', 'Warsaw, PL'],
  },
  {
    key: 'tgbi',
    name: 'TGBI-TO',
    symbol: '✥',
    type: 'International org',
    desc: 'Cross-chapter coordination, regional events, and shared resources.',
    status: 'Active',
    visibility: 'Private',
    attention: '',
    nextStep: 'Define chapter coordinator roles and directory schema.',
    coverStart: '#426d73',
    coverEnd: '#1c3549',
    links: [],
    locations: ['Toronto, CA', 'London, UK'],
  },
  {
    key: 'kain',
    name: 'Kain-Tayo / Rice Circle',
    symbol: '◌',
    type: 'Community initiative',
    desc: 'Buy 1 + Give 1 ledger for portion tracking, donations, and distribution.',
    status: 'In Development',
    visibility: 'Link Only',
    attention: 'Operational ledger check',
    nextStep: 'Verify end-to-end logging for one real portion fulfillment.',
    coverStart: '#88734a',
    coverEnd: '#3d4936',
    links: [],
    locations: ['Manila, PH'],
  },
  {
    key: 'mommy',
    name: 'MOMMY',
    symbol: '♡',
    type: 'Social support',
    desc: 'Text-based community support intake without voice recording.',
    status: 'Paused',
    visibility: 'Private',
    attention: '',
    nextStep: 'Finalize encrypted retention policy for intake records.',
    coverStart: '#8a5472',
    coverEnd: '#392b4c',
    links: [],
    locations: ['Singapore, SG'],
  },
  {
    key: 'silicon',
    name: 'Silicon Printer',
    symbol: '◈',
    type: 'Research & engineering',
    desc: 'Exploratory research into simplified silicon purification workflows.',
    status: 'In Development',
    visibility: 'Private',
    attention: 'Physical feasibility review',
    nextStep: 'Consolidate verifiable physical impurity-separation mechanisms.',
    coverStart: '#4d6b8d',
    coverEnd: '#202d4b',
    links: [],
    locations: ['Zurich, CH'],
  },
];

export const STARTER_WALLETS: StarterWalletSeed[] = [
  {projectKey: 'neuromicon', name: 'Neuromicon', currency: 'USD', balance: 4200, monthlyBudget: 950, accentColor: '#8b9cff'},
  {projectKey: 'uucp', name: 'UUCPFF', currency: 'USD', balance: 3150, monthlyBudget: 780, accentColor: '#ef858d'},
  {projectKey: 'tgbi', name: 'TGBI-TO', currency: 'USD', balance: 2800, monthlyBudget: 600, accentColor: '#67d6d0'},
  {projectKey: 'kain', name: 'Kain-Tayo', currency: 'USD', balance: 1650, monthlyBudget: 520, accentColor: '#f0bd6b'},
  {projectKey: 'mommy', name: 'MOMMY', currency: 'USD', balance: 950, monthlyBudget: 250, accentColor: '#d977a8'},
  {name: 'General Reserve', currency: 'USD', balance: 6400, monthlyBudget: 1200, accentColor: '#67d6a1'},
];

export const STARTER_TASKS: StarterTaskSeed[] = [
  {
    projectKey: 'neuromicon',
    title: 'Publish audio chapter release checklist',
    description: 'Verify spatial audio assets and store metadata.',
    status: 'in_progress',
    priority: 'high',
    daysOffset: 2,
    assignee: 'Core Team',
  },
  {
    projectKey: 'uucp',
    title: 'Open Season 3 filmmaker intake form',
    description: 'Confirm screening format guidelines and jury dates.',
    status: 'todo',
    priority: 'urgent',
    daysOffset: 1,
    assignee: 'Festival Desk',
  },
  {
    projectKey: 'kain',
    title: 'Audit monthly rice distribution batch',
    description: 'Reconcile community sponsor pledges with partner kitchen receipts.',
    status: 'review',
    priority: 'medium',
    daysOffset: 5,
    assignee: 'Ops Lead',
  },
  {
    projectKey: 'tgbi',
    title: 'Sync chapter leads on Q1 calendar',
    description: 'Share regional townhall slots via Google Calendar.',
    status: 'todo',
    priority: 'medium',
    daysOffset: 7,
    assignee: 'Coordinator',
  },
];

export const STARTER_CONTACTS: StarterContactSeed[] = [
  {
    name: 'Elena Vance',
    organization: 'Core Studio',
    category: 'team',
    role: 'Audio & Interactive Producer',
    locationName: 'Tokyo, Japan',
    lat: 35.6762,
    lng: 139.6503,
    email: 'elena@example.org',
    phone: '+81 3 5555 0192',
    telegram: 'elenavance',
    url: '',
    notes: 'Leads spatial sound and release QA.',
    projectKeys: ['neuromicon', 'uucp'],
  },
  {
    name: 'Nordic Indie Collective',
    organization: 'Partner Cinema Network',
    category: 'partner',
    role: 'Screening & Distribution Partner',
    locationName: 'Berlin, Germany',
    lat: 52.52,
    lng: 13.405,
    email: 'program@example.org',
    phone: '+49 30 5555 0144',
    telegram: '',
    url: '',
    notes: 'Co-hosts Season 3 European screenings.',
    projectKeys: ['uucp', 'tgbi'],
  },
  {
    name: 'Barangay Kitchen Hub',
    organization: 'Metro Manila Mutual Aid',
    category: 'community',
    role: 'Community Distribution Point',
    locationName: 'Manila, Philippines',
    lat: 14.5995,
    lng: 120.9842,
    email: 'hub@example.org',
    phone: '+63 917 555 0188',
    telegram: 'manilahub',
    url: '',
    notes: 'Weekly meal fulfillment partner.',
    projectKeys: ['kain', 'neuromicon'],
  },
  {
    name: 'Helvetia Materials Lab',
    organization: 'Analytical Lab Services',
    category: 'service',
    role: 'Spectroscopy & Assay Vendor',
    locationName: 'Zurich, Switzerland',
    lat: 47.3769,
    lng: 8.5417,
    email: 'lab@example.org',
    phone: '+41 44 555 0110',
    telegram: '',
    url: '',
    notes: 'Sample purity verification service.',
    projectKeys: ['silicon'],
  },
];
