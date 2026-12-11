import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { companyKey, inferEmploymentType, inferExperienceLevel, salaryLabel } from "../src/job-metadata";

describe("job metadata", () => {
  test("companyKey normalises case and spacing", () => {
    assert.equal(companyKey("  Acme   Labs "), "acme labs");
    assert.equal(companyKey("ACME Labs"), companyKey("acme labs"));
  });

  test("employment type prefers the structured hint, then the title", () => {
    assert.equal(inferEmploymentType("Software Engineer", "Full-time"), "FULL_TIME");
    assert.equal(inferEmploymentType("Software Engineer", "FullTime"), "FULL_TIME"); // Ashby style
    assert.equal(inferEmploymentType("Backend Contractor (6 months)"), "CONTRACT");
    assert.equal(inferEmploymentType("Summer Internship 2027"), "INTERNSHIP");
    assert.equal(inferEmploymentType("Part-time Support Agent"), "PART_TIME");
    assert.equal(inferEmploymentType("Engineer", "Contract"), "CONTRACT");
    assert.equal(inferEmploymentType("Engineer"), "UNKNOWN");
  });

  test("experience level is estimated from the title", () => {
    assert.equal(inferExperienceLevel("Staff Engineer"), "LEAD");
    assert.equal(inferExperienceLevel("Engineering Manager"), "LEAD");
    assert.equal(inferExperienceLevel("Senior Backend Engineer"), "SENIOR");
    assert.equal(inferExperienceLevel("Sr. Data Scientist"), "SENIOR");
    assert.equal(inferExperienceLevel("Junior Developer"), "ENTRY");
    assert.equal(inferExperienceLevel("Software Engineer I"), "ENTRY");
    assert.equal(inferExperienceLevel("Software Engineer II"), "MID");
    assert.equal(inferExperienceLevel("Software Engineer"), "UNKNOWN");
  });

  test("salary labels show lakhs for INR and handle partial ranges", () => {
    assert.equal(salaryLabel(null, null, "INR"), "Salary not disclosed");
    assert.equal(salaryLabel(1200000, 2400000, "INR"), "₹12L – ₹24L / yr");
    assert.equal(salaryLabel(150000, null, "EUR"), "From EUR 150,000 / yr");
    assert.equal(salaryLabel(null, 90000, "USD"), "Up to USD 90,000 / yr");
    assert.equal(salaryLabel(1, 2, null), "Salary currency unspecified");
  });
});
