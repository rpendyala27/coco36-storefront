import { describe, expect, it } from 'vitest';
import { cleanGstin, gstinProblem } from '../../src/lib/gstin';

/**
 * SF-S3 · the GSTIN rule for shoppers. This table is the one in coco36-next
 * `tests/unit/lib/validation-gstin.test.ts`: keep it the same in both repos.
 * Made-up numbers; the last character is not checked as a check digit.
 */
const VALID: [name: string, typed: string, saved: string][] = [
  ['a valid GSTIN', '29ABCDE1234F1Z5', '29ABCDE1234F1Z5'],
  ['a letter as the 13th and last character', '36PQRST6789KAZB', '36PQRST6789KAZB'],
  ['lower case with spaces around it', '  29abcde1234f1z5 ', '29ABCDE1234F1Z5'],
];
const INVALID: [name: string, typed: string][] = [
  ['14 characters', '29ABCDE1234F1Z'],
  ['16 characters', '29ABCDE1234F1Z55'],
  ['letters in the state digits', 'ABABCDE1234F1Z5'],
  ['0 as the 13th character', '29ABCDE1234F0Z5'],
  ['not Z as the 14th character', '29ABCDE1234F1Y5'],
  ['a space in the middle', '29ABCDE 1234F1Z5'],
];

describe('gstin', () => {
  it.each(VALID)('accepts %s', (_n, typed, saved) => {
    expect(gstinProblem(typed)).toBeNull();
    expect(cleanGstin(typed)).toBe(saved);
  });
  it.each(INVALID)('refuses %s', (_n, typed) => {
    expect(gstinProblem(typed)).toBe('Enter a valid 15-character GSTIN');
  });
  it.each(['', '   '])('%j is no GSTIN, not a bad one', (typed) => {
    expect(gstinProblem(typed)).toBeNull();
    expect(cleanGstin(typed)).toBeNull();
  });
});
