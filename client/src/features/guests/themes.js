export const inviteTemplates = [
  {
    id: 'minimal-ivory',
    name: 'Minimal Ivory',
    subtitle: 'Quiet Editorial',
    pageBgClass: 'bg-surface',
    frameClass: 'bg-surface border-outline-variant',
    archClass: 'border-accent/40',
    badgeClass: 'bg-primary-container text-on-primary-container',
    accentText: 'text-primary',
  },
  {
    id: 'royal-heritage',
    name: 'Royal Heritage',
    subtitle: 'Jaipur Arch',
    pageBgClass: 'bg-[#f8f2e8]',
    frameClass: 'bg-[#f8f2e8] border-[#c8a974]/50',
    archClass: 'border-[#b99b68]',
    badgeClass: 'bg-[#f2e4cc] text-[#412d04]',
    accentText: 'text-[#6c4f1d]',
  },
  {
    id: 'botanical-sage',
    name: 'Botanical Sage',
    subtitle: 'Floral Line',
    pageBgClass: 'bg-[#f3f7f1]',
    frameClass: 'bg-[#f3f7f1] border-[#8aa087]/40',
    archClass: 'border-primary/50',
    badgeClass: 'bg-secondary text-on-secondary',
    accentText: 'text-primary',
  },
  {
    id: 'champagne-luxury',
    name: 'Champagne Luxury',
    subtitle: 'Gold Foil',
    pageBgClass: 'bg-[#faf6ee]',
    frameClass: 'bg-[#faf6ee] border-[#b99b68]/60',
    archClass: 'border-[#b99b68]',
    badgeClass: 'bg-warning-container text-on-warning-container',
    accentText: 'text-[#735b2e]',
  },
  {
    id: 'traditional-indian',
    name: 'Traditional Indian',
    subtitle: 'Motif Border',
    pageBgClass: 'bg-[#fbf4ee]',
    frameClass: 'bg-[#fbf4ee] border-[#bd8069]/55',
    archClass: 'border-[#bd8069]/70',
    badgeClass: 'bg-terracotta-container text-on-terracotta-container',
    accentText: 'text-[#87432d]',
  },
  {
    id: 'modern-editorial',
    name: 'Modern Editorial',
    subtitle: 'Serif Focus',
    pageBgClass: 'bg-surface-container-lowest',
    frameClass: 'bg-surface-container-lowest border-on-surface/25',
    archClass: 'border-on-surface/35',
    badgeClass: 'bg-surface-container text-on-surface',
    accentText: 'text-on-surface',
  },
]

export const getTemplate = (id) => inviteTemplates.find((t) => t.id === id) || inviteTemplates[0]

export const monogramOf = (title = '') =>
  title
    .split('&')
    .map((p) => p.trim()[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('&') || 'M'
