/** Contest / guess posts mention «дату открытия» without announcing it. */
const GUESS_CONTEST_RE =
  /угадай|угадает|напиши\s+в\s+комментари|рос{1,2}ыгрыш.{0,100}дат[уеы]/i

/**
 * True when the post announces a season / slope opening (not a closed-season note).
 * @param {string} text
 */
export function isSeasonOpeningAnnouncement(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim()
  if (!t) return false
  if (GUESS_CONTEST_RE.test(t) && !/\bстартует\b|\bоткрываемс|\bзапускаем\b/i.test(t)) {
    return false
  }
  return (
    /стартует\s+(?:\S+\s+){0,3}сезон/i.test(t) ||
    /сезон\s+стартует/i.test(t) ||
    /открытие\s+сезон/i.test(t) ||
    /открываемс/i.test(t) ||
    // Cyrillic after «горнолыжн» — JS \w is ASCII-only without the unicode flag.
    /открываем\s+(?:горнолыжн[а-яё]*\s+)?сезон/i.test(t) ||
    /запускаем.{0,80}(?:трасс|сезон|склон)/i.test(t) ||
    /с\s+\d{1,2}\s+(?:января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)\s+будет\s+открыт/i.test(
      t,
    ) ||
    /открытие\s+\d{1,2}\s+(?:января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)/i.test(
      t,
    ) ||
    /\d{1,2}\.\d{1,2}(?:\.\d{2,4})?\s+стартует/i.test(t)
  )
}
