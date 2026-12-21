import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared'

export function baseOptions(locale: string): BaseLayoutProps {
  const isChinese = locale === 'zh-CN'
  const prefix = isChinese ? '/zh-CN' : ''

  return {
    nav: {
      title: isChinese ? 'Slite 文档' : 'Slite Documentation',
      url: prefix || '/',
    },
    githubUrl: 'https://github.com/miantiao-me/Slite',
    links: [
      {
        text: isChinese ? '快速开始' : 'Quick Start',
        url: `${prefix}/deployment/docker`,
      },
      {
        text: isChinese ? '配置' : 'Configuration',
        url: `${prefix}/configuration`,
      },
      {
        text: 'API',
        url: `${prefix}/api`,
      },
      {
        text: isChinese ? '官网' : 'Website',
        url: 'https://slite.cool',
        external: true,
      },
    ],
  }
}
