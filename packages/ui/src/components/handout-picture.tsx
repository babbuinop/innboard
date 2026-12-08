import { useState } from 'react';
import { cn } from '../lib/utils.js';
import { Button } from './button.js';

export interface HandoutPictureProps {
  /** The handout's public title: the picture's text alternative. */
  title: string;
  /** The public caption or transcription, shown under the picture. Empty for none. */
  description?: string;
  /** Where to ask for the picture (the gated route, with its fingerprint) and its pixel size. */
  image: { url: string; width: number; height: number };
  /** `reading` (the default) is for a hand-held phone; `screen` fills a TV or the tablet. */
  size?: 'reading' | 'screen';
  /** Gives the picture zoom controls, with these labels. Without it the picture only fits the screen. */
  zoom?: { zoomIn: string; zoomOut: string; reset: string };
  className?: string;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

/*
 * A picture handout, seen by the table. It fits its box until the player zooms in; zoomed, the picture is wider
 * than the screen and its box scrolls, so every part can be reached by touch. Zoom has buttons (44 px, nothing
 * hover-only), so zoom never depends on a gesture. Semantic tokens only (ADR-028).
 */
export function HandoutPicture({
  title,
  description,
  image,
  size = 'reading',
  zoom,
  className,
}: HandoutPictureProps) {
  const [level, setLevel] = useState(MIN_ZOOM);
  const fills = size === 'screen';
  const zoomed = zoom !== undefined && level > MIN_ZOOM;

  return (
    <figure
      data-testid="handout-picture"
      data-size={size}
      className={cn('flex min-h-0 flex-col gap-3', fills && 'h-full w-full', className)}
    >
      <div
        className={cn(
          'flex min-h-0 flex-1 justify-center',
          zoomed ? 'items-start overflow-auto' : 'items-center overflow-hidden',
        )}
      >
        <img
          src={image.url}
          alt={title}
          width={image.width}
          height={image.height}
          data-zoom={level}
          style={zoomed ? { width: `${level * 100}%`, maxWidth: 'none' } : undefined}
          className={cn(
            'h-auto',
            fills ? 'max-h-full w-full object-contain' : 'max-w-full',
            zoomed && 'max-h-none shrink-0',
          )}
        />
      </div>
      {zoom && (
        <div className="flex gap-2">
          <Button
            size="touch"
            variant="secondary"
            className="min-h-11 flex-1"
            disabled={level <= MIN_ZOOM}
            onClick={() => setLevel((current) => Math.max(MIN_ZOOM, current - 1))}
          >
            {zoom.zoomOut}
          </Button>
          <Button
            size="touch"
            variant="secondary"
            className="min-h-11 flex-1"
            disabled={level >= MAX_ZOOM}
            onClick={() => setLevel((current) => Math.min(MAX_ZOOM, current + 1))}
          >
            {zoom.zoomIn}
          </Button>
          <Button
            size="touch"
            variant="outline"
            className="min-h-11 flex-1"
            disabled={level === MIN_ZOOM}
            onClick={() => setLevel(MIN_ZOOM)}
          >
            {zoom.reset}
          </Button>
        </div>
      )}
      {description && (
        <figcaption
          className={cn(
            'whitespace-pre-wrap text-foreground-secondary',
            fills ? 'text-xl' : 'text-sm',
          )}
        >
          {description}
        </figcaption>
      )}
    </figure>
  );
}
