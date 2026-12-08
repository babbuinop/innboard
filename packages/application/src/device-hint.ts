/**
 * A short human label from a User-Agent ("iPad · Safari"). It only helps the GM recognise a row of
 * the waiting list: it is NOT an identity (a User-Agent is forged trivially and two iPads read the
 * same), which is why every device also shows a short ID.
 */
const DEVICES: Array<[RegExp, string]> = [
  [/Apple ?TV|SmartTV|SMART-TV|Tizen|Web0S|WebOS|NetCast|BRAVIA|CrKey|Android TV|AFT[A-Z]/i, 'TV'],
  [/iPhone/, 'iPhone'],
  [/iPad/, 'iPad'],
  [/Android/, 'Android'],
  [/Macintosh|Mac OS X/, 'Mac'],
  [/Windows/, 'Windows'],
  [/CrOS/, 'Chromebook'],
  [/Linux|X11/, 'Linux'],
];
const BROWSERS: Array<[RegExp, string]> = [
  [/Edg\//, 'Edge'],
  [/Firefox|FxiOS/, 'Firefox'],
  [/Chrome|CriOS/, 'Chrome'],
  [/Safari/, 'Safari'],
];

export function deviceHint(userAgent: unknown): string {
  const text = typeof userAgent === 'string' ? userAgent.slice(0, 300) : '';
  const device = DEVICES.find(([pattern]) => pattern.test(text))?.[1];
  const browser = BROWSERS.find(([pattern]) => pattern.test(text))?.[1];
  return [device, browser].filter(Boolean).join(' · ') || '?';
}
