/**
 * Dev builds only: `?variant=B&theme=light` picks a token set (`[data-variant]`) and a theme (`[data-theme]`),
 * so one address is one screenshot (docs/guides/design-workflow.md). Callers guard it with `import.meta.env.DEV`.
 */
export function applyLookParams(search: string, root: HTMLElement): void {
  const params = new URLSearchParams(search);
  for (const key of ['variant', 'theme'] as const) {
    const value = params.get(key);
    if (value) root.dataset[key] = value;
  }
}
