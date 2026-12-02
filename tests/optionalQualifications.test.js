const { test } = require("node:test");
const assert = require("node:assert/strict");
const { splitQualificationByPreference } = require("../lib/appleApplicationSafety.js");
const { qualificationItems, buildRankingPrompt, evaluateRankingResult } = require("../lib/jobRanking.js");

const degree = "B.S. in Computer Science or similar field. M.S. preferred.";
const databases = "Experience with NoSQL or document oriented data stores (e.g. Apache Solr / Redis / Memcached / Cassandra / Voldemort / MongoDB etc.) is a plus.";
const posting = {
  title: "Core Services Media API Engineer",
  description: "Implement production APIs. Improve service reliability.",
  minimumQualificationItems: [degree, databases, "Experience building RESTful APIs."],
  preferredQualifications: "Interest in music services."
};
const resume = "B.S. in Computer Science. Implemented production APIs. Improved service reliability.";
const response = {
  responsibilities: 90, qualifications: 90, level: 90, domain: 90, confidence: "high", reason: "Degree and API experience.",
  minimum_checks: [
    { id: 1, status: "met", requirement_quote: degree, resume_quote: "B.S. in Computer Science" },
    { id: 2, status: "gap", requirement_quote: databases, resume_quote: "" },
    { id: 3, status: "met", requirement_quote: "building RESTful APIs", resume_quote: "Implemented production APIs" }
  ],
  evidence: [
    { job_quote: "Implement production APIs", resume_quote: "Implemented production APIs" },
    { job_quote: "Improve service reliability", resume_quote: "Improved service reliability" }
  ]
};

test("standalone preferences and coordinated lists of optional technologies carry no minimum", () => {
  for (const text of [databases, "Go experience preferred.", "Experience with tracing is desirable.",
    "Eight years with Linux would be nice to have.", "A graduate degree is a bonus.", "Clojure (preferred).",
    "Preferred qualifications: a master's degree", "Optional: experience in media services", "Bonus points for Kafka.",
    "Nice to have experience with Kafka.", "It would be a plus if you have experience with Redis.",
    "Experience with Python preferred but not essential.", "Database experience preferred, especially PostgreSQL.",
    "Go is not required for this role.", "NoSQL is preferred but not required for this role.",
    "Experience with Go and SQL is preferred.", "Redis, MongoDB, or comparable experience preferred.",
    "Experience with Go, Python and Java is preferred.", "Experience with Go, Python, Java is preferred.",
    "Python, Go, and Java experience preferred.", "Experience with Go, Python, and Java preferred."]) {
    assert.deepEqual(splitQualificationByPreference(text), { requiredText: "", preferredText: text }, text);
  }
});

test("mixed qualifications keep the required skill, scope, duration and alternative degree path", () => {
  const cases = [
    [degree, "B.S. in Computer Science or similar field.", "M.S. preferred."],
    ["Bachelor’s degree in computer science, master’s preferred", "Bachelor’s degree in computer science", "master’s preferred"],
    ["B.S. required/M.S. preferred", "B.S. required", "M.S. preferred"],
    ["Bachelor's degree (Master's preferred) or equivalent experience", "Bachelor's degree or equivalent experience", "Master's preferred"],
    ["Experience in SRE. familiarity with Grafana preferred", "Experience in SRE.", "familiarity with Grafana preferred"],
    ["3+ years of engineering, 5+ preferred", "3+ years of engineering", "5+ preferred"],
    ["5 years of Python required; Kubernetes preferred", "5 years of Python required", "Kubernetes preferred"],
    ["Experience building REST APIs, experience with GraphQL is a plus", "Experience building REST APIs", "experience with GraphQL is a plus"],
    ["Experience building REST APIs, Node.js preferred", "Experience building REST APIs", "Node.js preferred"],
    ["Experience with Java, with Scala a plus", "Experience with Java", "with Scala a plus"],
    ["Experience with Java, experience with SQL, with Scala a plus", "Experience with Java, experience with SQL", "with Scala a plus"],
    ["Must know SQL and Redis is preferred", "Must know SQL", "Redis is preferred"],
    ["Go preferred, but Java is required", "Java is required", "Go preferred"],
    ["Must have Java and either Python or Go (Kotlin preferred)", "Must have Java and either Python or Go", "Kotlin preferred"]
  ];
  for (const [text, requiredText, preferredText] of cases) {
    assert.deepEqual(splitQualificationByPreference(text), { requiredText, preferredText }, text);
  }
});

test("a technical term, conjunction, or reinforced requirement does not erase a required qualification", () => {
  for (const text of ["B.S. plus 5 years of software development", "Experience with preferred providers.",
    "Work with the company's preferred vendor.", "Experience supporting C++.", "CompTIA A Plus",
    "Database operations are not only preferred but required.", "Knowledge of Java is not optional.",
    "An engineering degree or equivalent experience and SQL knowledge."]) {
    assert.deepEqual(splitQualificationByPreference(text), { requiredText: text, preferredText: "" }, text);
  }
});

test("every prompt input separates genuine minimums and bonus qualifications while preserving source IDs", () => {
  const { posting: input, minimum_qualifications: numbered } = JSON.parse(buildRankingPrompt(posting, resume, 3.5)[1].content);
  assert.deepEqual(numbered.map(item => item.id), [1, 3]);
  assert.deepEqual(input.minimumQualificationItems, ["B.S. in Computer Science or similar field.", "Experience building RESTful APIs."]);
  assert.equal(input.minimumQualifications, input.minimumQualificationItems.join("\n"));
  for (const item of numbered) assert.equal(item.scoring, "core");
  assert.doesNotMatch(JSON.stringify(numbered), /M\.S\.|NoSQL/);
  for (const bonus of ["M.S. preferred.", databases, posting.preferredQualifications]) assert.ok(input.preferredQualifications.includes(bonus));
  const unstructured = { ...posting, minimumQualificationItems: [], minimumQualifications: posting.minimumQualificationItems.join("\r\n") };
  assert.deepEqual(qualificationItems(unstructured), qualificationItems(posting));
});

test("a missing optional item cannot block an otherwise strong job; it cannot supply evidence for an actual minimum", () => {
  const result = evaluateRankingResult(response, posting, resume);
  assert.equal(result.eligible, true);
  assert.deepEqual(result.blockers, []);
  assert.deepEqual(result.minimumChecks.map(item => item.id), [1, 3]);
  assert.equal(result.minimumChecks[0].requirement_quote, "B.S. in Computer Science or similar field.");
  assert.equal(evaluateRankingResult({ ...response, minimum_checks: response.minimum_checks.filter(item => item.id !== 2) }, posting, resume).eligible, true);
  for (const change of [{ status: "gap" }, { requirement_quote: "M.S. preferred." }]) {
    const checks = response.minimum_checks.map(item => item.id === 1 ? { ...item, ...change } : item);
    const failed = evaluateRankingResult({ ...response, minimum_checks: checks }, posting, resume);
    assert.equal(failed.eligible, false);
    assert.match(failed.blockers.join(" "), /B\.S\. in Computer Science/);
    assert.doesNotMatch(failed.blockers.join(" "), /M\.S\.|NoSQL/);
  }
  const noMinimums = evaluateRankingResult(response, { ...posting, minimumQualificationItems: [databases] }, resume);
  assert.equal(noMinimums.eligible, false);
  assert.deepEqual(noMinimums.blockers, ["Substantive minimum qualifications are unavailable."]);
});
