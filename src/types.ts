import type { Field } from '@data-fair/lib-common-types/application/index.js'
// indexed by property, not by the type names json-schema-to-typescript derives from the titles
import type { Config } from './config/index.js'

export interface VJSFProperty {
  title?: string
  type?: string | string[]
  description?: string
  layout?: string | Record<string, unknown> | unknown[]
  readOnly?: boolean
  'x-extension'?: boolean
  'x-concept'?: { id?: string; title?: string; primary?: boolean }
  'x-group'?: string
  'x-display'?: string
  'x-refersTo'?: string | null
  'x-labels'?: Record<string, string>
  'x-labelsRestricted'?: boolean
  'x-fromUrl'?: string
  'x-required'?: boolean
  'x-capabilities'?: Record<string, boolean>
  maxLength?: number
  enum?: string[]
  format?: string
  properties?: Record<string, VJSFProperty>
  items?: VJSFProperty
  [key: string]: unknown
}

export interface VJSFSchema {
  title?: string
  type?: string | string[]
  properties?: Record<string, VJSFProperty>
  allOf?: Array<{ title?: string; properties?: Record<string, VJSFProperty>; required?: string[] }>
  layout?: string
  required?: string[]
  [key: string]: unknown
}

export interface DatasetConfig {
  title: string
  href: string
  id: string
  slug?: string
  schema?: Field[]
  userPermissions?: string[]
  applicationKeyPermissions?: { operations?: string[] }
  attachmentsAsImage?: boolean
  finalizedAt?: string
  managedFields?: string[]
  [key: string]: unknown
}

export type FormFieldType = 'text' | 'textarea' | 'number' | 'integer' | 'boolean' | 'date' | 'datetime' | 'select' | 'attachment'

export interface FormChoice {
  value: string
  label: string
}

export interface FormField {
  key?: string
  title: string
  type: FormFieldType
  description?: string
  required?: boolean
  choices?: FormChoice[]
}

export interface FieldGroup {
  title: string
  fields: FormField[]
}

export type ConditionalField = NonNullable<Config['conditionalFields']>[number]

export interface AppConfig {
  datasets?: DatasetConfig[]
  datasetTitle?: string
  groups?: FieldGroup[]
  density?: Config['density']
  layout?: Config['layout']
  variant?: Config['variant']
  conditionalFields?: Config['conditionalFields']
  submitMessage?: string
  [key: string]: unknown
}
