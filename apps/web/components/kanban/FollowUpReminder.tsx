"use client";

import { useState } from "react";
import { format } from "date-fns";
import { toast } from "sonner";
import { BellRing, Loader2 } from "lucide-react";

interface Props {
  matchId: string;
  followUpAt: string | null;
  followUpNote: string | null;
  followUpSentAt: string | null;
  onSaved: (followUpAt: string | null, followUpNote: string | null) => void;
}

/** Value for <input type="datetime-local"> in the browser's own timezone. */
function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

// Form state comes from props once; the parent remounts this component (via
// `key`) when the job or its saved reminder changes.
export default function FollowUpReminder({ matchId, followUpAt, followUpNote, followUpSentAt, onSaved }: Props) {
  const [when, setWhen] = useState(toLocalInput(followUpAt));
  const [note, setNote] = useState(followUpNote ?? "");
  const [saving, setSaving] = useState(false);

  async function save(clear = false) {
    setSaving(true);
    try {
      const res = await fetch("/api/matches/reminder", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          matchId,
          // datetime-local is local time; send an absolute ISO timestamp.
          followUpAt: clear || !when ? null : new Date(when).toISOString(),
          note: clear ? undefined : note,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? "Could not save reminder");
        return;
      }
      onSaved(data.followUpAt, data.followUpNote);
      if (clear) setWhen("");
      toast.success(clear ? "Reminder cleared" : "Reminder set");
    } catch {
      toast.error("Could not save reminder");
    } finally {
      setSaving(false);
    }
  }

  const sent = !!followUpAt && !!followUpSentAt;

  return (
    <div>
      <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2 flex items-center gap-1.5">
        <BellRing className="w-3.5 h-3.5" />
        Follow-up reminder
      </h3>
      {followUpAt && (
        <p className="text-xs text-gray-500 mb-2">
          {sent ? "Sent" : "Scheduled"} for {format(new Date(followUpAt), "EEE d MMM yyyy, HH:mm")}
          {" "}via Telegram (if connected) and email.
        </p>
      )}
      <div className="flex flex-col gap-2">
        <input
          type="datetime-local"
          value={when}
          min={toLocalInput(new Date().toISOString())}
          onChange={(e) => setWhen(e.target.value)}
          className="border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <input
          type="text"
          value={note}
          maxLength={500}
          onChange={(e) => setNote(e.target.value)}
          placeholder="What to follow up on (optional)"
          className="border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <div className="flex items-center gap-3">
          <button
            onClick={() => save(false)}
            disabled={saving || !when}
            className="flex items-center gap-1.5 text-sm text-blue-600 font-medium hover:underline disabled:opacity-50"
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {followUpAt ? "Update reminder" : "Set reminder"}
          </button>
          {followUpAt && (
            <button onClick={() => save(true)} disabled={saving} className="text-sm text-gray-500 hover:underline">
              Clear
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
