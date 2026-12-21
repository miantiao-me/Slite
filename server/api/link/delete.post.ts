import { defineHandler, defineRouteMeta } from 'nitro'

import { DeleteLinkSchema } from '#shared/schemas/link'

import { assertLinkWritesAllowed, removeLink } from '../../utils/link-processing'
import { parseValidatedBody } from '../../utils/validation'

defineRouteMeta({
  openAPI: {
    description: 'Delete a short link',
    security: [{ bearerAuth: [] }],
    requestBody: {
      required: true,
      content: {
        'application/json': {
          schema: {
            type: 'object',
            required: ['slug'],
            properties: {
              slug: { type: 'string', description: 'The slug of the link to delete' },
              deleteAssets: {
                type: 'boolean',
                default: false,
                description: 'Also delete uploaded images under this slug',
              },
            },
          },
        },
      },
    },
  },
})

export default defineHandler(async (event) => {
  assertLinkWritesAllowed(event, 'delete')
  const { slug, deleteAssets } = await parseValidatedBody(event, DeleteLinkSchema)
  await removeLink(event, slug, { deleteAssets })

  // Preserve 200 with an empty body; an undefined handler return becomes 204 in H3.
  return new Response('', { status: 200 })
})
