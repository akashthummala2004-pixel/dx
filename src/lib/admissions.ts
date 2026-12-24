/** Admissions enquiry pipeline: labels shared by pages and actions. */

export const ENQUIRY_STATUS = {
  new: { label: "New", tone: "blue" },
  contacted: { label: "Contacted", tone: "slate" },
  visit: { label: "Campus visit", tone: "purple" },
  applied: { label: "Applied", tone: "amber" },
  admitted: { label: "Admitted", tone: "green" },
  lost: { label: "Lost", tone: "red" },
} as const;
export type EnquiryStatus = keyof typeof ENQUIRY_STATUS;
export const OPEN_STATUSES: EnquiryStatus[] = ["new", "contacted", "visit", "applied"];
export const isEnquiryStatus = (s: string): s is EnquiryStatus => s in ENQUIRY_STATUS;

export const ENQUIRY_SOURCE = {
  walk_in: "Walk-in",
  phone: "Phone call",
  website: "Website",
  referral: "Referral",
  social: "Social media",
  newspaper: "Newspaper / hoarding",
  other: "Other",
} as const;
export type EnquirySource = keyof typeof ENQUIRY_SOURCE;
export const isEnquirySource = (s: string): s is EnquirySource => s in ENQUIRY_SOURCE;

/** Academic year in India runs April–March; returns its first day for a given date (YYYY-MM-DD). */
export function academicYearStart(today: string) {
  const [y, m] = today.split("-").map(Number);
  return `${m >= 4 ? y : y - 1}-04-01`;
}
