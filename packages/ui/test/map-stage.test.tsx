// @vitest-environment jsdom
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import type { MapModel, MapView, MapViewOptions, MapViewState } from '@innboard/map-engine';
import { MapStage, type MapStageHandle } from '../src/components/map-stage.js';

afterEach(cleanup);

const model = (over: Partial<MapModel> = {}): MapModel => ({
  imageUrl: '/api/v1/maps/m1/image?k=abc',
  width: 700,
  height: 420,
  grid: { enabled: true, cellSize: 70, offsetX: 0, offsetY: 0 },
  columns: 10,
  rows: 6,
  covers: [],
  ...over,
});

/** A view that records what the stage asks of it, and lets the test play the rendering engine. */
function fakeEngine() {
  const views: Array<{
    options: MapViewOptions;
    calls: string[];
    maps: Array<MapModel | null>;
    destroyed: number;
    view: MapView;
  }> = [];
  const releases: Array<() => void> = [];
  const create = vi.fn(
    (_host: HTMLElement, options: MapViewOptions) =>
      new Promise<MapView>((resolve) => {
        const record = {
          options,
          calls: [] as string[],
          maps: [] as Array<MapModel | null>,
          destroyed: 0,
        } as (typeof views)[number];
        record.view = {
          setMap: (next) => void record.maps.push(next),
          setShowGrid: (show) => void record.calls.push(`grid:${show}`),
          setDrawing: (on) => void record.calls.push(`drawing:${on}`),
          setSelectedArea: (id) => void record.calls.push(`select:${id}`),
          fit: () => void record.calls.push('fit'),
          findOwn: () => void record.calls.push('findOwn'),
          setSpot: (square) =>
            void record.calls.push(square ? `spot:${square.column},${square.row}` : 'spot:none'),
          setLiftedToken: (id) => void record.calls.push(`lifted:${id}`),
          squareAt: (point) => ({ column: point.x, row: point.y }),
          holdMove: (id, square) =>
            void record.calls.push(`hold:${id}:${square.column},${square.row}`),
          state: 'empty',
          destroy: () => void (record.destroyed += 1),
        };
        views.push(record);
        releases.push(() => resolve(record.view));
      }),
  );
  return { create, views, release: (index = 0) => act(async () => releases[index]!()) };
}

describe('the map stage', () => {
  it('creates one view, gives it the map once it is ready, and removes it on the way out', async () => {
    const engine = fakeEngine();
    const { unmount } = render(
      <MapStage mode="table" map={model()} label="Map" create={engine.create} />,
    );
    expect(engine.create).toHaveBeenCalledTimes(1);
    expect(engine.views[0]!.options.mode).toBe('table');

    await engine.release();
    expect(engine.views[0]!.maps).toEqual([model()]);

    unmount();
    expect(engine.views[0]!.destroyed).toBe(1);
  });

  it('removes a view that finished starting after the stage was already gone (no leaked WebGL context)', async () => {
    const engine = fakeEngine();
    const { unmount } = render(
      <MapStage mode="table" map={model()} label="Map" create={engine.create} />,
    );
    unmount();
    await engine.release();
    expect(engine.views[0]!.destroyed).toBe(1);
    expect(engine.views[0]!.maps).toEqual([]); // and it was never given anything to draw
  });

  it('gives a new map to the same view, never builds a second one', async () => {
    const engine = fakeEngine();
    const { rerender } = render(
      <MapStage mode="table" map={model()} label="Map" create={engine.create} />,
    );
    await engine.release();
    rerender(
      <MapStage
        mode="table"
        map={model({ covers: [{ column: 1, row: 1, width: 2, height: 2 }] })}
        label="Map"
        create={engine.create}
      />,
    );
    rerender(<MapStage mode="table" map={null} label="Map" create={engine.create} />);
    expect(engine.create).toHaveBeenCalledTimes(1);
    expect(engine.views[0]!.maps.map((m) => m?.covers?.length ?? null)).toEqual([0, 1, null]);
  });

  it('applies the grid, drawing and selection settings as they stand when the view is ready, and as they change', async () => {
    const engine = fakeEngine();
    const { rerender } = render(
      <MapStage
        mode="gm"
        map={model()}
        label="Map"
        showGrid={false}
        drawing
        selectedAreaId="a1"
        create={engine.create}
      />,
    );
    await engine.release();
    expect(engine.views[0]!.calls.slice(0, 3)).toEqual(['grid:false', 'drawing:true', 'select:a1']);
    const ready = engine.views[0]!.calls.length;
    rerender(
      <MapStage
        mode="gm"
        map={model()}
        label="Map"
        showGrid
        drawing={false}
        selectedAreaId={null}
        create={engine.create}
      />,
    );
    expect(engine.views[0]!.calls.slice(ready)).toEqual([
      'grid:true',
      'drawing:false',
      'select:null',
    ]);
  });

  it('starts a new view when the mode changes, and removes the old one', async () => {
    const engine = fakeEngine();
    const { rerender } = render(
      <MapStage mode="table" map={model()} label="Map" create={engine.create} />,
    );
    await engine.release(0);
    rerender(<MapStage mode="gm" map={model()} label="Map" create={engine.create} />);
    expect(engine.views[0]!.destroyed).toBe(1);
    expect(engine.create).toHaveBeenCalledTimes(2);
  });

  it('passes a finished drawing to the page, using the latest handler', async () => {
    const engine = fakeEngine();
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = render(
      <MapStage mode="gm" map={model()} label="Map" onAreaDrawn={first} create={engine.create} />,
    );
    await engine.release();
    rerender(
      <MapStage mode="gm" map={model()} label="Map" onAreaDrawn={second} create={engine.create} />,
    );
    engine.views[0]!.options.onAreaDrawn?.({ column: 1, row: 2, width: 3, height: 4 });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith({ column: 1, row: 2, width: 3, height: 4 });
    expect(engine.create).toHaveBeenCalledTimes(1);
  });

  it('says when the picture is loading or could not be loaded, and nothing when it is fine', async () => {
    const engine = fakeEngine();
    render(
      <MapStage
        mode="table"
        map={model()}
        label="Map"
        loadingText="Loading the map…"
        errorText="No map."
        create={engine.create}
      />,
    );
    await engine.release();
    const report = (state: MapViewState) =>
      act(() => engine.views[0]!.options.onStateChange?.(state));

    report('loading');
    expect(screen.getByText('Loading the map…')).toBeTruthy();
    report('ready');
    expect(screen.queryByText('Loading the map…')).toBeNull();
    report('error');
    expect(screen.getByRole('alert').textContent).toBe('No map.');
    report('empty');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('can be told to show the whole map again', async () => {
    const engine = fakeEngine();
    const ref = createRef<MapStageHandle>();
    render(<MapStage mode="table" map={model()} label="Map" ref={ref} create={engine.create} />);
    await engine.release();
    ref.current!.fit();
    expect(engine.views[0]!.calls).toContain('fit');
  });

  it('highlights a square and fades a held token, once ready and as they change', async () => {
    const engine = fakeEngine();
    const stage = (spot: { column: number; row: number } | null, held: string | null) => (
      <MapStage
        mode="gm"
        map={model()}
        label="Map"
        spot={spot}
        liftedTokenId={held}
        create={engine.create}
      />
    );
    const { rerender } = render(stage({ column: 2, row: 1 }, 't-1'));
    await engine.release();
    const asked = () => engine.views[0]!.calls.filter((call) => /^(spot|lifted):/.test(call));
    expect(asked()).toEqual(['spot:2,1', 'lifted:t-1']);
    // The same square in a new object asks for nothing: a page makes one at every render.
    rerender(stage({ column: 2, row: 1 }, 't-1'));
    expect(asked()).toHaveLength(2);
    rerender(stage({ column: 3, row: 1 }, 't-1'));
    rerender(stage(null, null));
    expect(asked().slice(2)).toEqual(['spot:3,1', 'lifted:null', 'spot:none']);
  });

  it('lets the page take a token drag only when it asks to', async () => {
    const engine = fakeEngine();
    const onTokenLift = vi.fn();
    render(
      <>
        <MapStage mode="table" map={model()} label="Table" create={engine.create} />
        <MapStage
          mode="gm"
          map={model()}
          label="Console"
          onTokenLift={onTokenLift}
          create={engine.create}
        />
      </>,
    );
    expect(engine.views[0]!.options.onTokenLift).toBeUndefined();
    const pointer = { pointerId: 3, clientX: 10, clientY: 20 };
    engine.views[1]!.options.onTokenLift!('t-1', pointer);
    expect(onTokenLift).toHaveBeenCalledWith('t-1', pointer);
  });

  it('answers where a square is and holds a moved token, once there is a view', async () => {
    const engine = fakeEngine();
    const ref = createRef<MapStageHandle>();
    render(<MapStage mode="gm" map={model()} label="Map" ref={ref} create={engine.create} />);
    // No view yet: the stage cannot tell, which is not the same as "not on the map".
    expect(ref.current!.squareAt({ x: 4, y: 2 })).toBeUndefined();
    await engine.release();
    expect(ref.current!.squareAt({ x: 4, y: 2 })).toEqual({ column: 4, row: 2 });
    ref.current!.holdMove('t-1', { column: 4, row: 2 }, Promise.resolve(true));
    expect(engine.views[0]!.calls).toContain('hold:t-1:4,2');
  });

  it('is a labelled region, so it can be found and announced', async () => {
    const engine = fakeEngine();
    render(
      <MapStage mode="table" map={model()} label="Map of the cellar" create={engine.create} />,
    );
    expect(screen.getByRole('region', { name: 'Map of the cellar' })).toBeTruthy();
  });

  it('reports a view that could not start as an error instead of crashing', async () => {
    const create = vi.fn(() => Promise.reject(new Error('no WebGL')));
    render(<MapStage mode="table" map={model()} label="Map" errorText="No map." create={create} />);
    expect((await screen.findByRole('alert')).textContent).toBe('No map.');
    // and the reason is left on the page, for whoever has to find out why
    expect(screen.getByRole('region').getAttribute('data-map-error')).toBe('no WebGL');
  });
});
