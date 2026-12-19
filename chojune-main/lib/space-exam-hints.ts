// Only a slash on its own line is a separator; URLs, fractions and prose stay intact.
export function splitHintSteps(content: string) {
  return content.replace(/\r\n?/g, "\n").split(/^[\t ]*\/[\t ]*$/m)
    .map(hint => hint.trim()).filter(Boolean);
}

// Keep the original code for hint 1 so existing usage records are not counted twice.
export function hintUsageKey(code: string, hintNumber: number) {
  return hintNumber === 1 ? code : `${code}#${hintNumber}`;
}

export function openedHintCount(usedHints: string[], code: string) {
  const used = new Set(usedHints);
  let count = 0;
  while (used.has(hintUsageKey(code, count + 1))) count++;
  return count;
}
