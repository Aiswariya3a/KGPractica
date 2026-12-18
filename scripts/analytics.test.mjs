import { test } from "node:test";
import assert from "node:assert/strict";
import { publish } from "./analytics.mjs";
import {
  coTrainer,
  parseKeys,
  protect,
  recordTrainers,
} from "../skills/create-kgpractica-course/scripts/protect.mjs";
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
test("the creator is added even before the organization key is published", () => {
  const draft = protect(template, null, trainer);
  assert.deepEqual(draft.trainer_recipients, [trainer]);
  assert.throws(
    () => protect(draft, null, null, true),
    "a release still needs the organization key",
  );
  const co = "age1" + "d".repeat(58);
  const shared = protect(draft, config, trainer, false, [co]);
  assert.deepEqual(shared.trainer_recipients, [key, trainer, co]);
  assert.throws(() => protect(draft, config, trainer, false, ["AGE-SECRET-KEY-1"]));
});
test("co-trainers are found by username and recorded with their keys", async () => {
  const co = "age1" + "d".repeat(58);
  const get = async (path) =>
    ({
      "users/bala": { login: "Bala", id: 7, type: "User" },
      "repos/Bala/kgpractica-keys": { owner: { id: 7 }, fork: false, private: false },
      "repos/Bala/kgpractica-keys/contents/teaching.pub": {
        encoding: "base64",
        content: Buffer.from(`${co}\nnot a key\n${co}\n`).toString("base64"),
      },
      "users/org": { login: "org", id: 8, type: "Organization" },
    })[path] ?? null;
  assert.deepEqual(await coTrainer("bala", get), { login: "Bala", github_id: 7, recipients: [co] });
  await assert.rejects(coTrainer("org", get));
  await assert.rejects(coTrainer("nobody", get));
  await assert.rejects(coTrainer("../x", get));
  assert.deepEqual(parseKeys("x\n" + co), [co]);
  const text = recordTrainers("", [{ login: "Bala", github_id: 7, recipients: [co] }], "T");
  const again = recordTrainers(text, [{ login: "Bala", github_id: 7, recipients: [co] }], "U");
  assert.deepEqual(JSON.parse(again).trainers, [
    { login: "Bala", github_id: 7, recipients: [co], added_at: "T" },
  ]);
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
