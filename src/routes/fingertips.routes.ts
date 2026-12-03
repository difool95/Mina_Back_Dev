import { Router } from 'express'

import { postCrop, postErase, postExpand, postFps, postGif, postNoBackground, postNoBackgroundAll, postNoSubject, postNoSubjectAll, postResolution, postTweak, postVectorize, postVectorizeAll, postVideoErase, postVideoTweak } from '../controllers/fingertips.controller.js'
import { requireUser } from '../middlewares/auth.middleware.js'
import { mmaErrorLogger } from '../middlewares/error.middleware.js'

/** The studio's edit tools, one route each. */
export const fingertipsRouter = Router()

fingertipsRouter.post('/tweak', requireUser, postTweak)
fingertipsRouter.post('/vectorize', requireUser, postVectorize)
fingertipsRouter.post('/vectorize-all', requireUser, postVectorizeAll)
fingertipsRouter.post('/no-subject', requireUser, postNoSubject)
fingertipsRouter.post('/no-subject-all', requireUser, postNoSubjectAll)
fingertipsRouter.post('/no-background', requireUser, postNoBackground)
fingertipsRouter.post('/no-background-all', requireUser, postNoBackgroundAll)
fingertipsRouter.post('/expand', requireUser, postExpand)
fingertipsRouter.post('/erase', requireUser, postErase)
fingertipsRouter.post('/gif', requireUser, postGif)
fingertipsRouter.post('/crop', requireUser, postCrop)
fingertipsRouter.post('/resolution', requireUser, postResolution)
fingertipsRouter.post('/fps', requireUser, postFps)
fingertipsRouter.post('/video-erase', requireUser, postVideoErase)
fingertipsRouter.post('/video-tweak', requireUser, postVideoTweak)

// Last, so it sees the error of every edit route above.
fingertipsRouter.use(mmaErrorLogger)
