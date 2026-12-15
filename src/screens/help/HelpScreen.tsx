import { Link } from "react-router";
import { routes } from "../../app/routes";

/** How KGPractica works, in short plain sentences (DESIGN §11, PRODUCT.md principle 2). */
export function HelpScreen() {
  return (
    <>
      <header className="page-header">
        <h1>How KGPractica works</h1>
        <p className="muted">Short answers to the questions students ask most.</p>
      </header>
      <div className="help-list">
        <section aria-labelledby="help-levels">
          <h2 id="help-levels">Levels</h2>
          <p>
            Each module is a row of levels. A level is one short task, sometimes with a short story
            and a little reading first. When you pass a level, the next one opens. You can go back
            to any level you have finished.
          </p>
        </section>
        <section aria-labelledby="help-checkpoint">
          <h2 id="help-checkpoint">Checkpoints</h2>
          <p>
            A checkpoint is a short test at the end of a module. It opens when every level is done.
            Pass it to complete the module and open the next one.
          </p>
        </section>
        <section aria-labelledby="help-placement">
          <h2 id="help-placement">The placement test</h2>
          <p>
            Some courses offer a short test before you start. If you already know a module, the test
            opens it for you, so you can go straight to its checkpoint. It doesn&apos;t change your
            marks, and you can take it once.
          </p>
        </section>
        <section aria-labelledby="help-xp">
          <h2 id="help-xp">XP, badges and mastered</h2>
          <p>
            XP are points for practice. You get them the first time you pass a task. Hints lower
            them a little. Badges mark big steps, like finishing a module. They are never taken
            away. A task is <strong>mastered</strong> when you pass it twice, once without hints.
          </p>
        </section>
        <section aria-labelledby="help-skills">
          <h2 id="help-skills">Skills</h2>
          <p>
            Your course lists the skills you will learn. A skill becomes <strong>Can do</strong>{" "}
            when you pass the checkpoints of the modules that teach it.{" "}
            <Link to={routes.skills}>See my skills</Link>.
          </p>
        </section>
        <section aria-labelledby="help-offline">
          <h2 id="help-offline">Working offline and sending your work</h2>
          <p>
            Everything you do is saved on this computer, and works without the internet. Each time
            you pass a level or finish a checkpoint, your work is sent to your trainer by itself.
            Without the internet it waits, and goes when you are back online. You can see what is
            sent on the <Link to={routes.submissions}>Submissions</Link> page, from Settings.
          </p>
        </section>
      </div>
    </>
  );
}
