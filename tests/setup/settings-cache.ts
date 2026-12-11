// Integration tests write the settings row directly, so none may start with another's cache.
import { beforeEach } from 'vitest'

import { clearSettingsCache } from '../../src/shared/db/settings.ts'

beforeEach(clearSettingsCache)
