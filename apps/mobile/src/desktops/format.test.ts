import { formatDesktopName, formatFingerprint, formatLastSeen } from './format';

describe('desktop formatting', () => {
  test('shows the computer name as plain text, without direction or control marks, and bounded', () => {
    expect(formatDesktopName('Mac de Foco')).toBe('Mac de Foco');
    expect(formatDesktopName('Mac\u202Eocof\u202C de Foco')).toBe('Macocof de Foco');
    expect(formatDesktopName('\u200FMac\u2066 \u0007de\u200B Foco\uFEFF')).toBe('Mac de Foco');
    expect(formatDesktopName('<b>Mac</b> ${x} {name} $&')).toBe('<b>Mac</b> ${x} {name} $&');
    expect([...formatDesktopName('😀'.repeat(60))]).toHaveLength(48);
    expect(formatDesktopName('a'.repeat(100))).toHaveLength(48);
  });

  test('groups the fingerprint in blocks of four for comparison', () => {
    expect(formatFingerprint('0123456789ABCDEF')).toBe('0123 4567 89ab cdef');
    expect(formatFingerprint('01234')).toBe('0123 4');
    expect(formatFingerprint('')).toBe('');
  });

  test('formats the last access and rejects invalid dates', () => {
    expect(formatLastSeen('2026-09-12T12:00:00.000Z', 'pt-BR')).toMatch(/12\/09\/2026|12\/09\/26/);
    expect(formatLastSeen('ontem', 'pt-BR')).toBeNull();
  });
});
