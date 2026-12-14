# ADR-0023: Course Python packages from requirements.txt

**Status:** Accepted  
**Date:** 2026-12-14  
**Amends:** ADR-0015 (code runtimes), AGENTS.md product invariant 4 (network use), CONTENT_SPECIFICATION §2

## Context

A project course such as "Flask from zero" needs third-party packages: Flask, Werkzeug, Jinja2
and their dependencies. Until now, Python in KGPractica ran the standard library only, and
installing packages was blocked. The trainer asked for the course's `requirements.txt` to be
installed when the learner sets up the course, accepting that this needs the network and some
disk space.

`pip` can't be used. Installing with pip can run a package's own code (build scripts) natively,
on the learner's computer. The project rules forbid running course code anywhere but the
sandbox (ADR-0015, AGENTS.md security rules).

## Decision

1. **The course lists packages in `requirements.txt`** at the content root, in the strict form
   `pip-compile --generate-hashes` writes. Every package is pinned with `==` and has at least one
   `--hash=sha256:`. Environment markers are evaluated for the sandbox: Python 3.14 on Emscripten,
   `platform_system == "Emscripten"`. Options, URLs, editable installs and extras are refused.
   At most 60 packages, and the file is at most 64 KiB. A course with packages declares
   `runtime:python-packages@1`. The validator checks all of this.
2. **Download, check, store; never install natively.** Each package is a wheel (a zip of Python
   files), handled as data:
   - A **pure-Python wheel** (`…-py3-none-any.whl`) comes from PyPI (`pypi.org` for the listing,
     `files.pythonhosted.org` for the file). It must match one of the pinned hashes.
   - A package with **compiled code** (for example MarkupSafe) only runs in the sandbox if
     Pyodide builds it for WebAssembly. It comes from the Pyodide CDN (`cdn.jsdelivr.net`) for
     the bundled Pyodide version, and must match the hash in Pyodide's own package list, which
     ships inside the app. Pyodide's version is used, whatever the pin says, because it is the
     version built for the sandbox.
   - Anything else is refused with a plain explanation for the trainer.

   Downloads use HTTPS to those three hosts only, every redirect included. Each wheel is at most
   40 MiB, and the total at most 200 MiB. Files go to a staging folder, and the set replaces the
   earlier one only when every file has been checked. A failure discards everything.
3. **When.** The download happens during course setup, right after the learner's GitHub copy is
   made, as part of the download they asked for. They can choose "Do this later". After setup,
   the app shows a notice with "Download the packages" when packages are missing, or when a course
   update changed `requirements.txt` (the stored set records the file's SHA-256). Nothing
   downloads in the background.
4. **Use only in the sandbox.** The Python worker gets the wheels from the app's own asset
   protocol (`/_packages/<course>/<wheel>`). Only files the stored list names are served, and only
   if their size and hash still match. The worker unpacks them into `site-packages` before any
   code runs, then blocks installing anything else. Switching courses restarts Python with that
   course's packages. Package code runs with the same limits as learner code: no network, no
   JavaScript, no files outside the in-memory filesystem.
5. **Offline.** Once downloaded, packages work offline. Learning never waits for them: lessons,
   quizzes and other activities work without them, and only code that imports them needs them.

## Consequences

- Trainers write `requirements.in` (for example `flask`), then run
  `pip-compile --generate-hashes requirements.in` and commit `requirements.txt`.
- Packages with compiled code that Pyodide doesn't build (and that have no pure-Python wheel)
  can't be used. The validator can't know this offline; the learner's download reports it.
- The app now contacts PyPI and jsDelivr, but only when the learner sets up a course with
  packages or asks for them. AGENTS.md invariant 4 lists the network uses; this adds
  "course packages, on the learner's request".
- Package code is third-party code. It runs only in the WebAssembly sandbox, exactly like the
  course's own test code.
