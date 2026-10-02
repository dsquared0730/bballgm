import { assert, describe, test } from "vitest";
import { getPayrollLines, nbaRulesActive } from "./nbaRules.ts";

const baseSettings = {
	firstApronOverride: 0,
	luxuryPayroll: 168000,
	luxuryPayrollOverride: 0,
	nbaStyleRules: true,
	salaryCap: 150000,
	salaryCapType: "soft",
	secondApronOverride: 0,
} as const;

describe("nbaRulesActive", () => {
	test("requires the setting and a soft cap", () => {
		assert.strictEqual(nbaRulesActive(baseSettings), true);
		assert.strictEqual(
			nbaRulesActive({ ...baseSettings, nbaStyleRules: false }),
			false,
		);
		assert.strictEqual(
			nbaRulesActive({ ...baseSettings, salaryCapType: "hard" }),
			false,
		);
		assert.strictEqual(
			nbaRulesActive({ ...baseSettings, salaryCapType: "none" }),
			false,
		);
	});
});

describe("getPayrollLines", () => {
	test("derives all lines from the salary cap by NBA ratio", () => {
		const lines = getPayrollLines(baseSettings);
		assert.strictEqual(lines.luxuryPayroll, 182250);
		assert.strictEqual(lines.firstApron, 190050);
		assert.strictEqual(lines.secondApron, 201600);
	});

	test("follows changes to the salary cap", () => {
		const lines = getPayrollLines({ ...baseSettings, salaryCap: 100000 });
		assert.strictEqual(lines.luxuryPayroll, 121500);
		assert.strictEqual(lines.firstApron, 126700);
		assert.strictEqual(lines.secondApron, 134400);
	});

	test("manual overrides win, independently of each other", () => {
		const lines = getPayrollLines({
			...baseSettings,
			firstApronOverride: 195000,
			luxuryPayrollOverride: 180000,
		});
		assert.strictEqual(lines.luxuryPayroll, 180000);
		assert.strictEqual(lines.firstApron, 195000);
		assert.strictEqual(lines.secondApron, 201600);
	});

	test("keeps the stored luxury tax line and has no aprons when rules are off", () => {
		const lines = getPayrollLines({ ...baseSettings, nbaStyleRules: false });
		assert.strictEqual(lines.luxuryPayroll, 168000);
		assert.strictEqual(lines.firstApron, undefined);
		assert.strictEqual(lines.secondApron, undefined);
	});

	test("ignores overrides when rules are off", () => {
		const lines = getPayrollLines({
			...baseSettings,
			nbaStyleRules: false,
			luxuryPayrollOverride: 180000,
		});
		assert.strictEqual(lines.luxuryPayroll, 168000);
	});
});
