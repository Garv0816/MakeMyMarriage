export const names = {
  overview: 'Overview',
  calendar: 'Calendar',
  events: 'Events',
  tasks: 'Task Planner',
  vendors: 'Vendors',
  guests: 'Guests',
  invitations: 'Invites',
  finance: 'Budget & Expenses',
  gifts: 'Shagun & Gifts',
  albums: 'Photo Gallery',
  vault: 'Wedding Vault',
  team: 'Organizers',
  settings: 'Settings',
}
export const roleNames = {
  owner: 'Owner',
  'co-owner': 'Co-owner',
  organizer: 'Organizer',
  'finance-manager': 'Finance Manager',
  photographer: 'Photographer',
}
export const modules = Object.keys(names).filter(
  (k) => !['overview', 'team', 'settings'].includes(k),
)
