import { useState } from 'react';
import {
  CheckCircle2,
  Download,
  Edit3,
  ExternalLink,
  Loader2,
  Plus,
  Rocket,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { api, openExternalUrl } from '../../lib/api';
import { formatBytes } from '../../lib/ansiLog';
import type { ReleaseItem, RepoRefItem } from '../../types';
import { MarkdownView } from '../common/MarkdownView';

export function isValidReleaseTag(tag: string): boolean {
  const trimmed = tag.trim();
  return trimmed.length > 0 && !/\s/.test(trimmed);
}

interface ReleaseStudioViewProps {
  owner: string;
  repo: string;
  signedIn: boolean;
  releases: ReleaseItem[];
  refs: RepoRefItem[];
  onReleasesChanged: (next: ReleaseItem[]) => void;
}

export function ReleaseStudioView({
  owner,
  repo,
  signedIn,
  releases,
  refs,
  onReleasesChanged,
}: ReleaseStudioViewProps) {
  const [composerOpen, setComposerOpen] = useState(false);
  const [editingReleaseId, setEditingReleaseId] = useState<number | null>(null);
  const [tagName, setTagName] = useState('');
  const [targetRef, setTargetRef] = useState('main');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [isDraft, setIsDraft] = useState(true);
  const [isPrerelease, setIsPrerelease] = useState(false);
  const [previewNotes, setPreviewNotes] = useState(false);

  const [uploadTargetId, setUploadTargetId] = useState<number | null>(null);
  const [assetPath, setAssetPath] = useState('');
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const refreshReleases = async () => {
    const fresh = await api.getReleases(owner, repo);
    onReleasesChanged(fresh);
  };

  const openNewComposer = () => {
    setEditingReleaseId(null);
    setTagName('');
    const defaultBranch = refs.find((r) => r.kind === 'branch')?.name ?? 'main';
    setTargetRef(defaultBranch);
    setTitle('');
    setBody('');
    setIsDraft(true);
    setIsPrerelease(false);
    setPreviewNotes(false);
    setComposerOpen(true);
  };

  const openEditComposer = (rel: ReleaseItem) => {
    setEditingReleaseId(rel.id);
    setTagName(rel.tag_name);
    setTitle(rel.name);
    setBody(rel.body);
    setIsDraft(rel.draft);
    setIsPrerelease(rel.prerelease);
    setPreviewNotes(false);
    setComposerOpen(true);
  };

  const handleGenerateGithubNotes = async () => {
    if (!isValidReleaseTag(tagName)) {
      setStatusMsg('Enter a valid tag name (e.g. v0.3.0) before generating release notes.');
      return;
    }
    setBusy(true);
    setStatusMsg(null);
    try {
      const prevTag = releases.find((r) => !r.draft)?.tag_name;
      const res = await api.generateReleaseNotes(
        owner,
        repo,
        tagName.trim(),
        targetRef || undefined,
        prevTag,
      );
      if (!title.trim() && res.name) setTitle(res.name);
      setBody(res.body);
      setStatusMsg('Auto-generated release notes from GitHub.');
    } catch (e) {
      setStatusMsg(`Generate notes failed: ${String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateAiNotes = async () => {
    if (!isValidReleaseTag(tagName)) {
      setStatusMsg('Enter a tag name first so AI knows which release to draft.');
      return;
    }
    setBusy(true);
    setStatusMsg(null);
    try {
      const recent = releases
        .slice(0, 2)
        .map((r) => `${r.tag_name}: ${r.name}`)
        .join(', ');
      const res = await api.askAi(
        `Draft concise, developer-friendly GitHub release notes in Markdown for ${owner}/${repo} tag "${tagName.trim()}" (previous releases: ${recent || 'none'}).\n` +
          `Use sections: ### Highlights, ### Changes, and ### Upgrade Notes.\n` +
          (body.trim() ? `\nRefine and tighten this existing draft:\n${body.slice(0, 3500)}` : ''),
      );
      setBody(res.answer);
      setStatusMsg(`Drafted release notes with ${res.provider}.`);
    } catch (e) {
      setStatusMsg(`AI notes failed: ${String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRelease = async () => {
    if (!isValidReleaseTag(tagName)) {
      setStatusMsg('Tag name is required and cannot contain spaces.');
      return;
    }
    setBusy(true);
    setStatusMsg(null);
    try {
      if (editingReleaseId) {
        await api.updateRelease(owner, repo, editingReleaseId, {
          tagName: tagName.trim(),
          name: title.trim() || tagName.trim(),
          body,
          draft: isDraft,
          prerelease: isPrerelease,
        });
        setStatusMsg(`Updated release ${tagName.trim()}.`);
      } else {
        await api.createRelease(owner, repo, {
          tagName: tagName.trim(),
          name: title.trim() || tagName.trim(),
          body,
          targetCommitish: targetRef || undefined,
          draft: isDraft,
          prerelease: isPrerelease,
        });
        setStatusMsg(
          isDraft
            ? `Saved draft release ${tagName.trim()}.`
            : `Published release ${tagName.trim()}!`,
        );
      }
      setComposerOpen(false);
      await refreshReleases();
    } catch (e) {
      setStatusMsg(`Save release failed: ${String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const handlePublishDraft = async (rel: ReleaseItem) => {
    setBusy(true);
    setStatusMsg(null);
    try {
      await api.updateRelease(owner, repo, rel.id, { draft: false });
      setStatusMsg(`Published release ${rel.tag_name}!`);
      await refreshReleases();
    } catch (e) {
      setStatusMsg(`Publish failed: ${String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteRelease = async (rel: ReleaseItem) => {
    setBusy(true);
    setStatusMsg(null);
    try {
      await api.deleteRelease(owner, repo, rel.id);
      setStatusMsg(`Deleted release ${rel.tag_name}.`);
      await refreshReleases();
    } catch (e) {
      setStatusMsg(`Delete failed: ${String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleUploadAsset = async (rel: ReleaseItem) => {
    if (!rel.upload_url || !assetPath.trim()) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const uploaded = await api.uploadReleaseAsset(rel.upload_url, assetPath.trim());
      setStatusMsg(`Uploaded asset "${uploaded.name}" (${formatBytes(uploaded.size)}) to ${rel.tag_name}.`);
      setAssetPath('');
      setUploadTargetId(null);
      await refreshReleases();
    } catch (e) {
      setStatusMsg(`Asset upload failed: ${String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-5xl space-y-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-4">
        <div>
          <h2 className="text-base font-bold text-[var(--gh-text)]">Release Studio</h2>
          <p className="text-xs text-[var(--gh-muted)]">
            Draft, auto-generate notes, upload local binaries/archives, and publish GitHub Releases without opening a browser tab.
          </p>
        </div>
        {signedIn && (
          <button
            type="button"
            onClick={openNewComposer}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--gh-accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--gh-accent-hover)]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New Release</span>
          </button>
        )}
      </div>

      {statusMsg && (
        <div className="flex items-center justify-between rounded-lg border border-[var(--gh-accent-border)] bg-[var(--gh-panel)] px-3.5 py-2 text-xs text-[var(--gh-text)]">
          <span>{statusMsg}</span>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            className="ml-2 text-[var(--gh-subtle)] hover:text-[var(--gh-text)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Release Composer / Editor */}
      {composerOpen && (
        <div className="space-y-3 rounded-xl border border-[var(--gh-accent-border)] bg-[var(--gh-surface)] p-4 text-xs">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[var(--gh-text)]">
              {editingReleaseId ? `Edit Release (${tagName})` : 'Draft New Release'}
            </h3>
            <button
              type="button"
              onClick={() => setComposerOpen(false)}
              className="text-[var(--gh-subtle)] hover:text-[var(--gh-text)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="space-y-1">
              <span className="text-[11px] font-semibold text-[var(--gh-muted)]">Tag Name *</span>
              <input
                type="text"
                value={tagName}
                onChange={(e) => setTagName(e.target.value)}
                placeholder="v0.3.0"
                className="w-full rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2.5 py-1.5 font-mono text-xs text-[var(--gh-text)] outline-none focus:border-[var(--gh-accent-border)]"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] font-semibold text-[var(--gh-muted)]">Target Branch / Commit</span>
              <input
                type="text"
                value={targetRef}
                onChange={(e) => setTargetRef(e.target.value)}
                placeholder="main"
                disabled={Boolean(editingReleaseId)}
                className="w-full rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2.5 py-1.5 text-xs text-[var(--gh-text)] outline-none focus:border-[var(--gh-accent-border)] disabled:opacity-50"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] font-semibold text-[var(--gh-muted)]">Release Title</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="GitHelm v0.3.0 — CI Command Deck"
                className="w-full rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2.5 py-1.5 text-xs text-[var(--gh-text)] outline-none focus:border-[var(--gh-accent-border)]"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPreviewNotes(false)}
                className={`rounded px-2.5 py-1 text-[11px] font-semibold ${
                  !previewNotes
                    ? 'bg-[var(--gh-accent-subtle)] text-[var(--gh-accent)]'
                    : 'text-[var(--gh-muted)]'
                }`}
              >
                Write
              </button>
              <button
                type="button"
                onClick={() => setPreviewNotes(true)}
                className={`rounded px-2.5 py-1 text-[11px] font-semibold ${
                  previewNotes
                    ? 'bg-[var(--gh-accent-subtle)] text-[var(--gh-accent)]'
                    : 'text-[var(--gh-muted)]'
                }`}
              >
                Preview
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={busy}
                onClick={handleGenerateGithubNotes}
                className="inline-flex items-center gap-1 rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2.5 py-1 text-[11px] font-semibold text-[var(--gh-text)] hover:border-[var(--gh-accent-border)] disabled:opacity-50"
              >
                <Wand2 className="h-3 w-3 text-[var(--gh-accent)]" />
                <span>Auto-Generate Notes</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleGenerateAiNotes}
                className="inline-flex items-center gap-1 rounded border border-[var(--gh-accent-border)] bg-[var(--gh-accent-subtle)] px-2.5 py-1 text-[11px] font-semibold text-[var(--gh-accent)] disabled:opacity-50"
              >
                <Sparkles className="h-3 w-3" />
                <span>Draft with AI</span>
              </button>
            </div>
          </div>

          {previewNotes ? (
            <div className="min-h-36 rounded-lg border border-[var(--gh-border)] bg-[var(--gh-panel)] p-3.5">
              <MarkdownView content={body || '_No release notes yet._'} />
            </div>
          ) : (
            <textarea
              rows={7}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Describe what shipped in this release (Markdown supported)..."
              className="w-full rounded-lg border border-[var(--gh-border)] bg-[var(--gh-panel)] p-3 font-mono text-xs text-[var(--gh-text)] outline-none focus:border-[var(--gh-accent-border)]"
            />
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-4">
              <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-[var(--gh-muted)]">
                <input
                  type="checkbox"
                  checked={isDraft}
                  onChange={(e) => setIsDraft(e.target.checked)}
                  className="accent-[var(--gh-accent)]"
                />
                <span>Save as Draft</span>
              </label>
              <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-[var(--gh-muted)]">
                <input
                  type="checkbox"
                  checked={isPrerelease}
                  onChange={(e) => setIsPrerelease(e.target.checked)}
                  className="accent-[var(--gh-accent)]"
                />
                <span>Pre-release</span>
              </label>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                className="rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] px-3 py-1.5 font-semibold text-[var(--gh-muted)] hover:text-[var(--gh-text)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy || !isValidReleaseTag(tagName)}
                onClick={handleSaveRelease}
                className="inline-flex items-center gap-1.5 rounded-md bg-[var(--gh-accent)] px-3.5 py-1.5 font-semibold text-white hover:bg-[var(--gh-accent-hover)] disabled:opacity-50"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Rocket className="h-3.5 w-3.5" />}
                <span>{isDraft ? 'Save Draft' : editingReleaseId ? 'Update Release' : 'Publish Release'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Existing Releases List */}
      {releases.length === 0 ? (
        <div className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-10 text-center text-xs text-[var(--gh-subtle)]">
          No releases published yet.
        </div>
      ) : (
        <div className="space-y-3">
          {releases.map((rel) => (
            <div
              key={rel.id}
              className="rounded-xl border border-[var(--gh-border)] bg-[var(--gh-surface)] p-4 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Tag className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
                  <h3 className="text-sm font-bold text-[var(--gh-text)]">
                    {rel.name} <span className="font-mono text-[var(--gh-accent)]">({rel.tag_name})</span>
                  </h3>
                  {rel.draft && (
                    <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                      Draft
                    </span>
                  )}
                  {rel.prerelease && (
                    <span className="rounded-full border border-sky-500/40 bg-sky-500/15 px-2 py-0.5 text-[10px] font-semibold text-sky-300">
                      Pre-release
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-[var(--gh-subtle)]">
                    {rel.published_at ? rel.published_at.slice(0, 10) : 'Unpublished'}
                  </span>
                  {signedIn && rel.draft && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handlePublishDraft(rel)}
                      className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      <span>Publish</span>
                    </button>
                  )}
                  {signedIn && (
                    <>
                      <button
                        type="button"
                        onClick={() => openEditComposer(rel)}
                        className="inline-flex items-center gap-1 rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2 py-1 text-[11px] text-[var(--gh-muted)] hover:text-[var(--gh-text)]"
                      >
                        <Edit3 className="h-3 w-3" />
                        <span>Edit</span>
                      </button>
                      {rel.upload_url && (
                        <button
                          type="button"
                          onClick={() =>
                            setUploadTargetId((prev) => (prev === rel.id ? null : rel.id))
                          }
                          className="inline-flex items-center gap-1 rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] px-2 py-1 text-[11px] text-[var(--gh-muted)] hover:text-[var(--gh-text)]"
                        >
                          <Upload className="h-3 w-3" />
                          <span>Upload Asset</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleDeleteRelease(rel)}
                        className="rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] p-1 text-[var(--gh-subtle)] hover:border-red-500/40 hover:text-red-300"
                        title="Delete release"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </>
                  )}
                  {rel.html_url && (
                    <button
                      type="button"
                      onClick={() => openExternalUrl(rel.html_url)}
                      className="rounded border border-[var(--gh-border)] bg-[var(--gh-panel)] p-1 text-[var(--gh-subtle)] hover:text-[var(--gh-text)]"
                      title="Open release on github.com"
                    >
                      <ExternalLink className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>

              {uploadTargetId === rel.id && (
                <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-[var(--gh-accent-border)] bg-[var(--gh-panel)] p-2.5">
                  <input
                    type="text"
                    value={assetPath}
                    onChange={(e) => setAssetPath(e.target.value)}
                    placeholder="Absolute path to local binary/archive (e.g. E:\Projects\GitHelm\dist\GitHelm.msi)"
                    className="min-w-64 flex-1 rounded border border-[var(--gh-border)] bg-[var(--gh-surface)] px-2.5 py-1 font-mono text-[11px] text-[var(--gh-text)] outline-none"
                  />
                  <button
                    type="button"
                    disabled={busy || !assetPath.trim()}
                    onClick={() => handleUploadAsset(rel)}
                    className="inline-flex items-center gap-1 rounded bg-[var(--gh-accent)] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[var(--gh-accent-hover)] disabled:opacity-50"
                  >
                    <Upload className="h-3 w-3" />
                    <span>Upload</span>
                  </button>
                </div>
              )}

              {rel.body && (
                <div className="mt-2 max-h-64 overflow-y-auto rounded bg-[var(--gh-panel)] p-3.5">
                  <MarkdownView content={rel.body} />
                </div>
              )}

              {rel.assets.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {rel.assets.map((asset) => (
                    <button
                      key={asset.name}
                      type="button"
                      onClick={() => openExternalUrl(asset.browser_download_url)}
                      className="flex items-center gap-1.5 rounded-md border border-[var(--gh-border)] bg-[var(--gh-panel)] px-3 py-1.5 text-[var(--gh-text)] hover:border-[var(--gh-accent-border)]"
                    >
                      <Download className="h-3.5 w-3.5 text-[var(--gh-accent)]" />
                      <span>{asset.name}</span>
                      <span className="text-[10px] text-[var(--gh-subtle)]">
                        {formatBytes(asset.size)} · {asset.download_count} dl
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
