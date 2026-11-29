// Pure CLA evaluation helpers for .github/workflows/cla.yml.
// Zero external dependencies; tested via `node --test .github/scripts/cla_eval.test.mjs`.

export const DEFAULT_SIGNATURE_PHRASE =
  "I have read the SlapRF Contributor License Agreement (CLA.md) and I hereby sign and accept the CLA.";

export const CLA_STATUS_CONTEXT = "CLA / Contributor License Agreement";
export const CLA_COMMENT_MARKER = "<!-- slaprf-cla-bot -->";

/**
 * Normalizes a single candidate line from a PR comment and checks whether it is an
 * intentional, unquoted CLA signature matching `signaturePhrase`.
 *
 * Blockquoted lines (`> ...`), markdown list items (`- ...`, `* ...`), and task checkboxes
 * (`- [ ] ...`) are rejected so quoting the PR template never triggers a false signature.
 */
export function hasValidClaSignature(commentBody, signaturePhrase = DEFAULT_SIGNATURE_PHRASE) {
  if (typeof commentBody !== "string" || !commentBody.trim()) {
    return false;
  }
  const target = signaturePhrase.trim().replace(/\s+/g, " ").toLowerCase();
  const lines = commentBody.replace(/\r\n/g, "\n").split("\n");

  let inFence = false;
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith("```")) {
      inFence = !inFence;
      continue;
    }
    if (!trimmed) continue;

    // Never accept blockquotes or markdown bullet/checkbox lines (e.g. PR template copies).
    if (
      trimmed.startsWith(">") ||
      trimmed.startsWith("- ") ||
      trimmed.startsWith("* ") ||
      trimmed.startsWith("+ ")
    ) {
      continue;
    }

    // Strip optional single inline backticks (`...`) if the user pasted inline code.
    let candidate = trimmed;
    if (candidate.startsWith("`") && candidate.endsWith("`") && candidate.length > 2) {
      candidate = candidate.slice(1, -1).trim();
    }
    const normalized = candidate.replace(/\s+/g, " ").toLowerCase();
    if (normalized === target) {
      return true;
    }
  }
  return false;
}

/**
 * Evaluates commits and contributor signatures for a Pull Request.
 *
 * @param {object} params
 * @param {object} params.config - Parsed `.github/cla-signatures.json`
 * @param {Array<object>} params.commits - Items from `pulls.listCommits`
 * @param {object} params.prUser - `pr.user` (`{ login, id, type }`)
 * @param {Array<object>} params.prComments - Items from `issues.listComments` on the current PR
 * @param {(author: {login: string, id: number}) => Promise<{url: string, signedAt: string} | null>} [params.lookupPriorSignature]
 */
export async function evaluatePullRequestCla({
  config,
  commits,
  prUser,
  prComments,
  lookupPriorSignature,
}) {
  const phrase = config?.signaturePhrase || DEFAULT_SIGNATURE_PHRASE;
  const minAcceptedMs = config?.minAcceptedDate ? Date.parse(config.minAcceptedDate) : 0;
  const exemptUsers = new Set((config?.exemptUsers || []).map((u) => String(u).toLowerCase()));
  const exemptEmails = new Set((config?.exemptEmails || []).map((e) => String(e).toLowerCase()));
  const exemptBots = new Set((config?.exemptBots || []).map((b) => String(b).toLowerCase()));
  const ledgerEntries = Array.isArray(config?.signedContributors) ? config.signedContributors : [];

  const requiredAuthors = new Map(); // lowerLogin -> { login, id }
  const unlinkedCommits = []; // { sha, email }

  const isExemptAccount = (user) => {
    if (!user || !user.login) return false;
    const lower = String(user.login).toLowerCase();
    if (exemptUsers.has(lower)) return true;
    if (user.type === "Bot" && exemptBots.has(lower)) return true;
    if (exemptBots.has(lower)) return true;
    return false;
  };

  for (const item of commits || []) {
    const sha = String(item?.sha || "");
    const email = String(item?.commit?.author?.email || "").trim();
    const ghAuthor = item?.author;

    if (ghAuthor && ghAuthor.login) {
      if (isExemptAccount(ghAuthor)) {
        continue;
      }
      const key = String(ghAuthor.login).toLowerCase();
      if (!requiredAuthors.has(key)) {
        requiredAuthors.set(key, {
          login: String(ghAuthor.login),
          id: Number(ghAuthor.id || 0),
        });
      }
    } else if (email && exemptEmails.has(email.toLowerCase())) {
      continue;
    } else {
      unlinkedCommits.push({
        sha: sha.slice(0, 7),
        email: email || "(unknown)",
      });
    }
  }

  // Also ensure the PR opener is checked if non-exempt and no non-exempt commits were recorded yet
  // (unless all commits were authored by exempt accounts).
  if (requiredAuthors.size === 0 && unlinkedCommits.length === 0 && prUser && !isExemptAccount(prUser)) {
    if ((commits || []).length === 0) {
      requiredAuthors.set(String(prUser.login).toLowerCase(), {
        login: String(prUser.login),
        id: Number(prUser.id || 0),
      });
    }
  }

  const signed = []; // { login, id, source, url, signedAt }
  const unsigned = []; // { login, id }

  for (const [, author] of requiredAuthors) {
    const lowerLogin = author.login.toLowerCase();

    // 1. Check repository ledger (.github/cla-signatures.json)
    const ledgerMatch = ledgerEntries.find((entry) => {
      const idMatch = author.id > 0 && Number(entry.userId) === author.id;
      const nameMatch = String(entry.username || "").toLowerCase() === lowerLogin;
      if (!idMatch && !nameMatch) return false;
      if (minAcceptedMs > 0 && entry.signedAt && Date.parse(entry.signedAt) < minAcceptedMs) {
        return false;
      }
      return true;
    });
    if (ledgerMatch) {
      signed.push({
        login: author.login,
        id: author.id,
        source: "ledger",
        url: ledgerMatch.commentUrl || "",
        signedAt: ledgerMatch.signedAt || "",
      });
      continue;
    }

    // 2. Check comments on the current PR (instant, strongly consistent)
    const prCommentMatch = (prComments || []).find((c) => {
      if (!c || !c.user || c.user.type === "Bot") return false;
      const sameUser =
        (author.id > 0 && Number(c.user.id) === author.id) ||
        String(c.user.login || "").toLowerCase() === lowerLogin;
      if (!sameUser) return false;
      if (minAcceptedMs > 0 && c.created_at && Date.parse(c.created_at) < minAcceptedMs) {
        return false;
      }
      return hasValidClaSignature(c.body || "", phrase);
    });
    if (prCommentMatch) {
      signed.push({
        login: author.login,
        id: author.id,
        source: "pr-comment",
        url: prCommentMatch.html_url || "",
        signedAt: prCommentMatch.created_at || "",
      });
      continue;
    }

    // 3. Check verified comments on prior PRs in this repository
    if (typeof lookupPriorSignature === "function") {
      const prior = await lookupPriorSignature(author);
      if (prior) {
        signed.push({
          login: author.login,
          id: author.id,
          source: "prior-pr",
          url: prior.url || "",
          signedAt: prior.signedAt || "",
        });
        continue;
      }
    }

    unsigned.push(author);
  }

  const allExempt = requiredAuthors.size === 0 && unlinkedCommits.length === 0;
  const passed = unsigned.length === 0 && unlinkedCommits.length === 0;

  let statusDescription = "All contributors have signed the SlapRF CLA (v1.0).";
  if (allExempt) {
    statusDescription = "Maintainer / exempt account.";
  } else if (!passed) {
    if (unsigned.length > 0) {
      const names = unsigned.map((u) => `@${u.login}`).join(", ");
      statusDescription = `CLA signature required from: ${names}`;
    } else {
      statusDescription = `Unlinked commit author email (${unlinkedCommits[0].sha}); link email to GitHub.`;
    }
  }
  if (statusDescription.length > 140) {
    statusDescription = `${statusDescription.slice(0, 137)}...`;
  }

  return {
    passed,
    allExempt,
    signed,
    unsigned,
    unlinkedCommits,
    statusState: passed ? "success" : "failure",
    statusDescription,
  };
}

/**
 * Renders the sticky PR comment body for non-exempt Pull Requests.
 */
export function renderClaCommentBody({
  repoFullName,
  defaultBranch = "main",
  claVersion = "1.0",
  signaturePhrase = DEFAULT_SIGNATURE_PHRASE,
  evalResult,
}) {
  const baseBlob = `https://github.com/${repoFullName}/blob/${defaultBranch}`;
  const claUrl = `${baseBlob}/CLA.md`;
  const contribUrl = `${baseBlob}/CONTRIBUTING.md`;
  const gplUrl = `${baseBlob}/LICENSE-GPL`;
  const fairUrl = `${baseBlob}/LICENSE-FAIR-SOURCE`;

  if (evalResult.passed) {
    const signedList = evalResult.signed
      .map((s) => (s.url ? `[@${s.login}](${s.url})` : `@${s.login}`))
      .join(", ");
    return [
      CLA_COMMENT_MARKER,
      `### Contributor License Agreement: Signed`,
      "",
      `All commit authors (${signedList}) have accepted the **[SlapRF Contributor License Agreement (v${claVersion})](${claUrl})** covering SlapRF's dual licensing (**[GPL-3.0](${gplUrl})** and **[Fair Source License v0.9+](${fairUrl})**).`,
    ].join("\n");
  }

  const lines = [
    CLA_COMMENT_MARKER,
    `### Contributor License Agreement Required`,
    "",
    `Thank you for your Pull Request! Before a maintainer can review or merge this change, every commit author must accept the **[SlapRF Contributor License Agreement (v${claVersion})](${claUrl})** (see **[CONTRIBUTING.md](${contribUrl})**).`,
    "",
    `SlapRF is maintained by **OneEyeFPV** and dual-licensed under **[GNU General Public License v3.0](${gplUrl})** and **[Fair Source License v0.9+](${fairUrl})**. Signing the CLA confirms that you accept the repository's licenses, grant OneEyeFPV the rights needed to distribute your contribution under both licenses and commercial terms, and agree not to dispute the repository's licenses.`,
  ];

  if (evalResult.unsigned.length > 0) {
    lines.push("", "**Pending CLA signatures:**");
    for (const u of evalResult.unsigned) {
      lines.push(`- [ ] @${u.login}`);
    }
  }

  if (evalResult.signed.length > 0) {
    lines.push("", "**Completed CLA signatures:**");
    for (const s of evalResult.signed) {
      lines.push(`- [x] @${s.login}${s.url ? ` ([signature](${s.url}))` : ""}`);
    }
  }

  if (evalResult.unlinkedCommits.length > 0) {
    lines.push(
      "",
      "**Commits with unverified / unlinked GitHub emails:**",
      ...evalResult.unlinkedCommits.map(
        (c) =>
          `- Commit \`${c.sha}\` (\`${c.email}\`) is not linked to a GitHub user account. Add that email in **GitHub Settings -> Emails** or amend the commit author (\`git commit --amend --reset-author\`) and force-push your branch.`
      )
    );
  }

  if (evalResult.unsigned.length > 0) {
    lines.push(
      "",
      "#### How to Sign",
      "Each pending contributor listed above must post a new comment on this Pull Request containing the exact line below:",
      "",
      "```text",
      signaturePhrase,
      "```",
      "",
      "The `CLA / Contributor License Agreement` check updates automatically within a few seconds of your comment."
    );
  }

  return lines.join("\n");
}
