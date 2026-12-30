import { assert, describe, test } from "vitest";
import {
	decideRookieSigning,
	getRookieSigningProbability,
	type RookieSigningInput,
} from "./decideRookieSigning.ts";

const base: RookieSigningInput = {
	round: 2,
	ovr: 45,
	pot: 55,
	age: 21,
	rosterSize: 13,
	maxRosterSize: 15,
	benchOvr: 45,
	numAtPosition: 2,
	strategy: "contending",
	payrollOverLuxury: 0.9,
};

describe("getRookieSigningProbability", () => {
	test("first round picks almost always sign", () => {
		for (const ovr of [20, 45, 70]) {
			assert(
				getRookieSigningProbability({
					...base,
					round: 1,
					ovr,
					rosterSize: 15,
					payrollOverLuxury: 1.3,
				}) >= 0.99,
			);
		}
	});

	test("a better prospect is more likely to be signed", () => {
		const weak = getRookieSigningProbability({ ...base, ovr: 35, pot: 40 });
		const strong = getRookieSigningProbability({ ...base, ovr: 55, pot: 65 });
		assert(strong > weak);
	});

	test("a full roster makes a second round pick much less likely to sign", () => {
		const room = getRookieSigningProbability(base);
		const full = getRookieSigningProbability({ ...base, rosterSize: 15 });
		assert(full < room - 0.2);
	});

	test("need at the position helps, a crowded position hurts", () => {
		const needy = getRookieSigningProbability({ ...base, numAtPosition: 1 });
		const crowded = getRookieSigningProbability({ ...base, numAtPosition: 5 });
		assert(needy > crowded);
	});

	test("a team far over the tax is less likely to add a marginal player", () => {
		const under = getRookieSigningProbability(base);
		const over = getRookieSigningProbability({
			...base,
			payrollOverLuxury: 1.2,
		});
		assert(over < under);
	});

	test("rebuilding teams value upside more", () => {
		const prospect = { ...base, ovr: 40, pot: 65 };
		const contending = getRookieSigningProbability({
			...prospect,
			strategy: "contending",
		});
		const rebuilding = getRookieSigningProbability({
			...prospect,
			strategy: "rebuilding",
		});
		assert(rebuilding > contending);
	});
});

describe("decideRookieSigning", () => {
	test("signs when the random number is under the probability", () => {
		assert.strictEqual(
			decideRookieSigning({ ...base, round: 1 }, () => 0.5),
			"sign",
		);
	});

	test("holds the rights of a decent prospect it does not sign, and lets a hopeless one go", () => {
		const full = { ...base, rosterSize: 15, ovr: 40 };
		assert.strictEqual(
			decideRookieSigning({ ...full, pot: 70 }, () => 0.8),
			"rights",
		);
		assert.strictEqual(
			decideRookieSigning({ ...full, ovr: 25, pot: 30 }, () => 0.8),
			"release",
		);
	});
});
