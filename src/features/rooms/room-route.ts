// The route's handler: the database, the real time and the secret, then rooms.server.ts.
import { createServerOnlyFn } from '@tanstack/react-start'

import { db } from '~/shared/db/client'
import { now } from '~/shared/platform/clock'

import { roomsSecret } from './config.server'
import {
  closedResponse,
  leaveResponse,
  resultResponse,
  roomResponse,
  roundResponse,
} from './rooms.server'

export const roomsRoomResponse = createServerOnlyFn((request: Request) =>
  roomResponse(db(), request, now(), roomsSecret()),
)

export const roomsLeaveResponse = createServerOnlyFn((request: Request) =>
  leaveResponse(db(), request, now(), roomsSecret()),
)

export const roomsRoundResponse = createServerOnlyFn((request: Request) =>
  roundResponse(db(), request, now(), roomsSecret()),
)

export const roomsResultResponse = createServerOnlyFn((request: Request) =>
  resultResponse(db(), request, now(), roomsSecret()),
)

export const roomsClosedResponse = createServerOnlyFn((request: Request) =>
  closedResponse(db(), request, now(), roomsSecret()),
)
