/** What a screen shows instead of the map (ADR-028). At most one handout per target. */
export interface ScreenHandout {
  /** `INTERACTIVE_TARGET` (every tablet shares it) or a display device's id. */
  target: string;
  handoutId: string;
}

export interface ScreenHandoutRepository {
  list(): Promise<ScreenHandout[]>;
  /** Shows the handout on the target, replacing whatever it showed. */
  set(screen: ScreenHandout): Promise<void>;
  /** Back to the map. Idempotent. */
  clear(target: string): Promise<void>;
  /** Back to the map on every target that shows this handout. */
  clearHandout(handoutId: string): Promise<void>;
}
