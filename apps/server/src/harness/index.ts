/*
 * The test harness a campaign pack outside this repository uses to prove its evening on InnBoard (release 0.7,
 * ADR-032). It is built with the server (`pnpm --filter @innboard/server build`) to `apps/server/dist/harness.js`,
 * a plain ES module a pack can import by path. It carries no campaign content: the pack brings its own.
 *
 *   startCampaignHarness({ folder })   a real server on a throwaway copy of a campaign folder, a session running
 *   harness.evening                    the devices: tablet(), tv(), phone(label, character), everyDevice(), expectNoSecrets()
 *   harness.gm                         the GM's HTTP client (paths are scoped to the open campaign)
 *   loadPack(folder)                   the drawing toolkit and the pack loader, for the golden-hash parity test
 */
export {
  startCampaignHarness,
  type CampaignHarness,
  type StartCampaignHarnessOptions,
} from './campaign.js';
export {
  Evening,
  type Device,
  type DeviceClass,
  type TableMap,
  type TableToken,
  type TokenMoveAck,
} from './evening.js';
export { englishDrawingTexts, loadPack, PackError } from '@innboard/drawing';
export type {
  DisplayOptions,
  DrawingTexts,
  DrawnMapState,
  LoadedPack,
  RenderedDrawing,
  Viewer,
} from '@innboard/drawing';
export { expectNoSecret } from '@innboard/test-utils';
