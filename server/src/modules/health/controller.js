import { sendData } from '../../http/responses.js'
import { healthStatus } from './service.js'

export function getHealth(req, res) {
  return sendData(res, healthStatus())
}
