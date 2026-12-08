// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ApiError, type Api } from '@innboard/client';
import type { GmHandout, GmHandoutsModule } from '@innboard/contracts';
import { MAX_IMAGE_BYTES } from '@innboard/domain';
import { HandoutsScreen } from '../src/HandoutsScreen.js';
import { fakeApi, withLocale } from './support/testing.js';

afterEach(cleanup);

const picture = (over: Partial<GmHandout> = {}): GmHandout => ({
  id: 'p-1',
  title: 'The garrison',
  description: 'Seen from the hill.',
  gmNotes: 'Forty soldiers.',
  contentType: 'IMAGE',
  status: 'DRAFT',
  document: null,
  grantedTo: [],
  shownOn: [],
  image: { url: '/api/v1/handouts/p-1/image?k=0123456789ab', width: 210, height: 140 },
  createdAt: '2026-11-25T10:00:00.000Z',
  updatedAt: '2026-11-25T10:00:00.000Z',
  ...over,
});

function open(
  props: {
    handouts?: GmHandoutsModule | null;
    api?: Partial<Record<keyof Api, unknown>>;
    error?: ApiError | null;
    locale?: 'en' | 'it';
  } = {},
) {
  const act = vi.fn(async (action: () => Promise<unknown>) => void (await action()));
  const page = render(
    withLocale(
      props.locale ?? 'en',
      <HandoutsScreen
        layout="pane"
        handouts={props.handouts === undefined ? { handouts: [picture()] } : props.handouts}
        characters={null}
        devices={null}
        api={fakeApi(props.api)}
        busy={false}
        act={act}
        error={props.error ?? null}
      />,
    ),
  );
  return { ...page, act };
}

const field = (name: string | RegExp) => screen.getByLabelText(name);
const type = (name: string | RegExp, value: string) =>
  fireEvent.change(field(name), { target: { value } });
const png = (name = 'garrison.png') =>
  new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], name, { type: 'image/png' });
/** A file that claims to be over the limit without allocating it. */
const huge = () => {
  const file = png('huge.png');
  Object.defineProperty(file, 'size', { value: MAX_IMAGE_BYTES + 1 });
  return file;
};
const choose = (name: string | RegExp, file: File) =>
  fireEvent.change(field(name), { target: { files: [file] } });

describe('picture handouts in the Handouts screen', () => {
  it('lists a picture with its size, next to the documents', () => {
    open({ handouts: { handouts: [picture()] } });
    const row = screen.getByTestId('handout-row');
    expect(row.textContent).toContain('The garrison');
    expect(row.textContent).toContain('210 × 140 px');
    expect(row.textContent).toContain('Draft');
  });

  it('uploads a picture with the title typed, and opens it for editing, filled in, once the snapshot brings it', async () => {
    const createPictureHandout = vi.fn(async () => 'p-1');
    const api = fakeApi({ createPictureHandout });
    const act = vi.fn(async (action: () => Promise<unknown>) => void (await action()));
    const screenWith = (handouts: GmHandoutsModule) =>
      withLocale(
        'en',
        <HandoutsScreen
          handouts={handouts}
          characters={null}
          devices={null}
          api={api}
          busy={false}
          act={act}
          error={null}
        />,
      );
    const page = render(screenWith({ handouts: [] }));
    fireEvent.click(screen.getByRole('button', { name: 'New picture' }));
    type('Title', 'The garrison');
    const file = png();
    choose('Picture (PNG or JPEG)', file);
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));

    await vi.waitFor(() => expect(createPictureHandout).toHaveBeenCalledTimes(1));
    expect(createPictureHandout).toHaveBeenCalledWith({ title: 'The garrison', bytes: file });
    // Until the snapshot brings the handout there is nothing to edit: no empty editor to type into by mistake.
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();

    page.rerender(screenWith({ handouts: [picture()] }));
    expect(await screen.findByRole('button', { name: 'Save' })).toBeTruthy();
    expect((field('Title') as HTMLInputElement).value).toBe('The garrison');
    expect(screen.getByTestId('handout-preview')).toBeTruthy();
  });

  it('names the handout after the file when no title is typed', async () => {
    const createPictureHandout = vi.fn(async () => 'p-new');
    open({ handouts: { handouts: [] }, api: { createPictureHandout } });
    fireEvent.click(screen.getByRole('button', { name: 'New picture' }));
    const file = png('The old bridge.png');
    choose('Picture (PNG or JPEG)', file);
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    await vi.waitFor(() => expect(createPictureHandout).toHaveBeenCalledTimes(1));
    expect(createPictureHandout).toHaveBeenCalledWith({ title: 'The old bridge', bytes: file });
  });

  it('says the limit before sending a file that is too large, and sends nothing', () => {
    const createPictureHandout = vi.fn(async () => 'p-new');
    open({ handouts: { handouts: [] }, api: { createPictureHandout } });
    fireEvent.click(screen.getByRole('button', { name: 'New picture' }));
    // The limit is stated up front, where the file is chosen.
    expect(screen.getByText('PNG or JPEG, up to 30 MB.')).toBeTruthy();
    choose('Picture (PNG or JPEG)', huge());
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    expect(screen.getByRole('alert').textContent).toBe(
      'That file is over 30 MB. Choose a smaller one.',
    );
    expect(createPictureHandout).not.toHaveBeenCalled();
  });

  it('asks for a file when none is chosen, and says it in Italian too', () => {
    const createPictureHandout = vi.fn(async () => 'p-new');
    open({ handouts: { handouts: [] }, api: { createPictureHandout }, locale: 'it' });
    fireEvent.click(screen.getByRole('button', { name: 'Nuova immagine' }));
    fireEvent.click(screen.getByRole('button', { name: 'Carica' }));
    expect(screen.getByRole('alert').textContent).toBe("Scegli prima un'immagine.");
    choose('Immagine (PNG o JPEG)', huge());
    fireEvent.click(screen.getByRole('button', { name: 'Carica' }));
    expect(screen.getByRole('alert').textContent).toBe(
      'Il file supera i 30 MB. Scegline uno più piccolo.',
    );
    expect(createPictureHandout).not.toHaveBeenCalled();
  });

  it('marks the title field when the server refuses the upload’s title', () => {
    const screenWith = (error: ApiError | null) =>
      withLocale(
        'en',
        <HandoutsScreen
          handouts={{ handouts: [] }}
          characters={null}
          devices={null}
          api={fakeApi()}
          busy={false}
          act={vi.fn()}
          error={error}
        />,
      );
    const page = render(screenWith(null));
    fireEvent.click(screen.getByRole('button', { name: 'New picture' }));
    expect(field('Title').getAttribute('aria-invalid')).toBeNull();
    page.rerender(
      screenWith(
        new ApiError(400, 'VALIDATION_ERROR', [
          { field: 'title', code: 'TOO_LONG', params: { max: 80 } },
        ]),
      ),
    );
    expect(field('Title').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText(/80/)).toBeTruthy();
  });

  it('edits a picture handout: a preview, no document fields, and Save sends only what a picture has', async () => {
    const patchHandout = vi.fn(async () => undefined);
    const { container } = open({ api: { patchHandout } });
    fireEvent.click(
      within(screen.getByTestId('handout-row')).getByRole('button', { name: 'Edit' }),
    );

    const preview = container.querySelector(
      'img[data-testid="handout-preview"]',
    ) as HTMLImageElement;
    expect(preview.getAttribute('src')).toBe('/api/v1/handouts/p-1/image?k=0123456789ab');
    expect(preview.getAttribute('alt')).toBe('Preview of “The garrison”');
    expect(screen.queryByLabelText('Heading')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add a section' })).toBeNull();
    expect((field('Title') as HTMLInputElement).value).toBe('The garrison');
    expect((field('Description') as HTMLTextAreaElement).value).toBe('Seen from the hill.');
    expect((field('GM notes') as HTMLTextAreaElement).value).toBe('Forty soldiers.');

    type('Title', 'The north garrison');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(patchHandout).toHaveBeenCalledTimes(1));
    // No `document`: the server refuses one on a picture.
    expect(patchHandout).toHaveBeenCalledWith('p-1', {
      title: 'The north garrison',
      description: 'Seen from the hill.',
      gmNotes: 'Forty soldiers.',
    });
  });

  it('replaces the picture, and checks the size before sending', async () => {
    const replaceHandoutImage = vi.fn(async () => undefined);
    open({ api: { replaceHandoutImage } });
    fireEvent.click(
      within(screen.getByTestId('handout-row')).getByRole('button', { name: 'Edit' }),
    );

    choose('Replace the picture', huge());
    expect(screen.getByRole('alert').textContent).toBe(
      'That file is over 30 MB. Choose a smaller one.',
    );
    expect(replaceHandoutImage).not.toHaveBeenCalled();

    const file = png('new.png');
    choose('Replace the picture', file);
    await vi.waitFor(() => expect(replaceHandoutImage).toHaveBeenCalledWith('p-1', file));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a document handout has no preview and nothing to replace', () => {
    const document: GmHandout = {
      ...picture({ id: 'd-1', title: 'Card' }),
      contentType: 'DOCUMENT',
      image: null,
      document: { heading: 'Oswin', subtitle: '', sections: [], quote: '' },
    };
    const { container } = open({ handouts: { handouts: [document] } });
    fireEvent.click(
      within(screen.getByTestId('handout-row')).getByRole('button', { name: 'Edit' }),
    );
    expect(container.querySelector('img')).toBeNull();
    expect(screen.queryByLabelText('Replace the picture')).toBeNull();
    expect(field('Heading')).toBeTruthy();
  });

  it('shows a title that looks like markup as text', () => {
    const { container } = open({
      handouts: { handouts: [picture({ title: '<b>bold</b><img src=x>' })] },
    });
    expect(screen.getByTestId('handout-row').textContent).toContain('<b>bold</b><img src=x>');
    expect(container.querySelector('b, img')).toBeNull();
  });
});
