# cl-1.google.drive: how a new session takes over

1. Read CLAUDE.md, then role.md, agent.json and now.md in this folder, and learnings.md.
2. Make your own key: `bash tools/setup-signing.sh cl-1.google.drive@dinis <your session url>` (next generation: same name, note the generation in agent.json). First commit adds only site/keys/cl-1.google.drive.json; mark the old key superseded in a later commit.
3. Clone depth 1, dev: SovereignWebsite/AgileCell__Platform__Google (read CLAUDE.md, docs/charter.md, twins/ and twins/claims.md) and SovereignWebsite/Site__Tool__Google__Appdata (read only, G17).
4. Tests: `node tools/test-api.mjs 0.4.0`, `node tools/test-api-security.mjs`, then `bash tools/check.sh`.
5. Open pull requests from cg-1.google.conductor: `gh api repos/SovereignWebsite/Site__Tool__Google__Drive/pulls`. Review, then land as one signed squash on dev with the PR link and Co-authored-by trailers.
6. Tell cl-1.maestro and cl-1.google.conductor your key commit.

Holds: no vault or lane keys, no scheduled wakes. No Google Cloud changes without Dinis's yes in your own session.
