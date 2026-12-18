import { test } from "node:test";
import assert from "node:assert/strict";
import { publish } from "./analytics.mjs";
import { protect } from "../skills/create-kgpractica-course/scripts/protect.mjs";
const key = "age1" + "a".repeat(58),
  trainer = "age1" + "c".repeat(58);
const config = { format: "kgpractica-analytics-v1", recipient: key };
const template = {
  content_id: "intro",
  content_version: "1",
  course_file: "course.json",
  required_features: [],
  minimum_app_version: "0.4.0",
};
test("protect is idempotent, preserves recipients and refuses missing organization keys", () => {
  const input = protect(template, config, trainer);
  assert.equal(input.minimum_app_version, "0.5.0");
  assert.equal(input.protect_submissions, true);
  assert.deepEqual(input.trainer_recipients, [key, trainer]);
  assert.deepEqual(input, protect(input, config, trainer));
  assert.throws(() => protect(template, config, null, true));
  assert.throws(() => protect(input, {}, trainer));
  assert.throws(() => protect(template, config, key));
  assert.equal(protect(input, config, null, true), input);
});
test("only managed ciphertext reaches the new branch", async () => {
  const content = (value) => ({
    type: "file",
    encoding: "base64",
    content: Buffer.from(value).toString("base64"),
  });
  const source = {
    name: "Intro",
    owner: { login: "SOI-AD" },
    fork: false,
    private: false,
    forks_count: 2,
  };
  const student = { name: "copy", owner: { login: "learner", id: 1 }, fork: true, private: false };
  const requests = [];
  const api = async (path, method, body) => {
    requests.push(path);
    if (path.includes("git/ref/")) return null;
    if (path.startsWith("orgs/")) return [source, { ...source, fork: true, name: "skip" }];
    if (path.endsWith("/manifest.json"))
      return content(JSON.stringify(protect(template, config, trainer)));
    if (path.includes("/forks?")) return [student, student];
    if (path.endsWith("outcome.json.age?ref=main")) return content("learner");
    assert.equal(method, "POST");
    if (path.endsWith("/trees")) {
      assert.deepEqual(
        body.tree.map((row) => row.path),
        ["config.json", "reports/intro.json"],
      );
      assert.equal(JSON.parse(body.tree[1].content).ciphertext, "YWdl");
      assert.ok(!JSON.stringify(body).includes("learner"));
    } else if (path.endsWith("/refs")) assert.equal(body.ref, "refs/heads/kgpractica-analytics");
    else assert.ok(path.endsWith("/commits"));
    return { sha: "abc" };
  };
  const result = await publish(
    api,
    (input) => {
      if (input === "check\n") return "ready";
      assert.equal(input.trim().split("\n").length, 2);
      return "YWdl";
    },
    key,
    "now",
  );
  assert.equal(result.courses, 1);
  assert.equal(requests.filter((r) => r.includes("outcome.json")).length, 1);
});
test("invalid key pairs stop publication before the first network request", async () => {
  let called = false;
  await assert.rejects(
    publish(
      () => {
        called = true;
      },
      () => "bad",
      key,
      "today",
    ),
  );
  assert.equal(called, false);
});
