import type { Page } from '@playwright/test'

/** Everything a person reads or hears on the page: text, labels, alt, title and the page title. */
export async function words(page: Page) {
  return page.evaluate(() => {
    const labels = [...document.querySelectorAll('[aria-label],[alt],[title],[placeholder]')].map(
      (e) =>
        `${e.getAttribute('aria-label') ?? ''} ${e.getAttribute('alt') ?? ''} ${e.getAttribute('title') ?? ''} ${e.getAttribute('placeholder') ?? ''}`,
    )
    return `${document.body.innerText}\n${labels.join('\n')}\n${document.title}`
  })
}
