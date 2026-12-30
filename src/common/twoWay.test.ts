import { assert, describe, test } from "vitest";
import {
	getTwoWaySalary,
	getYearsOfService,
	isEligibleForTwoWay,
	isTwoWayAvailable,
	twoWayActive,
} from "./twoWay.ts";

const settings = {
	maxTwoWayPlayers: 3,
	nbaStyleRules: true,
	salaryCapType: "soft",
} as const;

describe("twoWayActive", () => {
	test("needs NBA-style rules, a soft cap and a positive limit", () => {
		assert.strictEqual(twoWayActive(settings), true);
		assert.strictEqual(
			twoWayActive({ ...settings, nbaStyleRules: false }),
			false,
		);
		assert.strictEqual(
			twoWayActive({ ...settings, salaryCapType: "hard" }),
			false,
		);
		assert.strictEqual(
			twoWayActive({ ...settings, maxTwoWayPlayers: 0 }),
			false,
		);
	});
});

describe("getTwoWaySalary", () => {
	test("is half the minimum contract", () => {
		assert.strictEqual(getTwoWaySalary(1200), 600);
		assert.strictEqual(getTwoWaySalary(1273), 637);
	});
});

describe("getYearsOfService", () => {
	test("counts seasons with regular season games on a team", () => {
		assert.strictEqual(
			getYearsOfService([
				{ season: 2020, gp: 40, playoffs: false, tid: 1 },
				// Traded, same season
				{ season: 2020, gp: 20, playoffs: false, tid: 2 },
				{ season: 2020, gp: 5, playoffs: true, tid: 2 },
				{ season: 2021, gp: 0, playoffs: false, tid: 2 },
				{ season: 2022, gp: 10, playoffs: false, tid: 2 },
				// Playoffs only
				{ season: 2023, gp: 4, playoffs: true, tid: 2 },
			]),
			2,
		);
	});

	test("is 0 with no stats", () => {
		assert.strictEqual(getYearsOfService([]), 0);
	});
});

describe("isEligibleForTwoWay", () => {
	test("rookies can sign one or two years", () => {
		assert(isEligibleForTwoWay({ yearsOfServiceBefore: 0, contractLength: 1 }));
		assert(isEligibleForTwoWay({ yearsOfServiceBefore: 0, contractLength: 2 }));
	});

	test("a contract can't be longer than two years", () => {
		assert(
			!isEligibleForTwoWay({ yearsOfServiceBefore: 0, contractLength: 3 }),
		);
		assert(
			!isEligibleForTwoWay({ yearsOfServiceBefore: 0, contractLength: 0 }),
		);
	});

	test("only through the fourth season", () => {
		// Three seasons played, so the contract would be his fourth
		assert(isEligibleForTwoWay({ yearsOfServiceBefore: 3, contractLength: 1 }));
		// Two years would run into his fifth
		assert(
			!isEligibleForTwoWay({ yearsOfServiceBefore: 3, contractLength: 2 }),
		);
		assert(isEligibleForTwoWay({ yearsOfServiceBefore: 2, contractLength: 2 }));
		assert(
			!isEligibleForTwoWay({ yearsOfServiceBefore: 4, contractLength: 1 }),
		);
	});
});

describe("isTwoWayAvailable", () => {
	const base = { gp: 10, teamTwoWayGp: 30, numStandard: 15, playoffs: false };

	test("available during the regular season", () => {
		assert(isTwoWayAvailable(base));
	});

	test("not in the playoffs", () => {
		assert(!isTwoWayAvailable({ ...base, playoffs: true }));
	});

	test("limited to 50 games each", () => {
		assert(isTwoWayAvailable({ ...base, gp: 49 }));
		assert(!isTwoWayAvailable({ ...base, gp: 50 }));
	});

	test("90 games combined with fewer than 15 standard players", () => {
		assert(isTwoWayAvailable({ ...base, numStandard: 14, teamTwoWayGp: 89 }));
		assert(!isTwoWayAvailable({ ...base, numStandard: 14, teamTwoWayGp: 90 }));
		// A full roster has no combined limit
		assert(isTwoWayAvailable({ ...base, numStandard: 15, teamTwoWayGp: 120 }));
	});
});
