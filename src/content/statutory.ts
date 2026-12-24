import {
  FSSAI_LICENCE_NO, GRIEVANCE_OFFICER, GSTIN, LEGAL_NAME, REGISTERED_OFFICE_LINE,
} from '../seo/site.js';

/**
 * Statutory lines for the legal footer, /terms, /contact and /privacy. The
 * React pages and the server snapshot both print these, so the two always
 * match. Values come from src/seo/site.ts.
 */

/** Anchor of the Grievance Officer section on /contact (and /terms). */
export const GRIEVANCE_OFFICER_ID = 'grievance-officer';
export const GRIEVANCE_OFFICER_HREF = `/contact#${GRIEVANCE_OFFICER_ID}`;

/** Footer link text. */
export const GRIEVANCE_OFFICER_LINE = `Grievance Officer: ${GRIEVANCE_OFFICER.name}, ${GRIEVANCE_OFFICER.designation}`;

/** Legal name, registered office, GSTIN and FSSAI licence number, in that order. */
export function sellerDetailLines(): string[] {
  return [LEGAL_NAME, REGISTERED_OFFICE_LINE, `GSTIN: ${GSTIN}`, `FSSAI Lic. No. ${FSSAI_LICENCE_NO}`];
}

/**
 * Name, email, phone and the reply times. `{label|url}` is the link syntax of
 * src/content/linkify.ts: RichText on the client, linkifyHtml on the server.
 */
export function grievanceOfficerLines(): string[] {
  const { name, designation, email, phoneDisplay, phoneTel } = GRIEVANCE_OFFICER;
  return [
    `${name}, ${designation}`,
    `Email: {${email}|mailto:${email}}`,
    `Phone: {${phoneDisplay}|${phoneTel}}`,
    'We acknowledge within 48 hours and aim to resolve within 30 days.',
  ];
}
