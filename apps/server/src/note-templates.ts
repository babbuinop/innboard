import type { NoteTemplates } from '@innboard/application';
import { resources } from '@innboard/i18n';

/** A kind's default folder and starting text come from the catalog of the language the console shows (ADR-037). */
export const noteTemplates: NoteTemplates = (kind, language, name) => {
  const catalog = resources[language].notes;
  return {
    folder: catalog.folder[kind],
    content: catalog.template[kind].split('{{name}}').join(name),
  };
};
