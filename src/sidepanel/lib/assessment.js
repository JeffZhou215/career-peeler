import "../../../lib/appleApplicationSafety.js";
import "../../../lib/jobRanking.js";
import { fingerprintText, resolveResumeProfileText } from "./profile";

export const ranking = globalThis.CareerPeelerRanking;

export function currentAssessmentSignature(profile) {
  return ranking.assessmentProfileSignature(resolveResumeProfileText(profile),
    ranking.matchingExperienceYears(profile, fingerprintText), profile.llmModel, fingerprintText);
}
