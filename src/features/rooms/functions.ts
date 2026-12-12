// The rooms server functions (PRD §3.5): who is asking, then rooms.server.ts.
import { createServerFn } from '@tanstack/react-start'

import { caller } from '~/features/account'
import { db } from '~/shared/db/client'

import { roomsSecret, roomsWsUrl } from './config.server'
import { createInput, joinInput } from './inputs'
import * as rooms from './rooms.server'

const link = () => ({ secret: roomsSecret(), wsUrl: roomsWsUrl() })

export const roomsInfo = createServerFn({ method: 'GET' }).handler(async () =>
  rooms.roomsInfo(db(), await caller()),
)

export const createRoom = createServerFn({ method: 'POST' })
  .validator(createInput)
  .handler(async ({ data }) => rooms.createRoom(db(), await caller(), data, link()))

export const joinRoom = createServerFn({ method: 'POST' })
  .validator(joinInput)
  .handler(async ({ data }) => rooms.joinRoom(db(), await caller(), data, link()))
