import { expect, type Page } from '@playwright/test'

export const lockButton = (page: Page) => page.getByRole('button', { name: 'Lock it in' })

// the map arrives after the page; tap until the pin is down. `nudges` are offsets from the
// middle of the globe, tried in turn, for a test that wants a pin away from the middle (a tap on
// the sea drops no pin, so the next one is tried)
export async function dropPin(page: Page, nudges: { dx: number; dy: number }[] = []) {
  await expect(page.getByTestId('entry-name')).not.toBeEmpty()
  let attempt = 0
  await expect(async () => {
    const globe = page.locator('.globe')
    const box = (await globe.boundingBox())!
    const nudge = nudges[attempt++ % Math.max(nudges.length, 1)]
    await globe.click(
      nudge && { position: { x: box.width / 2 + nudge.dx, y: box.height / 2 + nudge.dy } },
    )
    await expect(lockButton(page)).toBeEnabled({ timeout: 500 })
  }).toPass()
}
