import type { ConditionalField } from '@/types.ts'

/** Filled: neither absent, null, an empty string, nor an empty list. 0 and false are valid. */
export function isFilled (value: unknown): boolean {
  return value !== undefined && value !== null && value !== '' && !(Array.isArray(value) && value.length === 0)
}

/** VJSF `layout.if` expression: every dependency is filled. */
export function conditionExpression (dependsOn: string[]): string {
  if (!dependsOn.length) return 'true'
  return dependsOn.map((key) => {
    const value = `parent.data[${JSON.stringify(key)}]`
    return `${value} !== undefined && ${value} !== null && ${value} !== '' && !(Array.isArray(${value}) && ${value}.length === 0)`
  }).join(' && ')
}

/** Conditional fields that are required, visible, and still empty on submit. */
export function missingRequiredConditionalFields (
  conditionalFields: ConditionalField[],
  data: Record<string, unknown>,
  requiredKeys: string[]
): string[] {
  const required = new Set(requiredKeys)
  const missing = new Set<string>()
  for (const conditional of conditionalFields) {
    if (!conditional?.field || !conditional.dependsOn?.length || !required.has(conditional.field)) continue
    if (!conditional.dependsOn.every(key => isFilled(data[key]))) continue
    if (!isFilled(data[conditional.field])) missing.add(conditional.field)
  }
  return [...missing]
}
