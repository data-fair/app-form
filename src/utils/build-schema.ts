import type { AppConfig, ConditionalField, DatasetConfig, VJSFProperty, VJSFSchema } from '@/types.ts'
import { conditionExpression } from '@/utils/conditional-fields.ts'

export interface BuildSchemaOptions {
  layout?: AppConfig['layout']
  groups?: AppConfig['groups']
  attachmentsAsImage?: DatasetConfig['attachmentsAsImage']
  conditionalFields?: ConditionalField[]
  labels?: { image: string, attachment: string, otherFields: string }
}

export interface BuiltSchema {
  schema: VJSFSchema
  attachmentKey: string | null
  /** Required keys of the displayed fields, before conditional fields are made optional. */
  requiredKeys: string[]
  /** The conditions, with the attachment column replaced by the `__file` input that stands for it. */
  conditionalFields: ConditionalField[]
  titles: Record<string, string>
}

export function buildSchema (source: VJSFSchema, options: BuildSchemaOptions = {}): BuiltSchema {
  const schema: VJSFSchema = JSON.parse(JSON.stringify(source))
  const { layout = 'sections', groups = 'all', attachmentsAsImage } = options
  const labels = options.labels ?? { image: 'Image', attachment: 'Document numérique attaché', otherFields: 'Autres champs' }

  // The attachment field is identified before the title fallback: otherwise the
  // default « Image / Document numérique attaché » branch is unreachable.
  const attachmentEntry = Object.entries(schema.properties ?? {}).find(([, f]) => (f as VJSFProperty)['x-concept']?.id === 'attachment')

  Object.entries(schema.properties ?? {}).forEach(([key, value]) => {
    if (key === attachmentEntry?.[0]) return
    const v = value as VJSFProperty
    if (!v.title) v.title = key
  })

  // A closed list of allowed values is declared with x-labelsRestricted (x-labels maps each allowed
  // value to its label). The safe schema served by data-fair withholds the enums, but it keeps these
  // owner-declared labels: oneOf is the shape vjsf renders as a select.
  for (const prop of Object.values(schema.properties ?? {}) as VJSFProperty[]) {
    if (prop.type !== 'string' || !prop['x-labelsRestricted'] || !Object.keys(prop['x-labels'] ?? {}).length || prop.enum || prop.oneOf) continue
    prop.oneOf = Object.entries(prop['x-labels']!).map(([allowedValue, label]) => ({ const: allowedValue, title: label }))
  }

  let attachmentKey: string | null = null
  if (attachmentEntry) {
    attachmentKey = attachmentEntry[0]
    delete (schema.properties as Record<string, VJSFProperty>)[attachmentEntry[0]]
    schema.properties = schema.properties ?? {}
    schema.properties.__file = {
      title: (attachmentEntry[1] as VJSFProperty).title || (attachmentsAsImage ? labels.image : labels.attachment),
      type: 'object',
      layout: attachmentsAsImage ? { comp: 'file-input', accept: 'image/*' } : 'file-input'
    }
    const description = (attachmentEntry[1] as VJSFProperty).description
    if (description) schema.properties.__file.description = description
    const g = (attachmentEntry[1] as VJSFProperty)['x-group']
    if (g) schema.properties.__file['x-group'] = g
    // a required attachment column requires the input that replaces it,
    // otherwise the error targets a property no field renders
    if (schema.required?.includes(attachmentKey)) {
      schema.required = schema.required.map(key => key === attachmentKey ? '__file' : key)
    }
  }

  // Required keys of the displayed fields, captured before conditional fields are
  // made optional: they become required again while they are visible.
  const requiredKeys = (schema.required ?? []).filter(key => !!schema.properties?.[key])

  const inputKey = (key: string) => key === attachmentKey ? '__file' : key
  const conditionalFields = (options.conditionalFields ?? [])
    .filter(c => c?.field && c.dependsOn?.length)
    .map(c => ({ ...c, field: inputKey(c.field), dependsOn: c.dependsOn.map(inputKey) as ConditionalField['dependsOn'] }))
  const titles = Object.fromEntries(Object.entries(schema.properties ?? {}).map(([key, prop]) => [key, prop.title ?? key]))

  // Several entries for the same field are several ways to display it (OR).
  const conditionsByField = new Map<string, string[]>()
  for (const conditional of conditionalFields) {
    const expressions = conditionsByField.get(conditional.field) ?? []
    expressions.push(conditionExpression(conditional.dependsOn))
    conditionsByField.set(conditional.field, expressions)
  }
  for (const [field, expressions] of conditionsByField) {
    const prop = schema.properties?.[field]
    if (!prop) continue
    const condition = expressions.length > 1 ? `(${expressions.join(') || (')})` : expressions[0]
    if (typeof prop.layout === 'string') {
      prop.layout = { comp: prop.layout, if: condition }
    } else if (Array.isArray(prop.layout)) {
      prop.layout = { children: prop.layout, if: condition }
    } else {
      prop.layout = { ...prop.layout, if: condition }
    }
    // A hidden field must stay optional: otherwise VJSF blocks submit with no visible error.
    if (schema.required) {
      schema.required = schema.required.filter(key => key !== field)
    }
  }

  if (layout !== 'none') {
    const groupsMap: Record<string, Record<string, VJSFProperty>> = {}
    const properties: Record<string, VJSFProperty> = {}
    for (const [key, prop] of Object.entries(schema.properties ?? {}) as [string, VJSFProperty][]) {
      if (groups !== 'none' && prop['x-group']) {
        groupsMap[prop['x-group']] = groupsMap[prop['x-group']] || {}
        groupsMap[prop['x-group']][key] = prop
      } else {
        properties[key] = prop
      }
    }
    if (Object.values(groupsMap).length) {
      // 'sections' does not exist in the vjsf 4 component registry
      // (only 'section' is valid): the legacy config value is translated.
      const layoutConfig = layout ?? 'sections'
      const layoutValue = layoutConfig === 'sections' ? 'section' : layoutConfig
      schema.layout = layoutValue
      // json-layout only attaches its « information obligatoire » message to a property declared
      // in the same object as its `required` list: each section carries the keys of its own fields,
      // otherwise a grouped field gets the raw Ajv message (« requiert la propriété nom »)
      const required = new Set(schema.required ?? [])
      const section = (title: string, properties: Record<string, VJSFProperty>) => {
        const sectionRequired = Object.keys(properties).filter(key => required.has(key))
        sectionRequired.forEach(key => required.delete(key))
        // a section is hidden with its last field; its own data is the data its fields read from their parent
        const conditions = conditionalFields.filter(c => c.field in properties).map(c => `(${conditionExpression(c.dependsOn, 'data')})`)
        const hideable = Object.keys(properties).every(key => conditionsByField.has(key))
        return {
          title,
          properties,
          ...(sectionRequired.length ? { required: sectionRequired } : {}),
          ...(hideable ? { layout: { if: conditions.join(' || ') } } : {})
        }
      }
      const sections: Array<{ title: string; properties: Record<string, VJSFProperty>; required?: string[]; layout?: { if: string } }> =
        Object.entries(groupsMap).map(([title, properties]) => section(title, properties))
      // In tabs/accordion mode, a block of fields without a title would render
      // an empty tab: it is turned into a titled section.
      if (Object.values(properties).length && ['tabs', 'vertical-tabs', 'expansion-panels'].includes(layoutValue)) {
        sections.push(section(labels.otherFields, properties))
        delete schema.properties
      } else {
        schema.properties = properties
      }
      schema.allOf = sections
      if (required.size) schema.required = [...required]
      else delete schema.required
    } else if (Object.values(properties).length) {
      schema.properties = properties
    } else {
      delete schema.properties
    }
  }

  return { schema, attachmentKey, requiredKeys, conditionalFields, titles }
}
