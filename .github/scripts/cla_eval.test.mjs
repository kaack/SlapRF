import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_SIGNATURE_PHRASE,
  evaluatePullRequestCla,
  hasValidClaSignature,
  renderClaCommentBody,
} from "./cla_eval.mjs";

const baseConfig = {
  claVersion: "1.0",
  minAcceptedDate: "2026-01-01T00:00:00Z",
  signaturePhrase: DEFAULT_SIGNATURE_PHRASE,
  exemptUsers: ["kaack"],
  exemptEmails: ["kaack@users.noreply.github.com"],
  exemptBots: ["dependabot[bot]", "github-actions[bot]"],
  signedContributors: [
    {
      username: "veteran-pilot",
      userId: 9001,
      signedAt: "2026-06-01T12:00:00Z",
      commentUrl: "https://github.com/kaack/SlapRF/pull/1#issuecomment-1",
    },
  ],
};

test("hasValidClaSignature accepts exact plain, fenced, or inline-code signature and rejects quotes/templates", () => {
  assert.equal(hasValidClaSignature(DEFAULT_SIGNATURE_PHRASE), true);
  assert.equal(hasValidClaSignature(`  \`${DEFAULT_SIGNATURE_PHRASE}\`  `), true);
  assert.equal(hasValidClaSignature("```text\n" + DEFAULT_SIGNATURE_PHRASE + "\n```"), true);
  assert.equal(
    hasValidClaSignature(`Thanks for the review!\n\n${DEFAULT_SIGNATURE_PHRASE}\n`),
    true
  );

  // Reject blockquotes and checklist bullets (such as PR template copy-pastes)
  assert.equal(hasValidClaSignature(`> ${DEFAULT_SIGNATURE_PHRASE}`), false);
  assert.equal(hasValidClaSignature(`> \`${DEFAULT_SIGNATURE_PHRASE}\``), false);
  assert.equal(hasValidClaSignature(`- [x] ${DEFAULT_SIGNATURE_PHRASE}`), false);
  assert.equal(hasValidClaSignature("I do NOT accept the CLA."), false);
  assert.equal(hasValidClaSignature(""), false);
});

test("evaluatePullRequestCla passes exempt maintainer and bot commits without nagging", async () => {
  const res = await evaluatePullRequestCla({
    config: baseConfig,
    commits: [
      { sha: "1111111890", author: { login: "kaack", id: 1, type: "User" }, commit: { author: { email: "kaack@users.noreply.github.com" } } },
      { sha: "2222222890", author: { login: "dependabot[bot]", id: 2, type: "Bot" }, commit: { author: { email: "dependabot@github.com" } } },
    ],
    prUser: { login: "kaack", id: 1, type: "User" },
    prComments: [],
  });
  assert.equal(res.passed, true);
  assert.equal(res.allExempt, true);
  assert.equal(res.statusState, "success");
});

test("evaluatePullRequestCla blocks unsigned external contributor until they post signature comment", async () => {
  const commits = [
    {
      sha: "abcdef123456",
      author: { login: "new-pilot", id: 4242, type: "User" },
      commit: { author: { email: "new@example.com" } },
    },
  ];
  const prUser = { login: "new-pilot", id: 4242, type: "User" };

  const before = await evaluatePullRequestCla({
    config: baseConfig,
    commits,
    prUser,
    prComments: [
      // Someone ELSE commenting does not sign for new-pilot!
      {
        user: { login: "other-user", id: 9999, type: "User" },
        created_at: "2026-11-28T18:00:00Z",
        body: DEFAULT_SIGNATURE_PHRASE,
        html_url: "https://github.com/kaack/SlapRF/pull/10#issuecomment-2",
      },
    ],
  });
  assert.equal(before.passed, false);
  assert.equal(before.statusState, "failure");
  assert.deepEqual(before.unsigned.map((u) => u.login), ["new-pilot"]);

  const bodyBefore = renderClaCommentBody({
    repoFullName: "kaack/SlapRF",
    evalResult: before,
  });
  assert.match(bodyBefore, /Contributor License Agreement Required/);
  assert.match(bodyBefore, /- \[ \] @new-pilot/);

  // Now new-pilot posts the signature comment
  const after = await evaluatePullRequestCla({
    config: baseConfig,
    commits,
    prUser,
    prComments: [
      {
        user: { login: "new-pilot", id: 4242, type: "User" },
        created_at: "2026-11-28T18:05:00Z",
        body: DEFAULT_SIGNATURE_PHRASE,
        html_url: "https://github.com/kaack/SlapRF/pull/10#issuecomment-3",
      },
    ],
  });
  assert.equal(after.passed, true);
  assert.equal(after.statusState, "success");
  assert.equal(after.signed.length, 1);

  const bodyAfter = renderClaCommentBody({
    repoFullName: "kaack/SlapRF",
    evalResult: after,
  });
  assert.match(bodyAfter, /Contributor License Agreement: Signed/);
  assert.match(bodyAfter, /@new-pilot/);
});

test("evaluatePullRequestCla requires ALL commit authors on multi-author PRs and flags unlinked emails", async () => {
  const resMulti = await evaluatePullRequestCla({
    config: baseConfig,
    commits: [
      { sha: "aaaaaaa111", author: { login: "veteran-pilot", id: 9001, type: "User" }, commit: { author: { email: "v@example.com" } } },
      { sha: "bbbbbbb222", author: { login: "co-author", id: 5555, type: "User" }, commit: { author: { email: "c@example.com" } } },
      { sha: "ccccccc333", author: null, commit: { author: { email: "unlinked@local" } } },
    ],
    prUser: { login: "veteran-pilot", id: 9001, type: "User" },
    prComments: [],
  });
  assert.equal(resMulti.passed, false);
  assert.deepEqual(resMulti.signed.map((s) => s.login), ["veteran-pilot"]);
  assert.deepEqual(resMulti.unsigned.map((u) => u.login), ["co-author"]);
  assert.equal(resMulti.unlinkedCommits.length, 1);
  assert.equal(resMulti.unlinkedCommits[0].sha, "ccccccc");
});
