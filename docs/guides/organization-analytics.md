# SOI-AD organization analytics • v0.5.0

[Setup in GitHub](https://github.com/SOI-AD/KGPractica/settings/environments) is required once for the organization. The organization private key is independent of the release signing key. Keep the release environment unchanged.

## 1. Prepare the keys

1. Generate the organization key on a trusted computer in a private folder outside Git. With current [age-keygen](https://github.com/FiloSottile/age/blob/main/doc/age-keygen.1.ronn), run `age-keygen -pq=false -o kgpractica-analytics.key`. Run `age-keygen -y kgpractica-analytics.key` to display only the public recipient. The current course format accepts classic X25519 recipients starting with age1 and 62 characters long. A hybrid age1pq1 key is incompatible. Keep an encrypted offline recovery copy and restrict access to the identity file.
2. Each owner who should receive organization totals signs in to Teach in a v0.5 build and uses **Copy** under **Your public key** at the top of the page. The key appears right after sign-in, even if the course sync is slow or fails. Trainers only send this public key; everything else in this guide is done by the organization administrator. This key is separate from the organization decryption key. Every listed recipient can decrypt all published organization aggregates, even outside KGPractica. Verify the identities of the intended owners independently.
3. Protect main with reviews for changes to the workflow, worker, dependencies and scripts. Create an environment named **analytics** in SOI-AD/KGPractica. Under deployment branches and tags allow only the main branch. If required reviewers are configured, each run will wait for approval. Never expose these credentials in a pull request workflow.

| Environment entry | Name | Value |
|---|---|---|
| Secret | KGPRACTICA_AGE_PRIVATE_KEY | The one AGE-SECRET-KEY-1… identity line from the organization file. Never use a variable here. |
| Variable | KGPRACTICA_AGE_PUBLIC_KEY | Its matching age1… public recipient |
| Variable | KGPRACTICA_REPORT_RECIPIENTS | One or more owner Teach public recipients separated by spaces, up to 32. Exclude the organization recipient. |

## 2. Enable publication

Merge the implementation to main. Allow GitHub Actions to use the built-in GITHUB_TOKEN with contents write on the app repository. No personal access token or secrets in individual courses are needed. Reserve the **kgpractica-analytics** branch for the workflow. Restrict edits, deletions and force pushes to prevent substitution of the public recipient. Ensure the workflow can create and update that branch. Check branch rules with a synthetic course first.

Run [Encrypted course analytics](https://github.com/SOI-AD/KGPractica/actions/workflows/analytics.yml) from main once. The first run publishes config.json even with zero courses. Check that [the published recipient](https://github.com/SOI-AD/KGPractica/blob/kgpractica-analytics/config.json) matches the offline copy. The schedule runs every six hours at minute 23 UTC. GitHub may delay scheduled jobs. An API error or rate limit can prevent a refresh. Inspect the Actions status and rerun once the cause is resolved. The previous published commit is left intact on failure.

## 3. Create or migrate a course

Use the [course creation skill](../../skills/create-kgpractica-course/SKILL.md). The trainer signs in to Teach once on the authoring computer. During sync KGPractica creates a local public file for that numeric GitHub ID. The private key stays in the OS credential store. With Node 22 or later, the skill can run the following from its own directory. Replace the sample ID and path.

```sh
node scripts/protect.mjs /path/to/course 123456
node scripts/protect.mjs /path/to/course --check
```

On another computer supply the verified creator's public recipient instead of the ID. The tool fetches the organization recipient, preserves existing recipients, adds the trainer, sets protect_submissions and requires v0.5.0. Review all recipients before releasing. No organization secret goes to the author. The shared course check verifies organization protection on SOI-AD course tags. It reports failures and does not delete tags.

For an existing course, update its default branch manifest, bump matching course and content versions, validate and publish a new release. Students update and submit normally. Older ciphertext cannot be retroactively addressed to a new key, and public material already in Git history remains visible. Existing local decryption still works for matching keys.

## 4. Validate and operate

Use five synthetic accounts on separate test installations. Confirm each protected submission contains outcome.json.age and no plaintext outcome.json. Rerun the workflow. The managed branch should contain only config.json and ciphertext envelopes under reports/. In Teach open the course and check the **Organization report** timestamp under Course completion. Test a second trainer without a matching recipient. Confirm a group of four shows no count.

The job discovers original public course repositories owned by SOI-AD on the default branch. It reads the latest encrypted outcome from each public fork's main branch. No student checkout, scripts, code, answers or roster exports are executed. The worker checks the encrypted source, ID, version and exact recipient list. It deduplicates GitHub accounts and installations and suppresses groups below five. Counts are reported outcomes, not verified grades. Missing submissions do not count. Practice progress remains separate. Reports expire from the live view after 24 hours. If a current report is unavailable, direct trainer decryption can still supply counts.

The app reads authorized reports through its existing GitHub session. A device must have the matching private key. Recipient changes, device replacement and offboarding require reviewing the owner variable and course recipients. Removing someone from GitHub alone cannot revoke an existing encryption key or historical ciphertext. A person with the organization private key can decrypt all course files addressed to it, including work and integrity evidence. Limit access accordingly. Public metadata, course names and old encrypted Git history remain visible. For institutions requiring hard deletion or revocation use a different storage and authorization design.

One run accepts up to 10,000 repositories or forks per listing, 64 MB of encoded outcomes per course and the available GitHub token budget. Private repositories, external organizations and courses that lack the organization recipient are outside this deployment.
