import { useCallback, useEffect, useState } from 'react';
import { ApiError, connect, createApi, type Api, type ConnectionStatus } from '@innboard/client';
import {
  gmCampaignModuleSchema,
  gmCharactersModuleSchema,
  gmDevicesModuleSchema,
  gmHandoutsModuleSchema,
  gmMapsModuleSchema,
  gmTokensModuleSchema,
  type GmCampaignModule,
  type GmCharactersModule,
  type GmDevicesModule,
  type GmHandoutsModule,
  type GmMapsModule,
  type GmTokensModule,
} from '@innboard/contracts';

export interface GmRealtime {
  connect: typeof connect;
}

export interface UseGm {
  status: ConnectionStatus;
  /**
   * The open campaign (ADR-030): its id and name, `null` when none is open, `undefined` until a snapshot has said.
   */
  campaign: GmCampaignModule | undefined;
  /** The `devices` slice of the GM's snapshot, once one has arrived. */
  devices: GmDevicesModule | null;
  /** The `maps` slice: every dungeon, map and area, and which map is on the table. */
  maps: GmMapsModule | null;
  /** The `tokens` slice: every token definition and every placement, hidden ones included. */
  tokens: GmTokensModule | null;
  /** The `characters` slice: every character and which phone holds it. */
  characters: GmCharactersModule | null;
  /** The `handouts` slice: the whole library, GM notes included. */
  handouts: GmHandoutsModule | null;
  busy: boolean;
  error: ApiError | null;
  assign(id: string, deviceClass: string): Promise<void>;
  label(id: string, label: string | null): Promise<void>;
  revoke(id: string): Promise<void>;
  endSession(): Promise<void>;
  /** Runs any GM action with the same busy and error handling as the ones above. */
  act(action: () => Promise<unknown>): Promise<void>;
  dismissError(): void;
}

/**
 * The open campaign's id as the last snapshot said it. The console's own API client addresses campaign content with
 * it (API §6.5); nothing types it by hand, and a page whose snapshot is stale is refused by the server.
 */
let openCampaignId: string | null = null;

export const defaultGmApi = createApi({ view: 'gm', campaignId: () => openCampaignId });

/**
 * A module-map constant on purpose: the effect below depends on it, so a default created inside the
 * hook would be a new object on every render and the connection would be torn down and reopened forever.
 */
const defaultRealtime: GmRealtime = { connect };

/** The GM console's live state: the filtered snapshot over the realtime channel, and the GM's actions over the API. */
export function useGm(deps: { api?: Api; realtime?: GmRealtime } = {}): UseGm {
  const { api = defaultGmApi, realtime = defaultRealtime } = deps;
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [campaign, setCampaign] = useState<GmCampaignModule | undefined>(undefined);
  const [devices, setDevices] = useState<GmDevicesModule | null>(null);
  const [maps, setMaps] = useState<GmMapsModule | null>(null);
  const [tokens, setTokens] = useState<GmTokensModule | null>(null);
  const [characters, setCharacters] = useState<GmCharactersModule | null>(null);
  const [handouts, setHandouts] = useState<GmHandoutsModule | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  useEffect(() => {
    const connection = realtime.connect({
      view: 'gm',
      onSnapshot: (snapshot) => {
        if ('campaign' in snapshot.modules) {
          const parsedCampaign = gmCampaignModuleSchema.safeParse(snapshot.modules.campaign);
          if (parsedCampaign.success) {
            openCampaignId = parsedCampaign.data?.id ?? null;
            setCampaign(parsedCampaign.data);
          }
        }
        const parsed = gmDevicesModuleSchema.safeParse(snapshot.modules.devices);
        if (parsed.success) setDevices(parsed.data);
        const parsedMaps = gmMapsModuleSchema.safeParse(snapshot.modules.maps);
        if (parsedMaps.success) setMaps(parsedMaps.data);
        const parsedTokens = gmTokensModuleSchema.safeParse(snapshot.modules.tokens);
        if (parsedTokens.success) setTokens(parsedTokens.data);
        const parsedCharacters = gmCharactersModuleSchema.safeParse(snapshot.modules.characters);
        if (parsedCharacters.success) setCharacters(parsedCharacters.data);
        const parsedHandouts = gmHandoutsModuleSchema.safeParse(snapshot.modules.handouts);
        if (parsedHandouts.success) setHandouts(parsedHandouts.data);
      },
      onStatus: setStatus,
      onAssigned: () => undefined,
      onDisconnected: () => undefined,
      onDenied: () => setStatus('denied'),
    });
    return () => connection.close();
  }, [realtime]);

  const run = useCallback(async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (failure) {
      setError(failure instanceof ApiError ? failure : new ApiError(0, 'INTERNAL_ERROR'));
    } finally {
      setBusy(false);
    }
  }, []);

  return {
    status,
    campaign,
    devices,
    maps,
    tokens,
    characters,
    handouts,
    busy,
    error,
    assign: (id, deviceClass) => run(() => api.assign(id, deviceClass)),
    label: (id, label) => run(() => api.labelDevice(id, label)),
    revoke: (id) => run(() => api.revoke(id)),
    endSession: () => run(() => api.stopSession()),
    act: run,
    dismissError: () => setError(null),
  };
}
