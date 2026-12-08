import { useId, useState } from 'react';
import type { GmTokenDefinition } from '@innboard/contracts';
import { useTranslation } from '@innboard/i18n/react';
import { Button, Input, Label } from '@innboard/ui';
import { Check } from './Check.js';
import { ConfirmButton } from './ConfirmButton.js';
import type { StudioActions } from './StudioSheet.js';
import { TokenChip } from './TokenChip.js';

interface Draft {
  name: string;
  glyph: string;
  color: string;
  nameOnTv: boolean;
}

function TokenFields({
  draft,
  disabled,
  onChange,
  showNameOnTv = true,
}: {
  draft: Draft;
  disabled: boolean;
  onChange(next: Draft): void;
  /** A player character's token is named by its character: it has no switch. */
  showNameOnTv?: boolean;
}) {
  const { t } = useTranslation('tokens');
  const ids = [useId(), useId(), useId()] as const;
  return (
    <>
      <div className="flex flex-col gap-1">
        <Label htmlFor={ids[0]}>{t('definitions.name')}</Label>
        <Input
          id={ids[0]}
          value={draft.name}
          disabled={disabled}
          onChange={(e) => onChange({ ...draft, name: e.target.value })}
        />
      </div>
      <div className="flex flex-wrap gap-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor={ids[1]}>{t('definitions.glyph')}</Label>
          <Input
            id={ids[1]}
            className="w-24"
            maxLength={3}
            value={draft.glyph}
            disabled={disabled}
            onChange={(e) => onChange({ ...draft, glyph: e.target.value })}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor={ids[2]}>{t('definitions.color')}</Label>
          <input
            id={ids[2]}
            type="color"
            value={draft.color}
            disabled={disabled}
            onChange={(e) => onChange({ ...draft, color: e.target.value })}
            className="h-11 w-16 rounded-md border border-input bg-background"
          />
        </div>
      </div>
      {showNameOnTv && (
        <div className="flex flex-col">
          <Check
            label={t('definitions.nameOnTv')}
            checked={draft.nameOnTv}
            disabled={disabled}
            onChange={(nameOnTv) => onChange({ ...draft, nameOnTv })}
          />
          <p className="text-sm text-foreground-secondary">{t('definitions.nameOnTvHelp')}</p>
        </div>
      )}
    </>
  );
}

/** The sheet of a token not made yet. */
export function NewToken({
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
  const [draft, setDraft] = useState<Draft>({
    name: '',
    glyph: '',
    color: '#b23a3a',
    nameOnTv: false,
  });
  const name = draft.name.trim();
  const glyph = draft.glyph.trim();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!name || made) return;
        // No letter typed: leave it out, and the server uses the first letter of the name.
        void act(() =>
          api
            .createTokenDefinition({
              name,
              color: draft.color,
              ...(glyph ? { glyph } : {}),
              ...(draft.nameOnTv ? { nameOnTv: true } : {}),
            })
            .then(onMade),
        );
      }}
    >
      <TokenFields draft={draft} disabled={busy || made} onChange={setDraft} />
      <Button type="submit" size="touch" disabled={busy || made || !name}>
        {t('definitions.create')}
      </Button>
    </form>
  );
}

/** A token's editor: its name, letter and colour, and delete. */
export function TokenEditor({
  definition,
  onDeleted,
  api,
  busy,
  act,
}: StudioActions & { definition: GmTokenDefinition; onDeleted(): void }) {
  const { t } = useTranslation('tokens');
  const saved = {
    name: definition.name,
    glyph: definition.glyph,
    color: definition.color,
    nameOnTv: definition.nameOnTv,
  };
  const [draft, setDraft] = useState<Draft>(saved);
  // What the server saved replaces what is in the fields; a placement elsewhere leaves the typing alone.
  const [seen, setSeen] = useState<Draft>(saved);
  if (
    seen.name !== saved.name ||
    seen.glyph !== saved.glyph ||
    seen.color !== saved.color ||
    seen.nameOnTv !== saved.nameOnTv
  ) {
    setSeen(saved);
    setDraft(saved);
  }

  const name = draft.name.trim();
  const glyph = draft.glyph.trim();
  const patch = {
    ...(name !== saved.name ? { name } : {}),
    ...(glyph !== saved.glyph ? { glyph } : {}),
    ...(draft.color !== saved.color ? { color: draft.color } : {}),
    ...(draft.nameOnTv !== saved.nameOnTv ? { nameOnTv: draft.nameOnTv } : {}),
  };
  const ready = name !== '' && glyph !== '' && Object.keys(patch).length > 0;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-4">
        <TokenChip look={{ glyph, color: draft.color }} size="large" />
        <p className="text-sm text-foreground-secondary">
          {t('definitions.placed', { count: definition.placed })}
        </p>
      </div>
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (ready) void act(() => api.patchTokenDefinition(definition.id, patch));
        }}
      >
        <TokenFields
          draft={draft}
          disabled={busy}
          onChange={setDraft}
          showNameOnTv={definition.characterId === null}
        />
        <Button type="submit" size="touch" disabled={busy || !ready}>
          {t('definitions.save')}
        </Button>
      </form>
      <div className="border-t border-border pt-4">
        <ConfirmButton
          label={t('definitions.delete')}
          question={t('definitions.deleteQuestion', {
            name: definition.name,
            count: definition.placed,
          })}
          disabled={busy}
          onConfirm={() => void act(() => api.deleteTokenDefinition(definition.id).then(onDeleted))}
        />
      </div>
    </div>
  );
}
