// The import wrote a one-line description for places it had no text for: "<category> באזור <region>."
// plus its own flags ("יש במקום מים.", "נגיש.", "רמת קושי מאתגרת."). That restates the page's own
// fields and presents unchecked flags as facts, so the place page treats it as "no description yet".
// The data is left as is (it may be replaced by real text later).

const GENERATED_DESCRIPTION = new RegExp(
  '^(?:אתר גיאולוגי|שמורת טבע|מעיין|נקודת תצפית|אתר היסטורי|יער|חוף|מסלול הליכה|נחל)'
  + ' באזור [^.]{2,30}\\.'
  + '(?: רמת קושי מאתגרת\\.)?'
  + '(?: יש במקום (?:מים וצל|מים|צל)\\.)?'
  + '(?: נגיש\\.)?$',
);

export function isGeneratedDescription(text: string | null | undefined): boolean {
  return !!text && GENERATED_DESCRIPTION.test(text.trim());
}
