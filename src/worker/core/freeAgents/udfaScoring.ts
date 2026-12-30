import { helpers } from "../../util/index.ts";

export type UdfaSigningInput = {
	// Prospect
	ovr: number;
	pot: number;
	age: number;
	twoWayEligible: boolean;

	// Team
	openStandardSpots: number;
	openTwoWaySpots: number;

	// Ovr around the end of the team's rotation, the level a player has to beat to help right away
	benchOvr: number;

	// Players at his position among the team's top players
	numAtPosition: number;
	strategy: "contending" | "rebuilding";

	// Payroll compared to the luxury tax line, 1 is exactly at it
	payrollOverLuxury: number;
};

export type UdfaDecision = "twoWay" | "standard" | undefined;

const logistic = (x: number) => 1 / (1 + Math.exp(-x));

// Log odds that a team signs an undrafted player to each kind of contract. Undefined when that kind isn't possible, like with no open spot.
export const getUdfaScores = (input: UdfaSigningInput) => {
	const rebuilding = input.strategy === "rebuilding";
	const need =
		input.numAtPosition <= 1 ? 1 : input.numAtPosition >= 4 ? -0.7 : 0;

	let standard: number | undefined;
	if (input.openStandardSpots > 0) {
		standard = -2.5;
		standard += helpers.bound((input.ovr - input.benchOvr) / 5, -2, 3);
		standard +=
			helpers.bound((input.pot - input.benchOvr) / 15, -1, 1.5) *
			(rebuilding ? 1 : 0.4);
		standard += need * 0.7;

		// Teams like to keep a spot open for flexibility
		standard += input.openStandardSpots >= 2 ? 0.5 : -1;

		if (input.payrollOverLuxury > 1) {
			standard -= 1.5;
		}
	}

	let twoWay: number | undefined;
	if (input.openTwoWaySpots > 0 && input.twoWayEligible) {
		twoWay = -1;
		twoWay +=
			helpers.bound((input.pot - input.benchOvr + 5) / 10, -1.5, 2) *
			(rebuilding ? 1.2 : 0.8);

		// A player who can help right away deserves a standard contract
		twoWay -= helpers.bound((input.ovr - input.benchOvr) / 6, 0, 2.5);

		// Two-way slots are for developing young players
		if (input.age <= 22) {
			twoWay += 0.5;
		} else if (input.age >= 25) {
			twoWay -= 0.7;
		}

		twoWay += need * 0.5;
		twoWay += input.openTwoWaySpots >= 2 ? 0.3 : 0;
	}

	return { standard, twoWay };
};

export const decideUdfaSigning = (
	input: UdfaSigningInput,
	random: () => number = Math.random,
): UdfaDecision => {
	const { standard, twoWay } = getUdfaScores(input);

	let best: UdfaDecision;
	let bestScore: number;
	if (
		standard !== undefined &&
		(twoWay === undefined || standard > twoWay + 0.5)
	) {
		best = "standard";
		bestScore = standard;
	} else if (twoWay !== undefined) {
		best = "twoWay";
		bestScore = twoWay;
	} else {
		return undefined;
	}

	return random() < logistic(bestScore) ? best : undefined;
};

export { logistic };
