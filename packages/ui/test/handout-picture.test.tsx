// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { HandoutPicture } from '../src/index.js';

afterEach(cleanup);

const image = { url: '/api/v1/handouts/h1/image?k=abc', width: 210, height: 140 };
const labels = { zoomIn: 'Zoom in', zoomOut: 'Zoom out', reset: 'Fit to screen' };

describe('HandoutPicture', () => {
  it('shows the picture at its address with its size, the title as its text alternative and the caption', () => {
    render(<HandoutPicture title="The garrison" description="Drawn by Mira" image={image} />);
    const img = screen.getByRole('img', { name: 'The garrison' }) as HTMLImageElement;
    expect(img.getAttribute('src')).toBe(image.url);
    expect(img.getAttribute('width')).toBe('210');
    expect(img.getAttribute('height')).toBe('140');
    expect(screen.getByText('Drawn by Mira')).toBeTruthy();
  });

  it('fits the screen by default, and offers no zoom unless asked to', () => {
    render(<HandoutPicture title="The garrison" image={image} />);
    expect(screen.getByRole('img').className).toMatch(/max-w-full/);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('zooms in steps with 44 px buttons, never past the ends, and fits again on reset', () => {
    render(<HandoutPicture title="The garrison" image={image} zoom={labels} />);
    const img = screen.getByRole('img') as HTMLImageElement;
    const zoomIn = screen.getByRole('button', { name: 'Zoom in' }) as HTMLButtonElement;
    const zoomOut = screen.getByRole('button', { name: 'Zoom out' }) as HTMLButtonElement;
    const reset = screen.getByRole('button', { name: 'Fit to screen' }) as HTMLButtonElement;

    expect(img.dataset.zoom).toBe('1');
    expect(zoomOut.disabled).toBe(true);
    expect(reset.disabled).toBe(true);
    for (const button of [zoomIn, zoomOut, reset])
      expect(button.className).toMatch(/min-h-11|h-11|h-14/);

    fireEvent.click(zoomIn);
    fireEvent.click(zoomIn);
    expect(img.dataset.zoom).toBe('3');
    expect(img.style.width).toBe('300%');
    for (let i = 0; i < 10; i++) fireEvent.click(zoomIn);
    expect(img.dataset.zoom).toBe('4');
    expect(zoomIn.disabled).toBe(true);

    fireEvent.click(zoomOut);
    expect(img.dataset.zoom).toBe('3');
    fireEvent.click(reset);
    expect(img.dataset.zoom).toBe('1');
  });

  it('fills the screen at the screen size, without controls', () => {
    render(<HandoutPicture title="The garrison" image={image} size="screen" />);
    expect(screen.getByRole('img').className).toMatch(/object-contain/);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
