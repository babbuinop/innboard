import { z } from 'zod';
import { DEVICE_CLASSES, DEVICE_LABEL_MAX, DEVICE_STATUSES } from '@innboard/domain';
import { singleResponse } from './http.js';

/** The views a page can declare (API §6.4). Sent as `X-View` and as the realtime handshake `view`. */
export const VIEW_NAMES = ['gm', 'interactive', 'display', 'player', 'join'] as const;
export const viewNameSchema = z.enum(VIEW_NAMES);
export type ViewNameValue = z.infer<typeof viewNameSchema>;

export const deviceClassSchema = z.enum(DEVICE_CLASSES);
export const deviceStatusSchema = z.enum(DEVICE_STATUSES);

/** What the join page and the device-status endpoint tell a device about itself (API §17.1, §17.2). */
export const deviceSelfSchema = z.object({
  shortId: z.string(),
  status: deviceStatusSchema,
  deviceClass: deviceClassSchema.nullable(),
  /** The view this device should open: `join` while waiting, otherwise its class. */
  view: viewNameSchema,
});
export const deviceSelfResponseSchema = singleResponse(deviceSelfSchema);
export type DeviceSelf = z.infer<typeof deviceSelfSchema>;

/** A round trip above this many milliseconds is "clearly slow": the Devices panel says so in words (0.8, ticket 02). */
export const SLOW_ROUND_TRIP_MS = 300;

/** A device as the GM sees it (API §17.3). Never includes a cookie or its hash. */
export const gmDeviceSchema = z.object({
  id: z.string(),
  shortId: z.string(),
  name: z.string(),
  deviceClass: deviceClassSchema.nullable(),
  status: deviceStatusSchema,
  online: z.boolean(),
  /** The realtime heartbeat's round trip in ms; null when offline or not measured yet. Only the GM receives it. */
  roundTripMs: z.number().nullable(),
  /** The character this phone holds; only the GM sees it. */
  characterId: z.string().nullable(),
  /** The GM's own name for the device; only the GM ever receives it. */
  label: z.string().nullable(),
  lastSeenAt: z.string().nullable(),
});
export type GmDevice = z.infer<typeof gmDeviceSchema>;
export const gmDevicesResponseSchema = singleResponse(z.array(gmDeviceSchema));
export const gmDeviceResponseSchema = singleResponse(gmDeviceSchema);

export const assignRequestSchema = z.object({ deviceClass: z.string().min(1).max(20) });
/** `PATCH /api/v1/devices/:id` (API §17.4a): a label of 1–40 characters, or `null` to clear it. */
export const deviceLabelRequestSchema = z
  .object({
    label: z
      .string()
      .trim()
      .refine((label) => label.length > 0 && [...label].length <= DEVICE_LABEL_MAX)
      .nullable(),
  })
  .strict();
export const redeemRequestSchema = z.object({ token: z.string().min(1).max(200) });
/** `POST /api/v1/join/local` (API §17.9): the code Open TV window handed to its window, and the label to show. */
export const localRedeemRequestSchema = z.object({
  code: z.string().min(1).max(200),
  label: deviceLabelRequestSchema.shape.label.optional(),
});
/** `POST /api/v1/join/local-code` (API §17.9). */
export const localCodeResponseSchema = singleResponse(
  z.object({ code: z.string(), expiresAt: z.string() }),
);
export type LocalCodeResponse = z.infer<typeof localCodeResponseSchema>;
export const gmSessionRequestSchema = z.object({ key: z.string().min(1).max(200) });

export const qrSchema = z.object({ size: z.number().int().positive(), path: z.string() });
export type QrData = z.infer<typeof qrSchema>;

/** A QR code and the URL it encodes (API §17.7). */
export const qrResponseSchema = singleResponse(
  z.object({ url: z.string(), qr: qrSchema, expiresAt: z.string().optional() }),
);
export type QrResponse = z.infer<typeof qrResponseSchema>;

export const lanAddressSchema = z.object({
  address: z.string(),
  port: z.number().int(),
  url: z.string(),
});
export const sessionStateSchema = z.object({
  mode: z.enum(['PLANNING', 'SESSION']),
  addresses: z.array(lanAddressSchema),
});
export const sessionStateResponseSchema = singleResponse(sessionStateSchema);
export type SessionState = z.infer<typeof sessionStateSchema>;

/**
 * The `devices` module of a snapshot, per viewer (API §22.6). The GM receives the first shape, an
 * assigned device the second, a waiting device the third and nothing else.
 */
export const gmDevicesModuleSchema = z.object({
  mode: z.enum(['PLANNING', 'SESSION']),
  lan: z.array(lanAddressSchema),
  tabletTokenExpiresAt: z.string().nullable(),
  devices: z.array(gmDeviceSchema),
});
export type GmDevicesModule = z.infer<typeof gmDevicesModuleSchema>;
export const deviceDevicesModuleSchema = z.object({ deviceClass: deviceClassSchema }).strict();
export const waitingDevicesModuleSchema = z.object({ shortId: z.string() }).strict();

/** `GET /api/v1/system/network` (API §7.3). */
export const networkResponseSchema = singleResponse(
  z.object({
    addresses: z.array(
      z.object({ address: z.string(), port: z.number().int(), protocol: z.literal('http') }),
    ),
    lanEnabled: z.boolean(),
  }),
);

/** The realtime messages (API §22.6, §23.1). */
export const snapshotMessageSchema = z.object({
  revision: z.number().int().nonnegative(),
  view: viewNameSchema,
  modules: z.record(z.string(), z.unknown()),
});
export type SnapshotMessage = z.infer<typeof snapshotMessageSchema>;

export const REALTIME_EVENTS = {
  snapshot: 'state.snapshot',
  assigned: 'device.assigned',
  disconnected: 'device.disconnected',
  /** Said to the TVs when a session begins, and when the GM ends it (API §23.2). Neither carries anything. */
  sessionStarted: 'session.started',
  sessionCompleted: 'session.completed',
} as const;

/** Why a connection or request was denied: where the page should go (API §6.4). */
export const DENIED_REASONS = ['join', 'gm-key'] as const;
export type DeniedReason = (typeof DENIED_REASONS)[number];

/** The view a device of a class should open. */
export function viewForClass(
  deviceClass: (typeof DEVICE_CLASSES)[number],
): Exclude<ViewNameValue, 'gm' | 'join'> {
  return { INTERACTIVE: 'interactive', DISPLAY: 'display', PLAYER: 'player' }[
    deviceClass
  ] as Exclude<ViewNameValue, 'gm' | 'join'>;
}
