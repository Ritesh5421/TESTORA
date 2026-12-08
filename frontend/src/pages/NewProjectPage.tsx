import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import {
  ArrowRight,
  CheckCircle2,
  FileWarning,
  Globe2,
  Lock,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { DEFAULT_CRAWL_CONFIG, type PreflightResult } from '@wta/contracts';
import { api, getErrorMessage } from '../lib/api.js';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Field,
  PageHeader,
  inputClassName,
} from '../components/ui.js';

export default function NewProjectPage() {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [authorizationNote, setAuthorizationNote] = useState('');
  const [authorized, setAuthorized] = useState(false);
  const [maxPages, setMaxPages] = useState(DEFAULT_CRAWL_CONFIG.maxPages);
  const [maxDepth, setMaxDepth] = useState(DEFAULT_CRAWL_CONFIG.maxDepth);
  const [preflight, setPreflight] = useState<PreflightResult | null>(null);
  const [preflightLoading, setPreflightLoading] = useState(false);
  const [preflightError, setPreflightError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: () =>
      api.createProject({
        name: name.trim(),
        url: preflight?.ok ? preflight.normalizedUrl : url.trim(),
        authorizationConfirmed: true,
        authorizationNote: authorizationNote.trim() || undefined,
        config: {
          ...DEFAULT_CRAWL_CONFIG,
          maxPages,
          maxDepth,
        },
      }),
    onSuccess: (project) => {
      toast.success('Project created', {
        description: 'You can start the first scan from the project page.',
      });
      navigate(`/projects/${project.id}`);
    },
    onError: (error) => setFormError(getErrorMessage(error)),
  });

  const preflightOk = preflight?.ok === true;
  const canCreate = preflightOk && authorized && name.trim().length > 0;

  async function runPreflight() {
    setPreflightError(null);
    setFormError(null);
    setPreflight(null);
    if (url.trim().length < 4) {
      setPreflightError('Enter a full website URL, for example https://example.com.');
      return;
    }
    setPreflightLoading(true);
    try {
      const result = await api.preflight(url.trim());
      setPreflight(result);
      if (!result.ok) setPreflightError(`${result.code}: ${result.message}`);
      if (result.ok && name.trim().length === 0) {
        try {
          setName(new URL(result.normalizedUrl).hostname);
        } catch {
          // Hostname autofill is best effort.
        }
      }
    } catch (error) {
      setPreflightError(getErrorMessage(error));
    } finally {
      setPreflightLoading(false);
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    if (!authorized) {
      setFormError('Confirm that you are authorized to test this website.');
      return;
    }
    if (!preflightOk) {
      setFormError('Run a successful preflight before creating the project.');
      return;
    }
    create.mutate();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="New target"
        title="Add a website"
        description="The engine only accepts public HTTP(S) pages. Preflight resolves DNS, rejects private and loopback addresses, and confirms the target is reachable before any crawl."
      />

      <form onSubmit={onSubmit} className="grid gap-4 lg:grid-cols-[1.15fr_0.85fr]">
        <Card>
          <CardHeader
            title="Target details"
            description="A display name and the exact public URL to test."
          />
          <div className="space-y-5 p-5">
            <Field
              label="Project name"
              htmlFor="project-name"
              hint="Used in dashboards, run history and reports."
            >
              <input
                id="project-name"
                className={inputClassName}
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Acme marketing site"
                maxLength={120}
                autoFocus
              />
            </Field>

            <Field
              label="Website URL"
              htmlFor="website-url"
              hint="Include the scheme. Redirects are followed only within the same site."
            >
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Globe2 className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-faint" />
                  <input
                    id="website-url"
                    className={`${inputClassName} pl-9`}
                    value={url}
                    onChange={(event) => {
                      setUrl(event.target.value);
                      setPreflight(null);
                      setPreflightError(null);
                    }}
                    placeholder="https://example.com"
                    inputMode="url"
                    maxLength={2_048}
                  />
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  loading={preflightLoading}
                  icon={<Search className="size-3.5" />}
                  onClick={() => void runPreflight()}
                  disabled={url.trim().length < 4}
                >
                  Preflight
                </Button>
              </div>
            </Field>

            {preflightError ? (
              <div className="flex items-start gap-2 rounded-lg border border-danger/25 bg-danger/[0.06] px-3 py-2.5 text-xs leading-5 text-danger">
                <FileWarning className="mt-0.5 size-4 shrink-0" />
                {preflightError}
              </div>
            ) : null}

            {preflight?.ok ? (
              <div className="rounded-lg border border-accent/20 bg-accent/[0.05] p-3">
                <div className="flex items-center gap-2 text-xs font-medium text-accent-bright">
                  <CheckCircle2 className="size-4" /> Preflight passed
                </div>
                <dl className="mt-3 grid gap-2 text-[11px] sm:grid-cols-2">
                  <div>
                    <dt className="text-faint">Normalized URL</dt>
                    <dd className="mt-0.5 break-all font-mono text-ink">
                      {preflight.normalizedUrl}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-faint">Origin / host</dt>
                    <dd className="mt-0.5 break-all font-mono text-ink">
                      {preflight.origin} · {preflight.host}
                    </dd>
                  </div>
                </dl>
              </div>
            ) : null}

            <Field
              label="Authorization note"
              htmlFor="authorization-note"
              hint="Optional reminder of why this target is approved for testing."
            >
              <textarea
                id="authorization-note"
                className={`${inputClassName} h-20 resize-none py-2`}
                value={authorizationNote}
                onChange={(event) => setAuthorizationNote(event.target.value)}
                placeholder="Internal staging site owned by the QA team."
                maxLength={1_000}
              />
            </Field>

            <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-line-strong bg-canvas/40 p-3">
              <input
                type="checkbox"
                className="mt-0.5 size-4 accent-[var(--color-accent)]"
                checked={authorized}
                onChange={(event) => setAuthorized(event.target.checked)}
              />
              <span className="text-xs leading-5 text-muted">
                <span className="font-medium text-ink">I am authorized</span> to run automated tests
                against this website, and it contains only public pages that I may access.
              </span>
            </label>

            {formError ? (
              <div className="rounded-lg border border-danger/25 bg-danger/[0.06] px-3 py-2.5 text-xs text-danger">
                {formError}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
              <Button
                type="submit"
                variant="primary"
                loading={create.isPending}
                disabled={!canCreate}
                icon={<ArrowRight className="size-4" />}
              >
                Create project
              </Button>
              <p className="text-[11px] text-faint">
                {canCreate
                  ? 'Ready. The first run starts from the project page.'
                  : 'Preflight and authorization are required.'}
              </p>
            </div>
          </div>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader
              title="Crawl limits"
              description="Hard caps protect the target and keep runs bounded."
            />
            <div className="grid grid-cols-2 gap-3 p-5">
              <Field label="Max pages" htmlFor="max-pages">
                <input
                  id="max-pages"
                  type="number"
                  min={1}
                  max={200}
                  className={inputClassName}
                  value={maxPages}
                  onChange={(event) =>
                    setMaxPages(Math.max(1, Math.min(200, Number(event.target.value) || 1)))
                  }
                />
              </Field>
              <Field label="Max depth" htmlFor="max-depth">
                <input
                  id="max-depth"
                  type="number"
                  min={0}
                  max={5}
                  className={inputClassName}
                  value={maxDepth}
                  onChange={(event) =>
                    setMaxDepth(Math.max(0, Math.min(5, Number(event.target.value) || 0)))
                  }
                />
              </Field>
              <p className="col-span-2 text-[11px] leading-5 text-faint">
                Requests run sequentially with a bounded page timeout. robots.txt is always
                respected and forms are never submitted.
              </p>
            </div>
          </Card>

          <Card>
            <CardHeader title="Safety rails" description="Always on for every v1 run." />
            <ul className="space-y-3 p-5 text-[11px] leading-5 text-muted">
              {[
                [
                  'SSRF protection',
                  'DNS is resolved and every private, loopback, link-local or metadata address is rejected.',
                ],
                [
                  'Public pages only',
                  'No login, no CAPTCHA solving, no authorization bypass and no form submissions.',
                ],
                [
                  'robots.txt',
                  'The configured user agent respects crawler exclusions on every navigation.',
                ],
                [
                  'Deterministic engine',
                  'No LLM or generative API is used at runtime. Findings come from fixed rules.',
                ],
              ].map(([title, description]) => (
                <li key={title} className="flex gap-2.5">
                  <ShieldCheck className="mt-0.5 size-4 shrink-0 text-accent/80" />
                  <span>
                    <span className="font-medium text-ink">{title}.</span> {description}
                  </span>
                </li>
              ))}
            </ul>
          </Card>

          <div className="flex items-center gap-2 px-1 text-[10px] text-faint">
            <Lock className="size-3" />
            Local single-tenant mode. No accounts, sessions or credentials are stored.
            <Badge tone="neutral" className="ml-auto">
              v1
            </Badge>
          </div>
        </div>
      </form>
    </div>
  );
}
