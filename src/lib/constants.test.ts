import { expect, it } from 'vitest'
import { formatCurrency } from './constants'

it.each([
  [120, '$120'],
  [0, '$0'],
  [120.5, '$120.50'],
  [-0.1, '-$0.10'],
  [1234.56, '$1,234.56'],
])('formats exact dollars %s as %s', (value, expected) => {
  expect(formatCurrency(value, 'exact')).toBe(expected)
})
