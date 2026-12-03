const colorPalette = [
  "#0b7a5c",
  "#1f5fbf",
  "#8a3ffc",
  "#b54708",
  "#b42318",
  "#0f766e",
  "#6d28d9",
  "#0369a1",
];

export const formatShortTime = (value: string) =>
  new Intl.DateTimeFormat([], {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));

/**
  The purpose is to give each sender a consistent name color in the chat. Every time the same sender ID goes in, the same color comes out. That makes it easier to recognize a sender as you scan the conversation.
 * Picks a palette color for a string key. The same key always gets the same color.
 */
export const randomColor = (key: string) => {
  let hash = 0;
  for (let index = 0; index < key.length; index += 1) {
    hash = (hash << 5) - hash + key.charCodeAt(index);
    hash |= 0;
  }
  return colorPalette[Math.abs(hash) % colorPalette.length];
};

export const escapeHtml = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

/**
 * Use the same uppercase form for the text and query so indexOf can find
 * matches regardless of case. Keep the lookup string the same length as the
 * original because indexOf and slice both measure offsets in UTF-16 code units.
 */
const foldSearchText = (text: string) =>
  text
    .split("")
    .map((character) => {
      const upper = character.toUpperCase();
      const foldsToAscii =
        character.charCodeAt(0) > 127 && upper.charCodeAt(0) <= 127;

      // Uppercasing ß produces SS, which would shift later match offsets.
      // Keeping the ASCII boundary also preserves the old case-matching rules.
      // For example, searching for i still matches I and leaves dotless ı alone.
      return upper.length === 1 && !foldsToAscii ? upper : character;
    })
    .join("");

/**
 * Highlight literal, non-overlapping matches while preserving the original spelling.
 * For example, a query of "hello" turns "Say HELLO" into "Say <mark>HELLO</mark>".
 */
export const highlightText = (text: string, query: string) => {
  const trimmed = query.trim();
  if (!trimmed) {
    // The caller renders HTML even for a blank query, so the text still needs escaping.
    return escapeHtml(text);
  }

  const foldedText = foldSearchText(text);
  const foldedQuery = foldSearchText(trimmed);
  let highlighted = "";
  let cursor = 0;

  // Example with "Say HELLO & hello" and a query of "hello".
  // The lookup text is "SAY HELLO & HELLO" and the lookup query is "HELLO".
  //
  // 1. indexOf(foldedQuery) starts at index 0 and finds the first match at 4.
  // 2. matchIndex !== -1 runs the body for a match at any index, including 0.
  //    If the first search returns -1, the loop skips the body entirely.
  // 3. indexOf(foldedQuery, cursor) runs after the body. The first match
  //    leaves cursor at 9, so searching from there finds the next match at 12.
  //    After the second match, searching from 17 returns -1 and the loop ends.
  for (
    let matchIndex = foldedText.indexOf(foldedQuery);
    matchIndex !== -1;
    matchIndex = foldedText.indexOf(foldedQuery, cursor)
  ) {
    // Append the plain text before this match. The first slice is "Say ".
    // The second slice is " & ", which escapes to " &amp; ".
    highlighted += escapeHtml(text.slice(cursor, matchIndex));

    // Add the query length to get the exclusive end of the match.
    // On the first pass, cursor becomes 4 + 5 = 9 and slice(4, 9) gives "HELLO".
    // On the second pass, slice(12, 17) gives "hello". Using the original
    // text here preserves the case. Escape the matched text before wrapping it.
    cursor = matchIndex + foldedQuery.length;
    highlighted += `<mark>${escapeHtml(text.slice(matchIndex, cursor))}</mark>`;
  }

  // Append any text after the last match, or the entire text if none matched.
  return highlighted + escapeHtml(text.slice(cursor));
};
