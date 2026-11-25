"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { DatabaseBackup, Download, Mail, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/use-toast";

export function BackupCenterControls({ emailConfigured }: { emailConfigured: boolean }) {
  const router = useRouter();
  const { toast } = useToast();
  const [running, setRunning] = useState(false);
  const [emailing, setEmailing] = useState(false);

  async function runSnapshot(sendEmail: boolean) {
    if (running || emailing) return;
    if (sendEmail) setEmailing(true);
    else setRunning(true);

    try {
      const res = await fetch("/api/backups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sendEmail }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast({
          title: data.error ?? "Backup snapshot failed",
          variant: "destructive",
        });
        return;
      }
      const backup = data.backup;
      toast({
        title: sendEmail && backup?.emailSent
          ? "Backup verified & digest emailed"
          : "Verified backup snapshot completed",
        description: backup
          ? `${backup.counts.totalRecords.toLocaleString()} records verified · SHA-256 ${backup.checksum.slice(0, 12)}…`
          : undefined,
      });
      router.refresh();
    } catch {
      toast({
        title: "Network error — please try again",
        variant: "destructive",
      });
    } finally {
      setRunning(false);
      setEmailing(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        type="button"
        variant="outline"
        disabled={running || emailing}
        onClick={() => runSnapshot(false)}
      >
        {running ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        ) : (
          <DatabaseBackup className="h-4 w-4" aria-hidden="true" />
        )}
        {running ? "Verifying Snapshot…" : "Run Snapshot Now"}
      </Button>

      {emailConfigured && (
        <Button
          type="button"
          variant="outline"
          disabled={running || emailing}
          onClick={() => runSnapshot(true)}
        >
          {emailing ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Mail className="h-4 w-4" aria-hidden="true" />
          )}
          {emailing ? "Sending Digest…" : "Run & Email Digest"}
        </Button>
      )}

      <Button asChild>
        <a href="/api/backups/export">
          <Download className="h-4 w-4" aria-hidden="true" />
          Download Full JSON Backup
        </a>
      </Button>
    </div>
  );
}
