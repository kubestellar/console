import { useTranslation } from 'react-i18next'

/** Shown in place of a card's list when the search or filters hide every item. */
export function NoMatchingItems() {
  const { t } = useTranslation('common')
  return <p className="py-6 text-center text-sm text-muted-foreground">{t('common.noMatchingItems')}</p>
}
