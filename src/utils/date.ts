// Local date key (YYYY-MM-DD). Never use toISOString() here: it returns the UTC day,
// which is still "yesterday" for users east of UTC late in the evening.
export const toDateKey = (date: Date = new Date()): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
