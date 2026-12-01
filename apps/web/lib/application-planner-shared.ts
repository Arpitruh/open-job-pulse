import { STATUS_LABELS, type MatchStatus } from "./tracker";
export const EVENT_KINDS = ["DEADLINE", "INTERVIEW", "FOLLOW_UP"] as const;
export type EventKind = typeof EVENT_KINDS[number];
export const EVENT_LABELS: Record<EventKind,string> = { DEADLINE: "Application deadline", INTERVIEW: "Interview", FOLLOW_UP: "Follow-up" };
export function timelineLabel(type: string, payload: unknown) {
  const p = (typeof payload==="object" && payload!==null ? payload : {}) as Record<string,unknown>;
  const title = typeof p.title==="string" ? p.title.slice(0,120) : "Planner event";
  switch(type) {
    case "status_change": {
      const status=(value:unknown)=>typeof value==="string" ? STATUS_LABELS[value as MatchStatus] ?? "Unknown stage" : "Not tracked";
      return p.from ? `${status(p.from)} → ${status(p.to)}` : `Added to tracker · ${status(p.to)}`;
    }
    case "note_added": return "Application notes updated";
    case "planner_created": return `Scheduled · ${title}`;
    case "planner_rescheduled": return `Rescheduled · ${title}`;
    case "planner_completed": return `Completed · ${title}`;
    case "planner_cancelled": return `Cancelled · ${title}`;
    case "cover_letter_generated": return "Cover letter generated";
    case "reminder_set": return "Reminder set";
    default: return "Application activity";
  }
}
