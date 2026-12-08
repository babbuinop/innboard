import type { GmHandout, HandoutSection } from '@innboard/contracts';

/** What an editor holds while the GM types. Every field is sent as typed; the server trims and checks it. */
export interface Draft {
  title: string;
  description: string;
  gmNotes: string;
  heading: string;
  subtitle: string;
  sections: HandoutSection[];
  quote: string;
}

export const EMPTY: Draft = {
  title: '',
  description: '',
  gmNotes: '',
  heading: '',
  subtitle: '',
  sections: [],
  quote: '',
};

export function draftOf(handout: GmHandout): Draft {
  const document = handout.document ?? { heading: '', subtitle: '', sections: [], quote: '' };
  return {
    title: handout.title,
    description: handout.description,
    gmNotes: handout.gmNotes,
    heading: document.heading,
    subtitle: document.subtitle,
    sections: document.sections.map((section) => ({ ...section })),
    quote: document.quote,
  };
}

/** What Save sends. A picture has no document: the server refuses one. */
export const bodyOf = (draft: Draft, picture: boolean) => ({
  title: draft.title,
  description: draft.description,
  gmNotes: draft.gmNotes,
  ...(picture ? {} : { document: documentOf(draft) }),
});

const documentOf = (draft: Draft) => ({
  heading: draft.heading,
  subtitle: draft.subtitle,
  sections: draft.sections,
  quote: draft.quote,
});

const trimmed = (draft: Draft) =>
  JSON.stringify(draft, (_key, value: unknown) =>
    typeof value === 'string' ? value.trim() : value,
  );

/** Whether saving would change anything: the server drops white space at the ends of every text. */
export const differs = (draft: Draft, saved: Draft) => trimmed(draft) !== trimmed(saved);
