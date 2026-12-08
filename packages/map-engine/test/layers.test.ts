import { Container, Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { emptyLayer } from '../src/layers.js';

describe('emptying a layer that is drawn again and again', () => {
  it('frees the drawing of every shape in it, however deep: a token is drawn on every pointer move', () => {
    const layer = new Container();
    const token = new Container();
    const shape = new Graphics().circle(0, 0, 10).fill(0xffffff);
    const context = shape.context;
    token.addChild(shape);
    layer.addChild(token);

    emptyLayer(layer);

    expect(layer.children).toHaveLength(0);
    expect(shape.destroyed).toBe(true);
    expect(context.destroyed, 'the shape kept its drawing on the graphics card').toBe(true);
  });
});
