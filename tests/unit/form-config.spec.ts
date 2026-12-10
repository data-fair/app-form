import { test, expect } from '@playwright/test'
import {
  datasetSchemaFromGroups,
  defaultDatasetTitle,
  deletedFields,
  ensureFieldKeys,
  groupsEqual,
  groupsFromDatasetSchema,
  restoreDeletedFields
} from '../../src/utils/form-config'
import type { Field } from '@data-fair/lib-common-types/application/index.js'
import type { FieldGroup } from '../../src/types'

const schema: Field[] = [
  { key: 'nom', type: 'string', title: 'Nom', 'x-required': true, 'x-group': 'Identité' },
  { key: 'age', type: 'integer', title: 'Âge', 'x-group': 'Identité' },
  { key: 'visite', type: 'string', format: 'date', title: 'Date de visite', 'x-group': 'Visite' },
  { key: 'commentaire', type: 'string', title: 'Commentaire', 'x-display': 'textarea' },
  { key: 'presence', type: 'string', title: 'Présence', 'x-labels': { oui: 'Oui', non: 'Non' }, 'x-labelsRestricted': true },
  { key: 'photo', type: 'string', title: 'Photo', 'x-refersTo': 'http://schema.org/DigitalDocument' },
  { key: 'calc', type: 'string', title: 'Calculé', 'x-calculated': true },
  { key: 'extension', type: 'string', title: 'Extension', 'x-extension': true }
]

test('groups a dataset schema by x-group, maps types and separates unsupported fields', () => {
  const { groups, unsupported } = groupsFromDatasetSchema(schema)
  expect(groups.map(group => group.title)).toEqual(['Identité', 'Visite', 'Sans groupe'])
  expect(groups[0].fields.map(field => [field.key, field.type])).toEqual([['nom', 'text'], ['age', 'integer']])
  expect(groups[0].fields[0].required).toBe(true)
  expect(groups[1].fields[0].type).toBe('date')
  expect(groups[2].fields.map(field => field.type)).toEqual(['textarea', 'select', 'attachment'])
  expect(groups[2].fields[1].choices).toEqual([{ value: 'oui', label: 'Oui' }, { value: 'non', label: 'Non' }])
  expect(unsupported.map(field => field.key)).toEqual(['calc', 'extension'])
})

test('generates stable unique keys from labels without touching existing keys', () => {
  const groups: FieldGroup[] = [{
    title: 'Identité',
    fields: [
      { title: 'Nom', type: 'text' },
      { title: 'Nom', type: 'text' },
      { key: 'existant', title: 'Existant', type: 'text' }
    ]
  }]
  expect(ensureFieldKeys(groups, ['nom'])).toBe(true)
  expect(groups[0].fields.map(field => field.key)).toEqual(['nom_2', 'nom_3', 'existant'])
  // a second pass is idempotent
  expect(ensureFieldKeys(groups, ['nom'])).toBe(false)
  expect(groups[0].fields.map(field => field.key)).toEqual(['nom_2', 'nom_3', 'existant'])
})

test('builds a dataset schema from groups, preserving unmanaged columns and deleting managed ones', () => {
  const groups: FieldGroup[] = [{
    title: 'Identité',
    fields: [
      { key: 'nom', title: 'Nom complet', type: 'text', required: true },
      { key: 'age', title: 'Âge', type: 'number' },
      { key: 'email', title: 'Courriel', type: 'text' }
    ]
  }]
  const built = datasetSchemaFromGroups(groups, schema, ['nom', 'age', 'visite', 'commentaire', 'presence', 'photo'])
  expect(built.map(field => field.key)).toEqual(['nom', 'age', 'email', 'calc', 'extension'])
  expect(built[0]).toMatchObject({ title: 'Nom complet', 'x-required': true, 'x-group': 'Identité' })
  expect(built[1].type).toBe('number')
  // a managed column removed from the groups is deleted, an unmanaged one is kept
  expect(built.find(field => field.key === 'visite')).toBeUndefined()
  expect(built.find(field => field.key === 'calc')).toBeDefined()
})

test('keeps annotations the form builder does not edit', () => {
  const existing: Field[] = [{
    key: 'presence',
    type: 'string',
    title: 'Présence',
    'x-labels': { oui: 'Oui', non: 'Non' },
    'x-labelsRestricted': true,
    'x-capabilities': { text: true },
    'x-refersTo': 'http://www.w3.org/2000/01/rdf-schema#label'
  }]
  const groups: FieldGroup[] = [{ title: 'Visite', fields: [{ key: 'presence', title: 'Présent', type: 'select', choices: [{ value: 'oui', label: 'Oui' }, { value: 'non', label: 'Non' }] }] }]
  const built = datasetSchemaFromGroups(groups, existing, ['presence'])
  expect(built[0]).toMatchObject({
    key: 'presence',
    title: 'Présent',
    'x-group': 'Visite',
    'x-labelsRestricted': true,
    'x-capabilities': { text: true },
    'x-refersTo': 'http://www.w3.org/2000/01/rdf-schema#label'
  })
})

test('detects deleted fields and restores them without overwriting current edits', () => {
  const applied: FieldGroup[] = [{
    title: 'Identité',
    fields: [
      { key: 'nom', title: 'Nom', type: 'text' },
      { key: 'age', title: 'Âge', type: 'integer' }
    ]
  }]
  const current: FieldGroup[] = [{
    title: 'Identité',
    fields: [{ key: 'nom', title: 'Nom complet', type: 'text' }]
  }]
  expect(deletedFields(applied, current).map(entry => entry.field.key)).toEqual(['age'])
  const restored = restoreDeletedFields(applied, current)
  expect(restored[0].fields.map(field => [field.key, field.title])).toEqual([['nom', 'Nom complet'], ['age', 'Âge']])
})

test('restores a deleted group', () => {
  const applied: FieldGroup[] = [
    { title: 'Identité', fields: [{ key: 'nom', title: 'Nom', type: 'text' }] },
    { title: 'Visite', fields: [{ key: 'date', title: 'Date', type: 'date' }] }
  ]
  const restored = restoreDeletedFields(applied, [applied[0]])
  expect(restored.map(group => group.title)).toEqual(['Identité', 'Visite'])
})

test('groupsEqual ignores normalization details but detects real edits', () => {
  const a: FieldGroup[] = [{ title: 'Identité', fields: [{ key: 'nom', title: 'Nom', type: 'text', required: false, description: '' }] }]
  const b: FieldGroup[] = [{ title: 'Identité', fields: [{ key: 'nom', title: 'Nom', type: 'text' }] }]
  expect(groupsEqual(a, b)).toBe(true)
  b[0].fields[0].title = 'Nom complet'
  expect(groupsEqual(a, b)).toBe(false)
})

test('builds a default dataset title', () => {
  expect(defaultDatasetTitle('Mon formulaire')).toBe('Mon formulaire - Réponses')
  expect(defaultDatasetTitle(undefined)).toBe('Réponses du formulaire')
})
