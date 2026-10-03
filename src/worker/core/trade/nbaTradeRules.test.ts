import { assert, describe, test } from "vitest";
import {
	describeSalaryRatio,
	getApronViolation,
	getStepienViolation,
} from "./nbaTradeRules.ts";

// Same lines as a 100000 salary cap, in millions
const firstApron = 126.7;
const secondApron = 134.4;

describe("getApronViolation", () => {
	test("no restrictions below the first apron", () => {
		assert.strictEqual(
			getApronViolation({
				payrollAfter: 120,
				incoming: 80,
				outgoingSalaries: [10],
				firstApron,
				secondApron,
			}),
			undefined,
		);
	});

	test("no restrictions when aprons are not in effect", () => {
		assert.strictEqual(
			getApronViolation({
				payrollAfter: 500,
				incoming: 80,
				outgoingSalaries: [10],
				firstApron: undefined,
				secondApron: undefined,
			}),
			undefined,
		);
	});

	test("first apron allows taking back up to 110% of outgoing salary", () => {
		assert.strictEqual(
			getApronViolation({
				payrollAfter: 130,
				incoming: 55,
				outgoingSalaries: [50],
				firstApron,
				secondApron,
			}),
			undefined,
		);

		assert.deepStrictEqual(
			getApronViolation({
				payrollAfter: 130,
				incoming: 56,
				outgoingSalaries: [50],
				firstApron,
				secondApron,
			}),
			{ type: "firstApronMatch", ratio: 112 },
		);
	});

	test("first apron can aggregate salaries", () => {
		assert.strictEqual(
			getApronViolation({
				payrollAfter: 130,
				incoming: 99,
				outgoingSalaries: [50, 40],
				firstApron,
				secondApron,
			}),
			undefined,
		);
	});

	test("second apron allows taking back at most 100% of outgoing salary", () => {
		assert.strictEqual(
			getApronViolation({
				payrollAfter: 150,
				incoming: 50,
				outgoingSalaries: [50],
				firstApron,
				secondApron,
			}),
			undefined,
		);

		assert.deepStrictEqual(
			getApronViolation({
				payrollAfter: 150,
				incoming: 51,
				outgoingSalaries: [50],
				firstApron,
				secondApron,
			}),
			{ type: "secondApronMatch", ratio: 102 },
		);
	});

	test("second apron cannot absorb salary without sending any out", () => {
		assert.deepStrictEqual(
			getApronViolation({
				payrollAfter: 150,
				incoming: 5,
				outgoingSalaries: [],
				firstApron,
				secondApron,
			}),
			{ type: "secondApronMatch", ratio: Infinity },
		);
	});

	test("second apron cannot combine outgoing salaries to take back more than the largest one", () => {
		// Total outgoing is 90, so 100% matching alone would allow this
		assert.deepStrictEqual(
			getApronViolation({
				payrollAfter: 150,
				incoming: 60,
				outgoingSalaries: [50, 40],
				firstApron,
				secondApron,
			}),
			{ type: "secondApronAggregation", largest: 50 },
		);

		assert.strictEqual(
			getApronViolation({
				payrollAfter: 150,
				incoming: 50,
				outgoingSalaries: [50, 40],
				firstApron,
				secondApron,
			}),
			undefined,
		);
	});

	test("second apron allows receiving several players as long as the total fits under the largest outgoing salary", () => {
		assert.strictEqual(
			getApronViolation({
				payrollAfter: 150,
				incoming: 20 + 15 + 15,
				outgoingSalaries: [50, 40],
				firstApron,
				secondApron,
			}),
			undefined,
		);
	});

	test("ignores floating point error", () => {
		assert.strictEqual(
			getApronViolation({
				payrollAfter: 150,
				incoming: 0.1 + 0.2,
				outgoingSalaries: [0.3],
				firstApron,
				secondApron,
			}),
			undefined,
		);
	});

	test("uses the second apron rule rather than the first when above both", () => {
		// 104 is fine for the first apron (110%) but not for the second (100%)
		assert.strictEqual(
			getApronViolation({
				payrollAfter: 130,
				incoming: 104,
				outgoingSalaries: [100],
				firstApron,
				secondApron,
			}),
			undefined,
		);
		assert.strictEqual(
			getApronViolation({
				payrollAfter: 150,
				incoming: 104,
				outgoingSalaries: [100],
				firstApron,
				secondApron,
			})?.type,
			"secondApronMatch",
		);
	});
});

describe("getStepienViolation", () => {
	const allFirstRoundSeasons = new Set([2026, 2027, 2028, 2029, 2030]);

	test("allows trading a first if neighboring seasons are still owned", () => {
		assert.strictEqual(
			getStepienViolation({
				allFirstRoundSeasons,
				ownedFirstRoundSeasonsAfter: new Set([2026, 2028, 2029, 2030]),
				sentFirstRoundSeasons: [2027],
			}),
			undefined,
		);
	});

	test("blocks trading away firsts in consecutive seasons", () => {
		assert.deepStrictEqual(
			getStepienViolation({
				allFirstRoundSeasons,
				ownedFirstRoundSeasonsAfter: new Set([2026, 2029, 2030]),
				sentFirstRoundSeasons: [2027, 2028],
			}),
			[2027, 2028],
		);
	});

	test("receiving another team's first in a season counts", () => {
		assert.strictEqual(
			getStepienViolation({
				allFirstRoundSeasons,
				ownedFirstRoundSeasonsAfter: new Set([2026, 2028, 2029, 2030]),
				sentFirstRoundSeasons: [2027, 2028],
			}),
			undefined,
		);
	});

	test("does not penalize a team for gaps that this trade does not touch", () => {
		// Already without firsts in 2029 and 2030, like a team that forfeited them, but only trading a 2026 first
		assert.strictEqual(
			getStepienViolation({
				allFirstRoundSeasons,
				ownedFirstRoundSeasonsAfter: new Set([2027, 2028]),
				sentFirstRoundSeasons: [2026],
			}),
			undefined,
		);
	});

	test("does not consider seasons where picks have not been generated", () => {
		assert.strictEqual(
			getStepienViolation({
				allFirstRoundSeasons: new Set([2026, 2027]),
				ownedFirstRoundSeasonsAfter: new Set([2026]),
				sentFirstRoundSeasons: [2027],
			}),
			undefined,
		);
	});

	test("blocks when the picks traded away are at the edge of the generated seasons", () => {
		assert.deepStrictEqual(
			getStepienViolation({
				allFirstRoundSeasons,
				ownedFirstRoundSeasonsAfter: new Set([2026, 2027, 2028]),
				sentFirstRoundSeasons: [2030, 2029],
			}),
			[2029, 2030],
		);
	});
});

describe("describeSalaryRatio", () => {
	test("shows the percentage", () => {
		assert.strictEqual(
			describeSalaryRatio(120),
			"Currently, that value is 120%.",
		);
	});

	test("says no salary is sent when the ratio is infinite", () => {
		assert.strictEqual(
			describeSalaryRatio(Infinity),
			"Currently, it sends no salary.",
		);
	});
});
