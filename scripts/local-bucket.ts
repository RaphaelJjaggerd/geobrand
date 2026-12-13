// Creates the bucket in the local S3-compatible store (`docker compose --profile r2 up -d --wait`)
// that stands in for R2. Quiet when the store is not running or not set up: runtime checks that
// need it fail on their own.
import { r2Settings, r2Storage } from '../src/shared/platform/storage.ts'

const settings = r2Settings()
if (settings) {
  try {
    await r2Storage(settings).createBucket()
    console.log(`bucket ${settings.bucket}: ready`)
  } catch (error) {
    console.log(`bucket ${settings.bucket}: not created (${(error as Error).message})`)
  }
}
