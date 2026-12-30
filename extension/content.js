// Injects "Git It!" + Tag/Note popover + "Open in GitHelm" onto GitHub repository headers.
(() => {
  'use strict';

  const GROUP_ID = 'githelm-clipper-group';
  const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
  const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;
  const RESERVED = new Set([
    'about', 'account', 'apps', 'codespaces', 'collections', 'copilot', 'customer-stories',
    'dashboard', 'enterprise', 'events', 'explore', 'features', 'github-copilot', 'issues',
    'login', 'logout', 'marketplace', 'new', 'notifications', 'organizations', 'orgs',
    'pricing', 'pulls', 'readme', 'resources', 'search', 'security', 'settings', 'signup',
    'site', 'solutions', 'sponsors', 'stars', 'team', 'topics', 'trending', 'users', 'watching',
  ]);

  const LABELS = {
    idle: 'Git It!',
    busy: 'Saving…',
    got: 'Got It ✓',
    error: 'Git It! (retry)',
  };

  function repoFromPage() {
    const segs = location.pathname.split('/').filter(Boolean);
    if (segs.length < 2) return null;
    const [owner, repo] = segs;
    if (RESERVED.has(owner.toLowerCase()) || !OWNER_RE.test(owner) || !REPO_RE.test(repo)) return null;
    const nwo = document.querySelector('meta[name="octolytics-dimension-repository_nwo"]')?.content;
    if (nwo) return nwo.toLowerCase() === `${owner}/${repo}`.toLowerCase() ? nwo : null;
    const header = document.querySelector('#repository-container-header, [data-testid="repository-container-header"]');
    return header ? `${owner}/${repo}` : null;
  }

  function send(msg) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(msg, (res) => {
          if (chrome.runtime.lastError) resolve({ ok: false, error: chrome.runtime.lastError.message });
          else resolve(res ?? { ok: false, error: 'No response from extension.' });
        });
      } catch {
        resolve({ ok: false, error: 'GitHelm Clipper was updated. Reload this page.' });
      }
    });
  }

  function setState(btn, state, title = '') {
    btn.dataset.state = state;
    btn.textContent = LABELS[state];
    btn.title = title;
    btn.setAttribute('aria-busy', state === 'busy' ? 'true' : 'false');
  }

  function createGroup(fullName) {
    const group = document.createElement('div');
    group.id = GROUP_ID;
    group.className = 'githelm-clipper-group';
    group.dataset.repo = fullName;

    const mainBtn = document.createElement('button');
    mainBtn.type = 'button';
    mainBtn.className = 'btn btn-sm githelm-btn githelm-btn-crimson';
    setState(mainBtn, 'idle');

    const moreBtn = document.createElement('button');
    moreBtn.type = 'button';
    moreBtn.className = 'btn btn-sm githelm-btn';
    moreBtn.textContent = '▾';
    moreBtn.title = 'Add tags, note, or open in GitHelm';

    const popover = document.createElement('div');
    popover.className = 'githelm-popover';
    popover.hidden = true;
    popover.innerHTML = `
      <h4>GitHelm Clipper — ${fullName}</h4>
      <input type="text" class="gh-tags" placeholder="Tags (comma-separated: rust, ai, ui)" />
      <input type="text" class="gh-collection" placeholder="Collection (e.g. To Try)" />
      <textarea rows="2" class="gh-note" placeholder="Personal note (why you saved this repo)…"></textarea>
      <div class="githelm-popover-actions">
        <a class="githelm-open-link" href="githelm://repo/${fullName}">Open in GitHelm ↗</a>
        <button type="button" class="githelm-save-btn">Save with Note</button>
      </div>
    `;

    const tagsInput = popover.querySelector('.gh-tags');
    const colInput = popover.querySelector('.gh-collection');
    const noteInput = popover.querySelector('.gh-note');
    const saveNoteBtn = popover.querySelector('.githelm-save-btn');

    async function doSave(withMetadata) {
      if (mainBtn.dataset.state === 'busy') return;
      setState(mainBtn, 'busy');
      const payload = {
        type: 'add',
        fullName,
        tags: withMetadata ? tagsInput.value.split(',').map((s) => s.trim()).filter(Boolean) : [],
        collection: withMetadata ? colInput.value.trim() : '',
        note: withMetadata ? noteInput.value.trim() : '',
      };
      const res = await send(payload);
      if (group.dataset.repo !== fullName) return;
      if (res.ok) {
        setState(mainBtn, 'got', `Saved to ${res.repo}`);
        popover.hidden = true;
      } else if (res.code === 'not-configured') {
        setState(mainBtn, 'error', res.error);
        send({ type: 'openOptions' });
      } else {
        setState(mainBtn, 'error', res.error);
      }
    }

    mainBtn.addEventListener('click', () => doSave(false));
    moreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      popover.hidden = !popover.hidden;
    });
    saveNoteBtn.addEventListener('click', () => doSave(true));
    document.addEventListener('click', (e) => {
      if (!group.contains(e.target)) popover.hidden = true;
    });

    send({ type: 'status', fullName }).then((res) => {
      if (group.dataset.repo !== fullName) return;
      if (res.ok && res.got) {
        setState(mainBtn, 'got', `Saved in ${res.repo}`);
        if (res.hit) {
          tagsInput.value = (res.hit.tags || []).join(', ');
          colInput.value = res.hit.collection || '';
          noteInput.value = res.hit.note || '';
        }
      }
    });

    group.append(mainBtn, moreBtn, popover);
    return group;
  }

  function sync() {
    const fullName = repoFromPage();
    let group = document.getElementById(GROUP_ID);
    if (group && group.dataset.repo !== fullName) {
      (group.closest('li[data-githelm-li]') ?? group).remove();
      group = null;
    }
    if (!fullName) return;
    const slot = document.querySelector('ul.pagehead-actions');
    if (!slot) return;
    if (!group) {
      group = createGroup(fullName);
      const li = document.createElement('li');
      li.dataset.githelmLi = '';
      li.appendChild(group);
      slot.prepend(li);
    }
  }

  let scheduled = false;
  function scheduleSync() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      sync();
    });
  }

  sync();
  document.addEventListener('turbo:load', scheduleSync);
  window.addEventListener('popstate', scheduleSync);
  new MutationObserver(scheduleSync).observe(document.body, { childList: true, subtree: true });
})();
