import { test, expect, gotoApp, buildApplication, collectReports } from './fixtures.ts'

// the first tests to hit a cold vite server
test.describe.configure({ timeout: 90_000 })

test('shows and reports an incomplete configuration, outside the draft mode too', async ({ page }) => {
  const reports = collectReports(page)
  await gotoApp(page, buildApplication({}))
  await expect(page.locator('.v-empty-state')).toContainText('Configuration incomplète')
  await expect.poll(() => reports).toEqual(["Configuration incomplète. Sélectionnez un jeu de données dans la configuration de l'application."])
})

test.describe('a deleted dataset', () => {
  test.use({ expectedConsole: ['status of 404'] })

  test('is shown and reported in place of the form', async ({ page }) => {
    const reports = collectReports(page)
    await page.route('**/safe-schema**', route => route.fulfill({ status: 404, contentType: 'text/plain', body: 'Dataset not found' }))
    await gotoApp(page, buildApplication({ datasets: [{ id: 'ds1', href: '/api/v1/datasets/ds1', title: 'Jeu de données de test' }] }))
    await expect(page.locator('.v-empty-state__text')).toHaveText('Le jeu de données de cette visualisation est introuvable.', { timeout: 60_000 })
    await expect.poll(() => reports).toEqual(["Cette visualisation ne peut pas s'afficher. Le jeu de données de cette visualisation est introuvable."])
  })
})
