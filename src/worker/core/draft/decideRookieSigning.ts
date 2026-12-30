import { helpers } from "../../util/index.ts";

export type RookieSigningDecision = "sign" | "rights" | "release";

export type RookieSigningInput = {
	// Draft round
	round: number;

	// Prospect
	ovr: number;
	pot: number;
	age: number;

	// Team
	rosterSize: number;
	maxRosterSize: number;

	// Ovr of players ranked around the end of the rotation, the level a prospect has to beat to help right away
	benchOvr: number;

	// Players at the prospect's position among the team's top players, fewer means more need
	numAtPosition: number;
	strategy: "contending" | "rebuilding";

	// Team payroll compared to the luxury tax line, 1 is exactly at it
	payrollOverLuxury: number;
};

const logistic = (x: number) => 1 / (1 + Math.exp(-x));

// Probability the team signs a drafted player now rather than holding his rights or letting him go. Nearly every first round pick signs. Second round picks depend on whether the team has room, needs the position, can afford him, and whether he is better than what it already has or has enough upside.
export const getRookieSigningProbability = (input: RookieSigningInput) => {
	if (input.round <= 1) {
		return 0.99;
	}

	let score = -0.5;

	// Can he help the team now?
	const current = input.ovr - input.benchOvr;
	score += helpers.bound(current / 6, -2, 3);

	// Could he help later? Matters more for rebuilding teams
	const upside = input.pot - input.benchOvr;
	score +=
		helpers.bound(upside / 12, -1, 1.5) *
		(input.strategy === "rebuilding" ? 1.2 : 0.6);

	// Room
	const openSpots = input.maxRosterSize - input.rosterSize;
	if (openSpots <= 0) {
		score -= 3;
	} else if (openSpots === 1) {
		score -= 1;
	} else {
		score += 0.5;
	}

	// Need
	if (input.numAtPosition <= 1) {
		score += 0.7;
	} else if (input.numAtPosition >= 4) {
		score -= 0.5;
	}

	// Teams far over the tax don't add salary for a marginal player
	if (input.payrollOverLuxury > 1) {
		score -= 1.5;
	}

	// Young players are more likely to be worth waiting on
	if (input.age <= 20) {
		score += 0.4;
	}

	return logistic(score);
};

// If a team does not sign a drafted player now, it holds his rights for a year if he might become useful, otherwise he goes to free agency.
export const decideRookieSigning = (
	input: RookieSigningInput,
	random: () => number = Math.random,
): RookieSigningDecision => {
	if (random() < getRookieSigningProbability(input)) {
		return "sign";
	}

	const upside = input.pot - input.benchOvr;
	const holdProbability = logistic(upside / 6 - 1);
	return random() < holdProbability ? "rights" : "release";
};
