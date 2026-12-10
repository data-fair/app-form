import type { Field } from '@data-fair/lib-common-types/application/index.js'
import type { Page } from '@playwright/test'
import { expect } from '@playwright/test'
import { test, gotoApp, buildApplication } from './fixtures'

const DS1 = {
  id: 'ds1',
  href: '/api/v1/datasets/ds1',
  title: 'Réponses',
  userPermissions: ['writeDescription', 'writeDescriptionBreaking'],
  applicationKeyPermissions: { operations: ['readSafeSchema', 'createLine'] },
  managedFields: ['nom']
}

const GROUPS = [{
  title: 'Identité',
  fields: [{ key: 'nom', title: 'Nom', type: 'text', required: true }]
}]

const BASE_SCHEMA: Field[] = [
  { key: 'nom', type: 'string', title: 'Nom', 'x-required': true, 'x-group': 'Identité' }
]

const TWO_FIELDS_SCHEMA: Field[] = [
  ...BASE_SCHEMA,
  { key: 'prenom', type: 'string', title: 'Prénom', 'x-group': 'Identité' }
]

const SAFE_SCHEMA = {
  type: 'object',
  required: ['nom'],
  properties: { nom: { type: 'string', title: 'Nom' } }
}

const TWO_FIELDS_SAFE_SCHEMA = {
  type: 'object',
  required: ['nom'],
  properties: {
    nom: { type: 'string', title: 'Nom' },
    prenom: { type: 'string', title: 'Prénom' }
  }
}

const DS2_SCHEMA: Field[] = [
  { key: 'prenom', type: 'string', title: 'Prénom', 'x-group': 'Identité' }
]

const DS2_SAFE_SCHEMA = {
  type: 'object',
  properties: { prenom: { type: 'string', title: 'Prénom' } }
}

function config (overrides: Record<string, unknown> = {}) {
  return {
    datasets: [DS1],
    groups: GROUPS,
    layout: 'sections',
    ...overrides
  }
}

function application (configuration: Record<string, unknown>) {
  return buildApplication(configuration)
}

async function mockApi (page: Page, options: { schema?: Field[], safeSchema?: unknown } = {}) {
  const schema = options.schema ?? BASE_SCHEMA
  const safeSchema = options.safeSchema ?? SAFE_SCHEMA
  await page.route('**/api/v1/applications/test-form/error', route => route.fulfill({ status: 204 }))
  await page.route('**/api/v1/applications/test-form', route => route.fulfill({
    json: { userPermissions: ['writeConfig'] }
  }))
  await page.route('**/api/v1/datasets/ds1**', async route => {
    if (route.request().method() === 'GET') {
      return route.fulfill({ json: { schema, count: 3 } })
    }
    if (route.request().method() === 'PATCH') {
      const body = route.request().postDataJSON() as { schema: Field[] }
      return route.fulfill({ json: { ...DS1, schema: body.schema } })
    }
    return route.fulfill({ status: 405 })
  })
  await page.route('**/api/v1/datasets/ds2**', route => route.fulfill({
    json: { schema: DS2_SCHEMA, count: 0 }
  }))
  await page.route('**/api/v1/datasets', async route => {
    if (route.request().method() !== 'POST') return route.fulfill({ status: 405 })
    const body = route.request().postDataJSON() as { title: string, schema: Field[] }
    return route.fulfill({
      json: {
        id: 'new',
        href: '/api/v1/datasets/new',
        title: body.title,
        schema: body.schema,
        userPermissions: ['writeDescription', 'writeDescriptionBreaking']
      }
    })
  })
  await page.route('**/safe-schema**', route => route.fulfill({
    contentType: 'application/schema+json',
    body: JSON.stringify(route.request().url().includes('/ds2/') ? DS2_SAFE_SCHEMA : safeSchema)
  }))
  await page.route('**/lines', route => route.fulfill({ status: 201 }))
}

async function postConfig (page: Page, configuration: Record<string, unknown>) {
  await page.evaluate((value) => {
    window.postMessage({ type: 'set-config', content: { configuration: value } }, '*')
  }, configuration)
}

test('creates the dataset explicitly and renders the form from it', async ({ page }) => {
  await mockApi(page)
  const created: Record<string, unknown>[] = []
  page.on('request', request => {
    if (request.url().endsWith('/api/v1/datasets') && request.method() === 'POST') {
      created.push(request.postDataJSON() as Record<string, unknown>)
    }
  })
  await gotoApp(page, application(config({ datasets: [] })), '/app/?draft=true')

  const create = page.getByRole('button', { name: 'Créer le jeu de données' })
  await expect(create).toBeVisible()
  await create.click()

  await expect(page.getByText('Schéma à jour')).toBeVisible()
  await expect(page.getByLabel('Nom')).toBeVisible()
  expect(created).toHaveLength(1)
  expect(created[0]).toMatchObject({
    title: 'Formulaire de test - Réponses',
    isRest: true,
    owner: { type: 'user', id: 'test' }
  })
})

test('applies the group edits to the dataset', async ({ page }) => {
  await mockApi(page)
  const patches: { schema: Field[] }[] = []
  page.on('request', request => {
    if (request.url().includes('/api/v1/datasets/ds1') && request.method() === 'PATCH') {
      patches.push(request.postDataJSON() as { schema: Field[] })
    }
  })
  await gotoApp(page, application(config()), '/app/?draft=true')
  await expect(page.getByText('Schéma à jour')).toBeVisible()

  await postConfig(page, config({
    groups: [{
      title: 'Identité',
      fields: [
        { key: 'nom', title: 'Nom complet', type: 'text', required: true },
        { title: 'Courriel', type: 'text' }
      ]
    }]
  }))

  await expect(page.getByText('Modifications non appliquées')).toBeVisible()
  await page.getByRole('button', { name: 'Appliquer au jeu de données' }).click()

  await expect(page.getByText('Schéma à jour')).toBeVisible()
  expect(patches).toHaveLength(1)
  expect(patches[0].schema.map(field => field.key)).toEqual(['nom', 'courriel'])
  expect(patches[0].schema[0]).toMatchObject({ title: 'Nom complet', 'x-group': 'Identité' })
  expect(patches[0].schema[1]).toMatchObject({ title: 'Courriel', 'x-group': 'Identité' })
})

test('imports a dataset schema after confirmation and can cancel', async ({ page }) => {
  await mockApi(page)
  await gotoApp(page, application(config()), '/app/?draft=true')
  await expect(page.getByText('Schéma à jour')).toBeVisible()

  const ds2Config = config({
    datasets: [{ ...DS1, id: 'ds2', href: '/api/v1/datasets/ds2', title: 'Autres réponses', managedFields: [] }]
  })
  await postConfig(page, ds2Config)
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Importer le schéma du jeu de données ?')).toBeVisible()
  await dialog.getByRole('button', { name: 'Annuler' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText('Schéma à jour')).toBeVisible()

  await postConfig(page, ds2Config)
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Importer' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByLabel('Prénom')).toBeVisible()
})

test('confirms a field deletion and can keep or delete the column', async ({ page }) => {
  await mockApi(page, { schema: TWO_FIELDS_SCHEMA, safeSchema: TWO_FIELDS_SAFE_SCHEMA })
  const patches: { schema: Field[] }[] = []
  page.on('request', request => {
    if (request.url().includes('/api/v1/datasets/ds1') && request.method() === 'PATCH') {
      patches.push(request.postDataJSON() as { schema: Field[] })
    }
  })
  const twoFieldsConfig = config({
    groups: [{
      title: 'Identité',
      fields: [
        { key: 'nom', title: 'Nom', type: 'text', required: true },
        { key: 'prenom', title: 'Prénom', type: 'text' }
      ]
    }],
    datasets: [{ ...DS1, managedFields: ['nom', 'prenom'] }]
  })
  await gotoApp(page, application(twoFieldsConfig), '/app/?draft=true')
  await expect(page.getByText('Schéma à jour')).toBeVisible()

  const withoutPrenom = config({
    groups: [{ title: 'Identité', fields: [{ key: 'nom', title: 'Nom', type: 'text', required: true }] }],
    datasets: [{ ...DS1, managedFields: ['nom', 'prenom'] }]
  })
  await postConfig(page, withoutPrenom)
  await expect(page.getByRole('dialog').getByText('Prénom')).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Conserver les colonnes' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText('Schéma à jour')).toBeVisible()

  await postConfig(page, withoutPrenom)
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer les colonnes' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText('Schéma à jour')).toBeVisible()
  expect(patches).toHaveLength(1)
  expect(patches[0].schema.map(field => field.key)).toEqual(['nom'])
})

test('detects a 1.0 configuration and starts a new dataset', async ({ page }) => {
  await mockApi(page)
  await gotoApp(page, application(config({ groups: 'all' })), '/app/?draft=true')
  await expect(page.getByText('Configuration 1.0 : créez un nouveau jeu de données.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Créer le jeu de données' })).toBeVisible()
  await expect(page.getByText('Aucun jeu de données')).toBeVisible()
})
