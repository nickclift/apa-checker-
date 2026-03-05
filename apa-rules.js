/* ============================================================
   apa-rules.js — APA 7th Edition Rule Engine

   Each rule check returns zero or more issue objects:
   { field, severity, message, suggestion, autofix }

   severity: 'error' | 'warning' | 'info'
   autofix:  function(rawString) => correctedString | null
   ============================================================ */

const ApaRules = (() => {

  // ============================================================
  // Shared / universal rules (apply to all reference types)
  // ============================================================

  function checkAuthors(fields) {
    const issues = [];
    const authors = fields.authors || '';

    if (!authors) {
      issues.push({
        field: 'Authors',
        severity: 'error',
        message: 'No author found. APA 7 requires author(s) or group author.',
        suggestion: 'Add author(s) in Last, F. M. format before the year.',
        autofix: null
      });
      return issues;
    }

    // Check for "and" instead of "&"
    if (/\band\b/.test(authors)) {
      issues.push({
        field: 'Authors',
        severity: 'error',
        message: 'Use "&" not "and" between authors.',
        suggestion: authors.replace(/\band\b/g, '&'),
        autofix: (raw) => raw.replace(/\b(\w[\w\s,]+),?\s+and\s+(\w[\w\s,.]+)\)/,
          (m, a, b) => `${a}, & ${b})`)
      });
    }

    // Check that multiple authors use comma+ampersand pattern
    // Detect authors like "Smith J.J. and Jones A.B." (no comma after last name)
    const authorParts = authors.split(/,\s*&\s*|,\s+(?=[A-Z])/);
    for (const part of authorParts) {
      const p = part.trim();
      if (!p) continue;
      // Check for Last, F.M. format — should have comma
      // Skip organizational authors (no comma needed)
      if (/^[A-Z][a-z]+\s+[A-Z]/.test(p) && !p.includes(',')) {
        issues.push({
          field: 'Authors',
          severity: 'error',
          message: `Author "${p.substring(0, 30)}…" may not be in Last, F. M. format.`,
          suggestion: 'Use: Last, F. M. (e.g., Smith, J. J.)',
          autofix: null
        });
        break;
      }
    }

    // Check initials have periods: "Smith, J J" → "Smith, J. J."
    if (/\b[A-Z]\s[A-Z]\b/.test(authors)) {
      issues.push({
        field: 'Authors',
        severity: 'error',
        message: 'Author initials must have periods (e.g., J. J. not J J).',
        suggestion: authors.replace(/\b([A-Z])\s([A-Z])\b/g, '$1. $2.'),
        autofix: (raw) => raw.replace(/\b([A-Z])\s([A-Z])\b/g, '$1. $2.')
      });
    }

    // 21+ author rule: should use ellipsis after 19th
    const commaCount = (authors.match(/,/g) || []).length;
    if (commaCount > 40 && !authors.includes('…') && !authors.includes('...')) {
      issues.push({
        field: 'Authors',
        severity: 'warning',
        message: 'For 21+ authors: list first 19, then "…", then the last author.',
        suggestion: 'See APA 7 §9.8',
        autofix: null
      });
    }

    return issues;
  }


  function checkYear(fields) {
    const issues = [];
    const raw = fields.raw || '';
    const year = fields.year || '';

    if (!year) {
      issues.push({
        field: 'Year',
        severity: 'error',
        message: 'No publication year found.',
        suggestion: 'Add (year). after author(s), or (n.d.). if no date.',
        autofix: null
      });
      return issues;
    }

    // Check year is enclosed in parentheses followed by period
    const yearInRaw = raw.indexOf(year);
    if (yearInRaw > -1) {
      const charBefore = raw[yearInRaw - 1] || '';
      const charAfter  = raw[yearInRaw + year.length] || '';
      if (charBefore !== '(' || charAfter !== ')') {
        issues.push({
          field: 'Year',
          severity: 'error',
          message: `Year "${year}" must be enclosed in parentheses: (${year}).`,
          suggestion: `(${year}).`,
          autofix: null
        });
      }
      // Check for period after closing paren
      const closeParen = raw.indexOf(')' , yearInRaw);
      if (closeParen > -1 && raw[closeParen + 1] !== '.') {
        issues.push({
          field: 'Year',
          severity: 'error',
          message: 'A period must follow the closing parenthesis of the year: (year).',
          suggestion: null,
          autofix: (r) => r.replace(/(\(\d{4}(?:,\s*[A-Za-z]+\s+\d{1,2})?|n\.d\.)\)(?!\.)/, '$1).')
        });
      }
    }

    return issues;
  }


  function checkDoi(fields) {
    const issues = [];
    if (!fields.doi) return issues;

    const doi = fields.doi;

    // Must start with https://doi.org/
    if (/^http:\/\/doi\.org\//i.test(doi)) {
      issues.push({
        field: 'DOI',
        severity: 'error',
        message: 'DOI must use HTTPS: https://doi.org/ (not http://)',
        suggestion: doi.replace(/^http:\/\//i, 'https://'),
        autofix: (raw) => raw.replace(/\bhttp:\/\/doi\.org\//gi, 'https://doi.org/')
      });
    } else if (/^dx\.doi\.org\//i.test(doi) || doi.includes('dx.doi.org')) {
      issues.push({
        field: 'DOI',
        severity: 'error',
        message: 'DOI must use https://doi.org/ not dx.doi.org',
        suggestion: doi.replace(/https?:\/\/dx\.doi\.org\//i, 'https://doi.org/'),
        autofix: (raw) => raw.replace(/https?:\/\/dx\.doi\.org\//gi, 'https://doi.org/')
      });
    } else if (/^10\.\d{4}/.test(doi)) {
      // DOI without URL prefix
      issues.push({
        field: 'DOI',
        severity: 'error',
        message: 'DOI must include the full URL: https://doi.org/' + doi,
        suggestion: 'https://doi.org/' + doi,
        autofix: (raw) => {
          return raw.replace(/(doi:\s*|DOI:\s*)?(10\.\d{4,}\/[^\s]+)/g, 'https://doi.org/$2');
        }
      });
    }

    // No period after DOI (URL should not end with period)
    if (doi.endsWith('.')) {
      issues.push({
        field: 'DOI',
        severity: 'error',
        message: 'Do not add a period after the DOI URL.',
        suggestion: doi.replace(/\.$/, ''),
        autofix: (raw) => raw.replace(/(https?:\/\/doi\.org\/[^\s]+)\./g, '$1')
      });
    }

    return issues;
  }


  function checkTitle(fields, titleField = 'title') {
    const issues = [];
    const title = fields[titleField] || '';
    if (!title) return issues;

    // Sentence case check: after first word and after colon, only proper nouns/first word should be caps
    // We check if there are unexpected capitals mid-title
    const words = title.split(/\s+/);
    const suspiciousWords = [];

    for (let i = 1; i < words.length; i++) {
      const word = words[i].replace(/[^a-zA-Z]/g, '');
      if (!word) continue;

      // Skip word after colon (first word of subtitle can be capitalized)
      if (words[i - 1] && words[i - 1].endsWith(':')) continue;

      // Skip words that look like proper nouns (hard to know without NLP)
      // Flag words that are ALL caps acronyms (acceptable) vs mixed case (suspicious)
      const isAllCaps = word === word.toUpperCase() && word.length > 1;
      const isTitleCase = /^[A-Z][a-z]/.test(word);

      if (isTitleCase && !isAllCaps && word.length > 2) {
        suspiciousWords.push(word);
      }
    }

    if (suspiciousWords.length > 0) {
      issues.push({
        field: titleField === 'bookTitle' ? 'Book title' : 'Article/chapter title',
        severity: 'warning',
        message: `Title may not be in sentence case. Possibly over-capitalized: "${suspiciousWords.slice(0, 3).join('", "')}"`,
        suggestion: 'APA 7 requires sentence case for article and chapter titles (capitalize only first word, first word after colon, and proper nouns).',
        autofix: null
      });
    }

    return issues;
  }


  // ============================================================
  // Journal-specific rules
  // ============================================================

  function checkJournal(fields) {
    const issues = [];

    // Journal name
    if (!fields.journalName) {
      issues.push({
        field: 'Journal name',
        severity: 'error',
        message: 'No journal name found.',
        suggestion: 'Journal name should appear after the article title, in Title Case and italics.',
        autofix: null
      });
    }

    // Volume
    if (!fields.volume) {
      issues.push({
        field: 'Volume',
        severity: 'error',
        message: 'No volume number found.',
        suggestion: 'Add volume number after journal name: JournalName, 12(3), 45–67.',
        autofix: null
      });
    }

    // Pages format: must use en-dash (–) not hyphen (-) or em-dash (—)
    if (fields.pages) {
      if (fields.pages.includes('-') && !fields.pages.includes('–')) {
        issues.push({
          field: 'Pages',
          severity: 'error',
          message: 'Use an en-dash (–) between page numbers, not a hyphen (-).',
          suggestion: fields.pages.replace(/-/g, '–'),
          autofix: (raw) => {
            // Replace hyphens between digits with en-dashes
            return raw.replace(/(\d)\-(\d)/g, '$1\u2013$2');
          }
        });
      }
      // No "pp." prefix for journal articles
      if (/pp\./i.test(fields.pages)) {
        issues.push({
          field: 'Pages',
          severity: 'error',
          message: 'Do not use "pp." for journal article page numbers (use "pp." only in book chapters).',
          suggestion: fields.pages.replace(/pp\.\s*/i, ''),
          autofix: (raw) => raw.replace(/pp\.\s*(\d)/g, '$1')
        });
      }
    } else if (!fields.doi) {
      issues.push({
        field: 'Pages',
        severity: 'warning',
        message: 'No page numbers found. Add page range or a DOI.',
        suggestion: 'Format: JournalName, vol(issue), firstpage–lastpage. https://doi.org/...',
        autofix: null
      });
    }

    // DOI recommended for journal articles
    if (!fields.doi) {
      issues.push({
        field: 'DOI',
        severity: 'warning',
        message: 'No DOI found. Include a DOI when available for journal articles.',
        suggestion: 'Add https://doi.org/10.xxxx/xxxxx at the end of the reference.',
        autofix: null
      });
    }

    return issues;
  }


  // ============================================================
  // Book-specific rules
  // ============================================================

  function checkBook(fields) {
    const issues = [];

    // Book title (should be italicized in Word — we flag as info)
    if (!fields.bookTitle && !fields.title) {
      issues.push({
        field: 'Book title',
        severity: 'error',
        message: 'No book title detected.',
        suggestion: 'Book title should be in italics and sentence case.',
        autofix: null
      });
    }

    // Publisher required
    if (!fields.publisher) {
      issues.push({
        field: 'Publisher',
        severity: 'error',
        message: 'No publisher found.',
        suggestion: 'Add publisher name after title: Title. Publisher.',
        autofix: null
      });
    }

    // APA 7 removed city/state — flag if location present before publisher
    const cityPattern = /(?:New York|London|Chicago|Boston|Cambridge|Oxford|San Francisco|Washington),?\s*(?:NY|DC|CA|MA|UK|USA|US)?\s*:/i;
    if (cityPattern.test(fields.raw)) {
      issues.push({
        field: 'Publisher',
        severity: 'error',
        message: 'APA 7 does NOT require publisher location (city/state). Remove it.',
        suggestion: 'Just list the publisher name without a city.',
        autofix: (raw) => raw.replace(cityPattern, '')
      });
    }

    // Edition format check
    if (fields.edition) {
      if (!/^\d+(st|nd|rd|th)\s+ed\.?$/.test(fields.edition)) {
        issues.push({
          field: 'Edition',
          severity: 'warning',
          message: `Edition format may be incorrect: "${fields.edition}"`,
          suggestion: 'Format: (2nd ed.) or (3rd ed.)',
          autofix: null
        });
      }
    }

    return issues;
  }


  // ============================================================
  // Book chapter-specific rules
  // ============================================================

  function checkChapter(fields) {
    const issues = [];
    const raw = fields.raw || '';

    // "In" keyword must be present
    if (!/\bIn\s+/i.test(raw)) {
      issues.push({
        field: 'Chapter format',
        severity: 'error',
        message: 'Book chapter reference must include "In" followed by editor(s).',
        suggestion: 'Format: Author, A. (Year). Chapter title. In A. Editor (Ed.), Book Title (pp. x–x). Publisher.',
        autofix: null
      });
    }

    // Editor designation: (Ed.) or (Eds.)
    if (/\bIn\s+/.test(raw) && !/\(Ed(s)?\.\)/.test(raw)) {
      issues.push({
        field: 'Editor',
        severity: 'error',
        message: 'Editor designation missing. Use (Ed.) for one editor, (Eds.) for multiple.',
        suggestion: 'Add (Ed.) or (Eds.) after the editor name(s).',
        autofix: null
      });
    }

    // "pp." required for book chapter pages
    if (fields.pages && !/pp\./i.test(raw)) {
      issues.push({
        field: 'Pages',
        severity: 'error',
        message: 'Book chapter pages require "pp." prefix.',
        suggestion: `(pp. ${fields.pages})`,
        autofix: (r) => r.replace(/\((\d{1,4}[–\-]\d{1,4})\)/, '(pp. $1)')
      });
    }

    // En-dash for page range
    if (fields.pages && fields.pages.includes('-') && !fields.pages.includes('–')) {
      issues.push({
        field: 'Pages',
        severity: 'error',
        message: 'Use en-dash (–) between page numbers, not hyphen (-).',
        suggestion: fields.pages.replace(/-/g, '–'),
        autofix: (raw) => raw.replace(/(\d)\-(\d)/g, '$1\u2013$2')
      });
    }

    // Publisher required
    if (!fields.publisher) {
      issues.push({
        field: 'Publisher',
        severity: 'error',
        message: 'No publisher found after chapter pages.',
        suggestion: 'Format: … (pp. x–x). Publisher.',
        autofix: null
      });
    }

    // APA 7: no city required
    const cityPattern = /(?:New York|London|Chicago|Boston|Cambridge|Oxford|San Francisco|Washington),?\s*(?:NY|DC|CA|MA|UK|USA|US)?\s*:/i;
    if (cityPattern.test(raw)) {
      issues.push({
        field: 'Publisher',
        severity: 'error',
        message: 'APA 7 does NOT require publisher location. Remove city/state.',
        suggestion: null,
        autofix: (r) => r.replace(cityPattern, '')
      });
    }

    return issues;
  }


  // ============================================================
  // Website-specific rules
  // ============================================================

  function checkWebsite(fields) {
    const issues = [];
    const raw = fields.raw || '';

    // URL required
    if (!fields.url) {
      issues.push({
        field: 'URL',
        severity: 'error',
        message: 'No URL found for website reference.',
        suggestion: 'Add the full URL at the end of the reference (no period after URL).',
        autofix: null
      });
    }

    // No period after URL
    if (fields.url && raw.trim().endsWith('.') &&
        raw.trim().endsWith(fields.url + '.')) {
      issues.push({
        field: 'URL',
        severity: 'error',
        message: 'Do not add a period after a URL.',
        suggestion: fields.url,
        autofix: (r) => {
          const urlEscaped = fields.url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          return r.replace(new RegExp(urlEscaped + '\\.\\s*$'), fields.url);
        }
      });
    }

    // Specific date for website: (2023, March 4)
    if (fields.year && !/,\s*[A-Z][a-z]+\s+\d{1,2}/.test(fields.year) && fields.year !== 'n.d.') {
      issues.push({
        field: 'Date',
        severity: 'warning',
        message: 'For websites, include the most specific date available: (2023, March 4).',
        suggestion: 'Use (Year, Month Day). if the page has a specific date.',
        autofix: null
      });
    }

    // Site name required (if different from author)
    if (!fields.siteName) {
      issues.push({
        field: 'Site name',
        severity: 'warning',
        message: 'Site name may be missing. Include the website name before the URL.',
        suggestion: 'Format: … Title. Site Name. https://...',
        autofix: null
      });
    }

    return issues;
  }


  // ============================================================
  // Public API — run all applicable rules
  // ============================================================

  function check(fields) {
    const issues = [];

    // Universal rules
    issues.push(...checkAuthors(fields));
    issues.push(...checkYear(fields));
    issues.push(...checkTitle(fields, 'title'));

    if (fields.doi) {
      issues.push(...checkDoi(fields));
    }

    // Type-specific rules
    switch (fields.type) {
      case 'journal':
        issues.push(...checkTitle(fields, 'title')); // article title
        issues.push(...checkJournal(fields));
        break;
      case 'book':
        issues.push(...checkTitle(fields, 'bookTitle'));
        issues.push(...checkBook(fields));
        break;
      case 'chapter':
        issues.push(...checkTitle(fields, 'title')); // chapter title
        issues.push(...checkTitle(fields, 'bookTitle'));
        issues.push(...checkChapter(fields));
        break;
      case 'website':
        issues.push(...checkWebsite(fields));
        break;
    }

    // De-duplicate (same field + message)
    const seen = new Set();
    return issues.filter(issue => {
      const key = issue.field + '|' + issue.message;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  return { check };

})();
