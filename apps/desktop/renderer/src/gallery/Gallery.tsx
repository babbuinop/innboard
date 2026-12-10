import type { ReactNode } from 'react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  HandoutDocument,
  HandoutPicture,
  Input,
  Label,
  MerlinHat,
  QrCode,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  type BadgeProps,
  type ButtonProps,
} from '@innboard/ui';
import { createI18n } from '@innboard/i18n';
import { I18nextProvider } from '@innboard/i18n/react';
import { TourOverlay } from '../Tour.js';

/** The tour's text is the console's, so its look reads the catalogs. */
const TOUR_I18N = createI18n('en');

/*
 * The dev gallery (docs/guides/design-workflow.md): every `packages/ui` component and the states the demo campaign
 * never shows, under the variant and theme the address picks. Dev only, so its sample text is not in the catalogs.
 * MapStage is left out: it needs WebGL and a map, and is seen live on the demo campaign.
 */

/** Static class names, so Tailwind finds them. */
const SWATCHES = [
  ['background', 'bg-background'],
  ['foreground', 'bg-foreground'],
  ['foreground-secondary', 'bg-foreground-secondary'],
  ['muted-foreground', 'bg-muted-foreground'],
  ['card', 'bg-card'],
  ['secondary', 'bg-secondary'],
  ['muted', 'bg-muted'],
  ['popover', 'bg-popover'],
  ['border', 'bg-border'],
  ['input', 'bg-input'],
  ['primary', 'bg-primary'],
  ['primary-hover', 'bg-primary-hover'],
  ['primary-foreground', 'bg-primary-foreground'],
  ['accent', 'bg-accent'],
  ['ring', 'bg-ring'],
  ['destructive', 'bg-destructive'],
  ['success', 'bg-success'],
  ['warning', 'bg-warning'],
  ['info', 'bg-info'],
] as const;

const TYPE_SCALE = ['text-sm', 'text-base', 'text-lg', 'text-xl', 'text-3xl', 'text-6xl'] as const;

const BUTTON_VARIANTS: ReadonlyArray<NonNullable<ButtonProps['variant']>> = [
  'default',
  'secondary',
  'outline',
  'ghost',
  'destructive',
];
const BUTTON_SIZES: ReadonlyArray<NonNullable<ButtonProps['size']>> = [
  'sm',
  'default',
  'lg',
  'touch',
];
const BADGE_VARIANTS: ReadonlyArray<NonNullable<BadgeProps['variant']>> = [
  'default',
  'secondary',
  'outline',
  'success',
  'warning',
];

const HAT_SIZES = [24, 44, 96] as const;

const LOOKS = [
  ['Dark', '?theme=dark'],
  ['Light', '?theme=light'],
  ['Sheet open', '?open=sheet'],
  ['Tour step', '?open=tour'],
] as const;

const LETTER = {
  heading: 'A letter, sealed',
  subtitle: 'Found under the floorboards',
  sections: [
    { label: 'From', text: 'The keeper of the old lighthouse' },
    { label: 'To', text: 'Whoever finds the lamp still burning' },
  ],
  quote: 'Keep the wick trimmed, and the door shut after dark.',
};

/** A placeholder picture, drawn here so the gallery needs no file. */
const PICTURE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500"><rect width="800" height="500" fill="#6b5b45"/><circle cx="400" cy="250" r="140" fill="#c6a66b"/></svg>',
)}`;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 border-t border-border py-8">
      <h2 className="text-xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Row({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-3">{children}</div>;
}

export interface GalleryProps {
  /** `?open=sheet` shows the sheet already open, `?open=tour` a tour step, so each can be screenshot from one address. */
  open?: string | null;
}

export function Gallery({ open = null }: GalleryProps) {
  return (
    <main className="mx-auto flex max-w-6xl flex-col px-6 py-8">
      <header className="flex flex-wrap items-center justify-between gap-3 pb-6">
        <h1 className="text-3xl font-semibold">Gallery</h1>
        <nav className="flex flex-wrap gap-2">
          {LOOKS.map(([label, href]) => (
            <Button key={href} asChild variant="outline" size="touch">
              <a href={href}>{label}</a>
            </Button>
          ))}
        </nav>
      </header>
      {open === 'tour' && (
        // The tour's text is the console's, so this one look reads the catalogs.
        <I18nextProvider i18n={TOUR_I18N}>
          <TourOverlay
            step={{ id: 'start', anchor: 'gallery-hat' }}
            index={7}
            count={13}
            waiting
            onBack={() => undefined}
            onNext={() => undefined}
            onSkip={() => undefined}
          />
        </I18nextProvider>
      )}

      <Section title="Merlin's hat">
        <Row>
          <div
            id="merlin-hat"
            data-tour="gallery-hat"
            className="flex items-center gap-6 rounded-lg border border-border bg-card p-6"
          >
            {HAT_SIZES.map((size) => (
              <MerlinHat key={size} size={size} />
            ))}
            <Button variant="outline" size="touch" aria-label="Merlin" className="rounded-full">
              <MerlinHat size={32} />
            </Button>
          </div>
        </Row>
      </Section>

      <Section title="Colours">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {SWATCHES.map(([name, className]) => (
            <div key={name} className="flex flex-col gap-1">
              <div className={`h-14 rounded-md border border-border ${className}`} />
              <span className="text-sm text-foreground-secondary">{name}</span>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Type">
        {TYPE_SCALE.map((size) => (
          <p key={size} className={size}>
            {size}: The lamp is lit
          </p>
        ))}
        <p className="font-serif text-lg">font-serif: The lamp is lit</p>
        <p className="text-foreground-secondary">Secondary text</p>
        <p className="text-muted-foreground">Muted text</p>
      </Section>

      <Section title="Buttons">
        {BUTTON_VARIANTS.map((variant) => (
          <Row key={variant}>
            {BUTTON_SIZES.map((size) => (
              <Button key={size} variant={variant} size={size}>
                {variant} {size}
              </Button>
            ))}
            <Button variant={variant} disabled>
              disabled
            </Button>
          </Row>
        ))}
      </Section>

      <Section title="Badges">
        <Row>
          {BADGE_VARIANTS.map((variant) => (
            <Badge key={variant} variant={variant}>
              {variant}
            </Badge>
          ))}
        </Row>
      </Section>

      <Section title="Fields">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <Label htmlFor="g-empty">Empty</Label>
            <Input id="g-empty" placeholder="A placeholder" />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="g-filled">Filled</Label>
            <Input id="g-filled" defaultValue="The Sunken Archive" />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="g-disabled">Disabled</Label>
            <Input id="g-disabled" defaultValue="Cannot change" disabled />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="g-refused">Refused</Label>
            <Input
              id="g-refused"
              defaultValue="??"
              aria-invalid="true"
              aria-describedby="g-refused-why"
            />
            <p id="g-refused-why" className="text-sm text-destructive">
              A name needs at least one letter.
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:col-span-2">
            <Label htmlFor="g-notes">Textarea</Label>
            <Textarea id="g-notes" defaultValue="Notes for the evening." />
          </div>
        </div>
      </Section>

      <Section title="Tabs">
        <Tabs defaultValue="map" className="flex max-w-md flex-col gap-3">
          <TabsList>
            <TabsTrigger value="map">Map</TabsTrigger>
            <TabsTrigger value="grid">Grid</TabsTrigger>
            <TabsTrigger value="tokens" disabled>
              Tokens
            </TabsTrigger>
          </TabsList>
          <TabsContent value="map">The selected tab&apos;s content.</TabsContent>
          <TabsContent value="grid">The grid tab.</TabsContent>
        </Tabs>
      </Section>

      <Section title="Cards and states">
        <div className="grid gap-4 sm:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle>A card</CardTitle>
              <CardDescription>With a description</CardDescription>
            </CardHeader>
            <CardContent>Its content.</CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Empty</CardTitle>
              <CardDescription>No maps yet. Upload a picture or draw one.</CardDescription>
            </CardHeader>
            <CardContent>
              <Button size="touch">Upload a picture map</Button>
            </CardContent>
          </Card>
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-lg border border-destructive bg-card p-3"
          >
            <p className="text-sm">The server could not be reached.</p>
            <Button variant="outline" size="touch">
              Try again
            </Button>
          </div>
        </div>
      </Section>

      <Section title="Sheet">
        <Sheet defaultOpen={open === 'sheet'}>
          <SheetTrigger asChild>
            <Button variant="secondary" size="touch" className="self-start">
              Open the sheet
            </Button>
          </SheetTrigger>
          <SheetContent closeLabel="Close">
            <SheetHeader>
              <SheetTitle>A token</SheetTitle>
              <SheetDescription>Edited in a side sheet.</SheetDescription>
            </SheetHeader>
            <Label htmlFor="g-sheet-name">Name</Label>
            <Input id="g-sheet-name" defaultValue="Skeleton" />
            <Button size="touch">Save</Button>
          </SheetContent>
        </Sheet>
      </Section>

      <Section title="QR code">
        <QrCode size={180} path="/join?t=gallery" label="A join code" className="self-start" />
      </Section>

      <Section title="Handouts">
        <div className="grid gap-6 lg:grid-cols-2">
          <HandoutDocument title="The keeper's letter" document={LETTER} />
          <HandoutPicture
            title="The lamp"
            description="A picture handout."
            image={{ url: PICTURE, width: 800, height: 500 }}
            zoom={{ zoomIn: 'Zoom in', zoomOut: 'Zoom out', reset: 'Fit' }}
          />
        </div>
        <div className="rounded-lg border border-border p-6">
          <HandoutDocument title="The keeper's letter" document={LETTER} size="screen" />
        </div>
      </Section>
    </main>
  );
}
