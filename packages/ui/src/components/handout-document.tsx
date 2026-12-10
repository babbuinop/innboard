import { cn } from '../lib/utils.js';

export interface HandoutDocumentProps {
  /** The handout's public title: the name the table finds it by. */
  title: string;
  /** The public caption or transcription, shown under the document. Empty for none. */
  description?: string;
  document: {
    heading: string;
    subtitle: string;
    sections: ReadonlyArray<{ label: string; text: string }>;
    quote: string;
  };
  /** `reading` (the default) is for a hand-held phone; `screen` is larger, to be read from across the room. */
  size?: 'reading' | 'screen';
  className?: string;
}

/** The type scale of each size, as semantic utilities only. The studio's in-place editor types at the same scale. */
export const HANDOUT_SCALE = {
  reading: {
    gap: 'gap-4',
    title: 'text-sm',
    caption: 'text-sm',
    heading: 'text-3xl',
    subtitle: 'text-lg',
    label: 'text-sm',
    text: 'text-base',
    quote: 'text-lg',
    quoteBar: 'border-border',
  },
  screen: {
    gap: 'gap-8',
    title: 'text-2xl',
    caption: 'text-2xl',
    heading: 'text-6xl',
    subtitle: 'text-3xl',
    label: 'text-2xl',
    text: 'text-3xl',
    quote: 'text-4xl',
    // Brass, so the quote's bar is seen from across the room.
    quoteBar: 'border-input',
  },
} as const;

/*
 * A document handout, read by the table: on a phone, and full screen on the tablet and the TVs. Every
 * string is a React text child, never markup, so a pasted letter appears exactly as written. Semantic tokens
 * only: no parchment styling (ADR-028).
 */
export function HandoutDocument({
  title,
  description,
  document,
  size = 'reading',
  className,
}: HandoutDocumentProps) {
  const scale = HANDOUT_SCALE[size];
  return (
    <article
      data-testid="handout-document"
      data-size={size}
      className={cn('flex flex-col', scale.gap, className)}
    >
      <header className="flex flex-col gap-1">
        <p className={cn('text-foreground-secondary', scale.title)}>{title}</p>
        <h2 className={cn('font-semibold leading-tight', scale.heading)}>{document.heading}</h2>
        {document.subtitle && (
          <p className={cn('text-foreground-secondary', scale.subtitle)}>{document.subtitle}</p>
        )}
      </header>
      {document.sections.map((section, index) => (
        <section key={index} className="flex flex-col gap-1">
          <h3
            className={cn(
              'font-semibold uppercase tracking-wide text-foreground-secondary',
              scale.label,
            )}
          >
            {section.label}
          </h3>
          <p className={cn('whitespace-pre-wrap', scale.text)}>{section.text}</p>
        </section>
      ))}
      {document.quote && (
        <blockquote
          className={cn('whitespace-pre-wrap border-l-4 pl-4 italic', scale.quoteBar, scale.quote)}
        >
          {document.quote}
        </blockquote>
      )}
      {description && (
        <p className={cn('whitespace-pre-wrap text-foreground-secondary', scale.caption)}>
          {description}
        </p>
      )}
    </article>
  );
}
