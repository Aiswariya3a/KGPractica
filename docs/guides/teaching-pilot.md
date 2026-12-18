# Teaching pilot

Teach now opens on per-student gradebooks; see [the gradebook guide](gradebook.md). This page covers keys, sign-in and the older aggregate reporting paths.

Open Teach from Home or initial setup. Sign in once with GitHub. You do not need to enroll, register each course, paste a token, or publish reports to use automatic analytics. Student sign-in is unchanged. If your existing session lacks organization access, expand Organization access and encryption and approve the membership permission using the same GitHub account.

## Automatic practice analytics

My created courses discovers original public courses owned by your GitHub account. It also searches courses in organizations where you have an active membership. The app checks the earliest change to manifest.json on the default branch when its history fits in 50 changes. It also checks available public GitHub repository creation events for the signed-in actor and remembers matched repository IDs locally. Branch creation is excluded. This is an authorship hint for public discovery only. Imported or rewritten history and unlinked commit emails can affect attribution. The owner workspace remains restricted to verified active owners. A root manifest.json identifies the course. The title comes from course.json when available. Forks, private content and unrelated projects are excluded. Choose an organization in Workspace to see public courses across that organization. Only active owners get this option. Access as a collaborator does not establish authorship.

Opening Teach, switching workspace, reconnecting or returning to a stale view triggers a sync. The refresh button forces a new check. There is no background polling. GitHub membership restrictions can limit which organizations are visible. Use a connected session for analytics. Local learning remains available offline.

Public practice reports read only existing submissions/snapshot.json summaries on the main branch of public forks. The current course ID and version must match. Accounts and installations count once per course. At least five valid reports are required. A module is counted when every listed activity has passed. The dashboard shows only modules present with activities across all included reports. A finished practice count is independent of project and checkpoint completion. Public copies are self-reported, and neither enrollment nor grades can be verified from them. The app introduces no new public data fields and never downloads answers for this view.

Each sync is bounded to 1,000 source projects and 120 pages of ten fork summaries, with a 1 MiB response limit per request. Incomplete fork scans are excluded. The dashboard is scoped to the current account and workspace and discarded on exit.

## Automatic encrypted course completion

Teach creates an account-specific X25519 identity in the OS credential store on first use. As soon as you are signed in, **Your public key** at the top of Teach shows the public recipient and your GitHub ID with a **Copy** button. It is read from this device and does not wait for, or depend on, the GitHub course sync. That key is the only thing a trainer hands over: give it to your organization administrator, or add it to trainer_recipients yourself for a personal course. Organization secrets, environments and workflow settings stay with the administrator. New protected courses must include the intended recipient in trainer_recipients before submissions are sent. The authoring utility prints the same public recipient with `teaching recipient 42` for GitHub ID 42. Never publish the private identity. Keep an independently recoverable trainer recipient for backup.

For SOI-AD courses, Teach first checks for a current encrypted [organization report](organization-analytics.md). A matching owner device can read the aggregate without the organization key. For matching protected courses without a usable report, sync retrieves outcome.json.age by its GitHub blob ID. It decrypts in memory, checks the course ID and counts course_complete separately from public practice. Results appear after five distinct matching outcomes. Duplicate blobs are excluded. The app fetches at most 500 encrypted files per refresh. A partial sync is flagged. Individual answers, project files and integrity evidence are outside this automatic analytics view. Owning an organization does not supply a decryption key.

**Existing keys.** GitHub sign-in cannot reconstruct private keys. If your original trainer key is outside this device's password store, use `teaching import-key 42 D:/private/identity.txt` once, replacing the ID and path. This stores the first X25519 identity under the account and public recipient without replacing the new default key. Refresh Teach. Import on each new device as needed. Never send a private key through chat. If a key is lost, adding a new recipient allows future submissions to be read but cannot unlock old copies.

## Optional private outcomes

The following setup is only for operators publishing full outcomes from encrypted work. For a creator's private report in an organization, stay in My courses and enter the organization under Organization access and private reports. For all published courses, choose the owner workspace first.

## Provisioning a synthetic pilot

Use synthetic data until repository isolation has been verified. Only authorized reporting staff with existing access to the relevant encrypted outcomes should build reports.

1. Set organization base permissions to none. Create separate **private**, non-fork repositories named kgpractica-42 for GitHub user ID 42 and kgpractica-owners for owners. Give 42 read access only to their own report, plus access to their original course repositories. Do not grant trainers write access to their report. Limit the owner destination to current owners. For personal courses the signed-in account owns both repositories. Audit inherited grants and actual access outside KGPractica. If another trainer can read a report through GitHub, stop the pilot.
2. Build the separate utility with `cargo build --offline -p kgpractica --example teaching` after dependencies are available. The Windows executable is target/debug/examples/teaching.exe. It is not bundled in the student app.
3. Use a fine-grained, expiring GitHub token per resource owner with read-only contents for the relevant private reporting destination, metadata access to the courses and organization member read access for organizations. Use the same GitHub user as the app. Never put the token in a file, command argument or chat. In PowerShell 7, run the following with the trainer ID and resource owner substituted.

```powershell
Read-Host -MaskInput 'Read-only GitHub token' | .\target\debug\examples\teaching.exe connect 42 my-college
```

The utility saves the credential in the OS credential store. Use the same command with forget instead of connect and no pipeline to remove it. Signing out of the student account blocks access in the app but does not erase the separate teaching credential. Revoke the token and repository access at GitHub when offboarding.

## Registration and reporting

Keep the operator registry, keys and roster outside every repository. Verify creator identity and immutable numeric user, organization and repository IDs independently. Choose one latest trusted submission directory per roster member. The directory must contain snapshot.json and outcome.json.age from a protected course. Supply only trusted local paths. Never use a registry or key path provided by a student. Use an unencrypted X25519 age identity file with restricted OS permissions. Decryption happens in memory.

```json
{
  "owner_id": "11",
  "updated": "2026-12-18",
  "courses": [
    {
      "creator_id": "42",
      "repository_id": "23",
      "repository": "intro",
      "title": "Introduction",
      "version": "1.0.0",
      "content_id": "intro",
      "skills": { "loops": "Use loops" },
      "key": "D:/private/identity.txt",
      "submissions": { "roster-01": "D:/private/01/submissions" }
    }
  ]
}
```

Use `teaching report D:/private/registry.json 42` for the creator and `teaching report D:/private/registry.json owners` for the organization. Capture standard output in a new UTF-8 staging file outside Git, check the exit code and review before publication. Publish only the matching aggregate as reports.json at the root of each private destination. Do not commit the registry, encrypted submissions, keys or decrypted work. Never reuse a destination for a different audience. Rebuild after changes and remove access immediately on revocation. Transfers require a new registration.

The generator rejects mismatched versions, duplicate installations within a course and undecryptable outcomes. It suppresses courses below five reporting installations. Counts are reporting enrollments, not unique people. Completion uses the course completion flag. Skill counts use the existing can_do status. These are self-reported outcomes. The displayed date is the operator-provided publication date. Review small cells and differences between successive publications before sharing. Git history retains old reports.

The first pilot supports one course per original repository, up to 1,000 records and 700 KB of aggregate JSON per destination. Creator refresh performs a GitHub metadata check per course. Reporting is operator-published, with no automatic roster discovery, cohort filters, learner drill-down or assessment analytics.
