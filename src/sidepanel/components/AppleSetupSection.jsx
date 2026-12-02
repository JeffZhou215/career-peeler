import { useEffect, useRef } from "react";
import { HelpTooltip } from "./HelpTooltip";
import { CandidateProfileSection } from "./CandidateProfileSection";
import { RequiredApplicationAnswers, SavedQuestionAnswers } from "./RequiredApplicationAnswers";
import { ApiKeyValidationStatus } from "./ApiKeyValidationStatus";
import { ModelPicker } from "./ModelPicker";
import { useResumeExtraction } from "../hooks/useResumeExtraction";
import { useApiKeyValidation } from "../hooks/useApiKeyValidation";
import { useProfileField } from "../hooks/useDraftField";
import { fingerprintText, isApiKeyValidated, isCandidateProfileFreshForResume, resolveResumeProfileText } from "../lib/profile";
import { modelCatalog } from "../lib/modelCatalog";
import { ranking } from "../lib/assessment";

export function AppleSetupSection({ profile, save }) {
  const resume = useResumeExtraction({ profile, save });
  const picker = useRef(null);
  const parsedFile = useRef(null);
  const attemptedExtraction = useRef(null);
  const apiKey = useProfileField(profile, save, "llmApiKey");
  const validation = useApiKeyValidation({ provider: "openai", apiKey: profile.llmApiKey, profile, save });
  const fingerprint = profile.resumeFileDataUrl ? fingerprintText(profile.resumeFileDataUrl) : null;
  const textReady = Boolean(profile.resumeText?.trim() && profile.resumeTextFingerprint === fingerprint);
  const extracting = ["parsing", "extracting"].includes(resume.extractionStatus);
  const hasEvidence = Boolean(fingerprint && resolveResumeProfileText(profile));
  const validKey = profile.llmEnabled && isApiKeyValidated(profile);
  const status = !fingerprint ? "Upload a résumé to start matching." : !validKey ? "Enable matching and verify your OpenAI key."
    : !modelCatalog.isSupportedModel(profile.llmModel) ? "Choose a supported model."
    : hasEvidence ? "Ready to match jobs" : extracting ? "Reading your résumé…" : "Extract readable résumé evidence to start matching.";
  useEffect(() => {
    if (!fingerprint || textReady || parsedFile.current === fingerprint) return;
    parsedFile.current = fingerprint;
    resume.parseSavedResume(profile).catch(console.error);
  }, [fingerprint, textReady]);
  useEffect(() => {
    if (!fingerprint || hasEvidence || !validKey || !modelCatalog.isSupportedModel(profile.llmModel) ||
      !["done", "error"].includes(resume.extractionStatus)) return;
    const attempt = [fingerprint, profile.llmApiKeyValidatedFingerprint, profile.llmModel].join("|");
    if (attemptedExtraction.current === attempt) return;
    attemptedExtraction.current = attempt;
    resume.extractProfile(profile, { textAlreadyChecked: true }).catch(console.error);
  }, [fingerprint, hasEvidence, validKey, profile.llmModel, profile.llmApiKeyValidatedFingerprint, resume.extractionStatus]);

  return <section className="setup-content">
    <div className="ios-section-heading"><h2>Your Resume</h2><HelpTooltip label="Your Resume" text="Rolebeam reads text from your PDF on this device. If the PDF has no readable text, your selected OpenAI model can extract a profile. Matching uses the current résumé evidence." /></div>
    <div className="ios-group">
      <div className="resume-file-row"><div className="resume-file-copy"><strong>{profile.resumeFileName || "No Resume Added"}</strong><span className="muted">{extracting ? "Extracting…" : textReady ? "Text Ready" : isCandidateProfileFreshForResume(profile) ? "Profile Ready" : profile.resumeFileDataUrl ? "Profile Pending" : "Upload A PDF Resume"}</span></div>
        <button type="button" className="secondary" disabled={extracting} onClick={() => picker.current.click()}>{profile.resumeFileDataUrl ? "Replace" : "Upload Resume"}</button>
        <input ref={picker} type="file" accept="application/pdf,.pdf" className="visually-hidden" onChange={resume.handleResumeFileChange} /></div>
      {(resume.resumeFileError || resume.extractionError) && <p className="submitted-history-error" role="alert">{resume.resumeFileError || resume.extractionError}</p>}
      <details className="compact-fold"><summary>Parsed Resume Text</summary><div className="compact-fold-body">
        {textReady ? <textarea readOnly value={profile.resumeText} rows="9" aria-label="Parsed Resume Text" /> : <p className="muted">No readable PDF text yet.</p>}
        <button type="button" className="secondary" disabled={!profile.resumeFileDataUrl || extracting} onClick={() => save({ resumeTextFingerprint: "" }).then((saved) => resume.parseSavedResume(saved))}>Extract Text Again</button>
      </div></details>
      {textReady && !isCandidateProfileFreshForResume(profile)
        ? <details className="compact-fold"><summary>Optional structured profile</summary><div className="compact-fold-body">
          <p className="muted">Your PDF text is ready for matching. You can also extract editable profile fields with your selected model.</p>
          <button type="button" className="secondary" disabled={!validKey || extracting || !modelCatalog.isSupportedModel(profile.llmModel)}
            onClick={() => resume.extractProfile(profile)}>Extract profile</button>
        </div></details>
        : <CandidateProfileSection profile={profile} save={save} idPrefix="apple-" extractionStatus={resume.extractionStatus} extractionError={resume.extractionError} onExtractNow={resume.extractProfile} />}
      <p className="compact-role-meta">Rolebeam matches against this PDF. Apple submits the résumé saved in your Apple Careers account.</p>
    </div>
    <div className="ios-section-heading"><h2>AI Matching</h2><HelpTooltip label="AI Matching" text="Local matching runs on your device. Ranking uses your OpenAI key and model to assess full postings against your resume. Scores and descriptions are reused when unchanged." /></div>
    <div className="ios-group settings-group-fields">
      <p role="status">{status}</p>
      <label className="checkbox-row"><input type="checkbox" checked={profile.llmEnabled} onChange={(event) => save({ llmEnabled: event.target.checked })} /><span>Enable LLM Matching</span></label>
      <label className="field-label" htmlFor="llmApiKey">OpenAI API Key</label><input id="llmApiKey" type="password" autoComplete="off" placeholder="sk-…" {...apiKey} />
      <ApiKeyValidationStatus status={validation.status} message={validation.message} testing={validation.status === "testing"} onTest={validation.testNow} />
      <ModelPicker profile={profile} save={save} />
    </div>
    <details className="ios-group compact-fold"><summary>Application Profile</summary><div className="compact-fold-body">
      <label className="field-label" htmlFor="years">Years Of Professional Experience<HelpTooltip text="Use the experience level supported by your resume. Explicit required experience and senior scope are assessed separately from general skills." /></label>
      <input id="years" type="number" min="0" max="50" step="0.5"
        value={profile.experienceYearsConfirmed || profile.userYearsOfExperience !== 2 ? profile.userYearsOfExperience : ""}
        placeholder={String(ranking.matchingExperienceYears(profile, fingerprintText) ?? "Use résumé evidence")}
        onChange={(event) => save({ userYearsOfExperience: event.target.value || 2, experienceYearsConfirmed: event.target.value !== "" })} />
      <RequiredApplicationAnswers profile={profile} save={save} idPrefix="apple-" />
      <div className="compact-setting-row"><label htmlFor="authorized">Authorized to Work in the U.S.</label><select id="authorized" value={profile.workAuthorized} onChange={(event) => save({workAuthorized:event.target.value})}><option value="">Not Set</option><option value="yes">Yes</option><option value="no">No</option></select></div>
      <div className="compact-setting-row"><label htmlFor="sponsorship">Requires U.S. Sponsorship</label><select id="sponsorship" value={profile.requiresSponsorship} onChange={(event) => save({requiresSponsorship:event.target.value})}><option value="">Not Set</option><option value="yes">Yes</option><option value="no">No</option></select></div>
      <p className="muted">These answers apply to simple U.S. questions and questions that name no country. Save an exact answer for other countries or conditions.</p>
      <div className="compact-setting-row"><label htmlFor="age-over-18">Age 18 Or Older</label><select id="age-over-18" value={profile.ageOver18 || ""} onChange={(event) => save({ ageOver18: event.target.value })}><option value="">Not Set</option><option value="yes">Yes</option><option value="no">No</option></select></div>
      <div className="compact-setting-row"><label htmlFor="previous-apple-employment">Previously Employed By Apple</label><select id="previous-apple-employment" value={profile.previousAppleEmployment || ""} onChange={(event) => save({ previousAppleEmployment: event.target.value })}><option value="">Not Set</option><option value="yes">Yes</option><option value="no">No</option></select></div>
      <p className="muted">Set only your own answers. Missing or ambiguous personal answers stop the application for manual review.</p>
      <label className="field-label" htmlFor="available-start-date">Available Start Date</label>
      <input id="available-start-date" type="date" value={profile.availableStartDate === "immediate" ? "" : profile.availableStartDate || ""} onChange={(event) => save({ availableStartDate: event.target.value })} />
      <label className="checkbox-row"><input type="checkbox" checked={profile.availableStartDate === "immediate"} onChange={(event) => save({ availableStartDate: event.target.checked ? "immediate" : "" })} /><span>I Can Start Immediately</span></label>
      <SavedQuestionAnswers profile={profile} save={save} idPrefix="apple-" />
    </div></details>
    <details className="ios-group compact-fold"><summary>Matching Rules</summary><div className="compact-fold-body">
      <p>Responsibilities 40% · Minimum Qualifications 35% · Experience Level 15% · Domain 10%</p>
      <p>Strong Matches Require 80% Overall, Verified Substantive Minimum Qualifications, Strong Responsibility And Level Scores, And High Confidence.</p>
      <p>Routine Coding-Assistant Usage Does Not Affect Scores Or Block Applications. Building Agent Systems Still Requires Technical Evidence.</p>
      <p>Qualifications marked “preferred” or “a plus” are optional, even under Minimum Qualifications. You can select scored jobs with match concerns for manual review.</p>
    </div></details>
  </section>;
}
