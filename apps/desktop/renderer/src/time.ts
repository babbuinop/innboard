/** `299000` becomes `4:59`; anything at or below zero is `0:00`. It rounds up, so it never says 0:00 with time left. */
export function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}
