import { ImportDataSchema } from '../../shared/schemas/import'
import {
  MAX_IMPORT_BATCH_SIZE,
  resolveImportBatchSize,
  toPositiveInteger,
} from '../../src/lib/import-batch'

describe('ImportDataSchema', () => {
  it('accepts object payloads, arrays, and versionless wrappers while rejecting empty links', () => {
    expect(
      ImportDataSchema.safeParse({
        version: '1.0',
        links: [{ slug: 'import-0', url: 'https://example.com/0' }],
      }).success,
    ).toBe(true)

    const fromArray = ImportDataSchema.safeParse([
      { slug: 'import-1', url: 'https://example.com/1' },
    ])
    expect(fromArray).toMatchObject({
      success: true,
      data: { version: '1.0' },
    })

    const withoutVersion = ImportDataSchema.safeParse({
      links: [{ slug: 'import-2', url: 'https://example.com/2' }],
    })
    expect(withoutVersion.success).toBe(true)

    expect(ImportDataSchema.safeParse({ version: '1.0', links: [] }).success).toBe(false)
  })
})

describe('import batch sizing', () => {
  it('clamps batch limits and derives safe per-request chunk sizes', () => {
    expect(resolveImportBatchSize(50)).toBe(25)
    expect(resolveImportBatchSize(1)).toBe(1)
    expect(resolveImportBatchSize(MAX_IMPORT_BATCH_SIZE * 2)).toBe(MAX_IMPORT_BATCH_SIZE / 2)
    expect(toPositiveInteger(0, 50)).toBe(50)
    expect(toPositiveInteger(MAX_IMPORT_BATCH_SIZE + 50)).toBe(MAX_IMPORT_BATCH_SIZE)
  })
})
