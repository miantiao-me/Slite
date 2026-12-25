import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared'

import { GITHUB_REPO_URL } from '@/lib/seo'

import { SliteLogo } from '../../../src/components/SliteLogo'

export function baseOptions(locale: string): BaseLayoutProps {
  const isChinese = locale === 'zh-CN'
  const prefix = isChinese ? '/zh-CN' : ''

  return {
    nav: {
      title: (
        <span className="inline-flex items-center gap-2 font-semibold tracking-tight">
          <SliteLogo size={22} />
          <span>{isChinese ? 'Slite 文档' : 'Slite Docs'}</span>
        </span>
      ),
      url: prefix || '/',
    },
    githubUrl: GITHUB_REPO_URL,
    links: [
      {
        text: isChinese ? '官网' : 'Website',
        url: 'https://slite.cool',
        external: true,
      },
      {
        text: isChinese ? '在线演示' : 'Demo',
        url: 'https://slite.cool/dashboard',
        external: true,
      },
      {
        text: isChinese ? 'API 参考' : 'API Reference',
        url: 'https://slite.cool/_docs/scalar',
        external: true,
      },
    ],
  }
}
