/**
 * Every wallet this suite creates is a throwaway regtest wallet holding
 * worthless coins, so a phrase reaching a trace is not a loss of funds. The
 * scrubbing here exists so that no phrase ever reaches somewhere a human will
 * copy it out of: a console line, a test name, an issue report.
 */

const PHRASE = /\b(?:[a-z]{3,8}\s+){11,23}[a-z]{3,8}\b/gi;

export function redactPhrase(text: string): string {
  return text.replace(PHRASE, '<recovery phrase redacted>');
}

/** Enough of a long value to identify it, with the middle dropped. */
export function abbreviate(value: string, edge = 10): string {
  return value.length <= edge * 2 + 3
    ? value
    : `${value.slice(0, edge)}...${value.slice(-edge)}`;
}
