import { albumRoutes } from './albums.js'
import { uploadRoutes } from './uploads.js'
import { exportRoutes } from './exports.js'

export function mediaRoutes(router, path, guest = false) {
  albumRoutes(router, path, guest)
  uploadRoutes(router, path, guest)
  exportRoutes(router, path)
}
