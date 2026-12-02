const { test } = require("node:test");
const assert = require("node:assert/strict");
const ranking = require("../lib/jobRanking.js");
const core = require("../lib/core.js");
const { createBackgroundHarness } = require("./helpers/appleWorkflowHarness.cjs");

const resume = "Led the database migration and owned service reliability for fifteen years.";
const file = "data:application/pdf;base64,fixture";
const profile = core.normalizeUserProfile({ resumeFileDataUrl: file, resumeText: resume,
  resumeTextFingerprint: core.fingerprintText(file), llmEnabled: true, llmApiKey: "fixture", llmModel: "gpt-4o",
  userYearsOfExperience: 15 });
const role = { jobId: "200000001-1111", url: "https://jobs.apple.com/en-us/details/200000001-1111",
  title: "Staff Engineer", active: true };
const details = { ...role, description: "Lead the database migration and own service reliability.",
  minimumQualificationItems: ["Eight years of relevant experience or equivalent expertise."],
  minimumQualifications: "Eight years of relevant experience or equivalent expertise.",
  requiredExperience: [{ type: "required", years: 8 }] };
const fit = { responsibilities: 95, qualifications: 95, level: 95, domain: 95, confidence: "high",
  minimum_checks: [{ id: 1, status: "met", requirement_quote: "Eight years of relevant experience", resume_quote: "for fifteen years" }],
  evidence: [{ job_quote: "database migration", resume_quote: "database migration" },
    { job_quote: "service reliability", resume_quote: "service reliability" }], reason: "Matching migration and reliability experience." };

async function harness() {
  const h = createBackgroundHarness();
  await h.ready;
  const descriptions = new Map([[role.jobId, details]]);
  let calls = 0, reply = fit;
  h.sandbox.fetchAppleSubmittedRoleDetails = async (_roles, options) => {
    assert.equal(options.exactJobIdentity, true);
    return { detailsByJobId: descriptions, fetchedCount: 1, cachedCount: 0, unavailableCount: 0 };
  };
  h.sandbox.callOpenAi = async () => { calls++; return JSON.stringify(reply); };
  return { ...h, descriptions, calls: () => calls, setReply: next => { reply = next; },
    score: (rows = [role], candidate = profile) => h.sandbox.scoreAppleSubmittedRoles(rows, candidate) };
}

test("submitted and new postings use the same evidence rubric and never cap an experienced staff candidate by title", async () => {
  const h = await harness();
  const newFit = await h.sandbox.scoreAppleRankingPosting(details, profile, {});
  const scored = await h.score();
  const saved = scored.roles[0];
  assert.equal(newFit.score, 95);
  assert.equal(saved.score, newFit.score);
  assert.equal(saved.reason, newFit.reason);
  const signature = h.sandbox.appleRankingProfileSignature(profile);
  assert.equal(ranking.isCurrentSubmissionScore({ ...role, ...saved }, signature), true);
  for (const change of [{ llmModel: "gpt-4.1" }, { resumeText: "Different current resume" }, { userYearsOfExperience: 3 }]) {
    assert.equal(ranking.isCurrentSubmissionScore({ ...role, ...saved },
      h.sandbox.appleRankingProfileSignature({ ...profile, ...change })), false);
  }
  assert.equal(ranking.isCurrentSubmissionScore({ ...role, ...saved, jobId: "200000001-2222" }, signature), false);
  assert.equal(ranking.isCurrentSubmissionScore({ ...role, ...saved }, signature, saved.assessment.scoredAt + 31 * 86400000), false);
  assert.equal((await h.score()).scoresReused, 1);
  assert.equal(h.calls(), 2);
  h.descriptions.set(role.jobId, { ...details, minimumQualificationItems: ["A different minimum requirement."] });
  assert.equal((await h.score()).scoresReused, 0);
  assert.equal(h.calls(), 3);
});

test("a failed rescore, missing posting, or response for a different location cannot promote an old score", async () => {
  const h = await harness();
  const page = { roles: [role], pageIndex: 1, pageCount: 1, hasNextPage: false, accountVerified: true };
  await h.sandbox.saveAppleSubmittedRoleReview(page, await h.score());
  for (const reply of [{}, { ...fit, minimum_checks: [] }]) {
    h.setReply(reply);
    const analysis = await h.score([role], { ...profile, resumeText: "A new resume" });
    assert.equal(analysis.scoresFetched, 0);
    assert.match(analysis.warning, /incomplete matching/);
    const review = await h.sandbox.saveAppleSubmittedRoleReview(page, analysis);
    assert.equal(review.roles[0].score, null);
    assert.equal(review.roles[0].assessment, null);
    assert.equal(review.roles[0].scoreSource, "unscored");
  }
  h.descriptions.set(role.jobId, { ...details, jobId: "200000001-2222", url: role.url.replace("1111", "2222") });
  const other = await h.score();
  assert.equal(other.scoresFetched + other.scoresReused, 0);
  assert.equal(other.roles[0].score, null);
  h.descriptions.clear();
  const missing = await h.score();
  assert.match(missing.warning, /lack verified job details/);
  assert.equal(missing.roles[0].score, null);
});

test("a submission gets a current score when only its required qualification is assessed", async () => {
  const h = await harness();
  const posting = { ...details, minimumQualificationItems: [...details.minimumQualificationItems,
    "Redis experience is a plus."] };
  h.descriptions.set(role.jobId, posting);
  const previous = { jobId: role.jobId, title: role.title, url: role.url, score: 50,
    descriptionAvailable: true, assessment: { jobId: role.jobId, title: role.title, url: role.url,
      version: 4, profileSignature: h.sandbox.appleRankingProfileSignature(profile),
      postingSignature: core.fingerprintText(JSON.stringify(ranking.postingInput(posting))), scoredAt: Date.now() } };
  h.data.appleSubmittedRoleScoresCache = { [role.jobId]: previous };
  assert.equal(ranking.isCurrentSubmissionScore(previous, previous.assessment.profileSignature), false);
  const result = await h.score();
  assert.equal(result.scoresFetched, 1);
  assert.equal(result.scoresReused, 0);
  assert.equal(result.roles[0].score, 95);
  assert.equal(result.roles[0].assessment.version, ranking.EVALUATION_VERSION);
  assert.equal((await h.score()).scoresReused, 1);
});

test("an exact, current Jobs score carries over to Submissions without another model request", async () => {
  const h = await harness();
  const assessed = ranking.evaluateRankingResult(fit, details, resume);
  const scoredAt = Date.now() - 1000;
  h.data.appleJobRanking = { jobs: { [role.jobId]: { ...role, ...assessed, scoredAt,
    profileSignature: h.sandbox.appleRankingProfileSignature(profile),
    postingSignature: core.fingerprintText(JSON.stringify(ranking.postingInput(details))) } } };
  const result = await h.score();
  assert.equal(h.calls(), 0);
  assert.equal(result.scoresReused, 1);
  assert.equal(result.roles[0].score, 95);
  assert.equal(result.roles[0].assessment.scoredAt, scoredAt);
});

test("years for matching prefer saved manual choices, then the same PDF's extracted years", () => {
  const extracted = { resumeFileDataUrl: file, candidateProfileResumeFingerprint: core.fingerprintText(file),
    candidateProfile: { basicInfo: { totalYearsOfExperience: 11 } } };
  const years = p => ranking.matchingExperienceYears(p, core.fingerprintText);
  assert.equal(years({ ...extracted, userYearsOfExperience: 0 }), 0);
  assert.equal(years({ ...extracted, userYearsOfExperience: 2, experienceYearsConfirmed: true }), 2);
  assert.equal(years({ ...extracted, userYearsOfExperience: 2 }), 11);
  assert.equal(years({ ...extracted, userYearsOfExperience: null }), 11);
  assert.equal(years({ ...extracted, resumeFileDataUrl: file + "changed" }), null);
  assert.equal(years({}), null);
});
