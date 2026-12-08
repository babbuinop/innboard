import { cn } from '@innboard/ui';

/**
 * A character's face: its portrait when the server sent one, otherwise its initial on a neutral frame. Decoration
 * only, since the name is always written next to it.
 */
export function CharacterInitial({
  name,
  portrait,
  className,
}: {
  name: string;
  portrait?: string | null;
  className?: string;
}) {
  if (portrait) {
    return (
      <img
        src={portrait}
        alt=""
        data-testid="character-portrait"
        className={cn('shrink-0 border border-border bg-secondary object-cover', className)}
      />
    );
  }
  // The first code point, so a name that starts outside the basic plane is not cut in half.
  const [initial = ''] = name.trim();
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex shrink-0 items-center justify-center border border-border bg-secondary font-semibold text-secondary-foreground',
        className,
      )}
    >
      {initial.toLocaleUpperCase()}
    </span>
  );
}
