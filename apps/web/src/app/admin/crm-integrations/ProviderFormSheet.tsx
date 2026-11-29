'use client';

// The connection-details form in a sheet: "Edit" on a CRM, and "Add by hand" (create mode: no AI, no token exchange).

import { Check, Plus, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { FieldError, FieldHint, Label } from '@/components/ui/Label';
import { Select } from '@/components/ui/Select';
import { toast } from '@/components/ui/toast';
import { cn } from '@/lib/cn';
import { validateDetails } from './crm-data';
import { useCrm } from './store';
import { Sheet } from './ui-bits';
import type { AuthFieldDef, AuthType, CrmProvider } from './types';

type Row = { bodyField: string; source: string };

export function ProviderFormSheet({ open, onClose, provider, onCreated }: {
  open: boolean; onClose: () => void;
  /** Edit this CRM; omit for "Add by hand". */
  provider?: CrmProvider;
  onCreated?: (p: CrmProvider) => void;
}) {
  // Mounted only while open, so every open starts from the saved values.
  return open ? <Form onClose={onClose} provider={provider} onCreated={onCreated} /> : null;
}

function Form({ onClose, provider, onCreated }: { onClose: () => void; provider?: CrmProvider; onCreated?: (p: CrmProvider) => void }) {
  const { api } = useCrm();
  const uid = useId();
  const creating = !provider;
  const [name, setName] = useState('');
  const [description, setDescription] = useState(provider?.description ?? '');
  const [baseUrl, setBaseUrl] = useState(provider?.baseUrl ?? '');
  const [authType, setAuthType] = useState<AuthType>(provider?.authType ?? 'bearer');
  const [fields, setFields] = useState<AuthFieldDef[]>(provider?.authFieldDefs ?? [{ key: 'token', label: 'Token', secret: true }]);
  const [loginPath, setLoginPath] = useState(provider?.tokenLoginPath ?? '');
  const [loginMethod, setLoginMethod] = useState(provider?.tokenLoginMethod || 'POST');
  const [loginBody, setLoginBody] = useState<Row[]>(Object.entries(provider?.tokenLoginBodyMapping ?? {}).map(([bodyField, source]) => ({ bodyField, source })));
  const [tokenPath, setTokenPath] = useState(provider?.tokenResponsePath ?? '');
  const [expiryPath, setExpiryPath] = useState(provider?.tokenExpiryPath ?? '');
  const [expirySeconds, setExpirySeconds] = useState(provider?.tokenExpirySeconds ?? 0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const patchField = (i: number, p: Partial<AuthFieldDef>) => setFields((f) => f.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const patchRow = (i: number, p: Partial<Row>) => setLoginBody((r) => r.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const id = (k: string) => `${uid}-${k}`;

  async function save() {
    const e = validateDetails({ baseUrl, authType, fields, loginPath });
    if (creating && !name.trim()) e.name = 'Give this CRM a name';
    setErrors(e);
    setServerError(null);
    if (Object.keys(e).length) return;
    setBusy(true);
    const base = { description: description.trim(), baseUrl: baseUrl.trim(), authFieldDefs: fields.map((f) => ({ ...f, key: f.key.trim(), label: f.label.trim() })) };
    if (creating) {
      const r = await api.addByHand({ name: name.trim(), ...base, authType: authType as 'bearer' | 'api_key' | 'basic' });
      setBusy(false);
      if (!r.ok) return setServerError(r.error);
      toast(`${r.data.name} added as a draft`);
      onCreated?.(r.data);
    } else {
      const r = await api.saveProvider(provider.id, {
        ...base, authType,
        ...(authType === 'token_exchange' ? {
          tokenLoginPath: loginPath.trim(), tokenLoginMethod: loginMethod,
          tokenLoginBodyMapping: Object.fromEntries(loginBody.filter((x) => x.bodyField.trim()).map((x) => [x.bodyField.trim(), x.source])),
          tokenResponsePath: tokenPath.trim(), tokenExpiryPath: expiryPath.trim(), tokenExpirySeconds: expirySeconds,
        } : {}),
      });
      setBusy(false);
      if (!r.ok) return setServerError(r.error);
      toast('Connection details saved');
    }
    onClose();
  }

  return (
    <Sheet
      open onClose={onClose} title={creating ? 'Add a CRM by hand' : `Edit ${provider.name}`}
      footer={<>
        <Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
        <Button loading={busy} onClick={save} leftIcon={<Check className="h-4 w-4" />}>{creating ? 'Add CRM' : 'Save'}</Button>
      </>}
    >
      <div className="space-y-4">
        {creating && (
          <div>
            <Label htmlFor={id('name')}>Name</Label>
            <Input id={id('name')} autoFocus value={name} invalid={!!errors.name} placeholder="e.g. Mindbody" onChange={(e) => setName(e.target.value)} />
            <FieldError message={errors.name} />
          </div>
        )}
        <div>
          <Label htmlFor={id('desc')}>Description</Label>
          <Input id={id('desc')} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What it handles, e.g. Bookings and memberships" />
        </div>
        <div>
          <Label htmlFor={id('url')}>Base URL</Label>
          <Input id={id('url')} className="font-mono text-[14px]" value={baseUrl} invalid={!!errors.baseUrl} placeholder="https://api.example.com" onChange={(e) => setBaseUrl(e.target.value)} />
          <FieldError message={errors.baseUrl} />
        </div>
        <div>
          <Label htmlFor={id('auth')}>How it signs in</Label>
          <Select id={id('auth')} value={authType} onChange={(e) => setAuthType(e.target.value as AuthType)}>
            <option value="bearer">Bearer token</option>
            <option value="api_key">API key</option>
            <option value="basic">Username and password</option>
            {!creating && <option value="token_exchange">Login for a token (token exchange)</option>}
          </Select>
        </div>

        <fieldset>
          <legend className="mb-1.5 text-[14px] font-medium text-slate-700">Fields each business enters</legend>
          <div className="space-y-2">
            {fields.map((f, i) => (
              <div key={i}>
                <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2 sm:grid-cols-[132px_minmax(0,1fr)_auto_40px]">
                  <Input aria-label={`Field ${i + 1} key`} className="font-mono text-[14px]" placeholder="key, e.g. api_key" value={f.key} invalid={!!errors[`field-${i}`]} onChange={(e) => patchField(i, { key: e.target.value })} />
                  <Input aria-label={`Field ${i + 1} label`} placeholder="Label" value={f.label} onChange={(e) => patchField(i, { label: e.target.value })} />
                  <label className="flex h-10 items-center gap-2 text-[14px] text-site-ink/70">
                    <input type="checkbox" className="h-4 w-4 accent-site-ink2" checked={f.secret} onChange={(e) => patchField(i, { secret: e.target.checked })} />
                    Secret
                  </label>
                  <IconButton tone="danger" label={`Remove field ${i + 1}`} onClick={() => setFields((x) => x.filter((_, j) => j !== i))}><Trash2 /></IconButton>
                </div>
                <FieldError message={errors[`field-${i}`]} />
              </div>
            ))}
            <Button size="sm" variant="outline" leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => setFields((x) => [...x, { key: '', label: '', secret: true }])}>Add field</Button>
          </div>
          <FieldHint>Whatever this CRM needs from each business, such as an API key, a token or a branch ID.</FieldHint>
        </fieldset>

        {authType === 'token_exchange' && (
          <div className="space-y-4 rounded-[14px] border border-dashed border-site-ink/25 p-4">
            <p className="text-[14px] leading-5 text-site-ink/60">This CRM also needs a login step: it trades the fields above for a short-lived token, and refreshes it when it expires.</p>
            <div className="grid grid-cols-[96px_minmax(0,1fr)] gap-3">
              <div>
                <Label htmlFor={id('lm')}>Method</Label>
                <Select id={id('lm')} value={loginMethod} onChange={(e) => setLoginMethod(e.target.value)}><option>POST</option><option>GET</option></Select>
              </div>
              <div>
                <Label htmlFor={id('lp')}>Login path</Label>
                <Input id={id('lp')} className="font-mono text-[14px]" value={loginPath} invalid={!!errors.loginPath} placeholder="/usertoken/issue" onChange={(e) => setLoginPath(e.target.value)} />
                <FieldError message={errors.loginPath} />
              </div>
            </div>
            <fieldset>
              <legend className="mb-1.5 text-[14px] font-medium text-slate-700">Login request body</legend>
              <div className="space-y-2">
                {loginBody.map((row, i) => {
                  const fixed = row.source.startsWith('const:');
                  return (
                    <div key={i} className={cn('grid gap-2', fixed ? 'grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_40px]' : 'grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_40px]')}>
                      <Input aria-label={`Body field ${i + 1}`} placeholder="Field, e.g. Username" value={row.bodyField} onChange={(e) => patchRow(i, { bodyField: e.target.value })} />
                      <Select aria-label={`Body field ${i + 1} value`} value={fixed ? 'const:' : row.source} onChange={(e) => patchRow(i, { source: e.target.value })}>
                        {fields.filter((f) => f.key.trim()).map((f) => <option key={f.key} value={f.key}>Use {f.label || f.key}</option>)}
                        <option value="const:">Fixed value…</option>
                      </Select>
                      {fixed && <Input aria-label={`Body field ${i + 1} fixed value`} placeholder="Fixed value" value={row.source.slice(6)} onChange={(e) => patchRow(i, { source: `const:${e.target.value}` })} />}
                      <IconButton tone="danger" label={`Remove body field ${i + 1}`} onClick={() => setLoginBody((r) => r.filter((_, j) => j !== i))}><Trash2 /></IconButton>
                    </div>
                  );
                })}
                <Button size="sm" variant="outline" leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => setLoginBody((r) => [...r, { bodyField: '', source: fields[0]?.key || 'const:' }])}>Add field</Button>
              </div>
            </fieldset>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <Label htmlFor={id('tp')}>Token in the response</Label>
                <Input id={id('tp')} className="font-mono text-[14px]" value={tokenPath} placeholder="AccessToken" onChange={(e) => setTokenPath(e.target.value)} />
              </div>
              <div>
                <Label htmlFor={id('ep')}>Expiry in the response</Label>
                <Input id={id('ep')} className="font-mono text-[14px]" value={expiryPath} placeholder="ExpiresIn" onChange={(e) => setExpiryPath(e.target.value)} />
              </div>
              <div>
                <Label htmlFor={id('es')}>Or a fixed lifetime (seconds)</Label>
                <Input id={id('es')} type="number" min={0} value={expirySeconds || ''} placeholder="3300" onChange={(e) => setExpirySeconds(Number(e.target.value) || 0)} />
              </div>
            </div>
          </div>
        )}

        {serverError && <p role="alert" className="text-[14px] font-medium text-red-600">{serverError}</p>}
      </div>
    </Sheet>
  );
}
