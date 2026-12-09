// The map for the admin's location checks, loaded from disk once.
import { loadGeo } from '~/shared/geo/engine/load-file'

let geo: ReturnType<typeof loadGeo> | undefined
export const serverGeo = () => (geo ??= loadGeo())
