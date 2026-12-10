import type { Field } from '@data-fair/lib-common-types/application/index.js'
import type { FieldGroup, FormChoice, FormField, FormFieldType } from '@/types'

export const UNGROUPED_TITLE = 'Sans groupe'

const DIGITAL_DOCUMENT = 'http://schema.org/DigitalDocument'
const DIGITAL_DOCUMENT_HTTPS = 'https://schema.org/DigitalDocument'

/** Stable technical key generated once from a field title. */
export function escapeKey (value: string): string {
  const key = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  return key || 'champ'
}

export function fieldKeys (groups: FieldGroup[] = []): string[] {
  return groups.flatMap(group => group.fields.map(field => field.key).filter((key): key is string => !!key))
}

/**
 * Fill the technical keys of the fields that do not have one yet. The generated key is
 * derived from the label only once: renaming a label later must not rename a dataset column.
 * `reservedKeys` are the keys already present in the dataset (including the ones about to be
 * deleted): a new field must not silently inherit an existing column.
 */
export function ensureFieldKeys (groups: FieldGroup[] = [], reservedKeys: Iterable<string> = []): boolean {
  const used = new Set(reservedKeys)
  for (const key of fieldKeys(groups)) used.add(key)
  let changed = false
  for (const group of groups) {
    for (const field of group.fields) {
      if (field.key) continue
      const base = escapeKey(field.title || 'champ')
      let key = base
      let index = 2
      while (used.has(key)) key = `${base}_${index++}`
      field.key = key
      used.add(key)
      changed = true
    }
  }
  return changed
}

export function normalizeChoices (choices: FormChoice[] = []): FormChoice[] {
  return choices.map(choice => ({ value: choice.value, label: choice.label }))
}

export function normalizeField (field: FormField): FormField {
  return {
    key: field.key,
    title: field.title,
    type: field.type,
    description: field.description || undefined,
    required: !!field.required,
    ...(field.type === 'select' ? { choices: normalizeChoices(field.choices) } : {})
  }
}

export function normalizeGroups (groups: FieldGroup[] = []): FieldGroup[] {
  return groups.map(group => ({
    title: group.title,
    fields: group.fields.map(normalizeField)
  }))
}

export function groupsEqual (a: FieldGroup[] = [], b: FieldGroup[] = []): boolean {
  return JSON.stringify(normalizeGroups(a)) === JSON.stringify(normalizeGroups(b))
}

export function fieldFromSchemaProperty (field: Field): FormField | null {
  const title = field.title || field.key
  const base = {
    key: field.key,
    title,
    description: typeof field.description === 'string' && field.description ? field.description : undefined,
    required: !!field['x-required']
  }
  const isAttachment = field['x-refersTo'] === DIGITAL_DOCUMENT ||
    field['x-refersTo'] === DIGITAL_DOCUMENT_HTTPS ||
    field['x-concept']?.id === 'attachment'
  if (isAttachment) return { ...base, type: 'attachment' }
  if (field.type === 'string' && field['x-labelsRestricted'] && field['x-labels'] && Object.keys(field['x-labels']).length) {
    return {
      ...base,
      type: 'select',
      choices: Object.entries(field['x-labels']).map(([value, label]) => ({ value, label }))
    }
  }
  if (field.type === 'boolean') return { ...base, type: 'boolean' }
  if (field.type === 'number') return { ...base, type: 'number' }
  if (field.type === 'integer') return { ...base, type: 'integer' }
  if (field.type === 'string' && field.format === 'date') return { ...base, type: 'date' }
  if (field.type === 'string' && field.format === 'date-time') return { ...base, type: 'datetime' }
  if (field.type === 'string' && (field['x-display'] === 'textarea' || field['x-display'] === 'markdown')) {
    return { ...base, type: 'textarea' }
  }
  if (field.type === 'string') return { ...base, type: 'text' }
  return null
}

/**
 * Groups the dataset schema by x-group. Fields the form builder cannot edit (calculated,
 * extensions, unsupported types) are returned separately and never rewritten by the app.
 */
export function groupsFromDatasetSchema (schema: Field[] = []): { groups: FieldGroup[], unsupported: Field[] } {
  const groups = new Map<string, FieldGroup>()
  const unsupported: Field[] = []
  for (const field of schema) {
    if (field['x-calculated'] || field['x-extension']) {
      unsupported.push(field)
      continue
    }
    const formField = fieldFromSchemaProperty(field)
    if (!formField) {
      unsupported.push(field)
      continue
    }
    const title = field['x-group'] || UNGROUPED_TITLE
    let group = groups.get(title)
    if (!group) {
      group = { title, fields: [] }
      groups.set(title, group)
    }
    group.fields.push(formField)
  }
  return { groups: [...groups.values()], unsupported }
}

function deleteFormat (field: Field, formats: string[]) {
  if (formats.includes(field.format ?? '')) delete field.format
}

function deleteDisplay (field: Field) {
  if (field['x-display'] === 'textarea' || field['x-display'] === 'markdown') delete field['x-display']
}

function setCommon (field: Field, source: FormField, groupTitle: string) {
  field.key = source.key!
  field.title = source.title
  field.type = field.type || 'string'
  if (source.description) field.description = source.description
  else delete field.description
  if (source.required) field['x-required'] = true
  else delete field['x-required']
  if (groupTitle === UNGROUPED_TITLE) delete field['x-group']
  else field['x-group'] = groupTitle
}

/**
 * Build the dataset column of a form field. The existing column, when there is one, is the
 * base: annotations the form builder does not edit (concepts, capabilities, open labels,
 * separator...) are preserved. Only the properties the builder owns are rewritten.
 */
export function schemaPropertyFromField (source: FormField, groupTitle: string, existing?: Field): Field {
  const field: Field = existing ? JSON.parse(JSON.stringify(existing)) : { key: source.key!, type: 'string' }
  setCommon(field, source, groupTitle)

  switch (source.type) {
    case 'text':
      field.type = 'string'
      deleteFormat(field, ['date', 'date-time'])
      deleteDisplay(field)
      delete field['x-labelsRestricted']
      if (field['x-refersTo'] === DIGITAL_DOCUMENT || field['x-refersTo'] === DIGITAL_DOCUMENT_HTTPS) delete field['x-refersTo']
      break
    case 'textarea':
      field.type = 'string'
      field['x-display'] = 'textarea'
      deleteFormat(field, ['date', 'date-time'])
      delete field['x-labelsRestricted']
      if (field['x-refersTo'] === DIGITAL_DOCUMENT || field['x-refersTo'] === DIGITAL_DOCUMENT_HTTPS) delete field['x-refersTo']
      break
    case 'number':
      field.type = 'number'
      delete field.format
      deleteDisplay(field)
      delete field['x-labelsRestricted']
      if (field['x-refersTo'] === DIGITAL_DOCUMENT || field['x-refersTo'] === DIGITAL_DOCUMENT_HTTPS) delete field['x-refersTo']
      break
    case 'integer':
      field.type = 'integer'
      delete field.format
      deleteDisplay(field)
      delete field['x-labelsRestricted']
      if (field['x-refersTo'] === DIGITAL_DOCUMENT || field['x-refersTo'] === DIGITAL_DOCUMENT_HTTPS) delete field['x-refersTo']
      break
    case 'boolean':
      field.type = 'boolean'
      delete field.format
      deleteDisplay(field)
      delete field['x-labelsRestricted']
      if (field['x-refersTo'] === DIGITAL_DOCUMENT || field['x-refersTo'] === DIGITAL_DOCUMENT_HTTPS) delete field['x-refersTo']
      break
    case 'date':
      field.type = 'string'
      field.format = 'date'
      deleteDisplay(field)
      delete field['x-labelsRestricted']
      if (field['x-refersTo'] === DIGITAL_DOCUMENT || field['x-refersTo'] === DIGITAL_DOCUMENT_HTTPS) delete field['x-refersTo']
      break
    case 'datetime':
      field.type = 'string'
      field.format = 'date-time'
      deleteDisplay(field)
      delete field['x-labelsRestricted']
      if (field['x-refersTo'] === DIGITAL_DOCUMENT || field['x-refersTo'] === DIGITAL_DOCUMENT_HTTPS) delete field['x-refersTo']
      break
    case 'select':
      field.type = 'string'
      delete field.format
      deleteDisplay(field)
      field['x-labels'] = Object.fromEntries(normalizeChoices(source.choices).map(choice => [choice.value, choice.label]))
      field['x-labelsRestricted'] = true
      if (field['x-refersTo'] === DIGITAL_DOCUMENT || field['x-refersTo'] === DIGITAL_DOCUMENT_HTTPS) delete field['x-refersTo']
      break
    case 'attachment':
      field.type = 'string'
      delete field.format
      deleteDisplay(field)
      delete field['x-labelsRestricted']
      field['x-refersTo'] = DIGITAL_DOCUMENT
      break
  }
  return field
}

/**
 * Build the dataset schema from the form groups. Columns managed by the app but absent from
 * the groups are deleted (the app confirmed the deletion); columns the app does not manage
 * are preserved as-is.
 */
export function datasetSchemaFromGroups (
  groups: FieldGroup[] = [],
  existingSchema: Field[] = [],
  managedFields: Iterable<string> = []
): Field[] {
  const managed = new Set(managedFields)
  const existingByKey = new Map(existingSchema.map(field => [field.key, field]))
  const nextKeys = new Set<string>()
  const next: Field[] = []
  for (const group of groups) {
    for (const field of group.fields) {
      if (!field.key) continue
      nextKeys.add(field.key)
      next.push(schemaPropertyFromField(field, group.title, existingByKey.get(field.key)))
    }
  }
  for (const field of existingSchema) {
    if (nextKeys.has(field.key)) continue
    if (managed.has(field.key)) continue
    next.push(field)
  }
  return next
}

export function supportedFields (schema: Field[] = []): Field[] {
  return schema.filter(field => !!fieldFromSchemaProperty(field) && !field['x-calculated'] && !field['x-extension'])
}

export function managedKeysOf (schema: Field[] = []): string[] {
  return supportedFields(schema).map(field => field.key)
}

export interface DeletedField {
  group: string
  field: FormField
}

/** Fields of the applied schema that are no longer in the form configuration. */
export function deletedFields (appliedGroups: FieldGroup[] = [], groups: FieldGroup[] = []): DeletedField[] {
  const currentKeys = new Set(fieldKeys(groups))
  const deleted: DeletedField[] = []
  for (const group of appliedGroups) {
    for (const field of group.fields) {
      if (field.key && !currentKeys.has(field.key)) deleted.push({ group: group.title, field: normalizeField(field) })
    }
  }
  return deleted
}

/**
 * Restore the fields deleted from the configuration, without overwriting the current edits.
 * A field is put back in the current group that holds its siblings (a renamed group), or in
 * its original group when that group is gone too.
 */
export function restoreDeletedFields (appliedGroups: FieldGroup[] = [], groups: FieldGroup[] = []): FieldGroup[] {
  const current = JSON.parse(JSON.stringify(groups)) as FieldGroup[]
  const currentKeys = new Set(fieldKeys(current))
  for (const appliedGroup of appliedGroups) {
    const appliedKeys = new Set(appliedGroup.fields.map(field => field.key).filter((key): key is string => !!key))
    let target = current.find(group => group.fields.some(field => field.key && appliedKeys.has(field.key)))
    if (!target) {
      target = current.find(group => group.title === appliedGroup.title)
    }
    if (!target) {
      target = { title: appliedGroup.title, fields: [] }
      current.push(target)
    }
    appliedGroup.fields.forEach((field, index) => {
      if (!field.key || currentKeys.has(field.key)) return
      const normalized = normalizeField(field)
      const insertAt = Math.min(index, target!.fields.length)
      target!.fields.splice(insertAt, 0, normalized)
      currentKeys.add(field.key)
    })
  }
  return current
}

export function defaultDatasetTitle (applicationTitle: string | undefined): string {
  return applicationTitle ? `${applicationTitle} - Réponses` : 'Réponses du formulaire'
}

export function isFormFieldType (value: string): value is FormFieldType {
  return ['text', 'textarea', 'number', 'integer', 'boolean', 'date', 'datetime', 'select', 'attachment'].includes(value)
}
