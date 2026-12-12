// The route's handler: the database, the real time and the secret, then rooms.server.ts.
import { createServerOnlyFn } from '@tanstack/react-start'

import { db } from '~/shared/db/client'
import type { Geo } from '~/shared/geo/engine/geo'
import { loadGeo } from '~/shared/geo/engine/load-file'
import { now } from '~/shared/platform/clock'

import { roomsSecret } from './config.server'
import {
  closedResponse,
  leaveResponse,
  resultResponse,
  roomResponse,
  roundResponse,
} from './rooms.server'

let geo: Geo | undefined
const map = () => (geo ??= loadGeo())

export const roomsRoomResponse = createServerOnlyFn((request: Request) =>
  roomResponse(db(), request, now(), roomsSecret()),
)

export const roomsLeaveResponse = createServerOnlyFn((request: Request) =>
  leaveResponse(db(), request, now(), roomsSecret()),
)

export const roomsRoundResponse = createServerOnlyFn((request: Request) =>
  roundResponse(db(), request, now(), roomsSecret(), map()),
)

export const roomsResultResponse = createServerOnlyFn((request: Request) =>
  resultResponse(db(), request, now(), roomsSecret()),
)

export const roomsClosedResponse = createServerOnlyFn((request: Request) =>
  closedResponse(db(), request, now(), roomsSecret()),
)
