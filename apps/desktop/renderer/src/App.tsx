import { useEffect, useState, type ReactNode } from 'react';
import { Play } from 'lucide-react';
import type { Api } from '@innboard/client';
import { translateError } from '@innboard/i18n';
import type { createMapView } from '@innboard/map-engine';
import { useTranslation } from '@innboard/i18n/react';
import { Button } from '@innboard/ui';
import { CampaignLibrary } from './CampaignLibrary.js';
import { CampaignManager } from './CampaignManager.js';
import { CampaignPage } from './CampaignPage.js';
import { Curtain, useCurtain } from './Curtain.js';
import { DevicesPanel } from './DevicesPanel.js';
import { ConsoleFrame, type ConsolePage, type PlanningPage } from './Frame.js';
import { MapsScreen } from './MapsScreen.js';
import { CharactersAndTokensScreen } from './CharactersAndTokensScreen.js';
import { HandoutsScreen } from './HandoutsScreen.js';
import { NotePane } from './NotePane.js';
import type { NoteTarget } from './NotePreview.js';
import { ScriptPane } from './ScriptPane.js';
import { SessionNotesPane } from './SessionNotesPane.js';
import { frontPane, togglePane, type PaneId } from './pane-layout.js';
import { MerlinCorner } from './MerlinCorner.js';
import { GOODBYE, TOUR_STEPS, TourOverlay, type TourWorld } from './Tour.js';
import { NotesScreen } from './NotesScreen.js';
import { SessionScreen } from './SessionScreen.js';
import { SessionsScreen } from './SessionsScreen.js';
import { TablePane, type TableViewChoice } from './TablePane.js';
import { bridgePaneStore, usePaneLayout, type PaneStore } from './usePaneLayout.js';
import { SettingsPage } from './SettingsPage.js';
import { UpdateBanner } from './Updates.js';
import { defaultGmApi, useGm, type GmRealtime } from './useGm.js';
import { useBackendStatus } from './useBackendStatus.js';

/** The pages that show the open campaign's content, so they exist only while one is open (ADR-030). */
const CAMPAIGN_PAGES: ReadonlySet<PlanningPage> = new Set([
  'manager',
  'campaign',
  'maps',
  'charactersTokens',
  'handouts',
  'notes',
  'sessions',
]);

/** The reason Start session gives, in the top bar, while there is no campaign to play. */
const NEEDS_CAMPAIGN_ID = 'session-needs-campaign';

/** Something that went wrong, with the one thing to do about it. */
function Notice({
  message,
  action,
  testId,
}: {
  message: string;
  action?: ReactNode;
  testId?: string;
}) {
  return (
    <div
      role="alert"
      className="mx-6 mt-3 flex items-center justify-between gap-3 rounded-lg border border-destructive bg-card p-3"
      data-testid={testId}
    >
      <p className="text-sm">{message}</p>
      {action}
    </div>
  );
}

export interface AppProps {
  api?: Api;
  realtime?: GmRealtime;
  /** For tests: drawing needs WebGL, which a test browser may not have. */
  createMapView?: typeof createMapView;
  /** Where the pane layout is kept between evenings; the preload bridge's by default, nothing in a plain browser. */
  paneStore?: PaneStore | null;
}

/**
 * The GM console, in its two modes (DESIGN_SYSTEM §8.1). **Planning** is everything that is not live: the campaign
 * library, the open campaign, the studio's pages and the settings, all inside the frame. **Session** is the table
 * that is live.
 */
export function App({ api = defaultGmApi, realtime, createMapView, paneStore }: AppProps) {
  const { t, i18n } = useTranslation([
    'common',
    'devices',
    'errors',
    'maps',
    'tokens',
    'handouts',
    'campaigns',
  ]);
  const { result, retry } = useBackendStatus();
  const gm = useGm({ api, realtime });
  const curtain = useCurtain();
  const panes = usePaneLayout(paneStore === undefined ? bridgePaneStore() : paneStore);
  // Open TV window (ADR-033) is the desktop app's: a console in a plain browser has no window to open.
  const openTvWindow = typeof window === 'undefined' ? undefined : window.innBoard?.openTvWindow;
  const openTv = openTvWindow
    ? () =>
        void gm.act(async () => {
          const { code } = await api.localTvCode();
          await openTvWindow({ code, label: t('devices:tv.label') });
        })
    : undefined;
  const [tableView, setTableView] = useState<TableViewChoice>({ playerView: false, grid: true });
  const [hiddenNewTokens, setHiddenNewTokens] = useState(false);
  /** The map Session mode edits; console-only, so what the table shows changes only with Show on table. */
  const [editingId, setEditingId] = useState<string | null>(null);
  // A map deleted meanwhile stops being the edited one, so the screen and the Table pane agree on the fallback.
  const liveEditingId = gm.maps?.dungeons.some((d) => d.maps.some((m) => m.id === editingId))
    ? editingId
    : null;
  /** The Planning page last chosen. What is shown also depends on whether a campaign is open. */
  const [chosenPage, setChosenPage] = useState<PlanningPage>('manager');
  /** Merlin's tour: the step on screen, in memory only, so a reload ends it (E20-US02). */
  const [tour, setTour] = useState<number | null>(null);
  // No Open TV window step where the console cannot open one; the others still make sense without it.
  const tourSteps = TOUR_STEPS.filter((step) => !step.tvWindow || openTv);
  const tourStep = tour === null ? undefined : tourSteps[tour];
  /** The world when each waiting step was first reached in this tour. */
  const [tourSince, setTourSince] = useState<Record<string, TourWorld>>({});
  /** Skip during a session: the hat back in its corner, saying how to end it. */
  const [goodbye, setGoodbye] = useState(false);
  /** The map or handout a note's link asked for; the page it opens in picks it up. */
  const [openTarget, setOpenTarget] = useState<{
    page: 'maps' | 'handouts' | 'notes';
    name: string;
  } | null>(null);
  /** What the Note pane shows, and the handout the Handouts pane is asked to open (`n` remounts it for a repeat ask). */
  const [paneNote, setPaneNote] = useState<string | null>(null);
  const [paneHandout, setPaneHandout] = useState<{ title: string; n: number } | null>(null);
  /** Brings a pane forward, opening it if it is closed. */
  const showPane = (id: PaneId) =>
    panes.change((now) => (now.open.includes(id) ? frontPane(now, id) : togglePane(now, id)));
  /**
   * A link tapped in the Script or Note pane. A map opens for editing only (0.8's rule: just Show on table changes
   * what the table sees); a dungeon has no editor of its own.
   */
  const openFromPane = (target: NoteTarget) => {
    if (target.type === 'map') {
      const map = gm.maps?.dungeons.flatMap((d) => d.maps).find((m) => m.name === target.name);
      if (map) setEditingId(map.id);
    } else if (target.type === 'handout') {
      setPaneHandout((now) => ({ title: target.name, n: (now?.n ?? 0) + 1 }));
      showPane('handouts');
    } else if (target.type === 'note') {
      setPaneNote(target.name);
      showPane('note');
    }
  };
  /** Whether the GM is on the session, or on the way to one being started; it shows once the session runs. */
  const [viewingSession, setViewingSession] = useState(false);

  // `null`: the snapshot says no campaign is open. Before the first snapshot it is `undefined`, not "none".
  const noCampaign = gm.campaign === null;
  const campaignId = gm.campaign === undefined ? undefined : (gm.campaign?.id ?? null);
  // Opening a campaign, or another one, lands on its page. Adjusted while rendering, so no other page flashes.
  const [seenCampaignId, setSeenCampaignId] = useState(campaignId);
  if (campaignId !== seenCampaignId) {
    setSeenCampaignId(campaignId);
    if (seenCampaignId !== undefined && campaignId) setChosenPage('campaign');
  }

  useEffect(() => {
    document.documentElement.lang = i18n.language;
    document.title = t('app.name');
  }, [i18n.language, t]);

  const ready = result.state === 'ready' ? result.status : null;
  const mode =
    gm.devices?.mode ?? (ready ? (ready.info.lanEnabled ? 'SESSION' : 'PLANNING') : null);
  const sessionLive = mode === 'SESSION';
  // A session plays the open campaign (ADR-030): with none open, there is none to start.
  const canStart = !gm.busy && gm.devices !== null && !noCampaign;

  // A session that ends leaves nothing to come back to: one started later, elsewhere, does not pull the GM in.
  const [wasLive, setWasLive] = useState(sessionLive);
  if (sessionLive !== wasLive) {
    setWasLive(sessionLive);
    if (!sessionLive) setViewingSession(false);
  }

  // A tour step holds its page, even while the demo copy's snapshot opens the copy's own page.
  const tourPage = tourStep?.page === 'session' ? undefined : tourStep?.page;
  const wantedPage = tourPage ?? chosenPage;
  const planningPage = noCampaign && CAMPAIGN_PAGES.has(wantedPage) ? 'library' : wantedPage;
  const page: ConsolePage = sessionLive && viewingSession ? 'session' : planningPage;

  const showPlanningPage = (next: PlanningPage) => {
    setChosenPage(next);
    setOpenTarget(null);
    setViewingSession(false);
  };
  const allMaps = gm.maps?.dungeons.flatMap((d) => d.maps) ?? [];
  /** What the tour's waiting steps read: the snapshot only, never something the tour did. */
  const tourWorld: TourWorld = {
    sessionLive,
    tvOnline: gm.devices?.devices.some((d) => d.deviceClass === 'DISPLAY' && d.online) ?? false,
    hiddenRooms: allMaps.reduce(
      (n, m) =>
        n +
        m.areas.filter((area) => area.hidden).length +
        (m.drawn?.rooms.filter((room) => !room.revealed).length ?? 0),
      0,
    ),
    publishedHandouts: gm.handouts?.handouts.filter((h) => h.status === 'PUBLISHED').length ?? 0,
  };
  const tourWaiting = tourStep?.waitsFor
    ? !tourStep.waitsFor(tourWorld, tourSince[tourStep.id] ?? tourWorld)
    : undefined;

  /**
   * Moves the tour to a step, and to its page or pane: screens only, never an action. Past the last step, or with
   * `null`, the tour ends where it is.
   */
  const moveTour = (index: number | null) => {
    const step = index === null ? undefined : tourSteps[index];
    setTour(step ? index : null);
    if (!step) return;
    if (step.page === 'session') setViewingSession(true);
    else if (step.page) showPlanningPage(step.page);
    if (step.pane) showPane(step.pane);
    if (step.waitsFor)
      setTourSince((since) => (since[step.id] ? since : { ...since, [step.id]: tourWorld }));
    // The maps step, and the reveal step in the session, open a map with hidden rooms when the campaign has one
    // (the demo's Entrance hall).
    const hidden = allMaps.find((m) => m.areas.some((area) => area.hidden));
    if (step.id === 'maps' && hidden) setOpenTarget({ page: 'maps', name: hidden.name });
    if (step.id === 'reveal' && hidden) setEditingId(hidden.id);
  };
  const startTour = () => {
    setTourSince({});
    setGoodbye(false);
    moveTour(0);
  };
  const skipTour = () => {
    setTour(null);
    // Skip leaves the session running; the goodbye says how to end it.
    if (sessionLive) setGoodbye(true);
  };

  // The GM goes to the session as soon as it runs; choosing a Planning page meanwhile calls that off.
  const startSession = () => {
    setViewingSession(true);
    void gm.act(() =>
      api.startSession().catch((failure: unknown) => {
        setViewingSession(false);
        throw failure;
      }),
    );
  };

  const failure = gm.error ? translateError(t, gm.error.code, gm.error.details) : null;

  const notices = (
    <>
      {gm.error && failure && (
        <Notice
          testId="gm-error"
          message={t('devices:error.action', {
            message: [failure.message, ...Object.values(failure.fields)].join(' '),
          })}
          action={
            <Button size="touch" variant="ghost" onClick={gm.dismissError}>
              {t('devices:panel.close')}
            </Button>
          }
        />
      )}
      <UpdateBanner sessionLive={sessionLive} />
      {gm.status === 'denied' && <Notice testId="gm-denied" message={t('status.gmSignedOut')} />}
      {gm.campaign?.backupFailed && (
        <Notice testId="backup-failed" message={t('campaigns:backup.failed')} />
      )}
      {result.state === 'error' && (
        <Notice
          message={t('status.backendUnavailable')}
          action={
            <Button size="touch" onClick={retry}>
              {t('actions.retry')}
            </Button>
          }
        />
      )}
    </>
  );

  const actions = (
    <>
      {noCampaign && !sessionLive && (
        <p
          id={NEEDS_CAMPAIGN_ID}
          className="text-sm text-foreground-secondary"
          data-testid="session-needs-campaign"
        >
          {t('campaigns:session.needsCampaign')}
        </p>
      )}

      {!sessionLive ? (
        <Button
          size="touch"
          data-testid="session-start"
          data-tour="session-start"
          disabled={!canStart}
          aria-describedby={noCampaign ? NEEDS_CAMPAIGN_ID : undefined}
          onClick={startSession}
        >
          <Play className="size-4" aria-hidden="true" />
          {gm.busy ? t('devices:session.working') : t('devices:session.start')}
        </Button>
      ) : (
        page !== 'session' && (
          <Button size="touch" data-testid="session-back" onClick={() => setViewingSession(true)}>
            <Play className="size-4" aria-hidden="true" />
            {t('nav.backToSession')}
          </Button>
        )
      )}
    </>
  );

  return (
    <>
      <ConsoleFrame
        page={page}
        campaignOpen={Boolean(gm.campaign)}
        sessionLive={sessionLive}
        canStart={canStart}
        startReasonId={noCampaign && !sessionLive ? NEEDS_CAMPAIGN_ID : undefined}
        onPage={showPlanningPage}
        onPlanning={() => setViewingSession(false)}
        onSession={sessionLive ? () => setViewingSession(true) : startSession}
        actions={actions}
        notices={notices}
        corner={
          <MerlinCorner
            api={api}
            act={gm.act}
            replayDisabled={gm.busy || sessionLive}
            away={tour !== null || goodbye}
            onReplay={startTour}
          />
        }
      >
        {page === 'session' && (
          <SessionScreen
            devices={gm.devices}
            maps={gm.maps}
            tokens={gm.tokens}
            api={api}
            busy={gm.busy}
            act={gm.act}
            panes={panes}
            view={tableView}
            editingId={liveEditingId}
            hiddenNew={hiddenNewTokens}
            onHiddenNew={setHiddenNewTokens}
            contents={{
              table: (
                <TablePane
                  maps={gm.maps}
                  api={api}
                  busy={gm.busy}
                  act={gm.act}
                  view={tableView}
                  onView={setTableView}
                  editingId={liveEditingId}
                  onEdit={setEditingId}
                />
              ),
              handouts: (
                <HandoutsScreen
                  layout="pane"
                  handouts={gm.handouts}
                  characters={gm.characters}
                  devices={gm.devices}
                  api={api}
                  busy={gm.busy}
                  act={gm.act}
                  error={gm.error}
                  key={paneHandout?.n ?? 0}
                  openTitle={paneHandout?.title}
                />
              ),
              script: <ScriptPane api={api} onOpen={openFromPane} />,
              note: (
                <NotePane api={api} name={paneNote} onOpen={openFromPane} onPick={setPaneNote} />
              ),
              sessionNotes: <SessionNotesPane api={api} />,
              devices: gm.devices && (
                <DevicesPanel
                  devices={gm.devices}
                  api={api}
                  busy={gm.busy}
                  onAssign={(id, deviceClass) => void gm.assign(id, deviceClass)}
                  onLabel={(id, label) => void gm.label(id, label)}
                  onRevoke={(id) => void gm.revoke(id)}
                  onError={() => undefined}
                />
              ),
            }}
            onCover={curtain.cover}
            onEnd={() => void gm.endSession()}
            onOpenTv={openTv}
            createMapView={createMapView}
          />
        )}
        {page === 'library' && (
          <main className="mx-auto flex max-w-3xl flex-col gap-8 p-8">
            <CampaignLibrary
              api={api}
              busy={gm.busy}
              act={gm.act}
              openId={gm.campaign?.id ?? null}
              locked={sessionLive}
              onDemo={startTour}
            />
          </main>
        )}
        {page === 'manager' && !gm.campaign && (
          // No snapshot yet: with none open, this page gives way to the library.
          <main className="mx-auto max-w-3xl p-8">
            <p className="text-foreground-secondary">{t('status.checking')}</p>
          </main>
        )}
        {page === 'manager' && gm.campaign && (
          <CampaignManager
            campaignId={gm.campaign.id}
            api={api}
            sessionLive={sessionLive}
            onOpen={(target) => {
              // A dungeon has no editor of its own: its maps are the Maps page.
              const next =
                target.type === 'handout' ? 'handouts' : target.type === 'note' ? 'notes' : 'maps';
              setOpenTarget({ page: next, name: target.name });
              setChosenPage(next);
            }}
          />
        )}
        {page === 'campaign' &&
          (gm.campaign ? (
            <CampaignPage
              campaign={gm.campaign}
              locked={sessionLive}
              api={api}
              busy={gm.busy}
              act={gm.act}
            />
          ) : (
            // No snapshot yet: with none open, this page gives way to the library.
            <main className="mx-auto max-w-3xl p-8">
              <p className="text-foreground-secondary">{t('status.checking')}</p>
            </main>
          ))}
        {page === 'maps' && (
          <MapsScreen
            maps={gm.maps}
            tokens={gm.tokens}
            api={api}
            busy={gm.busy}
            act={gm.act}
            createMapView={createMapView}
            openName={openTarget?.page === 'maps' ? openTarget.name : undefined}
          />
        )}
        {page === 'charactersTokens' && (
          <CharactersAndTokensScreen
            characters={gm.characters}
            tokens={gm.tokens}
            handouts={gm.handouts}
            sessionOpen={sessionLive}
            error={gm.error}
            api={api}
            busy={gm.busy}
            act={gm.act}
          />
        )}
        {page === 'handouts' && (
          <HandoutsScreen
            handouts={gm.handouts}
            characters={gm.characters}
            devices={gm.devices}
            api={api}
            busy={gm.busy}
            act={gm.act}
            error={gm.error}
            openTitle={openTarget?.page === 'handouts' ? openTarget.name : undefined}
          />
        )}
        {page === 'notes' && (
          <NotesScreen
            campaignId={gm.campaign?.id ?? ''}
            openName={openTarget?.page === 'notes' ? openTarget.name : undefined}
            maps={gm.maps}
            handouts={gm.handouts}
            api={api}
            busy={gm.busy}
            act={gm.act}
            onOpenTarget={(target) => {
              // A dungeon has no editor of its own: its maps are the Maps page.
              setOpenTarget({
                page: target.type === 'handout' ? 'handouts' : 'maps',
                name: target.name,
              });
              setChosenPage(target.type === 'handout' ? 'handouts' : 'maps');
            }}
          />
        )}
        {page === 'sessions' && <SessionsScreen api={api} busy={gm.busy} act={gm.act} />}
        {page === 'settings' && (
          <SettingsPage result={result} mode={mode} api={api} busy={gm.busy} act={gm.act} />
        )}
      </ConsoleFrame>
      {curtain.covered && <Curtain onUncover={curtain.uncover} />}
      {/* Never over the curtain, which covers everything the mirrored screen shows. */}
      {tour !== null && tourStep && !curtain.covered && (
        <TourOverlay
          step={tourStep}
          index={tour}
          count={tourSteps.length}
          waiting={tourWaiting}
          onBack={() => moveTour(tour - 1)}
          onNext={() => moveTour(tour + 1)}
          onSkip={skipTour}
        />
      )}
      {goodbye && !curtain.covered && (
        <TourOverlay
          step={GOODBYE}
          index={0}
          count={1}
          goodbye
          onBack={() => undefined}
          onNext={() => setGoodbye(false)}
          onSkip={() => setGoodbye(false)}
        />
      )}
    </>
  );
}
