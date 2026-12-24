import { Router } from 'express'
import { getHealth } from './controller.js'

export const health = Router()
health.get('/health', getHealth)
