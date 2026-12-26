import { imports } from './imports.js'
import { partyRoutes } from './parties.js'
import { invitations } from './invitations.js'
import { organizerRsvps } from './rsvp.js'
import { organizerWishes } from './sessions.js'

export function directoryRoutes(router, path) {
  imports(router, path)
  partyRoutes(router, path)
  invitations(router, path)
  organizerRsvps(router, path)
  organizerWishes(router, path)
}
