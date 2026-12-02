// Pure helpers for the Ask Class result cards (no React Native imports, so `node --test` can run them).

// Rows shown before "Show more". The assistant returns 10 by default, so the usual card is one glance.
export const COLLAPSED_ROWS = 10;

/** Rows currently on screen for a student card. */
export function visibleRows(card, expanded) {
  return expanded ? card.students : card.students.slice(0, COLLAPSED_ROWS);
}

// "Showing 10 of 21", derived from what is actually on screen, so it can never disagree with the
// rows or with the badge (which always carries the TOTAL). Null when everything is shown.
export function describeShown(visible, total) {
  return visible < total ? `Showing ${visible} of ${total}` : null;
}

/**
 * True when an "Open profile" action is for a student already listed in a result card of this
 * message, so the action card does not repeat the same student's name and roll number.
 */
export function showsActionStudent(message) {
  const id = message?.action?.navigation?.params?.student?.id;
  if (message?.action?.type !== 'OPEN_STUDENT' || id === undefined) return false;
  return (message.results ?? []).some((card) => card.kind === 'students' && card.students.some((s) => s.id === id));
}

/** Every student id shown across the cards of one message (to check nobody appears twice). */
export function shownStudentIds(message) {
  return (message?.results ?? []).filter((c) => c.kind === 'students').flatMap((c) => c.students.map((s) => s.id));
}
