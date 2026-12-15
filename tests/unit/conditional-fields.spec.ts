import type { ConditionalField } from '../../src/types.ts'
import { test, expect } from '@playwright/test'
import { conditionExpression, isFilled, missingRequiredConditionalFields } from '../../src/utils/conditional-fields.ts'

test.describe('isFilled', () => {
  test('treats absent, null, empty string and empty list as empty', () => {
    expect(isFilled(undefined)).toBe(false)
    expect(isFilled(null)).toBe(false)
    expect(isFilled('')).toBe(false)
    expect(isFilled([])).toBe(false)
  })

  test('keeps meaningful falsy values', () => {
    expect(isFilled(0)).toBe(true)
    expect(isFilled(false)).toBe(true)
    expect(isFilled('non')).toBe(true)
    expect(isFilled(['a'])).toBe(true)
  })
})

test.describe('conditionExpression', () => {
  const evaluate = (expr: string, data: Record<string, unknown>): boolean => {
    // The generated expression is evaluated the way VJSF does; test-only eval.
    // eslint-disable-next-line no-new-func
    return new Function('parent', `return (${expr})`)({ data })
  }

  test('matches isFilled semantics on every dependency', () => {
    const expr = conditionExpression(['type_lieu', 'autre'])
    expect(evaluate(expr, { type_lieu: 'x', autre: 'y' })).toBe(true)
    expect(evaluate(expr, { type_lieu: 0, autre: false })).toBe(true)
    expect(evaluate(expr, { type_lieu: 'x', autre: '' })).toBe(false)
    expect(evaluate(expr, { type_lieu: [], autre: 'y' })).toBe(false)
    expect(evaluate(expr, { type_lieu: 'x' })).toBe(false)
  })

  test('stays true without dependency', () => {
    expect(conditionExpression([])).toBe('true')
  })
})

test.describe('missingRequiredConditionalFields', () => {
  const conditions: ConditionalField[] = [{ field: 'precision', dependsOn: ['type_lieu'] }]

  test('reports a visible required field that is empty', () => {
    expect(missingRequiredConditionalFields(conditions, { type_lieu: 'Autre' }, ['precision'])).toEqual(['precision'])
  })

  test('ignores a hidden field', () => {
    expect(missingRequiredConditionalFields(conditions, {}, ['precision'])).toEqual([])
  })

  test('ignores a filled field or a field that is not required', () => {
    expect(missingRequiredConditionalFields(conditions, { type_lieu: 'Autre', precision: 'x' }, ['precision'])).toEqual([])
    expect(missingRequiredConditionalFields(conditions, { type_lieu: 'Autre' }, [])).toEqual([])
  })

  test('reports a visible field made required by its condition only', () => {
    const required = [{ ...conditions[0], required: true }]
    expect(missingRequiredConditionalFields(required, { type_lieu: 'Autre' }, [])).toEqual(['precision'])
    expect(missingRequiredConditionalFields(required, {}, [])).toEqual([])
  })
})
