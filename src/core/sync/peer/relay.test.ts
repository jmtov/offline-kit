import { describe, expect, test } from 'bun:test';
import { createAnswerRelay } from './relay';

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 5));

describe('createAnswerRelay', () => {
  test('un texto de una pestaña llega a la otra, no a sí misma', async () => {
    const tab1 = createAnswerRelay();
    const tab2 = createAnswerRelay();
    const seen1: string[] = [];
    const seen2: string[] = [];
    tab1.onText((text) => seen1.push(text));
    tab2.onText((text) => seen2.push(text));
    tab2.post('respuesta');
    await tick();
    expect(seen1).toEqual(['respuesta']);
    expect(seen2).toEqual([]);
    tab1.close();
    tab2.close();
  });

  test('deja de escuchar al cancelar', async () => {
    const tab1 = createAnswerRelay();
    const tab2 = createAnswerRelay();
    const seen: string[] = [];
    const stop = tab1.onText((text) => seen.push(text));
    stop();
    tab2.post('x');
    await tick();
    expect(seen).toEqual([]);
    tab1.close();
    tab2.close();
  });
});
