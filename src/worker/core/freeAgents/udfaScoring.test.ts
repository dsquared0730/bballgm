import { assert, describe, test } from "vitest";
import {
	decideUdfaSigning,
	getUdfaScores,
	type UdfaSigningInput,
} from "./udfaScoring.ts";

const base: UdfaSigningInput = {
	ovr: 40,
	pot: 52,
	age: 22,
	twoWayEligible: true,
	openStandardSpots: 2,
	openTwoWaySpots: 2,
	benchOvr: 45,
	numAtPosition: 2,
	strategy: "contending",
	payrollOverLuxury: 0.9,
};

describe("getUdfaScores", () => {
	test("no score for a contract type with no open spot", () => {
		const scores = getUdfaScores({
			...base,
			openStandardSpots: 0,
			openTwoWaySpots: 0,
		});
		assert.strictEqual(scores.standard, undefined);
		assert.strictEqual(scores.twoWay, undefined);
	});

	test("no two-way score if he isn't eligible", () => {
		assert.strictEqual(
			getUdfaScores({ ...base, twoWayEligible: false }).twoWay,
			undefined,
		);
	});

	test("a player better than the bench is much more likely to get a standard contract", () => {
		const weak = getUdfaScores(base).standard!;
		const strong = getUdfaScores({ ...base, ovr: 52, pot: 55 }).standard!;
		assert(strong > weak + 1);
	});

	test("two-way contracts favor young players with upside", () => {
		const young = getUdfaScores({ ...base, age: 20, pot: 60 }).twoWay!;
		const old = getUdfaScores({ ...base, age: 27, pot: 48 }).twoWay!;
		assert(young > old + 1);
	});

	test("an open standard spot is valued, the last one less", () => {
		const roomy = getUdfaScores({ ...base, openStandardSpots: 3 }).standard!;
		const last = getUdfaScores({ ...base, openStandardSpots: 1 }).standard!;
		assert(roomy > last);
	});

	test("a team far over the tax doesn't add standard contracts", () => {
		const under = getUdfaScores(base).standard!;
		const over = getUdfaScores({ ...base, payrollOverLuxury: 1.2 }).standard!;
		assert(over < under);
	});

	test("need at the position helps", () => {
		const needy = getUdfaScores({ ...base, numAtPosition: 1 });
		const crowded = getUdfaScores({ ...base, numAtPosition: 5 });
		assert(needy.standard! > crowded.standard!);
		assert(needy.twoWay! > crowded.twoWay!);
	});
});

describe("decideUdfaSigning", () => {
	test("prefers a standard contract for a player who can help now", () => {
		assert.strictEqual(
			decideUdfaSigning({ ...base, ovr: 55, pot: 58 }, () => 0),
			"standard",
		);
	});

	test("prefers two-way for a prospect who isn't ready", () => {
		assert.strictEqual(
			decideUdfaSigning({ ...base, ovr: 35, pot: 58, age: 20 }, () => 0),
			"twoWay",
		);
	});

	test("two-way is the only option with a full standard roster", () => {
		assert.strictEqual(
			decideUdfaSigning(
				{ ...base, ovr: 55, pot: 58, openStandardSpots: 0 },
				() => 0,
			),
			"twoWay",
		);
	});

	test("nothing when there is no room at all", () => {
		assert.strictEqual(
			decideUdfaSigning(
				{ ...base, openStandardSpots: 0, openTwoWaySpots: 0 },
				() => 0,
			),
			undefined,
		);
	});

	test("a hopeless player usually doesn't sign", () => {
		assert.strictEqual(
			decideUdfaSigning(
				{ ...base, ovr: 20, pot: 25, age: 26, openStandardSpots: 1 },
				() => 0.5,
			),
			undefined,
		);
	});
});
