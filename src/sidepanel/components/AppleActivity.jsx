import { useEffect, useRef, useState } from "react";
import { AutofillActivityLog } from "./AutofillActivityLog";
import { formatRelativeTime, getActiveTab } from "../lib/format";
import { normalizeApplicationQuestionKey } from "../lib/profile";

const resolvedStatuses = ["submitted", "requeued", "unavailable", "page_submitted"];

function isHistoryFailure(job) {
  return resolvedStatuses.includes(job.status) && job.submissionOutcomeUnknown !== true &&
    job.retryBlockedType !== "submission_outcome_unknown";
}

function canSelectFailure(job) {
  return !isHistoryFailure(job) && job.canReturnToQueue === true && job.submissionOutcomeUnknown !== true &&
    job.retryBlockedType !== "submission_outcome_unknown";
}

function FailureDetails({ job }) {
  return <>
    <p>{job.reason}</p>{job.lastStep && <span className="compact-role-meta">Last Step: {job.lastStep}</span>}
    {job.applicationHeading && <span className="compact-role-meta">Application Step: {job.applicationHeading}</span>}
    <span className="compact-role-meta">{formatRelativeTime(job.failedAt)}</span>
  </>;
}

function MissingAnswer({ job, disabled, onSave }) {
  const [answer, setAnswer] = useState("");
  return <div className="compact-fold-body">
    <label className="field-label">{job.missingAnswerQuestion}
      <select value={answer} disabled={disabled} onChange={event => setAnswer(event.target.value)}>
        <option value="">Choose your answer</option><option value="yes">Yes</option><option value="no">No</option>
      </select>
    </label>
    <button type="button" className="secondary" disabled={disabled || !answer}
      onClick={() => onSave(job, answer)}>Save &amp; review retry</button>
  </div>;
}
export function ApplicationFailureList({ failures, selectedIds, busy, running, rowFeedback = {}, onSelect, onSelectAll,
  onClear, onReturn, onRetry, onCheck, onVerify, onOpenSetup, onSaveAnswer }) {
  const unresolved = failures.filter(job => !isHistoryFailure(job));
  const history = failures.filter(isHistoryFailure);
  const selectable = unresolved.filter(canSelectFailure);
  const activeSelectedIds = selectedIds.filter(id => selectable.some(job => job.jobId === id));
  function role(job, resolved) {
      const unknown = !resolved && (job.submissionOutcomeUnknown !== false || job.retryBlockedType === "submission_outcome_unknown");
      const canVerify = !resolved && !canSelectFailure(job) && job.retryWorkflowSessionId &&
        ["submission_outcome_unknown", "workflow_recovery_required"].includes(job.retryBlockedType);
      return <li key={job.jobId}>
        <div className="retry-role-heading">
          {!resolved && <input type="checkbox" aria-label={`Select ${job.title || "Role"}, Job ID ${job.jobId}, To Return To Queue`}
            title={!canSelectFailure(job) ? job.retryBlockedReason || "This role is not ready to retry. Review its status below." : undefined}
            checked={activeSelectedIds.includes(job.jobId)} disabled={busy || running || !canSelectFailure(job)}
            onChange={() => onSelect(job.jobId)} />}
        <a className="queue-failure-title" href={job.url} target="_blank" rel="noopener noreferrer">{job.title || "Open Job"}</a>
        </div>
        <span className="compact-role-meta">{job.jobId} · {unknown ? "Outcome Unknown" : job.status === "submitted" ? "Submitted Later" : job.status === "requeued" ? "Requeued"
          : job.status === "unavailable" ? "Posting Removed" : job.status === "page_submitted" ? "Submitted On Apple" : "Needs Review"}</span>
        {resolved ? <details className="compact-fold"><summary>Previous Failure</summary><div className="compact-fold-body"><FailureDetails job={job} /></div></details> : <>
          <FailureDetails job={job} />
          {job.missingAnswerQuestion && canSelectFailure(job) && onSaveAnswer &&
            <MissingAnswer key={job.missingAnswerQuestion} job={job} disabled={busy || running} onSave={onSaveAnswer} />}
          {job.retryBlockedReason && <span className="compact-role-meta">{job.retryBlockedReason}</span>}
          <div className="compact-actions">
            {canSelectFailure(job) && <button type="button" className="secondary" disabled={busy || running}
              aria-label={`Review And Retry ${job.title || job.jobId}`} onClick={() => onRetry(job.jobId)}>Review &amp; Retry</button>}
            <button type="button" className="secondary" disabled={busy || running} onClick={() => onCheck(job)}>Check Job Status</button>
            {canVerify && <button type="button" className="secondary" disabled={busy || running}
              onClick={() => onVerify(job)}>Verify Previous Application</button>}
            {/answer|eligibility_unresolved/.test(job.errorType || "") && <button type="button" className="secondary" disabled={busy || running} onClick={onOpenSetup}>Complete Answers</button>}
          </div>
          {canVerify && <span className="compact-role-meta">Verify Previous Application checks Active submissions. An uncertain Submit cannot be retried.</span>}
        </>}
        {rowFeedback[job.jobId] && <p className="muted" role="status">{rowFeedback[job.jobId]}</p>}
      </li>;
  }
  if (!failures.length) return null;
  return <>
    <section aria-label="Needs Review">
      <h3 className="activity-subsection-title">Needs Review</h3>
      {unresolved.length ? <>
        <div className="compact-fold-body retry-selection-controls">
          <div className="compact-actions">
            <button type="button" className="secondary" disabled={busy || running || !selectable.length} onClick={onSelectAll}>Select Retryable ({selectable.length})</button>
            <button type="button" className="secondary" disabled={busy || running || !activeSelectedIds.length} onClick={onClear}>Clear Selection</button>
          </div>
          <span className="compact-role-meta">{selectable.length} Retryable · {unresolved.length - selectable.length} Not Ready To Retry</span>
          <button type="button" className="secondary" disabled={busy || running || !activeSelectedIds.length} onClick={onReturn}>
            {busy ? "Checking Applications…" : `Return Selected To Application Queue (${activeSelectedIds.length})`}
          </button>
          <span className="compact-role-meta">Checks The Job Page. Capacity Is Verified Before Applying. Applications Require Review And Confirmation.</span>
        </div>
        <ul className="queue-failure-list" aria-label="Applications Needing Review">{unresolved.map(job => role(job, false))}</ul>
      </> : <p className="muted">No Applications Need Review.</p>}
    </section>
    {!!history.length && <details className="compact-fold application-history">
      <summary><span>History</span><span className="function-meta">{history.length} {history.length === 1 ? "Role" : "Roles"}</span></summary>
      <div className="compact-fold-body"><ul className="queue-failure-list" aria-label="Application History">{history.map(job => role(job, true))}</ul></div>
    </details>}
  </>;
}

export function AppleActivity({ view, save, setStatusMessage, onReviewRetry, onOpenSetup }) {
  const failures = view?.applicationFailures || [];
  const unresolved = failures.filter(job => !isHistoryFailure(job));
  const [selectedIds, setSelectedIds] = useState([]);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState("");
  const [rowFeedback, setRowFeedback] = useState({});
  const activeSelectedIds = selectedIds.filter(id => unresolved.some(job => job.jobId === id && canSelectFailure(job)));
  useEffect(() => {
    const retryable = new Set(failures.filter(canSelectFailure).map(job => job.jobId));
    setSelectedIds(ids => {
      const kept = ids.filter(id => retryable.has(id));
      return kept.length === ids.length ? ids : kept;
    });
  }, [view]);

  async function returnToQueue(ids = selectedIds, review = false, savedAnswer = null) {
    if (busyRef.current || view?.running || !ids.length) return;
    busyRef.current = true; setBusy(true); setError(""); setRowFeedback({});
    const selection = [...new Set(ids)];
    try {
      const tab = await getActiveTab();
      let profile = await save();
      if (savedAnswer) {
        const key = normalizeApplicationQuestionKey(savedAnswer.question);
        if (!key || key.length > 500 || !["yes", "no"].includes(savedAnswer.value)) throw new Error("Choose an answer for this exact question.");
        const answers = profile.applicationQuestionAnswers || {};
        if (!Object.hasOwn(answers, key) && Object.keys(answers).length >= 100) throw new Error("Remove a saved question in Setup before adding another.");
        profile = await save({ applicationQuestionAnswers: { ...answers, [key]: savedAnswer.value } });
      }
      const response = await chrome.runtime.sendMessage({ type: "APPLE_CAREERS_RETURN_APPLICATIONS_TO_QUEUE",
        userProfile: profile, selectedIds: selection, tab });
      if (!response?.ok) throw new Error(response?.error || "These applications could not be returned to the queue.");
      const returned = (response.queuedIds || []).filter(id => selection.includes(id));
      setSelectedIds(ids => ids.filter(id => !returned.includes(id)));
      setRowFeedback(Object.fromEntries((response.blocked || []).map(job => [job.jobId, job.reason])));
      setStatusMessage?.(`${returned.length} ${returned.length === 1 ? "role returned" : "roles returned"} to Application Queue.${response.blocked?.length ? ` ${response.blocked.length} still need attention.` : ""} No applications started.`);
      if (review && selection.length === 1 && returned.includes(selection[0])) onReviewRetry?.(selection[0]);
    } catch (failure) { setError(failure.message || "The queue check failed."); }
    finally { busyRef.current = false; setBusy(false); }
  }

  async function checkStatus(job) {
    if (busyRef.current || view?.running) return;
    busyRef.current = true; setBusy(true); setError("");
    try {
      const tab = await getActiveTab();
      const response = await chrome.runtime.sendMessage({ type: "APPLE_CAREERS_CHECK_REVIEW_JOB_PAGE", jobId: job.jobId, tab });
      if (!response?.ok) throw new Error(response?.error || "Application status could not be checked.");
      setRowFeedback(current => ({ ...current, [job.jobId]: response.data?.message || "Job page checked. Unknown submission outcomes remain blocked." }));
    } catch (failure) { setError(failure.message || "Application status could not be checked."); }
    finally { busyRef.current = false; setBusy(false); }
  }

  async function verifyPreviousApplication(job) {
    if (busyRef.current || view?.running) return;
    const jobId = job?.jobId;
    const workflowSessionId = job?.retryWorkflowSessionId;
    if (!jobId || !workflowSessionId || canSelectFailure(job) ||
        !["submission_outcome_unknown", "workflow_recovery_required"].includes(job.retryBlockedType)) {
      if (jobId) setRowFeedback(current => ({ ...current, [jobId]: "This application has no matching previous record to verify. Refresh Activity and review its status." }));
      return;
    }
    busyRef.current = true; setBusy(true); setError("");
    try {
      const tab = await getActiveTab();
      const response = await chrome.runtime.sendMessage({ type: "APPLE_CAREERS_CHECK_INTERRUPTED_APPLICATION",
        workflowSessionId, jobId, tab });
      if (!response?.ok || typeof response.data?.resolved !== "boolean") {
        throw new Error(response?.error || "The previous application could not be verified. No application was started.");
      }
      setRowFeedback(current => ({ ...current, [jobId]: response.data.message || (response.data.resolved
        ? "Previous application checked. Review Activity before selecting a retry. No application was started."
        : "The previous submission remains unverified. An uncertain Submit cannot be retried.") }));
    } catch (failure) {
      setRowFeedback(current => ({ ...current, [jobId]: failure.message || "The previous application could not be verified. No application was started." }));
    } finally { busyRef.current = false; setBusy(false); }
  }

  return <details className="ios-activity"><summary><span>Activity</span><span className="function-meta">{unresolved.length ? `${unresolved.length} Needs Review` : view?.running ? "Running" : "Saved"}</span></summary>
    <div className="compact-fold-body">
      <ApplicationFailureList failures={failures} selectedIds={activeSelectedIds} busy={busy} running={view?.running} rowFeedback={rowFeedback}
        onSelect={id => setSelectedIds(ids => ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id])}
        onSelectAll={() => setSelectedIds(unresolved.filter(canSelectFailure).map(job => job.jobId))}
        onClear={() => setSelectedIds([])} onReturn={() => returnToQueue(activeSelectedIds)} onRetry={id => returnToQueue([id], true)}
        onCheck={checkStatus} onVerify={verifyPreviousApplication} onOpenSetup={onOpenSetup}
        onSaveAnswer={(job, value) => returnToQueue([job.jobId], true, { question: job.missingAnswerQuestion, value })} />
      {error && <p className="submitted-history-error" role="alert">{error}</p>}
      <AutofillActivityLog storageKey="appleCareersKnownSiteActivity" />
      {!failures.length && !view?.phase && <p className="muted">No Activity Yet.</p>}
    </div>
  </details>;
}
