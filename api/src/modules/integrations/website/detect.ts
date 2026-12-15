// Website forms have no fixed fields: every site names them differently. This picks the person's name, phone and email
// out of whatever was posted, so the contact can be created and repeat posts merge. Nothing is removed from the answers:
// the lead keeps every question as sent. The key name decides first, then the shape of the value (phone, email only).

export type DetectedContact = { name?: string; phone?: string; email?: string };

// Not answers about the person: never read these as a name, phone or email.
const SKIP = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'gclid',
  'fbclid',
]);

/** Lower-case, letters and digits only (Arabic kept): "Your-Name", "your_name" and "yourName" all become "yourname". */
const squash = (key: string): string => key.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

const EMAIL_VALUE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_VALUE = /^\+?[\d\s().-]{6,24}$/;
const digitsIn = (v: string): number => (v.match(/\d/g) ?? []).length;

const looksLikePhone = (v: string): boolean =>
  PHONE_VALUE.test(v) && digitsIn(v) >= 7 && digitsIn(v) <= 15;

const EMAIL_KEY = /(email|emailaddress|mail|البريد|ايميل|إيميل)/u;
const PHONE_KEY =
  /(phone|mobile|whatsapp|whatsap|cellphone|^cell|^tel|contactnumber|هاتف|جوال|موبايل|واتس)/u;
// "phone" in a key that is not the person's number.
const PHONE_NOT = /(country|code|ext|extension|type|model|brand|company|office|fax)/u;

const NAME_KEY =
  /^(name|fullname|yourname|contactname|customername|clientname|leadname|firstname|fname|الاسم|اسم|الاسمالكامل)$/u;
const FIRST_KEY = /^(firstname|fname|givenname|الاسمالاول)$/u;
const LAST_KEY = /^(lastname|lname|surname|familyname|الاسمالاخير|اسمالعائلة)$/u;

/** Keys whose numbers are not a phone: zip, a date or timestamp, date of birth, an id, a reference, an order, an amount. */
const NOT_A_PHONE_KEY =
  /(zip|postal|pin|date|time|stamp|submitted|created|dob|id|ref|order|budget|price|amount)/;

const clean = (v: string): string => v.trim().replace(/\s+/g, ' ');

/**
 * True when a post carries anything a person could follow up: a name, phone or email, or any value shaped like a phone
 * number or an email under whatever key. A site that validates in its own JavaScript still fires the browser's submit
 * event on an empty form, so the page posts only its hidden fields (tags, source, utm values). Such a post is not a lead:
 * it has nobody to call. The check is on values, not on key names, so an unusual field name never loses a real lead.
 */
export function hasContactDetail(answers: Record<string, string>): boolean {
  const found = detectContact(answers);
  if (found.name || found.phone || found.email) return true;
  return Object.entries(answers).some(([key, value]) => {
    if (SKIP.has(key)) return false;
    const v = clean(value);
    if (EMAIL_VALUE.test(v)) return true;
    // A number under a key that names an id, a date or an amount (a hidden form_id, post_id, timestamp) is not a phone.
    const k = squash(key);
    return looksLikePhone(v) && !PHONE_NOT.test(k) && !NOT_A_PHONE_KEY.test(k);
  });
}

export function detectContact(answers: Record<string, string>): DetectedContact {
  const entries = Object.entries(answers)
    .filter(([k]) => !SKIP.has(k))
    .map(([k, v]) => ({ key: squash(k), value: clean(v) }))
    .filter((e) => e.key && e.value);

  // email: a key that says email and a value that is one; else any value that is one
  const email =
    entries.find((e) => EMAIL_KEY.test(e.key) && EMAIL_VALUE.test(e.value)) ??
    entries.find((e) => EMAIL_VALUE.test(e.value));

  // phone: a key that says phone and a number-shaped value; else any number-shaped value that is not a date, zip or id
  const phone =
    entries.find(
      (e) => PHONE_KEY.test(e.key) && !PHONE_NOT.test(e.key) && looksLikePhone(e.value),
    ) ??
    entries.find(
      (e) =>
        looksLikePhone(e.value) &&
        e.value.startsWith('+') &&
        !PHONE_NOT.test(e.key) &&
        !NOT_A_PHONE_KEY.test(e.key),
    );

  // name: a name key; or first + last joined. Never guessed from the value.
  let name = entries.find((e) => NAME_KEY.test(e.key) && !EMAIL_VALUE.test(e.value))?.value;
  const first = entries.find((e) => FIRST_KEY.test(e.key))?.value;
  const last = entries.find((e) => LAST_KEY.test(e.key))?.value;
  if (first && last) name = `${first} ${last}`;
  else if (!name) name = first ?? last;

  return {
    ...(name ? { name } : {}),
    ...(phone ? { phone: phone.value } : {}),
    ...(email ? { email: email.value } : {}),
  };
}
