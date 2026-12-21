import { createFileRoute } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { DashboardHeaderActions } from '@/components/dashboard/DashboardHeaderActions'
import { LinkEditorModal } from '@/components/dashboard/links/editor/LinkEditorModal'
import { LinksFilters } from '@/components/dashboard/links/LinksFilters'
import { LinksList } from '@/components/dashboard/links/LinksList'
import { LinksSearchDialog } from '@/components/dashboard/links/SearchDialog'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { useDashboardLinksRouteState } from '@/hooks/use-dashboard-route-state'
import { useLinksStore } from '@/stores/useLinksStore'
import type { DashboardLinkStatus } from '@/types/dashboard-links'

export const Route = createFileRoute('/dashboard/links')({
  ssr: false,
  component: LinksPage,
})

function LinksPage() {
  const { t } = useTranslation()
  const status = useLinksStore((state) => state.status)
  const setStatus = useLinksStore((state) => state.setStatus)

  useDashboardLinksRouteState()

  return (
    <Tabs
      value={status}
      onValueChange={(nextStatus) => {
        if (nextStatus === 'active' || nextStatus === 'expired')
          setStatus(nextStatus as DashboardLinkStatus)
      }}
    >
      <div className="space-y-6">
        <h1 className="sr-only">{t('links.group_title')}</h1>
        <DashboardHeaderActions>
          <LinksSearchDialog />
          <LinkEditorModal />
        </DashboardHeaderActions>

        <LinksFilters />
        <TabsContent value="active">
          <LinksList />
        </TabsContent>
        <TabsContent value="expired">
          <LinksList />
        </TabsContent>
      </div>
    </Tabs>
  )
}
