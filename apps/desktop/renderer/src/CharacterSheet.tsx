import { useEffect, useId, useState } from 'react';
import type { GmCharacter, GmHandout, QrData } from '@innboard/contracts';
import { useTranslation } from '@innboard/i18n/react';
import { Badge, Button, Input, Label, QrCode } from '@innboard/ui';
import { MAX_IMAGE_BYTES } from '@innboard/domain';
import { ConfirmButton } from './ConfirmButton.js';
import type { StudioActions } from './StudioSheet.js';
import { formatRemaining } from './time.js';

/** The sheet of a character not made yet: a name, and the button that makes it. */
export function NewCharacter({
  made,
  api,
  busy,
  act,
  onMade,
}: StudioActions & {
  /** It was made and its snapshot is on the way: a second press must not make a second one. */
  made: boolean;
  onMade(id: string): void;
}) {
  const { t } = useTranslation('tokens');
  const id = useId();
  const [name, setName] = useState('');
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim() && !made) void act(() => api.createCharacter(name.trim()).then(onMade));
      }}
    >
      <div className="flex flex-col gap-1">
        <Label htmlFor={id}>{t('characters.name')}</Label>
        <Input
          id={id}
          value={name}
          disabled={busy || made}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <Button type="submit" size="touch" disabled={busy || made || !name.trim()}>
        {t('characters.create')}
      </Button>
    </form>
  );
}

function CharacterName({ character, api, busy, act }: StudioActions & { character: GmCharacter }) {
  const { t } = useTranslation('tokens');
  const id = useId();
  const [name, setName] = useState(character.name);
  // The name the server saved replaces what is in the field.
  const [seen, setSeen] = useState(character.name);
  if (seen !== character.name) {
    setSeen(character.name);
    setName(character.name);
  }
  const next = name.trim();
  const unchanged = next === '' || next === character.name;
  return (
    <form
      className="flex items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!unchanged) void act(() => api.renameCharacter(character.id, next));
      }}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <Label htmlFor={id}>{t('characters.name')}</Label>
        <Input id={id} value={name} disabled={busy} onChange={(e) => setName(e.target.value)} />
      </div>
      <Button type="submit" size="touch" disabled={busy || unchanged}>
        {t('characters.save')}
      </Button>
    </form>
  );
}

/** The character's face: the picture the server kept (square, small), or the initial; upload, replace or remove. */
function CharacterPortrait({
  character,
  api,
  busy,
  act,
}: StudioActions & { character: GmCharacter }) {
  const { t } = useTranslation('tokens');
  const id = useId();
  const [problem, setProblem] = useState<string | null>(null);
  const [initial = ''] = character.name.trim();
  return (
    <section className="flex flex-col items-start gap-2" data-testid="character-portrait">
      <h3 className="font-semibold">{t('characters.portrait.title')}</h3>
      {character.portrait ? (
        <img
          src={character.portrait}
          alt={t('characters.portrait.alt', { name: character.name })}
          className="size-24 rounded-md border border-border object-cover"
        />
      ) : (
        <span
          aria-hidden="true"
          className="flex size-24 items-center justify-center rounded-md border border-border bg-secondary text-4xl font-semibold text-secondary-foreground"
        >
          {initial.toLocaleUpperCase()}
        </span>
      )}
      <Label htmlFor={id}>
        {character.portrait ? t('characters.portrait.replace') : t('characters.portrait.upload')}
      </Label>
      <Input
        id={id}
        type="file"
        accept="image/png,image/jpeg"
        disabled={busy}
        aria-describedby={`${id}-help`}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (!file) return;
          if (file.size > MAX_IMAGE_BYTES)
            return setProblem(
              t('characters.portrait.tooBig', {
                limit: Math.round(MAX_IMAGE_BYTES / (1024 * 1024)),
              }),
            );
          setProblem(null);
          void act(() => api.setCharacterPortrait(character.id, file));
        }}
      />
      <p id={`${id}-help`} className="text-sm text-foreground-secondary">
        {t('characters.portrait.help')}
      </p>
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
      {character.portrait && (
        <Button
          size="touch"
          variant="outline"
          disabled={busy}
          onClick={() => void act(() => api.removeCharacterPortrait(character.id))}
        >
          {t('characters.portrait.remove')}
        </Button>
      )}
    </section>
  );
}

/** The code that turns a phone into this character's. It is on screen only while a session runs. */
function CharacterQr({
  character,
  sessionOpen,
  api,
  busy,
  act,
}: StudioActions & { character: GmCharacter; sessionOpen: boolean }) {
  const { t } = useTranslation('tokens');
  const [shown, setShown] = useState<{ qr: QrData; expiresAt: string | undefined } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!shown) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [shown]);
  // A code of a session that ended is of no use to the next one.
  if (!sessionOpen && shown) setShown(null);

  const left = shown?.expiresAt ? Date.parse(shown.expiresAt) - now : null;
  const expired = left !== null && left <= 0;

  return (
    <div className="flex flex-col items-start gap-2">
      <Button
        size="touch"
        variant="outline"
        disabled={!sessionOpen || busy}
        onClick={() =>
          void act(() =>
            api.characterQr(character.id).then((data) => {
              setNow(Date.now());
              setShown({ qr: data.qr, expiresAt: data.expiresAt });
            }),
          )
        }
      >
        {t('characters.qr')}
      </Button>
      {!sessionOpen && (
        <p className="text-sm text-foreground-secondary">{t('characters.needSession')}</p>
      )}
      {shown && (
        <div className="flex flex-col items-start gap-2" data-testid="character-qr">
          {!expired && (
            <>
              <QrCode
                className="w-48"
                size={shown.qr.size}
                path={shown.qr.path}
                label={t('characters.qrAlt', { name: character.name })}
              />
              <p className="text-sm text-foreground-secondary">
                {t('characters.qrHelp', { name: character.name })}
              </p>
              {left !== null && (
                <p className="text-sm tabular-nums">
                  {t('characters.qrExpires', { time: formatRemaining(left) })}
                </p>
              )}
            </>
          )}
          {expired && <p className="text-sm text-warning">{t('characters.qrExpired')}</p>}
          <Button size="touch" variant="outline" onClick={() => setShown(null)}>
            {t('characters.qrHide')}
          </Button>
        </div>
      )}
    </div>
  );
}

/** A character's editor: its name, the phone that holds it, its QR code, its handouts, and delete. */
export function CharacterEditor({
  character,
  handouts,
  sessionOpen,
  onDeleted,
  api,
  busy,
  act,
}: StudioActions & {
  character: GmCharacter;
  /** The handouts granted to this character. */
  handouts: readonly GmHandout[];
  sessionOpen: boolean;
  onDeleted(): void;
}) {
  const { t } = useTranslation('tokens');
  const holder = character.heldBy;
  const actions = { api, busy, act };
  return (
    <div className="flex flex-col gap-6">
      <CharacterName character={character} {...actions} />
      <CharacterPortrait character={character} {...actions} />
      <section className="flex flex-col items-start gap-2">
        <h3 className="font-semibold">{t('characters.phoneTitle')}</h3>
        {holder ? (
          <>
            <p>
              {holder.label
                ? t('characters.heldByLabelled', { id: holder.shortId, label: holder.label })
                : t('characters.heldBy', { id: holder.shortId })}
            </p>
            <p className="text-sm text-foreground-secondary">{t('characters.freeHelp')}</p>
            <Button
              size="touch"
              variant="outline"
              disabled={busy}
              onClick={() => void act(() => api.freeDeviceCharacter(holder.deviceId))}
            >
              {t('characters.free')}
            </Button>
          </>
        ) : (
          <p className="text-sm text-foreground-secondary">
            {t('characters.nobody', { name: character.name })}
          </p>
        )}
        <CharacterQr character={character} sessionOpen={sessionOpen} {...actions} />
      </section>
      <section className="flex flex-col gap-2">
        <h3 className="font-semibold">{t('characters.handoutsTitle')}</h3>
        {handouts.length === 0 && (
          <p className="text-sm text-foreground-secondary">
            {t('characters.handouts', { count: 0 })}
          </p>
        )}
        <ul className="flex flex-col gap-2">
          {handouts.map((handout) => (
            <li key={handout.id} className="flex items-center justify-between gap-2">
              <span className="min-w-0 break-words">{handout.title}</span>
              <Badge variant={handout.status === 'PUBLISHED' ? 'success' : 'outline'}>
                {t(`handoutStatus.${handout.status}`)}
              </Badge>
            </li>
          ))}
        </ul>
      </section>
      <div className="border-t border-border pt-4">
        <ConfirmButton
          label={t('characters.delete')}
          question={t('characters.deleteQuestion', { name: character.name })}
          disabled={busy}
          onConfirm={() => void act(() => api.deleteCharacter(character.id).then(onDeleted))}
        />
      </div>
    </div>
  );
}
