import { isPairLinkAddress, pairCodeFromText, PAIR_LINK_MAX_LENGTH, readPairLink } from './pair-link';

const DESKTOP = `CIALAI2.${'eyJ2IjoyLCJzIjoi'.repeat(40)}Ab_-9`;
const BROTO = `CIALAIQ1.${'eyJ2IjoxLCJrIjoi'.repeat(30)}Zz_-0`;
const P = `https://cialai.com.br/p#${DESKTOP}`;
const B = `https://cialai.com.br/b#${BROTO}`;

describe('pairing link reader', () => {
  test('accepts the phone link and returns the same text the QR reader returns', () => {
    expect(readPairLink(P)).toEqual({ kind: 'desktop', payload: DESKTOP, source: 'link' });
  });

  test('accepts the Broto link and returns the CIALAIQ1 text', () => {
    expect(readPairLink(B)).toEqual({ kind: 'broto', payload: BROTO, source: 'link' });
  });

  test('accepts a link exactly at the length limit', () => {
    const base = 'https://cialai.com.br/p#CIALAI2.';
    const longest = `${base}${'A'.repeat(PAIR_LINK_MAX_LENGTH - base.length)}`;
    expect(longest).toHaveLength(PAIR_LINK_MAX_LENGTH);
    expect(readPairLink(longest)?.payload).toBe(longest.slice('https://cialai.com.br/p#'.length));
  });

  test.each<[string, unknown]>([
    ['a look alike host with a suffix', `https://cialai.com.br.evil.com/p#${DESKTOP}`],
    ['a look alike host with a prefix', `https://evilcialai.com.br/p#${DESKTOP}`],
    ['a subdomain', `https://www.cialai.com.br/p#${DESKTOP}`],
    ['another subdomain', `https://p.cialai.com.br/p#${DESKTOP}`],
    ['a Cyrillic letter in the host', `https://сialai.com.br/p#${DESKTOP}`],
    ['a dotless i in the host', `https://cıalai.com.br/p#${DESKTOP}`],
    ['a punycode host', `https://xn--cialai-9ya.com.br/p#${DESKTOP}`],
    ['a trailing dot in the host', `https://cialai.com.br./p#${DESKTOP}`],
    ['an upper case host', `https://CIALAI.com.br/p#${DESKTOP}`],
    ['another path', `https://cialai.com.br/x#${DESKTOP}`],
    ['the page file', `https://cialai.com.br/p.html#${DESKTOP}`],
    ['an upper case path', `https://cialai.com.br/P#${DESKTOP}`],
    ['a path with an extra slash at the end', `https://cialai.com.br/p/#${DESKTOP}`],
    ['a path with a doubled slash', `https://cialai.com.br//p#${DESKTOP}`],
    ['a nested path', `https://cialai.com.br/a/p#${DESKTOP}`],
    ['an encoded path', `https://cialai.com.br/%70#${DESKTOP}`],
    ['an encoded slash', `https://cialai.com.br%2Fp#${DESKTOP}`],
    ['a dot segment', `https://cialai.com.br/./p#${DESKTOP}`],
    ['the http scheme', `http://cialai.com.br/p#${DESKTOP}`],
    ['an upper case scheme', `HTTPS://cialai.com.br/p#${DESKTOP}`],
    ['the cialai scheme', `cialai://cialai.com.br/p#${DESKTOP}`],
    ['the cialai scheme pairing path', `cialai://pair#${DESKTOP}`],
    ['a protocol relative link', `//cialai.com.br/p#${DESKTOP}`],
    ['an empty fragment', 'https://cialai.com.br/p#'],
    ['no fragment', 'https://cialai.com.br/p'],
    ['only the prefix', 'https://cialai.com.br/p#CIALAI2.'],
    ['only the Broto prefix', 'https://cialai.com.br/b#CIALAIQ1.'],
    ['the Broto prefix on the phone path', `https://cialai.com.br/p#${BROTO}`],
    ['the phone prefix on the Broto path', `https://cialai.com.br/b#${DESKTOP}`],
    ['the legacy phone prefix', `https://cialai.com.br/p#CIALAI1.${'A'.repeat(40)}`],
    ['a lower case prefix', `https://cialai.com.br/p#${DESKTOP.replace('CIALAI2.', 'cialai2.')}`],
    ['a text longer than the limit', `https://cialai.com.br/p#CIALAI2.${'A'.repeat(PAIR_LINK_MAX_LENGTH)}`],
    ['a standard base64 plus', `https://cialai.com.br/p#CIALAI2.abc+def`],
    ['a standard base64 slash', `https://cialai.com.br/p#CIALAI2.abc/def`],
    ['base64 padding', `https://cialai.com.br/p#CIALAI2.abcd==`],
    ['a dot after the prefix', `https://cialai.com.br/p#CIALAI2.abc.def`],
    ['a percent escape in the payload', `https://cialai.com.br/p#CIALAI2.abc%41`],
    ['a space in the payload', `https://cialai.com.br/p#CIALAI2.abc def`],
    ['a second fragment mark', `https://cialai.com.br/p#CIALAI2.abc#def`],
    ['a trailing new line', `${P}\n`],
    ['a leading space', ` ${P}`],
    ['a non ASCII letter in the payload', `https://cialai.com.br/p#CIALAI2.abcé`],
    ['the payload in the query', `https://cialai.com.br/p?CIALAI2.${'A'.repeat(40)}`],
    ['the payload in a query parameter', `https://cialai.com.br/p?c=${DESKTOP}`],
    ['a query before the fragment', `https://cialai.com.br/p?x=1#${DESKTOP}`],
    ['the payload in the path', `https://cialai.com.br/p/${DESKTOP}`],
    ['a user and password', `https://user:pass@cialai.com.br/p#${DESKTOP}`],
    ['a user only', `https://user@cialai.com.br/p#${DESKTOP}`],
    ['the host as the user of another host', `https://cialai.com.br@evil.com/p#${DESKTOP}`],
    ['a port', `https://cialai.com.br:443/p#${DESKTOP}`],
    ['an empty port', `https://cialai.com.br:/p#${DESKTOP}`],
    ['the bare text payload', DESKTOP],
    ['an empty text', ''],
    ['a number', 42],
    ['null', null],
    ['an object', { url: P }]
  ])('rejects %s', (_label, value) => {
    expect(readPairLink(value)).toBeNull();
  });
});

describe('internal reader and paste', () => {
  test('turn a link into the bare text and keep any other text as it came', () => {
    expect(pairCodeFromText(P)).toBe(DESKTOP);
    expect(pairCodeFromText(B)).toBe(BROTO);
    expect(pairCodeFromText(DESKTOP)).toBe(DESKTOP);
    expect(pairCodeFromText(BROTO)).toBe(BROTO);
    // Um link fora do formato não vira payload: a inspeção recusa como recusa qualquer texto.
    expect(pairCodeFromText(`https://evilcialai.com.br/p#${DESKTOP}`)).toBe(`https://evilcialai.com.br/p#${DESKTOP}`);
  });
});

describe('pairing address guard', () => {
  test.each([
    P,
    B,
    'https://cialai.com.br/p',
    'https://cialai.com.br/b?x=1',
    'https://CIALAI.COM.BR/P#x',
    'http://cialai.com.br/p#x',
    'https://cialai.com.br./p#x',
    'https://cialai.com.br:443/p#x',
    'https://user@cialai.com.br/b',
    'https://cialai.com.br//p#x',
    'https://cialai.com.br/%70#x',
    'https://cialai.com.br/p/#x',
    'https://cialai.com.br/p.html#x',
    // Host com porcentagem, maiúsculas, ponto final e subdomínio.
    'https://cialai%2Ecom%2Ebr/p#x',
    'https://%63ialai.com.br/b',
    'https://cialai.com.br%2Fp#x',
    'https://example.com%40cialai.com.br/p',
    'HTTPS://CIALAI.COM.BR/B#x',
    'https://Cialai.Com.Br/p',
    'https://cialai.com.br../p#x',
    'https://www.cialai.com.br/p#x',
    'https://WWW.CIALAI.COM.BR./B',
    'https://m.www.cialai.com.br/b',
    // Outras grafias que o navegador lê como o mesmo caminho.
    'https:cialai.com.br/p',
    'https:\\\\cialai.com.br\\p',
    'https://cialai.com.br/x/../p',
    'https://cialai.com.br/%2e%2e/p',
    'https://cialai.com.br/%2570#x',
    'https://cialai.com.br/%E0%A4%A',
    'https://cialai.com.br/p;x',
    'https://cialai.com.br/\tp#x',
    ' https://cialai.com.br/p ',
    'https://\uFF43ialai\uFF0Ecom\uFF0Ebr/p',
    'https://cialai\u3002com\u3002br/p',
    'https://cialai.com.br/\uFF50'
  ])('flags the pairing address %s', value => {
    expect(isPairLinkAddress(value)).toBe(true);
  });

  test.each([
    'https://cialai.com.br/',
    'https://cialai.com.br/pt/',
    'https://cialai.com.br/blog',
    'https://cialai.com.br/privacidade#p',
    'https://example.com/p#CIALAI2.abc',
    'https://evilcialai.com.br/p',
    'https://cialai.com.br.evil.com/p',
    'https://www.cialai.com.br/blog',
    'https://cialai.com.br/pt/p',
    'https://cialai.com.br/?p#b',
    'https://cialai.com.br/#CIALAI2.abc',
    'cialai://pair'
  ])('lets other addresses through %s', value => {
    expect(isPairLinkAddress(value)).toBe(false);
  });
});
