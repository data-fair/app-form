import type { Page } from '@playwright/test'
import { test, expect, gotoApp, buildApplication, makeJwt } from './fixtures.ts'

const formSchema = {
  type: 'object',
  required: ['nom'],
  properties: {
    nom: { type: 'string', title: 'Nom' },
    age: { type: 'number', title: 'Âge' }
  }
}

function formApplication (exposedUrl = 'http://localhost/data-fair/app/test-form', extra: Record<string, unknown> = {}) {
  const application = buildApplication({
    datasets: [{
      id: 'ds1',
      href: '/api/v1/datasets/ds1',
      title: 'Jeu de données de test',
      schema: [],
      userPermissions: ['createLine'],
      attachmentsAsImage: false
    }],
    density: 'default',
    layout: 'sections',
    groups: 'all',
    variant: 'outlined',
    submitMessage: 'Merci pour votre participation !',
    ...extra
  })
  application.exposedUrl = exposedUrl
  return application
}

async function mockDatasetRoutes (page: Page, schema: unknown = formSchema) {
  await page.route('**/safe-schema**', route => route.fulfill({
    contentType: 'application/schema+json',
    body: JSON.stringify(schema)
  }))
  await page.route('**/lines', route => route.fulfill({ status: 201 }))
}

test('fills in and submits the form to POST /lines', async ({ page }) => {
  test.slow()
  await mockDatasetRoutes(page)
  const linesRequests: { headers: Record<string, string>; body: string }[] = []
  page.on('request', request => {
    if (request.url().includes('/lines')) {
      linesRequests.push({ headers: request.headers(), body: request.postData() ?? '' })
    }
  })
  await gotoApp(page, formApplication())

  const button = page.getByRole('button', { name: 'Envoyer' })
  const nom = page.getByLabel('Nom')
  // First test to hit the vite server: the cold optimization of the
  // dependencies (vjsf) can exceed the default assertion timeout.
  await expect(nom).toBeVisible({ timeout: 30_000 })
  // the button stays enabled on an invalid form: a click reveals what is missing, sends nothing,
  // and moves the focus to the first field in error
  await expect(button).toBeEnabled()
  await button.click()
  await expect(page.getByText('Information obligatoire')).toBeVisible()
  await expect(nom).toBeFocused()
  expect(linesRequests).toHaveLength(0)
  await nom.fill('Alice Martin')
  await button.click()

  await expect(page.getByText('Merci pour votre participation !')).toBeVisible()
  expect(linesRequests).toHaveLength(1)
  const [request] = linesRequests
  expect(request.headers['content-disposition']).toBe('form-data')
  expect(request.headers['x-anonymoustoken']).toBeUndefined()
  expect(request.body).toContain('"nom":"Alice Martin"')
  expect(request.body).toContain('"age":null')
})

test('gets an anonymous token when the app is opened through a shared link', async ({ page }) => {
  await mockDatasetRoutes(page)
  const token = makeJwt({ nbf: Math.floor(Date.now() / 1000) - 60 })
  await page.route('**/simple-directory/api/auth/anonymous-action', route => route.fulfill({
    contentType: 'text/plain',
    body: token
  }))
  const linesRequests: { headers: Record<string, string> }[] = []
  page.on('request', request => {
    if (request.url().includes('/lines')) linesRequests.push({ headers: request.headers() })
  })
  await gotoApp(page, formApplication('http://localhost/data-fair/app/test-form/57abc%3Akey'))

  const button = page.getByRole('button', { name: 'Envoyer' })
  await page.getByLabel('Nom').fill('Alice Martin')
  await expect(button).toBeEnabled()
  await button.click()

  await expect(page.getByText('Merci pour votre participation !')).toBeVisible()
  expect(linesRequests).toHaveLength(1)
  expect(linesRequests[0].headers['x-anonymoustoken']).toBe(token)
})

test('does not flag a pristine form with validation errors', async ({ page }) => {
  await mockDatasetRoutes(page)
  await gotoApp(page, formApplication())
  await expect(page.getByLabel('Nom')).toBeVisible({ timeout: 30_000 })
  // initialValidation keeps its vjsf default ('withData'): empty required fields are not in error
  await expect(page.locator('.v-field--error')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Envoyer' })).toBeEnabled()
})

const labelsFormSchema = {
  type: 'object',
  properties: {
    participation: { type: 'string', title: 'Présence', 'x-labels': { oui: 'Oui', non: 'Non' }, 'x-labelsRestricted': true }
  }
}

test('renders a restricted x-labels list as a select and submits the value, not the label', async ({ page }) => {
  await page.route('**/safe-schema**', route => route.fulfill({
    contentType: 'application/schema+json',
    body: JSON.stringify(labelsFormSchema)
  }))
  await page.route('**/lines', route => route.fulfill({ status: 201 }))
  let linesBody = ''
  page.on('request', request => {
    if (request.url().includes('/lines')) linesBody = request.postData() ?? ''
  })
  await gotoApp(page, formApplication())

  const select = page.getByRole('combobox', { name: 'Présence' })
  await expect(select).toBeVisible({ timeout: 30_000 })
  // the inner input is behind the Vuetify field wrapper: opening the list from the keyboard
  // keeps the test independent from the wrapper markup
  await select.press('ArrowDown')
  await page.getByRole('option', { name: 'Oui' }).click()
  await page.getByRole('button', { name: 'Envoyer' }).click()

  await expect(page.getByText('Merci pour votre participation !')).toBeVisible()
  expect(linesBody).toContain('"participation":"oui"')
})

test('shows the required message on a field moved into a group section', async ({ page }) => {
  await page.route('**/safe-schema**', route => route.fulfill({
    contentType: 'application/schema+json',
    body: JSON.stringify({
      type: 'object',
      required: ['nom'],
      properties: {
        nom: { type: 'string', title: 'Nom', 'x-group': 'Votre identité' },
        commentaire: { type: 'string', title: 'Commentaire' }
      }
    })
  }))
  const application = formApplication()
  ;(application.configuration as Record<string, unknown>).layout = 'sections'
  await gotoApp(page, application)

  await expect(page.getByRole('heading', { name: 'Votre identité' })).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Envoyer' }).click()
  await expect(page.getByText('Information obligatoire')).toBeVisible()
  await expect(page.getByText('requiert la propriété')).toHaveCount(0)
})

test.describe('schema loading error', () => {
  // the 403 is provoked on purpose, the browser logs the failed request
  test.use({ expectedConsole: ['status of 403'] })

  test('renders the error in place of the form, and the form after a successful retry', async ({ page }) => {
    let allowed = false
    await page.route('**/safe-schema**', route => allowed
      ? route.fulfill({ contentType: 'application/schema+json', body: JSON.stringify(formSchema) })
      : route.fulfill({ status: 403, contentType: 'text/plain', body: 'Permission manquante' }))
    await gotoApp(page, formApplication())

    await expect(page.getByText('Permission manquante')).toBeVisible({ timeout: 30_000 })
    allowed = true
    await page.getByRole('button', { name: 'Réessayer' }).click()
    await expect(page.getByLabel('Nom')).toBeVisible()
  })
})

const shareLink = 'http://localhost/data-fair/app/57abc%3Atest-form'

test('a logged-in user on a shared link also sends an anonymous token', async ({ page, context }) => {
  const now = Math.floor(Date.now() / 1000)
  const user = makeJwt({ id: 'u1', name: 'User', email: 'user@test.com', organizations: [], iat: now, exp: now + 3600 })
  await context.addCookies([{ name: 'id_token', value: user, domain: 'localhost', path: '/' }])
  await page.route('**/api/auth/keepalive', route => route.fulfill({ status: 204 }))
  await mockDatasetRoutes(page)
  const token = makeJwt({ nbf: now - 60 })
  await page.route('**/api/auth/anonymous-action', route => route.fulfill({ contentType: 'text/plain', body: token }))
  await gotoApp(page, formApplication(shareLink))

  await page.getByLabel('Nom').fill('Alice Martin')
  const request = page.waitForRequest('**/lines')
  await page.getByRole('button', { name: 'Envoyer' }).click()
  expect((await request).headers()['x-anonymoustoken']).toBe(token)
})

test.describe('anonymous token failures', () => {
  test.use({ expectedConsole: ['status of 429', 'status of 400', 'Failed to fetch anonymous token'] })

  test('a failed token can be retried, and a refused answer is sent again with a new token', async ({ page }) => {
    await mockDatasetRoutes(page)
    let tokenCalls = 0
    await page.route('**/api/auth/anonymous-action', route => ++tokenCalls <= 2 // ofetch retries a 429 once
      ? route.fulfill({ status: 429, body: 'too many requests' })
      : route.fulfill({ contentType: 'text/plain', body: makeJwt({ id: tokenCalls }) }))
    const sentTokens: string[] = []
    await page.route('**/lines', route => {
      sentTokens.push(route.request().headers()['x-anonymoustoken'])
      return route.fulfill(sentTokens.length === 1 ? { status: 400, contentType: 'text/plain', body: 'refus' } : { status: 201 })
    })
    await gotoApp(page, formApplication(shareLink))

    await expect(page.getByText("L'envoi de la réponse n'a pas pu être préparé.")).toBeVisible({ timeout: 30_000 })
    await page.getByRole('button', { name: 'Réessayer' }).click()
    await page.getByLabel('Nom').fill('Alice Martin')
    await page.getByRole('button', { name: 'Envoyer' }).click()
    await expect(page.getByText('refus')).toBeVisible()
    await page.getByRole('button', { name: 'Envoyer' }).click()
    await expect(page.getByText('Merci pour votre participation !')).toBeVisible()
    expect(new Set(sentTokens).size).toBe(2)
  })
})

test('Enter sends a form made of a single text field', async ({ page }) => {
  await mockDatasetRoutes(page, { type: 'object', properties: { nom: { type: 'string', title: 'Nom' } } })
  await gotoApp(page, formApplication())
  await page.getByLabel('Nom').fill('Alice Martin')
  const request = page.waitForRequest('**/lines')
  await page.getByLabel('Nom').press('Enter')
  expect((await request).postData()).toContain('"nom":"Alice Martin"')
  await expect(page.getByText('Merci pour votre participation !')).toBeVisible()
})

test('a configuration is accepted from the same origin only', async ({ page }) => {
  await mockDatasetRoutes(page)
  await gotoApp(page, formApplication())
  await expect(page.getByLabel('Nom')).toBeVisible({ timeout: 30_000 })
  const sendConfig = (origin?: string) => page.evaluate((origin) => {
    window.dispatchEvent(new MessageEvent('message', {
      source: window.parent,
      origin: origin ?? window.location.origin,
      data: { type: 'set-config', content: {} }
    }))
  }, origin)
  await sendConfig('https://third-party.test')
  await expect(page.getByLabel('Nom')).toBeVisible()
  // an emptied configuration replaces the previous one, it is not merged into it
  await sendConfig()
  await expect(page.getByText('Configuration incomplète')).toBeVisible()
})

const conditionalFormSchema = {
  type: 'object',
  required: ['precision'],
  properties: {
    type_lieu: { type: 'string', title: 'Type de lieu', 'x-group': 'Lieu' },
    precision: { type: 'string', title: 'Précision', 'x-group': 'Lieu' }
  }
}

test('shows a conditional field only once its dependencies are filled, and validates it when visible', async ({ page }) => {
  await mockDatasetRoutes(page, conditionalFormSchema)
  await gotoApp(page, formApplication('http://localhost/data-fair/app/test-form', {
    conditionalFields: [{ field: 'precision', dependsOn: ['type_lieu'] }]
  }))

  const typeInput = page.getByLabel('Type de lieu')
  await expect(typeInput).toBeVisible({ timeout: 30_000 })
  await expect(page.getByLabel('Précision')).toHaveCount(0)
  // The hidden field is still required in the dataset: it must not block the form
  await expect(page.getByRole('button', { name: 'Envoyer' })).toBeEnabled()

  await typeInput.fill('Autre')
  await expect(page.getByLabel('Précision')).toBeVisible()

  // Required in the dataset: visible and empty, submit is blocked with a message
  await page.getByRole('button', { name: 'Envoyer' }).click()
  await expect(page.getByText('Le champ « Précision » est obligatoire.')).toBeVisible()

  // Hidden again when the dependency is emptied
  await typeInput.fill('')
  await expect(page.getByLabel('Précision')).toHaveCount(0)
})

test('conditions follow the attachment, and a field typed right before sending is not reported as missing', async ({ page }) => {
  await mockDatasetRoutes(page, {
    type: 'object',
    properties: {
      nom: { type: 'string', title: 'Nom' },
      doc: { type: 'string', title: 'Justificatif', 'x-concept': { id: 'attachment' } },
      precision: { type: 'string', title: 'Précision' }
    }
  })
  await gotoApp(page, formApplication(undefined, {
    conditionalFields: [
      { field: 'doc', dependsOn: ['nom'] },
      { field: 'precision', dependsOn: ['doc'], required: true }
    ]
  }))
  await expect(page.getByLabel('Nom')).toBeVisible({ timeout: 30_000 })
  const file = page.locator('input[type=file]')
  await expect(file).toHaveCount(0)
  await page.getByLabel('Nom').fill('Alice Martin')
  await file.setInputFiles('README.md')
  const precision = page.getByLabel('Précision')
  await expect(precision).toBeVisible()

  const button = page.getByRole('button', { name: 'Envoyer' })
  await button.click()
  await expect(page.getByText('Le champ « Précision » est obligatoire.')).toBeVisible()
  await precision.fill('Devis')
  const request = page.waitForRequest('**/lines')
  await button.click()
  expect((await request).postDataBuffer()?.toString()).toContain('filename="README.md"')
})
