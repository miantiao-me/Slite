import { createFileRoute } from '@tanstack/react-router'
import { DocsPageView } from '@/components/DocsPageView'
import { source } from '@/lib/source'

const SITE_URL = 'https://docs.slite.cool'

export const Route = createFileRoute('/')({
  head: () => {
    const page = source.getPage([], 'en')
    const title = page?.data.title ? `${page.data.title} | Slite Documentation` : 'Slite Documentation'
    const description = page?.data.description ?? 'A Simple, Self-Hosted Link Shortener with Analytics.'
    return {
      meta: [
        { title },
        { name: 'description', content: description },
        { property: 'og:title', content: title },
        { property: 'og:description', content: description },
        { property: 'og:url', content: `${SITE_URL}/` },
        { property: 'og:type', content: 'website' },
        { property: 'og:image', content: 'https://slite.cool/banner.png' },
        { name: 'twitter:card', content: 'summary_large_image' },
      ],
      links: [
        { rel: 'canonical', href: `${SITE_URL}/` },
        { rel: 'alternate', hrefLang: 'en-US', href: `${SITE_URL}/` },
        { rel: 'alternate', hrefLang: 'zh-CN', href: `${SITE_URL}/zh-CN` },
        { rel: 'alternate', hrefLang: 'x-default', href: `${SITE_URL}/` },
      ],
    }
  },
  component: () => <DocsPageView locale="en" slugs={[]} />,
})
