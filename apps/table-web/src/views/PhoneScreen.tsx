import { useState, type ReactNode } from 'react';
import type { PhoneHandout } from '@innboard/contracts';
import { useTranslation } from '@innboard/i18n/react';
import { Badge, cn, Tabs, TabsContent, TabsList, TabsTrigger } from '@innboard/ui';
import type { HandoutAnnouncement } from '../handout-inbox.js';
import { HandoutBanner } from './HandoutBanner.js';
import { HandoutReader } from './HandoutReader.js';
import { PhoneCharacterMenu } from './PhoneCharacterMenu.js';
import { PhoneCharacterTab, type PhoneCharacterTabProps } from './PhoneCharacterTab.js';

export interface PhoneScreenProps extends PhoneCharacterTabProps {
  announcement: HandoutAnnouncement | null;
  onLater(): void;
  reading: PhoneHandout | null;
  onCloseReading(): void;
  onChangeCharacter(): void;
  /** What the Map tab shows: the map, or why there is none. */
  map: ReactNode;
  /** The bar that says the connection is down, if it is. */
  connection: ReactNode;
  notice: ReactNode;
}

type Tab = 'character' | 'map';

/**
 * The phone of a player who holds a character (DESIGN_SYSTEM §9.6.1): a header saying who, a segmented control
 * under it, and the Character tab (first, and selected when the phone opens) or the Map tab. A banner between
 * the two announces a new handout, on either tab. Give it the character's id as its `key`, so another
 * character starts on the Character tab.
 */
export function PhoneScreen({
  name,
  portrait,
  handouts,
  unread,
  onRead,
  announcement,
  onLater,
  reading,
  onCloseReading,
  onChangeCharacter,
  map,
  connection,
  notice,
}: PhoneScreenProps) {
  const { t } = useTranslation('table');
  const [tab, setTab] = useState<Tab>('character');

  return (
    <main data-testid="view-player" className="h-dvh w-full overflow-hidden">
      <Tabs
        value={tab}
        onValueChange={(next) => setTab(next as Tab)}
        className="flex h-full flex-col"
      >
        <header className="flex shrink-0 flex-col gap-2 border-b border-border bg-card px-3 py-2">
          <div className="flex items-center gap-2">
            <PhoneCharacterMenu
              name={name}
              portrait={portrait}
              onChangeCharacter={onChangeCharacter}
            />
          </div>
          <TabsList aria-label={t('phone.tabs.label')}>
            <TabsTrigger
              value="character"
              aria-label={
                unread.size > 0
                  ? t('phone.tabs.characterUnread', { count: unread.size })
                  : undefined
              }
            >
              {t('phone.tabs.character')}
              {unread.size > 0 && <Badge data-testid="unread-count" className="min-w-6 justify-center text-sm">{unread.size}</Badge>}
            </TabsTrigger>
            <TabsTrigger value="map">{t('phone.tabs.map')}</TabsTrigger>
          </TabsList>
        </header>
        <HandoutBanner announcement={announcement} onRead={onRead} onLater={onLater} />

        <div className="relative min-h-0 flex-1">
          <TabsContent value="character" className="absolute inset-0 overflow-y-auto">
            <PhoneCharacterTab
              name={name}
              portrait={portrait}
              handouts={handouts}
              unread={unread}
              onRead={onRead}
            />
          </TabsContent>
          {/* The map stays mounted behind the Character tab: the view keeps its zoom, and is not rebuilt. */}
          <TabsContent
            value="map"
            forceMount
            className={cn('absolute inset-0', tab !== 'map' && 'invisible')}
          >
            {map}
          </TabsContent>
          {notice}
        </div>
      </Tabs>

      <HandoutReader handout={reading} onClose={onCloseReading} />
      {connection}
    </main>
  );
}
