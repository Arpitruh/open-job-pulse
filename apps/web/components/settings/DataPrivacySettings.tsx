"use client";

import { useState } from "react";
import { signOut } from "next-auth/react";
import { toast } from "sonner";
import { Download, Loader2, Trash2 } from "lucide-react";

interface Props {
  email: string;
  hasPassword: boolean;
}

export default function DataPrivacySettings({ email, hasPassword }: Props) {
  const [confirming, setConfirming] = useState(false);
  const [confirmEmail, setConfirmEmail] = useState("");
  const [password, setPassword] = useState("");
  const [deleting, setDeleting] = useState(false);

  async function handleDelete() {
    setDeleting(true);
    try {
      const res = await fetch("/api/profile/account", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmEmail, password: hasPassword ? password : undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? "Could not delete your account");
        return;
      }
      toast.success("Your account has been deleted");
      await signOut({ callbackUrl: "/" });
    } catch {
      toast.error("Could not delete your account");
    } finally {
      setDeleting(false);
    }
  }

  const canDelete = confirmEmail.trim().toLowerCase() === email.toLowerCase() && (!hasPassword || password.length > 0);

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-6 space-y-5">
      <h2 className="font-semibold text-gray-900 text-sm">Your data</h2>

      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-gray-800">Export your data</p>
          <p className="text-xs text-gray-500 mt-0.5">
            Download your profile, resume text, tracked jobs, notes, AI history and credit
            history as a JSON file. Passwords and API keys are never included.
          </p>
        </div>
        <a
          href="/api/profile/export"
          className="flex items-center gap-1.5 px-3 py-2 border border-gray-200 rounded-lg text-sm text-gray-700 hover:bg-gray-50 flex-shrink-0"
        >
          <Download className="w-4 h-4" />
          Export
        </a>
      </div>

      <div className="border-t border-gray-100 pt-5">
        <p className="text-sm font-medium text-red-700">Delete your account</p>
        <p className="text-xs text-gray-500 mt-0.5">
          Permanently deletes your profile, tracked jobs, notes, cover letters and history. An
          active subscription is cancelled first. This cannot be undone.
        </p>

        {!confirming ? (
          <button
            onClick={() => setConfirming(true)}
            className="mt-3 flex items-center gap-1.5 px-3 py-2 border border-red-200 text-red-700 rounded-lg text-sm hover:bg-red-50"
          >
            <Trash2 className="w-4 h-4" />
            Delete account…
          </button>
        ) : (
          <div className="mt-3 space-y-3 rounded-lg border border-red-200 bg-red-50 p-4">
            <label className="block text-xs font-medium text-gray-700">
              Type <span className="font-semibold">{email}</span> to confirm
              <input
                type="email"
                value={confirmEmail}
                onChange={(e) => setConfirmEmail(e.target.value)}
                autoComplete="off"
                className="mt-1 w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-red-500"
              />
            </label>
            {hasPassword && (
              <label className="block text-xs font-medium text-gray-700">
                Current password
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  className="mt-1 w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-red-500"
                />
              </label>
            )}
            <div className="flex gap-2">
              <button
                onClick={handleDelete}
                disabled={!canDelete || deleting}
                className="flex items-center gap-1.5 px-3 py-2 bg-red-600 text-white rounded-lg text-sm font-medium hover:bg-red-700 disabled:opacity-50"
              >
                {deleting && <Loader2 className="w-4 h-4 animate-spin" />}
                Permanently delete my account
              </button>
              <button
                onClick={() => { setConfirming(false); setConfirmEmail(""); setPassword(""); }}
                className="px-3 py-2 border border-gray-200 rounded-lg text-sm text-gray-600 bg-white hover:bg-gray-50"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
