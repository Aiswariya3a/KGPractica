# ADR-0024: Previewing Python web projects

**Status:** Accepted  
**Date:** 2026-12-14  
**Amends:** ADR-0022 (guided projects), ADR-0023 (course packages)

## Context

A project course can teach a web framework such as Flask from zero (ADR-0022), with its
packages loaded into the sandbox (ADR-0023). Beginners need to see the pages their app makes.
Two problems:

- Beginners end `app.py` with `app.run()`. That starts a real web server, which can't run in
  the sandbox: there is no network there, by design.
- A page is HTML the learner (and the course's templates) wrote. Shown as-is, it could run
  scripts or load things from the internet.

## Decision

1. **Turning it on.** A Python project names its WSGI app in `course.json`:
   `"project": { …, "web_app": "app" }`. The workspace then has a **Preview** tab.
2. **No server.** Preview runs the learner's files as usual, then sends one GET request for the
   typed address straight to the WSGI app object, inside the sandbox (`wsgiref` environ, no
   socket). The status, content type and body come back with the run result. Bodies are capped
   at 2 MB.
3. **`app.run()`** is replaced for every run with a line saying "Your app is ready. Open Preview
   to see its pages." Tests use Flask's test client, which already works.
4. **Showing the page.** HTML is shown in an `<iframe sandbox="" srcdoc=…>`:
   - `sandbox` with no permissions: no scripts, no forms, no navigation, no popups, and a unique
     origin with no access to the app.
   - The frame inherits the app's content security policy: nothing is loaded from the network.
     The app's `frame-src 'none'` stays unchanged, because `srcdoc` frames don't load a URL.
   - The app's own stylesheets (`<link rel="stylesheet" href="/…">`) and images
     (`<img src="/…">`), up to 500 KB each, are fetched from the same WSGI app in the sandbox
     and put inline, so the page looks right. Anything outside the app is left as it is and
     doesn't load.
   - Text and JSON answers are shown as text; other content types are described, not shown.

   Raw HTML from Markdown is still never rendered (ADR-0001): this frame is the one place HTML
   is shown, and only the learner's own app's output, with nothing able to run.
5. **Links and forms** inside the page don't work. The learner types another address. A later
   ADR may add following links or POST forms through the same no-server path.

## Consequences

- Flask courses can show every page as soon as a step adds a route.
- The page looks as it would in a browser, apart from JavaScript and outside resources.
- Preview uses the same time and output limits as Run.
