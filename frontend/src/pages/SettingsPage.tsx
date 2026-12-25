import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bot, Check, Copy, Database, Lock, Server, ShieldCheck, Terminal } from 'lucide-react';
import { toast } from 'sonner';
import { MCP_TOOL_NAMES } from '@wta/contracts';
import { API_BASE_URL, api } from '../lib/api.js';
import { Badge, Button, Card, CardHeader, PageHeader } from '../components/ui.js';

const TOOL_DESCRIPTIONS: Record<(typeof MCP_TOOL_NAMES)[number], string> = {
  list_projects: 'List authorized projects with optional pagination.',
  create_project: 'Create a project after explicit URL authorization.',
  preflight_url: 'Validate a URL against SSRF and reachability policy.',
  start_scan: 'Queue a deterministic scan for an existing project.',
  get_run: 'Read run status, progress, score and severity counts.',
  list_pages: 'List discovered pages with pagination.',
  list_issues: 'List findings, filtered by severity/category/status.',
  get_issue: 'Read full evidence, remediation and occurrences.',
  get_report: 'Get the canonical JSON report document.',
  cancel_run: 'Cancel a queued or running scan.',
};

const MCP_CONFIG = `{
  "mcpServers": {
    "website-testing-agent": {
      "command": "node",
      "args": ["backend/dist/mcp/server.js"],
      "env": {
        "WTA_API_URL": "http://127.0.0.1:4000/api/v1"
      }
    }
  }
}`;

function CopyButton({ value, label = 'Copy' }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      size="sm"
      variant="ghost"
      icon={copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          toast.success('Copied to clipboard');
          window.setTimeout(() => setCopied(false), 1_500);
        } catch {
          toast.error('Clipboard access is unavailable in this browser.');
        }
      }}
    >
      {copied ? 'Copied' : label}
    </Button>
  );
}

function CodeBlock({ code }: { code: string }) {
  return (
    <div className="relative overflow-hidden rounded-lg border border-line bg-canvas">
      <pre className="overflow-x-auto p-4 pr-24 font-mono text-[11px] leading-5 text-muted">
        {code}
      </pre>
      <div className="absolute right-2 top-2">
        <CopyButton value={code} />
      </div>
    </div>
  );
}

export default function SettingsPage() {
  const health = useQuery({
    queryKey: ['health'],
    queryFn: ({ signal }) => api.getHealth(signal),
    refetchInterval: 30_000,
    retry: 1,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Workspace"
        title="Settings & MCP"
        description="Runtime posture, local API details and the optional Model Context Protocol adapter. The scanner itself never calls an LLM."
      />

      <div className="grid gap-4 xl:grid-cols-[1.1fr_1fr]">
        <Card>
          <CardHeader
            title="Runtime posture"
            description="Fixed v1 boundaries that apply to every run."
            action={<Badge tone="success">local only</Badge>}
          />
          <div className="space-y-3 p-5 text-xs">
            {[
              {
                icon: <Lock className="size-3.5" />,
                title: 'Single tenant, no login',
                body: 'The API binds to localhost and is designed for one trusted operator on this machine.',
              },
              {
                icon: <ShieldCheck className="size-3.5" />,
                title: 'Authorized public pages only',
                body: 'Project creation requires explicit authorization. SSRF, private networks and credential-bearing URLs are rejected.',
              },
              {
                icon: <Bot className="size-3.5" />,
                title: 'Deterministic checks, no LLM',
                body: 'Navigation, links, accessibility, forms, layout, SEO, security, performance and content checks are rule-based.',
              },
              {
                icon: <Database className="size-3.5" />,
                title: 'Results persist locally',
                body: 'PostgreSQL stores runs and findings; screenshots and reports live on the local filesystem.',
              },
            ].map((item) => (
              <div
                key={item.title}
                className="flex gap-3 rounded-lg border border-line bg-canvas/40 p-3"
              >
                <span className="mt-0.5 text-accent">{item.icon}</span>
                <div>
                  <p className="font-medium text-ink">{item.title}</p>
                  <p className="mt-1 text-[11px] leading-5 text-muted">{item.body}</p>
                </div>
              </div>
            ))}
            <p className="rounded-lg border border-warning/20 bg-warning/[0.04] px-3 py-2 text-[11px] leading-5 text-warning">
              Forms are audited but never submitted. CAPTCHAs, authentication flows and
              account-gated pages are out of scope.
            </p>
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Local API"
            description="Health and configuration used by the dashboard and MCP client."
            action={<Server className="size-4 text-faint" />}
          />
          <div className="space-y-4 p-5 text-xs">
            <div>
              <p className="font-mono text-[9px] uppercase tracking-widest text-faint">Base URL</p>
              <div className="mt-1.5 flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-md border border-line bg-canvas px-2.5 py-1.5 font-mono text-[11px] text-ink">
                  {API_BASE_URL}
                </code>
                <CopyButton value={API_BASE_URL} />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                tone={
                  health.data?.database === 'up' ? 'success' : health.isError ? 'danger' : 'neutral'
                }
              >
                database {health.data?.database ?? 'checking'}
              </Badge>
              <Badge tone={health.data?.worker.enabled ? 'success' : 'warning'}>
                worker {health.data?.worker.enabled ? 'enabled' : 'disabled'}
              </Badge>
              <Badge tone="neutral">v{health.data?.version ?? '—'}</Badge>
            </div>
            <div className="rounded-lg border border-line bg-canvas/40 p-3">
              <p className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-widest text-faint">
                <Terminal className="size-3" /> Start the stack
              </p>
              <div className="mt-2 space-y-1 font-mono text-[11px] text-muted">
                <p>npm run db:up</p>
                <p>npm run dev</p>
              </div>
            </div>
            <p className="text-[11px] leading-5 text-faint">
              Production starts the backend with <code>npm run start -w @wta/backend</code>. The
              private-target override is disabled by default.
            </p>
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="MCP stdio server"
          description="Optional adapter that exposes backend tools to an MCP client. It uses HTTP only and never touches the database directly."
          action={<Badge tone="neutral">10 tools</Badge>}
        />
        <div className="grid gap-5 p-5 xl:grid-cols-2">
          <div className="space-y-3">
            <p className="font-mono text-[9px] uppercase tracking-widest text-faint">
              Build and run
            </p>
            <CodeBlock code="npm run build -w @wta/backend && npm run mcp:start -w @wta/backend" />
            <p className="text-[11px] leading-5 text-muted">
              For development, run <code>npm run mcp -w @wta/backend</code>. Set{' '}
              <code>WTA_API_URL</code> if the API is not on the default localhost port.
            </p>
          </div>
          <div className="space-y-3">
            <p className="font-mono text-[9px] uppercase tracking-widest text-faint">
              Client configuration
            </p>
            <CodeBlock code={MCP_CONFIG} />
          </div>
        </div>
        <div className="border-t border-line">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-line font-mono text-[9px] uppercase tracking-[0.16em] text-faint">
                <th className="px-5 py-2.5 font-medium">Tool</th>
                <th className="px-5 py-2.5 font-medium">Purpose</th>
              </tr>
            </thead>
            <tbody>
              {MCP_TOOL_NAMES.map((tool) => (
                <tr key={tool} className="border-b border-line/70 last:border-0">
                  <td className="whitespace-nowrap px-5 py-2.5 font-mono text-[11px] text-accent-bright">
                    {tool}
                  </td>
                  <td className="px-5 py-2.5 text-[11px] text-muted">{TOOL_DESCRIPTIONS[tool]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Safety boundaries"
          description="These controls are enforced by the API and engine, not just the UI."
        />
        <div className="grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-3">
          {[
            ['Authorization gate', 'Every project stores a confirmed authorization timestamp.'],
            ['SSRF protection', 'Private, link-local and metadata addresses are blocked.'],
            ['Robots.txt', 'Disallowed same-origin routes are recorded as blocked, not crawled.'],
            ['No form submission', 'Controls and validation are inspected without sending data.'],
            [
              'Artifact containment',
              'Server-generated paths are contained inside the storage root.',
            ],
            ['Report escaping', 'Scanned content is escaped in HTML and CSV is formula-safe.'],
          ].map(([title, body]) => (
            <div key={title} className="rounded-lg border border-line bg-canvas/40 p-3">
              <p className="text-[11px] font-medium text-ink">{title}</p>
              <p className="mt-1 text-[11px] leading-5 text-muted">{body}</p>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
