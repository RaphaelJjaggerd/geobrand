// The admin server functions (PRD §3.5, §3.9): who is asking, then admin.server.ts.
// Each one calls the action of the same name in `adminActions`; the refusal test checks it.
import { createServerFn } from '@tanstack/react-start'

import { settingsValues } from '~/core/settings'
import { caller } from '~/features/account'
import { db } from '~/shared/db/client'

import { adminActions } from './admin.server'
import {
  categoryAdd,
  categoryOrder,
  categoryRename,
  clearTestDataInput,
  contestDisqualify,
  contestPrize,
  contestRef,
  contestSave,
  entriesFilter,
  entriesImport,
  entryId,
  entrySave,
  entryStatus,
  logoHidden,
  logoRemove,
  analyticsFilter,
  logoUpload,
  paymentsFilter,
  playerBan,
  playerId,
  playersFilter,
  plusGrant,
  plusRevoke,
  roomId,
  roundDay,
  roundLock,
  roundSwap,
  factcheckRequest,
  reviewFix,
  reviewReject,
} from './inputs'

export const adminMe = createServerFn({ method: 'GET' }).handler(async () =>
  adminActions.me(db(), await caller()),
)

export const adminAnalytics = createServerFn({ method: 'GET' })
  .validator(analyticsFilter)
  .handler(async ({ data }) => adminActions.analytics(db(), await caller(), data.mode, data.days))

export const adminAuditLog = createServerFn({ method: 'GET' }).handler(async () =>
  adminActions.auditLog(db(), await caller()),
)

export const adminEntries = createServerFn({ method: 'GET' })
  .validator(entriesFilter)
  .handler(async ({ data }) => adminActions.entries(db(), await caller(), data))

export const adminEntry = createServerFn({ method: 'GET' })
  .validator(entryId)
  .handler(async ({ data }) => adminActions.entry(db(), await caller(), data))

export const adminSaveEntry = createServerFn({ method: 'POST' })
  .validator(entrySave)
  .handler(async ({ data }) => adminActions.saveEntry(db(), await caller(), data))

export const adminSetEntryStatus = createServerFn({ method: 'POST' })
  .validator(entryStatus)
  .handler(async ({ data }) => adminActions.setEntryStatus(db(), await caller(), data))

export const adminExportEntries = createServerFn({ method: 'GET' }).handler(async () =>
  adminActions.exportEntries(db(), await caller()),
)

export const adminImportEntries = createServerFn({ method: 'POST' })
  .validator(entriesImport)
  .handler(async ({ data }) => adminActions.importEntries(db(), await caller(), data))

export const adminCategories = createServerFn({ method: 'GET' }).handler(async () =>
  adminActions.categories(db(), await caller()),
)

export const adminAddCategory = createServerFn({ method: 'POST' })
  .validator(categoryAdd)
  .handler(async ({ data }) => adminActions.addCategory(db(), await caller(), data))

export const adminRenameCategory = createServerFn({ method: 'POST' })
  .validator(categoryRename)
  .handler(async ({ data }) => adminActions.renameCategory(db(), await caller(), data))

export const adminOrderCategories = createServerFn({ method: 'POST' })
  .validator(categoryOrder)
  .handler(async ({ data }) => adminActions.orderCategories(db(), await caller(), data))

export const adminContests = createServerFn({ method: 'GET' }).handler(async () =>
  adminActions.contests(db(), await caller()),
)

export const adminSaveContest = createServerFn({ method: 'POST' })
  .validator(contestSave)
  .handler(async ({ data }) => adminActions.saveContest(db(), await caller(), data))

export const adminContestResults = createServerFn({ method: 'GET' })
  .validator(contestRef)
  .handler(async ({ data }) => adminActions.contestResults(db(), await caller(), data))

export const adminDisqualifyMember = createServerFn({ method: 'POST' })
  .validator(contestDisqualify)
  .handler(async ({ data }) => adminActions.disqualifyMember(db(), await caller(), data))

export const adminSetWinnerPrize = createServerFn({ method: 'POST' })
  .validator(contestPrize)
  .handler(async ({ data }) => adminActions.setWinnerPrize(db(), await caller(), data))

export const adminUploadContestLogo = createServerFn({ method: 'POST' })
  .validator(logoUpload)
  .handler(async ({ data }) => adminActions.uploadContestLogo(db(), await caller(), data))

export const adminUploadLogo = createServerFn({ method: 'POST' })
  .validator(logoUpload)
  .handler(async ({ data }) => adminActions.uploadLogo(db(), await caller(), data))

export const adminRemoveLogo = createServerFn({ method: 'POST' })
  .validator(logoRemove)
  .handler(async ({ data }) => adminActions.removeLogo(db(), await caller(), data))

export const adminSetLogoHidden = createServerFn({ method: 'POST' })
  .validator(logoHidden)
  .handler(async ({ data }) => adminActions.setLogoHidden(db(), await caller(), data))

export const adminRounds = createServerFn({ method: 'GET' }).handler(async () =>
  adminActions.rounds(db(), await caller()),
)

export const adminSwapEntry = createServerFn({ method: 'POST' })
  .validator(roundSwap)
  .handler(async ({ data }) => adminActions.swapEntry(db(), await caller(), data))

export const adminLockRound = createServerFn({ method: 'POST' })
  .validator(roundLock)
  .handler(async ({ data }) => adminActions.lockRound(db(), await caller(), data))

export const adminRegenerateRound = createServerFn({ method: 'POST' })
  .validator(roundDay)
  .handler(async ({ data }) => adminActions.regenerateRound(db(), await caller(), data))

export const adminReviewQueue = createServerFn({ method: 'GET' }).handler(async () =>
  adminActions.reviewQueue(db(), await caller()),
)

export const adminFixEntry = createServerFn({ method: 'POST' })
  .validator(reviewFix)
  .handler(async ({ data }) => adminActions.fixEntry(db(), await caller(), data))

export const adminRequestFactcheck = createServerFn({ method: 'POST' })
  .validator(factcheckRequest)
  .handler(async ({ data }) => adminActions.requestFactcheck(db(), await caller(), data))

export const adminRequestFacts = createServerFn({ method: 'POST' })
  .validator(factcheckRequest)
  .handler(async ({ data }) => adminActions.requestFacts(db(), await caller(), data))

export const adminRejectReport = createServerFn({ method: 'POST' })
  .validator(reviewReject)
  .handler(async ({ data }) => adminActions.rejectReport(db(), await caller(), data))

export const adminOverview = createServerFn({ method: 'GET' }).handler(async () =>
  adminActions.overview(db(), await caller()),
)

export const adminSettings = createServerFn({ method: 'GET' }).handler(async () =>
  adminActions.settings(db(), await caller()),
)

export const adminSaveSettings = createServerFn({ method: 'POST' })
  .validator(settingsValues)
  .handler(async ({ data }) => adminActions.saveSettings(db(), await caller(), data))

export const adminGoLiveNow = createServerFn({ method: 'POST' }).handler(async () =>
  adminActions.goLiveNow(db(), await caller()),
)

export const adminClearTestData = createServerFn({ method: 'POST' })
  .validator(clearTestDataInput)
  .handler(async ({ data }) => adminActions.clearTestData(db(), await caller(), data))

export const adminPlayers = createServerFn({ method: 'GET' })
  .validator(playersFilter)
  .handler(async ({ data }) => adminActions.players(db(), await caller(), data))

export const adminPlayer = createServerFn({ method: 'GET' })
  .validator(playerId)
  .handler(async ({ data }) => adminActions.player(db(), await caller(), data))

export const adminSetPlayerBan = createServerFn({ method: 'POST' })
  .validator(playerBan)
  .handler(async ({ data }) => adminActions.setPlayerBan(db(), await caller(), data))

export const adminDeletePlayer = createServerFn({ method: 'POST' })
  .validator(playerId)
  .handler(async ({ data }) => adminActions.deletePlayer(db(), await caller(), data))

export const adminPayments = createServerFn({ method: 'GET' })
  .validator(paymentsFilter)
  .handler(async ({ data }) => adminActions.payments(db(), await caller(), data))

export const adminPlayerPlus = createServerFn({ method: 'GET' })
  .validator(playerId)
  .handler(async ({ data }) => adminActions.playerPlus(db(), await caller(), data))

export const adminGrantPlus = createServerFn({ method: 'POST' })
  .validator(plusGrant)
  .handler(async ({ data }) => adminActions.grantPlus(db(), await caller(), data))

export const adminRevokePlus = createServerFn({ method: 'POST' })
  .validator(plusRevoke)
  .handler(async ({ data }) => adminActions.revokePlus(db(), await caller(), data))

export const adminRooms = createServerFn({ method: 'GET' }).handler(async () =>
  adminActions.rooms(db(), await caller()),
)

export const adminCloseRoom = createServerFn({ method: 'POST' })
  .validator(roomId)
  .handler(async ({ data }) => adminActions.closeRoom(db(), await caller(), data))
