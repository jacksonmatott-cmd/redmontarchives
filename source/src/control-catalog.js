import {publicDefaults as base} from './public-defaults.js';

const text = (label, initial, max, help = '', type = 'text') => ({label, initial, max, help, type});
const toggle = (label, initial, help = '') => ({label, initial, help, type: 'boolean'});
const choice = (label, initial, choices, help = '') => ({label, initial, choices, help, type: 'choice'});
const integer = (label, initial, min, max, help = '') => ({label, initial, min, max, help, type: 'integer'});

export const controlSections = {
  customization: 'Customization',
  moderation: 'Moderation',
  logging: 'Logging',
  staffing: 'Staffing',
  services: 'Services'
};

export const settingGroups = {
  customization: {
    siteName: text('Archive display name', base.siteName, 52, 'Appears in the header, footer, and browser title.'),
    heroEyebrow: text('Homepage tagline', base.heroEyebrow, 78),
    heroHeading: text('Homepage headline', base.heroHeading, 120, 'A line break sets off the second line.', 'long'),
    heroIntro: text('Homepage introduction', base.heroIntro, 240, '', 'long'),
    footerMotto: text('Footer motto', base.footerMotto, 115),
    accent: choice('Accent palette', base.accent, {gold: 'Gold', sapphire: 'Sapphire', emerald: 'Emerald', ruby: 'Ruby'}),
    defaultAppearance: choice('Default reader theme', base.defaultAppearance, {dark: 'Dark', light: 'Light', contrast: 'High contrast'}, 'Readers can choose their own theme.'),
    readingWidth: choice('Reading width', base.readingWidth, {narrow: 'Narrow', standard: 'Standard', wide: 'Wide'}),
    readingScale: choice('Record text size', base.readingScale, {compact: 'Compact', standard: 'Standard', large: 'Large'}),
    homeRecentCount: integer('Homepage recent records', base.homeRecentCount, 0, 12, 'Set to 0 to hide recent records.'),
    featuredRecord: integer('Featured record ID', base.featuredRecord, 0, Number.MAX_SAFE_INTEGER, 'Choose a published main archive record, or enter 0 to clear it.'),
    showCollections: toggle('Show homepage collections', base.showCollections),
    showLibrary: toggle('Show Library in navigation', base.showLibrary, 'Readers can still open their library at /library.')
  },
  moderation: {
    signupReview: toggle('Require signup approval', base.signupReview, 'New accounts wait for approval before signing in.')
  },
  logging: {
    logAuth: toggle('Log archive account sign-ins and sign-outs', false),
    logRegistrations: toggle('Log account registrations', true),
    logOrganizations: toggle('Log organization changes', true),
    logPublishing: toggle('Log document and publishing changes', true, 'Covers changes through the archive API. Owner and staff commands appear in the admin audit.'),
    logCorrections: toggle('Log correction submissions', true),
    logAssistant: toggle('Log assistant request outcomes', false, 'Includes the response status. Prompt text and account attribution stay in AI history.'),
    logFailures: toggle('Log service failures', true),
    journalDays: integer('Retention for new journal entries', 30, 7, 90, 'Days per new entry. Existing entries keep their scheduled expiry.')
  },
  staffing: {
    staffBulletin: text('Staff bulletin', '', 500, 'Shown in the signed-in staff desk.', 'long')
  },
  services: {
    announcement: text('Public service announcement', base.announcement, 240, 'A blank message clears the announcement.', 'long'),
    announcementUntil: {label: 'Announcement expiration (UTC)', initial: '', help: 'Leave blank for an ongoing message.', type: 'datetime'},
    maintenance: toggle('Public maintenance mode', base.maintenance, 'Pauses submissions and archive edits. Browsing, account security, and private staff tools stay available.'),
    registrationsOpen: toggle('Accept new registrations', base.registrationsOpen),
    organizationsOpen: toggle('Accept new organizations', base.organizationsOpen),
    organizationWritesOpen: toggle('Allow organization page changes', true),
    correctionsOpen: toggle('Accept new corrections', base.correctionsOpen),
    searchPageSize: integer('Default search page size', 30, 5, 100, 'Applies when a search does not specify a limit.'),
    rssItems: integer('RSS item limit', 50, 1, 100),
    runnerJobsOpen: toggle('Accept new external runner jobs', true, 'Queued jobs and browser runtimes keep working.')
  }
};

export const commandGroups = {
  customization: {},
  moderation: {
    'approve-signup': 'Approve signup',
    'decline-signup': 'Decline signup',
    'open-account-review': 'Open account review',
    'close-account-review': 'Close account review',
    'organization-creation-permission': 'Organization creation permission',
    'page-publishing-permission': 'Page publishing permission',
    'correction-submission-permission': 'Correction submission permission',
    'correction-priority': 'Set correction priority',
    'add-correction-note': 'Add review note',
    'correction-owner-review': 'Request owner review',
    'hold-organization-page': 'Place page on hold',
    'release-organization-page': 'Release page hold'
  },
  logging: {
    'prune-journal': 'Clear expired journal entries',
    'export-journal': 'Export service journal',
    'export-owner-audit': 'Export admin audit',
    'review-journal-event': 'Mark event reviewed',
    'reopen-journal-event': 'Reopen event review'
  },
  staffing: {
    'add-staff': 'Add staff account',
    'change-staff-role': 'Change staff role',
    'pause-staff': 'Pause staff access',
    'restore-staff': 'Restore staff access',
    'remove-staff': 'Remove staff access',
    'set-staff-title': 'Set staff title',
    'set-staff-availability': 'Set availability',
    'assign-correction': 'Assign correction',
    'unassign-correction': 'Unassign correction',
    'staff-resolution-permission': 'Correction resolution permission',
    'staff-hold-permission': 'Assigned page hold permission',
    'staff-export-permission': 'Journal export permission'
  },
  services: {
    'clear-expired-sessions': 'Clear expired sessions',
    'check-readiness': 'Run readiness check',
    'export-status': 'Export service status'
  }
};

export const staffRoles = {
  moderator: 'Moderator',
  editorial: 'Editorial reviewer',
  operations: 'Service operator',
  auditor: 'Journal reviewer'
};
export const staffAvailability = {available: 'Available', away: 'Away', 'off-duty': 'Off duty'};
export const priorityLabels = {1: 'Routine', 2: 'Important', 3: 'Urgent'};
export const journalFamilies = {
  auth: 'Authentication',
  registrations: 'Registrations',
  organizations: 'Organizations',
  publishing: 'Publishing',
  corrections: 'Corrections',
  assistant: 'Assistant',
  failures: 'Service failures'
};

export const allSettings = Object.assign({}, ...Object.values(settingGroups));
export const defaultSettings = Object.fromEntries(Object.entries(allSettings).map(([key, spec]) => [key, spec.initial]));
