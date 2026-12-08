import type { PhoneHandout } from '@innboard/contracts';
import { HandoutDocument, HandoutPicture } from '@innboard/ui';

/** The handout the GM put on a screen (ADR-028), at the size read from across the room: the card of the Stage. */
export function ScreenHandout({ handout }: { handout: PhoneHandout }) {
  return handout.contentType === 'IMAGE' ? (
    <HandoutPicture
      size="screen"
      title={handout.title}
      description={handout.description}
      image={handout.image}
    />
  ) : (
    <HandoutDocument
      size="screen"
      title={handout.title}
      description={handout.description}
      document={handout.document}
    />
  );
}
