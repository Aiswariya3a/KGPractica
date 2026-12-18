# Teach: the gradebook

Open **Teach** from Home and sign in with the GitHub account that owns your courses. See [ADR-0033](../adr/0033-per-student-gradebook.md) for the design.

## Your courses

The start page lists courses you created and, under **Courses from**, courses of organizations you own. Expand **Course access settings** to copy your public key or publish it for sharing. Choose **Open a shared course** to enter a repository shared with you. Open a course to see its gradebook.

## Gradebook

- **Assessment average** uses each student's best percentage for each attempted assessment. A zero counts. A missing mark does not. The class average weights each scored student equally.
- **Checkpoints passed** shows passed checkpoints out of all checkpoints in the submitted course outcome. The class tile sums these counts. A dash means there is no reported total or no applicable checkpoint.
- **Students** opens with the highest averages first. Choose a module under **Assessment** to see individual best marks for that module. Only modules with reported marks appear. Students without marks stay below scored students. Search by name, register number or login; filter to *Need attention*, *Finished* or *Not started*; sort by clicking a column heading. Click a student to open their page. Filter **Practice support** for students with at least two attempts on an unpassed activity, or two distinct unpassed scored tasks tagged with the same concept. **Assessment support** identifies students who have taken a checkpoint and have a recorded best mark below the pass requirement. The filters use readable submissions for the current course version.
- **Modules:** how many students completed and started each module, with the average checkpoint score.
- **Hardest activities:** activities with the lowest pass rate among students who tried them, and the average number of attempts.
- **Download CSV** saves the table to your Downloads folder for a spreadsheet. It includes assessment averages, passed and total checkpoint counts, and each module's mark.

Statuses: *Finished*; *In progress*; *Inactive* (no work sent for 7 days); *Integrity flag* (the app recorded something to talk about, not proof); *Old course version* (the student should update the course); *Not started*.

## Student page

**Results** opens first. Each assessment shows the best mark and the required pass mark. Below-pass results come first, followed by untaken and passed assessments. Expand **Skills** to see which skills need practice, which have been demonstrated and which have not been started.

**Practice observations** identifies repeated unpassed tasks and tasks passed after multiple tries. When author-declared primary skills are available, it also highlights concepts with multiple distinct unpassed tasks and concepts with multiple passing tasks but no recorded unpassed task. These are submitted task outcomes, not necessarily independent attempts. The counts come from the latest submitted work and do not measure effort, intelligence or time spent.

**Practice** shows the activities completed per module. Expand a module to review individual activities. Use **Review submitted work** for code files, attempt history or the student's GitHub copy. Attempt history shows up to 500 recent entries and displays basis-point scores as percentages.

## Checkpoint interruptions

The student page's **Checkpoint log** shows, for each checkpoint attempt, how often the student left the KGPractica window, the total time away, blocked copy, paste, drag-and-drop and shortcuts, and whether full screen was available, followed by the full timeline. The tab shows an interruption count when one is available.

The app records these only when the course lists at least one key in `trainer_recipients`, because each record is encrypted for trainers (ADR-0012). It stores them in the student's copy as `submissions/integrity/000001.age` and onwards. Reading them needs one of those keys on your device. Each record names the one before it, so the page warns when records are missing or out of order. These records show what the app observed; a determined student can still use another device, so treat them as reasons to talk, not as proof.

## Sharing with co-trainers

Choose **Share** at the top of a course's gradebook. Type a co-trainer's GitHub username, choose **Find**, then **Share**. The app adds their key to the course and publishes a new patch version; students' work sent after they update is readable by the co-trainer. To stop sharing, choose **Remove** next to their name. They keep access to what they could already read.

The co-trainer must first open Teach and choose **Let course owners find me**. This publishes their public key (never the private one) to a public `kgpractica-keys` page on their GitHub account. If they haven't, the dialog offers a message to copy and send them. Courses in another person's account open from **Open a course shared with you** on the Teach page. See [ADR-0034](../adr/0034-sharing-with-co-trainers.md).

Sharing needs write access to the course on GitHub and is refused while the main branch has changes that are not released yet.

## When names and scores are hidden

For a course that protects submissions, the app needs a key listed in the course's `trainer_recipients`. If yours is not there, the gradebook shows public progress only and says so. Add your public key to the course and publish a new version; students' next submissions are then readable. Work sent earlier stays readable only with the keys it was sent to. Organization owners can import the organization key once with `teaching import-key`.

## Who can open a gradebook

Only accounts with write, maintain or admin access to the course repository on GitHub. Ask the course owner to add you as a collaborator.
