/* ============================================================
   ui.js — Task pane DOM rendering & event handlers
   ============================================================ */

const UI = (() => {

  // ---- Element references ----
  const get = (id) => document.getElementById(id);


  // ---- Progress indicator ----

  function showProgress(label = 'Checking references…', pct = null) {
    const el = get('progress');
    const fill = get('progress-fill');
    const lbl  = get('progress-label');
    el.classList.remove('hidden');
    lbl.textContent = label;
    if (pct !== null) fill.style.width = `${pct}%`;
  }

  function updateProgress(label, pct) {
    get('progress-label').textContent = label;
    if (pct !== null) get('progress-fill').style.width = `${pct}%`;
  }

  function hideProgress() {
    get('progress').classList.add('hidden');
    get('progress-fill').style.width = '0%';
  }


  // ---- Status bar ----

  function updateStatusBar(stats) {
    const bar = get('status-bar');
    bar.classList.remove('hidden');
    get('stat-errors').textContent   = `${stats.errors} error${stats.errors !== 1 ? 's' : ''}`;
    get('stat-warnings').textContent = `${stats.warnings} warning${stats.warnings !== 1 ? 's' : ''}`;
    get('stat-verified').textContent = `${stats.verified} verified`;
    get('stat-total').textContent    = `${stats.total} reference${stats.total !== 1 ? 's' : ''}`;
  }

  function hideStatusBar() {
    get('status-bar').classList.add('hidden');
  }


  // ---- Empty state ----

  function showEmptyState() {
    get('empty-state').classList.remove('hidden');
    get('results-list').innerHTML = '';
  }

  function hideEmptyState() {
    get('empty-state').classList.add('hidden');
  }


  // ---- "No references found" message ----

  function showNoRefsMessage() {
    get('results-list').innerHTML = `
      <div class="no-refs-msg">
        <strong>No references found</strong>
        Make sure your document has a section heading "References" followed by your reference list.
      </div>`;
    hideEmptyState();
  }


  // ---- Build the full results list ----

  function renderResults(checkedRefs) {
    hideEmptyState();
    const list = get('results-list');
    list.innerHTML = '';

    if (!checkedRefs || checkedRefs.length === 0) {
      showNoRefsMessage();
      return;
    }

    // Compute stats
    let errors = 0, warnings = 0, verified = 0;
    for (const ref of checkedRefs) {
      errors   += (ref.issues || []).filter(i => i.severity === 'error').length;
      warnings += (ref.issues || []).filter(i => i.severity === 'warning').length;
      if (ref.crossref && ref.crossref.status === 'verified') verified++;
    }

    updateStatusBar({
      errors, warnings, verified, total: checkedRefs.length
    });

    // Render each card
    checkedRefs.forEach((ref, idx) => {
      const card = buildCard(ref, idx);
      list.appendChild(card);
    });
  }


  // ---- Build a single reference card ----

  function buildCard(ref, idx) {
    const issues    = ref.issues || [];
    const crossref  = ref.crossref || null;
    const fields    = ref.fields || {};
    const raw       = fields.raw || '';

    const hasErrors   = issues.some(i => i.severity === 'error');
    const hasWarnings = issues.some(i => i.severity === 'warning');
    const isVerified  = crossref && crossref.status === 'verified';
    const isUnverified = !crossref || crossref.status === 'not_found' || crossref.status === 'skipped';

    let cardClass = 'ref-card';
    if (hasErrors)        cardClass += ' has-errors';
    else if (hasWarnings) cardClass += ' has-warnings';
    else if (isVerified)  cardClass += ' verified';
    else                  cardClass += ' unverified';

    const statusIcon = hasErrors ? '❌' : hasWarnings ? '⚠️' : isVerified ? '✅' : '📋';

    const snippet = raw.length > 120
      ? raw.substring(0, 117) + '…'
      : raw;

    const typeLabel = fields.type || 'unknown';
    const typeBadgeClass = `ref-type-badge type-${typeLabel}`;

    const card = document.createElement('div');
    card.className = cardClass;
    card.dataset.idx = idx;

    card.innerHTML = `
      <div class="ref-card-header" onclick="UI.toggleCard(${idx})">
        <span class="ref-status-icon">${statusIcon}</span>
        <span class="ref-snippet">${escapeHtml(snippet)}</span>
        <span class="${typeBadgeClass}">${escapeHtml(typeLabel)}</span>
      </div>
      <div class="ref-card-body" id="card-body-${idx}" style="display:none;">
        ${buildCrossRefBadge(crossref)}
        ${buildMismatches(crossref)}
        ${buildIssuesList(issues)}
        ${buildCardActions(ref, idx)}
      </div>
    `;

    return card;
  }


  function buildCrossRefBadge(crossref) {
    if (!crossref) return '';

    const map = {
      verified:  { cls: 'verified',   icon: '✅', text: 'Verified via CrossRef' },
      mismatch:  { cls: 'unverified', icon: '⚠️', text: 'Found in CrossRef — metadata differs' },
      not_found: { cls: 'unverified', icon: '🔍', text: 'Not found in CrossRef' },
      error:     { cls: 'error',      icon: '⚠️', text: 'CrossRef lookup failed' },
      skipped:   { cls: 'pending',    icon: '—',  text: 'CrossRef lookup skipped (no DOI or title)' },
      pending:   { cls: 'pending',    icon: '⏳', text: 'CrossRef lookup pending…' }
    };

    const info = map[crossref.status] || map.pending;
    return `<div class="crossref-badge ${info.cls}">${info.icon} ${info.text}</div>`;
  }


  function buildMismatches(crossref) {
    if (!crossref || !crossref.mismatches || crossref.mismatches.length === 0) return '';

    const rows = crossref.mismatches.map(m => `
      <div class="mismatch-row">
        <span class="mismatch-field">${escapeHtml(m.field)}:</span>
        ${m.isSuggestion
          ? `<span class="mismatch-expected">Suggested: ${escapeHtml(m.expected)}</span>`
          : `<span class="mismatch-found">${escapeHtml(m.found)}</span>
             → <span class="mismatch-expected">${escapeHtml(m.expected)}</span>`
        }
      </div>
    `).join('');

    return `
      <div class="crossref-mismatches">
        <h4>CrossRef metadata differences:</h4>
        ${rows}
      </div>
    `;
  }


  function buildIssuesList(issues) {
    if (!issues || issues.length === 0) {
      return '<p class="ms-font-xs" style="color:#107c10;padding:4px 0;">No formatting issues found.</p>';
    }

    const items = issues.map((issue, i) => {
      const icon = issue.severity === 'error' ? '✗'
                 : issue.severity === 'warning' ? '⚠'
                 : 'ℹ';
      return `
        <li class="issue-item severity-${issue.severity}">
          <span class="issue-icon">${icon}</span>
          <span class="issue-text">
            <span class="issue-field">${escapeHtml(issue.field)}:</span>
            <span class="issue-msg"> ${escapeHtml(issue.message)}</span>
            ${issue.suggestion && issue.suggestion !== issue.message
              ? `<span class="issue-suggestion">Suggestion: ${escapeHtml(issue.suggestion)}</span>`
              : ''}
          </span>
        </li>
      `;
    }).join('');

    return `<ul class="issues-list">${items}</ul>`;
  }


  function buildCardActions(ref, idx) {
    const issues = ref.issues || [];
    const fixableIssues = issues.filter(i => i.autofix);
    const hasAutofix = fixableIssues.length > 0;

    const fixBtn = hasAutofix
      ? `<button class="btn-fix" onclick="App.applyFix(${idx})">Apply Fix (${fixableIssues.length})</button>`
      : '';

    const jumpBtn = `<button class="btn-jump" onclick="App.jumpTo(${idx})">Jump to ↗</button>`;

    const commentBtn = (ref.issues && ref.issues.length > 0)
      ? `<button class="btn-jump" onclick="App.addComment(${idx})">Add Comment</button>`
      : '';

    return `<div class="card-actions">${fixBtn}${jumpBtn}${commentBtn}</div>`;
  }


  // ---- Toggle card expand/collapse ----

  function toggleCard(idx) {
    const body = get(`card-body-${idx}`);
    if (!body) return;
    body.style.display = body.style.display === 'none' ? 'block' : 'none';
  }


  // ---- Update a single card after fix applied ----

  function updateCard(idx, ref) {
    const existingCard = document.querySelector(`[data-idx="${idx}"]`);
    if (!existingCard) return;
    const wasOpen = get(`card-body-${idx}`)?.style.display !== 'none';
    const newCard = buildCard(ref, idx);
    existingCard.replaceWith(newCard);
    if (wasOpen) {
      const newBody = get(`card-body-${idx}`);
      if (newBody) newBody.style.display = 'block';
    }
  }


  // ---- Update CrossRef badge on a card (during async lookup) ----

  function updateCrossRefBadge(idx, crossref) {
    const body = get(`card-body-${idx}`);
    if (!body) return;
    const badge = body.querySelector('.crossref-badge');
    if (badge) {
      const temp = document.createElement('div');
      temp.innerHTML = buildCrossRefBadge(crossref);
      badge.replaceWith(temp.firstElementChild);
    }
    // Also update mismatches
    const existingMismatches = body.querySelector('.crossref-mismatches');
    if (existingMismatches) existingMismatches.remove();
    const badgeEl = body.querySelector('.crossref-badge');
    if (badgeEl && crossref.mismatches && crossref.mismatches.length > 0) {
      const temp = document.createElement('div');
      temp.innerHTML = buildMismatches(crossref);
      badgeEl.after(temp.firstElementChild);
    }
  }


  // ---- Show button disabled state during processing ----

  function setCheckButtonState(loading) {
    const btn = get('btn-check');
    btn.disabled = loading;
    btn.querySelector('.ms-Button-label').textContent =
      loading ? 'Checking…' : 'Check References';
  }


  // ---- Show error toast ----

  function showError(message) {
    const list = get('results-list');
    list.innerHTML = `
      <div class="no-refs-msg">
        <strong>Error</strong>
        ${escapeHtml(message)}
      </div>`;
    hideEmptyState();
    hideProgress();
  }


  // ---- Clear everything ----

  function clear() {
    get('results-list').innerHTML = '';
    hideStatusBar();
    hideProgress();
    showEmptyState();
  }


  // ---- Utility: escape HTML ----

  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }


  return {
    showProgress,
    updateProgress,
    hideProgress,
    updateStatusBar,
    hideStatusBar,
    showEmptyState,
    hideEmptyState,
    showNoRefsMessage,
    renderResults,
    toggleCard,
    updateCard,
    updateCrossRefBadge,
    setCheckButtonState,
    showError,
    clear,
    escapeHtml
  };

})();
