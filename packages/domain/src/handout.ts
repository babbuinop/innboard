import type { BaseEntity } from './entities.js';
import type { HandoutContentType, HandoutStatus } from './enums.js';
import { DomainError, type ErrorDetail } from './errors.js';
import type { HandoutId } from './ids.js';

/** The limits of a handout (ADR-028). The document's are the card limits. */
export const HANDOUT_LIMITS = {
  title: 80,
  description: 1000,
  gmNotes: 1000,
  heading: 80,
  subtitle: 160,
  sections: 8,
  sectionLabel: 30,
  sectionText: 600,
  quote: 400,
} as const;

export interface DocumentSection {
  label: string;
  text: string;
}

/** The structured content of a `DOCUMENT` handout: the shape of an NPC card or a wanted poster. Plain text only. */
export interface HandoutDocument {
  heading: string;
  /** `''` when there is none. */
  subtitle: string;
  sections: DocumentSection[];
  /** `''` when there is none. */
  quote: string;
}

/**
 * Something the GM prepares and can give to the table (DOMAIN_MODEL §18, ADR-028). It belongs to the
 * installation until campaigns exist. The title and description are public; the GM notes never leave the GM.
 */
export interface Handout extends BaseEntity {
  id: HandoutId;

  title: string;
  /** Public. `''` when there is none. */
  description: string;
  /** GM only. `''` when there are none. */
  gmNotes: string;
  /** Fixed at creation. */
  contentType: HandoutContentType;
  status: HandoutStatus;
  /** Set for a `DOCUMENT`, `null` for an `IMAGE`. */
  document: HandoutDocument | null;
  /** The picture's asset: set for an `IMAGE`, `null` for a `DOCUMENT`. */
  assetId: string | null;
}

/**
 * Collects every problem of one request, so the GM's editor can mark all the fields at once; `done`
 * throws a single VALIDATION_ERROR if there were any.
 */
class Problems {
  readonly details: ErrorDetail[] = [];

  add(field: string, code: string, params?: Record<string, number>): void {
    this.details.push(params ? { field, code, params } : { field, code });
  }

  done(): void {
    if (this.details.length > 0)
      throw new DomainError('VALIDATION_ERROR', { details: this.details });
  }
}

const length = (text: string) => [...text].length;

interface Bounds {
  min: number;
  max: number;
}

/**
 * Every text is kept exactly as the GM wrote it (spacing, line breaks, anything that looks like markup); only
 * white space at its ends is dropped, so a title of spaces counts as empty.
 */
function check(problems: Problems, field: string, value: unknown, { min, max }: Bounds): string {
  if (value === undefined && min === 0) return '';
  if (typeof value !== 'string') {
    problems.add(field, min > 0 ? 'REQUIRED' : 'INVALID');
    return '';
  }
  const text = value.trim();
  if (text.length === 0 && min > 0) problems.add(field, 'REQUIRED');
  else if (length(text) > max) problems.add(field, 'TOO_LONG', { max });
  return text;
}

function cleanDocument(problems: Problems, value: unknown): HandoutDocument {
  if (value === null || typeof value !== 'object') {
    problems.add('document', 'REQUIRED');
    return { heading: '', subtitle: '', sections: [], quote: '' };
  }
  const input = value as Record<string, unknown>;
  const limits = HANDOUT_LIMITS;
  const document: HandoutDocument = {
    heading: check(problems, 'document.heading', input.heading, { min: 1, max: limits.heading }),
    subtitle: check(problems, 'document.subtitle', input.subtitle, {
      min: 0,
      max: limits.subtitle,
    }),
    sections: [],
    quote: check(problems, 'document.quote', input.quote, { min: 0, max: limits.quote }),
  };
  const sections = input.sections ?? [];
  if (!Array.isArray(sections)) {
    problems.add('document.sections', 'INVALID');
  } else if (sections.length > limits.sections) {
    problems.add('document.sections', 'TOO_MANY', { max: limits.sections });
  } else {
    sections.forEach((section: unknown, index) => {
      const at = `document.sections.${index}`;
      const raw = (section ?? {}) as Record<string, unknown>;
      document.sections.push({
        label: check(problems, `${at}.label`, raw.label, { min: 1, max: limits.sectionLabel }),
        text: check(problems, `${at}.text`, raw.text, { min: 1, max: limits.sectionText }),
      });
    });
  }
  return document;
}

export interface DocumentHandoutInput {
  id: string;
  title: unknown;
  description?: unknown;
  gmNotes?: unknown;
  document: unknown;
}

/** A new document handout. It is always a draft, so it cannot reach the table by accident. */
export function createDocumentHandout(input: DocumentHandoutInput, now: Date): Handout {
  const problems = new Problems();
  const limits = HANDOUT_LIMITS;
  const handout: Handout = {
    id: input.id,
    title: check(problems, 'title', input.title, { min: 1, max: limits.title }),
    description: check(problems, 'description', input.description, {
      min: 0,
      max: limits.description,
    }),
    gmNotes: check(problems, 'gmNotes', input.gmNotes, { min: 0, max: limits.gmNotes }),
    contentType: 'DOCUMENT',
    status: 'DRAFT',
    document: cleanDocument(problems, input.document),
    assetId: null,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
  problems.done();
  return handout;
}

export interface ImageHandoutInput {
  id: string;
  title: unknown;
  assetId: string;
}

/** A new picture handout. Like every handout it is a draft, with no description or notes until the GM writes them. */
export function createImageHandout(input: ImageHandoutInput, now: Date): Handout {
  const problems = new Problems();
  const handout: Handout = {
    id: input.id,
    title: check(problems, 'title', input.title, { min: 1, max: HANDOUT_LIMITS.title }),
    description: '',
    gmNotes: '',
    contentType: 'IMAGE',
    status: 'DRAFT',
    document: null,
    assetId: input.assetId,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
  problems.done();
  return handout;
}

/** A picture handout with another picture: everything else about it, and its id, stay. A document has none to replace. */
export function replaceHandoutImage(handout: Handout, assetId: string, now: Date): Handout {
  if (handout.contentType !== 'IMAGE') {
    throw new DomainError('BUSINESS_RULE_VIOLATION', { details: [{ code: 'NOT_A_PICTURE' }] });
  }
  return { ...handout, assetId, updatedAt: now.toISOString() };
}

export interface HandoutPatch {
  title?: unknown;
  description?: unknown;
  gmNotes?: unknown;
  /** Replaces the whole document. Only a `DOCUMENT` handout has one. */
  document?: unknown;
}

/** Edits a handout in any status. A field left out stays as it is; nothing changes if any field is refused. */
export function editHandout(handout: Handout, patch: HandoutPatch, now: Date): Handout {
  const problems = new Problems();
  const limits = HANDOUT_LIMITS;
  const next: Handout = { ...handout, updatedAt: now.toISOString() };
  if (patch.title !== undefined)
    next.title = check(problems, 'title', patch.title, { min: 1, max: limits.title });
  if (patch.description !== undefined)
    next.description = check(problems, 'description', patch.description, {
      min: 0,
      max: limits.description,
    });
  if (patch.gmNotes !== undefined)
    next.gmNotes = check(problems, 'gmNotes', patch.gmNotes, { min: 0, max: limits.gmNotes });
  if (patch.document !== undefined) {
    if (handout.contentType !== 'DOCUMENT') problems.add('document', 'INVALID');
    else next.document = cleanDocument(problems, patch.document);
  }
  problems.done();
  return next;
}

/** A change of status: publish (draft → published), archive (draft or published → archived), unarchive (archived → draft). */
export const HANDOUT_TRANSITIONS = ['publish', 'archive', 'unarchive'] as const;
export type HandoutTransition = (typeof HANDOUT_TRANSITIONS)[number];

const TRANSITIONS: Record<
  HandoutTransition,
  { from: readonly HandoutStatus[]; to: HandoutStatus }
> = {
  publish: { from: ['DRAFT'], to: 'PUBLISHED' },
  archive: { from: ['DRAFT', 'PUBLISHED'], to: 'ARCHIVED' },
  unarchive: { from: ['ARCHIVED'], to: 'DRAFT' },
};

/**
 * Moves a handout to its next status. There is no direct unpublish: the GM archives and then unarchives
 * (ADR-028). Any other move is refused and changes nothing.
 */
export function transitionHandout(
  handout: Handout,
  transition: HandoutTransition,
  now: Date,
): Handout {
  const { from, to } = TRANSITIONS[transition];
  if (!from.includes(handout.status)) {
    throw new DomainError('BUSINESS_RULE_VIOLATION', {
      details: [{ code: `CANNOT_${transition.toUpperCase()}` }],
    });
  }
  return { ...handout, status: to, updatedAt: now.toISOString() };
}

/** The screen target every tablet shares; any other target is a display device's id (ADR-028). */
export const INTERACTIVE_TARGET = 'interactive';

/**
 * A handout can go on a screen only while it is published, a document or a picture (ADR-028). A picture reaches the
 * screen through the gated image route, which opens only to the target showing it. A refusal changes nothing.
 */
export function assertShowable(handout: Handout): void {
  if (handout.status !== 'PUBLISHED') {
    throw new DomainError('BUSINESS_RULE_VIOLATION', { details: [{ code: 'NOT_PUBLISHED' }] });
  }
}
