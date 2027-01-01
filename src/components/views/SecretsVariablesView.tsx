import { useEffect, useState } from 'react';
import { KeyRound, Lock, Plus, RefreshCw, Save, Trash2, Variable } from 'lucide-react';
import { api } from '../../lib/api';
import type { RepoSecretsBundle } from '../../types';

interface SecretsVariablesViewProps {
  owner: string;
  repo: string;
  signedIn: boolean;
}

export function isValidActionsKeyName(name: string): boolean {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name.trim());
}

export function SecretsVariablesView({ owner, repo, signedIn }: SecretsVariablesViewProps) {
  const [bundle, setBundle] = useState<RepoSecretsBundle | null>(null);
  const [selectedEnv, setSelectedEnv] = useState<string>('');
  const [secretName, setSecretName] = useState('');
  const [secretValue, setSecretValue] = useState('');
  const [varName, setVarName] = useState('');
  const [varValue, setVarValue] = useState('');
  const [editingVarName, setEditingVarName] = useState<string | null>(null);
  const [editingVarValue, setEditingVarValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async (env = selectedEnv) => {
    if (!signedIn) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.getRepoSecretsBundle(owner, repo, env || undefined);
      setBundle(res);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void load(selectedEnv);
  }, [owner, repo, signedIn, selectedEnv]);

  if (!signedIn) {
    return (
      <div className="p-8 text-center text-xs text-[var(--gh-subtle)]">
        Sign in to manage GitHub Actions secrets and variables.
      </div>
    );
  }

  const envArg = selectedEnv || undefined;

  return (
    <div className="space-y-5 p-6 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-4">
        <div>
          <div className="flex items-center gap-2 text-sm font-bold text-[var(--gh-text)]">
            <KeyRound className="h-4 w-4 text-[var(--gh-accent)]" />
            <span>Actions Secrets &amp; Variables Manager</span>
          </div>
          <p className="mt-1 text-[11px] text-[var(--gh-subtle)]">
            Secrets are encrypted locally in Rust using NaCl sealed-box (Curve25519 + XSalsa20-Poly1305)
            against GitHub&apos;s public key before upload.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Scope: repository or environment"
            value={selectedEnv}
            onChange={(e) => setSelectedEnv(e.target.value)}
            className="rounded-md border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-2.5 py-1.5 text-xs text-[var(--gh-text)]"
          >
            <option value="">Repository Scope</option>
            {(bundle?.environments ?? []).map((env) => (
              <option key={env} value={env}>
                Environment: {env}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={busy}
            onClick={() => load(selectedEnv)}
            className="flex items-center gap-1.5 rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2.5 py-1.5 font-medium text-[var(--gh-text)] hover:border-[var(--gh-accent-border)] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-emerald-300">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3.5 py-2 text-red-300">
          {error}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Encrypted Secrets Column */}
        <div className="space-y-3 rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-4">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 font-bold text-[var(--gh-text)]">
              <Lock className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
              <span>Encrypted Secrets ({bundle?.secrets.length ?? 0})</span>
            </h3>
            <span className="font-mono text-[10px] text-emerald-400">sealed-box</span>
          </div>

          <div className="space-y-2 rounded-lg border border-[var(--gh-border)] bg-[var(--gh-canvas)] p-3">
            <input
              type="text"
              value={secretName}
              onChange={(e) => setSecretName(e.target.value.toUpperCase())}
              placeholder="SECRET_NAME (e.g. TAURI_SIGNING_PRIVATE_KEY)"
              className="w-full rounded border border-[var(--gh-border)] bg-[var(--gh-surface)] px-2.5 py-1.5 font-mono text-xs text-[var(--gh-text)] focus:border-[var(--gh-accent)] focus:outline-none"
            />
            <textarea
              rows={2}
              value={secretValue}
              onChange={(e) => setSecretValue(e.target.value)}
              placeholder="Plaintext secret value (encrypted locally before upload)…"
              className="w-full rounded border border-[var(--gh-border)] bg-[var(--gh-surface)] px-2.5 py-1.5 font-mono text-xs text-[var(--gh-text)] focus:border-[var(--gh-accent)] focus:outline-none"
            />
            <button
              type="button"
              disabled={busy || !isValidActionsKeyName(secretName) || !secretValue}
              onClick={async () => {
                setBusy(true);
                setError(null);
                setNotice(null);
                try {
                  const msg = await api.upsertRepoActionsSecret(
                    owner,
                    repo,
                    secretName.trim(),
                    secretValue,
                    envArg,
                  );
                  setNotice(msg);
                  setSecretName('');
                  setSecretValue('');
                  await load(selectedEnv);
                } catch (e) {
                  setError(String(e));
                } finally {
                  setBusy(false);
                }
              }}
              className="flex items-center gap-1.5 rounded-md bg-[var(--gh-accent)] px-3 py-1.5 font-semibold text-white hover:opacity-90 disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Encrypt &amp; Save Secret</span>
            </button>
          </div>

          <div className="space-y-1.5">
            {(bundle?.secrets ?? []).length === 0 ? (
              <div className="py-6 text-center text-[11px] text-[var(--gh-subtle)]">
                No secrets configured in this scope.
              </div>
            ) : (
              (bundle?.secrets ?? []).map((s) => (
                <div
                  key={s.name}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="truncate font-mono font-semibold text-[var(--gh-text)]">
                      {s.name}
                    </div>
                    <div className="text-[10px] text-[var(--gh-subtle)]">
                      Updated {s.updated_at.slice(0, 10)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setSecretName(s.name)}
                      className="rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2 py-1 text-[10px] text-[var(--gh-muted)] hover:text-[var(--gh-text)]"
                    >
                      Rotate
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        setError(null);
                        setNotice(null);
                        try {
                          const msg = await api.deleteRepoActionsSecret(owner, repo, s.name, envArg);
                          setNotice(msg);
                          await load(selectedEnv);
                        } catch (e) {
                          setError(String(e));
                        } finally {
                          setBusy(false);
                        }
                      }}
                      title={`Delete secret ${s.name}`}
                      className="rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] p-1 text-[var(--gh-subtle)] hover:border-red-500/40 hover:text-red-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Plaintext Variables Column */}
        <div className="space-y-3 rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-4">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 font-bold text-[var(--gh-text)]">
              <Variable className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
              <span>Actions Variables ({bundle?.variables.length ?? 0})</span>
            </h3>
            <span className="font-mono text-[10px] text-[var(--gh-subtle)]">plaintext</span>
          </div>

          <div className="space-y-2 rounded-lg border border-[var(--gh-border)] bg-[var(--gh-canvas)] p-3">
            <input
              type="text"
              value={varName}
              onChange={(e) => setVarName(e.target.value.toUpperCase())}
              placeholder="VARIABLE_NAME (e.g. DEPLOY_REGION)"
              className="w-full rounded border border-[var(--gh-border)] bg-[var(--gh-surface)] px-2.5 py-1.5 font-mono text-xs text-[var(--gh-text)] focus:border-[var(--gh-accent)] focus:outline-none"
            />
            <input
              type="text"
              value={varValue}
              onChange={(e) => setVarValue(e.target.value)}
              placeholder="Variable value…"
              className="w-full rounded border border-[var(--gh-border)] bg-[var(--gh-surface)] px-2.5 py-1.5 font-mono text-xs text-[var(--gh-text)] focus:border-[var(--gh-accent)] focus:outline-none"
            />
            <button
              type="button"
              disabled={busy || !isValidActionsKeyName(varName)}
              onClick={async () => {
                setBusy(true);
                setError(null);
                setNotice(null);
                try {
                  const exists = (bundle?.variables ?? []).some(
                    (v) => v.name.toUpperCase() === varName.trim().toUpperCase(),
                  );
                  const msg = await api.upsertRepoActionsVariable(
                    owner,
                    repo,
                    varName.trim(),
                    varValue,
                    exists,
                    envArg,
                  );
                  setNotice(msg);
                  setVarName('');
                  setVarValue('');
                  await load(selectedEnv);
                } catch (e) {
                  setError(String(e));
                } finally {
                  setBusy(false);
                }
              }}
              className="flex items-center gap-1.5 rounded-md border border-[var(--gh-accent-border)] bg-[var(--gh-accent-subtle)] px-3 py-1.5 font-semibold text-[var(--gh-text)] hover:brightness-110 disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Save Variable</span>
            </button>
          </div>

          <div className="space-y-1.5">
            {(bundle?.variables ?? []).length === 0 ? (
              <div className="py-6 text-center text-[11px] text-[var(--gh-subtle)]">
                No variables configured in this scope.
              </div>
            ) : (
              (bundle?.variables ?? []).map((v) => {
                const isEditing = editingVarName === v.name;
                return (
                  <div
                    key={v.name}
                    className="rounded-lg border border-[var(--gh-border)] bg-[var(--gh-canvas)] px-3 py-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-mono font-semibold text-[var(--gh-text)]">
                        {v.name}
                      </span>
                      <div className="flex items-center gap-1">
                        {!isEditing && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingVarName(v.name);
                              setEditingVarValue(v.value);
                            }}
                            className="rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2 py-0.5 text-[10px] text-[var(--gh-muted)] hover:text-[var(--gh-text)]"
                          >
                            Edit
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            setError(null);
                            setNotice(null);
                            try {
                              const msg = await api.deleteRepoActionsVariable(
                                owner,
                                repo,
                                v.name,
                                envArg,
                              );
                              setNotice(msg);
                              await load(selectedEnv);
                            } catch (e) {
                              setError(String(e));
                            } finally {
                              setBusy(false);
                            }
                          }}
                          title={`Delete variable ${v.name}`}
                          className="rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] p-1 text-[var(--gh-subtle)] hover:border-red-500/40 hover:text-red-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {isEditing ? (
                      <div className="mt-2 flex gap-1.5">
                        <input
                          type="text"
                          value={editingVarValue}
                          onChange={(e) => setEditingVarValue(e.target.value)}
                          className="flex-1 rounded border border-[var(--gh-border)] bg-[var(--gh-surface)] px-2 py-1 font-mono text-xs text-[var(--gh-text)]"
                        />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            setError(null);
                            setNotice(null);
                            try {
                              const msg = await api.upsertRepoActionsVariable(
                                owner,
                                repo,
                                v.name,
                                editingVarValue,
                                true,
                                envArg,
                              );
                              setNotice(msg);
                              setEditingVarName(null);
                              await load(selectedEnv);
                            } catch (e) {
                              setError(String(e));
                            } finally {
                              setBusy(false);
                            }
                          }}
                          className="flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                        >
                          <Save className="h-3 w-3" />
                          <span>Save</span>
                        </button>
                      </div>
                    ) : (
                      <div className="mt-1 truncate font-mono text-[11px] text-[var(--gh-muted)]">
                        {v.value}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
