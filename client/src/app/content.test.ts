import { describe, expect, it } from 'vitest';
import { QUIZ, scoreQuiz } from './content';
import { SCHOOLS } from '@shared/data';

describe('Schulquiz', () => {
  it('verweist nur auf existierende Schulen', () => {
    const keys = SCHOOLS.map((s) => s.key as string);
    QUIZ.forEach((q) => q.answers.forEach((a) => a.schools.forEach((s) => expect(keys).toContain(s))));
  });
  it('liefert eindeutige Empfehlungen', () => {
    expect(scoreQuiz([0, 0, 0, 3, 0])).toBe('inferno');
    expect(scoreQuiz([2, 2, 2, 0, 0])).toBe('nature');
    expect(scoreQuiz([3, 3, 1, 2, 1])).toBe('chronos');
  });
  it('kann jede Schule empfehlen', () => {
    const reachable = new Set<string>();
    const walk = (prefix: number[]) => {
      if (prefix.length === QUIZ.length) { reachable.add(scoreQuiz(prefix)); return; }
      for (let i = 0; i < 4; i++) walk([...prefix, i]);
    };
    walk([]);
    expect(reachable.size).toBe(8);
  });
});
