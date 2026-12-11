"use client";

import { useState } from "react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { Loader2, MessageCircle, Mail, Webhook, RefreshCw } from "lucide-react";

interface Props {
  telegramChatId: string | null;
  emailDigest: string;
  webhookUrl: string | null;
  webhookSecret: string | null;
}

export default function NotificationSettings({
  telegramChatId,
  emailDigest,
  webhookUrl,
  webhookSecret,
}: Props) {
  const router = useRouter();
  const [chatId, setChatId] = useState(telegramChatId ?? "");
  const [digest, setDigest] = useState(emailDigest);
  const [saving, setSaving] = useState(false);
  const [hookUrl, setHookUrl] = useState(webhookUrl ?? "");
  const [secret, setSecret] = useState(webhookSecret);

  async function handleSave(regenerateWebhookSecret = false) {
    setSaving(true);
    try {
      const res = await fetch("/api/profile/notifications", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          telegramChatId: chatId || null,
          emailDigest: digest,
          webhookUrl: hookUrl.trim() || null,
          regenerateWebhookSecret,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? "Failed to save");
        return;
      }
      setSecret(data.webhookSecret ?? null);
      toast.success(regenerateWebhookSecret ? "New signing secret generated" : "Notification settings saved");
      router.refresh();
    } catch {
      toast.error("Failed to save");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <h1 className="text-xl font-bold text-gray-900">Notifications</h1>

      {/* Telegram */}
      <div className="bg-white rounded-xl border border-gray-200 p-6 space-y-4">
        <h2 className="font-semibold text-gray-900 text-sm flex items-center gap-2">
          <MessageCircle className="w-4 h-4 text-blue-500" />
          Telegram Alerts
        </h2>
        <p className="text-xs text-gray-500">
          Get instant push alerts with inline action buttons when new matches
          are found.
        </p>
        <div className="bg-gray-50 rounded-lg p-3 text-xs text-gray-600 space-y-1">
          <p className="font-medium">Setup:</p>
          <p>
            1. Search{" "}
            <a
              href="https://t.me/OpenJobPulseBot"
              target="_blank"
              className="text-blue-600 font-medium"
            >
              @OpenJobPulseBot
            </a>{" "}
            on Telegram
          </p>
          <p>2. Send /start to get your Chat ID</p>
          <p>3. Paste the Chat ID below</p>
        </div>
        <input
          type="text"
          placeholder="e.g. 123456789"
          value={chatId}
          onChange={(e) => setChatId(e.target.value)}
          className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </div>

      {/* Email digest */}
      <div className="bg-white rounded-xl border border-gray-200 p-6 space-y-4">
        <h2 className="font-semibold text-gray-900 text-sm flex items-center gap-2">
          <Mail className="w-4 h-4 text-gray-400" />
          Email Digest
        </h2>
        <div className="grid grid-cols-2 gap-3">
          {[
            { value: "instant", label: "Instant", desc: "Every new match" },
            { value: "daily", label: "Daily", desc: "8am every day" },
            { value: "weekly", label: "Weekly", desc: "Monday mornings" },
            { value: "none", label: "None", desc: "Email disabled" },
          ].map((opt) => (
            <button
              key={opt.value}
              onClick={() => setDigest(opt.value)}
              className={`p-3 rounded-xl border-2 text-left transition-colors ${
                digest === opt.value
                  ? "border-blue-500 bg-blue-50"
                  : "border-gray-200 hover:border-gray-300"
              }`}
            >
              <p
                className={`text-sm font-medium ${
                  digest === opt.value ? "text-blue-700" : "text-gray-700"
                }`}
              >
                {opt.label}
              </p>
              <p className="text-xs text-gray-500 mt-0.5">{opt.desc}</p>
            </button>
          ))}
        </div>
      </div>

      {/* Outbound webhook */}
      <div className="bg-white rounded-xl border border-gray-200 p-6 space-y-4">
        <h2 className="font-semibold text-gray-900 text-sm flex items-center gap-2">
          <Webhook className="w-4 h-4 text-purple-500" />
          Webhook
        </h2>
        <p className="text-xs text-gray-500">
          Get a JSON POST for every new match — connect Slack, Discord, Zapier or n8n.
          Must be a public https:// URL. Each request carries an{" "}
          <code className="bg-gray-100 px-1 rounded">X-OJP-Signature</code> header
          (HMAC-SHA256 of <code className="bg-gray-100 px-1 rounded">timestamp.body</code>) signed with the secret below.
        </p>
        <input
          type="url"
          placeholder="https://hooks.example.com/openjobpulse"
          value={hookUrl}
          onChange={(e) => setHookUrl(e.target.value)}
          className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        {secret && hookUrl.trim() === (webhookUrl ?? "") && (
          <div className="bg-gray-50 rounded-lg p-3 text-xs text-gray-600 space-y-2">
            <p className="font-medium">Signing secret</p>
            <code className="block break-all bg-white border border-gray-200 rounded px-2 py-1.5">{secret}</code>
            <button
              type="button"
              onClick={() => handleSave(true)}
              disabled={saving}
              className="flex items-center gap-1.5 text-blue-600 hover:text-blue-700"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Generate a new secret
            </button>
          </div>
        )}
      </div>

      <button
        onClick={() => handleSave()}
        disabled={saving}
        className="w-full flex items-center justify-center gap-2 bg-blue-600 text-white rounded-xl py-3 font-medium hover:bg-blue-700 transition-colors disabled:opacity-60"
      >
        {saving && <Loader2 className="w-4 h-4 animate-spin" />}
        Save Notification Settings
      </button>
    </div>
  );
}