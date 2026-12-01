import type { BoardMatch } from "./board-data";
export const CARD_BATCH = 20;
export function visibleCards<T extends {id: string}>(matches: T[], limit: number, selectedId?: string | null) {
  const visible = matches.slice(0,limit);
  // Deep-linked or selected jobs remain visible even beyond the current batch.
  if (selectedId && !visible.some(m => m.id===selectedId)) {
    const selected=matches.find(m=>m.id===selectedId);
    if(selected)visible.push(selected);
  }
  return visible;
}
export function mergeBoardMatches(previous: BoardMatch[], incoming: BoardMatch[]) {
  const existing = new Map(previous.map(m=>[m.id,m]));
  const merged = incoming.map(m => {
    const old=existing.get(m.id);
    if (!old) return m;
    if (old.updatedAt>m.updatedAt) return old;
    // Status revisions cover match fields, but listing metadata and cover-letter counts
    // can change independently. Compare compact fields before reusing a card reference.
    return JSON.stringify(old)===JSON.stringify(m) ? old : m;
  });
  return merged.length===previous.length && merged.every((m,i)=>m===previous[i]) ? previous : merged;
}
export function applyBoardSnapshot(match: BoardMatch, snapshot: {id:string;status:BoardMatch["status"];updatedAt:string;notes:string|null}): BoardMatch {
  return match.id===snapshot.id && snapshot.updatedAt>=match.updatedAt
    ? {...match,status:snapshot.status,updatedAt:snapshot.updatedAt,hasNotes:!!snapshot.notes}
    : match;
}
