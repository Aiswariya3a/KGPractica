# 0032 · Organization analytics in GitHub Actions

Pilot for v0.5.0. A scheduled job on SOI-AD/KGPractica main uses a separate protected analytics environment. It runs the trusted app's GitHub API collector and a Rust aggregation worker. The worker is a separate workspace package with no dependency from the desktop app. It validates the organization key pair before publication. No signing keys are reused.

Publishing plaintext totals in a public repository would disclose course data. Instead each report is encrypted to the original course recipients other than the processing key and the operator-approved owner report recipients. The organization key is also a recipient of the original protected files. An authenticated encrypted binding prevents changing a source course or recipient list to redirect an existing submission. Anyone can encrypt a fabricated outcome to a public key. The workflow does not authenticate the student's responses or make them authoritative.

The managed Git branch is a public delivery channel. Trusting its config.json requires protecting the branch and reviewing workflow changes. There is no additional background service. Local progress, submission retry, direct decryption and manual reports continue independently. See the [setup and rotation guide](../guides/organization-analytics.md).
