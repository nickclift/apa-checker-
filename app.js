/* ============================================================
   app.js — Main controller
   Wires together: OfficeBridge, Parser, ApaRules, CrossRef, UI
   ============================================================ */

const App = (() => {

  // State
  let checkedRefs = [];   // Array of { fields, issues, crossref }
  let isRunning   = false;


  // ---- Initialize when Office is ready ----

  OfficeBridge.init()
    .then(() => {
      console.log('APA 7 Reference Checker ready');
    })
    .catch((err) => {
      UI.showError('Could not connect to Word: ' + err.message);
    });


  // ============================================================
  // Main entry point — Check References
  // ============================================================

  async function checkReferences() {
    if (isRunning) return;
    isRunning = true;
    UI.setCheckButtonState(true);
    UI.showProgress('Reading document…', 5);

    try {
      // 1. Read document text
      const docText = await OfficeBridge.getDocumentText();

      // 2. Parse references
      UI.updateProgress('Parsing references…', 15);
      const parsedRefs = Parser.parseAll(docText);

      if (parsedRefs.length === 0) {
        UI.showNoRefsMessage();
        UI.hideProgress();
        UI.setCheckButtonState(false);
        isRunning = false;
        return;
      }

      // 3. Run APA 7 formatting rules
      UI.updateProgress('Checking APA 7 formatting…', 30);
      checkedRefs = parsedRefs.map(fields => ({
        fields,
        issues: ApaRules.check(fields),
        crossref: { status: 'pending', mismatches: [], work: null }
      }));

      // 4. Render initial results (without CrossRef yet)
      UI.renderResults(checkedRefs);
      UI.updateProgress('Verifying sources via CrossRef…', 40);

      // 5. Highlight errors in document
      await OfficeBridge.highlightAllIssues(checkedRefs);

      // 6. CrossRef lookups (sequential, rate-limited)
      const journalRefs = checkedRefs.filter(
        r => r.fields.type === 'journal'
      );
      const total = journalRefs.length;

      for (let i = 0; i < checkedRefs.length; i++) {
        const ref = checkedRefs[i];
        if (ref.fields.type !== 'journal' && !ref.fields.doi) {
          ref.crossref = { status: 'skipped', mismatches: [], work: null };
          continue;
        }

        const pct = 40 + Math.round((i / checkedRefs.length) * 55);
        UI.updateProgress(
          `Verifying source ${i + 1} of ${checkedRefs.length}…`,
          pct
        );

        ref.crossref = await CrossRef.verify(ref.fields);
        UI.updateCrossRefBadge(i, ref.crossref);
      }

      // 7. Final render with all data
      UI.renderResults(checkedRefs);
      UI.hideProgress();

    } catch (err) {
      UI.showError('Error: ' + err.message);
      console.error(err);
    } finally {
      isRunning = false;
      UI.setCheckButtonState(false);
    }
  }


  // ============================================================
  // Apply auto-fix for a specific reference
  // ============================================================

  async function applyFix(idx) {
    const ref = checkedRefs[idx];
    if (!ref) return;

    const fixableIssues = (ref.issues || []).filter(i => i.autofix);
    if (fixableIssues.length === 0) return;

    let currentRaw = ref.fields.raw;
    let applied = 0;

    for (const issue of fixableIssues) {
      try {
        const fixed = issue.autofix(currentRaw);
        if (fixed && fixed !== currentRaw) {
          // Apply fix in document
          const success = await OfficeBridge.applyAutofix(currentRaw, issue.autofix);
          if (success) {
            currentRaw = fixed;
            applied++;
          }
        }
      } catch (e) {
        console.warn('Autofix failed for issue:', issue, e);
      }
    }

    if (applied > 0) {
      // Re-parse the corrected reference
      const newFields = Parser.parse(currentRaw);
      newFields.raw = currentRaw;
      const newIssues = ApaRules.check(newFields);

      checkedRefs[idx] = {
        fields: newFields,
        issues: newIssues,
        crossref: ref.crossref
      };

      UI.updateCard(idx, checkedRefs[idx]);
      updateStatusBarFromState();
    }
  }


  // ============================================================
  // Jump to reference in document
  // ============================================================

  async function jumpTo(idx) {
    const ref = checkedRefs[idx];
    if (!ref) return;
    await OfficeBridge.scrollToReference(ref.fields.raw.substring(0, 80));
  }


  // ============================================================
  // Add comment to reference in document
  // ============================================================

  async function addComment(idx) {
    const ref = checkedRefs[idx];
    if (!ref) return;

    const issues = ref.issues || [];
    if (issues.length === 0) return;

    const commentLines = ['APA 7 Issues:'];
    for (const issue of issues) {
      commentLines.push(`• [${issue.severity.toUpperCase()}] ${issue.field}: ${issue.message}`);
      if (issue.suggestion && typeof issue.suggestion === 'string' && issue.suggestion.length < 200) {
        commentLines.push(`  Suggestion: ${issue.suggestion}`);
      }
    }

    if (ref.crossref && ref.crossref.status === 'mismatch' && ref.crossref.mismatches) {
      commentLines.push('CrossRef differences:');
      for (const m of ref.crossref.mismatches) {
        commentLines.push(`• ${m.field}: found "${m.found}" — expected "${m.expected}"`);
      }
    }

    await OfficeBridge.addComment(
      ref.fields.raw.substring(0, 80),
      commentLines.join('\n')
    );
  }


  // ============================================================
  // Clear results
  // ============================================================

  async function clearResults() {
    if (checkedRefs.length > 0) {
      await OfficeBridge.clearAllHighlights(checkedRefs);
    }
    checkedRefs = [];
    UI.clear();
  }


  // ---- Helper: recompute status bar from current state ----

  function updateStatusBarFromState() {
    let errors = 0, warnings = 0, verified = 0;
    for (const ref of checkedRefs) {
      errors   += (ref.issues || []).filter(i => i.severity === 'error').length;
      warnings += (ref.issues || []).filter(i => i.severity === 'warning').length;
      if (ref.crossref && ref.crossref.status === 'verified') verified++;
    }
    UI.updateStatusBar({ errors, warnings, verified, total: checkedRefs.length });
  }


  return {
    checkReferences,
    applyFix,
    jumpTo,
    addComment,
    clearResults
  };

})();
