import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { containsTerm, extractSkills, matchesSkill } from "../src/skills";

describe("matchesSkill", () => {
  test("does not match inside other words", () => {
    assert.equal(matchesSkill("JavaScript developer", "java"), false);
    assert.equal(matchesSkill("a good team", "go"), false);
    assert.equal(matchesSkill("strong interest in data", "rest"), false);
    assert.equal(matchesSkill("your next job", "next.js"), false);
    assert.equal(matchesSkill("objective c developer", "c++"), false);
  });

  test("matches whole words, including skills with symbols", () => {
    assert.equal(matchesSkill("Java and Spring", "java"), true);
    assert.equal(matchesSkill("modern C++ and Rust", "c++"), true);
    assert.equal(matchesSkill("C#/.NET backend", "c#"), true);
    assert.equal(matchesSkill("own CI/CD pipelines", "ci/cd"), true);
    assert.equal(matchesSkill("applied machine\nlearning", "machine learning"), true);
  });

  test("skills that are English words need their proper capitalisation", () => {
    assert.equal(matchesSkill("we go to market fast", "go"), false);
    assert.equal(matchesSkill("Skills: Go, Python", "go"), true);
    assert.equal(matchesSkill("the rest of the team", "rest"), false);
    assert.equal(matchesSkill("Designed REST APIs", "rest"), true);
    assert.equal(matchesSkill("please express interest", "express"), false);
  });

  test("recognises aliases case-insensitively", () => {
    assert.equal(matchesSkill("5 years of golang", "go"), true);
    assert.equal(matchesSkill("RESTful services", "rest"), true);
    assert.equal(matchesSkill("Node with Express.js", "express"), true);
    assert.equal(matchesSkill("NodeJS services", "node.js"), true);
    assert.equal(matchesSkill("deployed on k8s", "kubernetes"), true);
    assert.equal(matchesSkill("Postgres and Redis", "postgresql"), true);
  });

  test("falls back to whole-word matching for skills outside the vocabulary", () => {
    assert.equal(matchesSkill("Java / Spring Boot microservices", "Spring Boot"), true);
    assert.equal(matchesSkill("Springboard alumni", "Spring Boot"), false);
  });
});

describe("containsTerm (excluded terms)", () => {
  test("matches whole words only", () => {
    assert.equal(containsTerm("build internal tools", "intern"), false);
    assert.equal(containsTerm("Summer Intern 2027", "intern"), true);
    assert.equal(containsTerm("Contract, C2C only", "C2C"), true);
    assert.equal(containsTerm("Requires Security Clearance", "clearance"), true);
  });

  test("ignores blank terms", () => {
    assert.equal(containsTerm("anything", "   "), false);
  });
});

describe("extractSkills", () => {
  test("returns known skills in vocabulary order without false positives", () => {
    const resume =
      "Senior engineer. TypeScript, Node.js, React, PostgreSQL, Docker, AWS. Interested in a good, fast-moving team.";
    assert.deepEqual(extractSkills(resume), ["typescript", "react", "node.js", "postgresql", "aws", "docker"]);
  });
});
