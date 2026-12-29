import { ImportDataSchema } from '../../shared/schemas/import'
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
