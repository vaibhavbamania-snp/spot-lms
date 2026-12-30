'use client';

import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { API_BASE_URL, apiFetch, getAccessToken } from '@/lib/api';
import { downloadAuthenticatedFile, formatDateTime } from '@/lib/utils';
import { Card, Badge, Skeleton } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

interface AuditRow {
  id: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  ipAddress?: string | null;
  detailsJson?: string | null;
  createdAt: string;
  actor?: { fullName: string; email: string; role: string } | null;
}

export default function AdminAuditPage() {
  const [logs, setLogs] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<{ logs: AuditRow[] }>('/admin/audit-logs')
      .then((d) => setLogs(d.logs))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <Skeleton className="h-72 w-full" />;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-ink-primary">Audit Logs & Compliance Reports</h1>
          <p className="text-sm text-ink-secondary">Immutable ledger of authentication, approvals, moderation, and configuration changes.</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Button size="sm" variant="secondary" onClick={() => void downloadAuthenticatedFile(`${API_BASE_URL}/admin/reports/export?type=audit&format=csv`, 'spot_audit.csv', getAccessToken())}>
            <Download className="w-4 h-4" aria-hidden="true" /> Audit CSV
          </Button>
          <Button size="sm" variant="secondary" onClick={() => void downloadAuthenticatedFile(`${API_BASE_URL}/admin/reports/export?type=warnings&format=csv`, 'spot_violations.csv', getAccessToken())}>
            <Download className="w-4 h-4" aria-hidden="true" /> Warnings CSV
          </Button>
          <Button size="sm" onClick={() => void downloadAuthenticatedFile(`${API_BASE_URL}/admin/reports/export?type=warnings&format=pdf`, 'spot_violations.pdf', getAccessToken())}>
            <Download className="w-4 h-4" aria-hidden="true" /> Warnings PDF
          </Button>
        </div>
      </div>

      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="border-b border-surface-border uppercase text-ink-muted">
              <tr>
                <th className="py-3 px-3">Timestamp</th>
                <th className="py-3 px-3">Actor</th>
                <th className="py-3 px-3">Action</th>
                <th className="py-3 px-3">Entity</th>
                <th className="py-3 px-3">IP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="py-2.5 px-3 font-mono">{formatDateTime(l.createdAt)}</td>
                  <td className="py-2.5 px-3">{l.actor ? `${l.actor.fullName} (${l.actor.role})` : 'System'}</td>
                  <td className="py-2.5 px-3"><Badge variant="emerald">{l.action}</Badge></td>
                  <td className="py-2.5 px-3 font-mono">{l.entityType}</td>
                  <td className="py-2.5 px-3 font-mono text-ink-muted">{l.ipAddress || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
