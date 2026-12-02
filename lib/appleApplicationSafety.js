// Pure rules shared by the Apple content script and classic background worker.
(function (root) {
  function workQuestionPolicy(questionText, profile = {}) {
    const text = normalizeApplicationQuestionKey(questionText);
    const sponsorship = /\bsponsor(?:ship|ed|ing)?\b|\bvisa (?:transfer|status|type|category|class|expir\w*)\b|\b(?:your|employment|work(?:ing)?) visa\b|\bimmigration (?:support|assistance|status)\b|\bnow or in the future\b.*\bvisa\b/.test(text);
    const authorization = /\b(?:legally (?:authori[sz]ed|work)|(?:authori[sz]ed|eligible|permitted|entitled|allowed) to work|authori[sz]ed for employment)\b|\b(?:right|permission)[\s\-‐‑‒–—]+to[\s\-‐‑‒–—]+work\b|\bwork(?:ing)? (?:authori[sz]ation|eligibility|rights?|permits?)\b|\b(?:your citizenship|citizenship status|permanent residen(?:t|ce|cy))\b/.test(text);
    if (!sponsorship && !authorization && !/\bwork in the (?:us|u\.s\.|united states)\b/.test(text)) return null;
    const key = sponsorship ? "requiresSponsorship" : "workAuthorized";
    const policyKey = sponsorship ? "sponsorship" : "work_authorization";
    const binary = isExactBinaryPrompt(questionText) && !/\?.+|\b(?:if (?:yes|so)|which|what type|list|specify|indicate|identify|select|outline|clarify|provide|disclose|state your)\b/.test(text);
    const exact = normalizeApplicationQuestionAnswers(profile.applicationQuestionAnswers)[text];
    if (binary && exact) return { policyKey, desiredAnswer: exact === "yes" ? "Yes" : "No", plainBinaryOptions: true, source: "saved_profile", sensitive: true };
    // Match the complete question. Qualifiers, other jurisdictions, and extra
    // conditions cannot be inferred from the two general Setup answers.
    const wording = text.replace(/\b(?:the )?(?:united states(?: of america)?|u\.?s\.?(?:a\.?)?)(?=[\s?.!)]|$)/g, "us").replace(/[?.!]$/, "");
    const simple = sponsorship
      ? /^(?:do|will|would) you (?:now or in the future )?(?:require|need) (?:visa sponsorship|employment visa sponsorship|sponsorship(?: for employment(?: visa status)?)?)(?: \(e\.g\.,? h-1b visa status\))?(?: (?:to work )?in us)?(?: now or in the future)?$/.test(wording)
      : /^(?:are you (?:currently )?(?:legally )?(?:authori[sz]ed|eligible|permitted) to work|do you have (?:the )?(?:legal )?(?:right|permission) to work)(?: in us)?$/.test(wording);
    if (!binary || !simple) {
      return { policyKey, ...(binary ? { missingAnswerQuestion: questionText } : {}),
        error: "Review this work-eligibility question manually or save an answer to its exact Yes/No wording." };
    }
    const answer = String(profile[key] || "").trim().toLowerCase();
    if (!["yes", "no"].includes(answer)) {
      return { policyKey, ...(binary ? { missingAnswerQuestion: questionText } : {}), error: `Save an explicit ${sponsorship ? "sponsorship" : "work authorization"} answer in Setup before continuing.` };
    }
    return { policyKey, desiredAnswer: answer === "yes" ? "Yes" : "No", plainBinaryOptions: true };
  }

  function plainYesNoAnswer(value) {
    const label = normalizeApplicationQuestionKey(value).replace(/[.!]$/, "");
    return label === "yes" ? "Yes" : label === "no" ? "No" : null;
  }

  function normalizeApplicationQuestionKey(value) {
    return String(value || "").replace(/\s+/g, " ").trim().toLowerCase();
  }

  const preferenceTerm = /(?:(?:strongly|highly) )?preferred|desirable|optional|nice[- ]to[- ]have|a (?:big |strong )?plus|a bonus|an advantage|not (?:strictly )?(?:required|mandatory|essential|a requirement)/i;
  const preferenceEnding = new RegExp(`\\b(?:${preferenceTerm.source})(?: for (?:this|the) (?:role|position))?\\b[.)!\\s]*$`, "i");
  const preferenceStart = /^(?:(?:preferred|desirable|optional|bonus)(?: qualifications?| skills?| experience)?\s*[:–—-]|preferred (?:experience (?:with|in)|(?:qualifications|skills) include)\b|(?:ideally|preferably|nice[- ]to[- ]have)\b|it (?:is|would be) a plus (?:if|to)\b|bonus points (?:for|if)\b)/i;
  const barePreference = new RegExp(`^(?:${preferenceTerm.source})(?:,? (?:but )?not (?:required|mandatory|essential))?$`, "i");
  const explicitMinimum = /\b(?:must|requires|required|mandatory|essential)\b/i;
  const preferenceWording = new RegExp(`\\b(?:${preferenceTerm.source}|preferably|ideally|bonus)\\b`, "i");

  function isPreferredClause(clause) {
    const positiveRequirements = clause.replace(/\bnot (?:strictly )?(?:required|mandatory|essential)\b/gi, "");
    const assertion = clause.split(/,\s*especially\b/i)[0];
    return !explicitMinimum.test(positiveRequirements) && !/\b(?:not (?:optional|preferred)|CompTIA A Plus)\b/i.test(clause) &&
      (preferenceEnding.test(assertion) || preferenceStart.test(assertion));
  }

  function splitMixedQualification(clause) {
    // Work back from the modifier so earlier, independent requirements stay together.
    const boundaries = Array.from(clause.matchAll(/,\s*|\s+(?:and|but|while)\s+/gi));
    for (const boundary of boundaries.reverse()) {
      const left = clause.slice(0, boundary.index).trim();
      const right = clause.slice(boundary.index + boundary[0].length).trim();
      if (/^(?:and|or)\b|^[^()]*\)/i.test(right)) continue;
      if (isPreferredClause(left) && explicitMinimum.test(right) && !isPreferredClause(right)) return [left, right];
      if (!isPreferredClause(right)) continue;
      // Without a distinct subject, a trailing preference can apply to an entire coordinated list.
      const separateSubject = /^(?:(?:with )?(?:experience|familiarity|knowledge|proficiency|exposure|understanding) (?:with|in|of|to)\b|master['’]?s?\b|m\.?s\.?\s|\d+\+?\s)/i;
      const leftAssertion = /\b(?:experience (?:\w+ing|with|in)|(?:knowledge|understanding) of|proficiency in|degree in)\b/i;
      const skillList = /^(?:experience (?:with|in) )?[\w.+#-]+(?:\s*,\s*[\w.+#-]+)*$/i;
      const extraSkill = boundary[0].startsWith(",") && !right.includes(",") &&
        (/^with\b/i.test(right) || (!skillList.test(left) &&
          (leftAssertion.test(left) || /^[\w.+#-]+(?:\s+(?:experience|skills?))?\s+(?:is|would be)\b/i.test(right))));
      if (explicitMinimum.test(left) || preferenceStart.test(right) || separateSubject.test(right) || extraSkill) return [left, right];
    }
    return [clause];
  }

  function splitQualificationByPreference(value) {
    const text = String(value || "").trim();
    if (!preferenceWording.test(text)) return { requiredText: text, preferredText: "" };
    const required = [], preferred = [];
    // "(preferred)" modifies the preceding subject. "(MS preferred)" has its own subject.
    const main = text.replace(/\(([^()]+)\)/g, (whole, inside) => {
      if (!isPreferredClause(inside) || barePreference.test(inside.trim())) return whole;
      preferred.push(inside.trim());
      return "";
    });
    // Keep degree abbreviations, comma-separated technology examples and OR alternatives intact.
    // Split independent clauses when a requirement level changes, including "BS required, MS preferred".
    const markedBoundary = /(?<=\b(?:required|mandatory|essential|preferred|desirable|optional|a plus|a bonus)\)?)(?:\s*[,/](?!\s*especially\b)\s*(?:(?:but|and)\s+)?|\s+(?:and|but|while)\s+)(?!not\b)/i;
    for (const sentence of main.split(/;\s*|\n+|(?<=[a-z0-9]{2}\.)(?<!\betc\.)\s+/i)) {
      if (/\b(?:but|and) (?:also |actually )?(?:required|mandatory|essential)\b/i.test(sentence)) {
        required.push(sentence.trim());
        continue;
      }
      for (const part of sentence.split(markedBoundary).flatMap(splitMixedQualification)) {
        const clause = part.trim();
        if (clause && !/^[.,\s]+$/.test(clause)) (isPreferredClause(clause) ? preferred : required).push(clause);
      }
    }
    return { requiredText: preferred.length ? required.join(" ").replace(/\s+/g, " ").replace(/\s+([.,])/g, "$1").trim() : text,
      preferredText: required.length ? preferred.join(" ") : text };
  }

  // A range states its lower endpoint as the minimum. Alternative qualifications
  // need the full posting and candidate evidence to determine the applicable path.
  function experienceYearFloors(sentence) {
    const words = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
    const text = String(sentence || "").toLowerCase()
      .replace(/\b(zero|one|two|three|four|five|six|seven|eight|nine|ten)\b/g, word => String(words.indexOf(word)))
      .replace(/\b(\d+)\s+or more\s+(years?|yrs?)\b/g, "$1+ $2")
      .replace(/\b(years?|yrs?)\s+or more\b/g, "$1");
    if (/\bor\b/.test(text)) return [];
    return Array.from(text.matchAll(/\b(\d{1,2}(?:\.\d+)?)(?:\s*(?:[-–—]|to)\s*\d{1,2}(?:\.\d+)?)?\s*\+?\s*(?:years?|yrs?)\b/g),
      match => Number(match[1]));
  }

  function isExactBinaryPrompt(question) {
    const text = normalizeApplicationQuestionKey(question);
    return text.length <= 500 && /^(?:are|is|do|does|did|can|could|have|has|will|would|were|should)\s+(?:you|your)\b/.test(text) &&
      !/\b(?:describe|explain|summarize|tell us|why|how)\b/.test(text);
  }

  function eeoProfileKeyForQuestion(label) {
    // Ignore these specific technical terms but preserve any separate personal wording.
    const text = normalizeApplicationQuestionKey(label).replace(/\b(?:data races?|race conditions?)\b/g, "");
    if (/\b(?:race|ethnicity|ethnic origin)\b/.test(text)) return "eeoRaceEthnicity";
    if (/\bveteran\b/.test(text)) return "eeoVeteranStatus";
    if (/\bdisabilit(?:y|ies)\b/.test(text)) return "eeoDisabilityStatus";
    if (/\bgender\b/.test(text)) return "eeoGender";
    return null;
  }

  function normalizeApplicationQuestionAnswers(value) {
    const answers = {};
    if (!value || typeof value !== "object" || Array.isArray(value)) return answers;
    for (const [question, answer] of Object.entries(value).slice(0, 100)) {
      const key = normalizeApplicationQuestionKey(question);
      const normalized = String(answer || "").trim().toLowerCase();
      if (key && key.length <= 500 && ["yes", "no"].includes(normalized)) {
        Object.defineProperty(answers, key, { value: normalized, enumerable: true, configurable: true, writable: true });
      }
    }
    return answers;
  }

  function normalizeSavedStartDate(value) {
    const text = String(value || "").trim();
    if (text === "immediate") return text;
    const match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match || Number(match[1]) < 1900) return "";
    const date = new Date(`${text}T12:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === text ? text : "";
  }

  function isSavedStartDateCurrent(value, currentDate = new Date()) {
    const saved = normalizeSavedStartDate(value);
    if (!saved) return false;
    if (saved === "immediate") return true;
    const now = currentDate instanceof Date ? currentDate : new Date(currentDate);
    if (!Number.isFinite(now.getTime())) return false;
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    return saved >= today;
  }

  function findSavedStartDateOption(options, desiredAnswer, currentDate = new Date()) {
    if (!isSavedStartDateCurrent(desiredAnswer, currentDate)) return null;
    const matches = (Array.isArray(options) ? options : []).filter(option => {
      const text = String(option || "").replace(/\s+/g, " ").trim();
      if (desiredAnswer === "immediate") return /^(?:immediately|as soon as possible|asap|right away|now)[.!]?$/i.test(text);
      if (text === desiredAnswer) return true;
      // Only unambiguous English dates with an explicit year. Numeric dates are locale-sensitive.
      const match = text.match(/^(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(\d{4})$/i);
      if (!match) return false;
      const months = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
      const offered = `${match[3]}-${String(months.indexOf(match[1].toLowerCase()) + 1).padStart(2, "0")}-${String(match[2]).padStart(2, "0")}`;
      return normalizeSavedStartDate(offered) === desiredAnswer;
    });
    return matches.length === 1 ? String(matches[0]).replace(/\s+/g, " ").trim() : null;
  }

  function applicationQuestionPolicy(questionText, profile = {}, currentDate = new Date()) {
    const text = normalizeApplicationQuestionKey(questionText);
    const workPolicy = workQuestionPolicy(questionText, profile);
    if (workPolicy) return workPolicy;
    // EEO answers have their own explicit scalar/multi-select settings and option mapping.
    if (eeoProfileKeyForQuestion(text)) return null;
    const exact = normalizeApplicationQuestionAnswers(profile.applicationQuestionAnswers)[text];
    const personalAnswer = (policyKey, key, simple, label) => {
      const answer = exact || (simple ? String(profile[key] || "").trim().toLowerCase() : "");
      if (!["yes", "no"].includes(answer)) return { policyKey, ...(isExactBinaryPrompt(questionText) ? { missingAnswerQuestion: questionText } : {}),
        error: `Save an explicit ${simple ? label : "answer for this exact question"} in Setup, or review this question manually.` };
      return { policyKey, desiredAnswer: answer === "yes" ? "Yes" : "No", source: "saved_profile", sensitive: true };
    };
    const age = /\b(?:\d+\s+years\s+(?:(?:of\s+)?age|old|or older)|at least\s+\d+\s+years|age\s+(?:of\s+)?\d+|(?:under|over|older than|younger than|at least)\s+\d+|\d+\s+or\s+(?:older|younger))\b/.test(text);
    if (age) {
      const simple = /^(?:are you\s+)?(?:18 years of age or older|at least 18 years(?: old| of age)?)[?.]?$/i.test(text);
      return personalAnswer("age_eligibility", "ageOver18", simple, "18-Or-Older answer");
    }
    const previousEmployer = (/\b(?:ever|previously|before|in the past|former(?:ly)?|currently|have you|are you|were you)\b/.test(text) &&
      /\b(?:work(?:ed)? (?:for|at)|employ(?:ed|ee|ment)|provided services|contractor|consultant|contingent worker|agency worker)\b/.test(text)) ||
      (/\bapple\b/.test(text) && /\b(?:temporary|agency|independent|contractor|contingent)\b/.test(text));
    if (previousEmployer) {
      const simple = /^(?:have you ever been employed by apple|have you ever worked for apple as an employee|were you previously employed by apple)[?.]?$/.test(text);
      return personalAnswer("previous_apple_employment", "previousAppleEmployment", simple, "previous Apple employment answer");
    }
    // Criminal questions differ in scope (arrest, conviction, jurisdiction, time range). Only an
    // explicitly saved answer to this exact wording can resolve them; a broad resume fact cannot.
    if (/\bcriminal (?:history|record|offen[cs]e)\b|\b(?:convicted|conviction|felony|misdemeanor)\b|\b(?:ever|previously)\b.{0,50}\b(?:arrested|charged)\b|\b(?:found|pleaded|pled) guilty\b/.test(text)) {
      return personalAnswer("criminal_history", "", false, "criminal-history answer");
    }
    const startDate = /\b(?:earliest|available|availability)\b.*\b(?:date|start|begin)\b|\bwhen (?:can you start|are you available|will you be available)\b|\b(?:preferred|desired|your) start date\b|\bwhat date can you start\b/.test(text);
    const binaryStart = /^(?:are|can|could|would|will|do)\s+you\b.*\b(?:start|begin)\b/.test(text);
    if (startDate || binaryStart || /\bstart date\b/.test(text)) {
      if (binaryStart || /\b(?:and|or)\s+(?:are|do|will|can|would|have)\s+you\b/.test(text)) {
        return personalAnswer("availability_confirmation", "", false, "availability answer");
      }
      if (!startDate) return { policyKey: "earliest_start_date",
        error: "Review this date manually; the field does not identify application availability unambiguously." };
      const desiredAnswer = normalizeSavedStartDate(profile.availableStartDate);
      if (!isSavedStartDateCurrent(desiredAnswer, currentDate)) return { policyKey: "earliest_start_date",
        error: "Save an explicit, current start date or Immediately in Setup, or review this question manually." };
      return { policyKey: "earliest_start_date", desiredAnswer, source: "saved_profile", sensitive: true };
    }
    if (exact) return personalAnswer("saved_question", "", false, "answer for this exact question");
    // Binary screening answers require the user's choice even when they concern a topic not
    // represented by a dedicated setting. Essay prompts can still use grounded LLM drafting.
    const binaryScreening = /^(?:are|do|have|would|will|can|could|did|were|should)\s+you\b/.test(text);
    const essayPrompt = /\b(?:describe|explain|discuss|summari[sz]e|tell us|share (?:an? |your )?(?:example|experience|story)|provide (?:an? )?(?:example|overview)|why|how)\b/.test(text);
    if (binaryScreening && !essayPrompt) return personalAnswer("saved_question", "", false, "answer for this exact question");
    return null;
  }

  function jobIdFromUrl(value) {
    try {
      const url = new URL(value);
      if (url.origin !== "https://jobs.apple.com") return null;
      return url.pathname.match(/^\/(?:[^/]+\/details|app\/[^/]+\/apply)\/(\d+(?:-\d+)?)(?:\/|$)/i)?.[1] || null;
    } catch (_) { return null; }
  }

  function matchesJob(expectedJobId, url) {
    return /^\d+(?:-\d+)?$/.test(String(expectedJobId || "")) && jobIdFromUrl(url) === String(expectedJobId);
  }

  function isConfirmationUrl(value) {
    try {
      const url = new URL(value);
      return url.origin === "https://jobs.apple.com" && /^\/app\/[^/]+\/profile\/(?:info|roles)\/?$/i.test(url.pathname);
    } catch (_) { return false; }
  }

  // Verified Apple job-detail markup. The base-only version of these controls
  // is not evidence for a reviewed suffixed role: every identifier stays exact.
  function submittedControlEvidence(expectedJobId, value) {
    const text = item => typeof item === "string" ? item.replace(/\s+/g, " ").trim() : "";
    const ids = ["jobdetails-jobdetails-jobdetailheader-actions-jobdetailssubmitresume",
      "jobdetails-jobdetails-jobdetailfooter-actions-jobdetailssubmitresume"];
    if (!value || !matchesJob(expectedJobId, value.url) ||
        !/^\/[a-z]{2}-[a-z]{2}\/details\//i.test(new URL(value.url).pathname) ||
        value.authenticated !== true || text(value.roleNumber) !== String(expectedJobId) ||
        !text(value.title) || !Array.isArray(value.controls) || value.controls.length !== ids.length) return null;
    const title = text(value.title);
    const label = `Submitted: ${title} ${expectedJobId}`;
    for (const id of ids) {
      const controls = value.controls.filter(control => control?.id === id);
      const control = controls[0];
      if (controls.length !== 1 || control.tagName !== "A" || control.role !== "link" ||
          control.ariaDisabled !== "true" || control.tabIndex !== "-1" || control.href !== null ||
          control.disabledClass !== true || control.visible !== true || control.connected !== true ||
          text(control.text) !== "Submitted" || text(control.ariaLabel) !== label) return null;
    }
    return { jobId: String(expectedJobId), title, text: label, source: "apple_submitted_controls" };
  }

  function validateSubmittedHistoryInventory(data) {
    const fail = () => { throw new Error("Apple did not confirm a complete active-submission inventory. Sync Your Roles again; capacity is unknown."); };
    if (!Number.isInteger(data?.pageCount) || data.pageCount < 1 || data.pageCount > 100 ||
      !Array.isArray(data.pages) || data.pages.length !== data.pageCount) fail();
    const roles = [];
    const ids = new Set();
    for (let index = 0; index < data.pages.length; index++) {
      const page = data.pages[index];
      if (!page || page.accountVerified !== true || page.pageIndex !== index + 1 || page.pageCount !== data.pageCount ||
        page.hasNextPage !== (index + 1 < data.pageCount) || page.withdrawalConfirmationOpen !== false ||
        !Array.isArray(page.roles)) fail();
      if (!page.roles.length) {
        if (data.pageCount !== 1 || page.inventoryState !== "confirmed_empty") fail();
      } else {
        if (page.inventoryState !== "confirmed") fail();
        for (const role of page.roles) {
          if (!role || role.active !== true || typeof role.jobId !== "string" ||
            !/^\d+(?:-\d+)?$/.test(role.jobId) || ids.has(role.jobId)) fail();
          ids.add(role.jobId);
          roles.push(role);
        }
      }
    }
    return { roles, inventoryState: roles.length ? "confirmed" : "confirmed_empty", complete: true,
      accountVerified: true, pagesRead: data.pages.length, pageCount: data.pageCount };
  }

  // A withdrawal's absence must be observed in repeated, complete live reads.
  // Page notifications and a missing card on one pagination page are not proof.
  function validateWithdrawalInventoryEvidence(evidence, { notBefore = 0, now = Date.now(), maxAgeMs = 60000 } = {}) {
    const fail = () => { throw new Error("Apple did not confirm a fresh, complete, stable active-submission inventory. The withdrawal outcome is unknown; sync submissions before retrying."); };
    if (!Array.isArray(evidence?.passes) || evidence.passes.length < 2 ||
        !Number.isFinite(notBefore) || !Number.isFinite(now) || !Number.isFinite(maxAgeMs) || maxAgeMs < 0) fail();
    let previousCompletedAt = null;
    let signature = null;
    let latest;
    for (const pass of evidence.passes) {
      if (pass?.complete !== true || pass?.accountVerified !== true) fail();
      const startedAt = pass?.readStartedAt;
      const completedAt = pass?.readCompletedAt;
      if (!Number.isFinite(startedAt) || !Number.isFinite(completedAt) || startedAt < notBefore ||
          completedAt < startedAt || completedAt > now || now - startedAt > maxAgeMs ||
          (previousCompletedAt !== null && startedAt < previousCompletedAt)) fail();
      const inventory = validateSubmittedHistoryInventory(pass);
      if (pass.inventoryState !== inventory.inventoryState) fail();
      const currentSignature = `${inventory.pageCount}|${inventory.roles.map(role => role.jobId).sort().join("|")}`;
      if (signature !== null && signature !== currentSignature) fail();
      signature = currentSignature;
      previousCompletedAt = completedAt;
      latest = inventory;
    }
    const lastPass = evidence.passes[evidence.passes.length - 1];
    return { ...lastPass, ...latest, passes: evidence.passes,
      readStartedAt: evidence.passes[0].readStartedAt, readCompletedAt: lastPass.readCompletedAt };
  }

  const api = { eeoProfileKeyForQuestion, experienceYearFloors, splitQualificationByPreference, plainYesNoAnswer, workQuestionPolicy, applicationQuestionPolicy, normalizeApplicationQuestionKey,
    normalizeApplicationQuestionAnswers, normalizeSavedStartDate, isSavedStartDateCurrent, findSavedStartDateOption,
    jobIdFromUrl, matchesJob, isConfirmationUrl, submittedControlEvidence, validateSubmittedHistoryInventory,
    validateWithdrawalInventoryEvidence };
  root.CareerPeelerApplicationSafety = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(globalThis);
