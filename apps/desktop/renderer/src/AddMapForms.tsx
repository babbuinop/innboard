import { useEffect, useId, useState, type ReactNode } from 'react';
import { MAX_IMAGE_BYTES } from '@innboard/domain';
import type { Api } from '@innboard/client';
import type { PackDrawing } from '@innboard/contracts';
import { useTranslation } from '@innboard/i18n/react';
import { Button, Input, Label } from '@innboard/ui';

const MEGABYTE = 1024 * 1024;
const withoutExtension = (fileName: string) => fileName.replace(/\.[^.]+$/, '');

export interface PictureMapInput {
  file: File;
  name: string;
  caption: string;
}

export interface DrawnMapInput {
  drawingRef: string;
  name: string;
  caption: string;
}

function Cancel({ onClick }: { onClick(): void }) {
  const { t } = useTranslation('maps');
  return (
    <Button type="button" size="touch" variant="outline" onClick={onClick}>
      {t('map.cancel')}
    </Button>
  );
}

function Heading({ children }: { children: ReactNode }) {
  return <h3 className="text-lg font-semibold">{children}</h3>;
}

/** A picture map for the dungeon whose card was tapped: its names and a PNG or JPEG. */
export function AddPictureMap({
  busy,
  onUpload,
  onCancel,
}: {
  busy: boolean;
  onUpload(input: PictureMapInput): void;
  onCancel(): void;
}) {
  const { t } = useTranslation('maps');
  const ids = [useId(), useId(), useId()] as const;
  const [name, setName] = useState('');
  const [caption, setCaption] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const submit = () => {
    if (!file) return setProblem(t('map.chooseFile'));
    if (file.size > MAX_IMAGE_BYTES) {
      return setProblem(t('map.tooBig', { limit: Math.round(MAX_IMAGE_BYTES / MEGABYTE) }));
    }
    setProblem(null);
    onUpload({ file, name: name.trim() || withoutExtension(file.name), caption: caption.trim() });
  };

  return (
    <form
      className="flex max-w-md flex-col gap-3 rounded-lg border border-border bg-card p-4"
      aria-label={t('map.add')}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <Heading>{t('map.add')}</Heading>
      <div className="flex flex-col gap-1">
        <Label htmlFor={ids[0]}>{t('map.name')}</Label>
        <Input id={ids[0]} value={name} disabled={busy} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={ids[1]}>{t('map.caption')}</Label>
        <Input
          id={ids[1]}
          value={caption}
          disabled={busy}
          onChange={(e) => setCaption(e.target.value)}
        />
        <p className="text-xs text-foreground-secondary">{t('map.captionHint')}</p>
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={ids[2]}>{t('map.image')}</Label>
        <Input
          id={ids[2]}
          type="file"
          accept="image/png,image/jpeg"
          disabled={busy}
          onChange={(event) => {
            setFile(event.target.files?.[0] ?? null);
            setProblem(null);
          }}
        />
      </div>
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="touch" disabled={busy}>
          {t('map.upload')}
        </Button>
        <Cancel onClick={onCancel} />
      </div>
    </form>
  );
}

/**
 * "Add a drawn map" (ADR-032): the drawings the campaign's pack provides that no map uses yet, a name and a caption.
 * The list is the server's, asked again whenever the maps change, so a drawing used from elsewhere disappears.
 */
export function AddDrawnMap({
  api,
  busy,
  version,
  onCreate,
  onCancel,
}: {
  api: Api;
  busy: boolean;
  /** Changes whenever the maps do. */
  version: string;
  onCreate(input: DrawnMapInput): void;
  onCancel(): void;
}) {
  const { t } = useTranslation('maps');
  const ids = [useId(), useId(), useId()] as const;
  const [drawings, setDrawings] = useState<PackDrawing[] | 'none' | null>(null);
  const [chosen, setChosen] = useState('');
  const [name, setName] = useState('');
  const [caption, setCaption] = useState('');

  useEffect(() => {
    let current = true;
    api.drawings().then(
      (list) => current && setDrawings(list),
      // No pack, or one that did not load: there is nothing to add, and the campaign is open all the same.
      () => current && setDrawings('none'),
    );
    return () => {
      current = false;
    };
  }, [api, version]);

  if (drawings === null) return null;
  const missing = drawings === 'none' || drawings.length === 0;
  const free = drawings === 'none' ? [] : drawings.filter((drawing) => !drawing.used);
  const pick = free.find((drawing) => drawing.drawingRef === chosen) ?? free[0];

  return (
    <form
      className="flex max-w-md flex-col gap-3 rounded-lg border border-border bg-card p-4"
      aria-label={t('drawn.title')}
      onSubmit={(event) => {
        event.preventDefault();
        if (!pick) return;
        onCreate({
          drawingRef: pick.drawingRef,
          name: name.trim() || pick.drawingRef,
          caption: caption.trim(),
        });
      }}
    >
      <Heading>{t('drawn.title')}</Heading>
      {!pick ? (
        <p className="text-sm text-foreground-secondary">
          {missing ? t('drawn.noPack') : t('drawn.none')}
        </p>
      ) : (
        <>
          <p className="text-sm text-foreground-secondary">{t('drawn.intro')}</p>
          <div className="flex flex-col gap-1">
            <Label htmlFor={ids[0]}>{t('drawn.drawing')}</Label>
            <select
              id={ids[0]}
              value={pick.drawingRef}
              disabled={busy}
              onChange={(event) => setChosen(event.target.value)}
              className="h-11 rounded-md border border-input bg-background px-3 text-base text-foreground"
            >
              {free.map((drawing) => (
                <option key={drawing.drawingRef} value={drawing.drawingRef}>
                  {drawing.drawingRef}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={ids[1]}>{t('drawn.name')}</Label>
            <Input
              id={ids[1]}
              value={name}
              disabled={busy}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={ids[2]}>{t('drawn.caption')}</Label>
            <Input
              id={ids[2]}
              value={caption}
              disabled={busy}
              onChange={(event) => setCaption(event.target.value)}
            />
          </div>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        {pick && (
          <Button type="submit" size="touch" disabled={busy}>
            {t('drawn.add')}
          </Button>
        )}
        <Cancel onClick={onCancel} />
      </div>
    </form>
  );
}

/** Which add form is open, and for which dungeon. One at a time wherever it is offered. */
export interface Adding {
  dungeonId: string;
  kind: 'picture' | 'drawn';
}

export interface AddMapFormProps extends Adding {
  /** Changes whenever the maps do. */
  version: string;
  api: Api;
  busy: boolean;
  act(action: () => Promise<unknown>): Promise<void>;
  onAdded(mapId: string): void;
  onCancel(): void;
}

/** The form that adds a map of either kind to one dungeon. A refusal leaves it as it was typed. */
export function AddMapForm({
  dungeonId,
  kind,
  version,
  api,
  busy,
  act,
  onAdded,
  onCancel,
}: AddMapFormProps) {
  const add = (create: () => Promise<string>) => void act(async () => onAdded(await create()));
  if (kind === 'picture') {
    return (
      <AddPictureMap
        busy={busy}
        onCancel={onCancel}
        onUpload={({ file, name, caption }) =>
          add(() => api.uploadMap({ bytes: file, name, dungeonId, caption: caption || undefined }))
        }
      />
    );
  }
  return (
    <AddDrawnMap
      api={api}
      busy={busy}
      version={version}
      onCancel={onCancel}
      onCreate={({ drawingRef, name, caption }) =>
        add(() =>
          api.createDrawnMap({ drawingRef, name, dungeonId, caption: caption || undefined }),
        )
      }
    />
  );
}
