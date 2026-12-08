import { useId, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ArrowLeft, X } from 'lucide-react';
import type { Api } from '@innboard/client';
import type {
  CreateDocumentHandoutRequest,
  GmCharactersModule,
  GmHandout,
  HandoutSection,
} from '@innboard/contracts';
import { HANDOUT_LIMITS, HANDOUT_STATUSES, type HandoutStatus } from '@innboard/domain';
import { useTranslation } from '@innboard/i18n/react';
import { Badge, Button, cn, HANDOUT_SCALE } from '@innboard/ui';
import { ConfirmButton } from './ConfirmButton.js';
import { bodyOf, differs, draftOf, EMPTY, type Draft } from './handout-draft.js';
import { TapToReplace } from './HandoutPicture.js';
import { ScreensPanel, ShowOn, type ScreenChoice } from './HandoutScreens.js';
import { Initial, stepsTo } from './HandoutsBoard.js';

type Size = keyof typeof HANDOUT_SCALE;

const SHEET: Record<Size, string> = { reading: 'max-w-sm p-6', screen: 'max-w-4xl p-12' };

export interface HandoutTitlesProps {
  handouts: GmHandout[];
  /** The handout open now; `null` for one not made yet. */
  current: string | null;
  busy: boolean;
  onOpen(id: string): void;
  onNew(): void;
  onNewPicture(): void;
}

/** The titles of every handout, to jump between them while editing (DESIGN_SYSTEM §9.3.1). */
export function HandoutTitles({
  handouts,
  current,
  busy,
  onOpen,
  onNew,
  onNewPicture,
}: HandoutTitlesProps) {
  const { t } = useTranslation('handouts');
  return (
    <nav
      aria-label={t('inPlace.titles')}
      className="flex shrink-0 flex-col gap-1 border-border p-3 lg:w-60 lg:border-r"
    >
      <div className="mb-2 flex flex-wrap gap-1">
        <Button size="touch" className="flex-1 px-2" disabled={busy} onClick={onNew}>
          {t('inPlace.addDocument')}
        </Button>
        <Button
          size="touch"
          variant="outline"
          className="flex-1 px-2"
          disabled={busy}
          onClick={onNewPicture}
        >
          {t('inPlace.addPicture')}
        </Button>
      </div>
      {handouts.map((handout) => (
        <button
          key={handout.id}
          type="button"
          disabled={busy}
          aria-current={handout.id === current ? 'page' : undefined}
          onClick={() => onOpen(handout.id)}
          className={cn(
            'flex min-h-11 flex-col justify-center rounded-md px-3 py-1 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            handout.id === current && 'bg-secondary',
          )}
        >
          <span className="break-words">{handout.title}</span>
          <span className="text-xs text-foreground-secondary">{t(`status.${handout.status}`)}</span>
        </button>
      ))}
    </nav>
  );
}

const typed =
  'col-start-1 row-start-1 min-h-11 w-full min-w-0 border-b border-dashed py-1 break-words whitespace-pre-wrap';

/**
 * A text typed where the table reads it: it looks like the text, with a dashed line under it while it has the
 * keyboard. It wraps, and grows with what is in it: an unseen copy of the text in the same cell gives the height.
 */
function InPlace({
  label,
  value,
  placeholder = label,
  problem,
  readOnly,
  oneLine,
  className,
  onChange,
}: {
  label: string;
  value: string;
  placeholder?: string;
  problem: string | undefined;
  readOnly: boolean;
  /** For a text the table shows on one line: Enter saves instead of breaking it. */
  oneLine?: () => void;
  className?: string;
  onChange(value: string): void;
}) {
  const id = useId();
  const onKeyDown = (event: KeyboardEvent) => {
    if (!oneLine || event.key !== 'Enter' || event.nativeEvent.isComposing) return;
    event.preventDefault();
    oneLine();
  };
  return (
    <div className="flex min-w-0 flex-col">
      <div className="grid min-w-0">
        <span aria-hidden="true" className={cn(typed, 'invisible border-transparent', className)}>
          {/* The space keeps the height of a line just started. */}
          {`${value || placeholder} `}
        </span>
        <textarea
          rows={1}
          cols={1}
          value={value}
          placeholder={placeholder}
          readOnly={readOnly}
          aria-label={label}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? id : undefined}
          onKeyDown={onKeyDown}
          onChange={(event) =>
            onChange(
              oneLine ? event.target.value.replace(/\s*[\r\n]+\s*/g, ' ') : event.target.value,
            )
          }
          className={cn(
            typed,
            'resize-none overflow-hidden border-transparent bg-transparent outline-none placeholder:text-muted-foreground focus:border-primary aria-invalid:border-destructive',
            className,
          )}
        />
      </div>
      {problem && (
        <p id={id} className="text-sm text-destructive">
          {problem}
        </p>
      )}
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium text-foreground-secondary">{title}</legend>
      {children}
    </fieldset>
  );
}

export interface HandoutEditorProps extends Omit<HandoutTitlesProps, 'current'> {
  /** The handout as the server holds it; `null` for a new one, and until the snapshot brings one just made. */
  handout: GmHandout | null;
  /** The id being edited, `null` for a document not made yet. */
  id: string | null;
  characters: GmCharactersModule | null;
  screens: ScreenChoice[];
  api: Api;
  act(action: () => Promise<unknown>): Promise<void>;
  /** The server's reason for refusing each field, already in the GM's language. */
  problems: Record<string, string>;
  onMade(id: string): void;
  onBack(): void;
}

/**
 * The studio's handout editor (DESIGN_SYSTEM §9.3.1): the handout itself, typed in place at the size of a phone or
 * of the TV, between the titles of every handout and its status, who gets it and the GM's notes. Nothing is sent
 * while typing: a published handout is on the phones, which must not receive a half-written letter.
 */
export function HandoutEditor({
  handout,
  id,
  characters,
  screens,
  api,
  act,
  problems,
  onMade,
  onBack,
  ...titles
}: HandoutEditorProps) {
  const { t } = useTranslation('handouts');
  const { busy, handouts } = titles;
  const [draft, setDraft] = useState<Draft>(() => (handout ? draftOf(handout) : EMPTY));
  const [size, setSize] = useState<Size>('reading');
  /** Where the GM was going when asked about unsaved text. */
  const [leaving, setLeaving] = useState<(() => void) | null>(null);

  const isNew = id === null;
  const picture = handout?.image ?? null;
  const saved = isNew ? EMPTY : handout ? draftOf(handout) : null;
  const dirty = saved !== null && differs(draft, saved);
  const scale = HANDOUT_SCALE[size];

  const set = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }));
  const setSection = (index: number, patch: Partial<HandoutSection>) =>
    set({
      sections: draft.sections.map((section, i) =>
        i === index ? { ...section, ...patch } : section,
      ),
    });
  /** Sends what was typed, when it differs from what the server holds. */
  const sendTyped = async () => {
    if (id !== null && dirty) await api.patchHandout(id, bodyOf(draft, Boolean(picture)));
  };
  const save = () => {
    if (busy) return;
    // What the GM was asked about is being saved: the question, and where it led, no longer hold.
    setLeaving(null);
    if (id !== null) {
      if (dirty) void act(sendTyped);
      return;
    }
    // Once made, the editor stays on it (same draft, now an edit): pressing again saves instead of making a copy.
    const body = bodyOf(draft, false) as CreateDocumentHandoutRequest;
    void act(() => api.createHandout(body).then(onMade));
  };
  const moveTo = (to: HandoutStatus) => {
    const steps = handout && stepsTo(handout.status, to);
    if (!handout || !steps) return;
    setLeaving(null);
    void act(async () => {
      await sendTyped();
      for (const step of steps) await api.setHandoutStatus(handout.id, step);
    });
  };
  const leave = (go: () => void) => (dirty ? setLeaving(() => go) : go());

  // A handout just made is not typed on until the snapshot brings it, or leaving could not tell what is unsaved.
  const locked = busy || (!isNew && !handout);

  const text = (name: Exclude<keyof Draft, 'sections'>, field: string) => ({
    value: draft[name],
    problem: problems[field],
    readOnly: locked,
    onChange: (value: string) => set({ [name]: value }),
  });

  return (
    <>
      <HandoutTitles
        {...titles}
        current={id}
        onOpen={(to) => {
          if (to !== id) leave(() => titles.onOpen(to));
        }}
        onNew={() => leave(titles.onNew)}
        onNewPicture={() => leave(titles.onNewPicture)}
      />
      <div className="flex min-w-0 flex-1 flex-col lg:flex-row" data-testid="handout-editor">
        <div className="flex min-w-0 flex-1 flex-col gap-4 bg-muted p-6">
          <div className="flex flex-wrap items-center gap-2">
            {/* The card or button that was pressed is gone: the keyboard starts here. */}
            <Button
              size="touch"
              variant="outline"
              autoFocus
              disabled={busy}
              onClick={() => leave(onBack)}
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
              {t('board.back')}
            </Button>
            <div
              role="group"
              aria-label={t('inPlace.size')}
              className="mx-auto flex flex-wrap items-center gap-1"
            >
              <span className="mr-1 text-sm text-foreground-secondary" aria-hidden="true">
                {t('inPlace.size')}
              </span>
              {(['reading', 'screen'] as const).map((option) => (
                <Button
                  key={option}
                  size="touch"
                  variant={size === option ? 'outline' : 'ghost'}
                  className={cn(size === option && 'bg-background')}
                  aria-pressed={size === option}
                  onClick={() => setSize(option)}
                >
                  {option === 'reading' ? t('inPlace.phone') : t('inPlace.tv')}
                </Button>
              ))}
            </div>
            <p role="status" className="text-sm text-foreground-secondary">
              {dirty ? t('inPlace.unsaved') : isNew ? '' : t('inPlace.saved')}
            </p>
            <Button size="touch" disabled={busy || (!isNew && !dirty)} onClick={save}>
              {isNew ? t('editor.create') : t('editor.save')}
            </Button>
          </div>
          {leaving && (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-2 rounded-md border border-warning bg-background p-3"
            >
              <p className="mr-auto">{t('inPlace.leave')}</p>
              <Button size="touch" variant="destructive" disabled={busy} onClick={leaving}>
                {t('inPlace.discard')}
              </Button>
              <Button size="touch" variant="outline" onClick={() => setLeaving(null)}>
                {t('inPlace.keep')}
              </Button>
            </div>
          )}
          <article
            data-testid="handout-sheet"
            data-size={size}
            className={cn(
              'mx-auto flex w-full flex-col rounded-lg border border-border bg-background',
              SHEET[size],
              scale.gap,
            )}
          >
            <header className="flex flex-col gap-1">
              <InPlace
                {...text('title', 'title')}
                label={t('editor.title')}
                placeholder={t('inPlace.titlePlaceholder')}
                oneLine={save}
                className={cn('text-foreground-secondary', scale.title)}
              />
              {!picture && (
                <>
                  <InPlace
                    {...text('heading', 'document.heading')}
                    label={t('editor.heading')}
                    oneLine={save}
                    className={cn('font-semibold leading-tight', scale.heading)}
                  />
                  <InPlace
                    {...text('subtitle', 'document.subtitle')}
                    label={t('editor.subtitle')}
                    placeholder={t('inPlace.subtitlePlaceholder')}
                    oneLine={save}
                    className={cn('text-foreground-secondary', scale.subtitle)}
                  />
                </>
              )}
            </header>
            {handout && picture && (
              <TapToReplace
                image={picture}
                title={handout.title}
                busy={busy}
                onFile={(file) => void act(() => api.replaceHandoutImage(handout.id, file))}
              />
            )}
            {!picture && (
              <>
                {draft.sections.map((section, index) => {
                  const n = index + 1;
                  const at = `document.sections.${index}`;
                  return (
                    <section
                      key={index}
                      className="flex items-start gap-1"
                      data-testid="section-row"
                    >
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <InPlace
                          label={t('editor.sectionLabel', { n })}
                          placeholder={t('inPlace.sectionLabelPlaceholder')}
                          value={section.label}
                          problem={problems[`${at}.label`]}
                          readOnly={locked}
                          oneLine={save}
                          onChange={(label) => setSection(index, { label })}
                          className={cn(
                            'font-semibold uppercase tracking-wide text-foreground-secondary',
                            scale.label,
                          )}
                        />
                        <InPlace
                          label={t('editor.sectionText', { n })}
                          placeholder={t('inPlace.sectionTextPlaceholder')}
                          value={section.text}
                          problem={problems[`${at}.text`]}
                          readOnly={locked}
                          onChange={(value) => setSection(index, { text: value })}
                          className={scale.text}
                        />
                      </div>
                      <Button
                        size="touch"
                        variant="ghost"
                        className="min-w-11 shrink-0 px-0"
                        aria-label={t('editor.removeSection', { n })}
                        disabled={busy}
                        onClick={() =>
                          set({ sections: draft.sections.filter((_, i) => i !== index) })
                        }
                      >
                        <X className="size-4" aria-hidden="true" />
                      </Button>
                    </section>
                  );
                })}
                <div className="flex flex-col gap-1">
                  <Button
                    size="touch"
                    variant="ghost"
                    className="self-start text-foreground-secondary"
                    disabled={busy || draft.sections.length >= HANDOUT_LIMITS.sections}
                    onClick={() => set({ sections: [...draft.sections, { label: '', text: '' }] })}
                  >
                    {t('inPlace.addSection')}
                  </Button>
                  <p className="text-sm text-foreground-secondary">
                    {t('editor.sectionsHelp', { max: HANDOUT_LIMITS.sections })}
                  </p>
                  {problems['document.sections'] && (
                    <p className="text-sm text-destructive">{problems['document.sections']}</p>
                  )}
                </div>
                <div className="border-l-4 border-border pl-4">
                  <InPlace
                    {...text('quote', 'document.quote')}
                    label={t('editor.quote')}
                    placeholder={t('inPlace.quotePlaceholder')}
                    className={cn('italic', scale.quote)}
                  />
                </div>
              </>
            )}
            <InPlace
              {...text('description', 'description')}
              label={t('editor.description')}
              placeholder={t('inPlace.descriptionPlaceholder')}
              className={cn('text-foreground-secondary', scale.caption)}
            />
          </article>
        </div>

        <aside className="flex shrink-0 flex-col gap-6 border-border p-4 lg:w-72 lg:border-l">
          {handout && (
            <Group title={t('inPlace.status')}>
              {HANDOUT_STATUSES.map((status) => (
                <Button
                  key={status}
                  size="touch"
                  variant={handout.status === status ? 'secondary' : 'ghost'}
                  className="justify-start"
                  aria-pressed={handout.status === status}
                  disabled={busy || (handout.status !== status && !stepsTo(handout.status, status))}
                  onClick={() => moveTo(status)}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'size-3 rounded-full border-2',
                      handout.status === status ? 'border-primary bg-primary' : 'border-border',
                    )}
                  />
                  {t(`status.${status}`)}
                </Button>
              ))}
            </Group>
          )}
          {handout && characters && (
            <Group title={t('inPlace.whoGetsIt')}>
              {characters.characters.length === 0 && (
                <p className="text-sm text-foreground-secondary">{t('grants.noCharacters')}</p>
              )}
              {characters.characters.map((character) => (
                <label
                  key={character.id}
                  className="flex min-h-12 items-center gap-3 rounded-md border border-border px-2"
                >
                  <Initial name={character.name} />
                  <span className="min-w-0 flex-1 break-words">{character.name}</span>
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
                </label>
              ))}
              {handout.status !== 'PUBLISHED' && (
                <p className="text-sm text-warning">{t('inPlace.notPublished')}</p>
              )}
            </Group>
          )}
          <section className="flex flex-col gap-1 rounded-md border border-warning p-3">
            <h2 className="flex flex-wrap items-center gap-2 text-sm font-medium">
              {t('inPlace.yourNotes')} <Badge variant="outline">{t('inPlace.onlyYou')}</Badge>
            </h2>
            <InPlace
              {...text('gmNotes', 'gmNotes')}
              label={t('inPlace.yourNotes')}
              placeholder={t('editor.gmNotesHelp')}
              className="text-sm"
            />
          </section>
          {handout?.status === 'PUBLISHED' && (
            <ShowOn
              handout={handout}
              screens={screens}
              api={api}
              busy={busy}
              act={act}
              before={sendTyped}
            />
          )}
          {/* A way back to the map from here, only while a screen shows something. */}
          {handouts.some((each) => each.shownOn.length > 0) && (
            <ScreensPanel screens={screens} library={handouts} api={api} busy={busy} act={act} />
          )}
          {handout && (
            <div>
              <ConfirmButton
                label={t('library.delete')}
                question={t('library.deleteQuestion', { title: handout.title })}
                disabled={busy}
                onConfirm={() => void act(() => api.deleteHandout(handout.id).then(onBack))}
              />
            </div>
          )}
        </aside>
      </div>
    </>
  );
}
