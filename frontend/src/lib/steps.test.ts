import { beforeEach, expect, it, vi } from 'vitest';
import { clearSteps, onSteps, step, stepFailed, steps, stepsDone } from './steps';

beforeEach(clearSteps);
it('has one step at a time, and keeps the ones before', () => {
  step('Ich sehe im Internet nach');
  step('Ich frage Google');
  step('Ich frage Google');
  expect(steps()).toEqual([{ text: 'Ich sehe im Internet nach', is: 'done' }, { text: 'Ich frage Google', is: 'now' }]);
  stepFailed('Ich frage Google', 'Google antwortet nicht');
  step('Ich frage Groq');
  stepsDone();
  expect(steps().map((s) => s.is)).toEqual(['done', 'failed', 'done']);
  expect(steps()[1].text).toBe('Google antwortet nicht');
});
it('stays short and tells who listens', () => {
  const hear = vi.fn();
  const off = onSteps(hear);
  for (let i = 0; i < 9; i++) step(`Schritt ${i}`);
  expect(steps()).toHaveLength(6);
  off();
  step('leise');
  expect(hear).toHaveBeenCalledTimes(9);
});
