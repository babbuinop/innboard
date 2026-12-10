import { useId, useState, type ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import type { Api, ApiError } from '@innboard/client';
import type {
  CreateDocumentHandoutRequest,
  GmCharactersModule,
  GmDevicesModule,
  GmHandout,
  GmHandoutsModule,
  HandoutImage,
  HandoutSection,
} from '@innboard/contracts';
import { HANDOUT_LIMITS } from '@innboard/domain';
import { translateError } from '@innboard/i18n';
import { useTranslation } from '@innboard/i18n/react';
import { Badge, Button, Card, CardContent, Input, Label, Textarea } from '@innboard/ui';
import { ConfirmButton } from './ConfirmButton.js';
import { bodyOf, draftOf, EMPTY, type Draft } from './handout-draft.js';
import { HandoutEditor, HandoutTitles } from './HandoutEditor.js';
import { ScreensPanel, screensOf, ShowOn, type ScreenChoice } from './HandoutScreens.js';
import { HandoutsBoard, useMoveLabels } from './HandoutsBoard.js';
import { PicturePreview, PictureUpload, ReplacePicture } from './HandoutPicture.js';

export interface HandoutsScreenProps {
  handouts: GmHandoutsModule | null;
  /** The characters a handout can be granted to. */
  characters: GmCharactersModule | null;
  /** The devices, to name the TVs a handout can be shown on. */
  devices: GmDevicesModule | null;
  api: Api;
  busy: boolean;
  act(action: () => Promise<unknown>): Promise<void>;
  /** The last refused action, so the editor can put each field's reason next to it. */
  error: ApiError | null;
  /** The studio's page, or the Handouts pane of Session mode (DESIGN_SYSTEM §9.4.1). */
  layout?: 'page' | 'pane';
  /** A handout to open at once, by its title: a link in a note led here. */
  openTitle?: string;
}

/** A labelled field with its help and, when the server refused it, the reason in the GM's language. */
function Field({
  label,
  help,
  problem,
  children,
}: {
  label: string;
  help?: string;
  problem: string | undefined;
  children: (props: {
    id: string;
    'aria-invalid'?: true;
    'aria-describedby'?: string;
  }) => ReactNode;
}) {
  const id = useId();
  const described = [help && `${id}-help`, problem && `${id}-problem`].filter(Boolean).join(' ');
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      {children({
        id,
        ...(problem ? { 'aria-invalid': true as const } : {}),
        ...(described ? { 'aria-describedby': described } : {}),
      })}
      {help && (
        <p id={`${id}-help`} className="text-sm text-foreground-secondary">
          {help}
        </p>
      )}
      {problem && (
        <p id={`${id}-problem`} className="text-sm text-destructive">
          {problem}
        </p>
      )}
    </div>
  );
}

function Editor({
  title,
  isNew,
  initial,
  image,
  problems,
  busy,
  onSave,
  onReplace,
  onClose,
}: {
  /** The saved title of the handout being edited, or `null` until the snapshot brings it. */
  title: string | null;
  isNew: boolean;
  initial: Draft;
  /** Set for a picture handout: its picture, which the editor shows and lets the GM replace. */
  image: HandoutImage | null;
  problems: Record<string, string>;
  busy: boolean;
  onSave(draft: Draft): void;
  onReplace(file: File): void;
  onClose(): void;
}) {
  const { t } = useTranslation('handouts');
  const [draft, setDraft] = useState<Draft>(initial);
  const set = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }));
  const setSection = (index: number, patch: Partial<HandoutSection>) =>
    set({
      sections: draft.sections.map((section, i) =>
        i === index ? { ...section, ...patch } : section,
      ),
    });

  return (
    <form
      className="flex flex-col gap-6"
      data-testid="handout-editor"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(draft);
      }}
    >
      <h2 className="text-2xl font-semibold break-words">
        {isNew ? t('editor.newTitle') : t('editor.editTitle', { title: title ?? draft.title })}
      </h2>

      <fieldset className="flex flex-col gap-4">
        <legend className="mb-2 text-sm font-medium text-foreground-secondary">
          {t('editor.public')}
        </legend>
        <Field label={t('editor.title')} help={t('editor.titleHelp')} problem={problems.title}>
          {(props) => (
            <Input
              {...props}
              value={draft.title}
              disabled={busy}
              onChange={(e) => set({ title: e.target.value })}
            />
          )}
        </Field>
        <Field
          label={t('editor.description')}
          help={t('editor.descriptionHelp')}
          problem={problems.description}
        >
          {(props) => (
            <Textarea
              {...props}
              value={draft.description}
              disabled={busy}
              onChange={(e) => set({ description: e.target.value })}
            />
          )}
        </Field>
      </fieldset>

      {image && (
        <fieldset className="flex flex-col gap-4">
          <legend className="mb-2 text-sm font-medium text-foreground-secondary">
            {t('editor.picture')}
          </legend>
          <PicturePreview image={image} title={title ?? draft.title} />
          <ReplacePicture busy={busy} onFile={onReplace} />
        </fieldset>
      )}

      {!image && (
        <fieldset className="flex flex-col gap-4">
          <legend className="mb-2 text-sm font-medium text-foreground-secondary">
            {t('editor.document')}
          </legend>
          <Field label={t('editor.heading')} problem={problems['document.heading']}>
            {(props) => (
              <Input
                {...props}
                value={draft.heading}
                disabled={busy}
                onChange={(e) => set({ heading: e.target.value })}
              />
            )}
          </Field>
          <Field label={t('editor.subtitle')} problem={problems['document.subtitle']}>
            {(props) => (
              <Input
                {...props}
                value={draft.subtitle}
                disabled={busy}
                onChange={(e) => set({ subtitle: e.target.value })}
              />
            )}
          </Field>

          <div className="flex flex-col gap-3">
            <div>
              <p className="text-sm font-medium">{t('editor.sections')}</p>
              <p className="text-sm text-foreground-secondary">
                {t('editor.sectionsHelp', { max: HANDOUT_LIMITS.sections })}
              </p>
              {problems['document.sections'] && (
                <p className="text-sm text-destructive">{problems['document.sections']}</p>
              )}
            </div>
            <ol className="flex flex-col gap-3">
              {draft.sections.map((section, index) => {
                const n = index + 1;
                const at = `document.sections.${index}`;
                return (
                  <li
                    key={index}
                    className="flex flex-col gap-2 rounded-md border border-border p-3"
                    data-testid="section-row"
                  >
                    <Field
                      label={t('editor.sectionLabel', { n })}
                      problem={problems[`${at}.label`]}
                    >
                      {(props) => (
                        <Input
                          {...props}
                          value={section.label}
                          disabled={busy}
                          onChange={(e) => setSection(index, { label: e.target.value })}
                        />
                      )}
                    </Field>
                    <Field label={t('editor.sectionText', { n })} problem={problems[`${at}.text`]}>
                      {(props) => (
                        <Textarea
                          {...props}
                          value={section.text}
                          disabled={busy}
                          onChange={(e) => setSection(index, { text: e.target.value })}
                        />
                      )}
                    </Field>
                    <div>
                      <Button
                        type="button"
                        size="touch"
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          set({ sections: draft.sections.filter((_, i) => i !== index) })
                        }
                      >
                        {t('editor.removeSection', { n })}
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ol>
            <div>
              <Button
                type="button"
                size="touch"
                variant="outline"
                disabled={busy || draft.sections.length >= HANDOUT_LIMITS.sections}
                onClick={() => set({ sections: [...draft.sections, { label: '', text: '' }] })}
              >
                {t('editor.addSection')}
              </Button>
            </div>
          </div>

          <Field label={t('editor.quote')} problem={problems['document.quote']}>
            {(props) => (
              <Textarea
                {...props}
                value={draft.quote}
                disabled={busy}
                onChange={(e) => set({ quote: e.target.value })}
              />
            )}
          </Field>
        </fieldset>
      )}

      <fieldset className="flex flex-col gap-4">
        <legend className="mb-2 text-sm font-medium text-foreground-secondary">
          {t('editor.private')}
        </legend>
        <Field
          label={t('editor.gmNotes')}
          help={t('editor.gmNotesHelp')}
          problem={problems.gmNotes}
        >
          {(props) => (
            <Textarea
              {...props}
              value={draft.gmNotes}
              disabled={busy}
              onChange={(e) => set({ gmNotes: e.target.value })}
            />
          )}
        </Field>
      </fieldset>

      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="touch" disabled={busy}>
          {isNew ? t('editor.create') : t('editor.save')}
        </Button>
        <Button type="button" size="touch" variant="outline" onClick={onClose}>
          {t('editor.close')}
        </Button>
      </div>
    </form>
  );
}

const NEW = 'new';
/** The upload form that makes a picture handout (a document is written in the editor). */
const NEW_PICTURE = 'new-picture';

/** Each status offers only the moves the server allows (ADR-028): there is no direct unpublish. */
const MOVES: Record<GmHandout['status'], Array<'publish' | 'archive' | 'unarchive'>> = {
  DRAFT: ['publish', 'archive'],
  PUBLISHED: ['archive'],
  ARCHIVED: ['unarchive'],
};

/** Who holds a grant of one handout: a checkbox per character, on any status (a grant takes effect once published). */
function Grants({
  handout,
  characters,
  api,
  busy,
  act,
}: {
  handout: GmHandout;
  characters: GmCharactersModule | null;
  api: Api;
  busy: boolean;
  act(action: () => Promise<unknown>): Promise<void>;
}) {
  const { t } = useTranslation('handouts');
  if (!characters) return null;
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="text-sm font-medium text-foreground-secondary">{t('grants.title')}</legend>
      {characters.characters.length === 0 ? (
        <p className="text-sm text-foreground-secondary">{t('grants.noCharacters')}</p>
      ) : (
        <div className="flex flex-wrap gap-x-4">
          {characters.characters.map((character) => (
            <label key={character.id} className="flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                className="size-5 accent-primary"
                checked={handout.grantedTo.includes(character.id)}
                disabled={busy}
                onChange={(event) =>
                  void act(() =>
                    event.target.checked
                      ? api.grantHandout(handout.id, character.id)
                      : api.revokeHandout(handout.id, character.id),
                  )
                }
              />
              <span className="break-words">{character.name}</span>
            </label>
          ))}
        </div>
      )}
      <p className="text-sm text-foreground-secondary">{t('grants.hint')}</p>
    </fieldset>
  );
}

/** One handout with everything the GM can do to it: its moves, delete, grants and, once published, the screens. */
function HandoutRow({
  handout,
  editing,
  onEdit,
  onDeleted,
  characters,
  screens,
  api,
  busy,
  act,
}: {
  handout: GmHandout;
  /** Whether the editor open now is this handout's. */
  editing: boolean;
  onEdit(): void;
  onDeleted(): void;
  characters: GmCharactersModule | null;
  screens: ScreenChoice[];
  api: Api;
  busy: boolean;
  act(action: () => Promise<unknown>): Promise<void>;
}) {
  const { t } = useTranslation('handouts');
  const moveLabel = useMoveLabels();
  return (
    <Card>
      <CardContent className="flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-lg font-medium break-words">{handout.title}</p>
            {handout.document && (
              <p className="text-sm break-words text-foreground-secondary">
                {handout.document.heading}
              </p>
            )}
            {handout.image && (
              <p className="text-sm text-foreground-secondary">
                {t('library.pictureSize', {
                  width: handout.image.width,
                  height: handout.image.height,
                })}
              </p>
            )}
          </div>
          <span className="flex items-center gap-2">
            {editing && <Badge variant="outline">{t('library.editing')}</Badge>}
            <Badge variant="outline">{t(`status.${handout.status}`)}</Badge>
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="touch" variant="outline" disabled={busy} onClick={onEdit}>
            {t('library.edit')}
          </Button>
          {MOVES[handout.status].map((move) => (
            <Button
              key={move}
              size="touch"
              variant={move === 'publish' ? 'default' : 'outline'}
              disabled={busy}
              onClick={() => void act(() => api.setHandoutStatus(handout.id, move))}
            >
              {moveLabel[move]}
            </Button>
          ))}
          <ConfirmButton
            label={t('library.delete')}
            question={t('library.deleteQuestion', { title: handout.title })}
            disabled={busy}
            onConfirm={() => void act(() => api.deleteHandout(handout.id).then(onDeleted))}
          />
        </div>
        <Grants handout={handout} characters={characters} api={api} busy={busy} act={act} />
        {handout.status === 'PUBLISHED' && (
          <ShowOn handout={handout} screens={screens} api={api} busy={busy} act={act} />
        )}
      </CardContent>
    </Card>
  );
}

/**
 * The GM's handout library (ADR-028). As the studio's page it is a board (DESIGN_SYSTEM §9.3.1), and an opened
 * handout is edited in place. As Session mode's pane it is one list, with a form editor and archived handouts
 * behind a filter. Every text is shown as text.
 */
export function HandoutsScreen({
  handouts,
  characters,
  devices,
  api,
  busy,
  act,
  error,
  layout = 'page',
  openTitle,
}: HandoutsScreenProps) {
  const { t } = useTranslation(['handouts', 'errors']);
  /** `null`: no editor; `NEW`: a handout not made yet; otherwise the id being edited. */
  const [editing, setEditing] = useState<string | null>(
    () => handouts?.handouts.find((handout) => handout.title === openTitle)?.id ?? null,
  );
  /** Remounts the editor with a fresh draft each time the GM opens one, so typing never mixes two handouts. */
  const [editorKey, setEditorKey] = useState(0);
  /** The refusal that was on screen when this editor opened: it belongs to another one, so its fields are not marked here. */
  const [staleError, setStaleError] = useState<ApiError | null>(null);
  /** The card the board last opened, which gets the keyboard back. */
  const [returnTo, setReturnTo] = useState<string | null>(null);
  /** A picture handout just made: its editor waits for the snapshot that brings it, so it opens filled in. */
  const [madePicture, setMadePicture] = useState<string | null>(null);

  const library = handouts?.handouts ?? [];
  const screens = screensOf(devices, {
    tablet: t('screens.tablet'),
    tv: (name) => t('screens.tv', { name }),
  });
  const [showArchived, setShowArchived] = useState(false);
  const row = { characters, screens, api, busy, act };
  const archivedCount = library.filter((handout) => handout.status === 'ARCHIVED').length;
  const visible = showArchived
    ? library
    : library.filter((handout) => handout.status !== 'ARCHIVED');
  const isId = editing !== null && editing !== NEW && editing !== NEW_PICTURE;
  const current = isId
    ? (handouts?.handouts.find((handout) => handout.id === editing) ?? null)
    : null;
  const waitingForPicture = isId && editing === madePicture && !current;
  const problems =
    error && error !== staleError && error.code === 'VALIDATION_ERROR'
      ? translateError(t, error.code, error.details).fields
      : {};

  const openEditor = (id: string) => {
    setEditing(id);
    setEditorKey((n) => n + 1);
    setStaleError(error);
  };

  const save = (draft: Draft) => {
    const body = bodyOf(draft, Boolean(current?.image));
    if (isId) {
      void act(() => api.patchHandout(editing, body));
      return;
    }
    // Once made, the editor stays on it (same draft, now an edit): pressing again saves instead of making a copy.
    void act(() =>
      api.createHandout(body as CreateDocumentHandoutRequest).then((id) => setEditing(id)),
    );
  };

  const upload = ({ title, file }: { title: string; file: File }) =>
    void act(() =>
      api.createPictureHandout({ title, bytes: file }).then((id) => {
        setMadePicture(id);
        setEditing(id);
        setEditorKey((n) => n + 1);
      }),
    );

  const editor = (
    <>
      {editing === NEW_PICTURE && (
        <PictureUpload
          key={editorKey}
          busy={busy}
          titleProblem={problems.title}
          onUpload={upload}
          onClose={() => setEditing(null)}
        />
      )}
      {editing && editing !== NEW_PICTURE && !waitingForPicture && (
        <Editor
          key={editorKey}
          title={current?.title ?? null}
          isNew={editing === NEW}
          initial={current ? draftOf(current) : EMPTY}
          image={current?.image ?? null}
          problems={problems}
          busy={busy}
          onSave={save}
          onReplace={(file) => {
            if (isId) void act(() => api.replaceHandoutImage(editing, file));
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
  const screensPanel = (
    <ScreensPanel screens={screens} library={library} api={api} busy={busy} act={act} />
  );

  if (layout === 'page') {
    const openFromEditor = (id: string) => {
      setReturnTo(id);
      openEditor(id);
    };
    const titles = {
      handouts: library,
      busy,
      onOpen: openFromEditor,
      onNew: () => openEditor(NEW),
      onNewPicture: () => openEditor(NEW_PICTURE),
    };
    const back = () => setEditing(null);
    if (editing === null) {
      return (
        <main
          className="mx-auto flex max-w-6xl flex-col gap-8 p-8"
          data-testid="handouts-screen"
          data-tour="handouts"
        >
          <HandoutsBoard
            handouts={handouts?.handouts ?? null}
            characters={characters}
            api={api}
            busy={busy}
            act={act}
            onOpen={openFromEditor}
            returnTo={returnTo}
            onNew={titles.onNew}
            onNewPicture={titles.onNewPicture}
          />
          {/* A way back to the map from here, only while a screen shows something. */}
          {library.some((handout) => handout.shownOn.length > 0) && screensPanel}
        </main>
      );
    }
    return (
      <main className="flex min-h-full flex-col lg:flex-row" data-testid="handouts-screen">
        <h1 className="sr-only">{t('title')}</h1>
        {editing === NEW_PICTURE || waitingForPicture ? (
          <>
            <HandoutTitles {...titles} current={null} />
            <div className="flex min-w-0 flex-1 flex-col items-start gap-6 p-6">
              <Button size="touch" variant="outline" autoFocus onClick={back}>
                <ArrowLeft className="size-4" aria-hidden="true" />
                {t('board.back')}
              </Button>
              <div className="w-full max-w-xl">{editor}</div>
            </div>
          </>
        ) : (
          <HandoutEditor
            key={editorKey}
            {...titles}
            handout={current}
            id={editing === NEW ? null : editing}
            characters={characters}
            screens={screens}
            api={api}
            act={act}
            problems={problems}
            onMade={setEditing}
            onBack={back}
          />
        )}
      </main>
    );
  }

  // A pane is narrow whatever the window is: one column, and the editor above the library it was opened from.
  return (
    <div className="flex flex-col gap-4" data-testid="handouts-screen">
      <div className="flex flex-col gap-6">
        <section aria-labelledby="library-title" className="flex flex-col gap-4">
          <div>
            <h2 id="library-title" className="text-2xl font-semibold">
              {t('library.title')}
            </h2>
            <p className="text-sm text-foreground-secondary">{t('library.hint')}</p>
          </div>
          {screensPanel}
          <div>
            <Button size="touch" disabled={busy} onClick={() => openEditor(NEW)}>
              {t('library.new')}
            </Button>{' '}
            <Button
              size="touch"
              variant="outline"
              disabled={busy}
              onClick={() => openEditor(NEW_PICTURE)}
            >
              {t('library.newPicture')}
            </Button>
          </div>
          {archivedCount > 0 && (
            <label className="flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                className="size-5 accent-primary"
                checked={showArchived}
                onChange={(event) => setShowArchived(event.target.checked)}
              />
              {t('library.showArchived', { count: archivedCount })}
            </label>
          )}
          {handouts && library.length === 0 && (
            <p className="text-foreground-secondary" data-testid="handouts-empty">
              {t('library.empty')}
            </p>
          )}
          <ul className="flex flex-col gap-3">
            {visible.map((handout) => (
              <li key={handout.id} data-testid="handout-row">
                <HandoutRow
                  handout={handout}
                  editing={handout.id === editing}
                  onEdit={() => openEditor(handout.id)}
                  onDeleted={() => {
                    if (editing === handout.id) setEditing(null);
                  }}
                  {...row}
                />
              </li>
            ))}
          </ul>
        </section>

        <section aria-label={t('library.editing')} className="order-first empty:hidden">
          {editor}
        </section>
      </div>
    </div>
  );
}
