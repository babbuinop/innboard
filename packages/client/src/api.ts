import {
  assignRequestSchema,
  backupsResponseSchema,
  orphanBackupsResponseSchema,
  type OrphanBackups,
  type Backup,
  campaignLibraryResponseSchema,
  campaignFolderRequestSchema,
  createCampaignRequestSchema,
  describeCampaignRequestSchema,
  demoStateResponseSchema,
  tryDemoRequestSchema,
  renameCampaignRequestSchema,
  createdResponseSchema,
  packDrawingsResponseSchema,
  type PackDrawing,
  type CampaignLibraryEntry,
  gmMapsResponseSchema,
  deviceSelfResponseSchema,
  errorEnvelopeSchema,
  gmDeviceResponseSchema,
  gmCharactersModuleSchema,
  gmDevicesResponseSchema,
  gmHandoutsResponseSchema,
  noteResponseSchema,
  notesResponseSchema,
  nameProblemsResponseSchema,
  type NameProblemResponse,
  sessionResponseSchema,
  sceneMarksResponseSchema,
  sessionsResponseSchema,
  type SceneMarksResponse,
  type SessionResponse,
  type SetSceneMarkRequest,
  type SessionSummaryResponse,
  type UpdateSessionRequest,
  type CreateNoteRequest,
  type NoteIndexEntryResponse,
  type NoteResponse,
  gmTokensModuleSchema,
  localCodeResponseSchema,
  networkResponseSchema,
  pickerCharactersResponseSchema,
  placedTokensResponseSchema,
  qrResponseSchema,
  sessionStateResponseSchema,
  singleResponse,
  type DeviceSelf,
  type GmCharactersModule,
  type CreateDocumentHandoutRequest,
  type GmDevice,
  type GmHandoutsModule,
  type GmMapsModule,
  type GmTokensModule,
  type LocalCodeResponse,
  type PatchDrawnRequest,
  type PatchHandoutRequest,
  type PickerCharactersModule,
  type QrResponse,
  type SessionState,
  type ViewNameValue,
} from '@innboard/contracts';
import {
  MAX_IMAGE_BYTES,
  type ErrorCode,
  type ErrorDetail,
  type SupportedLocale,
} from '@innboard/domain';
import type { ZodType, z } from 'zod';

/** The single-use code behind Open TV window (ADR-033). */
export type LocalCode = LocalCodeResponse['data'];

/** A picture to upload: a file the person chose, or bytes. */
export type ImageBody = Blob | Uint8Array;

const size = (image: ImageBody) => (image instanceof Uint8Array ? image.length : image.size);

function imageContentType(image: ImageBody): string {
  const declared = image instanceof Uint8Array ? '' : image.type;
  return declared === 'image/png' || declared === 'image/jpeg'
    ? declared
    : 'application/octet-stream';
}

/**
 * A file over the limit is refused here, not sent: the server answers such an upload by closing the
 * connection, which a browser reports as a network failure instead of a reason.
 */
function checkSize(image: ImageBody): void {
  if (size(image) > MAX_IMAGE_BYTES) {
    throw new ApiError(0, 'PAYLOAD_TOO_LARGE', [
      { code: 'TOO_LARGE', params: { maxBytes: MAX_IMAGE_BYTES } },
    ]);
  }
}

/** A failed API call, carrying the stable code and details so the page can translate them. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode | 'NETWORK',
    readonly details: readonly ErrorDetail[] = [],
  ) {
    super(code);
    this.name = 'ApiError';
  }

  /** Where the server says the page should go: `join` or `gm-key`. */
  get reason(): string | undefined {
    return this.details.find((detail) => detail.field === undefined)?.code;
  }
}

export interface ApiOptions {
  /** The view this page declares on every state-changing request (`X-View`). */
  view: ViewNameValue;
  fetchImpl?: typeof fetch;
  /** Prefix for tests or a dev proxy. Defaults to the page's own origin. */
  baseUrl?: string;
  /**
   * The open campaign's id, read from the page's own snapshot on every call (API §6.5): campaign content lives under
   * `/api/v1/campaigns/:campaignId`, and nothing types the id by hand. With none, a content call is refused here as
   * `CAMPAIGN_NOT_OPEN` without reaching the server.
   */
  campaignId?: () => string | null;
}

/**
 * The typed API client. Every response is validated against the shared contracts. It uses only
 * features that exist in a non-secure context on Safari (no `crypto.randomUUID`, no clipboard).
 */
export function createApi({ view, fetchImpl, baseUrl = '', campaignId }: ApiOptions) {
  const doFetch: typeof fetch = fetchImpl ?? ((...args) => fetch(...args));

  async function request<S extends ZodType | null>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    options: {
      body?: unknown;
      image?: ImageBody;
      /** A campaign export being imported. */
      zip?: Blob;
      /** The answer is a file: it is returned unread. */
      download?: boolean;
      schema: S;
    },
  ): Promise<S extends ZodType ? z.output<S> : null> {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (method !== 'GET') headers['x-view'] = view;
    let body: string | Blob | Uint8Array | undefined;
    if (options.image !== undefined) {
      // A picture goes out exactly as it is. The server decides what it is by its bytes, not by this label.
      headers['content-type'] = imageContentType(options.image);
      body = options.image;
    } else if (options.zip !== undefined) {
      headers['content-type'] = 'application/zip';
      body = options.zip;
    } else if (options.body !== undefined) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(options.body);
    }

    let response: Response;
    try {
      response = await doFetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: body as BodyInit | undefined,
        cache: 'no-store',
      });
    } catch {
      throw new ApiError(0, 'NETWORK');
    }

    if (!response.ok) {
      const parsed = errorEnvelopeSchema.safeParse(await response.json().catch(() => null));
      if (parsed.success)
        throw new ApiError(
          response.status,
          parsed.data.error.code,
          parsed.data.error.details ?? [],
        );
      throw new ApiError(response.status, 'INTERNAL_ERROR');
    }
    if (options.download) return response as never;
    if (options.schema === null) return null as never;
    return (options.schema as ZodType).parse(await response.json()) as never;
  }

  const data = <T>(response: { data: T }) => response.data;

  /** The address of a campaign-scoped route, under the campaign the page's snapshot names. */
  function scope(path: string): string {
    const id = campaignId?.() ?? null;
    if (id === null) throw new ApiError(409, 'CAMPAIGN_NOT_OPEN');
    return `/api/v1/campaigns/${encodeURIComponent(id)}${path}`;
  }

  return {
    // ---- every device ----
    join: async (): Promise<DeviceSelf> =>
      data(await request('POST', '/api/v1/join', { schema: deviceSelfResponseSchema })),
    me: async (): Promise<DeviceSelf> =>
      data(await request('GET', '/api/v1/devices/me', { schema: deviceSelfResponseSchema })),
    redeem: async (token: string): Promise<DeviceSelf> =>
      data(
        await request('POST', '/api/v1/join/redeem', {
          body: { token },
          schema: deviceSelfResponseSchema,
        }),
      ),
    genericQr: async (): Promise<QrResponse['data']> =>
      data(await request('GET', '/api/v1/join-qr/generic', { schema: qrResponseSchema })),

    // ---- the GM ----
    devices: async (): Promise<GmDevice[]> =>
      data(await request('GET', '/api/v1/devices', { schema: gmDevicesResponseSchema })),
    assign: async (id: string, deviceClass: string): Promise<GmDevice> => {
      const body = assignRequestSchema.parse({ deviceClass });
      return data(
        await request('POST', `/api/v1/devices/${encodeURIComponent(id)}/assign`, {
          body,
          schema: gmDeviceResponseSchema,
        }),
      );
    },
    /** Names a device, or clears the name with `null` (GM only). */
    labelDevice: async (id: string, label: string | null): Promise<GmDevice> =>
      data(
        await request('PATCH', `/api/v1/devices/${encodeURIComponent(id)}`, {
          body: { label },
          schema: gmDeviceResponseSchema,
        }),
      ),
    revoke: async (id: string): Promise<GmDevice> =>
      data(
        await request('POST', `/api/v1/devices/${encodeURIComponent(id)}/revoke`, {
          schema: gmDeviceResponseSchema,
        }),
      ),
    /** Open TV window (ADR-033): a single-use code for the window the desktop app opens on this computer. */
    localTvCode: async (): Promise<LocalCode> =>
      data(await request('POST', '/api/v1/join/local-code', { schema: localCodeResponseSchema })),
    tabletQr: async (): Promise<QrResponse['data']> =>
      data(await request('POST', '/api/v1/join-qr/tablet', { schema: qrResponseSchema })),
    gmQr: async (): Promise<QrResponse['data']> =>
      data(await request('GET', '/api/v1/join-qr/gm', { schema: qrResponseSchema })),
    startSession: async (): Promise<SessionState> =>
      data(await request('POST', '/api/v1/session/start', { schema: sessionStateResponseSchema })),
    stopSession: async (): Promise<SessionState> =>
      data(await request('POST', '/api/v1/session/stop', { schema: sessionStateResponseSchema })),
    network: async () =>
      data(await request('GET', '/api/v1/system/network', { schema: networkResponseSchema })),

    // ---- the campaign library (the GM, API §8) ----
    campaigns: async (): Promise<CampaignLibraryEntry[]> =>
      data(await request('GET', '/api/v1/campaigns', { schema: campaignLibraryResponseSchema })),
    /** A new campaign folder; returns its id. It is not opened. */
    createCampaign: async (name: string): Promise<string> =>
      data(
        await request('POST', '/api/v1/campaigns', {
          body: createCampaignRequestSchema.parse({ name }),
          schema: createdResponseSchema,
        }),
      ).id,
    /** Opens a library campaign, closing the one open before. */
    openCampaign: async (id: string): Promise<void> => {
      await request('POST', `/api/v1/campaigns/${encodeURIComponent(id)}/open`, { schema: null });
    },
    /** Adds an existing campaign folder (an absolute path) to the library; returns its id. It is not opened. */
    addCampaignFolder: async (path: string): Promise<string> =>
      data(
        await request('POST', '/api/v1/campaigns/add-folder', {
          body: campaignFolderRequestSchema.parse({ path }),
          schema: createdResponseSchema,
        }),
      ).id,
    /** A manual backup of the open campaign (ADR-038). */
    backUpCampaign: async (id: string): Promise<void> => {
      await request('POST', `/api/v1/campaigns/${encodeURIComponent(id)}/backups`, {
        schema: null,
      });
    },
    /** The open campaign as one file, with the name to save it under (ADR-038). */
    exportCampaign: async (id: string): Promise<{ name: string; file: Blob }> => {
      const response = (await request(
        'POST',
        `/api/v1/campaigns/${encodeURIComponent(id)}/export`,
        { download: true, schema: null },
      )) as unknown as Response;
      const named = /filename\*=UTF-8''([^;]+)/.exec(
        response.headers.get('content-disposition') ?? '',
      );
      return {
        name: named ? decodeURIComponent(named[1]!) : 'campaign.zip',
        file: await response.blob(),
      };
    },
    /** Whether this installation has made a demo copy. */
    demoTried: async (): Promise<boolean> =>
      data(await request('GET', '/api/v1/campaigns/demo', { schema: demoStateResponseSchema }))
        .tried,
    /** A fresh copy of the demo campaign in this language, opened; returns its id. */
    tryDemo: async (language: SupportedLocale): Promise<string> =>
      data(
        await request('POST', '/api/v1/campaigns/demo', {
          body: tryDemoRequestSchema.parse({ language }),
          schema: createdResponseSchema,
        }),
      ).id,
    /** A new campaign from an export; returns its id. It is not opened. */
    importCampaign: async (file: Blob): Promise<string> =>
      data(
        await request('POST', '/api/v1/campaigns/import', {
          zip: file,
          schema: createdResponseSchema,
        }),
      ).id,
    /** The open campaign's backups, newest first. */
    backups: async (id: string): Promise<Backup[]> =>
      data(
        await request('GET', `/api/v1/campaigns/${encodeURIComponent(id)}/backups`, {
          schema: backupsResponseSchema,
        }),
      ),
    /** The backups of campaigns no longer in the library. */
    orphanBackups: async (): Promise<OrphanBackups[]> =>
      (
        await request('GET', '/api/v1/campaigns/orphan-backups', {
          schema: orphanBackupsResponseSchema,
        })
      ).data,
    /** Builds a lost or removed campaign again from a backup, in an empty folder. */
    rebuildCampaign: async (id: string, file: string, path: string): Promise<void> => {
      await request(
        'POST',
        `/api/v1/campaigns/${encodeURIComponent(id)}/backups/${encodeURIComponent(file)}/rebuild`,
        { body: { path }, schema: null },
      );
    },
    /** Puts the open campaign back as the backup has it. */
    restoreBackup: async (id: string, file: string): Promise<void> => {
      await request(
        'POST',
        `/api/v1/campaigns/${encodeURIComponent(id)}/backups/${encodeURIComponent(file)}/restore`,
        { schema: null },
      );
    },
    deleteBackup: async (id: string, file: string): Promise<void> => {
      await request(
        'DELETE',
        `/api/v1/campaigns/${encodeURIComponent(id)}/backups/${encodeURIComponent(file)}`,
        { schema: null },
      );
    },
    /** Allows the campaign's pack code to run on this computer; an open campaign is reopened with it. */
    confirmCampaignPack: async (id: string): Promise<void> => {
      await request('POST', `/api/v1/campaigns/${encodeURIComponent(id)}/confirm-pack`, {
        schema: null,
      });
    },
    /** Points an unavailable campaign at the folder it moved to. */
    locateCampaign: async (id: string, path: string): Promise<void> => {
      await request('POST', `/api/v1/campaigns/${encodeURIComponent(id)}/locate`, {
        body: campaignFolderRequestSchema.parse({ path }),
        schema: null,
      });
    },
    /** Removes a campaign from the library. Nothing on disk is deleted. */
    forgetCampaign: async (id: string): Promise<void> => {
      await request('POST', `/api/v1/campaigns/${encodeURIComponent(id)}/forget`, { schema: null });
    },
    /** Puts a closed campaign away (release 0.8). */
    archiveCampaign: async (id: string): Promise<void> => {
      await request('POST', `/api/v1/campaigns/${encodeURIComponent(id)}/archive`, {
        schema: null,
      });
    },
    /** Brings an archived campaign back. */
    unarchiveCampaign: async (id: string): Promise<void> => {
      await request('POST', `/api/v1/campaigns/${encodeURIComponent(id)}/unarchive`, {
        schema: null,
      });
    },
    /** Describes the open campaign; `null` clears it. */
    describeCampaign: async (id: string, description: string | null): Promise<void> => {
      await request('PUT', `/api/v1/campaigns/${encodeURIComponent(id)}/description`, {
        body: describeCampaignRequestSchema.parse({ description }),
        schema: null,
      });
    },
    /** Renames the open campaign. */
    renameCampaign: async (id: string, name: string): Promise<void> => {
      await request('PATCH', `/api/v1/campaigns/${encodeURIComponent(id)}`, {
        body: renameCampaignRequestSchema.parse({ name }),
        schema: null,
      });
    },
    /** No campaign open: back to the library. */
    closeCampaign: async (): Promise<void> => {
      await request('POST', '/api/v1/campaigns/close', { schema: null });
    },

    // ---- maps (the GM) ----
    maps: async (): Promise<GmMapsModule> =>
      data(await request('GET', scope('/maps'), { schema: gmMapsResponseSchema })),
    createDungeon: async (name: string): Promise<string> =>
      data(
        await request('POST', scope('/dungeons'), {
          body: { name },
          schema: createdResponseSchema,
        }),
      ).id,
    renameDungeon: async (id: string, name: string): Promise<void> => {
      await request('PATCH', scope(`/dungeons/${encodeURIComponent(id)}`), {
        body: { name },
        schema: null,
      });
    },
    deleteDungeon: async (id: string): Promise<void> => {
      await request('DELETE', scope(`/dungeons/${encodeURIComponent(id)}`), { schema: null });
    },
    uploadMap: async (input: {
      bytes: ImageBody;
      name: string;
      dungeonId: string;
      caption?: string;
    }): Promise<string> => {
      checkSize(input.bytes);
      const query = new URLSearchParams({ name: input.name, dungeonId: input.dungeonId });
      if (input.caption) query.set('caption', input.caption);
      // `URLSearchParams` writes a space as `+`; the address is built so that every client reads it the same.
      const address = query.toString().replace(/\+/g, '%20');
      return data(
        await request('POST', scope(`/maps?${address}`), {
          image: input.bytes,
          schema: createdResponseSchema,
        }),
      ).id;
    },
    /** The drawings the open campaign's pack provides, and whether a map already uses each (ADR-032). */
    drawings: async (): Promise<PackDrawing[]> =>
      data(await request('GET', scope('/drawings'), { schema: packDrawingsResponseSchema })),
    /** A drawn map from an unused drawing of the pack. */
    createDrawnMap: async (input: {
      drawingRef: string;
      name: string;
      dungeonId: string;
      caption?: string;
    }): Promise<string> =>
      data(
        await request('POST', scope('/maps/drawn'), {
          body: input,
          schema: createdResponseSchema,
        }),
      ).id,
    patchMap: async (id: string, patch: MapPatchBody): Promise<void> => {
      await request('PATCH', scope(`/maps/${encodeURIComponent(id)}`), {
        body: patch,
        schema: null,
      });
    },
    replaceImage: async (id: string, bytes: ImageBody): Promise<void> => {
      checkSize(bytes);
      await request('PUT', scope(`/maps/${encodeURIComponent(id)}/image`), {
        image: bytes,
        schema: null,
      });
    },
    setPlayerImage: async (id: string, bytes: ImageBody): Promise<void> => {
      checkSize(bytes);
      await request('PUT', scope(`/maps/${encodeURIComponent(id)}/player-asset`), {
        image: bytes,
        schema: null,
      });
    },
    removePlayerImage: async (id: string): Promise<void> => {
      await request('DELETE', scope(`/maps/${encodeURIComponent(id)}/player-asset`), {
        schema: null,
      });
    },
    deleteMap: async (id: string): Promise<void> => {
      await request('DELETE', scope(`/maps/${encodeURIComponent(id)}`), { schema: null });
    },
    createArea: async (mapId: string, area: AreaBody): Promise<string> =>
      data(
        await request('POST', scope(`/maps/${encodeURIComponent(mapId)}/areas`), {
          body: area,
          schema: createdResponseSchema,
        }),
      ).id,
    patchArea: async (id: string, patch: Partial<AreaBody>): Promise<void> => {
      await request('PATCH', scope(`/map-areas/${encodeURIComponent(id)}`), {
        body: patch,
        schema: null,
      });
    },
    /** Reveals or hides rooms, switches overlays and display options of a drawn map, by the drawing's ids. */
    patchDrawn: async (id: string, patch: DrawnBody): Promise<void> => {
      await request('PATCH', scope(`/maps/${encodeURIComponent(id)}/drawn`), {
        body: patch,
        schema: null,
      });
    },
    deleteArea: async (id: string): Promise<void> => {
      await request('DELETE', scope(`/map-areas/${encodeURIComponent(id)}`), { schema: null });
    },
    /** What the table shows: a map, or `null` for nothing. */
    showMap: async (mapId: string | null): Promise<void> => {
      await request('PUT', scope('/table/map'), { body: { mapId }, schema: null });
    },

    // ---- characters (the GM) ----
    characters: async (): Promise<GmCharactersModule> =>
      data(
        await request('GET', scope('/characters'), {
          schema: singleResponse(gmCharactersModuleSchema),
        }),
      ),
    createCharacter: async (name: string): Promise<string> =>
      data(
        await request('POST', scope('/characters'), {
          body: { name },
          schema: createdResponseSchema,
        }),
      ).id,
    renameCharacter: async (id: string, name: string): Promise<void> => {
      await request('PATCH', scope(`/characters/${encodeURIComponent(id)}`), {
        body: { name },
        schema: null,
      });
    },
    /** A portrait for a character: a PNG or JPEG the server crops square and scales down. Replaces the one it had. */
    setCharacterPortrait: async (id: string, bytes: ImageBody): Promise<void> => {
      checkSize(bytes);
      await request('PUT', scope(`/characters/${encodeURIComponent(id)}/portrait`), {
        image: bytes,
        schema: null,
      });
    },
    removeCharacterPortrait: async (id: string): Promise<void> => {
      await request('DELETE', scope(`/characters/${encodeURIComponent(id)}/portrait`), {
        schema: null,
      });
    },
    deleteCharacter: async (id: string): Promise<void> => {
      await request('DELETE', scope(`/characters/${encodeURIComponent(id)}`), { schema: null });
    },
    /** A single-use code that makes the phone that scans it this character's player. GM console only. */
    characterQr: async (id: string): Promise<QrResponse['data']> =>
      data(
        await request('POST', scope(`/join-qr/character/${encodeURIComponent(id)}`), {
          schema: qrResponseSchema,
        }),
      ),
    /** The GM frees a character that a phone is still holding. */
    freeDeviceCharacter: async (deviceId: string): Promise<void> => {
      await request('DELETE', scope(`/devices/${encodeURIComponent(deviceId)}/character`), {
        schema: null,
      });
    },

    // ---- tokens (the GM) ----
    tokens: async (): Promise<GmTokensModule> =>
      data(
        await request('GET', scope('/token-definitions'), {
          schema: singleResponse(gmTokensModuleSchema),
        }),
      ),
    createTokenDefinition: async (input: TokenDefinitionBody): Promise<string> =>
      data(
        await request('POST', scope('/token-definitions'), {
          body: input,
          schema: createdResponseSchema,
        }),
      ).id,
    patchTokenDefinition: async (
      id: string,
      patch: Partial<TokenDefinitionBody>,
    ): Promise<void> => {
      await request('PATCH', scope(`/token-definitions/${encodeURIComponent(id)}`), {
        body: patch,
        schema: null,
      });
    },
    deleteTokenDefinition: async (id: string): Promise<void> => {
      await request('DELETE', scope(`/token-definitions/${encodeURIComponent(id)}`), {
        schema: null,
      });
    },
    /** Puts `count` numbered instances of one definition on a map. Returns their ids. */
    placeTokens: async (mapId: string, input: PlaceTokensBody): Promise<string[]> =>
      data(
        await request('POST', scope(`/maps/${encodeURIComponent(mapId)}/tokens`), {
          body: input,
          schema: placedTokensResponseSchema,
        }),
      ).ids,
    patchToken: async (id: string, patch: TokenPatchBody): Promise<void> => {
      await request('PATCH', scope(`/map-tokens/${encodeURIComponent(id)}`), {
        body: patch,
        schema: null,
      });
    },
    deleteToken: async (id: string): Promise<void> => {
      await request('DELETE', scope(`/map-tokens/${encodeURIComponent(id)}`), { schema: null });
    },

    // ---- notes (the GM, ADR-037) ----
    /** The names on disk that break the portable rule (ADR-038). */
    nameProblems: async (): Promise<NameProblemResponse[]> =>
      data(await request('GET', scope('/name-problems'), { schema: nameProblemsResponseSchema })),
    /** The index: every note with its links and backlinks. `q` is the search. */
    notes: async (q?: string): Promise<NoteIndexEntryResponse[]> =>
      data(
        await request('GET', scope(`/notes${q ? `?q=${encodeURIComponent(q)}` : ''}`), {
          schema: notesResponseSchema,
        }),
      ),
    readNote: async (name: string): Promise<NoteResponse> =>
      data(
        await request('GET', scope(`/notes/${encodeURIComponent(name)}`), {
          schema: noteResponseSchema,
        }),
      ),
    createNote: async (input: CreateNoteRequest): Promise<NoteResponse> =>
      data(await request('POST', scope('/notes'), { body: input, schema: noteResponseSchema })),
    saveNote: async (name: string, content: string): Promise<void> => {
      await request('PUT', scope(`/notes/${encodeURIComponent(name)}`), {
        body: { content },
        schema: null,
      });
    },
    renameNote: async (name: string, to: string): Promise<void> => {
      await request('POST', scope(`/notes/${encodeURIComponent(name)}/rename`), {
        body: { to },
        schema: null,
      });
    },
    moveNote: async (name: string, folder: string): Promise<void> => {
      await request('POST', scope(`/notes/${encodeURIComponent(name)}/move`), {
        body: { folder },
        schema: null,
      });
    },
    deleteNote: async (name: string): Promise<void> => {
      await request('DELETE', scope(`/notes/${encodeURIComponent(name)}`), { schema: null });
    },

    // ---- sessions (the GM, release 0.9) ----
    /** Newest first. */
    sessionRecords: async (): Promise<SessionSummaryResponse[]> =>
      data(await request('GET', scope('/sessions'), { schema: sessionsResponseSchema })),
    sessionRecord: async (id: string): Promise<SessionResponse> =>
      data(
        await request('GET', scope(`/sessions/${encodeURIComponent(id)}`), {
          schema: sessionResponseSchema,
        }),
      ),
    /** The title (`null` takes it away) and the notes: whichever is given. */
    updateSessionRecord: async (id: string, change: UpdateSessionRequest): Promise<void> => {
      await request('PUT', scope(`/sessions/${encodeURIComponent(id)}`), {
        body: change,
        schema: null,
      });
    },
    deleteSessionRecord: async (id: string): Promise<void> => {
      await request('DELETE', scope(`/sessions/${encodeURIComponent(id)}`), { schema: null });
    },

    // ---- played scene marks (the GM, release 0.9) ----
    sceneMarks: async (): Promise<SceneMarksResponse> =>
      data(await request('GET', scope('/scene-marks'), { schema: sceneMarksResponseSchema })),
    /** Marks a scene played (a session must be running) or takes its mark away. */
    setSceneMark: async (change: SetSceneMarkRequest): Promise<void> => {
      await request('PUT', scope('/scene-marks'), { body: change, schema: null });
    },

    // ---- handouts (the GM) ----
    handouts: async (): Promise<GmHandoutsModule> =>
      data(await request('GET', scope('/handouts'), { schema: gmHandoutsResponseSchema })),
    /** A new document handout. It starts as a draft. Returns its id. */
    createHandout: async (input: CreateDocumentHandoutRequest): Promise<string> =>
      data(
        await request('POST', scope('/handouts'), { body: input, schema: createdResponseSchema }),
      ).id,
    patchHandout: async (id: string, patch: PatchHandoutRequest): Promise<void> => {
      await request('PATCH', scope(`/handouts/${encodeURIComponent(id)}`), {
        body: patch,
        schema: null,
      });
    },
    /** A new picture handout from a PNG or JPEG (at most 30 MB: larger is refused here, not sent). Returns its id. */
    createPictureHandout: async (input: { title: string; bytes: ImageBody }): Promise<string> => {
      checkSize(input.bytes);
      return data(
        await request('POST', scope(`/handouts/image?title=${encodeURIComponent(input.title)}`), {
          image: input.bytes,
          schema: createdResponseSchema,
        }),
      ).id;
    },
    /** Another picture for a picture handout; the handout itself, its title and its notes stay. */
    replaceHandoutImage: async (id: string, bytes: ImageBody): Promise<void> => {
      checkSize(bytes);
      await request('PUT', scope(`/handouts/${encodeURIComponent(id)}/image`), {
        image: bytes,
        schema: null,
      });
    },
    deleteHandout: async (id: string): Promise<void> => {
      await request('DELETE', scope(`/handouts/${encodeURIComponent(id)}`), { schema: null });
    },
    /** Publish (draft → published), archive (draft or published → archived) or unarchive (archived → draft). */
    setHandoutStatus: async (
      id: string,
      transition: 'publish' | 'archive' | 'unarchive',
    ): Promise<void> => {
      await request('POST', scope(`/handouts/${encodeURIComponent(id)}/${transition}`), {
        schema: null,
      });
    },
    /** Grants a handout to a character (idempotent). It takes effect only while the handout is published. */
    grantHandout: async (id: string, characterId: string): Promise<void> => {
      await request(
        'PUT',
        scope(`/handouts/${encodeURIComponent(id)}/grants/${encodeURIComponent(characterId)}`),
        { schema: null },
      );
    },
    /** Revokes a grant (idempotent). */
    revokeHandout: async (id: string, characterId: string): Promise<void> => {
      await request(
        'DELETE',
        scope(`/handouts/${encodeURIComponent(id)}/grants/${encodeURIComponent(characterId)}`),
        { schema: null },
      );
    },

    /**
     * Puts a published document on a screen in place of the map, or sends the screen back to it with `null`. The
     * target is `interactive` (every tablet) or a display device's id.
     */
    showHandout: async (target: string, handoutId: string | null): Promise<void> => {
      await request('PUT', scope(`/table/screens/${encodeURIComponent(target)}/handout`), {
        body: { handoutId },
        schema: null,
      });
    },

    /** The tablet sends its own screen back to the map (ADR-034): it names neither a screen nor a handout. */
    closeShownHandout: async (): Promise<void> => {
      await request('DELETE', scope('/devices/me/screen/handout'), { schema: null });
    },

    // ---- the phone's character ----
    myCharacters: async (): Promise<PickerCharactersModule> =>
      data(
        await request('GET', scope('/devices/me/characters'), {
          schema: pickerCharactersResponseSchema,
        }),
      ),
    claimCharacter: async (characterId: string): Promise<PickerCharactersModule> =>
      data(
        await request('POST', scope('/devices/me/character'), {
          body: { characterId },
          schema: pickerCharactersResponseSchema,
        }),
      ),
    releaseMyCharacter: async (): Promise<void> => {
      await request('DELETE', scope('/devices/me/character'), { schema: null });
    },
  };
}

export interface TokenDefinitionBody {
  name: string;
  glyph?: string;
  color?: string;
  /** The TV writes the name under every visible instance. */
  nameOnTv?: boolean;
}

export interface PlaceTokensBody {
  definitionId: string;
  column: number;
  row: number;
  hidden?: boolean;
  count?: number;
}

export interface TokenPatchBody {
  column?: number;
  row?: number;
  hidden?: boolean;
}

export interface MapPatchBody {
  name?: string;
  caption?: string;
  dungeonId?: string;
  position?: number;
  grid?: { enabled?: boolean; cellSize?: number; offsetX?: number; offsetY?: number };
}

export type DrawnBody = PatchDrawnRequest;

export interface AreaBody {
  name: string;
  column: number;
  row: number;
  width: number;
  height: number;
  hidden?: boolean;
}

export type Api = ReturnType<typeof createApi>;
