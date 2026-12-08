import { useId, useState, type ChangeEvent } from 'react';
import type { HandoutImage } from '@innboard/contracts';
import { MAX_IMAGE_BYTES } from '@innboard/domain';
import { useTranslation } from '@innboard/i18n/react';
import { Button, Input, Label } from '@innboard/ui';

/** The picture limit in the unit the GM reads it in. */
const LIMIT_MB = Math.round(MAX_IMAGE_BYTES / (1024 * 1024));
const IMAGE_TYPES = 'image/png,image/jpeg';
const withoutExtension = (fileName: string) => fileName.replace(/\.[^.]+$/, '');

/**
 * What the GM sees of a picture handout: the picture itself, from the gated route (the console is the GM's, so the
 * server hands it over). Its address carries a fingerprint, so a replaced picture is fetched again.
 */
export function PicturePreview({ image, title }: { image: HandoutImage; title: string }) {
  const { t } = useTranslation('handouts');
  return (
    <img
      src={image.url}
      alt={t('editor.previewAlt', { title })}
      width={image.width}
      height={image.height}
      data-testid="handout-preview"
      className="h-auto max-h-96 w-auto max-w-full rounded-md border border-border object-contain"
    />
  );
}

/** Hands over a chosen file at once, unless it is over the limit: then `problem` says so. */
function useReplacement(onFile: (file: File) => void) {
  const { t } = useTranslation('handouts');
  const [problem, setProblem] = useState<string | null>(null);
  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > MAX_IMAGE_BYTES) return setProblem(t('upload.tooBig', { limit: LIMIT_MB }));
    setProblem(null);
    onFile(file);
  };
  return { problem, onChange };
}

/** The in-place editor's picture: tapping it chooses another one. */
export function TapToReplace({
  image,
  title,
  busy,
  onFile,
}: {
  image: HandoutImage;
  title: string;
  busy: boolean;
  onFile(file: File): void;
}) {
  const { t } = useTranslation('handouts');
  const id = useId();
  const { problem, onChange } = useReplacement(onFile);
  return (
    <div className="flex flex-col gap-1">
      <label className="flex min-h-11 cursor-pointer justify-center rounded-md focus-within:ring-2 focus-within:ring-ring">
        <PicturePreview image={image} title={title} />
        <input
          type="file"
          accept={IMAGE_TYPES}
          disabled={busy}
          className="sr-only"
          aria-label={t('editor.replace')}
          aria-describedby={`${id}-help`}
          onChange={onChange}
        />
      </label>
      <p id={`${id}-help`} className="text-sm text-foreground-secondary">
        {t('inPlace.replaceTap')} {t('upload.fileHelp', { limit: LIMIT_MB })}
      </p>
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
    </div>
  );
}

/** A file input that hands over the file as soon as it is chosen, unless it is over the limit: then it says so. */
export function ReplacePicture({ busy, onFile }: { busy: boolean; onFile(file: File): void }) {
  const { t } = useTranslation('handouts');
  const id = useId();
  const { problem, onChange } = useReplacement(onFile);
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>{t('editor.replace')}</Label>
      <Input
        id={id}
        type="file"
        accept={IMAGE_TYPES}
        disabled={busy}
        aria-describedby={`${id}-help`}
        onChange={onChange}
      />
      <p id={`${id}-help`} className="text-sm text-foreground-secondary">
        {t('editor.replaceHelp')} {t('upload.fileHelp', { limit: LIMIT_MB })}
      </p>
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
    </div>
  );
}

/**
 * The form that makes a picture handout: a title (the file's name when left empty) and a PNG or JPEG. The size is
 * checked here, before anything is sent, and the limit is stated where the file is chosen.
 */
export function PictureUpload({
  busy,
  titleProblem,
  onUpload,
  onClose,
}: {
  busy: boolean;
  /** The server's reason for refusing the title, already in the GM's language. */
  titleProblem: string | undefined;
  onUpload(input: { title: string; file: File }): void;
  onClose(): void;
}) {
  const { t } = useTranslation('handouts');
  const [titleId, fileId] = [useId(), useId()];
  const [title, setTitle] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const submit = () => {
    if (!file) return setProblem(t('upload.chooseFile'));
    if (file.size > MAX_IMAGE_BYTES) return setProblem(t('upload.tooBig', { limit: LIMIT_MB }));
    setProblem(null);
    onUpload({ title: title.trim() === '' ? withoutExtension(file.name) : title, file });
  };

  return (
    <form
      className="flex flex-col gap-4"
      data-testid="picture-upload"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <h2 className="text-2xl font-semibold">{t('upload.title')}</h2>
      <div className="flex flex-col gap-1">
        <Label htmlFor={titleId}>{t('editor.title')}</Label>
        <Input
          id={titleId}
          value={title}
          disabled={busy}
          aria-invalid={titleProblem ? true : undefined}
          aria-describedby={`${titleId}-help`}
          onChange={(event) => setTitle(event.target.value)}
        />
        <p id={`${titleId}-help`} className="text-sm text-foreground-secondary">
          {t('upload.titleHelp')}
        </p>
        {titleProblem && <p className="text-sm text-destructive">{titleProblem}</p>}
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={fileId}>{t('upload.file')}</Label>
        <Input
          id={fileId}
          type="file"
          accept={IMAGE_TYPES}
          disabled={busy}
          aria-describedby={`${fileId}-help`}
          onChange={(event) => {
            setFile(event.target.files?.[0] ?? null);
            setProblem(null);
          }}
        />
        <p id={`${fileId}-help`} className="text-sm text-foreground-secondary">
          {t('upload.fileHelp', { limit: LIMIT_MB })}
        </p>
      </div>
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="touch" disabled={busy}>
          {t('upload.submit')}
        </Button>
        <Button type="button" size="touch" variant="outline" onClick={onClose}>
          {t('editor.close')}
        </Button>
      </div>
    </form>
  );
}
