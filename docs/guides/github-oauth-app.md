# Register the GitHub OAuth App

KGPractica signs learners in to GitHub with the **device flow** (ARCHITECTURE §9). The device
flow needs only the OAuth App's **client id**, which is public. There is **no client secret** in
the app; never create one for it or put one in the build.

Since ADR-0019, setup cannot finish without this client id, so register the app before your
first release.

## 1. Create the OAuth App

1. Sign in to GitHub with the account (or organization) that publishes KGPractica.
2. Open **Settings → Developer settings → OAuth Apps → New OAuth App**
   (for an organization: the organization's **Settings → Developer settings → OAuth Apps**).
3. Fill in:
   - **Application name:** `KGPractica` (learners see it when they approve the sign-in).
   - **Homepage URL:** the app's repository, for example `https://github.com/<owner>/KGPractica`.
   - **Authorization callback URL:** the same address. The device flow does not use it, but the
     form requires one.
4. Select **Register application**.
5. On the app's page, tick **Enable Device Flow** and select **Update application**.
6. Copy the **Client ID**. Do **not** generate a client secret.

## 2. Give it to the release build

In the KGPractica repository: **Settings → Environments → `release` → Environment variables →
Add variable**:

- Name: `KGPRACTICA_GITHUB_CLIENT_ID`
- Value: the Client ID.

The release workflow passes it to the build, which compiles it into the app
(`option_env!` in `src-tauri/src/services/github.rs`).

## 3. Use it for local runs

The id is read when the Rust code is compiled, so set it before starting the app.

PowerShell:

```powershell
$env:KGPRACTICA_GITHUB_CLIENT_ID = "<client id>"
npm run tauri dev
```

Bash:

```bash
KGPRACTICA_GITHUB_CLIENT_ID="<client id>" npm run tauri dev
```

Without it, setup stops at the GitHub step and says sign-in is not set up.

## What learners approve

The app asks for the `public_repo` scope only: it is needed to fork the course and push the
`submissions/` folder to that public fork. A learner can revoke access at any time in their
GitHub settings under **Applications → Authorized OAuth Apps**; **Disconnect** in KGPractica
forgets the sign-in on that computer.
