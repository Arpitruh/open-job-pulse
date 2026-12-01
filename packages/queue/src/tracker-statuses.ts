export const MATCH_STATUSES = ["DISCOVERED", "APPLIED", "INTERVIEWING", "OFFER_RECEIVED", "REJECTED", "ARCHIVED"] as const;
export type MatchStatus = typeof MATCH_STATUSES[number];
