// How well one typed word fits one word of a product name.
// Numbers and sizes identify a product, so they must match as written. Only letters may have typos.

export type SearchWord = { text: string; start: number; end: number };

// "1/6", "2x1.5" and "13.6kg" each stay one word.
const WORD_PATTERN = /[\p{L}\p{M}\p{N}]+(?:(?<=\p{N})[.,/](?=\p{N})[\p{L}\p{M}\p{N}]+)*/gu;

export function splitSearchWords(value: string): SearchWord[] {
  return Array.from(value.matchAll(WORD_PATTERN), (match) => ({
    text: match[0]
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/,/g, "."),
    start: match.index,
    end: match.index + match[0].length - 1,
  }));
}

/** Adds neighbouring words glued together, so "wd40" finds "WD-40" and "3uf" finds "3 uF". */
export function withJoinedWords(words: SearchWord[]): SearchWord[] {
  const joined = words.slice(1).map((word, index) => ({
    text: words[index].text + word.text,
    start: words[index].start,
    end: word.end,
  }));
  return [...words, ...joined];
}

export function stripSeparators(word: string) {
  return word.replace(/[./]/g, "");
}

function isDigit(char: string | undefined) {
  return char !== undefined && char >= "0" && char <= "9";
}

// Edit distance, where swapping two neighbouring letters counts once.
// `prefix` compares with the closest beginning of `target`, for words that are still being typed.
function editDistance(typed: string, target: string) {
  let beforePrevious: number[] = [];
  let previous = Array.from({ length: target.length + 1 }, (_, index) => index);

  for (let i = 1; i <= typed.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= target.length; j += 1) {
      const substitution = previous[j - 1] + (typed[i - 1] === target[j - 1] ? 0 : 1);
      row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, substitution);
      if (i > 1 && j > 1 && typed[i - 1] === target[j - 2] && typed[i - 2] === target[j - 1]) {
        row[j] = Math.min(row[j], beforePrevious[j - 2] + 1);
      }
    }
    beforePrevious = previous;
    previous = row;
  }

  return { whole: previous[target.length], prefix: Math.min(...previous) };
}

/** 1 is the same word, 0 is no match. Order: exact, beginning, part of the word, typo. */
export function scoreWord(typed: string, target: string) {
  if (typed === target) return 1;
  if (stripSeparators(typed) === stripSeparators(target)) return 0.9;

  const at = target.indexOf(typed);
  if (at >= 0) {
    // "6" is not a match inside "600", nor "5w" inside "15w".
    const cutsNumber =
      (isDigit(typed[0]) && isDigit(target[at - 1])) ||
      (isDigit(typed[typed.length - 1]) && isDigit(target[at + typed.length]));
    if (at === 0) {
      if (cutsNumber) return 0.4;
      // "3" fits "3uf" better than "3.5uf".
      return /[./]/.test(target[typed.length]) ? 0.5 : 0.8;
    }
    if (!cutsNumber && typed.length > 1) return 0.6;
  }

  if (/\d/.test(typed) || /\d/.test(target) || typed.length < 3) return 0;
  const allowed = typed.length >= 6 ? 2 : 1;
  if (target.length < typed.length - allowed) return 0;
  const distance = editDistance(typed, target);
  if (distance.whole <= allowed) return 0.55 - distance.whole * 0.1;
  if (typed.length >= 4 && distance.prefix <= allowed) return 0.5 - distance.prefix * 0.1;
  return 0;
}
