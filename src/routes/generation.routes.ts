import { Router } from 'express'

import { postDownloadLink, postRestoreGeneration } from '../controllers/generation.controller.js'
import { requireAdmin, requireUser } from '../middlewares/auth.middleware.js'

export const generationRouter = Router()

// A signed link the browser downloads a creation from, with its own download bar.
generationRouter.post('/download-link', requireUser, postDownloadLink)

// Admins only: brings back a generation a user deleted, while it can still be restored.
generationRouter.post('/:generationId/restore', requireUser, requireAdmin, postRestoreGeneration)
