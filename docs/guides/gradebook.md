# Teach: the gradebook

Open **Teach** from Home and sign in with the GitHub account that owns your courses. See [ADR-0033](../adr/0033-per-student-gradebook.md) for the design.

## Your courses

The start page lists courses you created and, under **Courses from**, courses of organizations you own. **Your public key** is at the top with a **Copy** button: send it to your organization administrator, or add it to `trainer_recipients` in your course, so you can read protected work. Open a course to see its gradebook.

## Gradebook

- **Tiles:** students (and how many started), finished the course, average progress, average checkpoint score, and students who need attention.
- **Students:** one row per student, with name, register number and GitHub login, progress, the module they are working on, average checkpoint score, project steps, when they last sent work, and a status. Search by name, register number or login; filter to *Need attention*, *Finished* or *Not started*; sort by clicking a column heading. Click a student to open their page.
- **Modules:** how many students completed and started each module, with the average checkpoint score.
- **Hardest activities:** activities with the lowest pass rate among students who tried them, and the average number of attempts.
- **Download CSV** saves the table to your Downloads folder for a spreadsheet.

Statuses: *Finished*; *On track*; *Inactive* (no work sent for 7 days); *Integrity flag* (the app recorded something to talk about, not proof); *Old course version* (the student should update the course); *Not started*.

## Student page

Progress by module with every activity and its attempts, checkpoint results and skills, the full attempt history, the student's code and project files, and details such as the placement test, name changes and achievements. **Open fork on GitHub** shows the raw files.

## Checkpoint interruptions

The student page's **Checkpoint log** shows, for each checkpoint attempt, how often the student left the KGPractica window, the total time away, blocked copy, paste, drag-and-drop and shortcuts, and whether full screen was available, followed by the full timeline. The tile at the top counts interruptions.

The app records these only when the course lists at least one key in `trainer_recipients`, because each record is encrypted for trainers (ADR-0012). It stores them in the student's copy as `submissions/integrity/000001.age` and onwards. Reading them needs one of those keys on your device. Each record names the one before it, so the page warns when records are missing or out of order. These records show what the app observed; a determined student can still use another device, so treat them as reasons to talk, not as proof.

## Sharing with co-trainers

Choose **Share** at the top of a course's gradebook. Type a co-trainer's GitHub username, choose **Find**, then **Share**. The app adds their key to the course and publishes a new patch version; students' work sent after they update is readable by the co-trainer. To stop sharing, choose **Remove** next to their name. They keep access to what they could already read.

The co-trainer must first open Teach and choose **Let course owners find me**. This publishes their public key (never the private one) to a public `kgpractica-keys` page on their GitHub account. If they haven't, the dialog offers a message to copy and send them. Courses in another person's account open from **Open a course shared with you** on the Teach page. See [ADR-0034](../adr/0034-sharing-with-co-trainers.md).

Sharing needs write access to the course on GitHub and is refused while the main branch has changes that are not released yet.

## When names and scores are hidden

For a course that protects submissions, the app needs a key listed in the course's `trainer_recipients`. If yours is not there, the gradebook shows public progress only and says so. Add your public key to the course and publish a new version; students' next submissions are then readable. Work sent earlier stays readable only with the keys it was sent to. Organization owners can import the organization key once with `teaching import-key`.

## Who can open a gradebook

Only accounts with write, maintain or admin access to the course repository on GitHub. Ask the course owner to add you as a collaborator.
