import { getDemoHPAs } from '../../../hooks/useCachedData/demoData'
import { hpaStatusConfig } from '../hpa-status'
import * as moduleExports from '../hpa-status'
import { registerCardConfigTest } from './card-config-test-helpers'

registerCardConfigTest('hpa-status', moduleExports)

const listColumns = hpaStatusConfig.content.type === 'list'
  ? hpaStatusConfig.content.columns
  : []
const textSearchFields = hpaStatusConfig.filters
  .filter(filter => filter.type === 'text')
  .flatMap(filter => filter.searchFields ?? [])

describe('HPA Status field bindings', () => {
  it('uses fields present on every demo HPA for columns and text search', () => {
    const fields = [
      ...listColumns.map(column => column.field),
      ...textSearchFields,
    ]

    for (const hpa of getDemoHPAs()) {
      const values = hpa as unknown as Record<string, unknown>
      for (const field of fields) {
        expect(values).toHaveProperty(field)
        expect(values[field]).not.toBeUndefined()
      }
    }
  })

  it('uses reference for the Target column', () => {
    expect(listColumns.find(column => column.header === 'Target')?.field).toBe('reference')
  })
})
